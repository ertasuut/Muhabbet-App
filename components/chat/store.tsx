'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { getDb } from '@/lib/firebase'
import { playCueSound, useUserSettings } from '@/lib/settings'
import { computeMemberPerms } from '@/lib/permissions'
import { useAuth } from '@/components/auth/auth-provider'
import {
  initials,
  randomColor,
  toMillis,
  toProfile,
  type Channel,
  type DirectMessage,
  type Message,
  type Role,
  type Server,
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
  openChannel: (serverId: string, channelId: string) => void
  servers: Server[]
  serversLoaded: boolean
  channels: Channel[]
  dms: DirectMessage[]
  users: Record<string, UserProfile>
  ensureUsers: (ids: string[]) => void
  sendMessage: (conversation: Conversation, content: string) => Promise<void>
  deleteMessage: (conversation: Conversation, messageId: string) => Promise<void>
  createServer: (name: string) => Promise<void>
  joinServer: (code: string) => Promise<void>
  updateServer: (serverId: string, data: { name?: string; color?: string; iconUrl?: string; bannerUrl?: string }) => Promise<void>
  saveServerRoles: (serverId: string, roles: Role[], memberRoles: Record<string, string[]>) => Promise<void>
  assignMemberRole: (serverId: string, memberId: string, roleId: string) => Promise<void>
  kickMember: (serverId: string, memberId: string) => Promise<void>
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
}

const ChatContext = createContext<ChatContextValue | null>(null)

export function messagesPath(c: Conversation) {
  return c.kind === 'channel' ? `servers/${c.serverId}/channels/${c.channelId}/messages` : `dms/${c.dmId}/messages`
}

export function dmPartner(dm: DirectMessage, myId: string) {
  return dm.members.find((m) => m !== myId) ?? myId
}

function mapServerDoc(id: string, data: Record<string, unknown>): Server {
  return {
    id,
    name: String(data.name ?? id),
    short: String(data.short ?? ''),
    color: String(data.color ?? '#5865f2'),
    iconUrl: (data.iconUrl as string) || undefined,
    bannerUrl: (data.bannerUrl as string) || undefined,
    ownerId: String(data.ownerId ?? ''),
    members: Array.isArray(data.members) ? (data.members as string[]) : [],
    roles: Array.isArray(data.roles) ? (data.roles as Role[]) : [],
    memberRoles: (data.memberRoles as Record<string, string[]>) ?? {},
    createdAt: toMillis(data.createdAt),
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
  const [memberServers, setMemberServers] = useState<Server[]>([])
  const [ghostServer, setGhostServer] = useState<Server | null>(null)
  const [serversLoaded, setServersLoaded] = useState(false)
  const [channelState, setChannelState] = useState<{ serverId: string | null; list: Channel[] }>({ serverId: null, list: [] })
  const [dms, setDms] = useState<DirectMessage[]>([])
  const [users, setUsers] = useState<Record<string, UserProfile>>({})
  const [voice, setVoice] = useState<VoiceState>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [showMembers, setShowMembers] = useState(true)
  const [settings, setSettings] = useState<SettingsTarget>(null)
  const lastChannel = useRef<Record<string, string>>({})
  const userSubs = useRef(new Map<string, () => void>())
  const voiceRef = useRef<VoiceState>(null)
  voiceRef.current = voice

  useEffect(() => {
    const q = query(collection(getDb(), 'servers'), where('members', 'array-contains', uid))
    return onSnapshot(q, (snap) => {
      setMemberServers(
        snap.docs
          .map((d) => mapServerDoc(d.id, d.data()))
          .sort((a, b) => a.createdAt - b.createdAt),
      )
      setServersLoaded(true)
    })
  }, [uid])

  const activeServerId = view.kind === 'channel' ? view.serverId : null

  useEffect(() => {
    if (!me.isHeadAdmin || !activeServerId || memberServers.some((s) => s.id === activeServerId)) {
      setGhostServer(null)
      return
    }
    return onSnapshot(
      doc(getDb(), 'servers', activeServerId),
      (snap) => {
        if (snap.exists()) setGhostServer(mapServerDoc(snap.id, snap.data()))
        else setGhostServer(null)
      },
      () => setGhostServer(null),
    )
  }, [me.isHeadAdmin, activeServerId, memberServers])

  const servers = useMemo(() => {
    if (!ghostServer || memberServers.some((s) => s.id === ghostServer.id)) return memberServers
    return [...memberServers, ghostServer]
  }, [memberServers, ghostServer])

  const serversRef = useRef<Server[]>([])
  serversRef.current = servers

  useEffect(() => {
    const q = query(collection(getDb(), 'dms'), where('members', 'array-contains', uid))
    return onSnapshot(q, (snap) => {
      setDms(
        snap.docs
          .map((d) => ({ id: d.id, members: d.data().members ?? [], updatedAt: toMillis(d.data().updatedAt) }))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      )
    })
  }, [uid])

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
    for (const id of ids) {
      if (!id || userSubs.current.has(id)) continue
      userSubs.current.set(
        id,
        onSnapshot(doc(getDb(), 'users', id), (snap) => {
          if (snap.exists()) setUsers((prev) => ({ ...prev, [id]: toProfile(snap.id, snap.data()) }))
        }),
      )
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
    setView({ kind: 'home' })
    setMobileNavOpen(false)
  }, [])

  const openDm = useCallback((dmId: string) => {
    setView({ kind: 'dm', dmId })
    setMobileNavOpen(false)
  }, [])

  const openChannel = useCallback((serverId: string, channelId: string) => {
    lastChannel.current[serverId] = channelId
    setView({ kind: 'channel', serverId, channelId })
    setMobileNavOpen(false)
  }, [])

  const openServer = useCallback((serverId: string) => {
    setView({ kind: 'channel', serverId, channelId: lastChannel.current[serverId] ?? null })
    setMobileNavOpen(false)
  }, [])

  const sendMessage = useCallback(
    async (conversation: Conversation, content: string) => {
      const text = content.trim().slice(0, 2000)
      if (!text) return
      const db = getDb()
      await addDoc(collection(db, messagesPath(conversation)), { authorId: uid, content: text, ts: serverTimestamp() })
      if (conversation.kind === 'dm') {
        await updateDoc(doc(db, 'dms', conversation.dmId), { updatedAt: serverTimestamp() }).catch(() => {})
      }
    },
    [uid],
  )

  const deleteMessage = useCallback(async (conversation: Conversation, messageId: string) => {
    await deleteDoc(doc(getDb(), messagesPath(conversation), messageId))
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
        createdAt: serverTimestamp(),
      })
      const batch = writeBatch(db)
      const genel = doc(collection(db, 'servers', serverRef.id, 'channels'))
      batch.set(genel, {
        name: 'Genel',
        type: 'text',
        category: 'Sohbet',
        topic: '',
        voiceMembers: [],
        createdAt: serverTimestamp(),
      })
      batch.set(doc(collection(db, 'servers', serverRef.id, 'channels')), {
        name: 'Sesli',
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

  const joinServer = useCallback(
    async (code: string) => {
      const id = code.trim()
      if (!id || id.includes('/')) throw new Error('Geçerli bir davet kodu gir.')
      try {
        await updateDoc(doc(getDb(), 'servers', id), { members: arrayUnion(uid) })
      } catch (err) {
        const c = (err as { code?: string }).code
        if (c === 'not-found' || c === 'permission-denied') throw new Error('Bu davet kodu geçersiz.')
        throw err
      }
      setView({ kind: 'channel', serverId: id, channelId: null })
    },
    [uid],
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

  const deleteServer = useCallback(
    async (serverId: string) => {
      if (voiceRef.current?.serverId === serverId) {
        setVoice(null)
      }
      await deleteDoc(doc(getDb(), 'servers', serverId))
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
      const nextMemberPerms = computeMemberPerms(nextMembers, server.roles ?? [], nextMemberRoles)
      await updateDoc(doc(getDb(), 'servers', serverId), {
        members: nextMembers,
        memberRoles: nextMemberRoles,
        memberPerms: nextMemberPerms,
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

  const leaveVoice = useCallback(async () => {
    const current = voiceRef.current
    if (!current) return
    setVoice(null)
    if (!current.stealth) {
      if (prefsRef.current.voiceSounds) playCueSound('leave')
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
      const stealth = Boolean(me.isHeadAdmin && !server.members.includes(uid))
      setVoice({
        serverId: server.id,
        channelId: channel.id,
        serverName: server.name,
        channelName: channel.name,
        muted: stealth,
        deafened: false,
        camera: false,
        stealth,
      })
      if (!stealth) {
        if (prefsRef.current.voiceSounds) playCueSound('join')
        await updateDoc(doc(getDb(), 'servers', server.id, 'channels', channel.id), { voiceMembers: arrayUnion(uid) })
      }
    },
    [uid, me.isHeadAdmin, leaveVoice],
  )

  useEffect(() => {
    const onHide = () => {
      leaveVoice()
    }
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      leaveVoice()
    }
  }, [leaveVoice])

  const toggleVoice = useCallback((key: 'muted' | 'deafened' | 'camera') => {
    setVoice((v) => {
      if (!v) return v
      const nextVal = !v[key]
      if ((key === 'muted' || key === 'deafened') && prefsRef.current.voiceSounds) {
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
      openChannel,
      servers,
      serversLoaded,
      channels,
      dms,
      users: { ...users, [me.id]: me },
      ensureUsers,
      sendMessage,
      deleteMessage,
      createServer,
      joinServer,
      updateServer,
      saveServerRoles,
      assignMemberRole,
      kickMember,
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
    }),
    [
      me,
      view,
      openHome,
      openDm,
      openServer,
      openChannel,
      servers,
      serversLoaded,
      channels,
      dms,
      users,
      ensureUsers,
      sendMessage,
      deleteMessage,
      createServer,
      joinServer,
      updateServer,
      saveServerRoles,
      assignMemberRole,
      kickMember,
      deleteServer,
      createChannel,
      deleteChannel,
      startDm,
      voice,
      joinVoice,
      leaveVoice,
      toggleVoice,
      mobileNavOpen,
      showMembers,
      toggleMembers,
      settings,
      openSettings,
      closeSettings,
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
            return { id: d.id, authorId: data.authorId, content: data.content, ts: toMillis(data.ts) }
          }),
        })
      },
      () => setState({ path, list: [], loaded: true }),
    )
  }, [path])

  return state.path === path ? state : { path, list: [], loaded: false }
}