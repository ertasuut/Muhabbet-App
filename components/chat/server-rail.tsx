'use client'

import { useState } from 'react'
import { Bell, Compass, MessageCircle, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useChat } from './store'
import { useNotifications } from './notifications'
import { FormDialog } from './form-dialog'
import { NotificationPanel } from './notification-panel'

function RailButton({
  active,
  label,
  onClick,
  children,
  color,
  iconUrl,
  dot,
}: {
  active?: boolean
  label: string
  onClick?: () => void
  children: React.ReactNode
  color?: string
  /** Varsa sunucu simgesi görseli; arka plan rengi ve baş harfin yerine tam kaplayacak şekilde gösterilir. */
  iconUrl?: string
  /** Okunmamış bildirim göstergesi (küçük kırmızı nokta). */
  dot?: boolean
}) {
  return (
    <div className="group relative flex w-full justify-center">
      <span
        className={cn(
          'absolute left-0 top-1/2 w-1 -translate-y-1/2 rounded-r-full bg-foreground transition-all',
          active ? 'h-10' : 'h-0 group-hover:h-5',
        )}
        aria-hidden="true"
      />
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        title={label}
        className={cn(
          'relative flex size-12 items-center justify-center overflow-hidden text-sm font-bold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          active ? 'rounded-2xl text-white' : 'rounded-3xl bg-secondary text-foreground hover:rounded-2xl hover:text-white',
        )}
        style={!iconUrl && active && color ? { backgroundColor: color } : undefined}
        onMouseEnter={(e) => !iconUrl && color && !active && (e.currentTarget.style.backgroundColor = color)}
        onMouseLeave={(e) => !iconUrl && color && !active && (e.currentTarget.style.backgroundColor = '')}
      >
        {iconUrl ? <img src={iconUrl} alt="" className="size-full rounded-[inherit] object-cover" /> : children}
        {dot && (
          <span
            className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-dnd ring-2 ring-rail"
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  )
}

export function ServerRail() {
  const { view, servers, openHome, openServer, createServer, joinServer } = useChat()
  const { unreadCount } = useNotifications()
  const [dialog, setDialog] = useState<'create' | 'join' | 'notifications' | null>(null)

  return (
    <nav aria-label="Sunucular" className="flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-rail py-3">
      <RailButton active={view.kind !== 'channel'} label="Özel Mesajlar" onClick={openHome} color="#f97316">
        <MessageCircle className="size-6" aria-hidden="true" />
      </RailButton>
      <RailButton label="Bildirimler" onClick={() => setDialog('notifications')} color="#64748b" dot={unreadCount > 0}>
        <Bell className="size-6" aria-hidden="true" />
      </RailButton>
      <div className="h-0.5 w-8 rounded-full bg-border" aria-hidden="true" />
      {servers.map((server) => (
        <RailButton
          key={server.id}
          label={server.name}
          active={view.kind === 'channel' && view.serverId === server.id}
          onClick={() => openServer(server.id)}
          color={server.color}
          iconUrl={server.iconUrl}
        >
          {server.short}
        </RailButton>
      ))}
      <RailButton label="Sunucu oluştur" color="#16a34a" onClick={() => setDialog('create')}>
        <Plus className="size-6" aria-hidden="true" />
      </RailButton>
      <RailButton label="Davet koduyla katıl" color="#16a34a" onClick={() => setDialog('join')}>
        <Compass className="size-6" aria-hidden="true" />
      </RailButton>

      <FormDialog
        open={dialog === 'create'}
        onClose={() => setDialog(null)}
        title="Sunucunu oluştur"
        description="Arkadaşlarınla buluşacağın yeni bir köşe aç. #genel ve Salon kanalları otomatik eklenir."
        fields={[{ name: 'name', label: 'Sunucu adı', placeholder: 'Çay Ocağı' }]}
        submitLabel="Oluştur"
        onSubmit={({ name }) => createServer(name)}
      />
      <FormDialog
        open={dialog === 'join'}
        onClose={() => setDialog(null)}
        title="Bir sunucuya katıl"
        description="Arkadaşından aldığın davet kodunu yapıştır."
        fields={[{ name: 'code', label: 'Davet kodu', placeholder: 'ör. 8fK2mQ...' }]}
        submitLabel="Katıl"
        onSubmit={({ code }) => joinServer(code)}
      />
      <NotificationPanel open={dialog === 'notifications'} onClose={() => setDialog(null)} />
    </nav>
  )
}
