import { ShieldCheck } from 'lucide-react'
import { cn } from '@/lib/utils'

export function HeadAdminBadge({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <span
      title="Head Admin"
      aria-label="Head Admin"
      className={cn(
        'inline-flex shrink-0 select-none items-center gap-1 rounded border border-dnd/40 bg-dnd/15 font-bold leading-none text-dnd',
        compact ? 'px-1 py-0.5 text-[9px]' : 'px-1.5 py-0.5 text-[10px]',
        className,
      )}
    >
      <ShieldCheck className={compact ? 'size-2.5' : 'size-3'} aria-hidden="true" />
      <span>Head Admin</span>
    </span>
  )
}
