import { useEffect, useMemo, useRef, useState } from 'react'
import { useLightMode } from '../../lib/useLightMode'
import { formatDateFR, weekdayFR } from '../../lib/dates'
import { niceAxis, resample } from '../../lib/calc'

export type MarkerShape = 'circle' | 'square' | 'triangle' | 'diamond'

export interface ChartSeries {
  key: string
  label: string
  sublabel?: string
  /** Valeurs journalières alignées sur `dates` (unité d'affichage : plateaux ou FCFA). */
  values: number[]
  colorVar: string
  isGeneral?: boolean
}

interface ProductionChartProps {
  dates: string[]
  series: ChartSeries[]
  /** Valeurs journalières de la période précédente (même mesure, total). */
  prevValues?: number[] | null
  compare?: boolean
  events?: { date: string; title: string }[]
  formatValue: (v: number) => string
  formatAxis: (v: number) => string
  ariaSummary: string
  onAddEvent?: () => void
  /** Masque les puces de légende (impression). */
  bare?: boolean
}

const N = 60
const PAD = { l: 52, r: 14, t: 14, b: 30 }
const HEIGHT = 300
const MARKERS: MarkerShape[] = ['circle', 'square', 'triangle', 'diamond']
const DASHES = ['', '6 4', '2 4']

function prefersReduced(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function markerPath(shape: MarkerShape, x: number, y: number, r: number): React.ReactNode {
  switch (shape) {
    case 'circle':
      return <circle cx={x} cy={y} r={r} />
    case 'square':
      return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={0.8} />
    case 'triangle':
      return <path d={`M ${x} ${y - r} L ${x + r} ${y + r} L ${x - r} ${y + r} Z`} />
    case 'diamond':
      return <path d={`M ${x} ${y - r} L ${x + r} ${y} L ${x} ${y + r} L ${x - r} ${y} Z`} />
  }
}

interface AnimState {
  pts: number[][]
  prev: number[]
  max: number
  reveal: number
  morph: number
}

export function ProductionChart({
  dates,
  series,
  prevValues = null,
  compare = false,
  events = [],
  formatValue,
  formatAxis,
  ariaSummary,
  onAddEvent,
  bare = false,
}: ProductionChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const light = useLightMode()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [hover, setHover] = useState<number | null>(null) // index d'échantillon 0..N-1

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0
      setWidth(Math.max(260, Math.floor(w)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const visible = useMemo(() => series.filter((s) => !hidden.has(s.key)), [series, hidden])

  // Cibles : séries rééchantillonnées sur N points
  const targets = useMemo(() => {
    const pts = visible.map((s) => resample(s.values, N))
    const prev = prevValues && compare ? resample(prevValues, N) : null
    let max = 0
    for (const p of pts) for (const v of p) max = Math.max(max, v)
    if (prev) for (const v of prev) max = Math.max(max, v)
    return { pts, prev, rawMax: max }
  }, [visible, prevValues, compare])

  const animRef = useRef<AnimState>({ pts: [], prev: [], max: 1, reveal: 1, morph: 1 })
  const [, setTick] = useState(0)
  const mountedRef = useRef(false)
  const targetsKey = useMemo(
    () => JSON.stringify({ d: dates, s: visible.map((v) => [v.key, v.values]), p: prevValues, c: compare }),
    [dates, visible, prevValues, compare],
  )

  useEffect(() => {
    const first = !mountedRef.current
    mountedRef.current = true
    const reduce = prefersReduced() || light
    const from = animRef.current
    const toPts = targets.pts
    const toPrev = targets.prev ?? []
    const toMax = Math.max(targets.rawMax, 1)

    if (reduce || width === 0) {
      animRef.current = {
        pts: toPts.map((p) => [...p]),
        prev: [...toPrev],
        max: toMax,
        reveal: 1,
        morph: 1,
      }
      setTick((t) => t + 1)
      return
    }

    // Si la forme change (nb de séries visibles), on réinitialise proprement
    const sameShape = from.pts.length === toPts.length
    const srcPts = sameShape
      ? from.pts.map((p, i) => (p.length === toPts[i].length ? p : resample(p, toPts[i].length)))
      : toPts.map(() => new Array(N).fill(0))
    const srcPrev = from.prev.length === toPrev.length ? from.prev : toPrev.map(() => 0)
    const srcMax = from.max > 0 ? from.max : toMax
    const start = performance.now()
    const dur = first ? 1500 : 900
    let raf = 0

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / dur)
      const e = easeOut(t)
      const pts = toPts.map((target, i) =>
        target.map((v, j) => srcPts[i][j] + (v - srcPts[i][j]) * e),
      )
      animRef.current = {
        pts,
        prev: toPrev.map((v, j) => (srcPrev[j] ?? 0) + (v - (srcPrev[j] ?? 0)) * e),
        max: srcMax + (toMax - srcMax) * e,
        reveal: first ? e : 1,
        morph: e,
      }
      setTick((x) => x + 1)
      if (t < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetsKey, width, light])

  const anim = animRef.current
  // Compact sur téléphone : hauteur ~220 px, marges réduites, graduation sur deux
  const compact = width > 0 && width < 560
  const pad = compact ? { l: 40, r: 10, t: 14, b: 26 } : PAD
  const chartH = compact ? 220 : HEIGHT
  const plotW = width - pad.l - pad.r
  const plotH = chartH - pad.t - pad.b
  const { max: rawMax, ticks } = useMemo(() => niceAxis(anim.max), [anim.max])
  const max = Math.max(rawMax, 1e-9)

  const x = (i: number) => pad.l + (i / (N - 1)) * plotW
  const y = (v: number) => pad.t + plotH - (v / max) * plotH

  const linePath = (pts: number[]) =>
    pts.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')

  const areaPath = (pts: number[]) =>
    `${linePath(pts)} L ${x(N - 1).toFixed(1)} ${(pad.t + plotH).toFixed(1)} L ${x(0).toFixed(1)} ${(pad.t + plotH).toFixed(1)} Z`

  // Position date → index d'échantillon
  const dateToSample = (dateIdx: number) =>
    dates.length <= 1 ? 0 : Math.round((dateIdx / (dates.length - 1)) * (N - 1))
  const sampleToDate = (sampleIdx: number) =>
    dates.length <= 1 ? 0 : Math.round((sampleIdx / (N - 1)) * (dates.length - 1))

  const dateX = (dateIdx: number) => x(dateToSample(dateIdx))

  // Étiquettes axe X : ~8 max, une sur deux si > 14 jours
  const labelCount = dates.length > 14 ? 6 : 10
  const xLabels = useMemo(() => {
    const out: { i: number; label: string }[] = []
    const step = Math.max(1, Math.ceil(dates.length / labelCount))
    for (let i = 0; i < dates.length; i += step) {
      const d = dates[i]
      out.push({ i: dateToSample(i), label: `${d.slice(8)}/${d.slice(5, 7)}` })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates])

  const eventXs = useMemo(() => {
    const idx = new Map(dates.map((d, i) => [d, i]))
    return events
      .map((ev) => {
        const i = idx.get(ev.date)
        return i === undefined ? null : { x: dateX(i), title: ev.title, date: ev.date }
      })
      .filter((e): e is { x: number; title: string; date: string } => e !== null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, dates, width])

  const bandIndex = (key: string) => visible.findIndex((s) => s.key === key && !s.isGeneral)

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.buttons !== 0 && e.buttons !== 1) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * width
    const frac = (px - pad.l) / plotW
    const i = Math.round(frac * (N - 1))
    setHover(Math.max(0, Math.min(N - 1, i)))
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      setHover((h) => {
        const cur = h ?? N - 1
        return e.key === 'ArrowLeft' ? Math.max(0, cur - 1) : Math.min(N - 1, cur + 1)
      })
    }
  }

  const hoverDateIdx = hover === null ? null : sampleToDate(hover)
  const hoverX = hover === null ? null : x(hover)

  const markerOpacity = Math.min(1, anim.morph * 1.6)
  const revealW = anim.reveal * plotW

  return (
    <div>
      {/* Puces de bascule */}
      {bare ? null : (
      <div className="chart-legend flex flex-wrap gap-1.5 mb-3" role="group" aria-label="Afficher ou masquer les courbes">
        {series.map((s) => {
          const off = hidden.has(s.key)
          const bIdx = s.isGeneral ? -1 : bandIndex(s.key)
          const color = s.isGeneral ? 'var(--chart-general)' : `var(--series-${(bIdx % 4) + 1})`
          return (
            <button
              key={s.key}
              type="button"
              onClick={() =>
                setHidden((prev) => {
                  const next = new Set(prev)
                  if (next.has(s.key)) next.delete(s.key)
                  else next.add(s.key)
                  return next
                })
              }
              className="chip cursor-pointer"
              style={
                off
                  ? { opacity: 0.45 }
                  : { borderColor: 'transparent', background: 'var(--glass-bg-strong)' }
              }
              aria-pressed={!off}
            >
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 10,
                  height: 10,
                  borderRadius: s.isGeneral ? '50%' : '2px',
                  background: off ? 'transparent' : color,
                  border: off ? '1.5px solid var(--text-secondary)' : 'none',
                }}
              />
              {s.label}
              {s.sublabel ? <span className="text-secondary">· {s.sublabel}</span> : null}
            </button>
          )
        })}
        {onAddEvent ? (
          <button type="button" className="chip cursor-pointer ml-auto" onClick={onAddEvent}>
            + Événement
          </button>
        ) : null}
      </div>
      )}

      <div ref={wrapRef} className="relative" style={{ height: chartH }}>
        {width > 0 ? (
          <div
            tabIndex={0}
            role="img"
            aria-label={ariaSummary}
            onKeyDown={onKeyDown}
            className="outline-none w-full h-full"
          >
            <svg
              width={width}
              height={chartH}
              onPointerMove={onMove}
              onPointerDown={onMove}
              onPointerLeave={() => setHover(null)}
              style={{ touchAction: 'pan-y' }}
              className="block"
            >
              <defs>
                <linearGradient id="chart-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-general)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--chart-general)" stopOpacity="0" />
                </linearGradient>
                <clipPath id="chart-reveal">
                  <rect x={pad.l} y={0} width={Math.max(0, revealW)} height={chartH} />
                </clipPath>
              </defs>

              {/* Grille + axe Y (une graduation sur deux en mode compact) */}
              {ticks.map((t, ti) => (
                <g key={t}>
                  <line
                    x1={pad.l}
                    x2={width - pad.r}
                    y1={y(t)}
                    y2={y(t)}
                    stroke="var(--chart-grid)"
                    strokeWidth={1}
                  />
                  {compact && ti % 2 === 1 ? null : (
                    <text
                      x={pad.l - 8}
                      y={y(t) + 4}
                      textAnchor="end"
                      fontSize={10}
                      fill="var(--chart-axis)"
                    >
                      {formatAxis(t)}
                    </text>
                  )}
                </g>
              ))}
              <line
                x1={pad.l}
                x2={width - pad.r}
                y1={pad.t + plotH}
                y2={pad.t + plotH}
                stroke="var(--chart-axis)"
                strokeWidth={1}
              />

              {/* Axe X */}
              {xLabels.map((l) => (
                <text
                  key={l.i}
                  x={x(l.i)}
                  y={chartH - 10}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--chart-axis)"
                >
                  {l.label}
                </text>
              ))}

              {/* Événements datés */}
              {eventXs.map((ev, i) => (
                <g key={i}>
                  <line
                    x1={ev.x}
                    x2={ev.x}
                    y1={pad.t}
                    y2={pad.t + plotH}
                    stroke="var(--chart-event)"
                    strokeWidth={1.2}
                    strokeDasharray="3 4"
                  />
                  <title>{`${ev.title} — ${formatDateFR(ev.date)}`}</title>
                </g>
              ))}

              {/* Période précédente (pointillés) */}
              {compare && anim.prev.length > 0 ? (
                <path
                  d={linePath(anim.prev)}
                  fill="none"
                  stroke="var(--chart-axis)"
                  strokeWidth={1.4}
                  strokeDasharray="2 5"
                  opacity={0.8}
                />
              ) : null}

              {/* Aires + courbes */}
              <g clipPath="url(#chart-reveal)">
                {visible.map((s, si) => {
                  const pts = anim.pts[si] ?? []
                  if (pts.length === 0) return null
                  const color = s.isGeneral ? 'var(--chart-general)' : `var(--series-${(bandIndex(s.key) % 4) + 1})`
                  const dash = s.isGeneral ? '' : DASHES[bandIndex(s.key) % DASHES.length]
                  return (
                    <g key={s.key}>
                      {s.isGeneral ? (
                        <path d={areaPath(pts)} fill="url(#chart-area)" opacity={anim.reveal} />
                      ) : null}
                      <path
                        d={linePath(pts)}
                        fill="none"
                        stroke={color}
                        strokeWidth={s.isGeneral ? 2.4 : 1.8}
                        strokeDasharray={dash || undefined}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  )
                })}
              </g>

              {/* Marqueurs (fondu à la fin) */}
              <g opacity={markerOpacity}>
                {visible.map((s, si) => {
                  const pts = anim.pts[si] ?? []
                  if (pts.length === 0) return null
                  const color = s.isGeneral ? 'var(--chart-general)' : `var(--series-${(bandIndex(s.key) % 4) + 1})`
                  const shape = s.isGeneral ? 'circle' : MARKERS[bandIndex(s.key) % MARKERS.length]
                  const dash = s.isGeneral ? '' : DASHES[bandIndex(s.key) % DASHES.length]
                  return (
                    <g key={s.key}>
                      {dates.map((_, di) => {
                        const si2 = dateToSample(di)
                        const v = pts[si2]
                        if (v === undefined) return null
                        return (
                          <g key={di}>
                            <g
                              fill={color}
                              stroke={color}
                              strokeWidth={1}
                              strokeDasharray={dash || undefined}
                            >
                              {markerPath(shape, x(si2), y(v), 3.2)}
                            </g>
                          </g>
                        )
                      })}
                    </g>
                  )
                })}
              </g>

              {/* Ligne de repère + points actifs */}
              {hover !== null && hoverX !== null ? (
                <g>
                  <line
                    x1={hoverX}
                    x2={hoverX}
                    y1={pad.t}
                    y2={pad.t + plotH}
                    stroke="var(--chart-axis)"
                    strokeWidth={1}
                  />
                  {visible.map((s, si) => {
                    const v = anim.pts[si]?.[hover]
                    if (v === undefined) return null
                    const color = s.isGeneral ? 'var(--chart-general)' : `var(--series-${(bandIndex(s.key) % 4) + 1})`
                    return <circle key={s.key} cx={hoverX} cy={y(v)} r={4} fill={color} stroke="var(--bg)" strokeWidth={1.5} />
                  })}
                </g>
              ) : null}
            </svg>

            {/* Bulle d'infobulle */}
            {hover !== null && hoverDateIdx !== null ? (
              <div
                className="absolute z-10 glass-strong px-3 py-2 text-xs pointer-events-none"
                style={{
                  left: Math.min(Math.max(hoverX ?? 0, 90), width - 90),
                  top: 8,
                  transform: 'translateX(-50%)',
                  minWidth: 150,
                }}
              >
                <p className="font-bold mb-1">
                  {weekdayFR(dates[hoverDateIdx])} {formatDateFR(dates[hoverDateIdx])}
                </p>
                {visible.map((s, si) => {
                  const v = anim.pts[si]?.[hover]
                  return (
                    <p key={s.key} className="flex justify-between gap-3">
                      <span className="text-secondary">{s.label}</span>
                      <span className="font-semibold tabular-nums">
                        {v === undefined ? '—' : formatValue(v)}
                      </span>
                    </p>
                  )
                })}
                {compare && anim.prev[hover] !== undefined ? (
                  <p className="flex justify-between gap-3 border-t mt-1 pt-1" style={{ borderColor: 'var(--glass-border)' }}>
                    <span className="text-secondary">Période préc.</span>
                    <span className="font-semibold tabular-nums">{formatValue(anim.prev[hover])}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="skeleton w-full h-full" />
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {ariaSummary}
      </p>
    </div>
  )
}
