'use client'

import { useEffect, useRef, useState } from 'react'
import { AtSign, CornerUpLeft, Hash, Loader2, SendHorizontal, SmilePlus, Trash2, X } from 'lucide-react'
import type { Message, MessageReplyRef, Role, UserProfile } from '@/lib/types'
import { useUserSettings } from '@/lib/settings'
import { getTopRole, hasPermission } from '@/lib/permissions'
import { authErrorMessage } from '@/components/auth/auth-provider'
import { useChat, useMessages, useUsers, type Conversation } from './store'
import { UserAvatar } from './user-avatar'

const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' })
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })

const GROUP_WINDOW = 5 * 60_000
const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥']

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
  myId,
  onToggle,
}: {
  reactions?: Record<string, string[]>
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
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onToggle(emoji, reacted)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs transition-colors ${
              reacted
                ? 'border-primary/50 bg-primary/15 text-foreground'
                : 'border-border bg-panel/70 text-muted-foreground hover:border-foreground/30 hover:text-foreground'
            }`}
          >
            <span>{emoji}</span>
            <span className="text-[11px] font-semibold">{list.length}</span>
          </button>
        )
      })}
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
  author,
  replyAuthor,
  topRole,
  myId,
  grouped,
  compact,
  canDelete,
  onReply,
  onToggleReaction,
  onDelete,
}: {
  message: Message
  author?: UserProfile
  replyAuthor?: UserProfile
  topRole?: Role
  myId: string
  grouped: boolean
  compact: boolean
  canDelete: boolean
  onReply: () => void
  onToggleReaction: (emoji: string, hasReacted: boolean) => void
  onDelete: () => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const displayColor = topRole?.color ?? author?.color

  const confirmAndDelete = () => {
    if (window.confirm('Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.')) onDelete()
  }

  const pickEmoji = (emoji: string) => {
    const reacted = message.reactions?.[emoji]?.includes(myId) ?? false
    setPickerOpen(false)
    onToggleReaction(emoji, reacted)
  }

  const actionToolbar = (
    <div
      className={`absolute -top-3 right-4 z-30 flex items-center gap-0.5 rounded-md border border-border bg-panel p-0.5 shadow-md transition-opacity ${
        pickerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100'
      }`}
    >
      {pickerOpen && (
        <div className="flex items-center gap-0.5 border-r border-border pr-1">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
                pickEmoji(emoji)
              }}
              className="cursor-pointer rounded px-1.5 py-0.5 text-sm hover:bg-accent"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setPickerOpen((v) => !v)
        }}
        aria-label="Tepki ekle"
        title="Tepki ekle"
        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <SmilePlus className="size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onReply}
        aria-label="Yanıtla"
        title="Yanıtla"
        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <CornerUpLeft className="size-3.5" aria-hidden="true" />
      </button>
      {canDelete && (
        <button
          type="button"
          onClick={confirmAndDelete}
          aria-label="Mesajı sil"
          title="Mesajı sil"
          className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-dnd"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )

  if (compact) {
    return (
      <li className="group relative flex flex-col px-4 py-0.5 hover:bg-foreground/[0.03]">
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
              <span className="mr-1.5 font-semibold" style={{ color: displayColor }}>
                {author?.name ?? '...'}:
              </span>
              {message.content}
            </p>
            <ReactionBar reactions={message.reactions} myId={myId} onToggle={onToggleReaction} />
          </div>
        </div>
        {actionToolbar}
      </li>
    )
  }

  return (
    <li
      className={`group relative flex gap-4 px-4 hover:bg-foreground/[0.03] ${
        grouped && !message.replyTo ? 'py-0.5' : 'mt-4 py-0.5'
      }`}
    >
      <div className="w-10 shrink-0">
        {grouped && !message.replyTo ? (
          <time
            dateTime={new Date(message.ts).toISOString()}
            className="hidden pt-1 text-[11px] text-muted-foreground group-hover:block"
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
          <p className="flex flex-wrap items-baseline gap-2">
            <span className="font-semibold" style={{ color: displayColor }}>
              {author?.name ?? '...'}
            </span>
            {topRole && <RoleBadge role={topRole} />}
            <time dateTime={new Date(message.ts).toISOString()} className="text-xs text-muted-foreground">
              {dateFmt.format(message.ts)} {timeFmt.format(message.ts)}
            </time>
          </p>
        )}
        <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground/90">{message.content}</p>
        <ReactionBar reactions={message.reactions} myId={myId} onToggle={onToggleReaction} />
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
  const userIds = list.flatMap((m) => (m.replyTo ? [m.authorId, m.replyTo.authorId] : [m.authorId]))
  const users = useUsers(userIds)
  const endRef = useRef<HTMLDivElement>(null)
  const [replyTarget, setReplyTarget] = useState<MessageReplyRef | null>(null)
  const [reactionStatus, setReactionStatus] = useState<string | null>(null)
  const isChannel = conversation.kind === 'channel'
  const server = isChannel ? servers.find((s) => s.id === conversation.serverId) : undefined
  const canModerate = server ? hasPermission(server, me.id, 'manage_messages') : false

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [list.length])

  const Icon = isChannel ? Hash : AtSign

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {reactionStatus && (
        <div role="alert" className="flex items-center justify-between bg-dnd/15 px-4 py-1.5 text-xs text-dnd">
          <span>{reactionStatus}</span>
          <button type="button" onClick={() => setReactionStatus(null)} className="font-semibold underline">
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
              return (
                <MessageRow
                  key={msg.id}
                  message={msg}
                  author={users[msg.authorId]}
                  replyAuthor={msg.replyTo ? users[msg.replyTo.authorId] : undefined}
                  topRole={getTopRole(server, msg.authorId)}
                  myId={me.id}
                  grouped={grouped}
                  compact={prefs.messageDensity === 'compact'}
                  canDelete={msg.authorId === me.id || canModerate}
                  onReply={() =>
                    setReplyTarget({
                      id: msg.id,
                      authorId: msg.authorId,
                      content: msg.content.slice(0, 140),
                    })
                  }
                  onToggleReaction={(emoji, hasReacted) => {
                    setReactionStatus(`${emoji} gönderiliyor...`)
                    toggleReaction(conversation, msg.id, emoji, hasReacted)
                      .then(() => setReactionStatus(null))
                      .catch((err) => {
                        setReactionStatus(`Tepki hatası: ${authErrorMessage(err)}`)
                      })
                  }}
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