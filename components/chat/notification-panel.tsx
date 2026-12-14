'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertTriangle, AtSign, CornerUpLeft, Megaphone, MessageSquare, Trash2, X } from 'lucide-react'
import { useChat, useUsers } from './store'
import { useNotifications, type ReplyNotification } from './notifications'
import { UserAvatar } from './user-avatar'

const fmt = (ms: number) =>
  new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Section({ icon: Icon, title, children }: { icon: typeof Megaphone; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {title}
      </h3>
      {children}
    </section>
  )
}

export function NotificationPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [confirmClearAll, setConfirmClearAll] = useState(false)

  const { openDm, openChannel } = useChat()
  const {
    dmItems,
    replyItems,
    announcements,
    systemAlerts,
    markDmRead,
    markReplyRead,
    markAllSeen,
    dismissDm,
    dismissReply,
    dismissAnnouncement,
    dismissSystemAlert,
    clearAllNotifications,
  } = useNotifications()

  const trackedUserIds = useMemo(
    () => Array.from(new Set([...dmItems.map((d) => d.partnerId), ...replyItems.map((r) => r.authorId)])),
    [dmItems, replyItems],
  )
  const users = useUsers(trackedUserIds)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      markAllSeen()
      setConfirmClearAll(false)
    }
    if (!open && d.open) {
      setConfirmClearAll(false)
      d.close()
    }
  }, [open, markAllSeen])

  const openDmNotification = (dmId: string) => {
    markDmRead(dmId)
    onClose()
    openDm(dmId)
  }

  const openReplyNotification = (item: ReplyNotification) => {
    markReplyRead(item.id)
    onClose()
    if (item.kind === 'channel' && item.serverId && item.channelId) {
      openChannel(item.serverId, item.channelId)
    } else if (item.kind === 'dm' && item.dmId) {
      openDm(item.dmId)
    }
  }

  const handleDeleteDm = (e: React.MouseEvent, dmId: string) => {
    e.stopPropagation()
    dismissDm(dmId)
  }

  const handleDeleteReply = (e: React.MouseEvent, replyId: string) => {
    e.stopPropagation()
    dismissReply(replyId)
  }

  const handleDeleteAnnouncement = async (announcementId: string) => {
    await dismissAnnouncement(announcementId)
  }

  const handleDeleteAlert = (alertId: string) => {
    dismissSystemAlert(alertId)
  }

  const handleConfirmClearAll = async () => {
    await clearAllNotifications()
    setConfirmClearAll(false)
  }

  const isEmpty =
    dmItems.length === 0 && replyItems.length === 0 && announcements.length === 0 && systemAlerts.length === 0

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={`${id}-title`}
      className="m-auto w-[min(94vw,480px)] rounded-2xl border border-border bg-sidebar p-0 text-foreground backdrop:bg-black/70"
    >
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <h2 id={`${id}-title`} className="text-lg font-bold">
            Bildirimler
          </h2>

          <div className="flex items-center gap-2">
            {!isEmpty && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-dnd/40 bg-dnd/10 px-2.5 py-1 text-xs font-semibold text-dnd hover:bg-dnd hover:text-white"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Tümünü Sil
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="rounded-md p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {confirmClearAll && (
          <div className="flex items-center justify-between gap-3 border-b border-border bg-dnd/10 px-5 py-3 text-xs">
            <span className="font-medium text-foreground">Tüm bildirimler silinsin mi?</span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="rounded-md border border-border bg-background px-2.5 py-1 font-medium text-foreground hover:bg-accent/60"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmClearAll()}
                className="rounded-md bg-dnd px-2.5 py-1 font-medium text-white hover:opacity-90"
              >
                Evet, Sil
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-6 overflow-y-auto px-5 py-4">
          {isEmpty && <p className="py-6 text-center text-sm text-muted-foreground">Şu an gösterilecek bir bildirim yok.</p>}

          {replyItems.length > 0 && (
            <Section icon={CornerUpLeft} title="Yanıtlar ve Bahsetmeler">
              <ul className="flex flex-col gap-1">
                {replyItems.map((r) => {
                  const author = users[r.authorId]
                  const sourceLabel =
                    r.kind === 'channel'
                      ? `${r.serverName ?? 'Sunucu'} · #${r.channelName ?? 'kanal'}`
                      : 'Özel Mesaj'
                  return (
                    <li
                      key={r.id}
                      className="flex items-center gap-2 rounded-lg pr-1 hover:bg-accent/60"
                    >
                      <button
                        type="button"
                        onClick={() => openReplyNotification(r)}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left"
                      >
                        <UserAvatar user={author} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            <span className="truncate">{author?.name ?? 'Kullanıcı'}</span>
                            <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              {sourceLabel}
                            </span>
                            {r.mention && (
                              <span
                                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground"
                                title="Senden bahsetti"
                              >
                                <AtSign className="size-2.5" aria-hidden="true" />
                                bahsetme
                              </span>
                            )}
                          </span>
                          <span className="block truncate text-xs text-foreground/85">{r.text || '(yanıt)'}</span>
                          {r.replySnippet && (
                            <span className="block truncate text-[11px] text-muted-foreground">
                              Yanıtlanan: {r.replySnippet}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{fmt(r.ts)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleDeleteReply(e, r.id)}
                        aria-label="Yanıt bildirimini sil"
                        title="Sil"
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-1 text-xs font-medium text-dnd hover:bg-dnd hover:text-white"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        <span>Sil</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </Section>
          )}

          {dmItems.length > 0 && (
            <Section icon={MessageSquare} title="Yeni Mesajlar">
              <ul className="flex flex-col gap-1">
                {dmItems.map((d) => {
                  const partner = users[d.partnerId]
                  return (
                    <li
                      key={d.dmId}
                      className="flex items-center gap-2 rounded-lg pr-1 hover:bg-accent/60"
                    >
                      <button
                        type="button"
                        onClick={() => openDmNotification(d.dmId)}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left"
                      >
                        <UserAvatar user={partner} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{partner?.name ?? 'Kullanıcı'}</span>
                          <span className="block truncate text-xs text-muted-foreground">{d.text || '(mesaj)'}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{fmt(d.ts)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleDeleteDm(e, d.dmId)}
                        aria-label="Mesaj bildirimini sil"
                        title="Sil"
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-1 text-xs font-medium text-dnd hover:bg-dnd hover:text-white"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        <span>Sil</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </Section>
          )}

          {announcements.length > 0 && (
            <Section icon={Megaphone} title="Duyurular">
              <ul className="flex flex-col gap-2">
                {announcements.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 rounded-lg bg-panel px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap break-words text-sm">{a.text}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">{fmt(a.ts)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAnnouncement(a.id)}
                      aria-label="Duyuruyu sil"
                      title="Sil"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-background/80 px-2 py-1 text-xs font-medium text-dnd hover:bg-dnd hover:text-white"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>Sil</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {systemAlerts.length > 0 && (
            <Section icon={AlertTriangle} title="Sistem Uyarıları">
              <ul className="flex flex-col gap-2">
                {systemAlerts.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-2 rounded-lg bg-dnd/10 px-3 py-2 text-sm text-dnd">
                    <div className="min-w-0 flex-1">
                      <span>{s.text}</span>
                      <span className="ml-2 text-[11px] text-dnd/70">{fmt(s.ts)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAlert(s.id)}
                      aria-label="Sistem uyarısını sil"
                      title="Sil"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-dnd/30 bg-background/80 px-2 py-1 text-xs font-medium text-dnd hover:bg-dnd hover:text-white"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>Sil</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </dialog>
  )
}