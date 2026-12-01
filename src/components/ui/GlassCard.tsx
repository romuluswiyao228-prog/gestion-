import type { CSSProperties, ReactNode } from 'react'

interface GlassCardProps {
  children: ReactNode
  className?: string
  strong?: boolean
  /** Délai d'apparition échelonnée en ms (0 = pas d'animation propre) */
  revealDelay?: number
  noReveal?: boolean
  style?: CSSProperties
}

/** Carte en verre dépoli ; si revealDelay est fourni, elle apparaît en fondu échelonné. */
export function GlassCard({
  children,
  className = '',
  strong = false,
  revealDelay,
  noReveal = false,
  style,
}: GlassCardProps) {
  const reveal =
    revealDelay !== undefined && !noReveal ? 'reveal' : ''
  return (
    <div
      className={`${strong ? 'glass-strong' : 'glass'} ${reveal} ${className}`}
      style={{
        ...style,
        ...(revealDelay !== undefined ? { '--reveal-delay': `${revealDelay}ms` } : {}),
      } as CSSProperties}
    >
      {children}
    </div>
  )
}
