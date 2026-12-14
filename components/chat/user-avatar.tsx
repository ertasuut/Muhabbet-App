'use client'

import type { KeyboardEvent, MouseEvent } from 'react'
import { cn } from '@/lib/utils'
import { effectiveStatus, statusLabel, type UserProfile } from '@/lib/types'
import { useUserProfileCard } from './user-profile-context'
import { usePresenceNow } from './presence'

const statusColor = {
  online: 'bg-online',
  idle: 'bg-idle',
  dnd: 'bg-dnd',
  offline: 'bg-offline',
} as const

export function UserAvatar({
  user,
  size = 'md',
  showStatus = true,
  ringClass = 'ring-sidebar',
  interactive = true,
}: {
  user?: UserProfile
  size?: 'sm' | 'md' | 'lg' | 'xl'
  showStatus?: boolean
  ringClass?: string
  /** false: tıklanınca profil kartı açılmaz (ör. kartın kendi avatarı veya yükleme katmanı). */
  interactive?: boolean
}) {
  const profileCard = useUserProfileCard()
  const now = usePresenceNow()
  const clickable = !!user && !!profileCard && interactive
  const dims = {
    sm: 'size-8 text-xs',
    md: 'size-10 text-sm',
    lg: 'size-12 text-base',
    xl: 'size-20 text-2xl',
  }[size]
  const dot = size === 'xl' ? 'size-5 ring-4' : 'size-3.5 ring-[3px]'
  const status = effectiveStatus(user, now)

  const openProfile = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    if (!user || !profileCard) return
    e.preventDefault()
    e.stopPropagation()
    profileCard.openProfile(user)
  }

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 rounded-full',
        clickable && 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
      )}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-label={clickable ? `${user?.name} profilini aç` : undefined}
      onClick={clickable ? openProfile : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') openProfile(e)
            }
          : undefined
      }
    >
      {user?.avatarUrl ? (
        <img src={user.avatarUrl} alt="" className={cn('rounded-full object-cover', dims)} />
      ) : (
        <span
          className={cn('flex items-center justify-center rounded-full font-semibold text-white', dims, !user && 'bg-muted')}
          style={user ? { backgroundColor: user.color } : undefined}
          aria-hidden="true"
        >
          {user ? user.name.charAt(0).toLocaleUpperCase('tr-TR') : ''}
        </span>
      )}
      {showStatus && (
        <span
          className={cn('absolute -bottom-0.5 -right-0.5 rounded-full', dot, ringClass, statusColor[status])}
          role="img"
          aria-label={statusLabel[status]}
        />
      )}
    </span>
  )
}
