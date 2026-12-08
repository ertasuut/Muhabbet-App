'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Eye, Megaphone, RefreshCw, RotateCcw, Save, Trash2, X } from 'lucide-react'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import { getDb } from '@/lib/firebase'
import { authErrorMessage, useAuth } from '@/components/auth/auth-provider'
import { toMillis } from '@/lib/types'
import { useChat } from './store'
import {
  DEFAULT_HEAD_ADMIN_BADGE,
  HeadAdminBadge,
  type HeadAdminBadgeColor,
  type HeadAdminBadgeConfig,
  type HeadAdminBadgeIcon,
} from './head-admin-badge'

type UserRow = { id: string; name: string; handle: string; banned: boolean }
type ServerRow = { id: string; name: string; members: number }
type LogRow = { id: string; action: string; reason?: string; target: string; at: number }

const iconOptions: { value: HeadAdminBadgeIcon; label: string }[] = [
  { value: 'shield', label: 'Kalkan' },
  { value: 'crown', label: 'Taç' },
  { value: 'flame', label: 'Alev' },
  { value: 'star', label: 'Yıldız' },
  { value: 'zap', label: 'Şimşek' },
  { value: 'sparkles', label: 'Parıltı' },
  { value: 'none', label: 'Sadece Yazı' },
]

const colorOptions: { value: HeadAdminBadgeColor; label: string; swatch: string }[] = [
  { value: 'red', label: 'Kırmızı', swatch: 'bg-dnd' },
  { value: 'amber', label: 'Kehribar', swatch: 'bg-amber-400' },
  { value: 'emerald', label: 'Zümrüt', swatch: 'bg-emerald-400' },
  { value: 'violet', label: 'Mor', swatch: 'bg-violet-400' },
  { value: 'sky', label: 'Mavi', swatch: 'bg-sky-400' },
]

async function wipeCollection(path: string) {
  const db = getDb()
  const snap = await getDocs(collection(db, path))
  let batch = writeBatch(db)
  let n = 0
  for (const d of snap.docs) {
    batch.delete(d.ref)
    n++
    if (n === 400) {
      await batch.commit()
      batch = writeBatch(db)
      n = 0
    }
  }
  if (n > 0) await batch.commit()
}

async function wipeServer(serverId: string) {
  const db = getDb()
  const chans = await getDocs(collection(db, `servers/${serverId}/channels`))
  for (const c of chans.docs) {
    for (const sub of ['messages', 'voice', 'signals']) {
      await wipeCollection(`servers/${serverId}/channels/${c.id}/${sub}`)
    }
  }
  await wipeCollection(`servers/${serverId}/channels`)
  await deleteDoc(doc(db, 'servers', serverId))
}

function Section({
  title,
  action,
  children,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function HeadminPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth()
  const { openServerStealth } = useChat()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [stats, setStats] = useState({ users: 0, servers: 0 })
  const [users, setUsers] = useState<UserRow[]>([])
  const [servers, setServers] = useState<ServerRow[]>([])
  const [logs, setLogs] = useState<LogRow[]>([])
  const [announceText, setAnnounceText] = useState('')
  const [announcing, setAnnouncing] = useState(false)
  const [announceDone, setAnnounceDone] = useState(false)

  const [badgeDraft, setBadgeDraft] = useState<HeadAdminBadgeConfig>(DEFAULT_HEAD_ADMIN_BADGE)
  const [savingBadge, setSavingBadge] = useState(false)
  const [badgeSaved, setBadgeSaved] = useState(false)

  const myId = profile?.id ?? ''

  const writeLog = useCallback(
    async (action: string, target: string) => {
      if (!myId) return
      await addDoc(collection(getDb(), 'auditLogs'), {
        by: myId,
        action: action.slice(0, 180),
        target: target.slice(0, 120),
        at: serverTimestamp(),
      }).catch(() => {})
    },
    [myId],
  )

  const loadBadgeConfig = useCallback(async () => {
    try {
      const snap = await getDoc(doc(getDb(), 'config', 'headAdminBadge'))
      if (!snap.exists()) {
        setBadgeDraft(DEFAULT_HEAD_ADMIN_BADGE)
        return
      }
      const data = snap.data()
      const validIcons: HeadAdminBadgeIcon[] = ['shield', 'crown', 'flame', 'star', 'zap', 'sparkles', 'none']
      const validColors: HeadAdminBadgeColor[] = ['red', 'amber', 'emerald', 'violet', 'sky']
      setBadgeDraft({
        label: typeof data.label === 'string' ? data.label.slice(0, 24) : DEFAULT_HEAD_ADMIN_BADGE.label,
        icon: validIcons.includes(data.icon) ? data.icon : DEFAULT_HEAD_ADMIN_BADGE.icon,
        color: validColors.includes(data.color) ? data.color : DEFAULT_HEAD_ADMIN_BADGE.color,
      })
    } catch {
      setBadgeDraft(DEFAULT_HEAD_ADMIN_BADGE)
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const db = getDb()
      const [uc, sc, us, ss, ls] = await Promise.all([
        getCountFromServer(collection(db, 'users')),
        getCountFromServer(collection(db, 'servers')),
        getDocs(query(collection(db, 'users'), limit(200))),
        getDocs(query(collection(db, 'servers'), limit(100))),
        getDocs(query(collection(db, 'auditLogs'), orderBy('at', 'desc'), limit(30))),
      ])
      await loadBadgeConfig()
      setStats({ users: uc.data().count, servers: sc.data().count })
      setUsers(
        us.docs.map((d) => ({
          id: d.id,
          name: String(d.data().name ?? 'Kullanıcı'),
          handle: String(d.data().handle ?? ''),
          banned: d.data().banned === true,
        })),
      )
      setServers(
        ss.docs.map((d) => ({
          id: d.id,
          name: String(d.data().name ?? d.id),
          members: Array.isArray(d.data().members) ? d.data().members.length : 0,
        })),
      )
      setLogs(
        ls.docs.map((d) => ({
          id: d.id,
          action: String(d.data().action ?? ''),
          reason: typeof d.data().reason === 'string' ? d.data().reason : undefined,
          target: String(d.data().target ?? ''),
          at: toMillis(d.data().at),
        })),
      )
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [loadBadgeConfig])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      setAnnounceDone(false)
      setBadgeSaved(false)
      void load()
    }
    if (!open && d.open) d.close()
  }, [open, load])

  const saveBadgeConfig = async (nextConfig: HeadAdminBadgeConfig) => {
    setSavingBadge(true)
    setError(null)
    setBadgeSaved(false)
    const normalized: HeadAdminBadgeConfig = {
      label: nextConfig.label.trim().slice(0, 24),
      icon: nextConfig.icon,
      color: nextConfig.color,
    }
    try {
      await setDoc(
        doc(getDb(), 'config', 'headAdminBadge'),
        {
          ...normalized,
          updatedBy: myId,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
      await writeLog('HeadAdmin rozeti güncellendi', normalized.label || `ikon:${normalized.icon}`)
      setBadgeDraft(normalized)
      setBadgeSaved(true)
      setTimeout(() => setBadgeSaved(false), 2500)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSavingBadge(false)
    }
  }

  const toggleBan = async (u: UserRow) => {
    setBusy(u.id)
    setError(null)
    try {
      await updateDoc(doc(getDb(), 'users', u.id), { banned: !u.banned })
      await writeLog(u.banned ? 'Yasak kaldırıldı' : 'Yasaklandı', u.handle ? `@${u.handle}` : u.id)
      await load()
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const removeServer = async (s: ServerRow) => {
    if (!window.confirm(`"${s.name}" sunucusu ve tüm mesajları kalıcı olarak silinecek. Emin misin?`)) return
    setBusy(s.id)
    setError(null)
    try {
      await wipeServer(s.id)
      await writeLog('Sunucu silindi', s.name)
      await load()
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const removeLog = async (logId: string) => {
    setBusy(logId)
    setError(null)
    try {
      await deleteDoc(doc(getDb(), 'auditLogs', logId))
      setLogs((prev) => prev.filter((item) => item.id !== logId))
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const clearAllLogs = async () => {
    if (!window.confirm('Tüm işlem günlüğü kayıtları kalıcı olarak silinecek. Emin misin?')) return
    setBusy('clear-logs')
    setError(null)
    try {
      await wipeCollection('auditLogs')
      setLogs([])
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const sendAnnouncement = async () => {
    const text = announceText.trim().slice(0, 500)
    if (!text) return
    setAnnouncing(true)
    setError(null)
    setAnnounceDone(false)
    try {
      await addDoc(collection(getDb(), 'announcements'), { text, by: myId, createdAt: serverTimestamp() })
      await writeLog('Duyuru gönderildi', text.slice(0, 60))
      setAnnounceText('')
      setAnnounceDone(true)
      setTimeout(() => setAnnounceDone(false), 2500)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setAnnouncing(false)
    }
  }

  const inspectServer = async (server: ServerRow) => {
    await writeLog('Gizli olarak sunucuya girildi', server.name)
    onClose()
    openServerStealth(server.id)
  }

  const fmt = (ms: number) =>
    new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={`${id}-title`}
      className="m-auto w-[min(94vw,640px)] rounded-2xl border border-border bg-sidebar p-0 text-foreground backdrop:bg-black/70"
    >
      <div className="flex max-h-[88vh] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <h2 id={`${id}-title`} className="text-xl font-bold">
            Headmin paneli
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Yenile"
              className="rounded-md p-1 text-muted-foreground hover:text-foreground disabled:opacity-60"
            >
              <RefreshCw className={loading ? 'size-5 animate-spin' : 'size-5'} aria-hidden="true" />
            </button>
            <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-6 overflow-y-auto px-6 py-5">
          {error && (
            <p role="alert" className="rounded-lg bg-dnd/10 px-3 py-2 text-sm text-dnd">
              {error}
            </p>
          )}

          <Section title="Genel durum">
            <p className="text-sm">
              Kullanıcı: <strong>{stats.users}</strong> · Sunucu: <strong>{stats.servers}</strong>
            </p>
          </Section>

          <Section title="HeadAdmin Rozeti">
            <p className="text-xs text-muted-foreground">
              Rozet yazısını (boş bırakırsanız yalnızca ikon görünür), simgesini ve rengini özelleştirin.
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel px-4 py-3">
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Önizleme</span>
                <div className="flex items-center gap-3">
                  <HeadAdminBadge overrideConfig={badgeDraft} />
                  <HeadAdminBadge overrideConfig={badgeDraft} compact />
                </div>
              </div>
              <button
                type="button"
                disabled={savingBadge}
                onClick={() => {
                  setBadgeDraft(DEFAULT_HEAD_ADMIN_BADGE)
                  void saveBadgeConfig(DEFAULT_HEAD_ADMIN_BADGE)
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-accent disabled:opacity-50"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Varsayılan
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-medium">
                Rozet metni (en fazla 24 karakter)
                <input
                  type="text"
                  value={badgeDraft.label}
                  onChange={(e) => setBadgeDraft((prev) => ({ ...prev, label: e.target.value.slice(0, 24) }))}
                  maxLength={24}
                  placeholder="ör. Head Admin, Kurucu veya boş"
                  className="rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium">
                Rozet simgesi
                <select
                  value={badgeDraft.icon}
                  onChange={(e) =>
                    setBadgeDraft((prev) => ({ ...prev, icon: e.target.value as HeadAdminBadgeIcon }))
                  }
                  className="rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
                >
                  {iconOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Rozet rengi</span>
              <div className="flex flex-wrap gap-2">
                {colorOptions.map((c) => {
                  const selected = badgeDraft.color === c.value
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => setBadgeDraft((prev) => ({ ...prev, color: c.value }))}
                      className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-primary bg-primary/15 text-foreground'
                          : 'border-border bg-panel text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span className={`size-2.5 rounded-full ${c.swatch}`} aria-hidden="true" />
                      {c.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingBadge}
                onClick={() => void saveBadgeConfig(badgeDraft)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
              >
                <Save className="size-4" aria-hidden="true" />
                {savingBadge ? 'Kaydediliyor...' : 'Rozeti Kaydet'}
              </button>
              {badgeSaved && <span className="text-xs font-semibold text-online">Kaydedildi</span>}
            </div>
          </Section>

          <Section title="Duyuru Gönder">
            <p className="text-xs text-muted-foreground">
              Tüm kullanıcıların bildirim panelinde görünür. Headmin paneli dışında başka bir yere eklenmez.
            </p>
            <textarea
              value={announceText}
              onChange={(e) => setAnnounceText(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="ör. Bu akşam 21:00'de sunucu bakımı yapılacak."
              aria-label="Duyuru metni"
              className="w-full resize-none rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void sendAnnouncement()}
                disabled={announcing || !announceText.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
              >
                <Megaphone className="size-4" aria-hidden="true" />
                {announcing ? 'Gönderiliyor...' : 'Duyuruyu Gönder'}
              </button>
              {announceDone && <span className="text-xs font-semibold text-online">Gönderildi</span>}
            </div>
          </Section>

          <Section title="Kullanıcılar">
            <ul className="flex flex-col">
              {users.map((u) => (
                <li key={u.id} className="flex items-center gap-2 border-b border-border py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {u.name}
                    {u.handle && <span className="text-muted-foreground"> @{u.handle}</span>}
                    {u.banned && <span className="text-dnd"> · yasaklı</span>}
                  </span>
                  {u.id !== myId && (
                    <button
                      type="button"
                      disabled={busy === u.id}
                      onClick={() => void toggleBan(u)}
                      className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                    >
                      {u.banned ? 'Yasağı kaldır' : 'Yasakla'}
                    </button>
                  )}
                </li>
              ))}
              {users.length === 0 && !loading && <li className="py-2 text-sm text-muted-foreground">Kullanıcı yok.</li>}
            </ul>
          </Section>

          <Section title="Sunucular">
            <ul className="flex flex-col">
              {servers.map((s) => (
                <li key={s.id} className="flex items-center gap-2 border-b border-border py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {s.name}
                    <span className="text-muted-foreground"> · {s.members} üye</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => void inspectServer(s)}
                    title="Sunucuya gizli olarak göz at"
                    className="flex cursor-pointer items-center gap-1 rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
                  >
                    <Eye className="pointer-events-none size-3.5" aria-hidden="true" />
                    Gözat
                  </button>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => void removeServer(s)}
                    className="cursor-pointer rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-dnd hover:opacity-90 disabled:opacity-60"
                  >
                    {busy === s.id ? 'Siliniyor...' : 'Sil'}
                  </button>
                </li>
              ))}
              {servers.length === 0 && !loading && <li className="py-2 text-sm text-muted-foreground">Sunucu yok.</li>}
            </ul>
          </Section>

          <Section
            title="İşlem günlüğü"
            action={
              logs.length > 0 && (
                <button
                  type="button"
                  disabled={busy === 'clear-logs'}
                  onClick={(e) => {
                    e.stopPropagation()
                    void clearAllLogs()
                  }}
                  className="cursor-pointer rounded-md px-2 py-1 text-xs font-semibold text-dnd hover:bg-dnd/10 disabled:opacity-60"
                >
                  {busy === 'clear-logs' ? 'Temizleniyor...' : 'Günlüğü temizle'}
                </button>
              )
            }
          >
            <ul className="flex flex-col gap-1.5 text-sm">
              {logs.map((l) => {
                const hasReasonInAction = l.action.includes('(Sebep:')
                return (
                  <li
                    key={l.id}
                    className="group flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-panel/50 px-3 py-2 hover:bg-accent/40"
                  >
                    <p className="flex-1 whitespace-normal break-words leading-relaxed">
                      <span className="text-muted-foreground">{fmt(l.at)} · </span>
                      <span>{l.action}</span>
                      {l.reason && !hasReasonInAction && (
                        <span className="text-muted-foreground"> (Sebep: {l.reason})</span>
                      )}
                      {l.target && <span className="text-muted-foreground"> · {l.target}</span>}
                    </p>
                    <button
                      type="button"
                      disabled={busy === l.id || busy === 'clear-logs'}
                      onClick={(e) => {
                        e.stopPropagation()
                        void removeLog(l.id)
                      }}
                      aria-label="Kaydı sil"
                      title="Kaydı sil"
                      className="mt-0.5 shrink-0 cursor-pointer rounded p-1.5 text-muted-foreground opacity-70 hover:text-dnd hover:opacity-100 disabled:opacity-40"
                    >
                      <Trash2 className="pointer-events-none size-3.5" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
              {logs.length === 0 && !loading && <li className="text-muted-foreground">Henüz kayıt yok.</li>}
            </ul>
          </Section>
        </div>
      </div>
    </dialog>
  )
}