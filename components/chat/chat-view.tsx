'use client'

import { useEffect, useRef, useState } from 'react'
import { AtSign, Hash, Loader2, SendHorizontal, Trash2 } from 'lucide-react'
import type { Message, Role, UserProfile } from '@/lib/types'
import { useUserSettings } from '@/lib/settings'
import { getTopRole, hasPermission } from '@/lib/permissions'
import { authErrorMessage } from '@/components/auth/auth-provider'
import { useChat, useMessages, useUsers, type Conversation } from './store'
import { UserAvatar } from './user-avatar'

const timeFmt = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' })
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })

const GROUP_WINDOW = 5 * 60_000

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

function MessageRow({
  message,
  author,
  topRole,
  grouped,
  compact,
  canDelete,
  onDelete,
}: {
  message: Message
  author?: UserProfile
  topRole?: Role
  grouped: boolean
  compact: boolean
  canDelete: boolean
  onDelete: () => void
}) {
  const displayColor = topRole?.color ?? author?.color

  // Silme her zaman bir onay adımından geçer: yanlışlıkla tıklamayla mesaj kalıcı olarak kaybolmaz.
  const confirmAndDelete = () => {
    if (window.confirm('Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.')) onDelete()
  }

  if (compact) {
    return (
      <li className="group relative flex items-baseline gap-2 px-4 py-0.5 hover:bg-foreground/[0.03]">
        <time
          dateTime={new Date(message.ts).toISOString()}
          className="w-11 shrink-0 text-[11px] text-muted-foreground"
        >
          {timeFmt.format(message.ts)}
        </time>
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
          <span className="mr-1.5 font-semibold" style={{ color: displayColor }}>
            {author?.name ?? '...'}:
          </span>
          {message.content}
        </p>
        {canDelete && (
          <button
            type="button"
            onClick={confirmAndDelete}
            aria-label="Mesajı sil"
            className="absolute -top-2 right-4 rounded-md border border-border bg-panel p-1 text-muted-foreground opacity-0 transition-opacity hover:text-dnd focus-visible:opacity-100 group-hover:opacity-100"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </li>
    )
  }

  return (
    <li className={`group relative flex gap-4 px-4 hover:bg-foreground/[0.03] ${grouped ? 'py-0.5' : 'mt-4 py-0.5'}`}>
      <div className="w-10 shrink-0">
        {grouped ? (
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
        {!grouped && (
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
      </div>
      {canDelete && (
        <button
          type="button"
          onClick={confirmAndDelete}
          aria-label="Mesajı sil"
          className="absolute -top-3 right-4 rounded-md border border-border bg-panel p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-dnd focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

function Composer({
  placeholder,
  enterToSend,
  onSend,
}: {
  placeholder: string
  enterToSend: boolean
  onSend: (text: string) => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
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
      <div className="flex items-end gap-2 rounded-lg bg-input px-3 py-2">
        <label htmlFor="composer" className="sr-only">
          {placeholder}
        </label>
        <textarea
          id="composer"
          rows={1}
          value={value}
          maxLength={2000}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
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
  const { me, servers, sendMessage, deleteMessage } = useChat()
  const { prefs } = useUserSettings()
  const { list, loaded } = useMessages(conversation)
  const users = useUsers(list.map((m) => m.authorId))
  const endRef = useRef<HTMLDivElement>(null)
  const isChannel = conversation.kind === 'channel'
  const server = isChannel ? servers.find((s) => s.id === conversation.serverId) : undefined
  const canModerate = server ? hasPermission(server, me.id, 'manage_messages') : false

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [list.length])

  const Icon = isChannel ? Hash : AtSign

  return (
    <div className="flex min-h-0 flex-1 flex-col">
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
                  topRole={getTopRole(server, msg.authorId)}
                  grouped={grouped}
                  compact={prefs.messageDensity === 'compact'}
                  canDelete={msg.authorId === me.id || canModerate}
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
        onSend={(text) => sendMessage(conversation, text)}
      />
    </div>
  )
}
