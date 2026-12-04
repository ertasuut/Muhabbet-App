'use client'

import { useEffect, useRef } from 'react'
import { HeadphoneOff, Headphones, Loader2, Mic, MicOff, PhoneOff, Video, VideoOff, Volume2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Channel, Server, UserProfile } from '@/lib/types'
import type { PeerConnectionState } from '@/lib/voice-session'
import { useChat, useUsers } from './store'
import { useVoiceMedia } from './voice-media'
import { UserAvatar } from './user-avatar'

function StreamVideo({ stream, mirrored }: { stream: MediaStream; mirrored: boolean }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    el.play().catch(() => {})
  }, [stream])
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={cn('absolute inset-0 size-full object-cover', mirrored && '-scale-x-100')}
    />
  )
}

type TileProps = {
  user?: UserProfile
  isMe: boolean
  muted: boolean
  deafened: boolean
  video: MediaStream | null
  connection: PeerConnectionState | 'self'
  speaking: boolean
}

function Tile({ user, isMe, muted, deafened, video, connection, speaking }: TileProps) {
  const connecting = connection === 'connecting'
  return (
    <li
      className={cn(
        'relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-panel ring-2 ring-transparent ring-offset-2 ring-offset-rail transition-shadow',
        speaking && 'ring-online',
      )}
    >
      {video ? (
        <StreamVideo stream={video} mirrored={isMe} />
      ) : (
        <UserAvatar user={user} size="xl" showStatus={false} />
      )}
      {connecting && (
        <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs text-muted-foreground backdrop-blur">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Bağlanıyor
        </span>
      )}
      {connection === 'failed' && (
        <span className="absolute right-2 top-2 rounded-md bg-background/80 px-2 py-1 text-xs text-dnd backdrop-blur">
          Bağlantı koptu
        </span>
      )}
      <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs font-medium backdrop-blur">
        {deafened ? (
          <HeadphoneOff className="size-3.5 text-dnd" aria-label="Sağırlaştırılmış" />
        ) : (
          muted && <MicOff className="size-3.5 text-dnd" aria-label="Sessizde" />
        )}
        {user?.name ?? '...'}
        {isMe && ' (Sen)'}
      </span>
    </li>
  )
}

export function VoiceRoom({ server, channel }: { server: Server; channel: Channel }) {
  const { me, voice, joinVoice, leaveVoice, toggleVoice } = useChat()
  const media = useVoiceMedia()
  const joined = voice?.serverId === server.id && voice.channelId === channel.id
  const ids = [...new Set([...(joined ? [me.id] : []), ...channel.voiceMembers, ...(joined ? Object.keys(media.participants) : [])])]
  const users = useUsers(ids)

  const errorBanner = media.error && (
    <div role="alert" className="flex items-center gap-2 rounded-lg bg-dnd/15 px-3 py-2 text-sm text-dnd">
      <span className="flex-1">{media.error}</span>
      <button type="button" onClick={media.dismissError} aria-label="Kapat" className="rounded p-0.5 hover:bg-dnd/20">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )

  if (!joined || !voice) {
    const count = channel.voiceMembers.length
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
            joinVoice(server, channel).catch(() => {})
          }}
          className="rounded-full bg-online px-6 py-2.5 font-semibold text-background hover:opacity-90"
        >
          Sese katıl
        </button>
        <p className="max-w-xs text-xs text-muted-foreground">Katıldığında tarayıcın mikrofon izni isteyecek.</p>
        {errorBanner}
      </div>
    )
  }

  const controlClass = 'flex size-12 items-center justify-center rounded-full transition-colors'

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-rail">
      {media.error && <div className="px-4 pt-4">{errorBanner}</div>}
      <ul className="grid flex-1 auto-rows-min content-center gap-3 overflow-y-auto p-4 sm:grid-cols-2" aria-label="Katılımcılar">
        {ids.map((uid) => {
          const isMe = uid === me.id
          const remote = media.participants[uid]
          if (!isMe && !remote) return null
          return (
            <Tile
              key={uid}
              user={users[uid]}
              isMe={isMe}
              muted={isMe ? voice.muted : remote.muted}
              deafened={isMe ? voice.deafened : remote.deafened}
              video={isMe ? (voice.camera ? media.cameraStream : null) : remote.camera ? remote.stream : null}
              connection={isMe ? (media.localStream ? 'self' : 'connecting') : remote.connection}
              speaking={!!media.speaking[uid]}
            />
          )
        })}
      </ul>
      <div className="flex items-center justify-center gap-3 p-4" role="toolbar" aria-label="Arama kontrolleri">
        <button
          type="button"
          onClick={() => toggleVoice('camera')}
          aria-pressed={voice.camera}
          aria-label={voice.camera ? 'Kamerayı kapat' : 'Kamerayı aç'}
          className={cn(controlClass, voice.camera ? 'bg-foreground text-background' : 'bg-panel hover:bg-accent')}
        >
          {voice.camera ? <Video className="size-5" aria-hidden="true" /> : <VideoOff className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('muted')}
          aria-pressed={voice.muted}
          aria-label={voice.muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}
          className={cn(controlClass, voice.muted ? 'bg-dnd text-white' : 'bg-panel hover:bg-accent')}
        >
          {voice.muted ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => toggleVoice('deafened')}
          aria-pressed={voice.deafened}
          aria-label={voice.deafened ? 'Sesi aç' : 'Sağırlaştır'}
          className={cn(controlClass, voice.deafened ? 'bg-dnd text-white' : 'bg-panel hover:bg-accent')}
        >
          {voice.deafened ? <HeadphoneOff className="size-5" aria-hidden="true" /> : <Headphones className="size-5" aria-hidden="true" />}
        </button>
        <button type="button" onClick={leaveVoice} aria-label="Ayrıl" className={cn(controlClass, 'bg-dnd text-white hover:opacity-90')}>
          <PhoneOff className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
