'use client'

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getDb } from '@/lib/firebase'
import { useUserSettings } from '@/lib/settings'
import { VoiceSession, type RemoteParticipant } from '@/lib/voice-session'
import { useChat } from './store'

type VoiceMediaValue = {
  localStream: MediaStream | null
  cameraStream: MediaStream | null
  participants: Record<string, RemoteParticipant>
  speaking: Record<string, boolean>
  error: string | null
  dismissError: () => void
}

const VoiceMediaContext = createContext<VoiceMediaValue | null>(null)

const SPEAKING_THRESHOLD = 0.035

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
  const { prefs } = useUserSettings()
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const sessionRef = useRef<VoiceSession | null>(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const roomKey = voice ? `${voice.serverId}/${voice.channelId}` : null

  useEffect(() => {
    if (!roomKey) return
    const [serverId, channelId] = roomKey.split('/')
    const p = prefsRef.current
    const session = new VoiceSession(
      getDb(),
      me.id,
      serverId,
      channelId,
      () => setVersion((v) => v + 1),
      {
        audioInputId: p.audioInputId,
        videoInputId: p.videoInputId,
        echoCancellation: p.echoCancellation,
        noiseSuppression: p.noiseSuppression,
        autoGainControl: p.autoGainControl,
      },
    )
    sessionRef.current = session
    setError(null)
    session.start().catch((err: Error) => {
      setError(err.message || 'Sesli odaya bağlanılamadı.')
      leaveVoice()
    })
    return () => {
      session.stop()
      if (sessionRef.current === session) sessionRef.current = null
      setVersion((v) => v + 1)
    }
  }, [roomKey, me.id, leaveVoice])

  const muted = voice?.muted ?? false
  const deafened = voice?.deafened ?? false
  const camera = voice?.camera ?? false

  useEffect(() => {
    const session = sessionRef.current
    if (!session) return
    session.update({ muted, deafened, camera }).catch((err: Error) => {
      setError(err.message)
      toggleVoice('camera')
    })
  }, [muted, deafened, camera, roomKey, toggleVoice])

  const snapshot = useMemo(() => {
    void version
    const session = sessionRef.current
    const list = session?.participants() ?? []
    return {
      localStream: session?.localStream ?? null,
      cameraStream: session?.cameraStream ?? null,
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

  const value = useMemo<VoiceMediaValue>(
    () => ({
      localStream: snapshot.localStream,
      cameraStream: snapshot.cameraStream,
      participants: snapshot.participants,
      speaking,
      error,
      dismissError: () => setError(null),
    }),
    [snapshot, speaking, error],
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
