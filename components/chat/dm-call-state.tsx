'use client'

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useChat } from './store'

export type DmCall = {
  dmId: string
  partnerName: string
  muted: boolean
  deafened: boolean
  camera: boolean
}

type DmCallValue = {
  call: DmCall | null
  start: (dmId: string, partnerName: string) => Promise<void>
  end: () => void
  toggle: (key: 'muted' | 'deafened' | 'camera') => void
}

const DmCallContext = createContext<DmCallValue | null>(null)

// Birebir (DM) görüşmelerin durumunu tutar. Medya bağlantısını VoiceMediaProvider kurar.
export function DmCallStateProvider({ children }: { children: ReactNode }) {
  const { voice, leaveVoice } = useChat()
  const [call, setCall] = useState<DmCall | null>(null)

  const start = useCallback(
    async (dmId: string, partnerName: string) => {
      // Aynı anda tek bir ses bağlantısı olabilir.
      if (voice) await leaveVoice()
      setCall({ dmId, partnerName, muted: false, deafened: false, camera: false })
    },
    [voice, leaveVoice],
  )

  const end = useCallback(() => setCall(null), [])

  const toggle = useCallback((key: 'muted' | 'deafened' | 'camera') => {
    setCall((c) => (c ? { ...c, [key]: !c[key] } : c))
  }, [])

  const value = useMemo(() => ({ call, start, end, toggle }), [call, start, end, toggle])
  return <DmCallContext.Provider value={value}>{children}</DmCallContext.Provider>
}

export function useDmCallState() {
  const ctx = useContext(DmCallContext)
  if (!ctx) throw new Error('useDmCallState must be used within DmCallStateProvider')
  return ctx
}
