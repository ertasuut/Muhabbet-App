'use client'

import { useState, type CSSProperties } from 'react'
import {
  Check,
  ChevronDown,
  Compass,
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
  Shield,
  Signal,
  Trash2,
  Users,
  Volume2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { statusLabel, type Server, type Status } from '@/lib/types'
import { canAccessServerSettings, hasPermission } from '@/lib/permissions'
import { authErrorMessage, useAuth } from '@/components/auth/auth-provider'
import { dmPartner, useChat, useUsers } from './store'
import { useNotifications } from './notifications'
import { UserAvatar } from './user-avatar'
import { FormDialog } from './form-dialog'
import { HeadAdminBadge } from './head-admin-badge'
import { OwnerBadge } from './owner-badge'

type SidebarRoleKind = 'admin' | 'moderator' | 'vip'

type ServerRoleRecord = {
  id?: string
  name?: string
  color?: string
}

type SidebarRoleBadgeItem = {
  key: string
  kind: SidebarRoleKind
  title: string
  color?: string
}

function normalizeRoleColor(rawColor: unknown): string | undefined {
  if (typeof rawColor !== 'string') return undefined
  const val = rawColor.trim()
  if (!val) return undefined
  if (val === 'red' || val === 'dnd') return 'rgb(239 68 68)'
  if (val === 'amber' || val === 'yellow' || val === 'gold') return 'rgb(245 158 11)'
  if (val === 'emerald' || val === 'green') return 'rgb(16 185 129)'
  if (val === 'violet' || val === 'purple') return 'rgb(139 92 246)'
  if (val === 'sky' || val === 'blue') return 'rgb(14 165 233)'
  return val
}

function getSidebarRoleBadges(server: Server | undefined, userId: string): SidebarRoleBadgeItem[] {
  if (!server || !userId) return []

  const results: SidebarRoleBadgeItem[] = []
  const seen = new Set<string>()

  const serverRoles = Array.isArray((server as { roles?: ServerRoleRecord[] }).roles)
    ? ((server as { roles?: ServerRoleRecord[] }).roles ?? [])
    : []

  const isOwner = (server as { ownerId?: string }).ownerId === userId

  const pushRole = (kind: SidebarRoleKind, title: string, roleObj?: ServerRoleRecord, fallbackColor?: string) => {
    const dedupeKey = `${kind}:${roleObj?.id ?? title}`
    if (seen.has(dedupeKey)) return
    seen.add(dedupeKey)
    results.push({
      key: dedupeKey,
      kind,
      title,
      color: normalizeRoleColor(roleObj?.color) ?? fallbackColor,
    })
  }

  const rawRoles = Array.isArray((server as { memberRoles?: Record<string, unknown> }).memberRoles?.[userId])
    ? ((server as { memberRoles?: Record<string, unknown[]> }).memberRoles?.[userId] ?? [])
    : []

  for (const r of rawRoles) {
    const rawStr = typeof r === 'string' ? r : ''
    const matchedRole = serverRoles.find((sr) => sr?.id === rawStr || sr?.name === rawStr)
    const text = String(matchedRole?.name ?? rawStr).trim()
    const lower = text.toLocaleLowerCase('tr')

    if (!text) continue
    if (lower.includes('kurucu') || lower.includes('owner')) {
      continue
    } else if (lower.includes('vip')) {
      pushRole('vip', text, matchedRole, 'rgb(139 92 246)')
    } else if (lower.includes('mod') || lower.includes('moderatör') || lower.includes('moderator')) {
      pushRole('moderator', text, matchedRole, 'rgb(14 165 233)')
    } else if (lower.includes('yönetici') || lower.includes('admin')) {
      pushRole('admin', text, matchedRole, 'rgb(239 68 68)')
    }
  }

  const perms = Array.isArray((server as { memberPerms?: Record<string, unknown> }).memberPerms?.[userId])
    ? ((server as { memberPerms?: Record<string, string[]> }).memberPerms?.[userId] ?? [])
    : []

  const adminMatchedRole = serverRoles.find((sr) => {
    const n = String(sr?.name ?? '').toLocaleLowerCase('tr')
    return n.includes('yönetici') || n.includes('admin')
  })

  if (
    !isOwner &&
    (perms.includes('administrator') ||
      hasPermission(server, userId, 'manage_server', false) ||
      hasPermission(server, userId, 'manage_roles', false))
  ) {
    pushRole('admin', adminMatchedRole?.name ?? 'Yönetici', adminMatchedRole, 'rgb(239 68 68)')
  }

  const modMatchedRole = serverRoles.find((sr) => {
    const n = String(sr?.name ?? '').toLocaleLowerCase('tr')
    return n.includes('mod') || n.includes('moderatör') || n.includes('moderator')
  })

  if (
    perms.includes('moderate_members') ||
    perms.includes('kick_members') ||
    perms.includes('ban_members') ||
    perms.includes('manage_messages')
  ) {
    pushRole('moderator', modMatchedRole?.name ?? 'Moderatör', modMatchedRole, 'rgb(14 165 233)')
  }

  return results
}

function SidebarRoleBadge({ item }: { item: SidebarRoleBadgeItem }) {
  const customStyle: CSSProperties | undefined = item.color
    ? {
        color: item.color,
        borderColor: `color-mix(in srgb, ${item.color} 45%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${item.color} 16%, transparent)`,
      }
    : undefined

  const fallbackClass =
    item.kind === 'admin'
      ? 'border-dnd/40 bg-dnd/15 text-dnd'
      : item.kind === 'moderator'
        ? 'border-sky-500/40 bg-sky-500/15 text-sky-400'
        : 'border-violet-500/40 bg-violet-500/15 text-violet-400'

  return (
    <span
      title={item.title}
      aria-label={item.title}
      style={customStyle}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded border',
        !customStyle && fallbackClass,
      )}
    >
      <Shield className="size-2.5 fill-none" aria-hidden="true" />
    </span>
  )
}

function ServerMenu({ serverId }: { serverId: string }) {
  const { servers, me, createChannel, createInviteCode, leaveServer, openSettings } = useChat()
  const server = servers.find((s) => s.id === serverId)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [creatingCode, setCreatingCode] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [menuError, setMenuError] = useState<string | null>(null)
  const [latestCode, setLatestCode] = useState<string | null>(null)
  const [dialog, setDialog] = useState(false)
  if (!server) return <header className="h-12 shrink-0 border-b border-border" />
  const canManageChannels = hasPermission(server, me.id, 'manage_channels', me.isHeadAdmin)
  const canOpenServerSettings = canAccessServerSettings(server, me.id, me.isHeadAdmin)
  const canLeaveServer = server.ownerId !== me.id && server.members.includes(me.id)

  const handleLeaveServer = async () => {
    if (!window.confirm(`"${server.name}" sunucusundan ayrılmak istediğine emin misin?`)) return
    setLeaving(true)
    setMenuError(null)
    try {
      await leaveServer(server.id)
      setOpen(false)
    } catch (err) {
      setMenuError(authErrorMessage(err))
    } finally {
      setLeaving(false)
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setMenuError(null)
          setOpen((o) => !o)
        }}
        aria-expanded={open}
        className="flex h-12 w-full shrink-0 items-center justify-between border-b border-border px-4 shadow-sm hover:bg-accent/40"
      >
        <h2 className="truncate font-bold">{server.name}</h2>
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute inset-x-2 top-14 z-20 flex flex-col gap-0.5 rounded-lg border border-border bg-rail p-1.5 shadow-xl">
          {menuError && (
            <p role="alert" className="rounded-md bg-dnd/15 px-2 py-1.5 text-xs text-dnd">
              {menuError}
            </p>
          )}
          <button
            type="button"
            disabled={creatingCode}
            onClick={async () => {
              setCreatingCode(true)
              setMenuError(null)
              try {
                const nextCode = await createInviteCode(server.id)
                setLatestCode(nextCode)
                await navigator.clipboard?.writeText(nextCode).catch(() => {})
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              } finally {
                setCreatingCode(false)
              }
            }}
            className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm text-primary hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
          >
            <span className="min-w-0">
              <span className="block font-medium">
                {creatingCode ? 'Yeni kod üretiliyor...' : copied ? 'Yeni kod kopyalandı' : 'Yeni davet kodu üret ve kopyala'}
              </span>
              <span className="block truncate font-mono text-xs opacity-70">
                {latestCode ?? 'Her tıklamada değişir'}
              </span>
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
          {canOpenServerSettings && (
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
          )}
          {canLeaveServer && (
            <>
              <div className="my-0.5 h-px bg-border" aria-hidden="true" />
              <button
                type="button"
                disabled={leaving}
                onClick={() => void handleLeaveServer()}
                className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm font-medium text-dnd hover:bg-dnd hover:text-white disabled:opacity-50"
              >
                {leaving ? 'Ayrılınıyor...' : 'Sunucudan ayrıl'}
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </>
          )}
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
  const { unreadChannelCounts, markChannelRead } = useNotifications()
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
                  const unreadCount = channel.type === 'text' && !active ? unreadChannelCounts[channel.id] ?? 0 : 0
                  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount)

                  return (
                    <li key={channel.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (channel.type === 'text') markChannelRead(channel.id)
                          if (channel.type === 'voice' && server) joinVoice(server, channel).catch(() => {})
                          openChannel(serverId, channel.id)
                        }}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[15px] transition-colors',
                          active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                          unreadCount > 0 && !active && 'font-semibold text-foreground',
                        )}
                      >
                        <Icon className="size-5 shrink-0 opacity-70" aria-hidden="true" />
                        <span className="truncate font-medium">{channel.name}</span>
                        {unreadCount > 0 && (
                          <span className="ml-auto inline-flex shrink-0 items-center gap-1.5">
                            <span className="size-2 rounded-full bg-dnd" aria-hidden="true" />
                            <span className="rounded-full bg-dnd px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                              {badgeText}
                            </span>
                          </span>
                        )}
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
  const { me, view, dms, openHome, openDm, startDm, joinServer, deleteDmConversation } = useChat()
  const { unreadDmCounts } = useNotifications()
  const users = useUsers(dms.map((d) => dmPartner(d, me.id)))
  const [dialog, setDialog] = useState(false)
  const [joinDialog, setJoinDialog] = useState(false)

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
        <div className="mb-4 flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => setJoinDialog(true)}
            className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
          >
            <Compass className="size-5 shrink-0" aria-hidden="true" />
            <span className="leading-snug">Davet kodu ile bir sunucuya katıl</span>
          </button>
          <button
            type="button"
            onClick={openHome}
            aria-current={view.kind === 'home' ? 'page' : undefined}
            className={cn(
              'flex w-full items-center gap-3 rounded-md px-2 py-2.5 font-medium transition-colors',
              view.kind === 'home' ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
            )}
          >
            <Users className="size-5 shrink-0" aria-hidden="true" />
            Arkadaşlar
          </button>
        </div>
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
            const unreadCount = !active ? unreadDmCounts[dm.id] ?? 0 : 0
            const badgeText = unreadCount > 99 ? '99+' : String(unreadCount)
            return (
              <li key={dm.id} className="group relative">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => openDm(dm.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openDm(dm.id)
                    }
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 pr-9 text-left transition-colors',
                    active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    unreadCount > 0 && 'font-semibold text-foreground',
                  )}
                >
                  <UserAvatar user={user} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{user?.name ?? '...'}</span>
                    {user?.activity && <span className="block truncate text-xs text-muted-foreground">{user.activity}</span>}
                  </span>
                  {unreadCount > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1.5">
                      <span className="size-2 rounded-full bg-dnd" aria-hidden="true" />
                      <span className="rounded-full bg-dnd px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                        {badgeText}
                      </span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const label = user?.name ?? 'bu kişi'
                    if (
                      window.confirm(
                        `${label} ile olan sohbeti silmek istediğine emin misin?\n\nSohbet yalnızca sende silinir, karşı taraf etkilenmez.`,
                      )
                    ) {
                      void deleteDmConversation(dm.id)
                    }
                  }}
                  aria-label={`${user?.name ?? 'Sohbet'} ile olan sohbeti sil`}
                  title="Sohbeti sil"
                  className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground opacity-0 transition-opacity hover:bg-dnd/20 hover:text-dnd focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="size-4" aria-hidden="true" />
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
      <FormDialog
        open={joinDialog}
        onClose={() => setJoinDialog(false)}
        title="Bir sunucuya katıl"
        description="Arkadaşından aldığın kişisel davet kodunu yapıştır."
        fields={[{ name: 'code', label: 'Davet kodu', placeholder: 'ör. aB3k9Lm2Xp' }]}
        submitLabel="Katıl"
        onSubmit={({ code }) => joinServer(code)}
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
  const { me, view, servers, voice, toggleVoice, openSettings } = useChat()
  const { setStatus, signOut } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const muted = voice?.muted ?? false
  const deafened = voice?.deafened ?? false
  const activeServer = view.kind === 'channel' ? servers.find((s) => s.id === view.serverId) : undefined
  const isOwner = !!activeServer && activeServer.ownerId === me.id
  const roleBadges = getSidebarRoleBadges(activeServer, me.id)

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
            onClick={() => signOut()}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-dnd hover:bg-dnd hover:text-white"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Çıkış yap
          </button>
        </div>
      )}
      <VoiceStatusBar />
      <div className="flex items-center gap-0.5 px-1.5 py-2">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-label="Durum menüsünü aç"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md p-0.5 text-left hover:bg-accent/60"
        >
          <UserAvatar user={me} size="sm" ringClass="ring-panel" />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate text-xs font-semibold leading-tight">{me.name}</span>
              {me.isHeadAdmin && <HeadAdminBadge compact iconOnly />}
              {isOwner && activeServer && <OwnerBadge serverId={activeServer.id} compact iconOnly />}
              {roleBadges.map((item) => (
                <SidebarRoleBadge key={item.key} item={item} />
              ))}
            </span>
            <span className="block truncate text-[11px] leading-tight text-muted-foreground">@{me.handle}</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('muted')}
          disabled={!voice}
          aria-label={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}
          aria-pressed={muted}
          className={cn('shrink-0 rounded-md p-1 hover:bg-accent disabled:opacity-40', muted ? 'text-dnd' : 'text-muted-foreground')}
        >
          {muted ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('deafened')}
          disabled={!voice}
          aria-label={deafened ? 'Sesi aç' : 'Sağırlaştır'}
          aria-pressed={deafened}
          className={cn('shrink-0 rounded-md p-1 hover:bg-accent disabled:opacity-40', deafened ? 'text-dnd' : 'text-muted-foreground')}
        >
          {deafened ? <HeadphoneOff className="size-4" aria-hidden="true" /> : <Headphones className="size-4" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => {
            setMenuOpen(false)
            openSettings('user')
          }}
          title="Kullanıcı Ayarları (Ctrl+,)"
          aria-label="Kullanıcı ayarları"
          className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Settings className="size-4" aria-hidden="true" />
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