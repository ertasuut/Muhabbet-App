'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  AtSign,
  Ban,
  ChevronDown,
  Clock,
  CornerUpLeft,
  Hash,
  Loader2,
  Pin,
  PinOff,
  Search,
  SendHorizontal,
  ShieldAlert,
  SmilePlus,
  Trash2,
  Unlock,
  X,
} from 'lucide-react'
import {
  getCustomEmojiId,
  toCustomEmojiKey,
  type Message,
  type MessageReplyRef,
  type Role,
  type ServerEmoji,
  type UserProfile,
} from '@/lib/types'
import { useUserSettings } from '@/lib/settings'
import { getTopRole, hasPermission } from '@/lib/permissions'
import { authErrorMessage } from '@/components/auth/auth-provider'
import { useChat, useMessages, usePinnedMessages, useServerEmojis, useUsers, type Conversation } from './store'
import { UserAvatar } from './user-avatar'
import { HeadAdminBadge } from './head-admin-badge'
import { OWNER_BADGE_HEX, OwnerBadge, useOwnerBadgeConfig } from './owner-badge'

const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' })
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })

const GROUP_WINDOW = 5 * 60_000
const STANDARD_EMOJIS = [
  '👍', '❤️', '😂', '😮', '😢', '🔥',
  '🎉', '👏', '💯', '🙏', '😍', '🤔',
  '😅', '😭', '😡', '✅', '❌', '👀',
  '🚀', '✨', '🤝', '🫡', '🥳', '💀',
]

const TIMEOUT_DURATIONS: { label: string; ms: number }[] = [
  { label: '5 dk', ms: 5 * 60_000 },
  { label: '15 dk', ms: 15 * 60_000 },
  { label: '1 saat', ms: 60 * 60_000 },
  { label: '1 gün', ms: 24 * 60 * 60_000 },
]

function formatRemainingTimeout(expiresAt: number, now: number): string {
  const diffSec = Math.max(1, Math.ceil((expiresAt - now) / 1000))
  if (diffSec < 60) return `${diffSec} sn`
  const diffMin = Math.ceil(diffSec / 60)
  if (diffMin < 60) return `${diffMin} dk`
  const diffHours = Math.ceil(diffMin / 60)
  if (diffHours < 24) return `${diffHours} sa`
  return `${Math.ceil(diffHours / 24)} gün`
}

function applyPendingReactions(
  reactions: Record<string, string[]> | undefined,
  pending: Record<string, boolean> | undefined,
  myId: string,
): Record<string, string[]> | undefined {
  if (!pending || Object.keys(pending).length === 0) return reactions
  const next: Record<string, string[]> = {}
  if (reactions) {
    for (const [k, v] of Object.entries(reactions)) {
      if (Array.isArray(v) && v.length > 0) next[k] = [...v]
    }
  }
  for (const [emoji, shouldReact] of Object.entries(pending)) {
    const current = next[emoji] ?? []
    if (shouldReact) {
      if (!current.includes(myId)) next[emoji] = [...current, myId]
    } else {
      const filtered = current.filter((id) => id !== myId)
      if (filtered.length > 0) next[emoji] = filtered
      else delete next[emoji]
    }
  }
  return Object.keys(next).length > 0 ? next : undefined
}

function RoleBadge({ role }: { role: Role }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
      style={{ backgroundColor: `${role.color}22`, color: role.color }}
    >
      {role.iconUrl && <img src={role.iconUrl} alt="" className="size-3 rounded-sm object-cover" />}
      {role.name}
    </span>
  )
}

const MENTION_SPLIT = /(@[a-zA-Z0-9._]{3,20})/g
const MENTION_SCAN = /@([a-zA-Z0-9._]{3,20})/g

/** Mesaj metnindeki, o sunucudaki bir üyeye denk gelen @bahsetmeleri vurgular. */
function MessageContent({ content, mentionHandles }: { content: string; mentionHandles?: Set<string> }) {
  if (!mentionHandles || mentionHandles.size === 0 || !content.includes('@')) return <>{content}</>
  return (
    <>
      {content.split(MENTION_SPLIT).map((part, index) => {
        if (part.startsWith('@') && mentionHandles.has(part.slice(1).toLowerCase())) {
          return (
            <span key={index} className="rounded bg-primary/20 px-1 font-medium text-primary">
              {part}
            </span>
          )
        }
        return <span key={index}>{part}</span>
      })}
    </>
  )
}

function BannedLabel() {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-dnd/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-dnd">
      <Ban className="size-2.5" aria-hidden="true" />
      Sunucudan yasaklandı
    </span>
  )
}

function ReactionBar({
  reactions,
  emojiMap,
  users,
  myId,
  onToggle,
}: {
  reactions?: Record<string, string[]>
  emojiMap: Map<string, ServerEmoji>
  users: Record<string, UserProfile>
  myId: string
  onToggle: (emoji: string, hasReacted: boolean) => void
}) {
  if (!reactions) return null
  const entries = Object.entries(reactions).filter(([, list]) => Array.isArray(list) && list.length > 0)
  if (entries.length === 0) return null

  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {entries.map(([emoji, list]) => {
        const reacted = list.includes(myId)
        const customId = getCustomEmojiId(emoji)
        const customEmoji = customId ? emojiMap.get(customId) : undefined
        const actorNames = list
          .map((id) => users[id]?.name ?? 'Kullanıcı')
          .slice(0, 6)
          .join(', ')
        const labelPrefix = customEmoji ? `:${customEmoji.name}:` : customId ? ':ozel_emoji:' : emoji
        const title = list.length > 6 ? `${labelPrefix} — ${actorNames} +${list.length - 6}` : `${labelPrefix} — ${actorNames}`

        return (
          <button
            key={emoji}
            type="button"
            title={title}
            aria-pressed={reacted}
            onClick={(e) => {
              e.stopPropagation()
              onToggle(emoji, reacted)
            }}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs transition-colors ${
              reacted
                ? 'border-primary/50 bg-primary/15 text-foreground'
                : 'border-border bg-panel/70 text-muted-foreground hover:border-foreground/30 hover:text-foreground'
            }`}
          >
            {customId ? (
              customEmoji ? (
                <img src={customEmoji.imageUrl} alt={`:${customEmoji.name}:`} className="size-4 object-contain" />
              ) : (
                <span className="text-[11px] opacity-75">🖼</span>
              )
            ) : (
              <span>{emoji}</span>
            )}
            <span className="text-[11px] font-semibold">{list.length}</span>
          </button>
        )
      })}
    </div>
  )
}

function EmojiPickerPopover({
  serverEmojis,
  openBelow,
  onPick,
}: {
  serverEmojis: ServerEmoji[]
  openBelow: boolean
  onPick: (emojiKey: string) => void
}) {
  const [query, setQuery] = useState('')
  const cleanQuery = query.trim().toLowerCase()
  const filteredCustom = useMemo(() => {
    if (!cleanQuery) return serverEmojis
    return serverEmojis.filter((e) => e.name.toLowerCase().includes(cleanQuery))
  }, [serverEmojis, cleanQuery])

  return (
    <div
      data-reaction-picker=""
      onClick={(e) => e.stopPropagation()}
      className={`absolute right-0 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-rail p-2.5 shadow-2xl ${
        openBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
      }`}
    >
      {serverEmojis.length > 0 && (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-border bg-input px-2.5 py-1.5">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sunucu emojisi ara..."
            aria-label="Sunucu emojisi ara"
            className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Aramayı temizle"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {serverEmojis.length > 0 && (
        <div className="mb-2">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sunucu Emojileri</p>
          {filteredCustom.length === 0 ? (
            <p className="py-1.5 text-xs text-muted-foreground">Eşleşen emoji bulunamadı.</p>
          ) : (
            <div className="grid max-h-36 grid-cols-6 gap-1 overflow-y-auto pr-0.5">
              {filteredCustom.map((ce) => (
                <button
                  key={ce.id}
                  type="button"
                  title={`:${ce.name}:`}
                  aria-label={`:${ce.name}:`}
                  onClick={() => onPick(toCustomEmojiKey(ce.id))}
                  className="flex aspect-square cursor-pointer items-center justify-center rounded-md p-1 transition-colors hover:bg-accent"
                >
                  <img src={ce.imageUrl} alt={ce.name} className="size-6 object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Standart Emojiler</p>
        <div className="grid grid-cols-6 gap-1">
          {STANDARD_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              className="flex aspect-square cursor-pointer items-center justify-center rounded-md text-base transition-colors hover:bg-accent"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function ReplySnippet({ replyTo, replyAuthor }: { replyTo: MessageReplyRef; replyAuthor?: UserProfile }) {
  return (
    <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
      <CornerUpLeft className="size-3 shrink-0" aria-hidden="true" />
      <span className="shrink-0 font-semibold" style={{ color: replyAuthor?.color }}>
        @{replyAuthor?.name ?? 'Kullanıcı'}
      </span>
      <span className="truncate opacity-85">{replyTo.content}</span>
    </div>
  )
}

function AuthorModerationPopover({
  author,
  isMuted,
  isServerBanned,
  mutedUntil,
  now,
  canTimeout,
  canBan,
  busy,
  onTimeout,
  onBan,
  onUnban,
  onClose,
}: {
  author?: UserProfile
  isMuted: boolean
  isServerBanned: boolean
  mutedUntil: number
  now: number
  canTimeout: boolean
  canBan: boolean
  busy: boolean
  onTimeout: (durationMs: number | null) => void
  onBan: () => void
  onUnban: () => void
  onClose: () => void
}) {
  return (
    <div
      data-mod-popover=""
      onClick={(e) => e.stopPropagation()}
      className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-border bg-rail p-2.5 text-left shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold">{author?.name ?? 'Kullanıcı'}</p>
          {author?.handle && <p className="truncate text-[11px] text-muted-foreground">@{author.handle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Moderasyon menüsünü kapat"
          className="rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      {canTimeout && (
        <div className="mb-2">
          <p className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <Clock className="size-3" aria-hidden="true" />
            Geçici Sustur {isMuted ? `(${formatRemainingTimeout(mutedUntil, now)})` : ''}
          </p>
          <div className="grid grid-cols-2 gap-1">
            {TIMEOUT_DURATIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                disabled={busy}
                onClick={() => onTimeout(opt.ms)}
                className="cursor-pointer rounded-md border border-border bg-panel px-2 py-1 text-xs font-medium hover:border-primary hover:bg-accent disabled:opacity-40"
              >
                {opt.label}
              </button>
            ))}
          </div>
          {isMuted && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onTimeout(null)}
              className="mt-1 w-full cursor-pointer rounded-md bg-dnd/15 px-2 py-1 text-xs font-semibold text-dnd hover:bg-dnd hover:text-white disabled:opacity-40"
            >
              Susturmayı Kaldır
            </button>
          )}
        </div>
      )}

      {canBan && (
        <div className={canTimeout ? 'border-t border-border pt-2' : ''}>
          {isServerBanned ? (
            <button
              type="button"
              disabled={busy}
              onClick={onUnban}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-primary/15 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground disabled:opacity-40"
            >
              <Unlock className="size-3.5" aria-hidden="true" />
              Yasağı Kaldır
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onBan}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md bg-dnd/15 px-2.5 py-1.5 text-xs font-semibold text-dnd hover:bg-dnd hover:text-white disabled:opacity-40"
            >
              <Ban className="size-3.5" aria-hidden="true" />
              Sunucudan Yasakla
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function MessageRow({
  message,
  reactions,
  emojiMap,
  serverEmojis,
  users,
  author,
  replyAuthor,
  topRole,
  serverId,
  isOwner,
  isServerBanned,
  isMuted,
  mutedUntil,
  now,
  ownerNameColor,
  myId,
  grouped,
  compact,
  canDelete,
  canPin,
  isPinned,
  highlighted,
  mentionHandles,
  canModerateAuthor,
  canTimeoutAuthor,
  canBanAuthor,
  modBusy,
  isModOpen,
  isActive,
  isPickerOpen,
  onToggleMod,
  onCloseMod,
  onTimeoutAuthor,
  onBanAuthor,
  onUnbanAuthor,
  onToggleActive,
  onTogglePicker,
  onCloseActions,
  onReply,
  onToggleReaction,
  onDelete,
  onTogglePin,
}: {
  message: Message
  reactions?: Record<string, string[]>
  emojiMap: Map<string, ServerEmoji>
  serverEmojis: ServerEmoji[]
  users: Record<string, UserProfile>
  author?: UserProfile
  replyAuthor?: UserProfile
  topRole?: Role
  serverId?: string
  isOwner: boolean
  isServerBanned: boolean
  isMuted: boolean
  mutedUntil: number
  now: number
  ownerNameColor?: string
  myId: string
  grouped: boolean
  compact: boolean
  canDelete: boolean
  canPin: boolean
  isPinned: boolean
  highlighted: boolean
  mentionHandles?: Set<string>
  canModerateAuthor: boolean
  canTimeoutAuthor: boolean
  canBanAuthor: boolean
  modBusy: boolean
  isModOpen: boolean
  isActive: boolean
  isPickerOpen: boolean
  onToggleMod: () => void
  onCloseMod: () => void
  onTimeoutAuthor: (durationMs: number | null) => void
  onBanAuthor: () => void
  onUnbanAuthor: () => void
  onToggleActive: () => void
  onTogglePicker: (openBelow: boolean) => void
  onCloseActions: () => void
  onReply: () => void
  onToggleReaction: (emoji: string, hasReacted: boolean) => void
  onDelete: () => void
  onTogglePin: () => void
}) {
  const rowRef = useRef<HTMLLIElement>(null)
  const [openBelow, setOpenBelow] = useState(false)
  const displayColor = topRole?.color ?? (isOwner ? ownerNameColor : undefined) ?? author?.color
  const isDuplicateOwnerRole =
    isOwner &&
    topRole &&
    ['kurucu', 'owner'].includes(topRole.name.trim().toLocaleLowerCase('tr'))

  const confirmAndDelete = () => {
    onCloseActions()
    if (
      window.confirm(
        'Bu mesaj herkes için silinecek. Emin misin? Bu işlem geri alınamaz.',
      )
    )
      onDelete()
  }

  const pickEmoji = (emoji: string) => {
    const reacted = reactions?.[emoji]?.includes(myId) ?? false
    onCloseActions()
    onToggleReaction(emoji, reacted)
  }

  const handleRowClick = (e: React.MouseEvent<HTMLLIElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, textarea, [data-reaction-picker], [data-action-toolbar], [data-mod-popover]')) return
    const selectedText = window.getSelection()?.toString().trim()
    if (selectedText) return
    e.stopPropagation()
    onToggleActive()
  }

  const toolbarVisible = isActive || isPickerOpen

  const actionToolbar = (
    <div
      data-action-toolbar=""
      onClick={(e) => e.stopPropagation()}
      className={`absolute -top-3 right-4 z-30 flex items-center gap-0.5 rounded-md border border-border bg-panel p-0.5 shadow-md transition-opacity ${
        toolbarVisible
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 hover-fine:group-hover:pointer-events-auto hover-fine:group-hover:opacity-100'
      }`}
    >
      {isPickerOpen && <EmojiPickerPopover serverEmojis={serverEmojis} openBelow={openBelow} onPick={pickEmoji} />}
      {canModerateAuthor && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onCloseActions()
            onToggleMod()
          }}
          aria-label={`${author?.name ?? 'Kullanıcı'} moderasyon işlemleri`}
          aria-expanded={isModOpen}
          title={isServerBanned ? 'Sustur / Yasağı Kaldır' : 'Sustur / Yasakla'}
          className="cursor-pointer rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-dnd sm:p-1"
        >
          <ShieldAlert className="size-4 sm:size-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          const rect = rowRef.current?.getBoundingClientRect()
          const shouldOpenBelow = rect ? rect.top < 280 : false
          setOpenBelow(shouldOpenBelow)
          onTogglePicker(shouldOpenBelow)
        }}
        aria-label="Tepki ekle"
        aria-expanded={isPickerOpen}
        title="Tepki ekle"
        className="cursor-pointer rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:p-1"
      >
        <SmilePlus className="size-4 sm:size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onCloseActions()
          onReply()
        }}
        aria-label="Yanıtla"
        title="Yanıtla"
        className="cursor-pointer rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:p-1"
      >
        <CornerUpLeft className="size-4 sm:size-3.5" aria-hidden="true" />
      </button>
      {canPin && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onTogglePin()
          }}
          aria-label={isPinned ? 'Sabitlemeyi kaldır' : 'Mesajı sabitle'}
          aria-pressed={isPinned}
          title={isPinned ? 'Sabitlemeyi kaldır' : 'Mesajı sabitle'}
          className={`cursor-pointer rounded p-1.5 hover:bg-accent sm:p-1 ${
            isPinned ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {isPinned ? <PinOff className="size-4 sm:size-3.5" aria-hidden="true" /> : <Pin className="size-4 sm:size-3.5" aria-hidden="true" />}
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            confirmAndDelete()
          }}
          aria-label="Mesajı sil"
          title="Mesajı sil"
          className="cursor-pointer rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-dnd sm:p-1"
        >
          <Trash2 className="size-4 sm:size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )

  if (compact) {
    return (
      <li
        ref={rowRef}
        data-message-row=""
        data-message-id={message.id}
        onClick={handleRowClick}
        className={`group relative flex flex-col px-4 py-0.5 transition-colors hover-fine:hover:bg-foreground/[0.03] ${
          isActive || isModOpen ? 'bg-foreground/[0.04]' : ''
        } ${highlighted ? 'bg-primary/15 ring-1 ring-inset ring-primary/40' : ''}`}
      >
        {message.replyTo && (
          <div className="pl-13">
            <ReplySnippet replyTo={message.replyTo} replyAuthor={replyAuthor} />
          </div>
        )}
        <div className="relative flex items-baseline gap-2">
          <time
            dateTime={new Date(message.ts).toISOString()}
            className="w-11 shrink-0 text-[11px] text-muted-foreground"
          >
            {timeFmt.format(message.ts)}
          </time>
          <div className="min-w-0 flex-1">
            <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
              {canModerateAuthor ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleMod()
                  }}
                  aria-expanded={isModOpen}
                  className={`mr-1.5 inline-flex cursor-pointer items-center gap-1 font-semibold hover:underline ${
                    isServerBanned ? 'line-through opacity-75' : ''
                  }`}
                  style={{ color: displayColor }}
                >
                  {author?.name ?? '...'}
                  {author?.isHeadAdmin && <HeadAdminBadge compact />}
                  {isOwner && serverId && <OwnerBadge serverId={serverId} compact />}
                  :
                </button>
              ) : (
                <span
                  className={`mr-1.5 inline-flex items-center gap-1 font-semibold ${
                    isServerBanned ? 'line-through opacity-75' : ''
                  }`}
                  style={{ color: displayColor }}
                >
                  {author?.name ?? '...'}
                  {author?.isHeadAdmin && <HeadAdminBadge compact />}
                  {isOwner && serverId && <OwnerBadge serverId={serverId} compact />}
                  :
                </span>
              )}
              {isServerBanned && (
                <span className="mr-1.5 align-middle">
                  <BannedLabel />
                </span>
              )}
              {isMuted && (
                <span className="mr-1.5 inline-flex items-center gap-0.5 rounded bg-dnd/15 px-1.5 py-0.5 text-[10px] font-semibold text-dnd">
                  <Clock className="size-2.5" aria-hidden="true" />
                  Susturuldu
                </span>
              )}
              <MessageContent content={message.content} mentionHandles={mentionHandles} />
            </p>
            <ReactionBar reactions={reactions} emojiMap={emojiMap} users={users} myId={myId} onToggle={onToggleReaction} />
          </div>
          {isModOpen && (
            <AuthorModerationPopover
              author={author}
              isMuted={isMuted}
              isServerBanned={isServerBanned}
              mutedUntil={mutedUntil}
              now={now}
              canTimeout={canTimeoutAuthor}
              canBan={canBanAuthor}
              busy={modBusy}
              onTimeout={onTimeoutAuthor}
              onBan={onBanAuthor}
              onUnban={onUnbanAuthor}
              onClose={onCloseMod}
            />
          )}
        </div>
        {actionToolbar}
      </li>
    )
  }

  return (
    <li
      ref={rowRef}
      data-message-row=""
      data-message-id={message.id}
      onClick={handleRowClick}
      className={`group relative flex gap-4 px-4 transition-colors hover-fine:hover:bg-foreground/[0.03] ${
        isActive || isModOpen ? 'bg-foreground/[0.04]' : ''
      } ${highlighted ? 'bg-primary/15 ring-1 ring-inset ring-primary/40' : ''} ${
        grouped && !message.replyTo ? 'py-0.5' : 'mt-4 py-0.5'
      }`}
    >
      <div className="relative w-10 shrink-0">
        {grouped && !message.replyTo ? (
          <time
            dateTime={new Date(message.ts).toISOString()}
            className="hidden pt-1 text-[11px] text-muted-foreground hover-fine:group-hover:block"
          >
            {timeFmt.format(message.ts)}
          </time>
        ) : (
          <UserAvatar user={author} showStatus={false} />
        )}
        {isModOpen && (!grouped || !!message.replyTo) && (
          <AuthorModerationPopover
            author={author}
            isMuted={isMuted}
            isServerBanned={isServerBanned}
            mutedUntil={mutedUntil}
            now={now}
            canTimeout={canTimeoutAuthor}
            canBan={canBanAuthor}
            busy={modBusy}
            onTimeout={onTimeoutAuthor}
            onBan={onBanAuthor}
            onUnban={onUnbanAuthor}
            onClose={onCloseMod}
          />
        )}
      </div>
      <div className="relative min-w-0 flex-1">
        {message.replyTo && <ReplySnippet replyTo={message.replyTo} replyAuthor={replyAuthor} />}
        {(!grouped || !!message.replyTo) && (
          <p className="flex flex-wrap items-center gap-1.5">
            {canModerateAuthor ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleMod()
                }}
                aria-expanded={isModOpen}
                className={`cursor-pointer font-semibold hover:underline ${
                  isServerBanned ? 'line-through opacity-75' : ''
                }`}
                style={{ color: displayColor }}
              >
                {author?.name ?? '...'}
              </button>
            ) : (
              <span
                className={`font-semibold ${isServerBanned ? 'line-through opacity-75' : ''}`}
                style={{ color: displayColor }}
              >
                {author?.name ?? '...'}
              </span>
            )}
            {isServerBanned && <BannedLabel />}
            {author?.isHeadAdmin && <HeadAdminBadge compact />}
            {isOwner && serverId && <OwnerBadge serverId={serverId} compact />}
            {topRole && !isDuplicateOwnerRole && <RoleBadge role={topRole} />}
            {isMuted && (
              <span className="inline-flex items-center gap-1 rounded bg-dnd/15 px-1.5 py-0.5 text-[10px] font-semibold text-dnd">
                <Clock className="size-2.5" aria-hidden="true" />
                Susturuldu ({formatRemainingTimeout(mutedUntil, now)})
              </span>
            )}
            <time dateTime={new Date(message.ts).toISOString()} className="text-xs text-muted-foreground">
              {dateFmt.format(message.ts)} {timeFmt.format(message.ts)}
            </time>
          </p>
        )}
        {isModOpen && grouped && !message.replyTo && (
          <AuthorModerationPopover
            author={author}
            isMuted={isMuted}
            isServerBanned={isServerBanned}
            mutedUntil={mutedUntil}
            now={now}
            canTimeout={canTimeoutAuthor}
            canBan={canBanAuthor}
            busy={modBusy}
            onTimeout={onTimeoutAuthor}
            onBan={onBanAuthor}
            onUnban={onUnbanAuthor}
            onClose={onCloseMod}
          />
        )}
        <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
          <MessageContent content={message.content} mentionHandles={mentionHandles} />
        </p>
        <ReactionBar reactions={reactions} emojiMap={emojiMap} users={users} myId={myId} onToggle={onToggleReaction} />
      </div>
      {actionToolbar}
    </li>
  )
}

function Composer({
  placeholder,
  enterToSend,
  replyTarget,
  replyAuthorName,
  disabled,
  disabledNotice,
  mentionCandidates,
  onCancelReply,
  onSend,
}: {
  placeholder: string
  enterToSend: boolean
  replyTarget: MessageReplyRef | null
  replyAuthorName?: string
  disabled?: boolean
  disabledNotice?: string | null
  /** @ yazıldığında önerilecek üyeler (yalnızca bulunulan sunucunun üyeleri). */
  mentionCandidates?: UserProfile[]
  onCancelReply: () => void
  onSend: (text: string) => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (replyTarget && !disabled) textareaRef.current?.focus()
  }, [replyTarget, disabled])

  const mentionOptions = useMemo(() => {
    if (!mention || disabled) return []
    const q = mention.query.toLowerCase()
    const pool = mentionCandidates ?? []
    if (pool.length === 0) return []
    const filtered = pool.filter(
      (u) => u.handle.toLowerCase().startsWith(q) || u.name.toLocaleLowerCase('tr').includes(q),
    )
    return filtered.slice(0, 6)
  }, [mention, mentionCandidates, disabled])

  const syncMention = (nextValue: string, caret: number) => {
    if (disabled) {
      setMention(null)
      return
    }
    const before = nextValue.slice(0, caret)
    const match = /(?:^|\s)@([a-zA-Z0-9._]*)$/.exec(before)
    if (!match) {
      setMention(null)
      return
    }
    const query = match[1]
    setMention({ query, start: caret - query.length - 1, end: caret })
    setMentionIndex(0)
  }

  const selectMention = (user: UserProfile) => {
    if (!mention) return
    const insert = `@${user.handle} `
    const nextValue = value.slice(0, mention.start) + insert + value.slice(mention.end)
    setValue(nextValue)
    setMention(null)
    const caret = mention.start + insert.length
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  const submit = () => {
    if (disabled) return
    const text = value
    if (!text.trim()) return
    setValue('')
    setMention(null)
    setError(null)
    onSend(text).catch((err) => {
      setValue(text)
      setError(authErrorMessage(err))
    })
  }
  return (
    <form
      className="relative px-4 pb-5 pt-1"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {disabledNotice && (
        <div role="status" className="mb-2 flex items-center gap-2 rounded-lg border border-dnd/30 bg-dnd/10 px-3 py-2 text-xs font-medium text-dnd">
          <Clock className="size-4 shrink-0" aria-hidden="true" />
          <span>{disabledNotice}</span>
        </div>
      )}
      {error && (
        <p role="alert" className="mb-2 text-sm text-dnd">
          {error}
        </p>
      )}
      {replyTarget && !disabled && (
        <div className="flex items-center justify-between gap-2 rounded-t-lg border-x border-t border-border bg-panel px-3 py-1.5 text-xs text-muted-foreground">
          <div className="flex min-w-0 items-center gap-1.5">
            <CornerUpLeft className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">
              <strong className="text-foreground">{replyAuthorName ?? 'Kullanıcı'}</strong> adlı kişiye yanıt veriliyor:{' '}
              <span className="opacity-80">{replyTarget.content}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Yanıtı iptal et"
            className="shrink-0 cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {mention && mentionOptions.length > 0 && !disabled && (
        <div
          aria-label="Bahsedilecek üye seç"
          className="absolute inset-x-4 bottom-full z-50 mb-1 overflow-hidden rounded-lg border border-border bg-rail shadow-2xl"
        >
          <p className="border-b border-border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Üyeler
          </p>
          <ul className="max-h-56 overflow-y-auto py-1">
            {mentionOptions.map((u, i) => (
              <li key={u.id}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    selectMention(u)
                  }}
                  onMouseEnter={() => setMentionIndex(i)}
                  className={`flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm ${
                    i === mentionIndex ? 'bg-accent' : ''
                  }`}
                >
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                    style={{ backgroundColor: u.color }}
                    aria-hidden="true"
                  >
                    {u.name.charAt(0).toLocaleUpperCase('tr-TR')}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{u.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">@{u.handle}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div
        className={`flex items-end gap-2 bg-input px-3 py-2 ${
          replyTarget && !disabled ? 'rounded-b-lg border-x border-b border-border' : 'rounded-lg'
        } ${disabled ? 'opacity-60' : ''}`}
      >
        <label htmlFor="composer" className="sr-only">
          {placeholder}
        </label>
        <textarea
          ref={textareaRef}
          id="composer"
          rows={1}
          value={value}
          maxLength={2000}
          disabled={disabled}
          onChange={(e) => {
            const next = e.target.value
            setValue(next)
            syncMention(next, e.target.selectionStart ?? next.length)
          }}
          onKeyDown={(e) => {
            if (mention && mentionOptions.length > 0 && !disabled) {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setMentionIndex((i) => (i + 1) % mentionOptions.length)
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length)
                return
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault()
                selectMention(mentionOptions[mentionIndex] ?? mentionOptions[0])
                return
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                setMention(null)
                return
              }
            }
            if (e.key === 'Escape' && replyTarget) {
              onCancelReply()
              return
            }
            if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              submit()
            }
          }}
          placeholder={disabled ? 'Geçici olarak susturuldun' : placeholder}
          className="max-h-40 min-h-8 flex-1 resize-none bg-transparent px-1 py-1 leading-relaxed outline-none placeholder:text-muted-foreground field-sizing-content disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          aria-label="Gönder"
          disabled={!!disabled || !value.trim()}
          className="rounded-md bg-primary p-1.5 text-primary-foreground transition-opacity disabled:opacity-40"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
        </button>
      </div>
    </form>
  )
}

export function ChatView({ conversation, title }: { conversation: Conversation; title: string }) {
  const chat = useChat()
  const { me, servers, sendMessage, toggleReaction, togglePin, deleteMessage, setMemberTimeout, banMember, markConversationRead } = chat
  const unbanMember = (chat as typeof chat & { unbanMember?: (serverId: string, uid: string) => Promise<void> }).unbanMember
  const { prefs } = useUserSettings()
  const { list: rawList, loaded } = useMessages(conversation)
  const isChannel = conversation.kind === 'channel'
  const conversationKey =
    conversation.kind === 'channel' ? `${conversation.serverId}/${conversation.channelId}` : `dm:${conversation.dmId}`
  // Bende silinmiş bir DM sohbetinde yalnızca silme anından sonraki mesajlar görünür.
  const clearedThrough = isChannel ? 0 : (chat.dmClears[conversation.dmId] ?? 0)
  const list = useMemo(
    () => (clearedThrough > 0 ? rawList.filter((m) => m.ts > clearedThrough) : rawList),
    [rawList, clearedThrough],
  )
  const server = isChannel ? servers.find((s) => s.id === conversation.serverId) : undefined
  const ownerBadgeConfig = useOwnerBadgeConfig(server?.id)
  const serverEmojis = useServerEmojis(isChannel ? conversation.serverId : undefined)
  const emojiMap = useMemo(() => new Map(serverEmojis.map((e) => [e.id, e])), [serverEmojis])
  const bannedSet = useMemo(() => new Set(server?.bannedMembers ?? []), [server?.bannedMembers])

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  const mutedUntil = isChannel && !me.isHeadAdmin ? (server?.timeouts?.[me.id] ?? 0) : 0
  const isTimedOut = mutedUntil > now
  const timeoutNotice = isTimedOut
    ? `Geçici olarak susturuldun (${dateFmt.format(mutedUntil)} ${timeFmt.format(mutedUntil)} tarihine kadar mesaj gönderemezsin).`
    : null

  const userIds = useMemo(() => {
    const ids = new Set<string>()
    for (const m of list) {
      ids.add(m.authorId)
      if (m.replyTo) ids.add(m.replyTo.authorId)
      if (m.reactions) {
        for (const reactors of Object.values(m.reactions)) {
          for (const uid of reactors) ids.add(uid)
        }
      }
    }
    return [...ids]
  }, [list])
  const users = useUsers(
    useMemo(() => [...new Set([...userIds, ...(server?.members ?? [])])], [userIds, server?.members]),
  )

  const endRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const highlightTimer = useRef<number | null>(null)
  const listRef = useRef(list)
  listRef.current = list
  const conversationRef = useRef(conversation)
  conversationRef.current = conversation
  const [atBottom, setAtBottom] = useState(true)
  const [pinnedOpen, setPinnedOpen] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [replyTarget, setReplyTarget] = useState<MessageReplyRef | null>(null)
  const [actionNotice, setActionNotice] = useState<{ type: 'error' | 'info'; text: string } | null>(null)
  const [pendingReactions, setPendingReactions] = useState<Record<string, Record<string, boolean>>>({})
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null)
  const [pickerMessageId, setPickerMessageId] = useState<string | null>(null)
  const [modMessageId, setModMessageId] = useState<string | null>(null)
  const [modBusy, setModBusy] = useState(false)

  const canModerateMessages = server ? hasPermission(server, me.id, 'manage_messages', me.isHeadAdmin) : false
  const canPinMessages = server ? hasPermission(server, me.id, 'pin_messages', me.isHeadAdmin) : false
  const canTimeoutMembers = server ? hasPermission(server, me.id, 'moderate_members', me.isHeadAdmin) : false
  const canBanMembers = server ? hasPermission(server, me.id, 'ban_members', me.isHeadAdmin) : false
  const isAdminOrOwner = server
    ? Boolean(me.isHeadAdmin) || me.id === server.ownerId || hasPermission(server, me.id, 'administrator', me.isHeadAdmin)
    : Boolean(me.isHeadAdmin)

  const pinnedMessages = usePinnedMessages(isChannel ? conversation : null)

  // @ autocomplete yalnızca bulunulan sunucunun üyelerini önerir; başka
  // sunuculardaki kişiler bu listede görünmez.
  const mentionCandidates = useMemo(() => {
    if (!isChannel || !server) return []
    return server.members
      .map((id) => users[id])
      .filter((u): u is UserProfile => !!u && u.id !== me.id)
  }, [isChannel, server, users, me.id])

  const mentionHandles = useMemo(() => {
    const handles = isChannel
      ? (server?.members ?? []).map((id) => users[id]?.handle)
      : Object.values(users).map((u) => u.handle)
    return new Set(handles.filter((h): h is string => !!h).map((h) => h.toLowerCase()))
  }, [isChannel, server?.members, users])

  useEffect(() => {
    atBottomRef.current = true
    setAtBottom(true)
  }, [conversationKey])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = () => {
      const next = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      atBottomRef.current = next
      setAtBottom(next)
      const rows = listRef.current
      if (next && rows.length > 0) markConversationRead(conversationRef.current, rows[rows.length - 1].ts)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [conversationKey, markConversationRead])

  useEffect(() => {
    if (atBottomRef.current) endRef.current?.scrollIntoView({ block: 'end' })
  }, [list.length, conversationKey, pinnedOpen])

  useEffect(() => {
    return () => {
      if (highlightTimer.current) window.clearTimeout(highlightTimer.current)
    }
  }, [])

  const lastMessageTs = list.length > 0 ? list[list.length - 1].ts : 0
  useEffect(() => {
    if (!loaded || !lastMessageTs) return
    if (atBottomRef.current) markConversationRead(conversationRef.current, lastMessageTs)
  }, [loaded, lastMessageTs, conversationKey, markConversationRead])

  const jumpToMessage = (messageId: string) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`)
    if (!el) {
      setActionNotice({
        type: 'info',
        text: 'Bu mesaj, yüklenen sohbet geçmişinin dışında olduğu için listede açılamıyor.',
      })
      return
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setHighlightId(messageId)
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => setHighlightId(null), 2400)
  }

  const handleTogglePin = useCallback(
    (message: Message) => {
      if (!isChannel) return
      setActionNotice(null)
      togglePin(conversation, message.id, !message.pinned).catch((err) => {
        setActionNotice({ type: 'error', text: `Sabitleme hatası: ${authErrorMessage(err)}` })
      })
    },
    [conversation, isChannel, togglePin],
  )

  const collectMentions = (text: string): string[] => {
    if (!isChannel || !server) return []
    const handleToId = new Map<string, string>()
    for (const id of server.members) {
      const handle = users[id]?.handle?.toLowerCase()
      if (handle) handleToId.set(handle, id)
    }
    const found = new Set<string>()
    for (const match of text.matchAll(MENTION_SCAN)) {
      const uid = handleToId.get(match[1].toLowerCase())
      if (uid && uid !== me.id) found.add(uid)
    }
    return [...found]
  }

  useEffect(() => {
    setPendingReactions((prev) => {
      const prevMsgIds = Object.keys(prev)
      if (prevMsgIds.length === 0) return prev
      const byId = new Map(list.map((m) => [m.id, m]))
      let changed = false
      const next: Record<string, Record<string, boolean>> = {}
      for (const msgId of prevMsgIds) {
        const msg = byId.get(msgId)
        if (!msg) {
          changed = true
          continue
        }
        const entries = prev[msgId]
        const remaining: Record<string, boolean> = {}
        for (const [emoji, target] of Object.entries(entries)) {
          const serverHas = msg.reactions?.[emoji]?.includes(me.id) ?? false
          if (serverHas !== target) {
            remaining[emoji] = target
          } else {
            changed = true
          }
        }
        if (Object.keys(remaining).length > 0) {
          next[msgId] = remaining
        } else if (Object.keys(entries).length > 0) {
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [list, me.id])

  useEffect(() => {
    if (!activeMessageId && !pickerMessageId && !modMessageId) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (target.closest('[data-message-row], [data-reaction-picker], [data-action-toolbar], [data-mod-popover]')) return
      setActiveMessageId(null)
      setPickerMessageId(null)
      setModMessageId(null)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMessageId(null)
        setPickerMessageId(null)
        setModMessageId(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [activeMessageId, pickerMessageId, modMessageId])

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string, hasReacted: boolean) => {
      const targetReacted = !hasReacted
      setActionNotice(null)
      setPendingReactions((prev) => ({
        ...prev,
        [messageId]: { ...(prev[messageId] ?? {}), [emoji]: targetReacted },
      }))

      toggleReaction(conversation, messageId, emoji, hasReacted).catch((err) => {
        setPendingReactions((prev) => {
          const msgPending = prev[messageId]
          if (!msgPending || !(emoji in msgPending)) return prev
          const copy = { ...msgPending }
          delete copy[emoji]
          const next = { ...prev }
          if (Object.keys(copy).length > 0) next[messageId] = copy
          else delete next[messageId]
          return next
        })
        setActionNotice({ type: 'error', text: `Tepki hatası: ${authErrorMessage(err)}` })
      })
    },
    [conversation, toggleReaction],
  )

  const handleTimeoutAuthor = useCallback(
    async (targetUid: string, durationMs: number | null) => {
      if (!server) return
      setModBusy(true)
      setActionNotice(null)
      try {
        await setMemberTimeout(server.id, targetUid, durationMs)
        const targetName = users[targetUid]?.name ?? 'Kullanıcı'
        setModMessageId(null)
        setActionNotice({
          type: 'info',
          text: durationMs ? `${targetName} geçici olarak susturuldu.` : `${targetName} kullanıcısının susturması kaldırıldı.`,
        })
      } catch (err) {
        setActionNotice({ type: 'error', text: authErrorMessage(err) })
      } finally {
        setModBusy(false)
      }
    },
    [server, setMemberTimeout, users],
  )

  const handleBanAuthor = useCallback(
    async (targetUid: string) => {
      if (!server) return
      const targetName = users[targetUid]?.name ?? 'Kullanıcı'
      if (!window.confirm(`${targetName} adlı üyeyi sunucudan kalıcı olarak yasaklamak istediğine emin misin?`)) return
      const rawReason = window.prompt(
        isAdminOrOwner
          ? 'Yasaklama sebebi (isteğe bağlı):'
          : 'Yasaklama sebebi (zorunlu):',
      )
      if (rawReason === null) return
      const trimmedReason = rawReason.trim()
      if (!isAdminOrOwner && !trimmedReason) {
        setActionNotice({ type: 'error', text: 'Yasaklama sebebi zorunludur.' })
        return
      }
      const reason = trimmedReason || 'Sebep belirtilmedi'
      setModBusy(true)
      setActionNotice(null)
      try {
        await banMember(server.id, targetUid, reason)
        setModMessageId(null)
        setActionNotice({ type: 'info', text: `${targetName} sunucudan yasaklandı.` })
      } catch (err) {
        setActionNotice({ type: 'error', text: authErrorMessage(err) })
      } finally {
        setModBusy(false)
      }
    },
    [server, banMember, users, isAdminOrOwner],
  )

  const handleUnbanAuthor = useCallback(
    async (targetUid: string) => {
      if (!server) return
      const targetName = users[targetUid]?.name ?? 'Kullanıcı'
      if (!unbanMember) {
        setActionNotice({ type: 'error', text: 'Yasağı kaldırma fonksiyonu store üzerinde tanımlı değil.' })
        return
      }
      setModBusy(true)
      setActionNotice(null)
      try {
        await unbanMember(server.id, targetUid)
        setModMessageId(null)
        setActionNotice({ type: 'info', text: `${targetName} kullanıcısının sunucu yasağı kaldırıldı.` })
      } catch (err) {
        setActionNotice({ type: 'error', text: authErrorMessage(err) })
      } finally {
        setModBusy(false)
      }
    },
    [server, unbanMember, users],
  )

  const Icon = isChannel ? Hash : AtSign

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onClick={() => {
        if (activeMessageId || pickerMessageId || modMessageId) {
          setActiveMessageId(null)
          setPickerMessageId(null)
          setModMessageId(null)
        }
      }}
    >
      {actionNotice && (
        <div
          role={actionNotice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between px-4 py-1.5 text-xs ${
            actionNotice.type === 'error' ? 'bg-dnd/15 text-dnd' : 'bg-primary/15 text-foreground'
          }`}
        >
          <span>{actionNotice.text}</span>
          <button type="button" onClick={() => setActionNotice(null)} className="font-semibold underline">
            Kapat
          </button>
        </div>
      )}
      {isChannel && pinnedMessages.length > 0 && (
        <div className="shrink-0 border-b border-border bg-panel/50 px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={() => setPinnedOpen((open) => !open)}
            aria-expanded={pinnedOpen}
            className="flex w-full cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left font-semibold text-muted-foreground hover:text-foreground"
          >
            <Pin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>Sabitlenen mesajlar</span>
            <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold leading-none text-primary">
              {pinnedMessages.length}
            </span>
            <ChevronDown
              className={`ml-auto size-3.5 transition-transform ${pinnedOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          {pinnedOpen && (
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
              {pinnedMessages.map((msg) => (
                <li key={msg.id}>
                  <button
                    type="button"
                    onClick={() => jumpToMessage(msg.id)}
                    className="flex w-full cursor-pointer items-baseline gap-2 rounded px-1 py-1 text-left hover:bg-accent/60"
                  >
                    <span className="shrink-0 font-semibold" style={{ color: users[msg.authorId]?.color }}>
                      {users[msg.authorId]?.name ?? 'Kullanıcı'}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{msg.content}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{timeFmt.format(msg.ts)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto"
        role="log"
        aria-live="polite"
        aria-label={`${title} mesajları`}
      >
        <div className="flex min-h-full flex-col justify-end pb-4">
          <div className="px-4 pb-2 pt-10">
            <span className="mb-3 flex size-16 items-center justify-center rounded-full bg-accent">
              <Icon className="size-9" aria-hidden="true" />
            </span>
            <h2 className="text-balance text-3xl font-bold">{isChannel ? `#${title} kanalına hoş geldin!` : title}</h2>
            <p className="mt-1 text-muted-foreground">
              {isChannel ? `Bu, #${title} kanalının başlangıcı.` : `${title} ile olan özel mesaj geçmişinin başlangıcı.`}
            </p>
          </div>
          {!loaded && (
            <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Mesajlar yükleniyor
            </p>
          )}
          <ul>
            {list.map((msg, i) => {
              const prev = list[i - 1]
              const grouped = !!prev && prev.authorId === msg.authorId && msg.ts - prev.ts < GROUP_WINDOW
              const effectiveReactions = applyPendingReactions(msg.reactions, pendingReactions[msg.id], me.id)
              const isRowActive = activeMessageId === msg.id
              const isRowPickerOpen = pickerMessageId === msg.id
              const isRowModOpen = modMessageId === msg.id
              const isAuthorOwner = !!server && msg.authorId === server.ownerId
              const isServerBanned = isChannel && bannedSet.has(msg.authorId)
              const isAuthorSelf = msg.authorId === me.id
              const canTimeoutAuthor = isChannel && canTimeoutMembers && !isAuthorOwner && !isAuthorSelf
              const canBanAuthor = isChannel && canBanMembers && !isAuthorOwner && !isAuthorSelf
              const canModerateAuthor = canTimeoutAuthor || canBanAuthor
              const authorMutedUntil = isChannel ? (server?.timeouts?.[msg.authorId] ?? 0) : 0
              const isAuthorMuted = authorMutedUntil > now

              return (
                <MessageRow
                  key={msg.id}
                  message={msg}
                  reactions={effectiveReactions}
                  emojiMap={emojiMap}
                  serverEmojis={isChannel ? serverEmojis : []}
                  users={users}
                  author={users[msg.authorId]}
                  replyAuthor={msg.replyTo ? users[msg.replyTo.authorId] : undefined}
                  topRole={getTopRole(server, msg.authorId)}
                  serverId={server?.id}
                  isOwner={isAuthorOwner}
                  isServerBanned={isServerBanned}
                  isMuted={isAuthorMuted}
                  mutedUntil={authorMutedUntil}
                  now={now}
                  ownerNameColor={OWNER_BADGE_HEX[ownerBadgeConfig.color]}
                  myId={me.id}
                  grouped={grouped}
                  compact={prefs.messageDensity === 'compact'}
                  canDelete={
                    isChannel ? msg.authorId === me.id || canModerateMessages : msg.authorId === me.id && i === list.length - 1
                  }
                  canPin={isChannel && canPinMessages}
                  isPinned={!!msg.pinned}
                  highlighted={highlightId === msg.id}
                  mentionHandles={mentionHandles}
                  canModerateAuthor={canModerateAuthor}
                  canTimeoutAuthor={canTimeoutAuthor}
                  canBanAuthor={canBanAuthor}
                  modBusy={modBusy}
                  isModOpen={isRowModOpen}
                  isActive={isRowActive}
                  isPickerOpen={isRowPickerOpen}
                  onToggleMod={() => {
                    setPickerMessageId(null)
                    setActiveMessageId(null)
                    setModMessageId((cur) => (cur === msg.id ? null : msg.id))
                  }}
                  onCloseMod={() => setModMessageId(null)}
                  onTimeoutAuthor={(durationMs) => void handleTimeoutAuthor(msg.authorId, durationMs)}
                  onBanAuthor={() => void handleBanAuthor(msg.authorId)}
                  onUnbanAuthor={() => void handleUnbanAuthor(msg.authorId)}
                  onToggleActive={() => {
                    setPickerMessageId(null)
                    setModMessageId(null)
                    setActiveMessageId((cur) => (cur === msg.id ? null : msg.id))
                  }}
                  onTogglePicker={() => {
                    setActiveMessageId(msg.id)
                    setModMessageId(null)
                    setPickerMessageId((cur) => (cur === msg.id ? null : msg.id))
                  }}
                  onCloseActions={() => {
                    setPickerMessageId(null)
                    setActiveMessageId(null)
                  }}
                  onReply={() =>
                    setReplyTarget({
                      id: msg.id,
                      authorId: msg.authorId,
                      content: msg.content.slice(0, 140),
                    })
                  }
                  onToggleReaction={(emoji, hasReacted) => handleToggleReaction(msg.id, emoji, hasReacted)}
                  onDelete={() => {
                    deleteMessage(conversation, msg.id).catch(() => {})
                  }}
                  onTogglePin={() => handleTogglePin(msg)}
                />
              )
            })}
          </ul>
          <div ref={endRef} />
        </div>
      </div>
      {!atBottom && (
        <button
          type="button"
          onClick={() => {
            atBottomRef.current = true
            setAtBottom(true)
            endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
            const rows = listRef.current
            if (rows.length > 0) markConversationRead(conversationRef.current, rows[rows.length - 1].ts)
          }}
          title="En aşağı in"
          className="absolute bottom-28 right-5 z-20 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-rail px-3 py-1.5 text-xs font-semibold shadow-lg hover:bg-accent"
        >
          <ArrowDown className="size-3.5" aria-hidden="true" />
          En aşağı in
        </button>
      )}
      <Composer
        placeholder={isChannel ? `#${title} kanalına mesaj gönder` : `@${title} kullanıcısına mesaj gönder`}
        enterToSend={prefs.enterToSend}
        replyTarget={replyTarget}
        replyAuthorName={replyTarget ? users[replyTarget.authorId]?.name : undefined}
        disabled={isTimedOut}
        disabledNotice={timeoutNotice}
        mentionCandidates={mentionCandidates}
        onCancelReply={() => setReplyTarget(null)}
        onSend={async (text) => {
          const currentReply = replyTarget ?? undefined
          setReplyTarget(null)
          await sendMessage(conversation, text, currentReply, collectMentions(text))
        }}
      />
    </div>
  )
}