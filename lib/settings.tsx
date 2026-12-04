'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

export type AppTheme = 'dark' | 'midnight' | 'light'
export type MessageDensity = 'cozy' | 'compact'
export type FontSizeOption = 14 | 15 | 16 | 18

export type UserPreferences = {
  theme: AppTheme
  messageDensity: MessageDensity
  fontSize: FontSizeOption
  reducedMotion: boolean
  audioInputId: string
  audioOutputId: string
  videoInputId: string
  outputVolume: number
  echoCancellation: boolean
  noiseSuppression: boolean
  autoGainControl: boolean
  voiceSounds: boolean
  messageSounds: boolean
  desktopNotifications: boolean
  enterToSend: boolean
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'dark',
  messageDensity: 'cozy',
  fontSize: 16,
  reducedMotion: false,
  audioInputId: 'default',
  audioOutputId: 'default',
  videoInputId: 'default',
  outputVolume: 100,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  voiceSounds: true,
  messageSounds: true,
  desktopNotifications: false,
  enterToSend: true,
}

const STORAGE_KEY = 'muhabbet:settings:v1'

type SettingsContextValue = {
  prefs: UserPreferences
  updatePrefs: (patch: Partial<UserPreferences>) => void
  resetPrefs: () => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<UserPreferences>
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      theme: parsed.theme === 'midnight' || parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : 'dark',
      messageDensity: parsed.messageDensity === 'compact' ? 'compact' : 'cozy',
      fontSize: ([14, 15, 16, 18] as const).includes(parsed.fontSize as FontSizeOption) ? (parsed.fontSize as FontSizeOption) : 16,
      outputVolume:
        typeof parsed.outputVolume === 'number' && Number.isFinite(parsed.outputVolume)
          ? Math.min(100, Math.max(0, Math.round(parsed.outputVolume)))
          : 100,
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function playCueSound(kind: 'join' | 'leave' | 'mute' | 'unmute' | 'message') {
  if (typeof window === 'undefined') return
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return
  try {
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const notes: Record<typeof kind, { freq: number; delay: number; dur: number }[]> = {
      join: [
        { freq: 523.25, delay: 0, dur: 0.08 },
        { freq: 659.25, delay: 0.07, dur: 0.12 },
      ],
      leave: [
        { freq: 440, delay: 0, dur: 0.08 },
        { freq: 329.63, delay: 0.07, dur: 0.12 },
      ],
      mute: [{ freq: 340, delay: 0, dur: 0.07 }],
      unmute: [{ freq: 520, delay: 0, dur: 0.07 }],
      message: [{ freq: 620, delay: 0, dur: 0.06 }],
    }
    for (const n of notes[kind]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(n.freq, now + n.delay)
      gain.gain.setValueAtTime(0.06, now + n.delay)
      gain.gain.exponentialRampToValueAtTime(0.001, now + n.delay + n.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.delay)
      osc.stop(now + n.delay + n.dur + 0.02)
    }
    setTimeout(() => {
      ctx.close().catch(() => {})
    }, 350)
  } catch {
    // Ignore blocked audio context before user gesture
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFERENCES)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    setPrefs(loadPreferences())
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs, hydrated])

  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('dark', 'midnight', 'light')
    root.classList.add(prefs.theme)
    root.dataset.theme = prefs.theme
    root.dataset.reducedMotion = prefs.reducedMotion ? 'true' : 'false'
    root.style.fontSize = `${prefs.fontSize}px`
  }, [prefs.theme, prefs.fontSize, prefs.reducedMotion])

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }))
  }, [])

  const resetPrefs = useCallback(() => {
    setPrefs(DEFAULT_PREFERENCES)
  }, [])

  const value = useMemo(() => ({ prefs, updatePrefs, resetPrefs }), [prefs, updatePrefs, resetPrefs])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useUserSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useUserSettings must be used within SettingsProvider')
  return ctx
}
