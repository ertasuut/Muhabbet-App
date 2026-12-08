'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { collection, deleteDoc, doc, getDoc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore'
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
  dismissDm: (dmId: string) => void
  dismissAnnouncement: (announcementId: string) => Promise<void>
  dismissSystemAlert: (alertId: string) => void
  clearAllNotifications: () => Promise<void>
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
    // Gizli sekme ya da depolama kapalıysa sessizce yok sayılır.
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { me, servers, dms } = useChat()
  const [hasAdminDoc, setHasAdminDoc] = useState(false)
  const isHeadAdmin = hasAdminDoc || Boolean((me as { isHeadAdmin?: boolean }).isHeadAdmin)

  const [rawAnnouncements, setRawAnnouncements] = useState<Announcement[]>([])
  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>([])
  const [dismissedDmKeys, setDismissedDmKeys] = useState<Record<string, number>>({})
  const [systemAlerts, setSystemAlerts] = useState<SystemAlert[]>([])
  const [, forceTick] = useState(0)
  const prevServersRef = useRef<{ id: string; name: string }[] | null>(null)
  const prevBannedRef = useRef(!!me.banned)
  const seenSystemCountRef = useRef(0)

  useEffect(() => {
    let active = true
    getDoc(doc(getDb(), 'admins', me.id))
      .then((snap) => {
        if (active) setHasAdminDoc(snap.exists())
      })
      .catch(() => {
        if (active) setHasAdminDoc(false)
      })
    return () => {
      active = false
    }
  }, [me.id])

  useEffect(
    () =>
      onSnapshot(
        collection(getDb(), 'users', me.id, 'dismissedAnnouncements'),
        (snap) => {
          setDismissedAnnIds(snap.docs.map((d) => d.id))
        },
        () => setDismissedAnnIds([]),
      ),
    [me.id],
  )

  useEffect(
    () =>
      onSnapshot(
        query(collection(getDb(), 'announcements'), orderBy('createdAt', 'desc'), limit(20)),
        (snap) => {
          setRawAnnouncements(
            snap.docs.map((d) => ({ id: d.id, text: String(d.data().text ?? ''), ts: toMillis(d.data().createdAt) })),
          )
        },
        () => setRawAnnouncements([]),
      ),
    [],
  )

  const announcements = useMemo(
    () => rawAnnouncements.filter((a) => !dismissedAnnIds.includes(a.id)),
    [rawAnnouncements, dismissedAnnIds],
  )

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
        .filter((d) => {
          const seenAt = Math.max(readLS(LS_DM_PREFIX + d.dmId), dismissedDmKeys[d.dmId] ?? 0)
          return d.ts > seenAt
        })
        .sort((a, b) => b.ts - a.ts),
    [dms, me.id, dismissedDmKeys],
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

  const dismissDm = useCallback((dmId: string) => {
    const now = Date.now()
    writeLS(LS_DM_PREFIX + dmId, now)
    setDismissedDmKeys((prev) => ({ ...prev, [dmId]: now }))
    forceTick((t) => t + 1)
  }, [])

  const dismissAnnouncement = useCallback(
    async (announcementId: string) => {
      setDismissedAnnIds((prev) => (prev.includes(announcementId) ? prev : [...prev, announcementId]))
      const db = getDb()
      if (isHeadAdmin) {
        await deleteDoc(doc(db, 'announcements', announcementId)).catch(() => {})
      } else {
        await setDoc(doc(db, 'users', me.id, 'dismissedAnnouncements', announcementId), {
          at: serverTimestamp(),
        }).catch(() => {})
      }
    },
    [me.id, isHeadAdmin],
  )

  const dismissSystemAlert = useCallback((alertId: string) => {
    setSystemAlerts((prev) => {
      const next = prev.filter((item) => item.id !== alertId)
      seenSystemCountRef.current = Math.min(seenSystemCountRef.current, next.length)
      return next
    })
  }, [])

  const clearAllNotifications = useCallback(async () => {
    const now = Date.now()
    for (const d of dmItems) {
      writeLS(LS_DM_PREFIX + d.dmId, now)
    }
    setDismissedDmKeys((prev) => {
      const next = { ...prev }
      for (const d of dmItems) next[d.dmId] = Math.max(next[d.dmId] ?? 0, now)
      return next
    })

    const annIds = announcements.map((a) => a.id)
    if (annIds.length > 0) {
      setDismissedAnnIds((prev) => Array.from(new Set([...prev, ...annIds])))
      const db = getDb()
      if (isHeadAdmin) {
        await Promise.allSettled(annIds.map((id) => deleteDoc(doc(db, 'announcements', id))))
      } else {
        await Promise.allSettled(
          annIds.map((id) =>
            setDoc(doc(db, 'users', me.id, 'dismissedAnnouncements', id), { at: serverTimestamp() }),
          ),
        )
      }
    }

    setSystemAlerts([])
    seenSystemCountRef.current = 0
    forceTick((t) => t + 1)
  }, [dmItems, announcements, me.id, isHeadAdmin])

  const value = useMemo(
    () => ({
      dmItems,
      announcements,
      systemAlerts,
      unreadCount,
      markDmRead,
      markAllSeen,
      dismissDm,
      dismissAnnouncement,
      dismissSystemAlert,
      clearAllNotifications,
    }),
    [
      dmItems,
      announcements,
      systemAlerts,
      unreadCount,
      markDmRead,
      markAllSeen,
      dismissDm,
      dismissAnnouncement,
      dismissSystemAlert,
      clearAllNotifications,
    ],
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