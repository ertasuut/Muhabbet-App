'use client'

import { useEffect, useState } from 'react'
import { Crown, Flame, ShieldAlert, Sparkles, Star, Zap } from 'lucide-react'
import { doc, onSnapshot } from 'firebase/firestore'
import { cn } from '@/lib/utils'
import { firebaseConfigured, getDb } from '@/lib/firebase'

export type OwnerBadgeIcon = 'shield' | 'crown' | 'flame' | 'star' | 'zap' | 'sparkles' | 'none'
export type OwnerBadgeColor = 'red' | 'amber' | 'emerald' | 'violet' | 'sky'

export type OwnerBadgeConfig = {
  label: string
  icon: OwnerBadgeIcon
  color: OwnerBadgeColor
}

export const DEFAULT_OWNER_BADGE: OwnerBadgeConfig = {
  label: 'Kurucu',
  icon: 'crown',
  color: 'amber',
}

export const OWNER_BADGE_HEX: Record<OwnerBadgeColor, string> = {
  red: '#ef4444',
  amber: '#fbbf24',
  emerald: '#34d399',
  violet: '#a78bfa',
  sky: '#38bdf8',
}

const colorClasses: Record<OwnerBadgeColor, string> = {
  red: 'border-dnd/40 bg-dnd/15 text-dnd',
  amber: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
  emerald: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400',
  violet: 'border-violet-500/40 bg-violet-500/15 text-violet-400',
  sky: 'border-sky-500/40 bg-sky-500/15 text-sky-400',
}

function BadgeIcon({ icon, className }: { icon: OwnerBadgeIcon; className?: string }) {
  switch (icon) {
    case 'shield':
      return <ShieldAlert className={className} aria-hidden="true" />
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
    case 'crown':
    default:
      return <Crown className={className} aria-hidden="true" />
  }
}

export function useOwnerBadgeConfig(serverId?: string): OwnerBadgeConfig {
  const [config, setConfig] = useState<OwnerBadgeConfig>(DEFAULT_OWNER_BADGE)

  useEffect(() => {
    if (!firebaseConfigured || !serverId) {
      setConfig(DEFAULT_OWNER_BADGE)
      return
    }
    return onSnapshot(
      doc(getDb(), 'servers', serverId),
      (snap) => {
        if (!snap.exists()) {
          setConfig(DEFAULT_OWNER_BADGE)
          return
        }
        const badge = snap.data()?.ownerBadge
        if (!badge || typeof badge !== 'object') {
          setConfig(DEFAULT_OWNER_BADGE)
          return
        }
        const validIcons: OwnerBadgeIcon[] = ['shield', 'crown', 'flame', 'star', 'zap', 'sparkles', 'none']
        const validColors: OwnerBadgeColor[] = ['red', 'amber', 'emerald', 'violet', 'sky']
        setConfig({
          label: typeof badge.label === 'string' ? badge.label.slice(0, 24) : DEFAULT_OWNER_BADGE.label,
          icon: validIcons.includes(badge.icon) ? badge.icon : DEFAULT_OWNER_BADGE.icon,
          color: validColors.includes(badge.color) ? badge.color : DEFAULT_OWNER_BADGE.color,
        })
      },
      () => {
        setConfig(DEFAULT_OWNER_BADGE)
      },
    )
  }, [serverId])

  return config
}

export function OwnerBadge({
  serverId,
  compact = false,
  iconOnly = false,
  className,
  overrideConfig,
}: {
  serverId?: string
  compact?: boolean
  iconOnly?: boolean
  className?: string
  overrideConfig?: OwnerBadgeConfig
}) {
  const liveConfig = useOwnerBadgeConfig(serverId)
  const active = overrideConfig ?? liveConfig
  const cleanLabel = iconOnly ? '' : active.label.trim()
  const showIcon = active.icon !== 'none' || !cleanLabel
  const effectiveIcon: OwnerBadgeIcon = active.icon === 'none' && !cleanLabel ? 'crown' : active.icon

  return (
    <span
      title={active.label.trim() || 'Sunucu Kurucusu'}
      aria-label={active.label.trim() || 'Sunucu Kurucusu'}
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded border font-bold leading-none',
        colorClasses[active.color] ?? colorClasses.amber,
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