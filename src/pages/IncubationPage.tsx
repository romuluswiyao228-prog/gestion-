import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import { bandLotColor, fertilityPct, hatchRate, incubationDaysLeft, stockByBand, stockOf } from '../lib/calc'
import { bandOptionLabel, EGG_COLOR_LABEL } from '../lib/labels'
import { EggDots } from '../components/EggTag'
import { formatDateFR, todayISO } from '../lib/dates'
import { formatPO } from '../lib/format'
import type { EggColor, Incubation } from '../data/types'

export function IncubationPage() {
  const { store, bands, eggMovements, incubations, settings } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()
  const ept = settings.eggsPerTray

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      openStart()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const bandName = (id: string | null) =>
    id ? (bands.find((b) => b.id === id)?.name ?? '—') : '—'

  const enCours = useMemo(
    () => incubations.filter((i) => i.status === 'en_cours').sort((a, b) => (a.expectedHatchOn < b.expectedHatchOn ? -1 : 1)),
    [incubations],
  )
  const terminees = useMemo(
    () => incubations.filter((i) => i.status === 'terminee').sort((a, b) => (a.startedOn < b.startedOn ? 1 : -1)),
    [incubations],
  )

  // ---------- Modale démarrage ----------
  const [startOpen, setStartOpen] = useState(false)
  const [stBand, setStBand] = useState('')
  const [stColor, setStColor] = useState<EggColor | ''>('')
  const [stEggs, setStEggs] = useState('')
  const [stDate, setStDate] = useState(today)
  const [stDays, setStDays] = useState('21')
  const [stNote, setStNote] = useState('')
  const [stError, setStError] = useState('')

  function openStart() {
    setStBand(bands[0]?.id ?? '')
    setStColor('')
    setStEggs('')
    setStDate(today)
    setStDays('21')
    setStNote('')
    setStError('')
    setStartOpen(true)
  }

  const stBandObj = bands.find((b) => b.id === stBand) ?? null
  const stIsMixte = stBandObj?.eggColor === 'mixte'
  const stColorResolved: EggColor | null = stIsMixte
    ? stColor === 'roux' || stColor === 'blanc'
      ? stColor
      : null
    : bandLotColor(stBandObj)
  const stStock = stColorResolved
    ? stockOf(eggMovements, stBand, stColorResolved, bands)
    : stBand
      ? (stocks.get(stBand) ?? 0)
      : 0
  const stEggsNum = Number(stEggs)
  const stDaysNum = Number(stDays)

  const saveStart = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!stBand) { setStError('Choisissez une bande.'); return }
    if (stIsMixte && !stColorResolved) { setStError('Choisissez la couleur des œufs : cette bande est mixte (roux et blanc).'); return }
    if (!Number.isInteger(stEggsNum) || stEggsNum <= 0) { setStError('Nombre d’œufs invalide.'); return }
    if (!Number.isInteger(stDaysNum) || stDaysNum <= 0) { setStError('Durée invalide.'); return }
    if (stEggsNum > stStock) {
      setStError(`Stock insuffisant : il reste ${stStock} œufs (${formatPO(stStock, ept)}) pour cette bande.`)
      return
    }
    try {
      await store.startIncubation({
        bandId: stBand,
        eggColor: stColorResolved,
        eggsSet: stEggsNum,
        startedOn: stDate,
        incubationDays: stDaysNum,
        note: stNote.trim(),
      })
      push('Incubation démarrée', 'success')
      setStartOpen(false)
    } catch (err) {
      setStError(err instanceof Error ? err.message : 'Erreur')
    }
  }

  // ---------- Modales mirage / éclosion ----------
  const [mirageInc, setMirageInc] = useState<Incubation | null>(null)
  const [mirageCount, setMirageCount] = useState('')
  const [mirageError, setMirageError] = useState('')
  const [hatchInc, setHatchInc] = useState<Incubation | null>(null)
  const [hatchCount, setHatchCount] = useState('')
  const [hatchBandName, setHatchBandName] = useState('')
  const [hatchDate, setHatchDate] = useState(today)
  const [hatchError, setHatchError] = useState('')

  const openMirage = (inc: Incubation) => {
    setMirageInc(inc)
    setMirageCount(inc.fertileCount !== null ? String(inc.fertileCount) : String(inc.eggsSet))
    setMirageError('')
  }
  const saveMirage = async (e: FormEvent) => {
    e.preventDefault()
    if (!store || !mirageInc) return
    const n = Number(mirageCount)
    if (!Number.isInteger(n) || n < 0 || n > mirageInc.eggsSet) {
      setMirageError('Nombre de fertiles invalide.')
      return
    }
    try {
      await store.finishIncubation(mirageInc.id, { fertileCount: n })
      push('Mirage enregistré', 'success')
      setMirageInc(null)
    } catch (err) {
      setMirageError(err instanceof Error ? err.message : 'Erreur')
    }
  }

  const openHatch = (inc: Incubation) => {
    setHatchInc(inc)
    setHatchCount(inc.hatchedCount !== null ? String(inc.hatchedCount) : '')
    setHatchBandName('')
    setHatchDate(today)
    setHatchError('')
  }
  const saveHatch = async (e: FormEvent) => {
    e.preventDefault()
    if (!store || !hatchInc) return
    const n = Number(hatchCount)
    if (!Number.isInteger(n) || n < 0) {
      setHatchError('Nombre d’éclos invalide.')
      return
    }
    try {
      await store.finishIncubation(hatchInc.id, {
        hatchedCount: n,
        hatchOn: hatchDate,
        band: hatchBandName.trim() ? { name: hatchBandName.trim() } : null,
      })
      push('Éclosion enregistrée', 'success')
      setHatchInc(null)
    } catch (err) {
      setHatchError(err instanceof Error ? err.message : 'Erreur')
    }
  }

  const daysLeft = (inc: Incubation) => incubationDaysLeft(inc, today)

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          {incubations.length === 0
            ? 'Aucune incubation pour l’instant.'
            : `${enCours.length} en cours · ${terminees.length} terminée${terminees.length > 1 ? 's' : ''}`}
        </p>
        <Button onClick={openStart} disabled={bands.length === 0}>
          + Mettre en incubation
        </Button>
      </Reveal>

      {bands.length === 0 ? (
        <Reveal delay={55}>
          <GlassCard className="p-10 flex flex-col items-center text-center gap-4">
            <h2 className="text-lg font-bold">Aucune bande</h2>
            <p className="text-sm text-secondary max-w-sm">
              Créez d’abord une bande pour mettre des œufs en incubation.
            </p>
          </GlassCard>
        </Reveal>
      ) : null}

      {/* En cours */}
      <Reveal delay={110}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-4">En cours</h2>
          {enCours.length === 0 ? (
            <EmptyState
              title="Aucune incubation en cours"
              message="Mettez des œufs d’une bande en incubation pour suivre l’éclosion."
              action={<Button onClick={openStart}>Mettre en incubation</Button>}
            />
          ) : (
            <ul className="flex flex-col">
              {enCours.map((inc) => {
                const left = daysLeft(inc)
                const soon = left >= 0 && left <= 3
                const fert = inc.fertileCount !== null ? fertilityPct(inc.fertileCount, inc.eggsSet) : null
                return (
                  <li key={inc.id} className="py-3 border-t first:border-t-0" style={{ borderColor: 'var(--glass-border)' }}>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                          {bandName(inc.bandId)} · {inc.eggsSet} œufs
                          {soon ? (
                            <span
                              className="inline-block w-2 h-2 rounded-full shrink-0"
                              style={{
                                background: 'var(--accent)',
                                boxShadow: 'var(--glass-border) 0 0 0 3px',
                              }}
                              aria-label="Éclosion proche"
                            />
                          ) : null}
                        </p>
                        <p className="text-xs text-secondary">
                          Début {formatDateFR(inc.startedOn)} · {inc.incubationDays} jours
                          {' · '}Éclosion prévue {formatDateFR(inc.expectedHatchOn)}
                          {left >= 0 ? ` (J-${left})` : ` (dépassée de ${-left} j)`}
                          {fert !== null ? ` · fertilité ${fert.toFixed(0)} %` : ''}
                          {inc.note ? ` · ${inc.note}` : ''}
                        </p>
                      </div>
                      <div className="flex gap-1.5 flex-wrap">
                        <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openMirage(inc)}>Mirage</Button>
                        <Button className="!py-1 !px-2.5 text-xs" onClick={() => openHatch(inc)}>Éclosion</Button>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </GlassCard>
      </Reveal>

      {/* Historique */}
      <Reveal delay={165}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-4">Historique</h2>
          {terminees.length === 0 ? (
            <p className="text-sm text-secondary py-4 text-center">Aucune incubation terminée.</p>
          ) : (
            <DataTable<Incubation>
              columns={[
                { key: 'debut', header: 'Début', render: (i) => formatDateFR(i.startedOn) },
                { key: 'bande', header: 'Bande', role: 'title', render: (i) => bandName(i.bandId) },
                { key: 'mis', header: 'Mis', render: (i) => <span className="tabular-nums">{i.eggsSet}</span> },
                { key: 'fertiles', header: 'Fertiles', render: (i) => <span className="tabular-nums">{i.fertileCount ?? '—'}</span> },
                {
                  key: 'eclos',
                  header: 'Éclos',
                  render: (i) => {
                    const r = i.hatchedCount !== null ? hatchRate(i.hatchedCount, i.fertileCount, i.eggsSet) : null
                    return (
                      <span className="tabular-nums">
                        {i.hatchedCount ?? '—'}
                        {r ? <span className="text-secondary text-xs"> ({r.pct.toFixed(0)} % sur {r.base === 'fertiles' ? 'fertiles' : 'mis'})</span> : null}
                      </span>
                    )
                  },
                },
                { key: 'note', header: 'Note', render: (i) => <span className="text-secondary">{i.note || '—'}</span> },
              ]}
              rows={terminees}
              rowKey={(i) => i.id}
              emptyMessage="Aucune incubation terminée"
            />
          )}
        </GlassCard>
      </Reveal>

      {/* Modale démarrage */}
      <Modal
        open={startOpen}
        onClose={() => setStartOpen(false)}
        title="Mettre en incubation"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setStartOpen(false)}>Annuler</Button>
            <Button type="submit" form="inc-start-form">Démarrer</Button>
          </div>
        }
      >
        <form id="inc-start-form" onSubmit={(e) => void saveStart(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="st-band" className="text-sm font-semibold">Bande d’origine</label>
            <select
              id="st-band"
              className="field-input"
              value={stBand}
              onChange={(e) => {
                setStBand(e.target.value)
                const nb = bands.find((b) => b.id === e.target.value)
                setStColor(nb?.eggColor === 'mixte' ? 'roux' : '')
              }}
            >
              {bands.map((b) => (
                <option key={b.id} value={b.id}>
                  {bandOptionLabel(b)} (stock {formatPO(stocks.get(b.id) ?? 0, ept)})
                </option>
              ))}
            </select>
          </div>
          {stIsMixte ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold" id="st-color-label">Couleur des œufs</span>
              <div className="flex gap-2" role="radiogroup" aria-labelledby="st-color-label">
                {(['roux', 'blanc'] as EggColor[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={stColor === c}
                    className="chip cursor-pointer"
                    style={
                      stColor === c
                        ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                        : undefined
                    }
                    onClick={() => setStColor(c)}
                  >
                    <EggDots color={c} size={9} />
                    {EGG_COLOR_LABEL[c]}
                  </button>
                ))}
              </div>
              {stColorResolved ? (
                <p className="text-xs text-secondary">
                  Stock {EGG_COLOR_LABEL[stColorResolved].toLowerCase()} : {formatPO(stStock, ept)}
                </p>
              ) : null}
            </div>
          ) : null}
          <Field
            label="Nombre d’œufs"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={stEggs}
            onChange={(e) => setStEggs(e.target.value)}
            required
          />
          {stEggsNum > stStock && stEggsNum > 0 ? (
            <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">
              Stock insuffisant : il reste {stStock} œufs.
            </p>
          ) : null}
          <Field label="Date de début" type="date" value={stDate} max={today} onChange={(e) => setStDate(e.target.value)} required />
          <Field label="Durée d’incubation (jours)" type="number" inputMode="numeric" min={1} step={1} value={stDays} onChange={(e) => setStDays(e.target.value)} required />
          <Field label="Note (facultatif)" value={stNote} onChange={(e) => setStNote(e.target.value)} />
          {stError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{stError}</p> : null}
        </form>
      </Modal>

      {/* Modale mirage */}
      <Modal
        open={mirageInc !== null}
        onClose={() => setMirageInc(null)}
        title="Enregistrer le mirage"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMirageInc(null)}>Annuler</Button>
            <Button type="submit" form="inc-mirage-form">Enregistrer</Button>
          </div>
        }
      >
        {mirageInc ? (
          <form id="inc-mirage-form" onSubmit={(e) => void saveMirage(e)} className="flex flex-col gap-4" noValidate>
            <p className="text-sm text-secondary">
              {bandName(mirageInc.bandId)} · {mirageInc.eggsSet} œufs mis en incubation
            </p>
            <Field label="Œufs fertiles" type="number" inputMode="numeric" min={0} max={mirageInc.eggsSet} step={1} value={mirageCount} onChange={(e) => setMirageCount(e.target.value)} required />
            {mirageError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{mirageError}</p> : null}
          </form>
        ) : null}
      </Modal>

      {/* Modale éclosion */}
      <Modal
        open={hatchInc !== null}
        onClose={() => setHatchInc(null)}
        title="Enregistrer l’éclosion"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setHatchInc(null)}>Annuler</Button>
            <Button type="submit" form="inc-hatch-form">Enregistrer</Button>
          </div>
        }
      >
        {hatchInc ? (
          <form id="inc-hatch-form" onSubmit={(e) => void saveHatch(e)} className="flex flex-col gap-4" noValidate>
            <p className="text-sm text-secondary">
              {bandName(hatchInc.bandId)} · {hatchInc.eggsSet} œufs
              {hatchInc.fertileCount !== null ? ` · ${hatchInc.fertileCount} fertiles` : ''}
            </p>
            <Field label="Nombre d’éclos" type="number" inputMode="numeric" min={0} step={1} value={hatchCount} onChange={(e) => setHatchCount(e.target.value)} required />
            <Field label="Date d’éclosion" type="date" value={hatchDate} max={today} onChange={(e) => setHatchDate(e.target.value)} required />
            <Field
              label="Créer une bande de poussins (nom, facultatif)"
              value={hatchBandName}
              onChange={(e) => setHatchBandName(e.target.value)}
              placeholder="Laisser vide pour ne pas créer de bande"
            />
            {hatchBandName.trim() ? (
              <p className="text-xs text-secondary">Effectif de la bande = nombre d’éclos saisi.</p>
            ) : null}
            {hatchError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{hatchError}</p> : null}
          </form>
        ) : null}
      </Modal>
    </div>
  )
}
