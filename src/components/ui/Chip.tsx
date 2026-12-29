import type { ReactNode } from 'react'
import type { StatusTone } from './statusTone'

interface ChipProps {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  title?: string
  /** Ton sémantique : teinte fond/bordure/texte + petit rond. */
  tone?: StatusTone | 'accent'
}

/** Petite pastille ; active = accent en fond ; tone = pastille teintée. */
export function Chip({ children, active = false, onClick, title, tone }: ChipProps) {
  const cls = [
    active ? 'border-transparent font-bold' : '',
    !active && tone ? `tone-${tone}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  const style = active
    ? { background: 'var(--accent)', color: 'var(--accent-text)' }
    : undefined
  if (onClick) {
    return (
      <button
        type="button"
        className={`chip cursor-pointer transition-colors ${cls}`}
        style={style}
        onClick={onClick}
        title={title}
        aria-pressed={active}
      >
        {children}
      </button>
    )
  }
  return (
    <span className={`chip ${cls}`} style={style} title={title}>
      {children}
    </span>
  )
}
