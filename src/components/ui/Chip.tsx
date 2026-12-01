import type { ReactNode } from 'react'

interface ChipProps {
  children: ReactNode
  active?: boolean
  onClick?: () => void
  title?: string
}

/** Petite pastille ; active = accent vert citron en fond. */
export function Chip({ children, active = false, onClick, title }: ChipProps) {
  const cls = active
    ? 'border-transparent font-bold'
    : ''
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
