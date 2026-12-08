'use client'

import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  Clock,
  Copy,
  Crown,
  Hash,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  SmilePlus,
  Trash2,
  Upload,
  UserMinus,
  Volume2,
  X,
} from 'lucide-react'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { getDb } from '@/lib/firebase'
import { cn } from '@/lib/utils'
import { prepareImageDataUrl } from '@/lib/image-data'
import { AVATAR_COLORS, initials, normalizeEmojiName, statusLabel, type Permission, type Role, type Server, type ServerEmoji } from '@/lib/types'
import { PERMISSION_LIST, ROLE_PRESETS, getMemberRoles, getTopRole, hasPermission, isServerAdmin, sortRoles } from '@/lib/permissions'
import { authErrorMessage } from '@/components/auth/auth-provider'
import { useChat, useServerEmojis, useUsers } from './store'
import { UserAvatar } from './user-avatar'
import { HeadAdminBadge } from './head-admin-badge'
import {
  DEFAULT_OWNER_BADGE,
  OwnerBadge,
  useOwnerBadgeConfig,
  type OwnerBadgeColor,
  type OwnerBadgeConfig,
  type OwnerBadgeIcon,
} from './owner-badge'
import { ImageUploadOverlay } from './image-upload-overlay'
import { ColorSwatches, SectionTitle, SettingRow, SettingsCard, ToggleSwitch, UnsavedChangesBar } from './settings-controls'

const ownerIconOptions: { value: OwnerBadgeIcon; label: string }[] = [
  { value: 'crown', label: 'Taç' },
  { value: 'shield', label: 'Kalkan' },
  { value: 'flame', label: 'Alev' },
  { value: 'star', label: 'Yıldız' },
  { value: 'zap', label: 'Şimşek' },
  { value: 'sparkles', label: 'Parıltı' },
  { value: 'none', label: 'Sadece Yazı' },
]

const ownerColorOptions: { value: OwnerBadgeColor; label: string; swatch: string }[] = [
  { value: 'amber', label: 'Kehribar', swatch: 'bg-amber-400' },
  { value: 'red', label: 'Kırmızı', swatch: 'bg-dnd' },
  { value: 'emerald', label: 'Zümrüt', swatch: 'bg-emerald-400' },
  { value: 'violet', label: 'Mor', swatch: 'bg-violet-400' },
  { value: 'sky', label: 'Mavi', swatch: 'bg-sky-400' },
]

const TIMEOUT_DURATIONS: { label: string; ms: number }[] = [
  { label: '5 dk', ms: 5 * 60_000 },
  { label: '15 dk', ms: 15 * 60_000 },
  { label: '1 saat', ms: 60 * 60_000 },
  { label: '1 gün', ms: 24 * 60 * 60_000 },
]

function formatRemainingTimeout(expiresAt: number, now: number): string {
  const diffSec = Math.max(1, Math.ceil((expiresAt - now) / 1000))
  if (diffSec < 60) return `${diffSec} sn`
  const diffMin = Math.ceil(diffSec / 60)
  if (diffMin < 60) return `${diffMin} dk`
  const diffHours = Math.ceil(diffMin / 60)
  if (diffHours < 24) return `${diffHours} sa`
  return `${Math.ceil(diffHours / 24)} gün`
}

export function ServerOverviewTab({ server }: { server: Server }) {
  const { me, updateServer, deleteServer, createInviteCode } = useChat()
  const canDeleteServer = server.ownerId === me.id || !!me.isHeadAdmin
  const canManageServer = hasPermission(server, me.id, 'manage_server', me.isHeadAdmin)
  const [name, setName] = useState(server.name)
  const [color, setColor] = useState(server.color)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [inviteCode, setInviteCode] = useState<string | null>(null)
  const [generatingInvite, setGeneratingInvite] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    setName(server.name)
    setColor(server.color)
    setInviteCode(null)
    setInviteError(null)
  }, [server.id, server.name, server.color])

  const dirty = canManageServer && (name.trim() !== server.name || color !== server.color)

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await updateServer(server.id, { name, color })
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handleGenerateInvite = async () => {
    setGeneratingInvite(true)
    setInviteError(null)
    setCopied(false)
    try {
      const nextCode = await createInviteCode(server.id)
      setInviteCode(nextCode)
    } catch (err) {
      setInviteError(authErrorMessage(err))
    } finally {
      setGeneratingInvite(false)
    }
  }

  const handleDelete = async () => {
    if (confirmName.trim() !== server.name) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteServer(server.id)
    } catch (err) {
      setDeleteError(authErrorMessage(err))
      setDeleting(false)
    }
  }

  const uploadIcon = async (file: File) => {
    setImageError(null)
    try {
      const url = await prepareImageDataUrl(file, 'serverIcon')
      await updateServer(server.id, { iconUrl: url })
    } catch (err) {
      throw new Error(authErrorMessage(err))
    }
  }

  const uploadBanner = async (file: File) => {
    setImageError(null)
    try {
      const url = await prepareImageDataUrl(file, 'serverBanner')
      await updateServer(server.id, { bannerUrl: url })
    } catch (err) {
      throw new Error(authErrorMessage(err))
    }
  }

  return (
    <div>
      <SectionTitle
        title="Sunucu Genel Bakışı"
        description={canManageServer ? 'Sunucu adını, simgesini, banner görselini ve davet kodunu yönet.' : 'Sunucu bilgilerini ve davet kodunu görüntüle.'}
      />

      <SettingsCard className="overflow-hidden p-0">
        <div className="relative h-28" style={!server.bannerUrl ? { backgroundColor: color } : undefined}>
          {server.bannerUrl && <img src={server.bannerUrl} alt="" className="absolute inset-0 size-full rounded-t-xl object-cover" />}
          {canManageServer && <ImageUploadOverlay label="Sunucu banner görselini değiştir" rounded="xl" onPick={uploadBanner} />}
        </div>
      </SettingsCard>
      {imageError && (
        <p role="alert" className="mt-2 text-xs text-dnd">
          {imageError}
        </p>
      )}

      <SettingsCard className="mt-5">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex flex-col items-center gap-2">
            <div className="relative size-20 overflow-hidden rounded-2xl shadow-lg" style={!server.iconUrl ? { backgroundColor: color } : undefined}>
              {server.iconUrl ? (
                <img src={server.iconUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center text-2xl font-bold text-white">
                  {initials(name || server.name)}
                </span>
              )}
              {canManageServer && <ImageUploadOverlay label="Sunucu simgesini değiştir" rounded="xl" onPick={uploadIcon} />}
            </div>
            <span className="text-xs text-muted-foreground">Sunucu Simgesi</span>
          </div>

          <div className="flex-1 space-y-4">
            <div>
              <label htmlFor="srv-name" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Sunucu Adı
              </label>
              <input
                id="srv-name"
                value={name}
                maxLength={50}
                disabled={!canManageServer}
                onChange={(e) => setName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary disabled:opacity-60"
              />
            </div>

            {canManageServer && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Simge Rengi <span className="font-normal normal-case text-muted-foreground/80">(görsel yüklemediğinde kullanılır)</span>
                </p>
                <ColorSwatches colors={AVATAR_COLORS} value={color} onChange={setColor} />
              </div>
            )}
          </div>
        </div>
      </SettingsCard>

      <SettingsCard className="mt-5">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Kişisel Davet Kodu</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Sana özel bir davet kodu üret. Her yeni kod oluşturduğunda önceki kodun geçersiz olur ve bu kodla katılanlar Head Admin loguna kaydedilir.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-40 flex-1 truncate rounded-lg border border-border bg-panel px-3 py-2 font-mono text-sm">
            {inviteCode ?? 'Henüz kod oluşturulmadı'}
          </code>
          <button
            type="button"
            disabled={generatingInvite}
            onClick={() => void handleGenerateInvite()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
          >
            <RefreshCw className={cn('size-4', generatingInvite && 'animate-spin')} aria-hidden="true" />
            {generatingInvite ? 'Oluşturuluyor...' : inviteCode ? 'Yeni Kod Üret' : 'Kod Oluştur'}
          </button>
          {inviteCode && (
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(inviteCode).catch(() => {})
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-secondary px-3.5 py-2 text-sm font-semibold text-secondary-foreground hover:bg-accent"
            >
              {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              {copied ? 'Kopyalandı' : 'Kopyala'}
            </button>
          )}
        </div>
        {inviteError && (
          <p role="alert" className="mt-2 text-xs text-dnd">
            {inviteError}
          </p>
        )}
      </SettingsCard>

      {canDeleteServer && (
        <SettingsCard className="mt-5 border-dnd/30">
          <p className="text-sm font-bold text-dnd">Tehlikeli Bölge — Sunucuyu Sil</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Sunucuyu silmek kalıcıdır ve geri alınamaz. Onaylamak için sunucunun tam adını (<strong>{server.name}</strong>) aşağıya yaz.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={server.name}
              aria-label="Silme onayı için sunucu adı"
              className="flex-1 rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-dnd"
            />
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting || confirmName.trim() !== server.name}
              className="rounded-lg bg-dnd px-4 py-2 text-sm font-semibold text-white transition-opacity disabled:opacity-40"
            >
              {deleting ? 'Siliniyor...' : 'Sunucuyu Sil'}
            </button>
          </div>
          {deleteError && (
            <p role="alert" className="mt-2 text-xs text-dnd">
              {deleteError}
            </p>
          )}
        </SettingsCard>
      )}

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        error={error}
        onReset={() => {
          setName(server.name)
          setColor(server.color)
          setError(null)
        }}
        onSave={handleSave}
      />
    </div>
  )
}

export function ServerRolesTab({ server }: { server: Server }) {
  const { me, saveServerRoles } = useChat()
  const canManageRoles = hasPermission(server, me.id, 'manage_roles', me.isHeadAdmin)
  const canEditRoleIcon = isServerAdmin(server, me.id, me.isHeadAdmin)
  const isOwner = server.ownerId === me.id || !!me.isHeadAdmin

  const liveOwnerBadge = useOwnerBadgeConfig(server.id)
  const [badgeDraft, setBadgeDraft] = useState<OwnerBadgeConfig>(liveOwnerBadge)
  const [savingBadge, setSavingBadge] = useState(false)
  const [badgeSaved, setBadgeSaved] = useState(false)

  useEffect(() => {
    setBadgeDraft(liveOwnerBadge)
  }, [server.id, liveOwnerBadge])

  const serverRoles = sortRoles(server.roles ?? [])
  const [draftRoles, setDraftRoles] = useState<Role[]>(serverRoles)
  const [selectedId, setSelectedId] = useState<string | null>(serverRoles[0]?.id ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const sorted = sortRoles(server.roles ?? [])
    setDraftRoles(sorted)
    setSelectedId((prev) => (prev && sorted.some((r) => r.id === prev) ? prev : sorted[0]?.id ?? null))
  }, [server.id, server.roles])

  const selected = draftRoles.find((r) => r.id === selectedId) ?? null
  const dirty = canManageRoles && JSON.stringify(sortRoles(draftRoles)) !== JSON.stringify(serverRoles)

  const saveOwnerBadgeConfig = async (nextConfig: OwnerBadgeConfig) => {
    setSavingBadge(true)
    setError(null)
    setBadgeSaved(false)
    const normalized: OwnerBadgeConfig = {
      label: nextConfig.label.trim().slice(0, 24),
      icon: nextConfig.icon,
      color: nextConfig.color,
    }
    try {
      await setDoc(
        doc(getDb(), 'servers', server.id),
        {
          ownerBadge: normalized,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
      setBadgeDraft(normalized)
      setBadgeSaved(true)
      setTimeout(() => setBadgeSaved(false), 2500)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSavingBadge(false)
    }
  }

  const addRole = (preset?: (typeof ROLE_PRESETS)[number]) => {
    const topPos = draftRoles.reduce((max, r) => Math.max(max, r.position), 0)
    const id = `role_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const next: Role = {
      id,
      name: preset ? preset.name : 'Yeni Rol',
      color: preset ? preset.color : AVATAR_COLORS[draftRoles.length % AVATAR_COLORS.length],
      permissions: preset ? [...preset.permissions] : [],
      hoist: preset ? preset.hoist : true,
      position: topPos + 1,
    }
    setDraftRoles((prev) => sortRoles([next, ...prev]))
    setSelectedId(id)
  }

  const updateSelected = (patch: Partial<Role>) => {
    if (!selectedId) return
    setDraftRoles((prev) => prev.map((r) => (r.id === selectedId ? { ...r, ...patch } : r)))
  }

  const togglePerm = (perm: Permission, enabled: boolean) => {
    if (!selected) return
    const next = enabled
      ? [...new Set([...selected.permissions, perm])]
      : selected.permissions.filter((p) => p !== perm)
    updateSelected({ permissions: next })
  }

  const moveRole = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir
    if (targetIdx < 0 || targetIdx >= draftRoles.length) return
    const next = [...draftRoles]
    const [item] = next.splice(idx, 1)
    next.splice(targetIdx, 0, item)
    const total = next.length
    setDraftRoles(next.map((r, i) => ({ ...r, position: total - i })))
  }

  const deleteRole = (id: string) => {
    const next = draftRoles.filter((r) => r.id !== id)
    setDraftRoles(next)
    if (selectedId === id) setSelectedId(next[0]?.id ?? null)
  }

  const uploadRoleIcon = async (file: File) => {
    const url = await prepareImageDataUrl(file, 'roleIcon')
    updateSelected({ iconUrl: url })
  }

  const handleSave = async () => {
    const invalid = draftRoles.find((r) => !r.name.trim())
    if (invalid) {
      setError('Tüm rollerin bir adı olmalı.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const cleaned = sortRoles(draftRoles).map((r) => ({ ...r, name: r.name.trim().slice(0, 32) }))
      await saveServerRoles(server.id, cleaned, server.memberRoles ?? {})
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const roleMemberCount = (roleId: string) =>
    server.members.filter((uid) => (server.memberRoles?.[uid] ?? []).includes(roleId)).length

  return (
    <div>
      <SectionTitle
        title="Roller ve Yetkilendirme"
        description={
          canManageRoles
            ? 'Discord tarzı özel roller oluştur, renk, simge ve yetki anahtarlarını belirle. Her üye aynı anda yalnızca tek bir role sahip olabilir.'
            : 'Bu sunucudaki rolleri ve yetkileri görüntülüyorsun.'
        }
      />

      {isOwner && (
        <SettingsCard className="mb-5 flex flex-col gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Kurucu Rozeti</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Rozet yazısını (boş bırakırsanız yalnızca ikon görünür), simgesini ve rengini özelleştirin.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel px-4 py-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Önizleme</span>
              <div className="flex items-center gap-3">
                <OwnerBadge overrideConfig={badgeDraft} />
                <OwnerBadge overrideConfig={badgeDraft} compact />
              </div>
            </div>
            <button
              type="button"
              disabled={savingBadge}
              onClick={() => {
                setBadgeDraft(DEFAULT_OWNER_BADGE)
                void saveOwnerBadgeConfig(DEFAULT_OWNER_BADGE)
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
                placeholder="ör. Kurucu, Sahip veya boş"
                className="rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium">
              Rozet simgesi
              <select
                value={badgeDraft.icon}
                onChange={(e) =>
                  setBadgeDraft((prev) => ({ ...prev, icon: e.target.value as OwnerBadgeIcon }))
                }
                className="rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              >
                {ownerIconOptions.map((opt) => (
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
              {ownerColorOptions.map((c) => {
                const selectedColor = badgeDraft.color === c.value
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setBadgeDraft((prev) => ({ ...prev, color: c.value }))}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      selectedColor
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
              onClick={() => void saveOwnerBadgeConfig(badgeDraft)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
            >
              <Save className="size-4" aria-hidden="true" />
              {savingBadge ? 'Kaydediliyor...' : 'Rozeti Kaydet'}
            </button>
            {badgeSaved && <span className="text-xs font-semibold text-online">Kaydedildi</span>}
          </div>
        </SettingsCard>
      )}

      {canManageRoles && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => addRole()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground"
          >
            <Plus className="size-4" aria-hidden="true" />
            Rol Oluştur
          </button>
          {ROLE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => addRole(preset)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:border-primary/50 hover:text-foreground"
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: preset.color }} aria-hidden="true" />+ {preset.label}
            </button>
          ))}
        </div>
      )}

      {draftRoles.length === 0 ? (
        <SettingsCard className="py-10 text-center">
          <Shield className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
          <p className="mt-3 font-semibold">Henüz hiç rol oluşturulmadı</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {canManageRoles
              ? 'Yukarıdan yeni bir rol veya hazır Yönetici / Moderatör şablonu ekleyebilirsin.'
              : 'Sunucu kurucusu henüz rol oluşturmamış.'}
          </p>
        </SettingsCard>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
          <SettingsCard className="p-2 sm:p-2">
            <ul className="flex flex-col gap-1" aria-label="Rol listesi">
              {draftRoles.map((role, idx) => {
                const active = role.id === selectedId
                return (
                  <li key={role.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedId(role.id)}
                      className={cn(
                        'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors',
                        active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                      )}
                    >
                      {role.iconUrl ? (
                        <img src={role.iconUrl} alt="" className="size-3.5 shrink-0 rounded-sm object-cover" />
                      ) : (
                        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: role.color }} aria-hidden="true" />
                      )}
                      <span className="truncate">{role.name || 'Adsız Rol'}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{roleMemberCount(role.id)}</span>
                    </button>
                    {canManageRoles && draftRoles.length > 1 && (
                      <div className="flex flex-col">
                        <button
                          type="button"
                          onClick={() => moveRole(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Yukarı taşı"
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowUp className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRole(idx, 1)}
                          disabled={idx === draftRoles.length - 1}
                          aria-label="Aşağı taşı"
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowDown className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </SettingsCard>

          {selected && (
            <div className="flex flex-col gap-5">
              <SettingsCard>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="size-3.5 rounded-full" style={{ backgroundColor: selected.color }} aria-hidden="true" />
                    <h3 className="font-bold">{selected.name || 'Rol Düzenle'}</h3>
                  </div>
                  {canManageRoles && (
                    <button
                      type="button"
                      onClick={() => deleteRole(selected.id)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-dnd hover:bg-dnd/15"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Rolü Sil
                    </button>
                  )}
                </div>

                <div className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="role-name" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Rol Adı
                    </label>
                    <input
                      id="role-name"
                      value={selected.name}
                      maxLength={32}
                      disabled={!canManageRoles}
                      onChange={(e) => updateSelected({ name: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary disabled:opacity-60"
                    />
                  </div>

                  <div className="flex flex-wrap items-start gap-6">
                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Rol Rengi</p>
                      {canManageRoles ? (
                        <ColorSwatches colors={AVATAR_COLORS} value={selected.color} onChange={(color) => updateSelected({ color })} />
                      ) : (
                        <span className="inline-block size-6 rounded-full" style={{ backgroundColor: selected.color }} />
                      )}
                    </div>

                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Rol Rozeti <span className="font-normal normal-case text-muted-foreground/80">(yalnızca kurucu/yönetici)</span>
                      </p>
                      <div className="flex items-center gap-2">
                        <div className="relative size-10 overflow-hidden rounded-lg border border-border bg-panel">
                          {selected.iconUrl ? (
                            <img src={selected.iconUrl} alt="" className="size-full object-cover" />
                          ) : (
                            <span
                              className="flex size-full items-center justify-center"
                              style={{ backgroundColor: `${selected.color}22` }}
                            >
                              <Shield className="size-4" style={{ color: selected.color }} aria-hidden="true" />
                            </span>
                          )}
                          {canEditRoleIcon && <ImageUploadOverlay label="Rol rozeti yükle" rounded="xl" onPick={uploadRoleIcon} />}
                        </div>
                        {canEditRoleIcon && selected.iconUrl && (
                          <button
                            type="button"
                            onClick={() => updateSelected({ iconUrl: '' })}
                            className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-dnd"
                          >
                            Kaldır
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-border pt-3">
                    <SettingRow
                      label="Üyeleri ayrı kategoride göster"
                      description="Açıkken bu role sahip çevrimiçi üyeler sağdaki üye listesinde kendi rol başlığı altında gruplanır."
                    >
                      <ToggleSwitch
                        label="Üyeleri ayrı kategoride göster"
                        checked={!!selected.hoist}
                        onChange={(v) => canManageRoles && updateSelected({ hoist: v })}
                      />
                    </SettingRow>
                  </div>
                </div>
              </SettingsCard>

              <SettingsCard className="divide-y divide-border">
                <p className="pb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">İzinler</p>
                {PERMISSION_LIST.map((perm) => {
                  const enabled = selected.permissions.includes(perm.id)
                  return (
                    <SettingRow key={perm.id} label={perm.label} description={perm.description}>
                      <ToggleSwitch
                        label={perm.label}
                        checked={enabled}
                        onChange={(v) => canManageRoles && togglePerm(perm.id, v)}
                      />
                    </SettingRow>
                  )
                })}
              </SettingsCard>
            </div>
          )}
        </div>
      )}

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        error={error}
        onReset={() => {
          setDraftRoles(serverRoles)
          setError(null)
        }}
        onSave={handleSave}
      />
    </div>
  )
}

export function ServerChannelsTab({ server }: { server: Server }) {
  const { me, view, channels, createChannel, deleteChannel } = useChat()
  const canManageChannels = hasPermission(server, me.id, 'manage_channels', me.isHeadAdmin)
  const viewingThisServer = view.kind === 'channel' && view.serverId === server.id
  const [name, setName] = useState('')
  const [type, setType] = useState<'text' | 'voice'>('text')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setPending(true)
    setError(null)
    try {
      await createChannel(server.id, name, type)
      setName('')
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <div>
      <SectionTitle title="Kanallar" description="Sunucudaki metin ve sesli kanalları görüntüle veya düzenle." />

      {canManageChannels && (
        <SettingsCard className="mb-5">
          <form onSubmit={handleCreate} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="new-ch-name" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Yeni Kanal Adı
              </label>
              <input
                id="new-ch-name"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === 'text' ? 'duyurular' : 'Oyun Odası'}
                className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="new-ch-type" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Tür
              </label>
              <select
                id="new-ch-type"
                value={type}
                onChange={(e) => setType(e.target.value === 'voice' ? 'voice' : 'text')}
                className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="text">Metin</option>
                <option value="voice">Sesli</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={pending || !name.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
            >
              <Plus className="size-4" aria-hidden="true" />
              Ekle
            </button>
          </form>
          {error && (
            <p role="alert" className="mt-2 text-xs text-dnd">
              {error}
            </p>
          )}
        </SettingsCard>
      )}

      <SettingsCard>
        {!viewingThisServer ? (
          <p className="text-sm text-muted-foreground">Kanal listesini görmek için önce bu sunucuyu seç.</p>
        ) : channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">Bu sunucuda henüz kanal yok.</p>
        ) : (
          <ul className="divide-y divide-border">
            {channels.map((ch) => {
              const Icon = ch.type === 'text' ? Hash : Volume2
              return (
                <li key={ch.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{ch.name}</p>
                    <p className="text-xs text-muted-foreground">{ch.category}</p>
                  </div>
                  {canManageChannels && channels.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteChannel(server.id, ch.id).catch((err) => setError(authErrorMessage(err)))}
                      aria-label={`${ch.name} kanalını sil`}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-dnd/15 hover:text-dnd"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </SettingsCard>
    </div>
  )
}

export function ServerMembersTab({ server }: { server: Server }) {
  const { me, assignMemberRole, kickMember, banMember, setMemberTimeout, transferOwnership } = useChat()
  const users = useUsers(server.members)
  const members = server.members.map((id) => users[id]).filter(Boolean)
  const allRoles = sortRoles(server.roles ?? [])
  const canManageRoles = hasPermission(server, me.id, 'manage_roles', me.isHeadAdmin)
  const canModerateMembers = hasPermission(server, me.id, 'moderate_members', me.isHeadAdmin)
  const canKick = hasPermission(server, me.id, 'kick_members', me.isHeadAdmin)
  const canBan = hasPermission(server, me.id, 'ban_members', me.isHeadAdmin)
  const canTransferOwner = server.ownerId === me.id || !!me.isHeadAdmin

  const [editingUid, setEditingUid] = useState<string | null>(null)
  const [mutingUid, setMutingUid] = useState<string | null>(null)
  const [busyUid, setBusyUid] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  const pickMemberRole = async (uid: string, roleId: string) => {
    setBusyUid(uid)
    setError(null)
    try {
      await assignMemberRole(server.id, uid, roleId)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  const handleKick = async (u: { id: string; name: string }) => {
    if (!window.confirm(`${u.name} adlı üyeyi sunucudan atmak istediğine emin misin?`)) return
    setBusyUid(u.id)
    setError(null)
    try {
      await kickMember(server.id, u.id)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  const handleBan = async (u: { id: string; name: string }) => {
    if (!window.confirm(`${u.name} adlı üyeyi sunucudan kalıcı olarak yasaklamak istediğine emin misin?`)) return
    const reasonInput = window.prompt('Yasaklama sebebi (isteğe bağlı):') ?? ''
    setBusyUid(u.id)
    setError(null)
    try {
      await banMember(server.id, u.id, reasonInput)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  const handleTimeout = async (uid: string, durationMs: number | null) => {
    setBusyUid(uid)
    setError(null)
    try {
      await setMemberTimeout(server.id, uid, durationMs)
      setMutingUid(null)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  const handleTransferOwnership = async (u: { id: string; name: string }) => {
    if (!window.confirm(`${u.name} adlı üyeye sunucu kuruculuğunu devretmek istediğine emin misin?`)) return
    setBusyUid(u.id)
    setError(null)
    try {
      await transferOwnership(server.id, u.id)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  return (
    <div>
      <SectionTitle
        title={`Üyeler — ${server.members.length}`}
        description="Üyelerin rollerini, geçici susturma sürelerini, atma/yasaklama işlemlerini ve kuruculuk devrini yönet."
      />
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-dnd/15 px-3 py-2 text-xs text-dnd">
          {error}
        </p>
      )}
      <SettingsCard>
        <ul className="divide-y divide-border">
          {members.map((u) => {
            const isOwner = u.id === server.ownerId
            const isSelf = u.id === me.id
            const assigned = getMemberRoles(server, u.id)
            const topRole = getTopRole(server, u.id)
            const isEditing = editingUid === u.id
            const isMuting = mutingUid === u.id
            const mutedUntil = server.timeouts?.[u.id] ?? 0
            const isMuted = mutedUntil > now

            return (
              <li key={u.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-3">
                  <UserAvatar user={u} size="sm" ringClass="ring-card" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 truncate text-sm font-semibold">
                      <span style={{ color: topRole?.color }}>{u.name}</span>
                      {u.isHeadAdmin && <HeadAdminBadge compact />}
                      {isOwner && <OwnerBadge serverId={server.id} compact />}
                      {isMuted && (
                        <span className="inline-flex items-center gap-1 rounded bg-dnd/15 px-1.5 py-0.5 text-[10px] font-semibold text-dnd">
                          <Clock className="size-3" aria-hidden="true" />
                          Susturuldu ({formatRemainingTimeout(mutedUntil, now)})
                        </span>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      @{u.handle} • {u.activity || statusLabel[u.status]}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {assigned.map((role) => (
                      <span
                        key={role.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-2.5 py-0.5 text-xs font-medium"
                      >
                        {role.iconUrl ? (
                          <img src={role.iconUrl} alt="" className="size-3 rounded-sm object-cover" />
                        ) : (
                          <span className="size-2 rounded-full" style={{ backgroundColor: role.color }} aria-hidden="true" />
                        )}
                        {role.name}
                      </span>
                    ))}

                    {canManageRoles && allRoles.length > 0 && !isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          setMutingUid(null)
                          setEditingUid(isEditing ? null : u.id)
                        }}
                        disabled={busyUid === u.id}
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                        Rol
                      </button>
                    )}

                    {canModerateMembers && !isOwner && !isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUid(null)
                          setMutingUid(isMuting ? null : u.id)
                        }}
                        disabled={busyUid === u.id}
                        aria-label={`${u.name} üyesini sustur`}
                        title="Geçici Sustur"
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-accent disabled:opacity-40',
                          isMuted ? 'text-dnd' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Clock className="size-3.5" aria-hidden="true" />
                        Sustur
                      </button>
                    )}

                    {canTransferOwner && !isOwner && !isSelf && (
                      <button
                        type="button"
                        onClick={() => void handleTransferOwnership(u)}
                        disabled={busyUid === u.id}
                        aria-label={`${u.name} üyesine kuruculuğu devret`}
                        title="Kuruculuğu Devret"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-400 hover:bg-amber-400/15 disabled:opacity-40"
                      >
                        <Crown className="size-3.5" aria-hidden="true" />
                        Devret
                      </button>
                    )}

                    {canKick && !isOwner && !isSelf && (
                      <button
                        type="button"
                        onClick={() => handleKick(u)}
                        disabled={busyUid === u.id}
                        aria-label={`${u.name} üyesini at`}
                        title="Sunucudan At"
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-dnd/15 hover:text-dnd disabled:opacity-40"
                      >
                        <UserMinus className="size-4" aria-hidden="true" />
                      </button>
                    )}

                    {canBan && !isOwner && !isSelf && (
                      <button
                        type="button"
                        onClick={() => void handleBan(u)}
                        disabled={busyUid === u.id}
                        aria-label={`${u.name} üyesini yasakla`}
                        title="Sunucudan Yasakla"
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-dnd/15 hover:text-dnd disabled:opacity-40"
                      >
                        <Ban className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && canManageRoles && !isSelf && (
                  <div className="mt-3 flex flex-wrap gap-1.5 rounded-lg border border-border bg-panel p-2.5" role="radiogroup" aria-label={`${u.name} için rol seç`}>
                    {allRoles.map((role) => {
                      const hasIt = assigned.some((r) => r.id === role.id)
                      return (
                        <button
                          key={role.id}
                          type="button"
                          role="radio"
                          aria-checked={hasIt}
                          disabled={busyUid === u.id}
                          onClick={() => pickMemberRole(u.id, role.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                            hasIt ? 'border-primary bg-primary/15 text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {role.iconUrl ? (
                            <img src={role.iconUrl} alt="" className="size-3 rounded-sm object-cover" />
                          ) : (
                            <span className="size-2 rounded-full" style={{ backgroundColor: role.color }} aria-hidden="true" />
                          )}
                          <span>{role.name}</span>
                          {hasIt && <Check className="size-3 text-primary" aria-hidden="true" />}
                        </button>
                      )
                    })}
                  </div>
                )}

                {isMuting && canModerateMembers && !isOwner && !isSelf && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-panel p-2.5">
                    <span className="mr-1 text-xs font-semibold text-muted-foreground">Susturma süresi:</span>
                    {TIMEOUT_DURATIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        disabled={busyUid === u.id}
                        onClick={() => void handleTimeout(u.id, opt.ms)}
                        className="rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium hover:border-primary hover:text-foreground disabled:opacity-40"
                      >
                        {opt.label}
                      </button>
                    ))}
                    {isMuted && (
                      <button
                        type="button"
                        disabled={busyUid === u.id}
                        onClick={() => void handleTimeout(u.id, null)}
                        className="rounded-md bg-dnd/15 px-2.5 py-1 text-xs font-semibold text-dnd hover:bg-dnd hover:text-white disabled:opacity-40"
                      >
                        Susturmayı Kaldır
                      </button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </SettingsCard>
    </div>
  )
}

export function ServerBansTab({ server }: { server: Server }) {
  const { me, unbanMember } = useChat()
  const canBan = hasPermission(server, me.id, 'ban_members', me.isHeadAdmin)
  const bannedIds = Array.from(new Set(server.bannedMembers ?? []))
  const allLookupIds = Array.from(
    new Set([
      ...bannedIds,
      ...Object.values(server.bannedMeta ?? {})
        .map((m) => m?.by)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ]),
  )
  const users = useUsers(allLookupIds)
  const [busyUid, setBusyUid] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!canBan) {
    return (
      <SettingsCard className="py-10 text-center">
        <Ban className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 font-semibold">Yetkin bulunmuyor</p>
        <p className="mt-1 text-sm text-muted-foreground">Yasaklananlar listesini yalnızca yetkili kullanıcılar görebilir.</p>
      </SettingsCard>
    )
  }

  const handleUnban = async (targetUid: string) => {
    const label = users[targetUid]?.name ?? targetUid
    if (!window.confirm(`${label} kullanıcısının yasağını kaldırmak istediğine emin misin?`)) return
    setBusyUid(targetUid)
    setError(null)
    try {
      await unbanMember(server.id, targetUid)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setBusyUid(null)
    }
  }

  return (
    <div>
      <SectionTitle
        title={`Yasaklananlar — ${bannedIds.length}`}
        description="Sunucudan yasaklanan kullanıcıları görüntüle ve yasağı kaldır."
      />
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-dnd/15 px-3 py-2 text-xs text-dnd">
          {error}
        </p>
      )}
      <SettingsCard>
        {bannedIds.length === 0 ? (
          <div className="py-8 text-center">
            <Ban className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
            <p className="mt-3 font-semibold">Yasaklanan kullanıcı yok</p>
            <p className="mt-1 text-sm text-muted-foreground">Bu sunucuda aktif bir yasak kaydı bulunmuyor.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {bannedIds.map((targetUid) => {
              const u = users[targetUid]
              const meta = server.bannedMeta?.[targetUid]
              const actorName = meta?.by ? users[meta.by]?.name ?? meta.by : null

              return (
                <li key={targetUid} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar user={u} size="sm" ringClass="ring-card" showStatus={false} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{u?.name ?? targetUid}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {u?.handle ? `@${u.handle}` : targetUid}
                        {meta?.reason ? ` • Sebep: ${meta.reason}` : ''}
                        {actorName ? ` • İşlem: ${actorName}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyUid === targetUid}
                    onClick={() => void handleUnban(targetUid)}
                    className="rounded-lg border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground hover:bg-accent disabled:opacity-40"
                  >
                    {busyUid === targetUid ? 'Kaldırılıyor...' : 'Yasağı Kaldır'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </SettingsCard>
    </div>
  )
}

function EmojiRow({
  emoji,
  canManage,
  onRename,
  onDelete,
}: {
  emoji: ServerEmoji
  canManage: boolean
  onRename: (emojiId: string, name: string) => Promise<void>
  onDelete: (emojiId: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(emoji.name)
  const [busy, setBusy] = useState(false)
  const [rowError, setRowError] = useState<string | null>(null)

  useEffect(() => {
    setDraftName(emoji.name)
  }, [emoji.name])

  const saveRename = async () => {
    const clean = normalizeEmojiName(draftName)
    if (clean.length < 2) {
      setRowError('Emoji adı en az 2 karakter olmalı.')
      return
    }
    if (clean === emoji.name) {
      setEditing(false)
      return
    }
    setBusy(true)
    setRowError(null)
    try {
      await onRename(emoji.id, clean)
      setEditing(false)
    } catch (err) {
      setRowError(authErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setRowError(null)
    try {
      await onDelete(emoji.id)
    } catch (err) {
      setRowError(authErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <li className="py-2.5 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-panel p-1">
          <img src={emoji.imageUrl} alt={emoji.name} className="size-8 object-contain" />
        </span>

        <div className="min-w-0 flex-1">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void saveRename()
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                value={draftName}
                maxLength={32}
                onChange={(e) => setDraftName(e.target.value)}
                aria-label="Emoji adı"
                className="min-w-36 flex-1 rounded-md border border-border bg-input px-2.5 py-1 text-sm outline-none focus:border-primary"
                autoFocus
              />
              <button
                type="submit"
                disabled={busy}
                aria-label="Kaydet"
                className="inline-flex items-center gap-1 rounded-md bg-online px-2.5 py-1 text-xs font-semibold text-background disabled:opacity-50"
              >
                <Check className="size-3.5" aria-hidden="true" />
                Kaydet
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDraftName(emoji.name)
                  setRowError(null)
                  setEditing(false)
                }}
                aria-label="İptal"
                className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <p className="truncate font-mono text-sm font-semibold">:{emoji.name}:</p>
          )}
        </div>

        {canManage && !editing && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(true)}
              aria-label={`${emoji.name} emojisini adlandır`}
              title="Adlandır"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Pencil className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              aria-label={`${emoji.name} emojisini sil`}
              title="Sil"
              className="rounded-md p-1.5 text-muted-foreground hover:bg-dnd/15 hover:text-dnd disabled:opacity-40"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {rowError && (
        <p role="alert" className="mt-1.5 text-xs text-dnd">
          {rowError}
        </p>
      )}
    </li>
  )
}

export function ServerEmojisTab({ server }: { server: Server }) {
  const { me, addServerEmoji, renameServerEmoji, deleteServerEmoji } = useChat()
  const emojis = useServerEmojis(server.id)
  const canManageEmojis = isServerAdmin(server, me.id, me.isHeadAdmin)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [emojiName, setEmojiName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null)
      return
    }
    const objectUrl = URL.createObjectURL(selectedFile)
    setPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [selectedFile])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setError(null)
    setSelectedFile(file)
    const baseName = file.name.replace(/\.[^.]+$/, '')
    const suggested = normalizeEmojiName(baseName)
    if (!emojiName.trim() && suggested) {
      setEmojiName(suggested)
    }
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedFile) {
      setError('Önce bir emoji görseli seçmelisin.')
      return
    }
    const clean = normalizeEmojiName(emojiName)
    if (clean.length < 2) {
      setError('Emoji adı en az 2 karakter olmalı.')
      return
    }
    setUploading(true)
    setError(null)
    try {
      await addServerEmoji(server.id, clean, selectedFile)
      setSelectedFile(null)
      setEmojiName('')
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div>
      <SectionTitle
        title={`Özel Emojiler — ${emojis.length}`}
        description={
          canManageEmojis
            ? 'Sunucuya sınırsız sayıda özel emoji yükle, adlandır veya kaldır. Yalnızca sunucu kurucusu ve yöneticiler düzenleyebilir.'
            : 'Bu sunucudaki özel emojileri görüntülüyorsun. Yalnızca sunucu kurucusu ve yöneticiler emoji ekleyip düzenleyebilir.'
        }
      />

      {canManageEmojis && (
        <SettingsCard className="mb-5">
          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-border bg-panel text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                  aria-label="Emoji görseli seç"
                >
                  {previewUrl ? (
                    <img src={previewUrl} alt="" className="size-12 object-contain" />
                  ) : (
                    <Upload className="size-5" aria-hidden="true" />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <div className="text-xs text-muted-foreground">
                  <p className="font-semibold text-foreground">{selectedFile ? selectedFile.name : 'Görsel Seç'}</p>
                  <p>PNG, WEBP, JPG veya GIF</p>
                </div>
              </div>

              <div className="flex-1">
                <label htmlFor="new-emoji-name" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Emoji Adı
                </label>
                <input
                  id="new-emoji-name"
                  value={emojiName}
                  maxLength={32}
                  onChange={(e) => setEmojiName(e.target.value)}
                  placeholder="ör. cay_keyfi"
                  className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </div>

              <button
                type="submit"
                disabled={uploading || !selectedFile || normalizeEmojiName(emojiName).length < 2}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-40"
              >
                <Plus className="size-4" aria-hidden="true" />
                {uploading ? 'Yükleniyor...' : 'Emoji Ekle'}
              </button>
            </div>
            {error && (
              <p role="alert" className="text-xs text-dnd">
                {error}
              </p>
            )}
          </form>
        </SettingsCard>
      )}

      <SettingsCard>
        {emojis.length === 0 ? (
          <div className="py-8 text-center">
            <SmilePlus className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
            <p className="mt-3 font-semibold">Henüz özel emoji eklenmemiş</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {canManageEmojis
                ? 'Yukarıdan görsel seçip ad vererek sunucuna ilk özel emojini ekleyebilirsin.'
                : 'Sunucu kurucusu veya yöneticiler henüz özel emoji eklememiş.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {emojis.map((emoji) => (
              <EmojiRow
                key={emoji.id}
                emoji={emoji}
                canManage={canManageEmojis}
                onRename={(id, nextName) => renameServerEmoji(server.id, id, nextName)}
                onDelete={(id) => deleteServerEmoji(server.id, id)}
              />
            ))}
          </ul>
        )}
      </SettingsCard>
    </div>
  )
}