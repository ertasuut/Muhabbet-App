'use client'

import { useEffect, useId, useRef } from 'react'
import { AlertTriangle, Megaphone, MessageSquare, X } from 'lucide-react'
import { useChat, useUsers } from './store'
import { useNotifications } from './notifications'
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
  const { openDm } = useChat()
  const { dmItems, announcements, systemAlerts, markDmRead, markAllSeen } = useNotifications()
  const users = useUsers(dmItems.map((d) => d.partnerId))

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      markAllSeen()
    }
    if (!open && d.open) d.close()
  }, [open, markAllSeen])

  const openDmNotification = (dmId: string) => {
    markDmRead(dmId)
    onClose()
    openDm(dmId)
  }

  const isEmpty = dmItems.length === 0 && announcements.length === 0 && systemAlerts.length === 0

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={`${id}-title`}
      className="m-auto w-[min(94vw,480px)] rounded-2xl border border-border bg-sidebar p-0 text-foreground backdrop:bg-black/70"
    >
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
          <h2 id={`${id}-title`} className="text-lg font-bold">
            Bildirimler
          </h2>
          <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-6 overflow-y-auto px-5 py-4">
          {isEmpty && <p className="py-6 text-center text-sm text-muted-foreground">Şu an gösterilecek bir bildirim yok.</p>}

          {dmItems.length > 0 && (
            <Section icon={MessageSquare} title="Yeni Mesajlar">
              <ul className="flex flex-col gap-1">
                {dmItems.map((d) => {
                  const partner = users[d.partnerId]
                  return (
                    <li key={d.dmId}>
                      <button
                        type="button"
                        onClick={() => openDmNotification(d.dmId)}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent/60"
                      >
                        <UserAvatar user={partner} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{partner?.name ?? 'Kullanıcı'}</span>
                          <span className="block truncate text-xs text-muted-foreground">{d.text || '(mesaj)'}</span>
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">{fmt(d.ts)}</span>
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
                  <li key={a.id} className="rounded-lg bg-panel px-3 py-2">
                    <p className="whitespace-pre-wrap break-words text-sm">{a.text}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{fmt(a.ts)}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {systemAlerts.length > 0 && (
            <Section icon={AlertTriangle} title="Sistem Uyarıları">
              <ul className="flex flex-col gap-2">
                {systemAlerts.map((s) => (
                  <li key={s.id} className="rounded-lg bg-dnd/10 px-3 py-2 text-sm text-dnd">
                    {s.text}
                    <span className="ml-2 text-[11px] text-dnd/70">{fmt(s.ts)}</span>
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
