import type { DocumentData, Timestamp } from 'firebase/firestore'

export type Status = 'online' | 'idle' | 'dnd' | 'offline'

export type UserProfile = {
  id: string
  name: string
  handle: string
  color: string
  status: Status
  activity?: string
  avatarUrl?: string
  bannerUrl?: string
  isHeadAdmin?: boolean
  banned?: boolean
  /** Son etkinlik zamanı (ms). Heartbeat ile tazelenir; eskiyince kullanıcı çevrimdışı sayılır. */
  lastSeen?: number
}

export type Channel = {
  id: string
  name: string
  type: 'text' | 'voice'
  category: string
  topic?: string
  voiceMembers: string[]
  createdAt: number
}

export type Permission =
  | 'administrator'
  | 'manage_server'
  | 'manage_channels'
  | 'manage_roles'
  | 'manage_messages'
  | 'pin_messages'
  | 'moderate_members'
  | 'kick_members'
  | 'ban_members'

export type Role = {
  id: string
  name: string
  color: string
  /** Küçültülmüş data URL (bkz. lib/image-data.ts). Yalnızca sunucu kurucusu/yöneticiler değiştirebilir. */
  iconUrl?: string
  permissions: Permission[]
  hoist?: boolean
  position: number
}

export type ServerEmoji = {
  id: string
  name: string
  imageUrl: string
  createdBy: string
  createdAt: number
}

export type ServerBanMeta = {
  reason?: string
  by: string
  at: number
}

export const CUSTOM_EMOJI_PREFIX = 'custom:'

export function toCustomEmojiKey(emojiId: string): string {
  return `${CUSTOM_EMOJI_PREFIX}${emojiId}`
}

export function getCustomEmojiId(key: string): string | null {
  return key.startsWith(CUSTOM_EMOJI_PREFIX) ? key.slice(CUSTOM_EMOJI_PREFIX.length) : null
}

export function normalizeEmojiName(raw: string): string {
  return raw
    .trim()
    .replace(/^:+|:+$/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 32)
}

export type Server = {
  id: string
  name: string
  short: string
  color: string
  iconUrl?: string
  bannerUrl?: string
  ownerId: string
  members: string[]
  bannedMembers?: string[]
  bannedMeta?: Record<string, ServerBanMeta>
  timeouts?: Record<string, number>
  roles?: Role[]
  memberRoles?: Record<string, string[]>
  createdAt: number
}

export type MessageReplyRef = {
  id: string
  authorId: string
  content: string
}

export type Message = {
  id: string
  authorId: string
  content: string
  ts: number
  replyTo?: MessageReplyRef
  reactions?: Record<string, string[]>
  /** Kanala sabitlenmiş mi? (yalnızca metin kanalları) */
  pinned?: boolean
  /** Mesajda @ ile bahsedilen üyelerin uid listesi. */
  mentions?: string[]
}

export type DirectMessage = {
  id: string
  members: string[]
  updatedAt: number
  /** Bildirim panelindeki DM önizlemesi için son mesajın kısa özeti (bkz. store.tsx sendMessage). */
  lastMessageText?: string
  lastMessageAuthorId?: string
}

export const statusLabel: Record<Status, string> = {
  online: 'Çevrimiçi',
  idle: 'Boşta',
  dnd: 'Rahatsız Etmeyin',
  offline: 'Çevrimdışı',
}

/** Heartbeat aralığından (30 sn) güvenli pay bırakılmış bayatlık eşiği. */
export const PRESENCE_STALE_MS = 75_000

export function isPresenceStale(lastSeen: number | undefined, now = Date.now()): boolean {
  return !!lastSeen && now - lastSeen > PRESENCE_STALE_MS
}

/**
 * Kullanıcının gösterilecek durumu: manuel "çevrimdışı" her zaman korunur,
 * aksi halde lastSeen bayatladıysa çevrimdışı kabul edilir.
 */
export function effectiveStatus(
  user: Pick<UserProfile, 'status' | 'lastSeen'> | null | undefined,
  now = Date.now(),
): Status {
  if (!user || user.status === 'offline') return 'offline'
  if (!user.lastSeen) return user.status
  return isPresenceStale(user.lastSeen, now) ? 'offline' : user.status
}

const lastSeenFmt = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
})

export function formatLastSeen(lastSeen: number | undefined): string {
  if (!lastSeen || !Number.isFinite(lastSeen)) return statusLabel.offline
  return `Son görüldü: ${lastSeenFmt.format(lastSeen)}`
}

export const AVATAR_COLORS = ['#f97316', '#ec4899', '#22c55e', '#8b5cf6', '#0ea5e9', '#eab308', '#14b8a6', '#f43f5e']

export const randomColor = () => AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]

export const HANDLE_PATTERN = /^[a-z0-9._]{3,20}$/

export function toMillis(value: unknown): number {
  const ts = value as Timestamp | null | undefined
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now()
}

export function toProfile(id: string, d: DocumentData): UserProfile {
  return {
    id,
    name: d.name ?? 'Kullanıcı',
    handle: d.handle ?? '',
    color: d.color ?? AVATAR_COLORS[0],
    status: (d.status as Status) ?? 'offline',
    activity: d.activity || undefined,
    avatarUrl: d.avatarUrl || undefined,
    bannerUrl: d.bannerUrl || undefined,
    // Headmin bilgisi kullanıcı belgesinden okunmaz; auth-provider admins/{uid} belgesinden verir.
    isHeadAdmin: false,
    banned: !!d.banned,
    lastSeen: typeof d.lastSeen === 'number' && Number.isFinite(d.lastSeen) ? d.lastSeen : undefined,
  }
}

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0).toLocaleUpperCase('tr-TR'))
      .join('') || '?'
  )
}