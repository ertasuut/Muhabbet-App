'use client'

import { useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  Hash,
  Headphones,
  HeadphoneOff,
  LogOut,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Settings,
  Signal,
  Users,
  Volume2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { statusLabel, type Status } from '@/lib/types'
import { hasPermission } from '@/lib/permissions'
import { useAuth } from '@/components/auth/auth-provider'
import { dmPartner, useChat, useUsers } from './store'
import { UserAvatar } from './user-avatar'
import { FormDialog } from './form-dialog'
import { HeadAdminBadge } from './head-admin-badge'

function ServerMenu({ serverId }: { serverId: string }) {
  const { servers, me, createChannel, openSettings } = useChat()
  const server = servers.find((s) => s.id === serverId)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [dialog, setDialog] = useState(false)
  if (!server) return <header className="h-12 shrink-0 border-b border-border" />
  const canManageChannels = hasPermission(server, me.id, 'manage_channels', me.isHeadAdmin)

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-12 w-full shrink-0 items-center justify-between border-b border-border px-4 shadow-sm hover:bg-accent/40"
      >
        <h2 className="truncate font-bold">{server.name}</h2>
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute inset-x-2 top-14 z-20 flex flex-col gap-0.5 rounded-lg border border-border bg-rail p-1.5 shadow-xl">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard?.writeText(server.id).catch(() => {})
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
            className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm text-primary hover:bg-primary hover:text-primary-foreground"
          >
            <span className="min-w-0">
              <span className="block font-medium">{copied ? 'Kopyalandı' : 'Davet kodunu kopyala'}</span>
              <span className="block truncate font-mono text-xs opacity-70">{server.id}</span>
            </span>
            {copied ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <Copy className="size-4 shrink-0" aria-hidden="true" />}
          </button>
          {canManageChannels && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setDialog(true)
              }}
              className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm font-medium hover:bg-accent"
            >
              Kanal oluştur
              <Plus className="size-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              openSettings({ kind: 'server', serverId: server.id })
            }}
            className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm font-medium hover:bg-accent"
          >
            Sunucu ayarları
            <Settings className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <FormDialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Kanal oluştur"
        fields={[
          {
            name: 'type',
            label: 'Kanal türü',
            defaultValue: 'text',
            options: [
              { value: 'text', label: 'Metin kanalı' },
              { value: 'voice', label: 'Sesli oda' },
            ],
          },
          { name: 'name', label: 'Kanal adı', placeholder: 'yeni-kanal' },
        ]}
        submitLabel="Oluştur"
        onSubmit={({ name, type }) => createChannel(server.id, name, type === 'voice' ? 'voice' : 'text')}
      />
    </div>
  )
}

function ServerChannels({ serverId }: { serverId: string }) {
  const { me, view, servers, channels, openChannel, voice, joinVoice } = useChat()
  const server = servers.find((s) => s.id === serverId)
  const users = useUsers(channels.flatMap((c) => c.voiceMembers))
  const categories = [...new Set(channels.map((c) => c.category))]

  return (
    <>
      <ServerMenu serverId={serverId} />
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {categories.map((category) => (
          <section key={category} className="mb-4" aria-label={category}>
            <h3 className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{category}</h3>
            <ul className="flex flex-col gap-0.5">
              {channels
                .filter((c) => c.category === category)
                .map((channel) => {
                  const active = view.kind === 'channel' && view.channelId === channel.id
                  const Icon = channel.type === 'text' ? Hash : Volume2
                  return (
                    <li key={channel.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (channel.type === 'voice' && server) joinVoice(server, channel).catch(() => {})
                          openChannel(serverId, channel.id)
                        }}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[15px] transition-colors',
                          active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                        )}
                      >
                        <Icon className="size-5 shrink-0 opacity-70" aria-hidden="true" />
                        <span className="truncate font-medium">{channel.name}</span>
                      </button>
                      {channel.type === 'voice' && channel.voiceMembers.length > 0 && (
                        <ul className="ml-7 mt-0.5 flex flex-col gap-0.5 pb-1" aria-label={`${channel.name} odasındakiler`}>
                          {channel.voiceMembers.map((uid) => (
                            <li key={uid} className="flex items-center gap-2 rounded px-2 py-1 text-sm text-muted-foreground">
                              <UserAvatar user={users[uid]} size="sm" showStatus={false} />
                              <span className="truncate">{users[uid]?.name ?? '...'}</span>
                              {voice?.channelId === channel.id && uid === me.id && voice.muted && (
                                <MicOff className="ml-auto size-3.5" aria-label="Sessizde" />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
            </ul>
          </section>
        ))}
      </div>
    </>
  )
}

function DirectMessageList() {
  const { me, view, dms, openHome, openDm, startDm } = useChat()
  const users = useUsers(dms.map((d) => dmPartner(d, me.id)))
  const [dialog, setDialog] = useState(false)

  return (
    <>
      <div className="flex h-12 shrink-0 items-center border-b border-border px-2.5 shadow-sm">
        <button
          type="button"
          onClick={() => setDialog(true)}
          className="w-full rounded-md bg-rail px-2 py-1.5 text-left text-sm text-muted-foreground hover:text-foreground"
        >
          Sohbet bul ya da başlat
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        <button
          type="button"
          onClick={openHome}
          aria-current={view.kind === 'home' ? 'page' : undefined}
          className={cn(
            'mb-4 flex w-full items-center gap-3 rounded-md px-2 py-2.5 font-medium transition-colors',
            view.kind === 'home' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
          )}
        >
          <Users className="size-5" aria-hidden="true" />
          Arkadaşlar
        </button>
        <div className="mb-1 flex items-center justify-between px-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Özel Mesajlar</h3>
          <button
            type="button"
            onClick={() => setDialog(true)}
            aria-label="Yeni özel mesaj"
            className="text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>
        {dms.length === 0 && <p className="px-2 py-2 text-sm text-muted-foreground">Henüz özel mesajın yok.</p>}
        <ul className="flex flex-col gap-0.5">
          {dms.map((dm) => {
            const user = users[dmPartner(dm, me.id)]
            const active = view.kind === 'dm' && view.dmId === dm.id
            return (
              <li key={dm.id}>
                <button
                  type="button"
                  onClick={() => openDm(dm.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors',
                    active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )}
                >
                  <UserAvatar user={user} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{user?.name ?? '...'}</span>
                    {user?.activity && <span className="block truncate text-xs text-muted-foreground">{user.activity}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      <FormDialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Sohbet başlat"
        description="Arkadaşının kullanıcı adını yazarak özel mesaj başlat."
        fields={[{ name: 'handle', label: 'Kullanıcı adı', placeholder: '@kullaniciadi' }]}
        submitLabel="Mesaj gönder"
        onSubmit={({ handle }) => startDm(handle)}
      />
    </>
  )
}

function VoiceStatusBar() {
  const { voice, leaveVoice, openChannel } = useChat()
  if (!voice) return null
  return (
    <div className="flex items-center gap-2 border-b border-border px-3 py-2">
      <button type="button" onClick={() => openChannel(voice.serverId, voice.channelId)} className="min-w-0 flex-1 text-left">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-online">
          <Signal className="size-4" aria-hidden="true" />
          Sese bağlanıldı
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {voice.channelName} / {voice.serverName}
        </span>
      </button>
      <button
        type="button"
        onClick={leaveVoice}
        aria-label="Bağlantıyı kes"
        className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <PhoneOff className="size-5" aria-hidden="true" />
      </button>
    </div>
  )
}

const statuses: Status[] = ['online', 'idle', 'dnd', 'offline']
const statusDot: Record<Status, string> = { online: 'bg-online', idle: 'bg-idle', dnd: 'bg-dnd', offline: 'bg-offline' }

function UserPanel() {
  const { me, voice, toggleVoice, openSettings } = useChat()
  const { setStatus, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const muted = voice?.muted ?? false
  const deafened = voice?.deafened ?? false
  return (
    <div className="relative bg-panel">
      {menuOpen && (
        <div className="absolute inset-x-2 bottom-full z-20 mb-2 flex flex-col gap-0.5 rounded-lg border border-border bg-rail p-1.5 shadow-xl">
          <p className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Durum</p>
          {statuses.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setStatus(s).catch(() => {})
                setMenuOpen(false)
              }}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <span className={cn('size-2.5 rounded-full', statusDot[s])} aria-hidden="true" />
              {statusLabel[s]}
              {me.status === s && <Check className="ml-auto size-4" aria-hidden="true" />}
            </button>
          ))}
          <div className="my-1 h-px bg-border" aria-hidden="true" />
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false)
              openSettings('user')
            }}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
          >
            <Settings className="size-4" aria-hidden="true" />
            Kullanıcı ayarları
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-dnd hover:bg-dnd hover:text-white"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Çıkış yap
          </button>
        </div>
      )}
      <VoiceStatusBar />
      <div className="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-label="Durum menüsünü aç"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-0.5 text-left hover:bg-accent/60"
        >
          <UserAvatar user={me} size="sm" ringClass="ring-panel" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1">
              <span className="truncate text-sm font-semibold leading-tight">{me.name}</span>
              {me.isHeadAdmin && <HeadAdminBadge compact />}
            </span>
            <span className="block truncate text-xs text-muted-foreground">@{me.handle}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('muted')}
          disabled={!voice}
          aria-label={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}
          aria-pressed={muted}
          className={cn('rounded-md p-1.5 hover:bg-accent disabled:opacity-40', muted ? 'text-dnd' : 'text-muted-foreground')}
        >
          {muted ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('deafened')}
          disabled={!voice}
          aria-label={deafened ? 'Sesi aç' : 'Sağırlaştır'}
          aria-pressed={deafened}
          className={cn('rounded-md p-1.5 hover:bg-accent disabled:opacity-40', deafened ? 'text-dnd' : 'text-muted-foreground')}
        >
          {deafened ? <HeadphoneOff className="size-5" aria-hidden="true" /> : <Headphones className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false)
            openSettings('user')
          }}
          title="Kullanıcı Ayarları (Ctrl+,)"
          aria-label="Kullanıcı ayarları"
          className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Settings className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function ChannelSidebar() {
  const { view } = useChat()
  return (
    <aside className="flex w-60 shrink-0 flex-col bg-sidebar" aria-label="Kanallar">
      {view.kind === 'channel' ? <ServerChannels serverId={view.serverId} /> : <DirectMessageList />}
      <UserPanel />
    </aside>
  )
}
