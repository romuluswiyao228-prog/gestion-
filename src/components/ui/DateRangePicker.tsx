import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { addDays, todayISO } from '../../lib/dates'
import { Button } from './Button'
import { Segmented } from './Segmented'

export interface DateRange {
  from: string
  to: string
}

type Mode = 'jour' | 'plage'

interface Shortcut {
  label: string
  range: () => DateRange
}

function shortcuts(today: string): Shortcut[] {
  const month = today.slice(0, 7)
  const firstOfMonth = `${month}-01`
  const lastOfPrevMonth = addDays(firstOfMonth, -1)
  const firstOfPrevMonth = `${lastOfPrevMonth.slice(0, 7)}-01`
  return [
    { label: "Aujourd'hui", range: () => ({ from: today, to: today }) },
    { label: 'Hier', range: () => ({ from: addDays(today, -1), to: addDays(today, -1) }) },
    { label: '7 jours', range: () => ({ from: addDays(today, -6), to: today }) },
    { label: '30 jours', range: () => ({ from: addDays(today, -29), to: today }) },
    { label: 'Ce mois', range: () => ({ from: firstOfMonth, to: today }) },
    { label: 'Mois dernier', range: () => ({ from: firstOfPrevMonth, to: lastOfPrevMonth }) },
  ]
}

/** « 23/11 » (année ajoutée si ≠ année courante). */
function fmtDay(iso: string): string {
  const [y, m, d] = iso.split('-')
  const base = `${d}/${m}`
  return y === todayISO().slice(0, 4) ? base : `${base}/${y}`
}

function rangeLabel(value: DateRange): string {
  return value.from === value.to
    ? fmtDay(value.from)
    : `${fmtDay(value.from)} – ${fmtDay(value.to)}`
}

interface DateRangePickerProps {
  value: DateRange
  onChange: (range: DateRange) => void
  /** 'jour' = sélection d'un seul jour ; 'plage' = plage ; 'auto' = les deux */
  mode?: Mode | 'auto'
  /** Contenu supplémentaire dans la fenêtre flottante (ex. case « Comparer »). */
  popoverExtra?: ReactNode
}

/**
 * Sélecteur de période sur une seule ligne : raccourcis défilables,
 * flèches précédente/suivante, et bouton période ouvrant une fenêtre
 * flottante (jour ou plage + contenu supplémentaire).
 */
export function DateRangePicker({ value, onChange, mode = 'auto', popoverExtra }: DateRangePickerProps) {
  const today = todayISO()
  const [internalMode, setInternalMode] = useState<Mode>(
    value.from === value.to ? 'jour' : 'plage',
  )
  const effectiveMode: Mode = mode === 'auto' ? internalMode : mode
  const items = useMemo(() => shortcuts(today), [today])
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Ferme la fenêtre au clic extérieur ou sur Échap.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const shift = (dir: -1 | 1) => {
    const len =
      (new Date(`${value.to}T00:00:00Z`).getTime() -
        new Date(`${value.from}T00:00:00Z`).getTime()) /
        86400000 +
      1
    onChange({
      from: addDays(value.from, dir * len),
      to: addDays(value.to, dir * len),
    })
  }

  const activeLabel = (s: Shortcut) => {
    const r = s.range()
    return r.from === value.from && r.to === value.to
  }

  return (
    <div ref={rootRef} className="relative flex items-center gap-2">
      <Button variant="outline" onClick={() => shift(-1)} aria-label="Période précédente" className="!px-2.5 shrink-0">
        ←
      </Button>

      {/* Raccourcis : défilables horizontalement sur téléphone */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto flex-1 min-w-0 py-0.5"
        role="group"
        aria-label="Périodes prédéfinies"
        style={{ scrollbarWidth: 'none' }}
      >
        {items.map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={() => onChange(s.range())}
            className="chip cursor-pointer whitespace-nowrap shrink-0"
            style={
              activeLabel(s)
                ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                : undefined
            }
            aria-pressed={activeLabel(s)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <Button
        variant="outline"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="shrink-0 whitespace-nowrap"
      >
        {rangeLabel(value)} <span aria-hidden="true">▾</span>
      </Button>
      <Button variant="outline" onClick={() => shift(1)} aria-label="Période suivante" className="!px-2.5 shrink-0">
        →
      </Button>

      {open ? (
        <div
          className="absolute right-0 top-full mt-2 z-50 glass-strong p-4 w-72 max-w-[calc(100vw-2rem)] toast-in"
          role="dialog"
          aria-label="Choisir la période"
        >
          {mode === 'auto' ? (
            <Segmented
              ariaLabel="Type de période"
              value={internalMode}
              onChange={(m) => {
                setInternalMode(m)
                if (m === 'jour') onChange({ from: value.to, to: value.to })
              }}
              options={[
                { value: 'jour', label: 'Jour' },
                { value: 'plage', label: 'Période' },
              ]}
            />
          ) : null}

          <div className={`mt-3 flex ${effectiveMode === 'plage' ? 'gap-3' : ''}`}>
            <label className="flex flex-col gap-1 text-sm font-semibold flex-1">
              {effectiveMode === 'jour' ? 'Date' : 'Du'}
              <input
                type="date"
                className="field-input"
                value={value.from}
                max={today}
                onChange={(e) => {
                  const from = e.target.value
                  onChange(
                    effectiveMode === 'jour'
                      ? { from, to: from }
                      : { from, to: from > value.to ? from : value.to },
                  )
                }}
              />
            </label>
            {effectiveMode === 'plage' ? (
              <label className="flex flex-col gap-1 text-sm font-semibold flex-1">
                Au
                <input
                  type="date"
                  className="field-input"
                  value={value.to}
                  min={value.from}
                  max={today}
                  onChange={(e) => onChange({ from: value.from, to: e.target.value })}
                />
              </label>
            ) : null}
          </div>

          {popoverExtra ? <div className="mt-3">{popoverExtra}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
