'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Loader2, MessageCircle, Pencil, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getMemberRoles } from '@/lib/permissions'
import { statusLabel, effectiveStatus, formatLastSeen, type Status, type UserProfile } from '@/lib/types'
import { useChat } from './store'
import { UserAvatar } from './user-avatar'
import { usePresenceNow } from './presence'
import { HeadAdminBadge } from './head-admin-badge'
import { OwnerBadge } from './owner-badge'
import { UserProfileCardContext } from './user-profile-context'

const STATUS_DOT: Record<Status, string> = {
  online: 'bg-online',
  idle: 'bg-idle',
  dnd: 'bg-dnd',
  offline: 'bg-offline',
}

/**
 * Uygulama içindeki tüm profil görsellerinin (UserAvatar) açtığı kullanıcı
 * profil kartını yönetir. Tek bir kart açık tutulur; yeni bir avatar tıklanınca
 * içerik güncellenir.
 */
export function UserProfileCardProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const openProfile = useCallback((user: UserProfile) => setProfile(user), [])

  return (
    <UserProfileCardContext.Provider value={{ openProfile }}>
      {children}
      {profile && <UserProfileCard user={profile} onClose={() => setProfile(null)} />}
    </UserProfileCardContext.Provider>
  )
}

function UserProfileCard({ user: initialUser, onClose }: { user: UserProfile; onClose: () => void }) {
  const { users, servers, me, view, startDm, openSettings } = useChat()
  const user = users[initialUser.id] ?? initialUser
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // İlk odaklanan öğe kapatma düğmesi olmasın; kartın kendisine odaklan.
    dialog.focus()
  }, [])

  // Kart, açıldığı bağlama göre sunucu rollerini gösterir: metin kanalındaysa
  // o sunucu, değilse kullanıcının üye olduğu ilk sunucu.
  const currentServer =
    view.kind === 'channel' ? servers.find((s) => s.id === view.serverId) : undefined
  const server =
    currentServer && currentServer.members.includes(user.id)
      ? currentServer
      : servers.find((s) => s.members.includes(user.id))
  const roles = getMemberRoles(server, user.id)
  const isOwner = !!server && server.ownerId === user.id
  const isMe = user.id === me.id
  const now = usePresenceNow()
  const status = effectiveStatus(user, now)

  const handleMessage = async () => {
    if (isMe || pending) return
    setPending(true)
    setError(null)
    try {
      await startDm(user.handle)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sohbet başlatılamadı.')
    } finally {
      setPending(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={titleId}
      className="m-auto w-[min(92vw,360px)] max-h-[calc(100dvh-2rem)] overflow-y-auto overflow-x-hidden rounded-2xl border border-border bg-sidebar p-0 text-foreground shadow-2xl outline-none backdrop:bg-black/70"
    >
      <div className="relative">
        <div className="relative h-24" style={!user.bannerUrl ? { backgroundColor: user.color } : undefined}>
          {user.bannerUrl ? (
            <img src={user.bannerUrl} alt="" className="absolute inset-0 size-full object-cover" />
          ) : (
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.3),transparent_62%)]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-sidebar via-sidebar/20 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Profil kartını kapat"
            className="absolute right-2.5 top-2.5 z-10 rounded-full bg-black/35 p-1.5 text-white/80 backdrop-blur transition-colors hover:bg-black/55 hover:text-white"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pb-4">
          <div className="-mt-9 mb-2.5 flex items-end justify-between gap-2">
            <div className="rounded-full bg-sidebar p-1.5 shadow-lg">
              <UserAvatar user={user} size="xl" ringClass="ring-sidebar" interactive={false} />
            </div>
            <span className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-border bg-panel px-2 py-1 text-[11px] font-medium text-muted-foreground">
              <span className={cn('size-2 rounded-full', STATUS_DOT[status])} aria-hidden="true" />
              {statusLabel[status]}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <h2 id={titleId} className="truncate text-lg font-bold leading-tight">
              {user.name}
            </h2>
            {user.isHeadAdmin && <HeadAdminBadge compact />}
            {isOwner && server && <OwnerBadge serverId={server.id} compact />}
          </div>
          <p className="truncate text-sm text-muted-foreground">@{user.handle}</p>

          <div className="mt-4 rounded-xl border border-border bg-panel p-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {user.activity ? 'Özel Durum' : 'Durum'}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-foreground/90">{user.activity || statusLabel[status]}</p>
            {status === 'offline' && user.lastSeen ? (
              <p className="mt-1 text-[11px] text-muted-foreground">{formatLastSeen(user.lastSeen)}</p>
            ) : null}
          </div>

          {roles.length > 0 && (
            <div className="mt-4">
              <p className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>Roller</span>
                {server && <span className="truncate font-medium normal-case tracking-normal">{server.name}</span>}
              </p>
              <div className="flex flex-wrap gap-1">
                {roles.map((role) => (
                  <span
                    key={role.id}
                    className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      borderColor: `${role.color}55`,
                      backgroundColor: `${role.color}18`,
                      color: role.color,
                    }}
                  >
                    {role.iconUrl && <img src={role.iconUrl} alt="" className="size-3 rounded-sm object-cover" />}
                    {role.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-dnd/15 px-3 py-2 text-xs text-dnd">
              {error}
            </p>
          )}

          <div className="mt-4">
            {isMe ? (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  openSettings('user')
                }}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-accent"
              >
                <Pencil className="size-4" aria-hidden="true" />
                Profili düzenle
              </button>
            ) : (
              <button
                type="button"
                onClick={handleMessage}
                disabled={pending}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60"
              >
                {pending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <MessageCircle className="size-4" aria-hidden="true" />
                )}
                Mesaj gönder
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  )
}
