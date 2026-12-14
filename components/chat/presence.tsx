'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const PresenceContext = createContext<number>(0)

/**
 * lastSeen bayatlığını düzenli aralıklarla yeniden değerlendirmek için ortak
 * saat. Kullanıcı belgesi güncellenmeden (ör. tarayıcısı kapanınca) çevrimdışı
 * görünmesi gereken kişilerin durumu bu saatle birlikte tazelenir.
 */
export function PresenceProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return <PresenceContext.Provider value={now}>{children}</PresenceContext.Provider>
}

export function usePresenceNow(): number {
  const now = useContext(PresenceContext)
  return now || Date.now()
}
