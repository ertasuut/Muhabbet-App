'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AtSign, CornerUpLeft, Hash, Loader2, Search, SendHorizontal, SmilePlus, Trash2, X } from 'lucide-react'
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
import { useChat, useMessages, useServerEmojis, useUsers, type Conversation } from './store'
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
  ownerNameColor,
  myId,
  grouped,
  compact,
  canDelete,
  isActive,
  isPickerOpen,
  onToggleActive,
  onTogglePicker,
  onCloseActions,
  onReply,
  onToggleReaction,
  onDelete,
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
  ownerNameColor?: string
  myId: string
  grouped: boolean
  compact: boolean
  canDelete: boolean
  isActive: boolean
  isPickerOpen: boolean
  onToggleActive: () => void
  onTogglePicker: (openBelow: boolean) => void
  onCloseActions: () => void
  onReply: () => void
  onToggleReaction: (emoji: string, hasReacted: boolean) => void
  onDelete: () => void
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
    if (window.confirm('Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.')) onDelete()
  }

  const pickEmoji = (emoji: string) => {
    const reacted = reactions?.[emoji]?.includes(myId) ?? false
    onCloseActions()
    onToggleReaction(emoji, reacted)
  }

  const handleRowClick = (e: React.MouseEvent<HTMLLIElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, textarea, [data-reaction-picker], [data-action-toolbar]')) return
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
        onClick={handleRowClick}
        className={`group relative flex flex-col px-4 py-0.5 hover-fine:hover:bg-foreground/[0.03] ${
          isActive ? 'bg-foreground/[0.04]' : ''
        }`}
      >
        {message.replyTo && (
          <div className="pl-13">
            <ReplySnippet replyTo={message.replyTo} replyAuthor={replyAuthor} />
          </div>
        )}
        <div className="flex items-baseline gap-2">
          <time
            dateTime={new Date(message.ts).toISOString()}
            className="w-11 shrink-0 text-[11px] text-muted-foreground"
          >
            {timeFmt.format(message.ts)}
          </time>
          <div className="min-w-0 flex-1">
            <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
              <span className="mr-1.5 inline-flex items-center gap-1 font-semibold" style={{ color: displayColor }}>
                {author?.name ?? '...'}
                {author?.isHeadAdmin && <HeadAdminBadge compact />}
                {isOwner && serverId && <OwnerBadge serverId={serverId} compact />}
                :
              </span>
              {message.content}
            </p>
            <ReactionBar reactions={reactions} emojiMap={emojiMap} users={users} myId={myId} onToggle={onToggleReaction} />
          </div>
        </div>
        {actionToolbar}
      </li>
    )
  }

  return (
    <li
      ref={rowRef}
      data-message-row=""
      onClick={handleRowClick}
      className={`group relative flex gap-4 px-4 hover-fine:hover:bg-foreground/[0.03] ${
        isActive ? 'bg-foreground/[0.04]' : ''
      } ${grouped && !message.replyTo ? 'py-0.5' : 'mt-4 py-0.5'}`}
    >
      <div className="w-10 shrink-0">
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
      </div>
      <div className="min-w-0 flex-1">
        {message.replyTo && <ReplySnippet replyTo={message.replyTo} replyAuthor={replyAuthor} />}
        {(!grouped || !!message.replyTo) && (
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold" style={{ color: displayColor }}>
              {author?.name ?? '...'}
            </span>
            {author?.isHeadAdmin && <HeadAdminBadge compact />}
            {isOwner && serverId && <OwnerBadge serverId={serverId} compact />}
            {topRole && !isDuplicateOwnerRole && <RoleBadge role={topRole} />}
            <time dateTime={new Date(message.ts).toISOString()} className="text-xs text-muted-foreground">
              {dateFmt.format(message.ts)} {timeFmt.format(message.ts)}
            </time>
          </p>
        )}
        <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/90">{message.content}</p>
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
  onCancelReply,
  onSend,
}: {
  placeholder: string
  enterToSend: boolean
  replyTarget: MessageReplyRef | null
  replyAuthorName?: string
  onCancelReply: () => void
  onSend: (text: string) => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (replyTarget) textareaRef.current?.focus()
  }, [replyTarget])

  const submit = () => {
    const text = value
    if (!text.trim()) return
    setValue('')
    setError(null)
    onSend(text).catch((err) => {
      setValue(text)
      setError(authErrorMessage(err))
    })
  }
  return (
    <form
      className="px-4 pb-5 pt-1"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {error && (
        <p role="alert" className="mb-2 text-sm text-dnd">
          {error}
        </p>
      )}
      {replyTarget && (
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
      <div
        className={`flex items-end gap-2 bg-input px-3 py-2 ${
          replyTarget ? 'rounded-b-lg border-x border-b border-border' : 'rounded-lg'
        }`}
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
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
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
          placeholder={placeholder}
          className="max-h-40 min-h-8 flex-1 resize-none bg-transparent px-1 py-1 leading-relaxed outline-none placeholder:text-muted-foreground field-sizing-content"
        />
        <button
          type="submit"
          aria-label="Gönder"
          disabled={!value.trim()}
          className="rounded-md bg-primary p-1.5 text-primary-foreground transition-opacity disabled:opacity-40"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
        </button>
      </div>
    </form>
  )
}

export function ChatView({ conversation, title }: { conversation: Conversation; title: string }) {
  const { me, servers, sendMessage, toggleReaction, deleteMessage } = useChat()
  const { prefs } = useUserSettings()
  const { list, loaded } = useMessages(conversation)
  const isChannel = conversation.kind === 'channel'
  const server = isChannel ? servers.find((s) => s.id === conversation.serverId) : undefined
  const ownerBadgeConfig = useOwnerBadgeConfig(server?.id)
  const serverEmojis = useServerEmojis(isChannel ? conversation.serverId : undefined)
  const emojiMap = useMemo(() => new Map(serverEmojis.map((e) => [e.id, e])), [serverEmojis])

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
  const users = useUsers(userIds)

  const endRef = useRef<HTMLDivElement>(null)
  const [replyTarget, setReplyTarget] = useState<MessageReplyRef | null>(null)
  const [reactionError, setReactionError] = useState<string | null>(null)
  const [pendingReactions, setPendingReactions] = useState<Record<string, Record<string, boolean>>>({})
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null)
  const [pickerMessageId, setPickerMessageId] = useState<string | null>(null)
  const canModerate = server ? hasPermission(server, me.id, 'manage_messages', me.isHeadAdmin) : false

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [list.length])

  // Reconcile optimistic reaction overrides once Firestore snapshot matches the target state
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

  // Close mobile message action toolbar & emoji picker when tapping outside
  useEffect(() => {
    if (!activeMessageId && !pickerMessageId) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (target.closest('[data-message-row], [data-reaction-picker], [data-action-toolbar]')) return
      setActiveMessageId(null)
      setPickerMessageId(null)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMessageId(null)
        setPickerMessageId(null)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [activeMessageId, pickerMessageId])

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string, hasReacted: boolean) => {
      const targetReacted = !hasReacted
      setReactionError(null)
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
        setReactionError(`Tepki hatası: ${authErrorMessage(err)}`)
      })
    },
    [conversation, toggleReaction],
  )

  const Icon = isChannel ? Hash : AtSign

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onClick={() => {
        if (activeMessageId || pickerMessageId) {
          setActiveMessageId(null)
          setPickerMessageId(null)
        }
      }}
    >
      {reactionError && (
        <div role="alert" className="flex items-center justify-between bg-dnd/15 px-4 py-1.5 text-xs text-dnd">
          <span>{reactionError}</span>
          <button type="button" onClick={() => setReactionError(null)} className="font-semibold underline">
            Kapat
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto" role="log" aria-live="polite" aria-label={`${title} mesajları`}>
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
                  isOwner={!!server && msg.authorId === server.ownerId}
                  ownerNameColor={OWNER_BADGE_HEX[ownerBadgeConfig.color]}
                  myId={me.id}
                  grouped={grouped}
                  compact={prefs.messageDensity === 'compact'}
                  canDelete={msg.authorId === me.id || canModerate}
                  isActive={isRowActive}
                  isPickerOpen={isRowPickerOpen}
                  onToggleActive={() => {
                    setPickerMessageId(null)
                    setActiveMessageId((cur) => (cur === msg.id ? null : msg.id))
                  }}
                  onTogglePicker={() => {
                    setActiveMessageId(msg.id)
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
                />
              )
            })}
          </ul>
          <div ref={endRef} />
        </div>
      </div>
      <Composer
        placeholder={isChannel ? `#${title} kanalına mesaj gönder` : `@${title} kullanıcısına mesaj gönder`}
        enterToSend={prefs.enterToSend}
        replyTarget={replyTarget}
        replyAuthorName={replyTarget ? users[replyTarget.authorId]?.name : undefined}
        onCancelReply={() => setReplyTarget(null)}
        onSend={async (text) => {
          const currentReply = replyTarget ?? undefined
          setReplyTarget(null)
          await sendMessage(conversation, text, currentReply)
        }}
      />
    </div>
  )
}