'use client'

import { useState } from 'react'
import { MessageCircle, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { effectiveStatus, statusLabel } from '@/lib/types'
import { dmPartner, useChat, useUsers } from './store'
import { UserAvatar } from './user-avatar'
import { usePresenceNow } from './presence'
import { FormDialog } from './form-dialog'
import { HeadAdminBadge } from './head-admin-badge'

const tabs = [
  { id: 'online', label: 'Çevrimiçi' },
  { id: 'all', label: 'Tümü' },
] as const

export function FriendsHome() {
  const { me, allDms, openDm, startDm } = useChat()
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('online')
  const [dialog, setDialog] = useState(false)
  const users = useUsers(allDms.map((d) => dmPartner(d, me.id)))
  const now = usePresenceNow()
  const friends = allDms
    .map((dm) => ({ dm, user: users[dmPartner(dm, me.id)] }))
    .filter(({ user }) => user && (tab === 'all' || effectiveStatus(user, now) !== 'offline'))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 border-b border-border px-4 py-3" role="tablist" aria-label="Arkadaş filtresi">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-md px-3 py-1 text-sm font-medium transition-colors',
              tab === t.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
            )}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setDialog(true)}
          className="ml-auto rounded-md bg-primary px-3 py-1 text-sm font-semibold text-primary-foreground"
        >
          Arkadaş ekle
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {friends.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-accent">
              <Users className="size-8 text-muted-foreground" aria-hidden="true" />
            </span>
            <p className="max-w-xs text-pretty text-muted-foreground">
              {tab === 'online'
                ? 'Şu an çevrimiçi kimse yok.'
                : 'Henüz kimseyle sohbet etmedin. Kullanıcı adıyla bir arkadaşını ekle.'}
            </p>
            <p className="text-sm text-muted-foreground">
              Senin kullanıcı adın: <span className="font-semibold text-foreground">@{me.handle}</span>
            </p>
          </div>
        ) : (
          <>
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {tab === 'online' ? 'Çevrimiçi' : 'Tüm arkadaşlar'} — {friends.length}
            </h2>
            <ul className="flex flex-col">
              {friends.map(({ dm, user }) => (
                <li key={dm.id} className="flex items-center gap-3 border-t border-border py-3 first:border-t-0">
                  <UserAvatar user={user} ringClass="ring-background" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 truncate font-semibold">
                      <span className="truncate">{user.name}</span>
                      {user.isHeadAdmin && <HeadAdminBadge compact />}
                      <span className="text-sm font-normal text-muted-foreground">@{user.handle}</span>
                    </p>
                    <p className="truncate text-sm text-muted-foreground">{user.activity ?? statusLabel[effectiveStatus(user, now)]}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDm(dm.id)}
                    aria-label={`${user.name} ile mesajlaş`}
                    className="rounded-full bg-sidebar p-2.5 text-muted-foreground hover:text-foreground"
                  >
                    <MessageCircle className="size-5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <FormDialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Arkadaş ekle"
        description="Arkadaşının Muhabbet kullanıcı adını yaz, hemen özel sohbet başlasın."
        fields={[{ name: 'handle', label: 'Kullanıcı adı', placeholder: '@kullaniciadi' }]}
        submitLabel="Sohbet başlat"
        onSubmit={({ handle }) => startDm(handle)}
      />
    </div>
  )
}
