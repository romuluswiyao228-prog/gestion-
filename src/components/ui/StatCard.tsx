import type { ReactNode } from 'react'
import { useCountUp } from '../../lib/useCountUp'
import { GlassCard } from './GlassCard'
import type { StatusTone } from './statusTone'

interface StatCardProps {
  label: string
  /** Valeur déjà formatée (chaîne), nombre à animer ou élément d'avertissement */
  value: string | number | ReactNode
  suffix?: string
  trend?: { direction: 'up' | 'down' | 'flat'; label: string }
  icon?: ReactNode
  /** Teinte de la pastille d'icône (production citron, ventes info, etc.). */
  tone?: StatusTone | 'accent'
  revealDelay?: number
}

function AnimatedNumber({ value }: { value: number }) {
  const n = useCountUp(value)
  return <>{n.toLocaleString('fr-FR')}</>
}

/** Carte de statistique : libellé, valeur animée (useCountUp si numérique), pastille d'évolution. */
export function StatCard({ label, value, suffix, trend, icon, tone = 'neutral', revealDelay }: StatCardProps) {
  return (
    <GlassCard revealDelay={revealDelay} className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-secondary leading-snug break-words">{label}</p>
          <p className="mt-1 text-xl sm:text-2xl font-bold tracking-tight tabular-nums break-words">
            {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
            {suffix ? <span className="ml-1 text-sm font-semibold text-secondary">{suffix}</span> : null}
          </p>
          {trend ? (
            <span
              className={`trend mt-2 ${trend.direction}`}
            >
              {trend.label}
            </span>
          ) : null}
        </div>
        {icon ? (
          <div className={`stat-ico tone-${tone}`} aria-hidden="true">
            {icon}
          </div>
        ) : null}
      </div>
    </GlassCard>
  )
}
