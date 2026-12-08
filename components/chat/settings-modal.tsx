'use client'

import { useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  Ban,
  Bell,
  Hash,
  Keyboard,
  LogOut,
  Mic,
  Palette,
  Settings,
  Shield,
  SmilePlus,
  Sparkles,
  User,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { getAccessibleServerTabs, type ServerSettingsTabId } from '@/lib/permissions'
import { useAuth } from '@/components/auth/auth-provider'
import { useChat } from './store'
import {
  AccountTab,
  AppearanceTab,
  KeybindsTab,
  NotificationsTab,
  ProfileTab,
  VoiceVideoTab,
} from './settings-user-tabs'
import {
  ServerBansTab,
  ServerChannelsTab,
  ServerEmojisTab,
  ServerMembersTab,
  ServerOverviewTab,
  ServerRolesTab,
} from './settings-server-tabs'

type UserTabId = 'account' | 'profile' | 'voice' | 'appearance' | 'notifications' | 'keybinds'

type NavItem<T extends string> = {
  id: T
  label: string
  icon: ComponentType<{ className?: string }>
  section: string
}

const USER_ITEMS: NavItem<UserTabId>[] = [
  { id: 'account', label: 'Hesabım', icon: Shield, section: 'Kullanıcı Ayarları' },
  { id: 'profile', label: 'Profiller', icon: User, section: 'Kullanıcı Ayarları' },
  { id: 'voice', label: 'Ses ve Görüntü', icon: Mic, section: 'Uygulama Ayarları' },
  { id: 'appearance', label: 'Görünüm', icon: Palette, section: 'Uygulama Ayarları' },
  { id: 'notifications', label: 'Bildirimler', icon: Bell, section: 'Uygulama Ayarları' },
  { id: 'keybinds', label: 'Erişilebilirlik ve Kısayollar', icon: Keyboard, section: 'Uygulama Ayarları' },
]

const SERVER_ITEMS: NavItem<ServerSettingsTabId>[] = [
  { id: 'overview', label: 'Genel Bakış', icon: Settings, section: 'Sunucu Ayarları' },
  { id: 'roles', label: 'Roller', icon: Shield, section: 'Sunucu Ayarları' },
  { id: 'emojis', label: 'Emojiler', icon: SmilePlus, section: 'Sunucu Ayarları' },
  { id: 'channels', label: 'Kanallar', icon: Hash, section: 'Sunucu Ayarları' },
  { id: 'members', label: 'Üyeler', icon: Users, section: 'Sunucu Ayarları' },
  { id: 'bans', label: 'Yasaklananlar', icon: Ban, section: 'Sunucu Ayarları' },
]

export function SettingsModal() {
  const { me, settings, openSettings, closeSettings, servers } = useChat()
  const { signOut } = useAuth()
  const [userTab, setUserTab] = useState<UserTabId>('account')
  const [serverTab, setServerTab] = useState<ServerSettingsTabId>('overview')

  const isUser = settings === 'user'
  const server = settings && !isUser ? servers.find((s) => s.id === settings.serverId) : undefined

  const allowedServerTabs = useMemo(
    () => (server ? getAccessibleServerTabs(server, me.id, me.isHeadAdmin) : []),
    [server, me.id, me.isHeadAdmin],
  )

  const visibleServerItems = useMemo(
    () => SERVER_ITEMS.filter((item) => allowedServerTabs.includes(item.id)),
    [allowedServerTabs],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        if (settings === 'user') closeSettings()
        else openSettings('user')
        return
      }
      if (e.key === 'Escape' && settings) {
        e.preventDefault()
        closeSettings()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settings, openSettings, closeSettings])

  useEffect(() => {
    if (settings === 'user') {
      setUserTab('account')
      return
    }
    if (settings && typeof settings === 'object') {
      if (allowedServerTabs.length === 0) {
        closeSettings()
      } else if (!allowedServerTabs.includes(serverTab)) {
        setServerTab(allowedServerTabs[0])
      }
    }
  }, [settings, allowedServerTabs, serverTab, closeSettings])

  if (!settings) return null

  if (!isUser && (!server || visibleServerItems.length === 0)) {
    return null
  }

  const activeServerTab: ServerSettingsTabId = allowedServerTabs.includes(serverTab)
    ? serverTab
    : (allowedServerTabs[0] ?? 'overview')

  const sections = isUser
    ? [...new Set(USER_ITEMS.map((i) => i.section))]
    : [...new Set(visibleServerItems.map((i) => i.section))]

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isUser ? 'Kullanıcı Ayarları' : `${server?.name} Sunucu Ayarları`}
      className="fixed inset-0 z-50 flex flex-col bg-background text-foreground md:flex-row"
    >
      {/* Mobile Header */}
      <div className="flex items-center justify-between border-b border-border bg-sidebar px-4 py-3 md:hidden">
        <div className="flex items-center gap-2 font-bold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          <span>{isUser ? 'Kullanıcı Ayarları' : server?.name}</span>
        </div>
        <button
          type="button"
          onClick={closeSettings}
          aria-label="Ayarları kapat"
          className="rounded-full border border-border p-1.5 text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Mobile Tab Strip */}
      <nav aria-label="Ayar sekmeleri" className="flex gap-1.5 overflow-x-auto border-b border-border bg-sidebar px-3 py-2 md:hidden">
        {isUser
          ? USER_ITEMS.map((item) => {
              const Icon = item.icon
              const active = userTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setUserTab(item.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold',
                    active ? 'bg-accent text-foreground' : 'text-muted-foreground',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              )
            })
          : visibleServerItems.map((item) => {
              const Icon = item.icon
              const active = activeServerTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setServerTab(item.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold',
                    active ? 'bg-accent text-foreground' : 'text-muted-foreground',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              )
            })}
      </nav>

      {/* Desktop Left Navigation Rail */}
      <aside className="hidden w-64 shrink-0 justify-end overflow-y-auto bg-sidebar py-12 pl-6 pr-3 md:flex lg:w-72">
        <nav aria-label="Ayarlar menüsü" className="flex w-52 flex-col">
          {!isUser && server && (
            <p className="mb-3 truncate px-2.5 text-xs font-bold text-foreground">{server.name}</p>
          )}
          {sections.map((section, idx) => (
            <div key={section} className={cn(idx > 0 && 'mt-4 border-t border-border pt-4')}>
              <h3 className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{section}</h3>
              <ul className="flex flex-col gap-0.5">
                {isUser
                  ? USER_ITEMS.filter((i) => i.section === section).map((item) => {
                      const Icon = item.icon
                      const active = userTab === item.id
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setUserTab(item.id)}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm font-medium transition-colors',
                              active
                                ? 'bg-accent text-foreground'
                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                            )}
                          >
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        </li>
                      )
                    })
                  : visibleServerItems.filter((i) => i.section === section).map((item) => {
                      const Icon = item.icon
                      const active = activeServerTab === item.id
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setServerTab(item.id)}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm font-medium transition-colors',
                              active
                                ? 'bg-accent text-foreground'
                                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                            )}
                          >
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        </li>
                      )
                    })}
              </ul>
            </div>
          ))}

          {isUser && (
            <div className="mt-4 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => {
                  closeSettings()
                  signOut().catch(() => {})
                }}
                className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-dnd hover:bg-dnd/15"
              >
                <span>Çıkış Yap</span>
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </nav>
      </aside>

      {/* Main Content + Discord ESC Close Column */}
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[820px] gap-6 px-4 py-6 sm:px-8 sm:py-12">
          <div className="min-w-0 flex-1 pb-12">
            {isUser ? (
              <>
                {userTab === 'account' && <AccountTab />}
                {userTab === 'profile' && <ProfileTab />}
                {userTab === 'voice' && <VoiceVideoTab />}
                {userTab === 'appearance' && <AppearanceTab />}
                {userTab === 'notifications' && <NotificationsTab />}
                {userTab === 'keybinds' && <KeybindsTab />}
              </>
            ) : (
              server && (
                <>
                  {activeServerTab === 'overview' && <ServerOverviewTab server={server} />}
                  {activeServerTab === 'roles' && <ServerRolesTab server={server} />}
                  {activeServerTab === 'emojis' && <ServerEmojisTab server={server} />}
                  {activeServerTab === 'channels' && <ServerChannelsTab server={server} />}
                  {activeServerTab === 'members' && <ServerMembersTab server={server} />}
                  {activeServerTab === 'bans' && <ServerBansTab server={server} />}
                </>
              )
            )}
          </div>

          <div className="hidden shrink-0 flex-col items-center pt-1 md:flex">
            <button
              type="button"
              onClick={closeSettings}
              aria-label="Ayarları kapat (ESC)"
              className="flex size-9 items-center justify-center rounded-full border-2 border-muted-foreground/60 text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            <span className="mt-1.5 text-[11px] font-bold tracking-wider text-muted-foreground">ESC</span>
          </div>
        </div>
      </div>
    </div>
  )
}