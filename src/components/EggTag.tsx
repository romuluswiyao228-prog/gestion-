import type { ReactNode } from 'react'
import type { BandColor, EggColor } from '../data/types'
import { eggColorLabel } from '../lib/labels'

/**
 * Pastille(s) couleur d'œuf : un rond pour une couleur simple,
 * deux ronds (roux + blanc) pour une bande mixte.
 */
export function EggDots({ color, size = 10 }: { color: EggColor | 'mixte' | BandColor; size?: number }) {
  if (color === 'mixte') {
    return (
      <span className="inline-flex items-center" style={{ gap: 2 }} aria-hidden="true">
        <span className="egg-dot egg-dot-roux" style={{ width: size, height: size }} />
        <span className="egg-dot egg-dot-blanc" style={{ width: size, height: size }} />
      </span>
    )
  }
  return (
    <span
      className={`egg-dot ${color === 'blanc' ? 'egg-dot-blanc' : 'egg-dot-roux'}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  )
}

/**
 * Étiquette d'œuf : petite pastille de la couleur d'œuf devant le texte
 * (« Œufs roux » / « Œufs blancs » / « Mixte »). La pastille n'est jamais
 * le seul signal : le libellé reste écrit.
 */
export function EggTag({
  color,
  children,
  className = '',
}: {
  color: EggColor | 'mixte' | BandColor
  children?: ReactNode
  className?: string
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <EggDots color={color} />
      <span>{children ?? eggColorLabel(color)}</span>
    </span>
  )
}
