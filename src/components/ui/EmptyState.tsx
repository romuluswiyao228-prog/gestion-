import type { ReactNode } from 'react'
import { GlassCard } from './GlassCard'

interface EmptyStateProps {
  title?: string
  message?: string
  action?: ReactNode
  revealDelay?: number
}

export function EmptyState({
  title = 'Bientôt disponible',
  message,
  action,
  revealDelay,
}: EmptyStateProps) {
  return (
    <GlassCard revealDelay={revealDelay} className="p-10 flex flex-col items-center text-center gap-3">
      <div
        className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl"
        style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
        aria-hidden="true"
      >
        🥚
      </div>
      <h2 className="text-lg font-bold">{title}</h2>
      {message ? <p className="text-sm text-secondary max-w-sm">{message}</p> : null}
      {action}
    </GlassCard>
  )
}
