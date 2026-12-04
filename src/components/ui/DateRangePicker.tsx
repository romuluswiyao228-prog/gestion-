import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { addDays, formatDateFR, MONTHS_FR, todayISO } from '../../lib/dates'
import { useIsMobile } from '../../lib/useIsMobile'
import { Button } from './Button'
import { Segmented } from './Segmented'
import { Sheet } from './Sheet'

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

/** Calendrier tactile : jours de 44 px, plage par deux appuis. */
function TouchCalendar({
  value,
  mode,
  onPick,
}: {
  value: DateRange
  mode: Mode
  onPick: (range: DateRange) => void
}) {
  const today = todayISO()
  const [view, setView] = useState(() => value.to.slice(0, 7))
  const [anchor, setAnchor] = useState<string | null>(null)

  useEffect(() => {
    setAnchor(null)
  }, [mode, value.from, value.to])

  const [vy, vm] = view.split('-').map(Number)
  const firstWeekday = new Date(Date.UTC(vy, vm - 1, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(vy, vm, 0)).getUTCDate()
  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${view}-${String(i + 1).padStart(2, '0')}`),
  ]
  const shiftMonth = (dir: -1 | 1) => {
    const d = new Date(Date.UTC(vy, vm - 1 + dir, 1))
    setView(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }

  const pick = (d: string) => {
    if (d > today) return
    if (mode === 'jour') {
      onPick({ from: d, to: d })
      return
    }
    if (!anchor) {
      setAnchor(d)
      return
    }
    const from = anchor <= d ? anchor : d
    const to = anchor <= d ? d : anchor
    setAnchor(null)
    onPick({ from, to })
  }

  const inRange = (d: string) => d > value.from && d < value.to
  const isEndpoint = (d: string) => d === value.from || d === value.to || d === anchor

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          className="btn btn-outline !px-3 !py-1.5"
          onClick={() => shiftMonth(-1)}
          aria-label="Mois précédent"
        >
          ‹
        </button>
        <p className="font-bold capitalize">
          {MONTHS_FR[vm - 1]} {vy}
        </p>
        <button
          type="button"
          className="btn btn-outline !px-3 !py-1.5"
          onClick={() => shiftMonth(1)}
          aria-label="Mois suivant"
        >
          ›
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-secondary mb-1">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) =>
          d === null ? (
            <span key={`x${i}`} />
          ) : (
            <button
              key={d}
              type="button"
              disabled={d > today}
              onClick={() => pick(d)}
              className="h-11 w-full rounded-xl text-sm font-semibold tabular-nums transition-colors"
              style={{
                background: isEndpoint(d)
                  ? 'var(--accent)'
                  : inRange(d)
                    ? 'color-mix(in srgb, var(--accent) 22%, transparent)'
                    : 'transparent',
                color: isEndpoint(d) ? 'var(--accent-text)' : d > today ? 'var(--text-secondary)' : 'var(--text)',
                opacity: d > today ? 0.4 : 1,
              }}
              aria-pressed={isEndpoint(d)}
              aria-label={formatDateFR(d)}
            >
              {Number(d.slice(8))}
            </button>
          ),
        )}
      </div>
      {mode === 'plage' && anchor ? (
        <p className="text-xs text-secondary mt-2 text-center">
          Début : {fmtDay(anchor)} — touchez la date de fin.
        </p>
      ) : null}
    </div>
  )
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
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const isMobile = useIsMobile()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const updatePopoverPosition = useCallback(() => {
    const btn = triggerRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const panelW = popoverRef.current?.offsetWidth ?? 288
    const panelH = popoverRef.current?.offsetHeight ?? 200
    const left = Math.min(
      Math.max(12, rect.right - panelW),
      Math.max(12, window.innerWidth - panelW - 12),
    )
    const spaceBelow = window.innerHeight - rect.bottom - 12
    const top =
      spaceBelow >= panelH || rect.top < panelH + 12
        ? Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - panelH - 12))
        : Math.max(12, rect.top - panelH - 8)
    setPopoverPos({ top, left })
  }, [])

  useLayoutEffect(() => {
    if (!open || isMobile) return
    updatePopoverPosition()
  }, [open, isMobile, effectiveMode, updatePopoverPosition])

  // Ferme la fenêtre au clic extérieur ou sur Échap (desktop : Sheet gère le mobile).
  useEffect(() => {
    if (!open || isMobile) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
      }
    }
    const onReposition = () => updatePopoverPosition()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onReposition)
    window.addEventListener('scroll', onReposition, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onReposition)
      window.removeEventListener('scroll', onReposition, true)
    }
  }, [open, isMobile, updatePopoverPosition])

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
        ref={triggerRef}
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

      {open && isMobile ? (
        <Sheet open={open} onClose={() => setOpen(false)} title="Période">
          <div className="flex flex-col gap-4">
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

            <div className="grid grid-cols-3 gap-2">
              {items.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => onChange(s.range())}
                  className="chip justify-center cursor-pointer whitespace-nowrap"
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

            <TouchCalendar
              value={value}
              mode={effectiveMode}
              onPick={(r) => {
                onChange(r)
                if (effectiveMode === 'jour') setOpen(false)
              }}
            />

            {popoverExtra ? <div>{popoverExtra}</div> : null}
          </div>
        </Sheet>
      ) : null}

      {open && !isMobile && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              className="popover-panel p-4 w-72 max-w-[calc(100vw-2rem)] toast-in"
              style={{ top: popoverPos.top, left: popoverPos.left }}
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
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
