'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Eye,
  EyeOff,
  HeadphoneOff,
  Headphones,
  Loader2,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  MonitorOff,
  MonitorUp,
  Pause,
  Phone,
  PhoneOff,
  Play,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { collection, onSnapshot } from 'firebase/firestore'
import { cn } from '@/lib/utils'
import { getDb } from '@/lib/firebase'
import { useUserSettings } from '@/lib/settings'
import { toMillis, type UserProfile } from '@/lib/types'
import type { PeerConnectionState, ScreenQuality } from '@/lib/voice-session'
import { useChat, useUsers } from './store'
import { useVoiceMedia } from './voice-media'
import { useDmCallState } from './dm-call-state'
import { UserAvatar } from './user-avatar'

const STALE_MS = 90_000
const STEALTH_KEY = 'muhabbet.headmin.stealth'

function readStealth(): boolean {
  try {
    return window.localStorage.getItem(STEALTH_KEY) === '1'
  } catch {
    return false
  }
}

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
  sharing: boolean
}

function Tile({ user, isMe, muted, deafened, video, connection, speaking, sharing }: TileProps) {
  const connecting = connection === 'connecting'
  return (
    <li
      className={cn(
        'relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-panel ring-2 ring-transparent ring-offset-2 ring-offset-rail transition-shadow',
        speaking && 'ring-online',
      )}
    >
      {video ? <StreamVideo stream={video} mirrored={isMe} /> : <UserAvatar user={user} size="xl" showStatus={false} />}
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
        {sharing && <MonitorUp className="size-3.5 text-primary" aria-label="Ekran paylaşıyor" />}
        {user?.name ?? '...'}
        {isMe && ' (Sen)'}
      </span>
    </li>
  )
}

const SIZE_CLASS = { sm: 'max-w-md', md: 'max-w-3xl', lg: 'max-w-none' } as const
type StageSize = keyof typeof SIZE_CLASS
const SIZE_LABEL: Record<StageSize, string> = { sm: 'Küçük', md: 'Orta', lg: 'Geniş' }

const stageButton =
  'flex items-center gap-1.5 rounded-md bg-background/70 px-2.5 py-1.5 text-xs font-medium backdrop-blur transition-colors hover:bg-background disabled:cursor-not-allowed disabled:opacity-50'

function ScreenStage({ uid, user, users }: { uid: string; user?: UserProfile; users: Record<string, UserProfile> }) {
  const { me } = useChat()
  const media = useVoiceMedia()
  const { prefs } = useUserSettings()
  const isMe = uid === me.id
  const remote = media.participants[uid]
  const stream = isMe ? media.screen.stream : (remote?.screenStream ?? null)
  const paused = isMe ? media.screen.paused : !!remote?.screenPaused
  const blocked = !isMe && !!remote?.screenBlocked.includes(me.id)
  const deafened = media.call?.deafened ?? false
  const actions = media.screenActions

  const figureRef = useRef<HTMLElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [size, setSize] = useState<StageSize>('lg')
  const [volume, setVolume] = useState(prefs.outputVolume)
  const [localMuted, setLocalMuted] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [viewersOpen, setViewersOpen] = useState(false)

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.srcObject = stream
  }, [stream, blocked])

  const silent = isMe || localMuted || deafened || blocked
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.muted = silent
    el.volume = Math.min(1, Math.max(0, volume / 100))
    el.play().catch(() => {
      if (!el.muted) setLocalMuted(true)
    })
  }, [silent, volume, stream, blocked])

  useEffect(() => {
    const el = videoRef.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!el?.setSinkId || !prefs.audioOutputId || prefs.audioOutputId === 'default') return
    el.setSinkId(prefs.audioOutputId).catch(() => {})
  }, [prefs.audioOutputId, stream])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === figureRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = () => {
    const el = figureRef.current
    if (!el) return
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else el.requestFullscreen?.().catch(() => {})
  }

  const hasVideo = !!stream && stream.getVideoTracks().length > 0
  const viewers = Object.values(media.participants)

  return (
    <figure
      ref={figureRef}
      className={cn(
        'group relative mx-auto w-full overflow-hidden bg-black',
        fullscreen ? 'h-screen max-w-none rounded-none' : cn('aspect-video rounded-xl', SIZE_CLASS[size]),
      )}
    >
      {!blocked && (
        <video ref={videoRef} autoPlay playsInline className="absolute inset-0 size-full bg-black object-contain" />
      )}

      {blocked && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/80">
          <EyeOff className="size-8" aria-hidden="true" />
          Yayın sahibi bu yayını izlemene izin vermiyor.
        </div>
      )}
      {!blocked && !hasVideo && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Yayın yükleniyor
        </div>
      )}
      {!blocked && paused && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-white">
          <Pause className="size-10" aria-hidden="true" />
          <p className="font-semibold">Yayın duraklatıldı</p>
        </div>
      )}

      <figcaption className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-background/80 px-2 py-1 text-xs font-medium backdrop-blur">
        <span className="size-2 rounded-full bg-dnd" aria-hidden="true" />
        {isMe ? 'Ekranını paylaşıyorsun' : `${user?.name ?? '...'} ekranını paylaşıyor`}
        {!isMe && remote && !remote.screenAudio && <VolumeX className="size-3.5 opacity-70" aria-label="Yayında ses yok" />}
      </figcaption>

      {isMe && viewersOpen && (
        <div className="absolute right-2 top-2 z-10 w-64 rounded-lg border border-border bg-rail p-3 text-sm shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">İzleyiciler</h3>
            <button
              type="button"
              onClick={() => setViewersOpen(false)}
              aria-label="Kapat"
              className="rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {viewers.length === 0 && <p className="text-xs text-muted-foreground">Odada başka kimse yok.</p>}
          <ul className="flex flex-col gap-1">
            {viewers.map((v) => {
              const isBlocked = media.screen.blocked.includes(v.uid)
              return (
                <li key={v.uid} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{users[v.uid]?.name ?? '...'}</span>
                  <button
                    type="button"
                    onClick={() => void actions.setViewerBlocked(v.uid, !isBlocked)}
                    aria-pressed={!isBlocked}
                    aria-label={isBlocked ? 'İzleme iznini ver' : 'İzleme iznini kaldır'}
                    className={cn(
                      'flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium',
                      isBlocked ? 'bg-dnd/15 text-dnd' : 'bg-secondary text-foreground',
                    )}
                  >
                    {isBlocked ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                    {isBlocked ? 'İzleyemez' : 'İzleyebilir'}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="absolute inset-x-2 bottom-2 flex flex-wrap items-center gap-1.5 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
        {isMe ? (
          <>
            <button type="button" onClick={() => void actions.togglePause()} className={stageButton}>
              {paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
              {paused ? 'Devam et' : 'Duraklat'}
            </button>
            <button
              type="button"
              onClick={() => actions.setAudio(!media.screen.audio)}
              disabled={!media.screen.hasAudio}
              aria-pressed={media.screen.audio && media.screen.hasAudio}
              title={media.screen.hasAudio ? undefined : 'Seçtiğin kaynakta paylaşılabilir ses yok'}
              className={stageButton}
            >
              {media.screen.audio && media.screen.hasAudio ? (
                <Volume2 className="size-4" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
              {media.screen.hasAudio ? (media.screen.audio ? 'Yayın sesi açık' : 'Yayın sesi kapalı') : 'Ses yok'}
            </button>
            <button type="button" onClick={() => void actions.changeSource()} className={stageButton}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Kaynağı değiştir
            </button>
            <button
              type="button"
              onClick={() => setViewersOpen((o) => !o)}
              aria-expanded={viewersOpen}
              className={stageButton}
            >
              <Eye className="size-4" aria-hidden="true" />
              İzleyiciler
            </button>
            <label className={cn(stageButton, 'cursor-pointer')}>
              <span className="sr-only">Yayın kalitesi</span>
              <select
                value={media.screen.quality}
                onChange={(e) => actions.setQuality(e.target.value as ScreenQuality)}
                className="bg-transparent outline-none"
              >
                <option value="detail">Yazı ve detay</option>
                <option value="motion">Hareketli içerik</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => void actions.stop()}
              className={cn(stageButton, 'ml-auto bg-dnd text-white hover:bg-dnd/90')}
            >
              <MonitorOff className="size-4" aria-hidden="true" />
              Yayını durdur
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setLocalMuted((m) => !m)}
              aria-pressed={localMuted}
              aria-label={localMuted ? 'Yayın sesini aç' : 'Yayın sesini kapat'}
              className={stageButton}
            >
              {localMuted || deafened ? <VolumeX className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => {
                setVolume(Number(e.target.value))
                setLocalMuted(false)
              }}
              aria-label="Yayın ses seviyesi"
              className="w-24 accent-primary"
            />
            <div className="ml-auto flex items-center gap-1.5">
              {!fullscreen && (
                <div className="flex overflow-hidden rounded-md bg-background/70 backdrop-blur" role="group" aria-label="Pencere boyutu">
                  {(Object.keys(SIZE_CLASS) as StageSize[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSize(s)}
                      aria-pressed={size === s}
                      className={cn('px-2 py-1.5 text-xs font-medium', size === s ? 'bg-primary text-primary-foreground' : 'hover:bg-background')}
                    >
                      {SIZE_LABEL[s]}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={fullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                className={stageButton}
              >
                {fullscreen ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}
              </button>
            </div>
          </>
        )}
        {isMe && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Tam ekrandan çık' : 'Önizlemeyi tam ekran yap'}
            className={stageButton}
          >
            {fullscreen ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}
          </button>
        )}
      </div>
    </figure>
  )
}

export function CallErrorBanner() {
  const media = useVoiceMedia()
  if (!media.error) return null
  return (
    <div role="alert" className="flex items-center gap-2 rounded-lg bg-dnd/15 px-3 py-2 text-sm text-dnd">
      <span className="flex-1">{media.error}</span>
      <button type="button" onClick={media.dismissError} aria-label="Kapat" className="rounded p-0.5 hover:bg-dnd/20">
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/** Sesli kanal ve DM görüşmeleri için ortak arama arayüzü: katılımcılar, ekran yayınları ve kontroller. */
export function CallPanel({ extraIds = [] }: { extraIds?: string[] }) {
  const { me } = useChat()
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

  const call = media.call
  const filteredExtraIds = stealth ? extraIds.filter((uid) => uid !== me.id) : extraIds
  const ids = [...new Set([me.id, ...filteredExtraIds, ...Object.keys(media.participants)])]
  const users = useUsers(ids)
  if (!call) return null

  const sharers = ids.filter((uid) => (uid === me.id ? media.screen.sharing : !!media.participants[uid]?.screen))
  const controlClass = 'flex size-12 items-center justify-center rounded-full transition-colors'

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-rail">
      {media.error && (
        <div className="px-4 pt-4">
          <CallErrorBanner />
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-4">
        {sharers.length > 0 && (
          <div className="mb-4 flex flex-col gap-3" aria-label="Ekran yayınları">
            {sharers.map((uid) => (
              <ScreenStage key={uid} uid={uid} user={users[uid]} users={users} />
            ))}
          </div>
        )}
        <ul
          className={cn('grid auto-rows-min gap-3', sharers.length === 0 ? 'content-center sm:grid-cols-2' : 'grid-cols-2 md:grid-cols-3')}
          aria-label="Katılımcılar"
        >
          {ids.map((uid) => {
            const isMe = uid === me.id
            const remote = media.participants[uid]
            if (!isMe && !remote) return null
            return (
              <Tile
                key={uid}
                user={users[uid]}
                isMe={isMe}
                muted={isMe ? call.muted : remote.muted}
                deafened={isMe ? call.deafened : remote.deafened}
                video={isMe ? (call.camera ? media.cameraStream : null) : remote.camera ? remote.stream : null}
                connection={isMe ? (media.localStream ? 'self' : 'connecting') : remote.connection}
                speaking={!!media.speaking[uid]}
                sharing={isMe ? media.screen.sharing : !!remote.screen}
              />
            )
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 p-4" role="toolbar" aria-label="Arama kontrolleri">
        <button
          type="button"
          onClick={() => call.toggle('camera')}
          aria-pressed={call.camera}
          aria-label={call.camera ? 'Kamerayı kapat' : 'Kamerayı aç'}
          className={cn(controlClass, call.camera ? 'bg-foreground text-background' : 'bg-panel hover:bg-accent')}
        >
          {call.camera ? <Video className="size-5" aria-hidden="true" /> : <VideoOff className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => call.toggle('muted')}
          aria-pressed={call.muted}
          aria-label={call.muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}
          className={cn(controlClass, call.muted ? 'bg-dnd text-white' : 'bg-panel hover:bg-accent')}
        >
          {call.muted ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          onClick={() => call.toggle('deafened')}
          aria-pressed={call.deafened}
          aria-label={call.deafened ? 'Sesi aç' : 'Sağırlaştır'}
          className={cn(controlClass, call.deafened ? 'bg-dnd text-white' : 'bg-panel hover:bg-accent')}
        >
          {call.deafened ? <HeadphoneOff className="size-5" aria-hidden="true" /> : <Headphones className="size-5" aria-hidden="true" />}
        </button>
        {media.screen.supported && (
          <button
            type="button"
            onClick={() => void (media.screen.sharing ? media.screenActions.stop() : media.screenActions.start())}
            aria-pressed={media.screen.sharing}
            aria-label={media.screen.sharing ? 'Ekran paylaşımını durdur' : 'Ekran paylaş'}
            title={media.screen.sharing ? 'Paylaşımı durdur' : 'Ekran paylaş'}
            className={cn(controlClass, media.screen.sharing ? 'bg-online text-background' : 'bg-panel hover:bg-accent')}
          >
            {media.screen.sharing ? <MonitorOff className="size-5" aria-hidden="true" /> : <MonitorUp className="size-5" aria-hidden="true" />}
          </button>
        )}
        <button type="button" onClick={call.leave} aria-label="Ayrıl" className={cn(controlClass, 'bg-dnd text-white hover:opacity-90')}>
          <PhoneOff className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

// ---- DM görüşmeleri ------------------------------------------------------------------------------

function useDmCallPresence(dmId: string, myId: string) {
  const [docs, setDocs] = useState<{ id: string; last: number }[]>([])
  const [, setTick] = useState(0)

  useEffect(() => {
    const unsub = onSnapshot(
      collection(getDb(), `dms/${dmId}/voice`),
      (snap) =>
        setDocs(snap.docs.map((d) => ({ id: d.id, last: toMillis(d.data({ serverTimestamps: 'estimate' }).lastSeen) }))),
      () => setDocs([]),
    )
    const timer = setInterval(() => setTick((t) => t + 1), 15_000)
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [dmId])

  const now = Date.now()
  return docs.filter((d) => d.id !== myId && now - d.last < STALE_MS).map((d) => d.id)
}

export function DmCallButton({ dmId, partnerName }: { dmId: string; partnerName: string }) {
  const dm = useDmCallState()
  const inThis = dm.call?.dmId === dmId
  return (
    <button
      type="button"
      onClick={() => (inThis ? dm.end() : void dm.start(dmId, partnerName))}
      aria-label={inThis ? 'Görüşmeden ayrıl' : 'Sesli arama başlat'}
      title={inThis ? 'Görüşmeden ayrıl' : 'Sesli arama başlat'}
      className={cn(
        'ml-auto rounded-md p-1.5 transition-colors',
        inThis ? 'bg-dnd text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {inThis ? <PhoneOff className="size-5" aria-hidden="true" /> : <Phone className="size-5" aria-hidden="true" />}
    </button>
  )
}

export function DmCallSection({ dmId, partnerId, partnerName }: { dmId: string; partnerId: string; partnerName: string }) {
  const { me } = useChat()
  const dm = useDmCallState()
  const others = useDmCallPresence(dmId, me.id)
  const inThis = dm.call?.dmId === dmId

  if (inThis) {
    return (
      <div className="flex h-[58%] min-h-[300px] shrink-0 border-b border-border">
        <CallPanel extraIds={[partnerId]} />
      </div>
    )
  }
  if (others.length > 0) {
    return (
      <div className="flex items-center gap-3 border-b border-border bg-online/10 px-4 py-2.5 text-sm">
        <Phone className="size-4 text-online" aria-hidden="true" />
        <span className="flex-1">{partnerName} ile sesli görüşme sürüyor.</span>
        <button
          type="button"
          onClick={() => void dm.start(dmId, partnerName)}
          className="rounded-md bg-online px-3 py-1.5 text-xs font-semibold text-background hover:opacity-90"
        >
          Katıl
        </button>
      </div>
    )
  }
  return null
}