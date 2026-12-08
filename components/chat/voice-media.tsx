'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getDb } from '@/lib/firebase'
import { useUserSettings } from '@/lib/settings'
import {
  VoiceSession,
  screenShareSupported,
  type RemoteParticipant,
  type ScreenQuality,
  type ScreenState,
} from '@/lib/voice-session'
import { useChat } from './store'
import { useDmCallState } from './dm-call-state'

type FlagKey = 'muted' | 'deafened' | 'camera'

export type ActiveCall = {
  kind: 'channel' | 'dm'
  muted: boolean
  deafened: boolean
  camera: boolean
  toggle: (key: FlagKey) => void
  leave: () => void
}

export type ScreenActions = {
  start: () => Promise<void>
  stop: () => Promise<void>
  togglePause: () => Promise<void>
  setAudio: (on: boolean) => void
  changeSource: () => Promise<void>
  setViewerBlocked: (uid: string, blocked: boolean) => Promise<void>
  setQuality: (quality: ScreenQuality) => void
}

type VoiceMediaValue = {
  call: ActiveCall | null
  localStream: MediaStream | null
  cameraStream: MediaStream | null
  participants: Record<string, RemoteParticipant>
  speaking: Record<string, boolean>
  error: string | null
  dismissError: () => void
  screen: ScreenState & { stream: MediaStream | null; supported: boolean }
  screenActions: ScreenActions
}

const VoiceMediaContext = createContext<VoiceMediaValue | null>(null)

const SPEAKING_THRESHOLD = 0.035

const IDLE_SCREEN: ScreenState = { sharing: false, paused: false, audio: true, hasAudio: false, blocked: [], quality: 'detail' }

function useSpeaking(streams: [string, MediaStream][]) {
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({})
  const key = streams.map(([id, s]) => `${id}:${s.id}:${s.getAudioTracks().length}`).join('|')
  const streamsRef = useRef(streams)
  streamsRef.current = streams

  useEffect(() => {
    const entries = streamsRef.current.filter(([, s]) => s.getAudioTracks().length > 0)
    if (entries.length === 0) {
      setSpeaking({})
      return
    }
    const ctx = new AudioContext()
    ctx.resume().catch(() => {})
    const meters = entries.map(([id, stream]) => {
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      return { id, analyser, buffer: new Uint8Array(analyser.fftSize) }
    })
    const timer = setInterval(() => {
      const next: Record<string, boolean> = {}
      for (const { id, analyser, buffer } of meters) {
        analyser.getByteTimeDomainData(buffer)
        let sum = 0
        for (const v of buffer) {
          const x = (v - 128) / 128
          sum += x * x
        }
        if (Math.sqrt(sum / buffer.length) > SPEAKING_THRESHOLD) next[id] = true
      }
      setSpeaking((prev) => {
        const a = Object.keys(prev).sort().join()
        const b = Object.keys(next).sort().join()
        return a === b ? prev : next
      })
    }, 200)
    return () => {
      clearInterval(timer)
      ctx.close().catch(() => {})
    }
  }, [key])

  return speaking
}

function RemoteAudio({
  stream,
  muted,
  volume,
  sinkId,
}: {
  stream: MediaStream
  muted: boolean
  volume: number
  sinkId: string
}) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.srcObject = stream
    el.play().catch(() => {})
  }, [stream])
  useEffect(() => {
    if (ref.current) ref.current.muted = muted
  }, [muted])
  useEffect(() => {
    if (ref.current) ref.current.volume = Math.min(1, Math.max(0, volume / 100))
  }, [volume])
  useEffect(() => {
    const el = ref.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!el?.setSinkId || !sinkId || sinkId === 'default') return
    el.setSinkId(sinkId).catch(() => {})
  }, [sinkId])
  return <audio ref={ref} autoPlay className="hidden" />
}

export function VoiceMediaProvider({ children }: { children: ReactNode }) {
  const { me, voice, leaveVoice, toggleVoice } = useChat()
  const dm = useDmCallState()
  const { prefs } = useUserSettings()
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const sessionRef = useRef<VoiceSession | null>(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const roomBase = voice
    ? `servers/${voice.serverId}/channels/${voice.channelId}`
    : dm.call
      ? `dms/${dm.call.dmId}`
      : null
  const kind: 'channel' | 'dm' | null = voice ? 'channel' : dm.call ? 'dm' : null
  const isStealth = Boolean(voice && voice.stealth === true)

  const leaveRef = useRef<() => void>(() => {})
  leaveRef.current = () => {
    if (voice) void leaveVoice()
    else dm.end()
  }
  const toggleRef = useRef<(key: FlagKey) => void>(() => {})
  toggleRef.current = (key) => {
    if (voice) toggleVoice(key)
    else dm.toggle(key)
  }

  useEffect(() => {
    if (voice && dm.call) dm.end()
  }, [voice, dm])

  useEffect(() => {
    if (!roomBase) return
    const p = prefsRef.current
    const session = new VoiceSession(
      getDb(),
      me.id,
      roomBase,
      () => setVersion((v) => v + 1),
      {
        audioInputId: p.audioInputId,
        videoInputId: p.videoInputId,
        echoCancellation: p.echoCancellation,
        noiseSuppression: p.noiseSuppression,
        autoGainControl: p.autoGainControl,
        stealth: isStealth,
      },
    )
    sessionRef.current = session
    setError(null)
    session
      .start()
      .then(() => {
        if (isStealth && session.localStream) {
          for (const track of session.localStream.getAudioTracks()) {
            track.enabled = false
          }
        }
      })
      .catch((err: Error) => {
        setError(err.message || 'Sesli odaya bağlanılamadı.')
        leaveRef.current()
      })
    return () => {
      session.stop()
      if (sessionRef.current === session) sessionRef.current = null
      setVersion((v) => v + 1)
    }
  }, [roomBase, me.id, isStealth])

  const source = voice ?? dm.call
  const muted = isStealth ? true : (source?.muted ?? false)
  const deafened = source?.deafened ?? false
  const camera = isStealth ? false : (source?.camera ?? false)

  useEffect(() => {
    const session = sessionRef.current
    if (!session) return
    if (isStealth && session.localStream) {
      for (const track of session.localStream.getAudioTracks()) {
        track.enabled = false
      }
    }
    session.update({ muted, deafened, camera }).catch((err: Error) => {
      setError(err.message)
      toggleRef.current('camera')
    })
  }, [muted, deafened, camera, roomBase, isStealth])

  const snapshot = useMemo(() => {
    void version
    const session = sessionRef.current
    const list = session?.participants() ?? []
    return {
      localStream: session?.localStream ?? null,
      cameraStream: session?.cameraStream ?? null,
      screenState: session?.screenState() ?? IDLE_SCREEN,
      screenStream: session?.screenStream ?? null,
      list,
      participants: Object.fromEntries(list.map((p) => [p.uid, p])),
    }
  }, [version])

  const audioStreams = useMemo(() => {
    const entries: [string, MediaStream][] = []
    if (snapshot.localStream) entries.push([me.id, snapshot.localStream])
    for (const p of snapshot.list) if (p.stream) entries.push([p.uid, p.stream])
    return entries
  }, [snapshot, me.id])

  const rawSpeaking = useSpeaking(audioStreams)
  const speaking = useMemo(() => {
    if (!muted && !deafened) return rawSpeaking
    const { [me.id]: _self, ...rest } = rawSpeaking
    return rest
  }, [rawSpeaking, muted, deafened, me.id])

  const run = useCallback(async (task: (s: VoiceSession) => Promise<unknown> | unknown) => {
    const session = sessionRef.current
    if (!session) return
    try {
      await task(session)
    } catch (err) {
      setError((err as Error).message || 'Ekran paylaşımı başlatılamadı.')
    }
  }, [])

  const screenActions = useMemo<ScreenActions>(
    () => ({
      start: () => run((s) => s.startScreen()),
      stop: () => run((s) => s.stopScreen()),
      togglePause: () => run((s) => s.togglePauseScreen()),
      setAudio: (on) => void run((s) => s.setScreenAudio(on)),
      changeSource: () => run((s) => s.changeScreenSource()),
      setViewerBlocked: (uid, blocked) => run((s) => s.setViewerBlocked(uid, blocked)),
      setQuality: (quality) => void run((s) => s.setScreenQuality(quality)),
    }),
    [run],
  )

  const call = useMemo<ActiveCall | null>(
    () =>
      kind && source
        ? {
            kind,
            muted,
            deafened,
            camera,
            toggle: (key) => toggleRef.current(key),
            leave: () => leaveRef.current(),
          }
        : null,
    [kind, source, muted, deafened, camera],
  )

  const value = useMemo<VoiceMediaValue>(
    () => ({
      call,
      localStream: snapshot.localStream,
      cameraStream: snapshot.cameraStream,
      participants: snapshot.participants,
      speaking,
      error,
      dismissError: () => setError(null),
      screen: { ...snapshot.screenState, stream: snapshot.screenStream, supported: screenShareSupported() },
      screenActions,
    }),
    [call, snapshot, speaking, error, screenActions],
  )

  return (
    <VoiceMediaContext.Provider value={value}>
      {children}
      {snapshot.list.map((p) =>
        p.stream ? (
          <RemoteAudio
            key={p.uid}
            stream={p.stream}
            muted={deafened}
            volume={prefs.outputVolume}
            sinkId={prefs.audioOutputId}
          />
        ) : null,
      )}
    </VoiceMediaContext.Provider>
  )
}

export function useVoiceMedia() {
  const ctx = useContext(VoiceMediaContext)
  if (!ctx) throw new Error('useVoiceMedia must be used within VoiceMediaProvider')
  return ctx
}