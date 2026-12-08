'use client'

import { useEffect, useState } from 'react'
import { Crown, Flame, ShieldAlert, Sparkles, Star, Zap } from 'lucide-react'
import { doc, onSnapshot } from 'firebase/firestore'
import { cn } from '@/lib/utils'
import { firebaseConfigured, getDb } from '@/lib/firebase'

export type HeadAdminBadgeIcon = 'shield' | 'crown' | 'flame' | 'star' | 'zap' | 'sparkles' | 'none'
export type HeadAdminBadgeColor = 'red' | 'amber' | 'emerald' | 'violet' | 'sky'

export type HeadAdminBadgeConfig = {
  label: string
  icon: HeadAdminBadgeIcon
  color: HeadAdminBadgeColor
}

export const DEFAULT_HEAD_ADMIN_BADGE: HeadAdminBadgeConfig = {
  label: 'Head Admin',
  icon: 'shield',
  color: 'red',
}

const colorClasses: Record<HeadAdminBadgeColor, string> = {
  red: 'border-dnd/40 bg-dnd/15 text-dnd',
  amber: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
  emerald: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
  violet: 'border-violet-500/40 bg-violet-500/15 text-violet-400',
  sky: 'border-sky-500/40 bg-sky-500/15 text-sky-400',
}

function BadgeIcon({ icon, className }: { icon: HeadAdminBadgeIcon; className?: string }) {
  switch (icon) {
    case 'crown':
      return <Crown className={className} aria-hidden="true" />
    case 'flame':
      return <Flame className={className} aria-hidden="true" />
    case 'star':
      return <Star className={className} aria-hidden="true" />
    case 'zap':
      return <Zap className={className} aria-hidden="true" />
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />
    case 'none':
      return null
    case 'shield':
    default:
      return <ShieldAlert className={className} aria-hidden="true" />
  }
}

export function useHeadAdminBadgeConfig(): HeadAdminBadgeConfig {
  const [config, setConfig] = useState<HeadAdminBadgeConfig>(DEFAULT_HEAD_ADMIN_BADGE)

  useEffect(() => {
    if (!firebaseConfigured) return
    return onSnapshot(
      doc(getDb(), 'config', 'headAdminBadge'),
      (snap) => {
        if (!snap.exists()) {
          setConfig(DEFAULT_HEAD_ADMIN_BADGE)
          return
        }
        const data = snap.data()
        const validIcons: HeadAdminBadgeIcon[] = ['shield', 'crown', 'flame', 'star', 'zap', 'sparkles', 'none']
        const validColors: HeadAdminBadgeColor[] = ['red', 'amber', 'emerald', 'violet', 'sky']
        setConfig({
          label: typeof data.label === 'string' ? data.label.slice(0, 24) : DEFAULT_HEAD_ADMIN_BADGE.label,
          icon: validIcons.includes(data.icon) ? data.icon : DEFAULT_HEAD_ADMIN_BADGE.icon,
          color: validColors.includes(data.color) ? data.color : DEFAULT_HEAD_ADMIN_BADGE.color,
        })
      },
      () => {
        setConfig(DEFAULT_HEAD_ADMIN_BADGE)
      },
    )
  }, [])

  return config
}

export function HeadAdminBadge({
  compact = false,
  iconOnly = false,
  className,
  overrideConfig,
}: {
  compact?: boolean
  iconOnly?: boolean
  className?: string
  overrideConfig?: HeadAdminBadgeConfig
}) {
  const liveConfig = useHeadAdminBadgeConfig()
  const active = overrideConfig ?? liveConfig
  const cleanLabel = iconOnly ? '' : active.label.trim()
  const showIcon = active.icon !== 'none' || !cleanLabel
  const effectiveIcon: HeadAdminBadgeIcon = active.icon === 'none' && !cleanLabel ? 'shield' : active.icon

  return (
    <span
      title={active.label.trim() || 'Head Admin'}
      aria-label={active.label.trim() || 'Head Admin'}
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded border font-bold leading-none',
        colorClasses[active.color] ?? colorClasses.red,
        !cleanLabel
          ? compact
            ? 'size-4 justify-center p-0'
            : 'size-5 justify-center p-0'
          : compact
            ? 'gap-0.5 px-1 py-0.5 text-[9px] tracking-tight'
            : 'gap-1 px-1.5 py-0.5 text-[10px]',
        className,
      )}
    >
      {showIcon && <BadgeIcon icon={effectiveIcon} className={cn(compact ? 'size-2.5' : 'size-3')} />}
      {cleanLabel && <span>{cleanLabel}</span>}
    </span>
  )
}