import type { ReactNode } from 'react'

interface RevealProps {
  children: ReactNode
  /** Délai en ms (défaut 0). Les parents peuvent passer 55, 110, 165… */
  delay?: number
  className?: string
  as?: 'div' | 'section' | 'article'
}

/**
 * Fait apparaître son contenu en fondu + léger décalage + flou (~0,9 s).
 * En mode léger (data-light-mode) ou prefers-reduced-motion, l'apparition
 * est instantanée (géré en CSS).
 */
export function Reveal({ children, delay = 0, className = '', as = 'div' }: RevealProps) {
  const Tag = as
  return (
    <Tag
      className={`reveal ${className}`}
      style={{ '--reveal-delay': `${delay}ms` } as React.CSSProperties}
    >
      {children}
    </Tag>
  )
}
