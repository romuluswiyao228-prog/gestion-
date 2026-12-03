import { useMemo, useState } from 'react'
import { formatDateFR } from '../../lib/dates'
import { fcfa } from '../../lib/format'

interface BarChartProps {
  dates: string[]
  sales: Map<string, number>
  expenses: Map<string, number>
  /** Au-delà de 90 jours, on regroupe par mois (les labels le indiquent). */
  byMonth?: boolean
}

interface Bucket {
  label: string
  date: string
  sales: number
  expenses: number
}

/** Graphique en barres ventes / dépenses, par jour (ou par mois si > 90 j). */
export function BarChart({ dates, sales, expenses, byMonth = false }: BarChartProps) {
  const [hover, setHover] = useState<number | null>(null)

  const buckets = useMemo<Bucket[]>(() => {
    if (!byMonth) {
      return dates.map((d) => ({
        label: formatDateFR(d),
        date: d,
        sales: sales.get(d) ?? 0,
        expenses: expenses.get(d) ?? 0,
      }))
    }
    const map = new Map<string, Bucket>()
    for (const d of dates) {
      const key = d.slice(0, 7)
      const cur = map.get(key) ?? { label: key, date: key, sales: 0, expenses: 0 }
      cur.sales += sales.get(d) ?? 0
      cur.expenses += expenses.get(d) ?? 0
      map.set(key, cur)
    }
    return [...map.values()]
  }, [dates, sales, expenses, byMonth])

  const max = Math.max(1, ...buckets.map((b) => Math.max(b.sales, b.expenses)))
  const hasData = buckets.some((b) => b.sales > 0 || b.expenses > 0)

  if (!hasData) return null

  return (
    <div>
      <div className="flex items-end gap-[3px] h-44" role="img" aria-label="Ventes et dépenses par période">
        {buckets.map((b, i) => {
          const hSales = (b.sales / max) * 100
          const hExp = (b.expenses / max) * 100
          const isLast = i === buckets.length - 1 && b.date === dates[dates.length - 1]
          return (
            <div
              key={b.date}
              className="flex-1 flex flex-col justify-end items-center gap-0.5 h-full relative group"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              style={{ touchAction: 'manipulation' }}
            >
              {hover === i ? (
                <div
                  className="absolute -top-1 left-1/2 -translate-x-1/2 z-10 glass-strong px-2 py-1 text-[10px] whitespace-nowrap pointer-events-none"
                  style={{ borderRadius: 8 }}
                >
                  <p className="font-semibold">{b.label}</p>
                  <p>Ventes : {fcfa(b.sales)}</p>
                  <p>Dépenses : {fcfa(b.expenses)}</p>
                </div>
              ) : null}
              <div
                className="w-full rounded-t transition-all"
                style={{
                  height: `${Math.max(hSales, 1.5)}%`,
                  background: isLast ? 'var(--accent)' : 'var(--glass-bg-strong)',
                  border: '1px solid var(--glass-border)',
                  animation: `bar-grow 0.6s ${i * 30}ms var(--ease) both`,
                }}
                title={`Ventes : ${fcfa(b.sales)}`}
              />
              <div
                className="w-full rounded-t"
                style={{
                  height: `${Math.max(hExp, 1.5)}%`,
                  background: 'var(--text-secondary)',
                  opacity: 0.55,
                  animation: `bar-grow 0.6s ${i * 30 + 60}ms var(--ease) both`,
                }}
                title={`Dépenses : ${fcfa(b.expenses)}`}
              />
            </div>
          )
        })}
      </div>
      <div className="flex justify-between mt-1.5 text-[10px] text-secondary">
        <span>{buckets[0]?.label}</span>
        <span>{buckets[buckets.length - 1]?.label}</span>
      </div>
      <div className="flex gap-4 mt-2 text-xs text-secondary">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: 'var(--glass-bg-strong)', border: '1px solid var(--glass-border)' }} />
          Ventes
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: 'var(--text-secondary)', opacity: 0.55 }} />
          Dépenses
        </span>
      </div>
      <style>{`@keyframes bar-grow { from { transform: scaleY(0); transform-origin: bottom; } to { transform: scaleY(1); } }`}</style>
    </div>
  )
}
