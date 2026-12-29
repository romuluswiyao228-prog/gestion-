import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { DataTable } from '../components/ui/DataTable'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { useToast } from '../components/ui/toast-context'
import { bandLotColor, lotColorOf, stockByBand, stockOf } from '../lib/calc'
import { formatDateFR, todayISO } from '../lib/dates'
import { formatPO, parsePO } from '../lib/format'
import { useData } from '../data/hooks'
import { SuppliesPanel } from '../components/SuppliesPanel'
import { EggDots, EggTag } from '../components/EggTag'
import { EGG_COLOR_LABEL } from '../lib/labels'
import type { EggColor, EggMovement, MovementKind } from '../data/types'

const MOTIF_TO_KIND: Record<string, MovementKind> = {
  casse: 'casse',
  perte: 'perte',
  don: 'don',
}
const KIND_LABEL: Record<string, string> = {
  ponte: 'Ponte',
  casse: 'Cassé',
  vente: 'Vente',
  perte: 'Perdu',
  don: 'Don',
  ajustement: 'Ajustement',
  incubation: 'Incubation',
}
const MOTIF_LABEL: Record<string, string> = { casse: 'Cassé', perte: 'Perdu', don: 'Don' }

type Motif = keyof typeof MOTIF_TO_KIND

export function StocksPage() {
  const { store, bands, eggMovements, settings } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const { eggsPerTray } = settings
  const today = todayISO()

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const stockTotal = [...stocks.values()].reduce((a, b) => a + b, 0)

  // Stock par couleur pour les bandes mixtes.
  const colorStocks = useMemo(() => {
    const map = new Map<string, Record<EggColor, number>>()
    for (const b of bands) {
      if (b.eggColor === 'mixte') {
        map.set(b.id, {
          roux: stockOf(eggMovements, b.id, 'roux', bands),
          blanc: stockOf(eggMovements, b.id, 'blanc', bands),
        })
      }
    }
    return map
  }, [eggMovements, bands])

  // ---------- Sortie de stock ----------
  const [exitOpen, setExitOpen] = useState(false)
  const exitFormRef = useRef<HTMLFormElement>(null)
  const [exBand, setExBand] = useState('')
  const [exColor, setExColor] = useState<EggColor | ''>('')
  const [exPO, setExPO] = useState('')
  const [exTrays, setExTrays] = useState('')
  const [exLoose, setExLoose] = useState('')
  const [exMotif, setExMotif] = useState<Motif>('casse')
  const [exDate, setExDate] = useState(today)
  const [exNote, setExNote] = useState('')
  const [exError, setExError] = useState('')

  const openExit = () => {
    const first = bands[0]
    setExBand(first?.id ?? '')
    setExColor(first?.eggColor === 'mixte' ? 'roux' : '')
    setExPO('')
    setExTrays('')
    setExLoose('')
    setExMotif('casse')
    setExDate(today)
    setExNote('')
    setExError('')
    setExitOpen(true)
  }

  useEffect(() => {
    if (searchParams.get('tab') === 'appro') return // géré par SuppliesPanel
    if (searchParams.get('action') === 'sortie') {
      openExit()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const parsedPOQty = parsePO(exPO, eggsPerTray)
  const traysNum = exTrays.trim() === '' ? 0 : Number(exTrays)
  const looseNum = exLoose.trim() === '' ? 0 : Number(exLoose)
  const fieldsQty =
    Number.isInteger(traysNum) && traysNum >= 0 && Number.isInteger(looseNum) && looseNum >= 0
      ? traysNum * eggsPerTray + looseNum
      : null
  const parsedQty = parsedPOQty ?? (fieldsQty !== null && fieldsQty > 0 ? fieldsQty : null)
  const exitBand = bands.find((b) => b.id === exBand)
  const exitColor: EggColor | null =
    exitBand?.eggColor === 'mixte' ? (exColor === 'blanc' ? 'blanc' : exColor === 'roux' ? 'roux' : null) : bandLotColor(exitBand)
  const bandStock =
    exitColor && exBand
      ? stockOf(eggMovements, exBand, exitColor, bands)
      : exBand
        ? (stocks.get(exBand) ?? 0)
        : 0
  const exceeds = parsedQty !== null && parsedQty > bandStock

  const saveExit = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!exBand) {
      setExError('Choisissez une bande.')
      return
    }
    if (!exitColor) {
      setExError('Choisissez la couleur des œufs : cette bande est mixte (roux et blanc).')
      return
    }
    if (parsedQty === null || parsedQty <= 0) {
      setExError('Quantité invalide (format 46P22, par exemple).')
      return
    }
    if (parsedQty > bandStock) {
      setExError('La quantité dépasse le stock d’œufs sains de la bande.')
      return
    }
    await store.create('eggMovements', {
      id: crypto.randomUUID(),
      date: exDate,
      bandId: exBand,
      eggColor: exitColor,
      kind: MOTIF_TO_KIND[exMotif],
      eggs: -parsedQty,
      note: exNote.trim() || MOTIF_LABEL[exMotif],
      sourceId: null,
    })
    push('Sortie enregistrée', 'success')
    setExitOpen(false)
  }

  // ---------- Historique ----------
  const [kindFilter, setKindFilter] = useState<string>('all')
  const movements = useMemo(() => {
    return [...eggMovements]
      .filter((m) => kindFilter === 'all' || m.kind === kindFilter)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  }, [eggMovements, kindFilter])

  const bandName = (id: string) => bands.find((b) => b.id === id)?.name ?? '—'

  const [tab, setTab] = useState<'oeufs' | 'appro'>(() =>
    searchParams.get('tab') === 'appro' ? 'appro' : 'oeufs',
  )

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Segmented
        ariaLabel="Section du stock"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'oeufs', label: 'Œufs' },
          { value: 'appro', label: 'Approvisionnements' },
        ]}
      />
      {tab === 'appro' ? <SuppliesPanel /> : null}
      {tab === 'oeufs' ? (
      <>
      {/* Stock par bande */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <Reveal delay={0} className="col-span-2 lg:col-span-4">
          <GlassCard className="p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-secondary">Stock total d’œufs sains</p>
              <p className="text-2xl font-bold tabular-nums">
                {stockTotal > 0 ? formatPO(stockTotal, eggsPerTray) : '—'}
                {stockTotal > 0 ? (
                  <span className="ml-2 text-sm font-semibold text-secondary">
                    ({stockTotal.toLocaleString('fr-FR')} œufs)
                  </span>
                ) : null}
              </p>
            </div>
            <Button onClick={openExit} disabled={bands.length === 0}>
              + Sortie de stock
            </Button>
          </GlassCard>
        </Reveal>
        {bands.map((b, i) => {
          const s = stocks.get(b.id) ?? 0
          const cs = colorStocks.get(b.id)
          return (
            <Reveal key={b.id} delay={55 * (i + 1)}>
              <GlassCard className="p-4">
                <p className="text-sm font-semibold truncate">{b.name}</p>
                {b.eggColor === 'mixte' && cs ? (
                  <>
                    <p className="text-base font-bold tabular-nums mt-1">
                      {cs.roux > 0 ? formatPO(cs.roux, eggsPerTray) : '—'}
                      <span className="ml-1 text-xs font-semibold text-secondary">roux</span>
                    </p>
                    <p className="text-base font-bold tabular-nums">
                      {cs.blanc > 0 ? formatPO(cs.blanc, eggsPerTray) : '—'}
                      <span className="ml-1 text-xs font-semibold text-secondary">blanc</span>
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xl font-bold tabular-nums mt-1">
                      {s > 0 ? formatPO(s, eggsPerTray) : '—'}
                    </p>
                    {s > 0 ? (
                      <p className="text-xs text-secondary tabular-nums">
                        {s.toLocaleString('fr-FR')} œufs
                      </p>
                    ) : null}
                  </>
                )}
              </GlassCard>
            </Reveal>
          )
        })}
      </div>

      {bands.length === 0 ? (
        <Reveal delay={110}>
          <GlassCard className="p-10 flex flex-col items-center text-center gap-4">
            <h2 className="text-lg font-bold">Aucune bande</h2>
            <p className="text-sm text-secondary max-w-sm">
              Créez d’abord une bande pour gérer les stocks.
            </p>
          </GlassCard>
        </Reveal>
      ) : null}

      {/* Historique des mouvements */}
      <Reveal delay={165}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Mouvements de stock</h2>
          </div>
          <div className="mb-4">
            <Segmented
              ariaLabel="Filtrer par motif"
              value={kindFilter}
              onChange={setKindFilter}
              options={[
                { value: 'all', label: 'Tous' },
                { value: 'ponte', label: 'Pondu' },
                { value: 'casse', label: 'Cassé' },
                { value: 'vente', label: 'Vente' },
                { value: 'perte', label: 'Perte' },
                { value: 'don', label: 'Don' },
                { value: 'ajustement', label: 'Ajustement' },
                { value: 'incubation', label: 'Incubation' },
              ]}
            />
          </div>
          <DataTable<EggMovement>
            columns={[
              { key: 'date', header: 'Date', render: (m) => formatDateFR(m.date) },
              { key: 'bande', header: 'Bande', role: 'title', render: (m) => bandName(m.bandId) },
              {
                key: 'couleur',
                header: 'Couleur',
                render: (m) => {
                  const c = lotColorOf(m, bands.find((b) => b.id === m.bandId))
                  return c ? <EggTag color={c} className="text-secondary text-sm" /> : '—'
                },
              },
              {
                key: 'motif',
                header: 'Motif',
                render: (m) => <span className="font-semibold">{KIND_LABEL[m.kind] ?? m.kind}</span>,
              },
              {
                key: 'qte',
                header: 'Quantité',
                role: 'amount',
                render: (m) => (
                  <span className="tabular-nums font-semibold">
                    {m.eggs >= 0 ? '+' : '−'}
                    {formatPO(Math.abs(m.eggs), eggsPerTray)}
                    <span className="text-secondary font-normal">
                      {' '}({Math.abs(m.eggs).toLocaleString('fr-FR')} œufs)
                    </span>
                  </span>
                ),
              },
              { key: 'note', header: 'Note', render: (m) => <span className="text-secondary">{m.note}</span> },
            ]}
            rows={movements}
            rowKey={(m) => m.id}
            emptyMessage="Aucun mouvement pour l’instant"
          />
        </GlassCard>
      </Reveal>

      {/* Modale sortie */}
      <Modal
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Sortie de stock"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setExitOpen(false)}>Annuler</Button>
            <Button type="button" onClick={() => exitFormRef.current?.requestSubmit()}>Enregistrer</Button>
          </div>
        }
      >
        <form ref={exitFormRef} onSubmit={(e) => void saveExit(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ex-band" className="text-sm font-semibold">
              Bande
            </label>
            <select
              id="ex-band"
              className="field-input"
              value={exBand}
              onChange={(e) => {
                setExBand(e.target.value)
                const nb = bands.find((b) => b.id === e.target.value)
                setExColor(nb?.eggColor === 'mixte' ? 'roux' : '')
              }}
            >
              {bands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {exitBand?.eggColor === 'mixte' ? (
              <div className="flex gap-2 mt-1" role="radiogroup" aria-label="Couleur des œufs">
                {(['roux', 'blanc'] as EggColor[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={exColor === c}
                    className="chip cursor-pointer"
                    style={
                      exColor === c
                        ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                        : undefined
                    }
                    onClick={() => setExColor(c)}
                  >
                    <EggDots color={c} size={9} />
                    {EGG_COLOR_LABEL[c]}
                  </button>
                ))}
              </div>
            ) : null}
            {exBand ? (
              <p className="text-xs text-secondary tabular-nums">
                Stock disponible : {bandStock > 0 ? formatPO(bandStock, eggsPerTray) : '—'} (
                {bandStock.toLocaleString('fr-FR')} œufs)
                {exitBand?.eggColor === 'mixte' && exitColor ? (
                  <>
                    {' — '}
                    <EggTag color={exitColor} />
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
          <Field
            label="Quantité (format 46P22)"
            inputMode="text"
            value={exPO}
            onChange={(e) => {
              setExPO(e.target.value)
              setExTrays('')
              setExLoose('')
              setExError('')
            }}
            placeholder="46P22"
            error={exError || (exceeds ? 'La quantité dépasse le stock disponible.' : undefined)}
          />
          <p className="text-xs text-secondary -mt-2">ou</p>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Plateaux"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={exTrays}
              onChange={(e) => {
                setExTrays(e.target.value)
                setExPO('')
                setExError('')
              }}
            />
            <Field
              label="Œufs détachés"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={exLoose}
              onChange={(e) => {
                setExLoose(e.target.value)
                setExPO('')
                setExError('')
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="ex-motif-label">
              Motif
            </span>
            <div className="flex gap-2" role="radiogroup" aria-labelledby="ex-motif-label">
              {(Object.keys(MOTIF_LABEL) as Motif[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={exMotif === m}
                  className="chip cursor-pointer"
                  style={
                    exMotif === m
                      ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                      : undefined
                  }
                  onClick={() => setExMotif(m)}
                >
                  {MOTIF_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
          <Field
            label="Date"
            type="date"
            value={exDate}
            max={today}
            onChange={(e) => setExDate(e.target.value)}
            required
          />
          <Field
            label="Note (facultatif)"
            value={exNote}
            onChange={(e) => setExNote(e.target.value)}
          />
        </form>
      </Modal>
      </>
      ) : null}
    </div>
  )
}
