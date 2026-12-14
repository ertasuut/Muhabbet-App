'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { closeDesktopNotifications, showDesktopNotification, warmUpNotificationWorker, type NotifyAction } from '@/lib/desktop-notify'
import { getDb } from '@/lib/firebase'
import { useUserSettings } from '@/lib/settings'
import { toMillis, type MessageReplyRef } from '@/lib/types'
import { useChat, dmPartner, useUsers } from './store'

export type DmNotification = {
  dmId: string
  partnerId: string
  authorId: string
  text: string
  ts: number
}

export type ReplyNotification = {
  id: string
  kind: 'channel' | 'dm'
  serverId?: string
  serverName?: string
  channelId?: string
  channelName?: string
  dmId?: string
  authorId: string
  text: string
  replySnippet?: string
  /** Mesaj doğrudan @ bahsetme içeriyorsa true. */
  mention?: boolean
  ts: number
}

export type Announcement = { id: string; text: string; ts: number }
export type SystemAlert = { id: string; text: string; ts: number }

type ChannelTrackMeta = {
  serverId: string
  serverName: string
  channelId: string
  channelName: string
  type: 'text' | 'voice'
}

type ChannelMsgRecord = {
  id: string
  authorId: string
  content: string
  ts: number
  replyTo?: MessageReplyRef
  mentions?: string[]
}

type DmMsgRecord = {
  id: string
  authorId: string
  content: string
  ts: number
}

type NotificationsValue = {
  dmItems: DmNotification[]
  replyItems: ReplyNotification[]
  announcements: Announcement[]
  systemAlerts: SystemAlert[]
  unreadCount: number
  unreadChannelCounts: Record<string, number>
  unreadDmCounts: Record<string, number>
  markDmRead: (dmId: string) => void
  markChannelRead: (channelId: string) => void
  markReplyRead: (replyId: string) => void
  markAllSeen: () => void
  dismissDm: (dmId: string) => void
  dismissReply: (replyId: string) => void
  dismissAnnouncement: (announcementId: string) => Promise<void>
  dismissSystemAlert: (alertId: string) => void
  clearAllNotifications: () => Promise<void>
}

const NotificationsContext = createContext<NotificationsValue | null>(null)

const LS_DM_PREFIX = 'muhabbet.notif.dmSeen.'
const LS_CH_PREFIX = 'muhabbet.notif.chSeen.'
const LS_REPLY_PREFIX = 'muhabbet.notif.replySeen.'
const LS_ANN_SEEN_AT = 'muhabbet.notif.annSeenAt'
const NOTIF_SYNC_EVENT = 'muhabbet:notif-sync'

function readLS(key: string): number {
  try {
    return Number(window.localStorage.getItem(key) ?? 0) || 0
  } catch {
    return 0
  }
}

function writeLS(key: string, value: number) {
  try {
    const prev = readLS(key)
    window.localStorage.setItem(key, String(Math.max(prev, value)))
  } catch {
    // Gizli sekme ya da depolama kapalıysa sessizce yok sayılır.
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { me, servers, dms, view, openDm, openChannel, readStamps, markConversationRead } = useChat()
  const { prefs } = useUserSettings()
  const [hasAdminDoc, setHasAdminDoc] = useState(false)
  const isHeadAdmin = hasAdminDoc || Boolean((me as { isHeadAdmin?: boolean }).isHeadAdmin)

  const [rawAnnouncements, setRawAnnouncements] = useState<Announcement[]>([])
  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>([])
  const [dismissedDmKeys, setDismissedDmKeys] = useState<Record<string, number>>({})
  const [dismissedReplyTs, setDismissedReplyTs] = useState<Record<string, number>>({})
  const [channelSeenOverride, setChannelSeenOverride] = useState<Record<string, number>>({})
  const [channelMetaMap, setChannelMetaMap] = useState<Record<string, ChannelTrackMeta>>({})
  const [channelMessagesMap, setChannelMessagesMap] = useState<Record<string, ChannelMsgRecord[]>>({})
  const [dmReplyMap, setDmReplyMap] = useState<Record<string, ReplyNotification[]>>({})
  const [dmMessageRows, setDmMessageRows] = useState<Record<string, DmMsgRecord[]>>({})
  const [systemAlerts, setSystemAlerts] = useState<SystemAlert[]>([])
  const [seenSystemCount, setSeenSystemCount] = useState(0)
  const [tick, setTick] = useState(0)
  const prevServersRef = useRef<{ id: string; name: string }[] | null>(null)
  const prevBannedRef = useRef(!!me.banned)

  const activeDmId = view.kind === 'dm' ? view.dmId : null
  const activeChannelId = view.kind === 'channel' ? view.channelId : null
  const activeServerId = view.kind === 'channel' ? view.serverId : null

  useEffect(() => {
    const onSync = () => setTick((t) => t + 1)
    window.addEventListener(NOTIF_SYNC_EVENT, onSync)
    return () => window.removeEventListener(NOTIF_SYNC_EVENT, onSync)
  }, [])

  // Aktif DM sohbetine girildiğinde veya yeni mesaj geldiğinde o DM'in bildirimini okundu say.
  useEffect(() => {
    if (!activeDmId) return
    const activeDm = dms.find((d) => d.id === activeDmId)
    const seenTs = Math.max(Date.now(), activeDm?.updatedAt ?? 0)
    writeLS(LS_DM_PREFIX + activeDmId, seenTs)
    markConversationRead({ kind: 'dm', dmId: activeDmId }, seenTs)
    setTick((t) => t + 1)
  }, [activeDmId, dms, markConversationRead])

  // Aktif metin kanalına girildiğinde o kanalın okunmamış sayacını sıfırla.
  useEffect(() => {
    if (!activeChannelId || !activeServerId) return
    const msgs = channelMessagesMap[activeChannelId] ?? []
    const maxTs = msgs.reduce((acc, m) => Math.max(acc, m.ts), 0)
    const seenTs = Math.max(Date.now(), maxTs)
    writeLS(LS_CH_PREFIX + activeChannelId, seenTs)
    setChannelSeenOverride((prev) => ({ ...prev, [activeChannelId]: Math.max(prev[activeChannelId] ?? 0, seenTs) }))
    markConversationRead({ kind: 'channel', serverId: activeServerId, channelId: activeChannelId }, seenTs)
    setTick((t) => t + 1)
  }, [activeChannelId, activeServerId, channelMessagesMap, markConversationRead])

  // Üye olunan sunucuların kanallarını dinle.
  useEffect(() => {
    if (servers.length === 0) {
      setChannelMetaMap({})
      return
    }
    const db = getDb()
    const unsubs: (() => void)[] = []
    const perServer: Record<string, Record<string, ChannelTrackMeta>> = {}

    const syncAllMeta = () => {
      const merged: Record<string, ChannelTrackMeta> = {}
      for (const dict of Object.values(perServer)) {
        Object.assign(merged, dict)
      }
      setChannelMetaMap(merged)
    }

    for (const srv of servers) {
      const unsub = onSnapshot(
        collection(db, 'servers', srv.id, 'channels'),
        (snap) => {
          const nextDict: Record<string, ChannelTrackMeta> = {}
          for (const d of snap.docs) {
            const data = d.data()
            const chType = data.type === 'voice' ? 'voice' : 'text'
            nextDict[d.id] = {
              serverId: srv.id,
              serverName: srv.name,
              channelId: d.id,
              channelName: String(data.name ?? 'kanal'),
              type: chType,
            }
          }
          perServer[srv.id] = nextDict
          syncAllMeta()
        },
        () => {
          perServer[srv.id] = {}
          syncAllMeta()
        },
      )
      unsubs.push(unsub)
    }

    return () => {
      unsubs.forEach((u) => u())
    }
  }, [servers])

  // Metin kanallarındaki son 50 mesajı dinleyerek okunmamış sayıyı ve yanıt bildirimlerini üret.
  const textChannelIds = useMemo(
    () =>
      Object.values(channelMetaMap)
        .filter((c) => c.type === 'text')
        .map((c) => `${c.serverId}::${c.channelId}`)
        .sort(),
    [channelMetaMap],
  )

  useEffect(() => {
    const validKeys = new Set(textChannelIds.map((k) => k.split('::')[1]))
    setChannelMessagesMap((prev) => {
      const next: Record<string, ChannelMsgRecord[]> = {}
      for (const [chId, list] of Object.entries(prev)) {
        if (validKeys.has(chId)) next[chId] = list
      }
      return next
    })

    if (textChannelIds.length === 0) return
    const db = getDb()
    const unsubs: (() => void)[] = []

    for (const compositeKey of textChannelIds) {
      const [srvId, chId] = compositeKey.split('::')
      const q = query(collection(db, 'servers', srvId, 'channels', chId, 'messages'), orderBy('ts'), limitToLast(50))
      const unsub = onSnapshot(
        q,
        (snap) => {
          const rows: ChannelMsgRecord[] = snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' })
            return {
              id: d.id,
              authorId: String(data.authorId ?? ''),
              content: String(data.content ?? ''),
              ts: toMillis(data.ts),
              replyTo: data.replyTo as MessageReplyRef | undefined,
              mentions: Array.isArray(data.mentions)
                ? (data.mentions as unknown[]).filter((id): id is string => typeof id === 'string')
                : undefined,
            }
          })
          setChannelMessagesMap((prev) => ({ ...prev, [chId]: rows }))
        },
        () => {
          setChannelMessagesMap((prev) => ({ ...prev, [chId]: [] }))
        },
      )
      unsubs.push(unsub)
    }

    return () => {
      unsubs.forEach((u) => u())
    }
  }, [textChannelIds])

  // DM'lerdeki yanıt bildirimlerini dinle.
  const dmIdsKey = useMemo(() => dms.map((d) => d.id).sort().join(','), [dms])

  useEffect(() => {
    if (!dmIdsKey) {
      setDmReplyMap({})
      setDmMessageRows({})
      return
    }
    const db = getDb()
    const ids = dmIdsKey.split(',').filter(Boolean)
    const unsubs: (() => void)[] = []

    for (const dmId of ids) {
      const q = query(collection(db, 'dms', dmId, 'messages'), orderBy('ts'), limitToLast(30))
      const unsub = onSnapshot(
        q,
        (snap) => {
          const items: ReplyNotification[] = []
          const rows: DmMsgRecord[] = []
          for (const d of snap.docs) {
            const data = d.data({ serverTimestamps: 'estimate' })
            const authorId = String(data.authorId ?? '')
            const replyTo = data.replyTo as MessageReplyRef | undefined
            const ts = toMillis(data.ts)
            const content = String(data.content ?? '')
            if (authorId) rows.push({ id: d.id, authorId, content, ts })
            if (authorId && authorId !== me.id && replyTo?.authorId === me.id) {
              items.push({
                id: `dm_${dmId}_${d.id}`,
                kind: 'dm',
                dmId,
                authorId,
                text: content,
                replySnippet: replyTo.content,
                ts,
              })
            }
          }
          setDmReplyMap((prev) => ({ ...prev, [dmId]: items }))
          setDmMessageRows((prev) => ({ ...prev, [dmId]: rows }))
        },
        () => {
          setDmReplyMap((prev) => ({ ...prev, [dmId]: [] }))
          setDmMessageRows((prev) => ({ ...prev, [dmId]: [] }))
        },
      )
      unsubs.push(unsub)
    }

    return () => {
      unsubs.forEach((u) => u())
    }
  }, [dmIdsKey, me.id])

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
          ...removed.map((r) => ({
            id: `srv_${r.id}_${Date.now()}`,
            text: `"${r.name}" sunucusundaki üyeliğin sona erdi.`,
            ts: Date.now(),
          })),
          ...list,
        ].slice(0, 30))
      }
    }
    prevServersRef.current = servers.map((s) => ({ id: s.id, name: s.name }))
  }, [servers])

  useEffect(() => {
    const banned = !!me.banned
    if (banned && !prevBannedRef.current) {
      setSystemAlerts((list) => [
        { id: `ban_${Date.now()}`, text: 'Hesabın bir yönetici tarafından kısıtlandı.', ts: Date.now() },
        ...list,
      ].slice(0, 30))
    }
    prevBannedRef.current = banned
  }, [me.banned])

  // Kanal bazlı okunmamış mesaj sayıları (aktif kanal her zaman 0).
  const unreadChannelCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = {}
    for (const [chId, rows] of Object.entries(channelMessagesMap)) {
      if (activeChannelId && chId === activeChannelId) {
        counts[chId] = 0
        continue
      }
      const meta = channelMetaMap[chId]
      const stampKey = meta ? `ch_${meta.serverId}_${chId}` : ''
      const seenAt = Math.max(
        stampKey ? readStamps[stampKey] ?? 0 : 0,
        readLS(LS_CH_PREFIX + chId),
        channelSeenOverride[chId] ?? 0,
      )
      const unread = rows.filter((m) => m.authorId && m.authorId !== me.id && m.ts > seenAt).length
      if (unread > 0) counts[chId] = unread
    }
    return counts
  }, [channelMessagesMap, activeChannelId, channelSeenOverride, channelMetaMap, readStamps, me.id, tick])

  // DM bazlı okunmamış mesaj sayıları (aktif DM her zaman 0).
  const unreadDmCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = {}
    for (const d of dms) {
      if (d.id === activeDmId) {
        counts[d.id] = 0
        continue
      }
      const seenAt = Math.max(
        readStamps[`dm_${d.id}`] ?? 0,
        readLS(LS_DM_PREFIX + d.id),
        dismissedDmKeys[d.id] ?? 0,
      )
      const rows = dmMessageRows[d.id]
      const unread = rows
        ? rows.filter((m) => m.authorId && m.authorId !== me.id && m.ts > seenAt).length
        : 0
      if (unread > 0) counts[d.id] = unread
    }
    return counts
  }, [dms, activeDmId, readStamps, dismissedDmKeys, dmMessageRows, me.id, tick])

  // Başkasının mesajınıza yanıt verdiği bildirimler (o an aktif konuşmada değilseniz).
  const visibleDmIdSet = useMemo(() => new Set(dms.map((d) => d.id)), [dms])

  const replyItems = useMemo<ReplyNotification[]>(() => {
    const collected: ReplyNotification[] = []

    for (const [chId, rows] of Object.entries(channelMessagesMap)) {
      const meta = channelMetaMap[chId]
      if (!meta) continue
      const isViewingThisChannel =
        view.kind === 'channel' && view.serverId === meta.serverId && view.channelId === meta.channelId
      if (isViewingThisChannel) continue

      for (const m of rows) {
        if (m.authorId === me.id) continue
        const isReply = m.replyTo?.authorId === me.id
        const isMention = !!m.mentions?.includes(me.id)
        if (!isReply && !isMention) continue
        const id = `ch_${meta.serverId}_${meta.channelId}_${m.id}`
        const seenAt = Math.max(readLS(LS_REPLY_PREFIX + id), dismissedReplyTs[id] ?? 0)
        if (m.ts > seenAt) {
          collected.push({
            id,
            kind: 'channel',
            serverId: meta.serverId,
            serverName: meta.serverName,
            channelId: meta.channelId,
            channelName: meta.channelName,
            authorId: m.authorId,
            text: m.content,
            replySnippet: isReply ? m.replyTo?.content : undefined,
            mention: isMention,
            ts: m.ts,
          })
        }
      }
    }

    for (const [dmId, rows] of Object.entries(dmReplyMap)) {
      if (activeDmId && dmId === activeDmId) continue
      // Bende silinmiş sohbetlerin bekleyen yanıt bildirimleri de düşsün.
      if (!visibleDmIdSet.has(dmId)) continue
      for (const r of rows) {
        const seenAt = Math.max(readLS(LS_REPLY_PREFIX + r.id), dismissedReplyTs[r.id] ?? 0)
        if (r.ts > seenAt) {
          collected.push(r)
        }
      }
    }

    return collected.sort((a, b) => b.ts - a.ts).slice(0, 40)
  }, [channelMessagesMap, channelMetaMap, dmReplyMap, view, activeDmId, me.id, dismissedReplyTs, tick, visibleDmIdSet])

  const dmItems = useMemo<DmNotification[]>(
    () =>
      dms
        .filter((d) => d.lastMessageAuthorId && d.lastMessageAuthorId !== me.id)
        .filter((d) => d.id !== activeDmId)
        .map((d) => ({
          dmId: d.id,
          partnerId: dmPartner(d, me.id),
          authorId: d.lastMessageAuthorId as string,
          text: d.lastMessageText ?? '',
          ts: d.updatedAt,
        }))
        .filter((d) => {
          const seenAt = Math.max(readStamps[`dm_${d.dmId}`] ?? 0, readLS(LS_DM_PREFIX + d.dmId), dismissedDmKeys[d.dmId] ?? 0)
          return d.ts > seenAt
        })
        .sort((a, b) => b.ts - a.ts),
    [dms, me.id, activeDmId, dismissedDmKeys, tick, readStamps],
  )

  const unreadAnnouncements = useMemo(() => {
    const seenAt = readLS(LS_ANN_SEEN_AT)
    return announcements.filter((a) => a.ts > seenAt)
  }, [announcements, tick])

  const unreadSystemCount = Math.max(0, systemAlerts.length - seenSystemCount)
  const unreadCount = dmItems.length + replyItems.length + unreadAnnouncements.length + unreadSystemCount

  const markDmRead = useCallback(
    (dmId: string) => {
      const targetDm = dms.find((d) => d.id === dmId)
      const seenTs = Math.max(Date.now(), targetDm?.updatedAt ?? 0)
      writeLS(LS_DM_PREFIX + dmId, seenTs)
      markConversationRead({ kind: 'dm', dmId }, seenTs)
      setTick((t) => t + 1)
    },
    [dms, markConversationRead],
  )

  const markChannelRead = useCallback(
    (channelId: string) => {
      const msgs = channelMessagesMap[channelId] ?? []
      const maxTs = msgs.reduce((acc, m) => Math.max(acc, m.ts), 0)
      const seenTs = Math.max(Date.now(), maxTs)
      writeLS(LS_CH_PREFIX + channelId, seenTs)
      setChannelSeenOverride((prev) => ({ ...prev, [channelId]: Math.max(prev[channelId] ?? 0, seenTs) }))
      const meta = channelMetaMap[channelId]
      if (meta) {
        markConversationRead({ kind: 'channel', serverId: meta.serverId, channelId }, seenTs)
      }
      setTick((t) => t + 1)
    },
    [channelMessagesMap, channelMetaMap, markConversationRead],
  )

  const markReplyRead = useCallback((replyId: string) => {
    const now = Date.now()
    writeLS(LS_REPLY_PREFIX + replyId, now)
    setDismissedReplyTs((prev) => ({ ...prev, [replyId]: Math.max(prev[replyId] ?? 0, now) }))
    setTick((t) => t + 1)
  }, [])

  // Masaüstü bildirimleri: tercih açık, tarayıcı izni verilmiş ve sekme arka planda
  // ya da pencere odakta değilken çalışır. Bildirimler ham veriden (son DM ve kanal
  // mesajları) üretilir; böylece açık olan sohbet için de bildirim çıkar.
  // Oturum açılışında zaten okunmamış eski mesajlar bildirilmez.
  const notifUserIds = useMemo(() => {
    const ids = new Set<string>()
    for (const d of dms) ids.add(dmPartner(d, me.id))
    for (const rows of Object.values(channelMessagesMap)) {
      for (const m of rows) {
        if (m.authorId !== me.id && (m.replyTo?.authorId === me.id || m.mentions?.includes(me.id))) ids.add(m.authorId)
      }
    }
    return Array.from(ids)
  }, [dms, channelMessagesMap, me.id])
  const notifUsers = useUsers(notifUserIds)

  const sessionStartedAtRef = useRef(Date.now())
  const shownNotifKeysRef = useRef(new Set<string>())

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return
    if (!prefs.desktopNotifications || Notification.permission !== 'granted') return

    // Yalnızca document.hidden'a bakmak yetmiyor: iki pencere yan yana açıkken de
    // sekme görünür kalıyor. Pencere odakta değilse de bildirim göster.
    const canNotify = document.visibilityState === 'hidden' || !document.hasFocus()

    const show = (key: string, tag: string, title: string, body: string, data: NotifyAction, onClick: () => void) => {
      if (shownNotifKeysRef.current.has(key)) return
      shownNotifKeysRef.current.add(key)
      if (!canNotify) return

      // Service worker yolu daha güvenilir; olmazsa sayfa içi bildirime düşer.
      void showDesktopNotification(title, { body, tag, data, onClick })
    }

    for (const d of dms) {
      if (!d.lastMessageAuthorId || d.lastMessageAuthorId === me.id) continue
      if (d.updatedAt <= sessionStartedAtRef.current) continue
      const sender = notifUsers[dmPartner(d, me.id)]?.name ?? 'Yeni özel mesaj'
      show(
        `dm:${d.id}:${d.updatedAt}`,
        `dm:${d.id}`,
        sender,
        d.lastMessageText || 'Yeni bir mesajın var.',
        { action: 'dm', dmId: d.id },
        () => {
          markDmRead(d.id)
          openDm(d.id)
        },
      )
    }

    // Kanal yanıtları: yalnızca mesajıma doğrudan yanıt verilenler bildirilir.
    for (const [channelId, rows] of Object.entries(channelMessagesMap)) {
      const meta = channelMetaMap[channelId]
      if (!meta || meta.type !== 'text') continue
      for (const m of rows) {
        if (m.authorId === me.id) continue
        const isReply = m.replyTo?.authorId === me.id
        const isMention = !!m.mentions?.includes(me.id)
        if (!isReply && !isMention) continue
        if (m.ts <= sessionStartedAtRef.current) continue
        const sender = notifUsers[m.authorId]?.name ?? 'Bir kullanıcı'
        const replyKey = `ch_${meta.serverId}_${meta.channelId}_${m.id}`
        show(
          `reply:${channelId}:${m.id}`,
          `ch:${meta.serverId}:${meta.channelId}`,
          isMention ? `${sender} senden bahsetti` : `${sender} yanıt verdi`,
          `${m.content || ''} — ${meta.serverName} · #${meta.channelName}`,
          { action: 'channel', serverId: meta.serverId, channelId: meta.channelId, replyId: replyKey },
          () => {
            markReplyRead(replyKey)
            openChannel(meta.serverId, meta.channelId)
          },
        )
      }
    }
  }, [dms, channelMessagesMap, channelMetaMap, prefs.desktopNotifications, notifUsers, me.id, markDmRead, markReplyRead, openDm, openChannel])

  // Service worker'ı önceden kaydet: bildirim gösterimi ve tıklama yönlendirmesi
  // bu worker üzerinden yapılıyor.
  useEffect(() => {
    if (!prefs.desktopNotifications) return
    warmUpNotificationWorker()
  }, [prefs.desktopNotifications])

  // "Herkes için sil" sonrası kalan masaüstü bildirimleri de kapansın: DM
  // önizlemesi silinen mesaja göre geriye gittiyse ya da boşaldıysa aynı
  // etiketli (dm:<id>) bildirim merkezde durmasın.
  const dmPreviewRef = useRef(new Map<string, { ts: number; text: string }>())
  useEffect(() => {
    const previews = dmPreviewRef.current
    for (const d of dms) {
      const prev = previews.get(d.id)
      const text = d.lastMessageText ?? ''
      if (prev && (d.updatedAt < prev.ts || (!d.lastMessageAuthorId && prev.text))) {
        void closeDesktopNotifications(`dm:${d.id}`)
      }
      previews.set(d.id, { ts: d.updatedAt, text })
    }
    for (const key of Array.from(previews.keys())) {
      if (!dms.some((d) => d.id === key)) previews.delete(key)
    }
  }, [dms])

  // Service worker bildirimine tıklandığında sekmeyi öne getirip ilgili sohbeti aç.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; payload?: NotifyAction } | null
      if (!data || data.type !== 'muhabbet:notif-click' || !data.payload) return
      const payload = data.payload
      if (payload.action === 'dm' && payload.dmId) {
        markDmRead(payload.dmId)
        openDm(payload.dmId)
        return
      }
      if (payload.action === 'channel' && payload.serverId && payload.channelId) {
        if (payload.replyId) markReplyRead(payload.replyId)
        openChannel(payload.serverId, payload.channelId)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [markDmRead, markReplyRead, openDm, openChannel])

  // Panel açıldığında yalnızca duyuruları ve sistem uyarılarını görüldü say; DM ve yanıt bildirimleri tıklanana kadar listede kalsın.
  const markAllSeen = useCallback(() => {
    if (announcements[0]) writeLS(LS_ANN_SEEN_AT, Math.max(Date.now(), announcements[0].ts))
    setSeenSystemCount(systemAlerts.length)
    setTick((t) => t + 1)
  }, [announcements, systemAlerts.length])

  const dismissDm = useCallback(
    (dmId: string) => {
      const targetDm = dms.find((d) => d.id === dmId)
      const now = Math.max(Date.now(), targetDm?.updatedAt ?? 0)
      writeLS(LS_DM_PREFIX + dmId, now)
      setDismissedDmKeys((prev) => ({ ...prev, [dmId]: now }))
      setTick((t) => t + 1)
    },
    [dms],
  )

  const dismissReply = useCallback(
    (replyId: string) => {
      markReplyRead(replyId)
    },
    [markReplyRead],
  )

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
      setSeenSystemCount((count) => Math.min(count, next.length))
      return next
    })
  }, [])

  const clearAllNotifications = useCallback(async () => {
    const now = Date.now()
    for (const d of dmItems) {
      writeLS(LS_DM_PREFIX + d.dmId, Math.max(now, d.ts))
    }
    setDismissedDmKeys((prev) => {
      const next = { ...prev }
      for (const d of dmItems) next[d.dmId] = Math.max(next[d.dmId] ?? 0, now, d.ts)
      return next
    })

    for (const r of replyItems) {
      const seenTs = Math.max(now, r.ts)
      writeLS(LS_REPLY_PREFIX + r.id, seenTs)
    }
    setDismissedReplyTs((prev) => {
      const next = { ...prev }
      for (const r of replyItems) next[r.id] = Math.max(next[r.id] ?? 0, now, r.ts)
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
    setSeenSystemCount(0)
    setTick((t) => t + 1)
  }, [dmItems, replyItems, announcements, me.id, isHeadAdmin])

  const value = useMemo(
    () => ({
      dmItems,
      replyItems,
      announcements,
      systemAlerts,
      unreadCount,
      unreadChannelCounts,
      unreadDmCounts,
      markDmRead,
      markChannelRead,
      markReplyRead,
      markAllSeen,
      dismissDm,
      dismissReply,
      dismissAnnouncement,
      dismissSystemAlert,
      clearAllNotifications,
    }),
    [
      dmItems,
      replyItems,
      announcements,
      systemAlerts,
      unreadCount,
      unreadChannelCounts,
      unreadDmCounts,
      markDmRead,
      markChannelRead,
      markReplyRead,
      markAllSeen,
      dismissDm,
      dismissReply,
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
  try {
    window.dispatchEvent(new Event(NOTIF_SYNC_EVENT))
  } catch {
    // SSR güvenliği
  }
}