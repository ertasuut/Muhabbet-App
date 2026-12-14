'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { AtSign, EyeOff, Hash, Loader2, LogOut, Menu, ShieldCheck, Trash2, Users, Volume2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { firebaseConfigured } from '@/lib/firebase'
import { effectiveStatus, statusLabel, type Status } from '@/lib/types'
import { useAuth } from '@/components/auth/auth-provider'
import { SetupNotice } from '@/components/auth/setup-notice'
import { ChatProvider, dmPartner, useChat, useUsers } from './store'
import { ServerRail } from './server-rail'
import { ChannelSidebar } from './channel-sidebar'
import { ChatView } from './chat-view'
import { MemberList } from './member-list'
import { VoiceRoom } from './voice-room'
import { VoiceMediaProvider } from './voice-media'
import { DmCallStateProvider } from './dm-call-state'
import { DmCallButton, DmCallSection } from './call-panel'
import { FriendsHome } from './friends-home'
import { SettingsModal } from './settings-modal'
import { NotificationsProvider } from './notifications'
import { HeadminPanel } from './headmin-panel'
import { UserProfileCardProvider } from './user-profile-card'
import { PresenceProvider } from './presence'
import { usePresenceNow } from './presence'

const HEADER_STATUS_DOT: Record<Status, string> = {
  online: 'bg-online',
  idle: 'bg-idle',
  dnd: 'bg-dnd',
  offline: 'bg-offline',
}

function StealthBanner({ serverName }: { serverName: string }) {
  const { openHome, voice, leaveVoice } = useChat()

  const exitStealth = () => {
    if (voice) void leaveVoice()
    openHome()
  }

  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-between gap-3 border-b border-dnd/30 bg-dnd/15 px-3 py-1.5 text-xs text-foreground"
    >
      <div className="flex min-w-0 items-center gap-2">
        <EyeOff className="size-3.5 shrink-0 text-dnd" aria-hidden="true" />
        <span className="truncate font-medium">
          <strong>{serverName}</strong> sunucusunda gizli modda geziniyorsun (mikrofon kapalı, üyelere görünmezsin).
        </span>
      </div>
      <button
        type="button"
        onClick={exitStealth}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-dnd/40 bg-background/80 px-2 py-0.5 font-semibold text-dnd hover:bg-dnd hover:text-white"
      >
        <LogOut className="size-3" aria-hidden="true" />
        <span>Gizli Moddan Çık</span>
      </button>
    </div>
  )
}

function MainHeader({
  icon: Icon,
  title,
  subtitle,
  status,
  canToggleMembers,
  actions,
}: {
  icon: typeof Hash
  title: string
  subtitle?: string
  /** DM başlıklarında kullanıcının güncel durumunu gösterir. */
  status?: Status
  canToggleMembers?: boolean
  actions?: ReactNode
}) {
  const { setMobileNavOpen, showMembers, toggleMembers } = useChat()
  const { profile } = useAuth()
  const [headminOpen, setHeadminOpen] = useState(false)
  const isHeadAdmin = !!profile?.isHeadAdmin

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 shadow-sm">
      <button
        type="button"
        onClick={() => setMobileNavOpen(true)}
        aria-label="Menüyü aç"
        className="rounded-md p-1 text-muted-foreground hover:text-foreground md:hidden"
      >
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <h1 className="truncate font-bold">{title}</h1>
      {status && (
        <span
          className={cn('size-2.5 shrink-0 rounded-full', HEADER_STATUS_DOT[status])}
          role="img"
          aria-label={statusLabel[status]}
          title={statusLabel[status]}
        />
      )}
      {subtitle && (
        <>
          <span className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
          <p className="hidden truncate text-sm text-muted-foreground sm:block">{subtitle}</p>
        </>
      )}
      {actions}

      {/* Headmin paneli ve üye listesi göster/gizle düğmesi bir arada, sağda grup halinde durur;
          üye listesi yalnızca metin kanallarında göründüğü için bu iki düğme görünüme göre birlikte kayar. */}
      {(isHeadAdmin || canToggleMembers) && (
        <span className="ml-auto hidden items-center gap-1 lg:flex">
          {isHeadAdmin && (
            <button
              type="button"
              onClick={() => setHeadminOpen(true)}
              aria-label="Headmin paneli"
              title="Headmin paneli"
              className="rounded-md p-1 text-dnd hover:text-dnd/80"
            >
              <ShieldCheck className="size-5" aria-hidden="true" />
            </button>
          )}
          {canToggleMembers && (
            <button
              type="button"
              onClick={toggleMembers}
              aria-pressed={showMembers}
              aria-label="Üye listesini göster/gizle"
              className={cn('rounded-md p-1', showMembers ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}
            >
              <Users className="size-5" aria-hidden="true" />
            </button>
          )}
        </span>
      )}
      {isHeadAdmin && <HeadminPanel open={headminOpen} onClose={() => setHeadminOpen(false)} />}
    </header>
  )
}

function Placeholder({ text }: { text: string }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col bg-background">
      <MainHeader icon={Hash} title="" />
      <p className="flex flex-1 items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        {text}
      </p>
    </main>
  )
}

function DmContent({ dmId }: { dmId: string }) {
  const { me, dms, deleteDmConversation } = useChat()
  const dm = dms.find((d) => d.id === dmId)
  const partnerId = dm ? dmPartner(dm, me.id) : dmId.split('_').find((id) => id !== me.id) ?? ''
  const users = useUsers([partnerId])
  const user = users[partnerId]
  const now = usePresenceNow()

  if (!user) return <Placeholder text="Sohbet yükleniyor" />
  const status = effectiveStatus(user, now)
  return (
    <main className="flex min-w-0 flex-1 flex-col bg-background">
      <MainHeader
        icon={AtSign}
        title={user.name}
        subtitle={user.activity ?? statusLabel[status]}
        status={status}
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `${user.name} ile olan sohbeti silmek istediğine emin misin?\n\nSohbet yalnızca sende silinir, karşı taraf etkilenmez.`,
                  )
                ) {
                  void deleteDmConversation(dmId)
                }
              }}
              aria-label="Sohbeti sil"
              title="Sohbeti sil"
              className="rounded-md p-2 text-muted-foreground hover:bg-dnd/15 hover:text-dnd"
            >
              <Trash2 className="size-5" aria-hidden="true" />
            </button>
            <DmCallButton dmId={dmId} partnerName={user.name} />
          </>
        }
      />
      <DmCallSection dmId={dmId} partnerId={partnerId} partnerName={user.name} />
      <ChatView key={dmId} conversation={{ kind: 'dm', dmId }} title={user.name} />
    </main>
  )
}

function MainContent() {
  const { view, servers, serversLoaded, channels, showMembers, openHome, stealthServerId } = useChat()

  useEffect(() => {
    if (view.kind === 'channel' && serversLoaded && !servers.some((s) => s.id === view.serverId)) {
      const t = setTimeout(openHome, 4000)
      return () => clearTimeout(t)
    }
  }, [view, servers, serversLoaded, openHome])

  if (view.kind === 'home') {
    return (
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <MainHeader icon={Users} title="Arkadaşlar" />
        <FriendsHome />
      </main>
    )
  }

  if (view.kind === 'dm') return <DmContent dmId={view.dmId} />

  const server = servers.find((s) => s.id === view.serverId)
  const channel = channels.find((c) => c.id === view.channelId)
  if (!server || !channel) return <Placeholder text="Kanal yükleniyor" />

  const isStealth = stealthServerId === server.id

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <MainHeader
          icon={channel.type === 'text' ? Hash : Volume2}
          title={channel.name}
          subtitle={channel.topic}
          canToggleMembers={channel.type === 'text'}
        />
        {isStealth && <StealthBanner serverName={server.name} />}
        {channel.type === 'text' ? (
          <ChatView
            key={`${server.id}/${channel.id}`}
            conversation={{ kind: 'channel', serverId: server.id, channelId: channel.id }}
            title={channel.name}
          />
        ) : (
          <VoiceRoom server={server} channel={channel} />
        )}
      </main>
      {channel.type === 'text' && showMembers && <MemberList server={server} />}
    </>
  )
}

function Shell() {
  const { mobileNavOpen, setMobileNavOpen } = useChat()
  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      {mobileNavOpen && (
        <button
          type="button"
          aria-label="Menüyü kapat"
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      )}
      <div
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex transition-transform md:static md:translate-x-0',
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <ServerRail />
        <ChannelSidebar />
        {mobileNavOpen && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Menüyü kapat"
            className="absolute -right-11 top-2 rounded-md bg-panel p-1.5 md:hidden"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </div>
      <MainContent />
      <SettingsModal />
    </div>
  )
}

function FullScreenLoader({ text }: { text: string }) {
  return (
    <div className="flex h-dvh items-center justify-center gap-2 bg-background text-muted-foreground">
      <Loader2 className="size-5 animate-spin" aria-hidden="true" />
      {text}
    </div>
  )
}

export function AppShell() {
  const { user, profile, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (firebaseConfigured && !loading && !user) router.replace('/login')
  }, [loading, user, router])

  if (!firebaseConfigured) return <SetupNotice />
  if (loading || !user) return <FullScreenLoader text="Muhabbet açılıyor" />
  if (!profile) return <FullScreenLoader text="Profilin hazırlanıyor" />

  return (
    <ChatProvider key={profile.id}>
      <NotificationsProvider>
        <DmCallStateProvider>
          <VoiceMediaProvider>
            <UserProfileCardProvider>
              <PresenceProvider>
                <Shell />
              </PresenceProvider>
            </UserProfileCardProvider>
          </VoiceMediaProvider>
        </DmCallStateProvider>
      </NotificationsProvider>
    </ChatProvider>
  )
}