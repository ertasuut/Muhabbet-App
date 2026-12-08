'use client'

import { useEffect, useState } from 'react'
import { Volume2 } from 'lucide-react'
import type { Channel, Server } from '@/lib/types'
import { useChat } from './store'
import { useVoiceMedia } from './voice-media'
import { CallErrorBanner, CallPanel } from './call-panel'

const STEALTH_KEY = 'muhabbet.headmin.stealth'

function readStealth(): boolean {
  try {
    return window.localStorage.getItem(STEALTH_KEY) === '1'
  } catch {
    return false
  }
}

export function VoiceRoom({ server, channel }: { server: Server; channel: Channel }) {
  const { voice, joinVoice } = useChat()
  const media = useVoiceMedia()
  const [stealth, setStealth] = useState(false)

  useEffect(() => {
    setStealth(readStealth())
    const onStealth = (e: Event) => {
      const detail = (e as CustomEvent<{ stealth?: boolean }>).detail
      setStealth(typeof detail?.stealth === 'boolean' ? detail.stealth : readStealth())
    }
    window.addEventListener('muhabbet:headmin-stealth', onStealth)
    return () => window.removeEventListener('muhabbet:headmin-stealth', onStealth)
  }, [])

  const joined = voice?.serverId === server.id && voice.channelId === channel.id

  if (!joined || !voice) {
    const count = stealth ? 0 : channel.voiceMembers.length
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span className="flex size-20 items-center justify-center rounded-full bg-accent">
          <Volume2 className="size-10" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-bold">{channel.name}</h2>
          <p className="mt-1 text-muted-foreground">
            {count > 0 ? `${count} kişi şu an burada` : 'Şu an kimse yok. İlk katılan sen ol!'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            media.dismissError()
            void joinVoice(server, channel).catch(() => {})
          }}
          className="rounded-full bg-online px-6 py-2.5 font-semibold text-background hover:opacity-90"
        >
          Sese katıl
        </button>
        <p className="max-w-xs text-xs text-muted-foreground">Katıldığında tarayıcın mikrofon izni isteyecek.</p>
        <CallErrorBanner />
      </div>
    )
  }

  return <CallPanel extraIds={channel.voiceMembers} />
}