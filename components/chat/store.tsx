'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  FieldPath,
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { getDb } from '@/lib/firebase'
import { playCueSound, useUserSettings } from '@/lib/settings'
import { prepareImageDataUrl } from '@/lib/image-data'
import { computeMemberPerms } from '@/lib/permissions'
import { useAuth } from '@/components/auth/auth-provider'
import {
  initials,
  normalizeEmojiName,
  randomColor,
  toMillis,
  toProfile,
  type Channel,
  type DirectMessage,
  type Message,
  type MessageReplyRef,
  type Role,
  type Server,
  type ServerBanMeta,
  type ServerEmoji,
  type UserProfile,
} from '@/lib/types'

export type View =
  | { kind: 'home' }
  | { kind: 'dm'; dmId: string }
  | { kind: 'channel'; serverId: string; channelId: string | null }

export type Conversation = { kind: 'channel'; serverId: string; channelId: string } | { kind: 'dm'; dmId: string }

type VoiceState = {
  serverId: string
  channelId: string
  serverName: string
  channelName: string
  muted: boolean
  deafened: boolean
  camera: boolean
  stealth?: boolean
} | null

export type SettingsTarget = 'user' | { kind: 'server'; serverId: string } | null

type ChatContextValue = {
  me: UserProfile
  view: View
  openHome: () => void
  openDm: (dmId: string) => void
  openServer: (serverId: string) => void
  openServerStealth: (serverId: string) => void
  openChannel: (serverId: string, channelId: string) => void
  servers: Server[]
  serversLoaded: boolean
  channels: Channel[]
  dms: DirectMessage[]
  /** Sohbeti silinmiş olanlar dahil tüm DM kayıtları (arkadaş listesi için). */
  allDms: DirectMessage[]
  users: Record<string, UserProfile>
  ensureUsers: (ids: string[]) => void
  sendMessage: (conversation: Conversation, content: string, replyTo?: MessageReplyRef, mentions?: string[]) => Promise<void>
  toggleReaction: (conversation: Conversation, messageId: string, emoji: string, hasReacted: boolean) => Promise<void>
  /** Metin kanalındaki bir mesajı sabitler / sabitlemeyi kaldırır. */
  togglePin: (conversation: Conversation, messageId: string, pinned: boolean) => Promise<void>
  deleteMessage: (conversation: Conversation, messageId: string) => Promise<void>
  /** Sohbeti yalnızca benim tarafımda siler; karşı tarafın geçmişi etkilenmez. */
  deleteDmConversation: (dmId: string) => Promise<void>
  /** dmId -> o sohbetin bende silindiği son mesaj zamanı (ms). */
  dmClears: Record<string, number>
  /** Konuşma anahtarı -> "en son nereye kadar okudum" damgası (ms). */
  readStamps: Record<string, number>
  markConversationRead: (conversation: Conversation, ts?: number) => void
  createServer: (name: string) => Promise<void>
  createInviteCode: (serverId: string) => Promise<string>
  joinServer: (code: string) => Promise<void>
  leaveServer: (serverId: string) => Promise<void>
  transferOwnership: (serverId: string, newOwnerId: string) => Promise<void>
  updateServer: (serverId: string, data: { name?: string; color?: string; iconUrl?: string; bannerUrl?: string }) => Promise<void>
  addServerEmoji: (serverId: string, name: string, file: File) => Promise<void>
  renameServerEmoji: (serverId: string, emojiId: string, name: string) => Promise<void>
  deleteServerEmoji: (serverId: string, emojiId: string) => Promise<void>
  saveServerRoles: (serverId: string, roles: Role[], memberRoles: Record<string, string[]>) => Promise<void>
  assignMemberRole: (serverId: string, memberId: string, roleId: string) => Promise<void>
  kickMember: (serverId: string, memberId: string) => Promise<void>
  banMember: (serverId: string, memberId: string, reason?: string) => Promise<void>
  unbanMember: (serverId: string, targetUid: string) => Promise<void>
  setMemberTimeout: (serverId: string, memberId: string, durationMs: number | null) => Promise<void>
  deleteServer: (serverId: string) => Promise<void>
  createChannel: (serverId: string, name: string, type: Channel['type']) => Promise<void>
  deleteChannel: (serverId: string, channelId: string) => Promise<void>
  startDm: (handle: string) => Promise<void>
  voice: VoiceState
  joinVoice: (server: Server, channel: Channel) => Promise<void>
  leaveVoice: () => Promise<void>
  toggleVoice: (key: 'muted' | 'deafened' | 'camera') => void
  mobileNavOpen: boolean
  setMobileNavOpen: (open: boolean) => void
  showMembers: boolean
  toggleMembers: () => void
  settings: SettingsTarget
  openSettings: (target: SettingsTarget) => void
  closeSettings: () => void
  stealthServerId: string | null
}

const ChatContext = createContext<ChatContextValue | null>(null)

function generateUniqueInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  let code = ''
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(10)
    crypto.getRandomValues(arr)
    for (let i = 0; i < 10; i++) {
      code += chars[arr[i] % chars.length]
    }
  } else {
    for (let i = 0; i < 10; i++) {
      code += chars[Math.floor(Math.random() * chars.length)]
    }
  }
  return code
}

function parseServerDoc(id: string, data: Record<string, unknown>): Server {
  const rawTimeouts = (data.timeouts as Record<string, unknown> | undefined) ?? {}
  const timeouts: Record<string, number> = {}
  for (const [k, v] of Object.entries(rawTimeouts)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      timeouts[k] = v
    }
  }

  return {
    id,
    name: String(data.name ?? 'Sunucu'),
    short: String(data.short ?? initials(String(data.name ?? 'S'))),
    color: String(data.color ?? randomColor()),
    iconUrl: (data.iconUrl as string) || undefined,
    bannerUrl: (data.bannerUrl as string) || undefined,
    ownerId: String(data.ownerId ?? ''),
    members: Array.isArray(data.members) ? (data.members as string[]) : [],
    bannedMembers: Array.isArray(data.bannedMembers) ? (data.bannedMembers as string[]) : [],
    bannedMeta: (data.bannedMeta as Record<string, ServerBanMeta>) ?? {},
    timeouts,
    roles: Array.isArray(data.roles) ? (data.roles as Role[]) : [],
    memberRoles: (data.memberRoles as Record<string, string[]>) ?? {},
    createdAt: toMillis(data.createdAt),
  }
}

export function messagesPath(c: Conversation) {
  return c.kind === 'channel' ? `servers/${c.serverId}/channels/${c.channelId}/messages` : `dms/${c.dmId}/messages`
}

/** Okunmamış rozetleri için users/{uid}/reads alt koleksiyonundaki belge anahtarı. */
export function readKeyFor(c: Conversation): string {
  return c.kind === 'channel' ? `ch_${c.serverId}_${c.channelId}` : `dm_${c.dmId}`
}

export function dmPartner(dm: DirectMessage, myId: string) {
  return dm.members.find((m) => m !== myId) ?? myId
}

const DM_CLEARS_KEY = 'muhabbet.dmClears.v1'

function readDmClears(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(DM_CLEARS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, number> = {}
    for (const [dmId, value] of Object.entries(parsed)) {
      const n = Number(value)
      if (dmId && Number.isFinite(n) && n > 0) out[dmId] = n
    }
    return out
  } catch {
    return {}
  }
}

function writeDmClears(map: Record<string, number>) {
  try {
    window.localStorage.setItem(DM_CLEARS_KEY, JSON.stringify(map))
  } catch {
    // Depolama kapalıysa sessizce geç.
  }
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { prefs } = useUserSettings()
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const me = profile!
  const uid = me.id

  const [view, setView] = useState<View>({ kind: 'home' })
  const [servers, setServers] = useState<Server[]>([])
  const [serversLoaded, setServersLoaded] = useState(false)
  const [channelState, setChannelState] = useState<{ serverId: string | null; list: Channel[] }>({ serverId: null, list: [] })
  const [dms, setDms] = useState<DirectMessage[]>([])
  const [dmClears, setDmClears] = useState<Record<string, number>>(() => readDmClears())
  const [readStamps, setReadStamps] = useState<Record<string, number>>({})
  const [users, setUsers] = useState<Record<string, UserProfile>>({})
  const [voice, setVoice] = useState<VoiceState>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [showMembers, setShowMembers] = useState(true)
  const [settings, setSettings] = useState<SettingsTarget>(null)
  const [stealthServerId, setStealthServerId] = useState<string | null>(null)
  const stealthServerIdRef = useRef<string | null>(null)
  stealthServerIdRef.current = stealthServerId

  const lastChannel = useRef<Record<string, string>>({})
  const userSubs = useRef(new Map<string, () => void>())
  const headAdminCache = useRef<Record<string, boolean>>({})
  const reactionQueues = useRef(new Map<string, Promise<void>>())
  const voiceRef = useRef<VoiceState>(null)
  voiceRef.current = voice
  const serversRef = useRef<Server[]>([])
  serversRef.current = servers
  const readStampsRef = useRef<Record<string, number>>({})
  readStampsRef.current = readStamps
  const readWriteRef = useRef<Record<string, number>>({})

  const isHeadAdmin = !!me.isHeadAdmin

  useEffect(() => {
    const q = isHeadAdmin
      ? collection(getDb(), 'servers')
      : query(collection(getDb(), 'servers'), where('members', 'array-contains', uid))
    return onSnapshot(q, (snap) => {
      const fetched = snap.docs
        .map((d) => parseServerDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.createdAt - b.createdAt)

      setServers((prev) => {
        if (isHeadAdmin) return fetched
        const extra = prev.filter((s) => !s.members.includes(uid) && !fetched.some((m) => m.id === s.id))
        return [...fetched, ...extra].sort((a, b) => a.createdAt - b.createdAt)
      })
      setServersLoaded(true)
    })
  }, [uid, isHeadAdmin])

  useEffect(() => {
    const q = query(collection(getDb(), 'dms'), where('members', 'array-contains', uid))
    return onSnapshot(q, (snap) => {
      setDms(
        snap.docs
          .map((d) => {
            const data = d.data()
            return {
              id: d.id,
              members: data.members ?? [],
              updatedAt: toMillis(data.updatedAt),
              lastMessageText: data.lastMessageText || undefined,
              lastMessageAuthorId: data.lastMessageAuthorId || undefined,
            } satisfies DirectMessage
          })
          .sort((a, b) => b.updatedAt - a.updatedAt),
      )
    })
  }, [uid])

  // Cihazlar arası senkron: sohbet temizleme zamanları kullanıcı dokümanının
  // alt koleksiyonunda tutulur; yereldeki değerle en büyüğü kullanılır.
  useEffect(() => {
    if (!uid) return
    return onSnapshot(
      collection(getDb(), 'users', uid, 'dmClears'),
      (snap) => {
        if (snap.empty) return
        setDmClears((prev) => {
          const next = { ...prev }
          for (const d of snap.docs) {
            const value = Number(d.data().clearedThrough)
            if (Number.isFinite(value) && value > 0) next[d.id] = Math.max(next[d.id] ?? 0, value)
          }
          writeDmClears(next)
          return next
        })
      },
      () => {},
    )
  }, [uid])

  // Bende silinmiş (son mesajı temizleme anından eski) sohbetleri listeden düşür.
  const visibleDms = useMemo(
    () => dms.filter((d) => d.updatedAt > (dmClears[d.id] ?? 0)),
    [dms, dmClears],
  )

  // Okunmamış damgaları cihazlar arası senkron: users/{uid}/reads/{readKey}.
  useEffect(() => {
    if (!uid) return
    return onSnapshot(
      collection(getDb(), 'users', uid, 'reads'),
      (snap) => {
        const next: Record<string, number> = {}
        for (const d of snap.docs) {
          const value = Number(d.data().ts)
          if (Number.isFinite(value) && value > 0) next[d.id] = value
        }
        setReadStamps(next)
      },
      () => {},
    )
  }, [uid])

  const markConversationRead = useCallback(
    (conversation: Conversation, ts = Date.now()) => {
      const key = readKeyFor(conversation)
      const value = Math.max(ts, Date.now())
      if ((readStampsRef.current[key] ?? 0) >= value) return
      // Aynı konuşma için art arda gelen mesajlarda Firestore'a saniyede bir
      // yazmamak adına 20 saniyelik yazma aralığı bırakılır.
      const now = Date.now()
      if (now - (readWriteRef.current[key] ?? 0) < 20_000) return
      readWriteRef.current[key] = now
      setReadStamps((prev) => ({ ...prev, [key]: Math.max(prev[key] ?? 0, value) }))
      setDoc(
        doc(getDb(), 'users', uid, 'reads', key),
        { ts: value, at: serverTimestamp() },
        { merge: true },
      ).catch(() => {})
    },
    [uid],
  )

  const activeServerId = view.kind === 'channel' ? view.serverId : null

  useEffect(() => {
    if (!activeServerId) return
    return onSnapshot(collection(getDb(), 'servers', activeServerId, 'channels'), (snap) => {
      setChannelState({
        serverId: activeServerId,
        list: snap.docs
          .map((d) => {
            const data = d.data()
            return {
              id: d.id,
              name: data.name,
              type: data.type,
              category: data.category ?? (data.type === 'voice' ? 'Sesli Odalar' : 'Sohbet'),
              topic: data.topic || undefined,
              voiceMembers: data.voiceMembers ?? [],
              createdAt: toMillis(data.createdAt),
            } satisfies Channel
          })
          .sort((a, b) => a.createdAt - b.createdAt),
      })
    })
  }, [activeServerId])

  const channels = useMemo(
    () => (channelState.serverId === activeServerId ? channelState.list : []),
    [channelState, activeServerId],
  )

  useEffect(() => {
    if (view.kind !== 'channel' || channelState.serverId !== view.serverId) return
    if (view.channelId && channels.some((c) => c.id === view.channelId)) return
    const first = channels.find((c) => c.type === 'text') ?? channels[0]
    if (first) {
      lastChannel.current[view.serverId] = first.id
      setView({ kind: 'channel', serverId: view.serverId, channelId: first.id })
    }
  }, [view, channels, channelState.serverId])

  const ensureUsers = useCallback((ids: string[]) => {
    const db = getDb()
    for (const id of ids) {
      if (!id || userSubs.current.has(id)) continue
      userSubs.current.set(
        id,
        onSnapshot(doc(db, 'users', id), (snap) => {
          if (snap.exists()) {
            const prof = toProfile(snap.id, snap.data())
            prof.isHeadAdmin = !!headAdminCache.current[id]
            setUsers((prev) => ({ ...prev, [id]: prof }))
          }
        }),
      )
      getDoc(doc(db, 'admins', id))
        .then((adminSnap) => {
          const isAdmin = adminSnap.exists()
          headAdminCache.current[id] = isAdmin
          if (isAdmin) {
            setUsers((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], isHeadAdmin: true } } : prev))
          }
        })
        .catch(() => {})
    }
  }, [])

  useEffect(() => {
    const subs = userSubs.current
    return () => {
      subs.forEach((unsub) => unsub())
      subs.clear()
    }
  }, [])

  const openHome = useCallback(() => {
    setStealthServerId(null)
    stealthServerIdRef.current = null
    setView({ kind: 'home' })
    setMobileNavOpen(false)
  }, [])

  const openDm = useCallback((dmId: string) => {
    setStealthServerId(null)
    stealthServerIdRef.current = null
    setView({ kind: 'dm', dmId })
    setMobileNavOpen(false)
  }, [])

  const openChannel = useCallback((serverId: string, channelId: string) => {
    lastChannel.current[serverId] = channelId
    setView({ kind: 'channel', serverId, channelId })
    setMobileNavOpen(false)
  }, [])

  const openServer = useCallback((serverId: string) => {
    setStealthServerId(null)
    stealthServerIdRef.current = null
    setView({ kind: 'channel', serverId, channelId: lastChannel.current[serverId] ?? null })
    if (!serversRef.current.some((s) => s.id === serverId)) {
      getDoc(doc(getDb(), 'servers', serverId))
        .then((snap) => {
          if (!snap.exists()) return
          const parsed = parseServerDoc(snap.id, snap.data() as Record<string, unknown>)
          setServers((prev) => (prev.some((s) => s.id === parsed.id) ? prev : [...prev, parsed]))
        })
        .catch(() => {})
    }
  }, [])

  const openServerStealth = useCallback((serverId: string) => {
    setStealthServerId(serverId)
    stealthServerIdRef.current = serverId
    setView({ kind: 'channel', serverId, channelId: lastChannel.current[serverId] ?? null })
    if (!serversRef.current.some((s) => s.id === serverId)) {
      getDoc(doc(getDb(), 'servers', serverId))
        .then((snap) => {
          if (!snap.exists()) return
          const parsed = parseServerDoc(snap.id, snap.data() as Record<string, unknown>)
          setServers((prev) => (prev.some((s) => s.id === parsed.id) ? prev : [...prev, parsed]))
        })
        .catch(() => {})
    }
  }, [])

  const sendMessage = useCallback(
    async (conversation: Conversation, content: string, replyTo?: MessageReplyRef, mentions?: string[]) => {
      const text = content.trim().slice(0, 2000)
      if (!text) return

      if (conversation.kind === 'channel' && !isHeadAdmin) {
        const srv = serversRef.current.find((s) => s.id === conversation.serverId)
        const mutedUntil = srv?.timeouts?.[uid] ?? 0
        if (mutedUntil > Date.now()) {
          throw new Error('Geçici susturma süren devam ettiği için mesaj gönderemezsin.')
        }
      }

      const db = getDb()
      const payload: Record<string, unknown> = {
        authorId: uid,
        content: text,
        ts: serverTimestamp(),
      }
      if (replyTo) {
        payload.replyTo = {
          id: replyTo.id,
          authorId: replyTo.authorId,
          content: replyTo.content.slice(0, 140),
        }
      }
      const uniqueMentions = [...new Set((mentions ?? []).filter((id) => id && id !== uid))].slice(0, 20)
      if (uniqueMentions.length > 0) payload.mentions = uniqueMentions
      await addDoc(collection(db, messagesPath(conversation)), payload)
      if (conversation.kind === 'dm') {
        await updateDoc(doc(db, 'dms', conversation.dmId), {
          updatedAt: serverTimestamp(),
          lastMessageText: text.slice(0, 160),
          lastMessageAuthorId: uid,
        }).catch(() => {})
      }
    },
    [uid, isHeadAdmin],
  )

  const toggleReaction = useCallback(
    async (conversation: Conversation, messageId: string, emoji: string, hasReacted: boolean) => {
      const docPath = `${messagesPath(conversation)}/${messageId}`
      const prevTask = reactionQueues.current.get(docPath) ?? Promise.resolve()
      const task = prevTask
        .catch(() => {})
        .then(async () => {
          const db = getDb()
          const ref = doc(db, docPath)
          const fieldPath = new FieldPath('userReactions', uid)
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref)
            if (!snap.exists()) return
            const data = snap.data()
            const userReactions = (data.userReactions as Record<string, unknown> | undefined) ?? {}
            const rawList = userReactions[uid]
            const currentList = Array.isArray(rawList)
              ? rawList.filter((item): item is string => typeof item === 'string')
              : []

            let nextList: string[]
            if (hasReacted) {
              nextList = currentList.filter((item) => item !== emoji)
            } else {
              if (currentList.includes(emoji)) return
              if (currentList.length >= 20) {
                throw new Error('Bir mesaja en fazla 20 farklı tepki ekleyebilirsin.')
              }
              nextList = [...currentList, emoji]
            }

            tx.update(ref, fieldPath, nextList.length > 0 ? nextList : deleteField())
          })
        })
      reactionQueues.current.set(docPath, task)
      try {
        await task
      } finally {
        if (reactionQueues.current.get(docPath) === task) {
          reactionQueues.current.delete(docPath)
        }
      }
    },
    [uid],
  )

  const togglePin = useCallback(
    async (conversation: Conversation, messageId: string, pinned: boolean) => {
      if (conversation.kind !== 'channel') throw new Error('Yalnızca kanal mesajları sabitlenebilir.')
      await updateDoc(doc(getDb(), messagesPath(conversation), messageId), {
        pinned: pinned ? true : deleteField(),
      })
    },
    [],
  )

  const deleteMessage = useCallback(async (conversation: Conversation, messageId: string) => {
    const db = getDb()
    await deleteDoc(doc(db, messagesPath(conversation), messageId))
    if (conversation.kind !== 'dm') return

    // "Herkes için sil" sonrası karşı tarafın bildirim panelinde silinen metin
    // kalmasın: DM dokümanındaki son mesaj özetini kalan en yeni mesaja göre
    // tazele, hiç mesaj kalmadıysa özeti boşalt.
    try {
      const snap = await getDocs(query(collection(db, messagesPath(conversation)), orderBy('ts'), limitToLast(1)))
      const latest = snap.docs[0]?.data()
      const next: { lastMessageText: string; lastMessageAuthorId: string; updatedAt?: unknown } = {
        lastMessageText: latest ? String(latest.content ?? '').slice(0, 160) : '',
        lastMessageAuthorId: latest ? String(latest.authorId ?? '') : '',
      }
      if (latest?.ts) next.updatedAt = latest.ts
      await updateDoc(doc(db, 'dms', conversation.dmId), next)
    } catch {
      // Önizleme tazelenemezse silme işlemi yine de geçerli.
    }
  }, [])

  const createServer = useCallback(
    async (name: string) => {
      const clean = name.trim()
      if (!clean || clean.length > 50) throw new Error('Sunucu adı 1-50 karakter olmalı.')
      const db = getDb()
      const serverRef = doc(collection(db, 'servers'))
      await setDoc(serverRef, {
        name: clean,
        short: initials(clean),
        color: randomColor(),
        ownerId: uid,
        members: [uid],
        bannedMembers: [],
        bannedMeta: {},
        timeouts: {},
        createdAt: serverTimestamp(),
      })
      const batch = writeBatch(db)
      const genel = doc(collection(db, 'servers', serverRef.id, 'channels'))
      batch.set(genel, {
        name: 'genel',
        type: 'text',
        category: 'Sohbet',
        topic: 'Her şeyden biraz muhabbet',
        voiceMembers: [],
        createdAt: serverTimestamp(),
      })
      batch.set(doc(collection(db, 'servers', serverRef.id, 'channels')), {
        name: 'Salon',
        type: 'voice',
        category: 'Sesli Odalar',
        voiceMembers: [],
        createdAt: serverTimestamp(),
      })
      await batch.commit()
      lastChannel.current[serverRef.id] = genel.id
      setView({ kind: 'channel', serverId: serverRef.id, channelId: genel.id })
    },
    [uid],
  )

  const createInviteCode = useCallback(
    async (serverId: string) => {
      const db = getDb()
      const existingSnap = await getDocs(
        query(collection(db, 'invites'), where('serverId', '==', serverId), where('inviterUid', '==', uid)),
      )
      for (const oldDoc of existingSnap.docs) {
        await deleteDoc(oldDoc.ref).catch(() => {})
      }

      let code = generateUniqueInviteCode()
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidateRef = doc(db, 'invites', code)
        const snap = await getDoc(candidateRef)
        if (!snap.exists()) {
          await setDoc(candidateRef, {
            serverId,
            inviterUid: uid,
            inviterName: me.name,
            inviterHandle: me.handle,
            createdAt: serverTimestamp(),
          })
          return code
        }
        code = generateUniqueInviteCode()
      }
      throw new Error('Davet kodu oluşturulamadı, tekrar dene.')
    },
    [uid, me.name, me.handle],
  )

  const joinServer = useCallback(
    async (code: string) => {
      const cleanCode = code.trim()
      if (!cleanCode || cleanCode.includes('/')) throw new Error('Geçerli bir davet kodu gir.')
      const db = getDb()
      const inviteSnap = await getDoc(doc(db, 'invites', cleanCode))
      if (!inviteSnap.exists()) {
        throw new Error('Bu davet kodu geçersiz veya süresi dolmuş.')
      }

      const inviteData = inviteSnap.data() as {
        serverId?: string
        inviterUid?: string
        inviterName?: string
        inviterHandle?: string
      }
      const targetServerId = String(inviteData.serverId ?? '')
      if (!targetServerId) {
        throw new Error('Bu davet kodu geçersiz.')
      }

      const localServer = serversRef.current.find((s) => s.id === targetServerId)
      if (localServer?.bannedMembers?.includes(uid)) {
        throw new Error('Bu sunucudan yasaklandığın için katılamazsın.')
      }

      const alreadyMember = !!localServer && Array.isArray(localServer.members) && localServer.members.includes(uid)

      try {
        await updateDoc(doc(db, 'servers', targetServerId), { members: arrayUnion(uid) })
      } catch (err) {
        const c = (err as { code?: string }).code
        if (c === 'not-found') throw new Error('Davetin bağlı olduğu sunucu bulunamadı.')
        if (c === 'permission-denied') {
          throw new Error('Bu sunucudan yasaklanmış olabilirsin veya katılım izni reddedildi.')
        }
        throw err
      }

      if (!alreadyMember) {
        let serverNameText = targetServerId
        try {
          const serverSnap = await getDoc(doc(db, 'servers', targetServerId))
          if (serverSnap.exists()) {
            serverNameText = String((serverSnap.data() as { name?: string }).name ?? targetServerId)
          }
        } catch {
          // Log kaydında sunucu adı okunamazsa targetServerId kullanılır
        }

        const inviterText = inviteData.inviterName
          ? `${inviteData.inviterName}${inviteData.inviterHandle ? ` (@${inviteData.inviterHandle})` : ''}`
          : inviteData.inviterUid || 'Bilinmiyor'
        const joinedUserText = `${me.name} (@${me.handle})`

        await addDoc(collection(db, 'auditLogs'), {
          by: uid,
          action: `${joinedUserText}, ${inviterText} davetiyle sunucuya katıldı`,
          target: `${serverNameText} [Kod: ${cleanCode}]`,
          at: serverTimestamp(),
        }).catch(() => {})
      }

      setView({ kind: 'channel', serverId: targetServerId, channelId: null })
    },
    [uid, me.name, me.handle],
  )

  const leaveServer = useCallback(
    async (serverId: string) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      if (server.ownerId === uid) {
        throw new Error('Sunucu kurucusu kendi sunucusundan ayrılamaz. Önce kuruculuğu devret veya sunucuyu sil.')
      }

      if (voiceRef.current?.serverId === serverId) {
        const current = voiceRef.current
        setVoice(null)
        if (!current.stealth) {
          await updateDoc(doc(getDb(), 'servers', current.serverId, 'channels', current.channelId), {
            voiceMembers: arrayRemove(uid),
          }).catch(() => {})
        }
      }

      const nextMemberRoles: Record<string, string[]> = { ...(server.memberRoles ?? {}) }
      delete nextMemberRoles[uid]
      const nextTimeouts: Record<string, number> = { ...(server.timeouts ?? {}) }
      delete nextTimeouts[uid]
      const nextMembers = server.members.filter((id) => id !== uid)
      const nextMemberPerms = computeMemberPerms(nextMembers, server.roles ?? [], nextMemberRoles)

      await updateDoc(doc(getDb(), 'servers', serverId), {
        members: arrayRemove(uid),
        memberRoles: nextMemberRoles,
        memberPerms: nextMemberPerms,
        timeouts: nextTimeouts,
      })

      await addDoc(collection(getDb(), 'auditLogs'), {
        by: uid,
        action: `${me.name} (@${me.handle}) sunucudan ayrıldı`,
        target: server.name,
        at: serverTimestamp(),
      }).catch(() => {})

      delete lastChannel.current[serverId]
      setServers((prev) => prev.filter((s) => s.id !== serverId))
      setView((prev) => (prev.kind === 'channel' && prev.serverId === serverId ? { kind: 'home' } : prev))
      setSettings((prev) => (prev && typeof prev === 'object' && prev.serverId === serverId ? null : prev))
    },
    [uid, me.name, me.handle],
  )

  const transferOwnership = useCallback(
    async (serverId: string, newOwnerId: string) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      if (server.ownerId !== uid && !isHeadAdmin) {
        throw new Error('Kuruculuğu yalnızca mevcut sunucu kurucusu devredebilir.')
      }
      if (!newOwnerId || newOwnerId === server.ownerId) {
        throw new Error('Geçerli yeni bir kurucu seç.')
      }
      if (!server.members.includes(newOwnerId)) {
        throw new Error('Seçilen kullanıcı bu sunucunun üyesi değil.')
      }

      await updateDoc(doc(getDb(), 'servers', serverId), {
        ownerId: newOwnerId,
      })

      const targetName = users[newOwnerId]?.name ?? newOwnerId
      await addDoc(collection(getDb(), 'auditLogs'), {
        by: uid,
        action: `${me.name} (@${me.handle}), ${targetName} kullanıcısına kuruculuğu devretti`,
        target: server.name,
        at: serverTimestamp(),
      }).catch(() => {})
    },
    [uid, me.name, me.handle, isHeadAdmin, users],
  )

  const createChannel = useCallback(async (serverId: string, name: string, type: Channel['type']) => {
    const clean = type === 'text' ? name.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, '-') : name.trim()
    if (!clean || clean.length > 40) throw new Error('Kanal adı 1-40 karakter olmalı.')
    const ref = await addDoc(collection(getDb(), 'servers', serverId, 'channels'), {
      name: clean,
      type,
      category: type === 'voice' ? 'Sesli Odalar' : 'Sohbet',
      voiceMembers: [],
      createdAt: serverTimestamp(),
    })
    if (type === 'text') {
      lastChannel.current[serverId] = ref.id
      setView({ kind: 'channel', serverId, channelId: ref.id })
    }
  }, [])

  const deleteChannel = useCallback(
    async (serverId: string, channelId: string) => {
      if (voiceRef.current?.serverId === serverId && voiceRef.current.channelId === channelId) {
        setVoice(null)
      }
      await deleteDoc(doc(getDb(), 'servers', serverId, 'channels', channelId))
      setView((prev) =>
        prev.kind === 'channel' && prev.serverId === serverId && prev.channelId === channelId
          ? { kind: 'channel', serverId, channelId: null }
          : prev,
      )
    },
    [],
  )

  const updateServer = useCallback(
    async (serverId: string, data: { name?: string; color?: string; iconUrl?: string; bannerUrl?: string }) => {
      const payload: Record<string, string> = {}
      if (data.name !== undefined) {
        const clean = data.name.trim()
        if (!clean || clean.length > 50) throw new Error('Sunucu adı 1-50 karakter olmalı.')
        payload.name = clean
        payload.short = initials(clean)
      }
      if (data.color !== undefined) payload.color = data.color
      if (data.iconUrl !== undefined) payload.iconUrl = data.iconUrl
      if (data.bannerUrl !== undefined) payload.bannerUrl = data.bannerUrl
      if (Object.keys(payload).length > 0) {
        await updateDoc(doc(getDb(), 'servers', serverId), payload)
      }
    },
    [],
  )

  const addServerEmoji = useCallback(
    async (serverId: string, name: string, file: File) => {
      const cleanName = normalizeEmojiName(name)
      if (cleanName.length < 2 || cleanName.length > 32) {
        throw new Error('Emoji adı 2-32 karakter olmalı.')
      }
      const imageUrl = await prepareImageDataUrl(file, 'customEmoji')
      await addDoc(collection(getDb(), 'servers', serverId, 'emojis'), {
        name: cleanName,
        imageUrl,
        createdBy: uid,
        createdAt: serverTimestamp(),
      })
    },
    [uid],
  )

  const renameServerEmoji = useCallback(async (serverId: string, emojiId: string, name: string) => {
    const cleanName = normalizeEmojiName(name)
    if (cleanName.length < 2 || cleanName.length > 32) {
      throw new Error('Emoji adı 2-32 karakter olmalı.')
    }
    await updateDoc(doc(getDb(), 'servers', serverId, 'emojis', emojiId), { name: cleanName })
  }, [])

  const deleteServerEmoji = useCallback(async (serverId: string, emojiId: string) => {
    await deleteDoc(doc(getDb(), 'servers', serverId, 'emojis', emojiId))
  }, [])

  const deleteServer = useCallback(
    async (serverId: string) => {
      if (voiceRef.current?.serverId === serverId) {
        setVoice(null)
      }
      const db = getDb()
      await getDocs(collection(db, 'servers', serverId, 'emojis'))
        .then(async (snap) => {
          if (snap.empty) return
          let batch = writeBatch(db)
          let count = 0
          for (const d of snap.docs) {
            batch.delete(d.ref)
            count++
            if (count === 400) {
              await batch.commit()
              batch = writeBatch(db)
              count = 0
            }
          }
          if (count > 0) await batch.commit()
        })
        .catch(() => {})
      await deleteDoc(doc(db, 'servers', serverId))
      delete lastChannel.current[serverId]
      setView((prev) => (prev.kind === 'channel' && prev.serverId === serverId ? { kind: 'home' } : prev))
      setSettings((prev) => (prev && typeof prev === 'object' && prev.serverId === serverId ? null : prev))
    },
    [],
  )

  const saveServerRoles = useCallback(
    async (serverId: string, roles: Role[], memberRoles: Record<string, string[]>) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      const validIds = new Set(roles.map((r) => r.id))
      const cleanMemberRoles: Record<string, string[]> = {}
      for (const memberId of server.members) {
        const assigned = (memberRoles[memberId] ?? []).filter((rid) => validIds.has(rid)).slice(0, 1)
        if (assigned.length > 0) cleanMemberRoles[memberId] = assigned
      }
      const memberPerms = computeMemberPerms(server.members, roles, cleanMemberRoles)
      await updateDoc(doc(getDb(), 'servers', serverId), {
        roles,
        memberRoles: cleanMemberRoles,
        memberPerms,
      })
    },
    [],
  )

  const assignMemberRole = useCallback(
    async (serverId: string, memberId: string, roleId: string) => {
      if (memberId === uid) throw new Error('Kendi rolünü değiştiremezsin.')
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      const current = server.memberRoles ?? {}
      const alreadyAssigned = (current[memberId] ?? [])[0] === roleId
      const next: Record<string, string[]> = { ...current }
      if (alreadyAssigned) delete next[memberId]
      else next[memberId] = [roleId]
      await saveServerRoles(serverId, server.roles ?? [], next)
    },
    [uid, saveServerRoles],
  )

  const kickMember = useCallback(
    async (serverId: string, memberId: string) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      if (memberId === server.ownerId) throw new Error('Sunucu kurucusu atılamaz.')
      if (memberId === uid) throw new Error('Kendini sunucudan atamazsın.')
      const nextMembers = server.members.filter((id) => id !== memberId)
      const nextMemberRoles: Record<string, string[]> = { ...(server.memberRoles ?? {}) }
      delete nextMemberRoles[memberId]
      const nextTimeouts: Record<string, number> = { ...(server.timeouts ?? {}) }
      delete nextTimeouts[memberId]
      const nextMemberPerms = computeMemberPerms(nextMembers, server.roles ?? [], nextMemberRoles)
      await updateDoc(doc(getDb(), 'servers', serverId), {
        members: nextMembers,
        memberRoles: nextMemberRoles,
        memberPerms: nextMemberPerms,
        timeouts: nextTimeouts,
      })
    },
    [uid],
  )

  const banMember = useCallback(
    async (serverId: string, memberId: string, reason?: string) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      if (memberId === server.ownerId) throw new Error('Sunucu kurucusu yasaklanamaz.')
      if (memberId === uid) throw new Error('Kendini yasaklayamazsın.')

      const cleanReason = (reason ?? '').trim().slice(0, 140) || 'Sebep belirtilmedi'
      const nextMembers = server.members.filter((id) => id !== memberId)
      const nextBannedMembers = Array.from(new Set([...(server.bannedMembers ?? []), memberId]))
      const nextBannedMeta: Record<string, ServerBanMeta> = {
        ...(server.bannedMeta ?? {}),
        [memberId]: {
          reason: cleanReason,
          by: uid,
          at: Date.now(),
        },
      }
      const nextMemberRoles: Record<string, string[]> = { ...(server.memberRoles ?? {}) }
      delete nextMemberRoles[memberId]
      const nextTimeouts: Record<string, number> = { ...(server.timeouts ?? {}) }
      delete nextTimeouts[memberId]
      const nextMemberPerms = computeMemberPerms(nextMembers, server.roles ?? [], nextMemberRoles)

      await updateDoc(doc(getDb(), 'servers', serverId), {
        members: nextMembers,
        bannedMembers: nextBannedMembers,
        bannedMeta: nextBannedMeta,
        memberRoles: nextMemberRoles,
        memberPerms: nextMemberPerms,
        timeouts: nextTimeouts,
      })

      const targetName = users[memberId]?.name ?? memberId
      const reasonSuffix = reason?.trim() ? ` — Sebep: ${reason.trim().slice(0, 120)}` : ''
      await addDoc(collection(getDb(), 'auditLogs'), {
        by: uid,
        action: `${me.name} (@${me.handle}), ${targetName} kullanıcısını sunucudan yasakladı`,
        target: `${server.name}${reasonSuffix}`,
        at: serverTimestamp(),
      }).catch(() => {})
    },
    [uid, me.name, me.handle, users],
  )

  const unbanMember = useCallback(
    async (serverId: string, targetUid: string) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')

      const nextBannedMembers = (server.bannedMembers ?? []).filter((id) => id !== targetUid)
      const nextBannedMeta: Record<string, ServerBanMeta> = { ...(server.bannedMeta ?? {}) }
      delete nextBannedMeta[targetUid]

      await updateDoc(doc(getDb(), 'servers', serverId), {
        bannedMembers: nextBannedMembers,
        bannedMeta: nextBannedMeta,
      })

      const targetName = users[targetUid]?.name ?? targetUid
      await addDoc(collection(getDb(), 'auditLogs'), {
        by: uid,
        action: `${me.name} (@${me.handle}), ${targetName} kullanıcısının sunucu yasağını kaldırdı`,
        target: server.name,
        at: serverTimestamp(),
      }).catch(() => {})
    },
    [uid, me.name, me.handle, users],
  )

  const setMemberTimeout = useCallback(
    async (serverId: string, memberId: string, durationMs: number | null) => {
      const server = serversRef.current.find((s) => s.id === serverId)
      if (!server) throw new Error('Sunucu bulunamadı.')
      if (memberId === server.ownerId) throw new Error('Sunucu kurucusu susturulamaz.')
      if (memberId === uid) throw new Error('Kendini susturamazsın.')

      const nextTimeouts: Record<string, number> = { ...(server.timeouts ?? {}) }
      if (durationMs && durationMs > 0) {
        nextTimeouts[memberId] = Date.now() + durationMs
      } else {
        delete nextTimeouts[memberId]
      }

      await updateDoc(doc(getDb(), 'servers', serverId), {
        timeouts: nextTimeouts,
      })
    },
    [uid],
  )

  const startDm = useCallback(
    async (handle: string) => {
      const clean = handle.trim().replace(/^@/, '').toLowerCase()
      if (!clean) throw new Error('Bir kullanıcı adı gir.')
      const db = getDb()
      const snap = await getDoc(doc(db, 'handles', clean))
      if (!snap.exists()) throw new Error('Bu kullanıcı adına sahip biri bulunamadı.')
      const other = snap.data().uid as string
      if (other === uid) throw new Error('Kendinle sohbet başlatamazsın.')
      const members = [uid, other].sort()
      const dmId = members.join('_')
      await setDoc(doc(db, 'dms', dmId), { members, updatedAt: serverTimestamp() }, { merge: true })
      setView({ kind: 'dm', dmId })
      setMobileNavOpen(false)
    },
    [uid],
  )

  // "Sohbeti sil": yalnızca benim tarafımda geçmişi temizler. Karşı tarafın
  // mesajları silinmez; DM dokümanına da dokunulmaz. Yeni mesaj gelirse sohbet
  // yeniden görünür ve sadece o andan sonraki mesajlar listelenir.
  const deleteDmConversation = useCallback(
    async (dmId: string) => {
      const dm = dms.find((d) => d.id === dmId)
      const cut = dm && dm.updatedAt > 0 ? dm.updatedAt : Date.now()
      setDmClears((prev) => {
        const next = { ...prev, [dmId]: Math.max(prev[dmId] ?? 0, cut) }
        writeDmClears(next)
        return next
      })
      setView((current) => (current.kind === 'dm' && current.dmId === dmId ? { kind: 'home' } : current))
      setMobileNavOpen(false)
      try {
        await setDoc(doc(getDb(), 'users', uid, 'dmClears', dmId), {
          clearedThrough: cut,
          clearedAt: serverTimestamp(),
        })
      } catch {
        // Sunucuya yazılamazsa yerel temizlik yine de geçerli.
      }
      try {
        window.dispatchEvent(new Event('muhabbet:notif-sync'))
      } catch {
        // SSR güvenliği
      }
    },
    [dms, uid],
  )

  const leaveVoice = useCallback(async () => {
    const current = voiceRef.current
    if (!current) return
    setVoice(null)
    if (!current.stealth && prefsRef.current.voiceSounds) playCueSound('leave')
    if (!current.stealth) {
      await updateDoc(doc(getDb(), 'servers', current.serverId, 'channels', current.channelId), {
        voiceMembers: arrayRemove(uid),
      }).catch(() => {})
    }
  }, [uid])

  const joinVoice = useCallback(
    async (server: Server, channel: Channel) => {
      const current = voiceRef.current
      if (current?.serverId === server.id && current.channelId === channel.id) return
      if (current) await leaveVoice()
      const isStealth = stealthServerIdRef.current === server.id
      setVoice({
        serverId: server.id,
        channelId: channel.id,
        serverName: server.name,
        channelName: channel.name,
        muted: isStealth,
        deafened: false,
        camera: false,
        stealth: isStealth,
      })
      if (!isStealth && prefsRef.current.voiceSounds) playCueSound('join')
      if (!isStealth) {
        await updateDoc(doc(getDb(), 'servers', server.id, 'channels', channel.id), { voiceMembers: arrayUnion(uid) }).catch(
          () => {},
        )
      }
    },
    [uid, leaveVoice],
  )

  useEffect(() => {
    const onHide = () => {
      void leaveVoice()
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      void leaveVoice()
    }
  }, [leaveVoice])

  const toggleVoice = useCallback((key: 'muted' | 'deafened' | 'camera') => {
    setVoice((v) => {
      if (!v) return v
      if (v.stealth && (key === 'muted' || key === 'camera')) return v
      const nextVal = !v[key]
      if ((key === 'muted' || key === 'deafened') && !v.stealth && prefsRef.current.voiceSounds) {
        playCueSound(nextVal ? 'mute' : 'unmute')
      }
      return { ...v, [key]: nextVal }
    })
  }, [])

  const toggleMembers = useCallback(() => setShowMembers((s) => !s), [])
  const openSettings = useCallback((target: SettingsTarget) => {
    setSettings(target)
    setMobileNavOpen(false)
  }, [])
  const closeSettings = useCallback(() => setSettings(null), [])

  const value = useMemo(
    () => ({
      me,
      view,
      openHome,
      openDm,
      openServer,
      openServerStealth,
      openChannel,
      servers,
      serversLoaded,
      channels,
      dms: visibleDms,
      allDms: dms,
      dmClears,
      readStamps,
      markConversationRead,
      users: { ...users, [me.id]: me },
      ensureUsers,
      sendMessage,
      toggleReaction,
      togglePin,
      deleteMessage,
      deleteDmConversation,
      createServer,
      createInviteCode,
      joinServer,
      leaveServer,
      transferOwnership,
      updateServer,
      addServerEmoji,
      renameServerEmoji,
      deleteServerEmoji,
      saveServerRoles,
      assignMemberRole,
      kickMember,
      banMember,
      unbanMember,
      setMemberTimeout,
      deleteServer,
      createChannel,
      deleteChannel,
      startDm,
      voice,
      joinVoice,
      leaveVoice,
      toggleVoice,
      mobileNavOpen,
      setMobileNavOpen,
      showMembers,
      toggleMembers,
      settings,
      openSettings,
      closeSettings,
      stealthServerId,
    }),
    [
      me,
      view,
      openHome,
      openDm,
      openServer,
      openServerStealth,
      openChannel,
      servers,
      serversLoaded,
      channels,
      visibleDms,
      dms,
      dmClears,
      readStamps,
      markConversationRead,
      users,
      ensureUsers,
      sendMessage,
      toggleReaction,
      togglePin,
      deleteMessage,
      deleteDmConversation,
      createServer,
      createInviteCode,
      joinServer,
      leaveServer,
      transferOwnership,
      updateServer,
      addServerEmoji,
      renameServerEmoji,
      deleteServerEmoji,
      saveServerRoles,
      assignMemberRole,
      kickMember,
      banMember,
      unbanMember,
      setMemberTimeout,
      deleteServer,
      createChannel,
      deleteChannel,
      startDm,
      deleteDmConversation,
      voice,
      joinVoice,
      leaveVoice,
      toggleVoice,
      mobileNavOpen,
      setMobileNavOpen,
      showMembers,
      toggleMembers,
      settings,
      openSettings,
      closeSettings,
      stealthServerId,
    ],
  )

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}

export function useChat() {
  const ctx = useContext(ChatContext)
  if (!ctx) throw new Error('useChat must be used within ChatProvider')
  return ctx
}

export function useUsers(ids: string[]) {
  const { users, ensureUsers } = useChat()
  const key = [...new Set(ids)].sort().join(',')
  useEffect(() => {
    if (key) ensureUsers(key.split(','))
  }, [key, ensureUsers])
  return users
}

function mergeMessageReactions(rawReactions: unknown, rawUserReactions: unknown): Record<string, string[]> | undefined {
  const merged: Record<string, string[]> = {}
  const add = (emoji: string, reactorId: string) => {
    if (!emoji || !reactorId) return
    const list = merged[emoji]
    if (!list) merged[emoji] = [reactorId]
    else if (!list.includes(reactorId)) list.push(reactorId)
  }

  if (rawReactions && typeof rawReactions === 'object' && !Array.isArray(rawReactions)) {
    for (const [emoji, list] of Object.entries(rawReactions as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      for (const reactorId of list) {
        if (typeof reactorId === 'string') add(emoji, reactorId)
      }
    }
  }

  if (rawUserReactions && typeof rawUserReactions === 'object' && !Array.isArray(rawUserReactions)) {
    for (const [reactorId, emojis] of Object.entries(rawUserReactions as Record<string, unknown>)) {
      if (!Array.isArray(emojis)) continue
      for (const emoji of emojis) {
        if (typeof emoji === 'string') add(emoji, reactorId)
      }
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined
}

export function useMessages(conversation: Conversation | null) {
  const path = conversation ? messagesPath(conversation) : null
  const [state, setState] = useState<{ path: string | null; list: Message[]; loaded: boolean }>({
    path: null,
    list: [],
    loaded: false,
  })

  useEffect(() => {
    if (!path) return
    const q = query(collection(getDb(), path), orderBy('ts'), limitToLast(200))
    return onSnapshot(
      q,
      (snap) => {
        setState({
          path,
          loaded: true,
          list: snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' })
            return {
              id: d.id,
              authorId: data.authorId,
              content: data.content,
              ts: toMillis(data.ts),
              replyTo: data.replyTo as MessageReplyRef | undefined,
              reactions: mergeMessageReactions(data.reactions, data.userReactions),
              pinned: data.pinned === true ? true : undefined,
              mentions: Array.isArray(data.mentions)
                ? (data.mentions as unknown[]).filter((id): id is string => typeof id === 'string')
                : undefined,
            }
          }),
        })
      },
      () => setState({ path, list: [], loaded: true }),
    )
  }, [path])

  return state.path === path ? state : { path, list: [], loaded: false }
}

/**
 * Sabitlenen mesajlar, yüklenen son 200 mesajdan bağımsız olarak ayrı bir
 * sorguyla gelir; böylece çok eski bir mesaj sabitlense de panelde görünür.
 */
export function usePinnedMessages(conversation: Conversation | null) {
  const path = conversation && conversation.kind === 'channel' ? messagesPath(conversation) : null
  const [state, setState] = useState<{ path: string | null; list: Message[] }>({ path: null, list: [] })

  useEffect(() => {
    if (!path) return
    const q = query(collection(getDb(), path), where('pinned', '==', true))
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' })
            return {
              id: d.id,
              authorId: data.authorId,
              content: data.content,
              ts: toMillis(data.ts),
              replyTo: data.replyTo as MessageReplyRef | undefined,
              reactions: mergeMessageReactions(data.reactions, data.userReactions),
              pinned: true as const,
              mentions: Array.isArray(data.mentions)
                ? (data.mentions as unknown[]).filter((id): id is string => typeof id === 'string')
                : undefined,
            }
          })
          .sort((a, b) => b.ts - a.ts)
        setState({ path, list })
      },
      () => setState({ path, list: [] }),
    )
  }, [path])

  return state.path === path ? state.list : []
}

export function useServerEmojis(serverId?: string) {
  const [state, setState] = useState<{ serverId: string | undefined; list: ServerEmoji[] }>({
    serverId: undefined,
    list: [],
  })

  useEffect(() => {
    if (!serverId) return
    const q = query(collection(getDb(), 'servers', serverId, 'emojis'), orderBy('createdAt', 'asc'))
    return onSnapshot(
      q,
      (snap) => {
        setState({
          serverId,
          list: snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' })
            return {
              id: d.id,
              name: String(data.name ?? 'emoji'),
              imageUrl: String(data.imageUrl ?? ''),
              createdBy: String(data.createdBy ?? ''),
              createdAt: toMillis(data.createdAt),
            } satisfies ServerEmoji
          }),
        })
      },
      () => setState({ serverId, list: [] }),
    )
  }, [serverId])

  return serverId && state.serverId === serverId ? state.list : []
}