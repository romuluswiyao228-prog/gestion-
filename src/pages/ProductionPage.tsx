import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { DataTable } from '../components/ui/DataTable'
import { DateRangePicker, type DateRange } from '../components/ui/DateRangePicker'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { StatCard } from '../components/ui/StatCard'
import { useToast } from '../components/ui/toast-context'
import {
  averageLayingRate,
  bandById,
  bandLotColor,
  brokenTotal,
  diffVsPreviousDay,
  entryLayingRate,
  headcountAt,
  headcountAtColor,
  layingRatePct,
  lotColorOf,
  productionByDate,
  stockByBand,
} from '../lib/calc'
import { addDays, formatDateFR, todayISO } from '../lib/dates'
import { formatPO, parsePO } from '../lib/format'
import { useData } from '../data/hooks'
import { BandTag } from '../components/BandTag'
import { EggTag } from '../components/EggTag'
import { bandOptionLabel, EGG_COLOR_LABEL } from '../lib/labels'
import { IconExpenses, IconProduction, IconStock } from '../components/layout/icons'
import type { Band, EggColor, FarmEvent, ProductionEntry } from '../data/types'

interface RowState {
  quick: string
  trays: string
  loose: string
  broken: string
}

const emptyRow: RowState = { quick: '', trays: '', loose: '', broken: '' }

/** Couleurs de saisie d'une bande : une seule pour une bande simple, deux pour une mixte. */
function slotsOf(band: Band): (EggColor | null)[] {
  return band.eggColor === 'mixte' ? ['roux', 'blanc'] : [bandLotColor(band)]
}

/** Clé d'une ligne de saisie : bande seule, ou bande:couleur pour une mixte. */
function rowKey(bandId: string, color: EggColor | null): string {
  return color ? `${bandId}:${color}` : bandId
}

function toRow(e: ProductionEntry | undefined, eggsPerTray: number): RowState {
  if (!e) return { ...emptyRow }
  return {
    quick: formatPO(e.trays * eggsPerTray + e.looseEggs, eggsPerTray),
    trays: String(e.trays),
    loose: String(e.looseEggs),
    broken: String(e.brokenEggs),
  }
}

/** Taux de ponte d'une saisie en cours pour une bande et une couleur de lot. */
function draftRate(
  band: Band,
  color: EggColor | null,
  eggs: number,
  changes: Parameters<typeof headcountAt>[1],
  date: string,
): number | null {
  if (band.eggColor === 'mixte') {
    if (!color) {
      return layingRatePct(eggs, headcountAt(band, changes, date))
    }
    return layingRatePct(eggs, headcountAtColor(band, changes, date, color))
  }
  return layingRatePct(eggs, headcountAt(band, changes, date))
}

function toInt(s: string): number | null {
  if (s.trim() === '') return 0
  const n = Number(s)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export function ProductionPage() {
  const {
    store,
    bands,
    productionEntries,
    eggMovements,
    headcountChanges,
    farmEvents,
    settings,
  } = useData()
  const { push } = useToast()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { eggsPerTray } = settings

  const activeBands = useMemo(() => bands.filter((b) => b.status === 'active'), [bands])
  const today = todayISO()

  // ---------- Saisie ----------
  const [date, setDate] = useState(today)
  const [rows, setRows] = useState<Record<string, RowState>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  // Saisie existante en cours de modification (via l'historique) ; null = nouvelle saisie.
  const [editing, setEditing] = useState<ProductionEntry | null>(null)

  // Le formulaire part vide : chaque enregistrement ajoute une saisie
  // (plusieurs saisies par jour et par bande s'additionnent). Une bande
  // mixte a deux sous-lignes, une par couleur de lot.
  useEffect(() => {
    const next: Record<string, RowState> = {}
    for (const b of activeBands) {
      for (const c of slotsOf(b)) {
        const k = rowKey(b.id, c)
        next[k] =
          editing && editing.bandId === b.id && lotColorOf(editing, b) === c
            ? toRow(editing, eggsPerTray)
            : { ...emptyRow }
      }
    }
    setRows(next)
    setRowErrors({})
  }, [date, activeBands, editing, eggsPerTray])

  const setRow = (bandId: string, patch: Partial<RowState>) => {
    setRows((prev) => ({ ...prev, [bandId]: { ...(prev[bandId] ?? emptyRow), ...patch } }))
    setRowErrors((prev) => ({ ...prev, [bandId]: '' }))
  }

  const onQuick = (bandId: string, value: string) => {
    const eggs = parsePO(value, eggsPerTray)
    if (eggs !== null) {
      const trays = Math.floor(eggs / eggsPerTray)
      const loose = eggs % eggsPerTray
      setRow(bandId, { quick: value, trays: String(trays), loose: String(loose) })
    } else {
      setRow(bandId, { quick: value })
    }
  }

  const convertLoose = (bandId: string) => {
    setRows((prev) => {
      const r = prev[bandId] ?? emptyRow
      const loose = Number(r.loose) || 0
      const extra = Math.floor(loose / eggsPerTray)
      const rest = loose % eggsPerTray
      return {
        ...prev,
        [bandId]: {
          ...r,
          trays: String((Number(r.trays) || 0) + extra),
          loose: String(rest),
        },
      }
    })
  }

  const validateAndCollect = (): {
    bandId: string
    eggColor: EggColor | null
    trays: number
    looseEggs: number
    brokenEggs: number
    entryId?: string
  }[] | null => {
    const errors: Record<string, string> = {}
    const out: {
      bandId: string
      eggColor: EggColor | null
      trays: number
      looseEggs: number
      brokenEggs: number
      entryId?: string
    }[] = []
    for (const b of activeBands) {
      for (const c of slotsOf(b)) {
        const k = rowKey(b.id, c)
        const r = rows[k] ?? emptyRow
        const trays = toInt(r.trays)
        const loose = toInt(r.loose)
        const broken = toInt(r.broken)
        if (trays === null || loose === null || broken === null) {
          errors[k] = 'Valeurs invalides (entiers positifs ou nuls).'
          continue
        }
        const editId =
          editing && editing.bandId === b.id && lotColorOf(editing, b) === c ? editing.id : undefined
        // Une sous-ligne restée à zéro n'est pas enregistrée (sauf modification).
        if (!editId && trays === 0 && loose === 0 && broken === 0) continue
        const norm =
          loose >= eggsPerTray
            ? { trays: trays + Math.floor(loose / eggsPerTray), looseEggs: loose % eggsPerTray }
            : { trays, looseEggs: loose }
        out.push({
          bandId: b.id,
          eggColor: c,
          trays: norm.trays,
          looseEggs: norm.looseEggs,
          brokenEggs: broken,
          entryId: editId,
        })
      }
    }
    setRowErrors(errors)
    return Object.keys(errors).length === 0 ? out : null
  }

  const doSave = async () => {
    if (!store) return
    const items = validateAndCollect()
    if (!items) return
    if (items.length === 0) {
      push('Rien à enregistrer : aucune valeur saisie.', 'info')
      return
    }
    for (const it of items) {
      await store.recordProduction({ ...it, date })
    }
    push('Production enregistrée', 'success')
    setEditing(null)
  }

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault()
    void doSave()
  }

  // ---------- Historique ----------
  const [range, setRange] = useState<DateRange>(() => ({ from: addDays(today, -29), to: today }))
  const [bandFilter, setBandFilter] = useState<string>('all')

  const history = useMemo(() => {
    return productionEntries
      .filter((e) => e.date >= range.from && e.date <= range.to)
      .filter((e) => bandFilter === 'all' || e.bandId === bandFilter)
      .sort((a, b) => (a.date < b.date ? 1 : -1))
  }, [productionEntries, range, bandFilter])

  const startEdit = (e: ProductionEntry) => {
    setEditing(e)
    setDate(e.date)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const [confirmDelete, setConfirmDelete] = useState<ProductionEntry | null>(null)

  const deleteEntry = async () => {
    if (!store || !confirmDelete) return
    await store.remove('productionEntries', confirmDelete.id)
    for (const m of eggMovements.filter((x) => x.sourceId === confirmDelete.id)) {
      await store.remove('eggMovements', m.id)
    }
    push('Saisie supprimée', 'success')
    setConfirmDelete(null)
  }

  const exportCSV = () => {
    const header = 'Date;Bande;Couleur;Plateaux;Œufs détachés;Cassés;Total œufs;Taux de ponte %\n'
    const lines = history.map((e) => {
      const band = bandById(bands, e.bandId)
      const rate = entryLayingRate(e, band, headcountChanges, eggsPerTray)
      const sains = e.trays * eggsPerTray + e.looseEggs
      return [
        e.date,
        band?.name ?? e.bandId,
        lotColorOf(e, band) ? EGG_COLOR_LABEL[lotColorOf(e, band)!] : '',
        e.trays,
        e.looseEggs,
        e.brokenEggs,
        sains + e.brokenEggs,
        rate === null ? '' : rate.toFixed(2),
      ].join(';')
    })
    const blob = new Blob(['﻿' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `production-${range.from}-${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
    push('Export CSV téléchargé', 'success')
  }

  // ---------- Événements ----------
  const [eventModal, setEventModal] = useState<null | { edit: FarmEvent | null }>(null)
  const [evDate, setEvDate] = useState(today)
  const [evBand, setEvBand] = useState('')
  const [evTitle, setEvTitle] = useState('')
  const [evNote, setEvNote] = useState('')
  const [evError, setEvError] = useState('')
  const eventFormRef = useRef<HTMLFormElement>(null)

  const openEventCreate = () => {
    setEventModal({ edit: null })
    setEvDate(today)
    setEvBand('')
    setEvTitle('')
    setEvNote('')
    setEvError('')
  }
  const openEventEdit = (ev: FarmEvent) => {
    setEventModal({ edit: ev })
    setEvDate(ev.date)
    setEvBand(ev.bandId ?? '')
    setEvTitle(ev.title)
    setEvNote(ev.note)
    setEvError('')
  }

  const saveEvent = async (e: FormEvent) => {
    e.preventDefault()
    if (!store || !eventModal) return
    if (!evTitle.trim()) {
      setEvError('Le titre est obligatoire.')
      return
    }
    const payload = {
      date: evDate,
      bandId: evBand || null,
      title: evTitle.trim(),
      note: evNote.trim(),
    }
    if (eventModal.edit) {
      await store.update('farmEvents', eventModal.edit.id, payload)
      push('Événement modifié', 'success')
    } else {
      await store.create('farmEvents', { id: crypto.randomUUID(), ...payload })
      push('Événement ajouté', 'success')
    }
    setEventModal(null)
  }

  const deleteEvent = async (ev: FarmEvent) => {
    if (!store) return
    await store.remove('farmEvents', ev.id)
    push('Événement supprimé', 'success')
  }

  // Action rapide (?action=event)
  useEffect(() => {
    if (searchParams.get('action') === 'event') {
      openEventCreate()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // Total en direct de toutes les bandes (sains + cassés), toutes couleurs.
  const grandTotalEggs = useMemo(() => {
    let total = 0
    for (const b of activeBands) {
      for (const c of slotsOf(b)) {
        const r = rows[rowKey(b.id, c)] ?? emptyRow
        const trays = Number(r.trays) || 0
        const loose = Number(r.loose) || 0
        const broken = Number(r.broken) || 0
        total += trays * eggsPerTray + Math.min(loose, eggsPerTray - 1) + broken
      }
    }
    return total
  }, [rows, activeBands, eggsPerTray])

  // ---------- Stats ----------
  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const stockTotal = [...stocks.values()].reduce((a, b) => a + b, 0)
  const todayByDate = productionByDate(productionEntries, eggsPerTray).get(today)
  const broken7 = brokenTotal(
    productionEntries.filter((e) => e.date >= addDays(today, -6) && e.date <= today),
  )
  const avgRate = useMemo(
    () => averageLayingRate(productionEntries, bands, headcountChanges, eggsPerTray),
    [productionEntries, bands, headcountChanges, eggsPerTray],
  )

  if (activeBands.length === 0) {
    return (
      <div className="max-w-3xl">
        <Reveal delay={0}>
          <GlassCard className="p-10 flex flex-col items-center text-center gap-4">
            <h2 className="text-lg font-bold">Aucune bande active</h2>
            <p className="text-sm text-secondary max-w-sm">
              Créez d’abord une bande pour pouvoir saisir la production.
            </p>
            <Button onClick={() => navigate('/bandes')}>Aller aux bandes</Button>
          </GlassCard>
        </Reveal>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <StatCard
          label="Production du jour"
          icon={<IconProduction width={20} height={20} />}
          tone="ok"
          value={todayByDate ? formatPO(todayByDate.healthy, eggsPerTray) : '—'}
          revealDelay={0}
        />
        <StatCard
          label="Stock d’œufs sains"
          icon={<IconStock width={20} height={20} />}
          tone="neutral"
          value={stockTotal > 0 ? formatPO(stockTotal, eggsPerTray) : '—'}
          revealDelay={55}
        />
        <StatCard
          label="Cassés (7 derniers jours)"
          icon={<IconExpenses width={20} height={20} />}
          tone="warn"
          value={productionEntries.length === 0 ? '—' : broken7}
          revealDelay={110}
        />
        <StatCard
          label="Taux de ponte moyen"
          icon={<IconProduction width={20} height={20} />}
          tone="ok"
          value={avgRate === null ? '—' : `${avgRate.toFixed(1)} %`}
          revealDelay={165}
        />
      </div>

      {/* Saisie */}
      <Reveal delay={220}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Saisir la production</h2>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Date
              <input
                type="date"
                className="field-input"
                value={date}
                max={today}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            {activeBands.map((b) => {
              const colors = slotsOf(b)
              const isMixte = b.eggColor === 'mixte'
              // Totaux de la bande, toutes couleurs confondues.
              let bandSains = 0
              let bandBroken = 0
              const colorTotals = colors.map((c) => {
                const r = rows[rowKey(b.id, c)] ?? emptyRow
                const trays = Number(r.trays) || 0
                const loose = Number(r.loose) || 0
                const broken = Number(r.broken) || 0
                const sains = trays * eggsPerTray + Math.min(loose, eggsPerTray - 1)
                bandSains += sains
                bandBroken += broken
                return { color: c, sains, broken, total: sains + broken }
              })
              const bandEggs = bandSains + bandBroken
              const bandRate = draftRate(b, null, bandEggs, headcountChanges, date)

              const renderFields = (color: EggColor | null) => {
                const k = rowKey(b.id, color)
                const r = rows[k] ?? emptyRow
                const trays = Number(r.trays) || 0
                const loose = Number(r.loose) || 0
                const broken = Number(r.broken) || 0
                const sains = trays * eggsPerTray + Math.min(loose, eggsPerTray - 1)
                const eggs = sains + broken
                const rate = draftRate(b, color, eggs, headcountChanges, date)
                const looseOverflow = loose >= eggsPerTray
                const ct = colorTotals.find((t) => t.color === color)
                return (
                  <div key={k} className="flex flex-col gap-3">
                    {isMixte ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold"><EggTag color={color!} /></p>
                        <p className="text-xs text-secondary tabular-nums">
                          {ct && ct.total > 0
                            ? `${formatPO(ct.sains, eggsPerTray)} sains · ${ct.broken} cassés · ${formatPO(ct.total, eggsPerTray)} total`
                            : 'Aucune saisie'}
                        </p>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {!isMixte ? (
                        <p className="text-xs text-secondary">
                          {rate === null ? (
                            'Renseigne l’effectif de la bande pour voir le taux de ponte.'
                          ) : rate > 100 ? (
                            <span className="alert tone-warn">Taux supérieur à 100 % — vérifie l’effectif de la bande ou la saisie</span>
                          ) : (
                            `Taux de ponte : ${rate.toFixed(1)} %`
                          )}
                        </p>
                      ) : color ? (
                        <p className="text-xs text-secondary">
                          {rate === null ? (
                            'Effectif de cette couleur non renseigné.'
                          ) : rate > 100 ? (
                            <span className="alert tone-warn">Taux supérieur à 100 % — vérifie l’effectif ou la saisie</span>
                          ) : (
                            `Taux de ponte : ${rate.toFixed(1)} %`
                          )}
                        </p>
                      ) : null}
                      {isMixte ? null : (
                        <p className="text-sm tabular-nums text-secondary">
                          Sains {formatPO(sains, eggsPerTray)} · Cassés {broken} · Total{' '}
                          {formatPO(sains + broken, eggsPerTray)} ({sains + broken} œufs)
                        </p>
                      )}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      {/* Téléphone : saisie rapide en grand, puis 3 champs sur une rangée */}
                      <div className="col-span-2 md:col-span-1">
                        <Field
                          label="Saisie rapide"
                          inputMode="text"
                          enterKeyHint="done"
                          className="!text-lg font-semibold"
                          value={r.quick}
                          onChange={(e) => onQuick(k, e.target.value)}
                          placeholder="46P22"
                        />
                      </div>
                      <div className="col-span-2 grid grid-cols-3 gap-3 md:contents">
                        <Field
                          label="Plateaux"
                          type="number"
                          inputMode="numeric"
                          enterKeyHint="next"
                          min={0}
                          step={1}
                          value={r.trays}
                          onChange={(e) => setRow(k, { trays: e.target.value, quick: '' })}
                          error={rowErrors[k]}
                        />
                        <Field
                          label="Œufs détachés"
                          type="number"
                          inputMode="numeric"
                          enterKeyHint="next"
                          min={0}
                          step={1}
                          value={r.loose}
                          onChange={(e) => setRow(k, { loose: e.target.value, quick: '' })}
                        />
                        <Field
                          label="Cassés"
                          type="number"
                          inputMode="numeric"
                          enterKeyHint="done"
                          min={0}
                          step={1}
                          value={r.broken}
                          onChange={(e) => setRow(k, { broken: e.target.value, quick: '' })}
                        />
                      </div>
                      <div className="col-span-2 md:col-span-1 flex items-end">
                        {looseOverflow ? (
                          <Button type="button" variant="outline" className="!py-2 text-xs" onClick={() => convertLoose(k)}>
                            Convertir en plateau
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {looseOverflow ? (
                      <p className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                        Les œufs détachés dépassent {eggsPerTray - 1} : conversion en plateau proposée.
                      </p>
                    ) : null}
                  </div>
                )
              }

              return (
                <div
                  key={b.id}
                  className="rounded-2xl p-4 flex flex-col gap-3"
                  style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold flex items-center gap-2 flex-wrap">
                        {b.name}
                        <BandTag band={b} />
                      </p>
                      {isMixte ? (
                        <p className="text-xs text-secondary">
                          {bandRate === null ? (
                            'Renseigne les effectifs par couleur pour voir le taux de ponte.'
                          ) : bandRate > 100 ? (
                            <span className="alert tone-warn">Taux supérieur à 100 % — vérifie les effectifs ou les saisies</span>
                          ) : (
                            `Taux de ponte de la bande : ${bandRate.toFixed(1)} %`
                          )}
                        </p>
                      ) : null}
                    </div>
                    {isMixte ? (
                      <p className="text-sm tabular-nums text-secondary">
                        {colorTotals
                          .filter((t) => t.color && t.total > 0)
                          .map((t) => `${formatPO(t.total, eggsPerTray)} ${t.color === 'roux' ? 'roux' : 'blanc'}`)
                          .join(' · ') || 'Aucune saisie'}
                      </p>
                    ) : null}
                  </div>
                  {isMixte ? (
                    <div className="flex flex-col gap-4">
                      {colors.map((c) => renderFields(c))}
                    </div>
                  ) : (
                    renderFields(colors[0])
                  )}
                </div>
              )
            })}
            {/* Pied : total en direct + Enregistrer (fixe en bas sur téléphone) */}
            <div
              className="prod-footer sticky z-[var(--z-content)] flex items-center justify-between gap-3 rounded-2xl px-4 py-3 md:static md:p-0"
              style={{
                bottom: 'calc(var(--mobile-nav-h, 60px) + env(safe-area-inset-bottom, 0px) + 12px)',
              }}
            >
              <p className="text-sm tabular-nums min-w-0">
                Total{' '}
                <span className="font-bold">{formatPO(grandTotalEggs, eggsPerTray)}</span>
                <span className="text-secondary"> ({grandTotalEggs.toLocaleString('fr-FR')} œufs)</span>
              </p>
              <Button type="submit">Enregistrer</Button>
            </div>
          </form>
        </GlassCard>
      </Reveal>

      {/* Évolution vs veille */}
      <Reveal delay={275}>
        <GlassCard className="p-5">
          <h2 className="font-bold mb-3">Évolution par rapport à la veille</h2>
          <ul className="flex flex-wrap gap-3">
            {activeBands.map((b) => {
              const d = diffVsPreviousDay(productionEntries, b.id, today, eggsPerTray)
              return (
                <li key={b.id} className="chip">
                  {b.name} :{' '}
                  {d === null ? '—' : `${d >= 0 ? '+' : ''}${d.toFixed(1)} plateau${Math.abs(d) > 1 ? 'x' : ''}`}
                </li>
              )
            })}
          </ul>
        </GlassCard>
      </Reveal>

      {/* Historique */}
      <Reveal delay={330}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Historique des saisies</h2>
            <Button variant="outline" onClick={exportCSV} disabled={history.length === 0}>
              Exporter CSV
            </Button>
          </div>
          <div className="flex flex-col gap-4 mb-4">
            <DateRangePicker value={range} onChange={setRange} />
            <Segmented
              ariaLabel="Filtrer par bande"
              value={bandFilter}
              onChange={setBandFilter}
              options={[
                { value: 'all', label: 'Toutes' },
                ...activeBands.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <DataTable<ProductionEntry>
            columns={[
              { key: 'date', header: 'Date', render: (e) => formatDateFR(e.date) },
              {
                key: 'bande',
                header: 'Bande',
                role: 'title',
                render: (e) => bandById(bands, e.bandId)?.name ?? '—',
              },
              {
                key: 'couleur',
                header: 'Couleur',
                render: (e) => {
                  const c = lotColorOf(e, bandById(bands, e.bandId))
                  return c ? <EggTag color={c} className="text-secondary text-sm" /> : '—'
                },
              },
              { key: 'p', header: 'Plateaux', render: (e) => <span className="tabular-nums">{e.trays}</span> },
              { key: 'o', header: 'Œufs', render: (e) => <span className="tabular-nums">{e.looseEggs}</span> },
              { key: 'c', header: 'Cassés', render: (e) => <span className="tabular-nums">{e.brokenEggs}</span> },
              {
                key: 't',
                header: 'Total',
                role: 'amount',
                render: (e) => {
                  const sains = e.trays * eggsPerTray + e.looseEggs
                  return (
                    <span className="tabular-nums font-semibold">
                      {formatPO(sains + e.brokenEggs, eggsPerTray)}
                      <span className="text-secondary font-normal"> ({sains + e.brokenEggs})</span>
                    </span>
                  )
                },
              },
              {
                key: 'taux',
                header: 'Taux de ponte',
                render: (e) => {
                  const rate = entryLayingRate(e, bandById(bands, e.bandId), headcountChanges, eggsPerTray)
                  if (rate === null) return <span className="text-secondary">—</span>
                  if (rate > 100) {
                    return (
                      <span className="alert tone-warn" title="Vérifie l’effectif de la bande ou la saisie">
                        Taux supérieur à 100 %
                      </span>
                    )
                  }
                  return <span className="tabular-nums">{rate.toFixed(1)} %</span>
                },
              },
              {
                key: 'actions',
                header: '',
                render: (e) => (
                  <div className="flex gap-2">
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => startEdit(e)}>
                      Modifier
                    </Button>
                    <Button
                      variant="outline"
                      className="!py-1 !px-2.5 text-xs"
                      onClick={() => setConfirmDelete(e)}
                    >
                      Supprimer
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={history}
            rowKey={(e) => e.id}
            emptyMessage="Aucune saisie sur la période"
          />
        </GlassCard>
      </Reveal>

      {/* Événements */}
      <Reveal delay={385}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Événements</h2>
            <Button variant="outline" onClick={openEventCreate}>
              + Ajouter un événement
            </Button>
          </div>
          {farmEvents.length === 0 ? (
            <p className="text-sm text-secondary py-4 text-center">Aucun événement pour l’instant.</p>
          ) : (
            <ul className="flex flex-col">
              {[...farmEvents]
                .sort((a, b) => (a.date < b.date ? 1 : -1))
                .map((ev) => (
                  <li
                    key={ev.id}
                    className="py-3 flex flex-wrap items-center gap-3 border-t border-(--glass-border) first:border-t-0"
                  >
                    <span className="text-sm tabular-nums w-24 shrink-0">{formatDateFR(ev.date)}</span>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm">{ev.title}</p>
                      <p className="text-xs text-secondary">
                        {ev.bandId ? (bandById(bands, ev.bandId)?.name ?? '—') : 'Toute la ferme'}
                        {ev.note ? ` · ${ev.note}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openEventEdit(ev)}>
                        Modifier
                      </Button>
                      <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => void deleteEvent(ev)}>
                        Supprimer
                      </Button>
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </GlassCard>
      </Reveal>

      {/* Modales */}
      <Modal
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Supprimer la saisie ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void deleteEntry()}>
              Supprimer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          La saisie du {confirmDelete ? formatDateFR(confirmDelete.date) : ''} pour{' '}
          {confirmDelete ? (bandById(bands, confirmDelete.bandId)?.name ?? '') : ''} sera supprimée,
          ainsi que les mouvements associés.
        </p>
      </Modal>

      <Modal
        open={eventModal !== null}
        onClose={() => setEventModal(null)}
        title={eventModal?.edit ? 'Modifier l’événement' : 'Nouvel événement'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEventModal(null)}>Annuler</Button>
            <Button type="button" onClick={() => eventFormRef.current?.requestSubmit()}>{eventModal?.edit ? 'Enregistrer' : 'Ajouter'}</Button>
          </div>
        }
      >
        <form ref={eventFormRef} onSubmit={(e) => void saveEvent(e)} className="flex flex-col gap-4" noValidate>
          <Field
            label="Date"
            type="date"
            value={evDate}
            max={today}
            onChange={(e) => setEvDate(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ev-band" className="text-sm font-semibold">
              Bande (facultatif)
            </label>
            <select
              id="ev-band"
              className="field-input"
              value={evBand}
              onChange={(e) => setEvBand(e.target.value)}
            >
              <option value="">Toute la ferme</option>
              {bands.map((b) => (
                <option key={b.id} value={b.id}>
                  {bandOptionLabel(b)}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="Titre"
            value={evTitle}
            onChange={(e) => setEvTitle(e.target.value)}
            error={evError}
            placeholder="Ex. : changement de local, changement d’aliment, maladie, arrivée d’une bande"
            required
          />
          <Field
            label="Note (facultatif)"
            value={evNote}
            onChange={(e) => setEvNote(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  )
}
