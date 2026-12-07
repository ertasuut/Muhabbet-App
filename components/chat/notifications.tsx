'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore'
import { getDb } from '@/lib/firebase'
import { toMillis } from '@/lib/types'
import { useChat, dmPartner } from './store'

export type DmNotification = {
  dmId: string
  partnerId: string
  authorId: string
  text: string
  ts: number
}

export type Announcement = { id: string; text: string; ts: number }
export type SystemAlert = { id: string; text: string; ts: number }

type NotificationsValue = {
  dmItems: DmNotification[]
  announcements: Announcement[]
  systemAlerts: SystemAlert[]
  unreadCount: number
  markDmRead: (dmId: string) => void
  markAllSeen: () => void
}

const NotificationsContext = createContext<NotificationsValue | null>(null)

const LS_DM_PREFIX = 'muhabbet.notif.dmSeen.'
const LS_ANN_SEEN_AT = 'muhabbet.notif.annSeenAt'

function readLS(key: string): number {
  try {
    return Number(window.localStorage.getItem(key) ?? 0) || 0
  } catch {
    return 0
  }
}
function writeLS(key: string, value: number) {
  try {
    window.localStorage.setItem(key, String(value))
  } catch {
    // Gizli sekme ya da depolama kapalıysa sessizce yok sayılır; bildirimler o oturumda tekrar görünebilir.
  }
}

/**
 * DM önizlemeleri, headmin duyuruları ve oturum içi sistem uyarılarını tek yerde toplar.
 * Okundu bilgisi tarayıcıya (localStorage) yazılır; cihazlar arasında senkronize değildir.
 * Sistem uyarıları (yasaklanma, sunucudan çıkarılma) yalnızca bu oturumda tutulur, sayfa
 * yenilenince kaybolur — bunun için ayrıca bir sunucu taraflı kayıt yoktur.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { me, servers, dms } = useChat()
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [systemAlerts, setSystemAlerts] = useState<SystemAlert[]>([])
  const [, forceTick] = useState(0)
  const prevServersRef = useRef<{ id: string; name: string }[] | null>(null)
  const prevBannedRef = useRef(!!me.banned)
  const seenSystemCountRef = useRef(0)

  useEffect(
    () =>
      onSnapshot(
        query(collection(getDb(), 'announcements'), orderBy('createdAt', 'desc'), limit(20)),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, text: String(d.data().text ?? ''), ts: toMillis(d.data().createdAt) })),
          )
        },
        () => setAnnouncements([]),
      ),
    [],
  )

  // Sunucu listesinden biri kaybolursa (silindi ya da atıldın) bunu bir sistem uyarısına çeviririz.
  useEffect(() => {
    const prev = prevServersRef.current
    if (prev) {
      const ids = new Set(servers.map((s) => s.id))
      const removed = prev.filter((p) => !ids.has(p.id))
      if (removed.length > 0) {
        setSystemAlerts((list) => [
          ...removed.map((r) => ({ id: `srv_${r.id}_${Date.now()}`, text: `"${r.name}" sunucusundaki üyeliğin sona erdi.`, ts: Date.now() })),
          ...list,
        ].slice(0, 30))
      }
    }
    prevServersRef.current = servers.map((s) => ({ id: s.id, name: s.name }))
  }, [servers])

  // Hesap yasaklandığında (headmin tarafından) tek seferlik bir uyarı ekleriz.
  useEffect(() => {
    const banned = !!me.banned
    if (banned && !prevBannedRef.current) {
      setSystemAlerts((list) => [{ id: `ban_${Date.now()}`, text: 'Hesabın bir yönetici tarafından kısıtlandı.', ts: Date.now() }, ...list].slice(0, 30))
    }
    prevBannedRef.current = banned
  }, [me.banned])

  const dmItems = useMemo<DmNotification[]>(
    () =>
      dms
        .filter((d) => d.lastMessageAuthorId && d.lastMessageAuthorId !== me.id)
        .map((d) => ({
          dmId: d.id,
          partnerId: dmPartner(d, me.id),
          authorId: d.lastMessageAuthorId as string,
          text: d.lastMessageText ?? '',
          ts: d.updatedAt,
        }))
        .filter((d) => d.ts > readLS(LS_DM_PREFIX + d.dmId))
        .sort((a, b) => b.ts - a.ts),
    [dms, me.id],
  )

  const unreadAnnouncements = useMemo(() => {
    const seenAt = readLS(LS_ANN_SEEN_AT)
    return announcements.filter((a) => a.ts > seenAt)
  }, [announcements])

  const unreadSystemCount = Math.max(0, systemAlerts.length - seenSystemCountRef.current)
  const unreadCount = dmItems.length + unreadAnnouncements.length + unreadSystemCount

  const markDmRead = useCallback((dmId: string) => {
    writeLS(LS_DM_PREFIX + dmId, Date.now())
    forceTick((t) => t + 1)
  }, [])

  const markAllSeen = useCallback(() => {
    if (announcements[0]) writeLS(LS_ANN_SEEN_AT, announcements[0].ts)
    seenSystemCountRef.current = systemAlerts.length
    for (const d of dmItems) writeLS(LS_DM_PREFIX + d.dmId, Date.now())
    forceTick((t) => t + 1)
  }, [announcements, systemAlerts, dmItems])

  const value = useMemo(
    () => ({ dmItems, announcements, systemAlerts, unreadCount, markDmRead, markAllSeen }),
    [dmItems, announcements, systemAlerts, unreadCount, markDmRead, markAllSeen],
  )

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

export function useNotifications() {
  const ctx = useContext(NotificationsContext)
  if (!ctx) throw new Error('useNotifications must be used within NotificationsProvider')
  return ctx
}

export function markDmReadOnStorage(dmId: string) {
  writeLS(LS_DM_PREFIX + dmId, Date.now())
}
