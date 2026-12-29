import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toast-context'
import { stockByBand, stockOf } from '../lib/calc'
import { formatDateFR, todayISO } from '../lib/dates'
import { formatPO } from '../lib/format'
import { useData } from '../data/hooks'
import { BAND_COLOR_LABEL } from '../lib/labels'
import { EggDots, EggTag } from '../components/EggTag'
import type { Band, BandCaliber, BandColor, EggColor, HeadcountReason } from '../data/types'

const CALIBER_LABEL: Record<BandCaliber, string> = { petit: 'Petit', moyen: 'Moyen', gros: 'Gros' }
const REASON_LABEL: Record<HeadcountReason, string> = {
  arrivee: 'Arrivée',
  mortalite: 'Mortalité',
  vente: 'Vente',
  ajustement: 'Ajustement',
}

interface BandForm {
  name: string
  breed: string
  eggColor: BandColor | ''
  headcount: string
  headcountRoux: string
  headcountBlanc: string
  arrivedOn: string
  caliber: BandCaliber | ''
  note: string
}

const emptyForm: BandForm = {
  name: '',
  breed: '',
  eggColor: '',
  headcount: '',
  headcountRoux: '',
  headcountBlanc: '',
  arrivedOn: '',
  caliber: '',
  note: '',
}

function bandToForm(b: Band): BandForm {
  return {
    name: b.name,
    breed: b.breed,
    eggColor: b.eggColor,
    headcount: b.headcount === null ? '' : String(b.headcount),
    headcountRoux: b.headcountRoux === null || b.headcountRoux === undefined ? '' : String(b.headcountRoux),
    headcountBlanc: b.headcountBlanc === null || b.headcountBlanc === undefined ? '' : String(b.headcountBlanc),
    arrivedOn: b.arrivedOn ?? '',
    caliber: b.caliber ?? '',
    note: b.note ?? '',
  }
}

/** Entier facultatif saisi dans un champ texte ('' → null). */
function parseOptInt(s: string): number | null | 'invalid' {
  const t = s.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) && n >= 0 ? n : 'invalid'
}

export function BandesPage() {
  const { store, bands, eggMovements, productionEntries, headcountChanges, settings } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Band | null>(null)
  const [form, setForm] = useState<BandForm>(emptyForm)
  const [errors, setErrors] = useState<Partial<Record<keyof BandForm, string>>>({})

  const [headcountFor, setHeadcountFor] = useState<Band | null>(null)
  const [hcValue, setHcValue] = useState('')
  const [hcDate, setHcDate] = useState(todayISO())
  const [hcReason, setHcReason] = useState<HeadcountReason>('ajustement')
  const [hcNote, setHcNote] = useState('')
  const [hcError, setHcError] = useState('')
  const [hcRoux, setHcRoux] = useState('')
  const [hcBlanc, setHcBlanc] = useState('')

  const [confirmClose, setConfirmClose] = useState<Band | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Band | null>(null)
  // Passage roux/blanc → mixte sur une bande avec saisies : attend la confirmation.
  const [pendingMixte, setPendingMixte] = useState(false)

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )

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

  // Action rapide « Nouvelle bande » (?action=new)
  const actionParam = searchParams.get('action')
  useEffect(() => {
    if (actionParam === 'new') {
      openCreate()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionParam])

  const openCreate = () => {
    setEditing(null)
    setForm(emptyForm)
    setErrors({})
    setModalOpen(true)
  }
  const openEdit = (b: Band) => {
    setEditing(b)
    setForm(bandToForm(b))
    setErrors({})
    setModalOpen(true)
  }

  /** Normalise un nom : espaces fusionnés, casse ignorée. */
  const normName = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

  // Doublons existants (nom identique insensible à la casse et aux espaces).
  const duplicateNames = useMemo(() => {
    const seen = new Map<string, string[]>()
    for (const b of bands) {
      const k = normName(b.name)
      if (!k) continue
      seen.set(k, [...(seen.get(k) ?? []), b.name])
    }
    return [...seen.values()].filter((names) => names.length > 1)
  }, [bands])

  const validate = (): boolean => {
    const e: Partial<Record<keyof BandForm, string>> = {}
    const name = form.name.trim()
    if (!name) {
      e.name = 'Le nom est obligatoire.'
    } else {
      const k = normName(name)
      const exists = bands.some((b) => b.id !== editing?.id && normName(b.name) === k)
      if (exists) e.name = 'Une bande porte déjà ce nom.'
    }
    if (!form.eggColor) e.eggColor = 'Choisissez une couleur d’œuf.'
    if (form.eggColor === 'mixte') {
      if (parseOptInt(form.headcountRoux) === 'invalid') {
        e.headcountRoux = 'Entier positif ou vide.'
      }
      if (parseOptInt(form.headcountBlanc) === 'invalid') {
        e.headcountBlanc = 'Entier positif ou vide.'
      }
    } else if (form.headcount.trim() !== '') {
      const n = Number(form.headcount)
      if (!Number.isInteger(n) || n < 0) e.headcount = 'Entier positif ou vide.'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const bandHasData = (b: Band) =>
    productionEntries.some((e) => e.bandId === b.id) ||
    eggMovements.some((m) => m.bandId === b.id) ||
    headcountChanges.some((c) => c.bandId === b.id)

  /**
   * Changement de couleur sur une bande avec saisies : refusé, sauf le
   * passage roux/blanc → mixte qui exige une confirmation explicite
   * (les saisies existantes gardent leur couleur d'origine).
   */
  const colorChangeAllowed = (confirmed: boolean): boolean => {
    if (!editing || form.eggColor === editing.eggColor || !bandHasData(editing)) return true
    const toMixte = editing.eggColor !== 'mixte' && form.eggColor === 'mixte'
    if (toMixte && confirmed) return true
    if (toMixte) {
      setPendingMixte(true)
      return false
    }
    setErrors({ eggColor: 'Cette bande contient déjà des saisies : crée une nouvelle bande.' })
    return false
  }

  const save = async (ev: FormEvent, confirmed = false) => {
    ev.preventDefault()
    if (!store || !validate()) return
    if (!colorChangeAllowed(confirmed)) return
    const isMixte = form.eggColor === 'mixte'
    const hcRoux = isMixte ? parseOptInt(form.headcountRoux) : null
    const hcBlanc = isMixte ? parseOptInt(form.headcountBlanc) : null
    const headcount = isMixte
      ? hcRoux === null && hcBlanc === null
        ? null
        : (hcRoux === 'invalid' ? 0 : (hcRoux ?? 0)) + (hcBlanc === 'invalid' ? 0 : (hcBlanc ?? 0))
      : form.headcount.trim() === ''
        ? null
        : Math.floor(Number(form.headcount))
    const payload = {
      name: form.name.trim(),
      breed: form.breed.trim(),
      eggColor: form.eggColor as BandColor,
      headcount,
      headcountRoux: isMixte && hcRoux !== 'invalid' ? hcRoux : null,
      headcountBlanc: isMixte && hcBlanc !== 'invalid' ? hcBlanc : null,
      arrivedOn: form.arrivedOn,
      status: editing?.status ?? ('active' as const),
      caliber: form.caliber || null,
      note: form.note.trim(),
    }
    if (editing) {
      await store.update('bands', editing.id, payload)
      push('Bande enregistrée', 'success')
    } else {
      await store.create('bands', { id: crypto.randomUUID(), ...payload })
      push('Bande créée', 'success')
    }
    setPendingMixte(false)
    setModalOpen(false)
  }

  const closeBand = async () => {
    if (!store || !confirmClose) return
    await store.update('bands', confirmClose.id, { status: 'inactive' })
    push('Bande clôturée', 'success')
    setConfirmClose(null)
  }

  const reopenBand = async (b: Band) => {
    if (!store) return
    await store.update('bands', b.id, { status: 'active' })
    push('Bande réactivée', 'success')
  }

  const deleteBand = async () => {
    if (!store || !confirmDelete) return
    await store.remove('bands', confirmDelete.id)
    push('Bande supprimée', 'success')
    setConfirmDelete(null)
  }

  const openHeadcount = (b: Band) => {
    setHeadcountFor(b)
    setHcValue(b.headcount === null ? '' : String(b.headcount))
    setHcRoux(b.headcountRoux === null || b.headcountRoux === undefined ? '' : String(b.headcountRoux))
    setHcBlanc(b.headcountBlanc === null || b.headcountBlanc === undefined ? '' : String(b.headcountBlanc))
    setHcDate(todayISO())
    setHcReason('ajustement')
    setHcNote('')
    setHcError('')
  }

  const saveHeadcount = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!store || !headcountFor) return
    const isMixte = headcountFor.eggColor === 'mixte'
    const n = Number(hcValue)
    if (!Number.isInteger(n) || n < 0) {
      setHcError('Entrez un entier positif ou nul.')
      return
    }
    let splitRoux: number | null = null
    let splitBlanc: number | null = null
    if (isMixte) {
      const r = parseOptInt(hcRoux)
      const bl = parseOptInt(hcBlanc)
      if (r === 'invalid' || bl === 'invalid') {
        setHcError('Répartition invalide : entiers positifs ou vides.')
        return
      }
      splitRoux = r
      splitBlanc = bl
    }
    await store.create('headcountChanges', {
      id: crypto.randomUUID(),
      bandId: headcountFor.id,
      date: hcDate,
      headcount: n,
      headcountRoux: splitRoux,
      headcountBlanc: splitBlanc,
      reason: hcReason,
      note: hcNote.trim(),
    })
    await store.update('bands', headcountFor.id, {
      headcount: n,
      ...(isMixte ? { headcountRoux: splitRoux, headcountBlanc: splitBlanc } : {}),
    })
    push('Effectif mis à jour', 'success')
    setHeadcountFor(null)
  }

  const historyFor = (bandId: string) =>
    headcountChanges
      .filter((c) => c.bandId === bandId)
      .sort((a, b) => (a.date < b.date ? 1 : -1))

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-secondary text-sm">
          {bands.length === 0
            ? 'Aucune bande pour l’instant.'
            : `${bands.length} bande${bands.length > 1 ? 's' : ''}`}
        </p>
        <Button onClick={openCreate}>+ Nouvelle bande</Button>
      </Reveal>

      {duplicateNames.length > 0 ? (
        <p className="alert tone-warn" role="status">
          Nom en double : {duplicateNames.map((names) => names.join(' / ')).join(' · ')} — renommez
          une des bandes pour éviter les confusions.
        </p>
      ) : null}

      {bands.length === 0 ? (
        <Reveal delay={55}>
          <GlassCard className="p-10 flex flex-col items-center text-center gap-4">
            <h2 className="text-lg font-bold">Aucune bande pour l’instant</h2>
            <p className="text-sm text-secondary max-w-sm">
              Créez votre première bande pour commencer à suivre la production.
            </p>
            <Button onClick={openCreate}>Créer une bande</Button>
          </GlassCard>
        </Reveal>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {bands.map((b, i) => {
            const stock = stocks.get(b.id) ?? 0
            const cstock = colorStocks.get(b.id)
            const history = historyFor(b.id)
            const hasData = bandHasData(b)
            return (
              <Reveal key={b.id} delay={55 * (i + 1)}>
                <GlassCard className="p-5 h-full flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-lg leading-tight">{b.name}</h3>
                      <p className="text-sm text-secondary">{b.breed || 'Race non renseignée'}</p>
                    </div>
                    <Chip active={b.status === 'active'}>
                      {b.status === 'active' ? 'Active' : 'Terminée'}
                    </Chip>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip>
                      <EggTag color={b.eggColor} />
                    </Chip>
                    {b.caliber ? <Chip>{CALIBER_LABEL[b.caliber]}</Chip> : null}
                    {b.eggColor === 'mixte' ? (
                      <>
                        <Chip>
                          <EggDots color="roux" size={8} />
                          {b.headcountRoux === null || b.headcountRoux === undefined
                            ? 'Roux à renseigner'
                            : `${b.headcountRoux} poules roux`}
                        </Chip>
                        <Chip>
                          <EggDots color="blanc" size={8} />
                          {b.headcountBlanc === null || b.headcountBlanc === undefined
                            ? 'Blanc à renseigner'
                            : `${b.headcountBlanc} poules blanc`}
                        </Chip>
                      </>
                    ) : (
                      <Chip>
                        {b.headcount === null ? 'Effectif à renseigner' : `${b.headcount} pondeuses`}
                      </Chip>
                    )}
                  </div>
                  <dl className="text-sm grid grid-cols-2 gap-x-4 gap-y-1">
                    <dt className="text-secondary">Arrivée</dt>
                    <dd>{b.arrivedOn ? formatDateFR(b.arrivedOn) : '—'}</dd>
                    {b.eggColor === 'mixte' && cstock ? (
                      <>
                        <dt className="text-secondary">Stock œufs roux</dt>
                        <dd className="font-semibold tabular-nums">
                          {cstock.roux > 0 ? formatPO(cstock.roux, settings.eggsPerTray) : '—'}
                        </dd>
                        <dt className="text-secondary">Stock œufs blancs</dt>
                        <dd className="font-semibold tabular-nums">
                          {cstock.blanc > 0 ? formatPO(cstock.blanc, settings.eggsPerTray) : '—'}
                        </dd>
                      </>
                    ) : (
                      <>
                        <dt className="text-secondary">Stock œufs sains</dt>
                        <dd className="font-semibold tabular-nums">
                          {stock > 0 ? formatPO(stock, settings.eggsPerTray) : '—'}
                        </dd>
                      </>
                    )}
                  </dl>
                  {history.length > 0 ? (
                    <details className="text-xs text-secondary">
                      <summary className="cursor-pointer font-semibold">
                        Historique de l’effectif ({history.length})
                      </summary>
                      <ul className="mt-2 flex flex-col gap-1">
                        {history.map((c) => (
                          <li key={c.id}>
                            {formatDateFR(c.date)} — {c.headcount} ({REASON_LABEL[c.reason]})
                            {c.note ? ` · ${c.note}` : ''}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  <div className="flex flex-wrap gap-2 mt-auto pt-2">
                    <Button variant="outline" className="!py-1.5 text-xs" onClick={() => openEdit(b)}>
                      Modifier
                    </Button>
                    <Button variant="outline" className="!py-1.5 text-xs" onClick={() => openHeadcount(b)}>
                      Changer l’effectif
                    </Button>
                    {b.status === 'active' ? (
                      <Button
                        variant="outline"
                        className="!py-1.5 text-xs"
                        onClick={() => setConfirmClose(b)}
                      >
                        Clôturer
                      </Button>
                    ) : (
                      <Button variant="outline" className="!py-1.5 text-xs" onClick={() => void reopenBand(b)}>
                        Réactiver
                      </Button>
                    )}
                    {!hasData ? (
                      <Button
                        variant="outline"
                        className="!py-1.5 text-xs"
                        onClick={() => setConfirmDelete(b)}
                      >
                        Supprimer
                      </Button>
                    ) : null}
                  </div>
                </GlassCard>
              </Reveal>
            )
          })}
        </div>
      )}

      {/* Création / modification */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Modifier la bande' : 'Nouvelle bande'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" form="band-form">
              {editing ? 'Enregistrer' : 'Créer'}
            </Button>
          </div>
        }
      >
        <form id="band-form" onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
          <Field
            label="Nom"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            error={errors.name}
            placeholder="Ex. : lot nord"
            required
          />
          <Field
            label="Race"
            value={form.breed}
            onChange={(e) => setForm({ ...form, breed: e.target.value })}
            placeholder="Ex. : race de la bande"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="eggcolor-label">
              Couleur d’œuf
            </span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="eggcolor-label">
              {(['roux', 'blanc', 'mixte'] as BandColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={form.eggColor === c}
                  className="chip cursor-pointer"
                  style={
                    form.eggColor === c
                      ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                      : undefined
                  }
                  onClick={() => setForm({ ...form, eggColor: c })}
                >
                  <EggDots color={c} size={9} />
                  {BAND_COLOR_LABEL[c]}
                </button>
              ))}
            </div>
            {errors.eggColor ? (
              <p className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                {errors.eggColor}
              </p>
            ) : null}
          </div>
          {form.eggColor === 'mixte' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Poules à œufs roux"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.headcountRoux}
                  onChange={(e) => setForm({ ...form, headcountRoux: e.target.value })}
                  error={errors.headcountRoux}
                  placeholder="Facultatif"
                />
                <Field
                  label="Poules à œufs blancs"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.headcountBlanc}
                  onChange={(e) => setForm({ ...form, headcountBlanc: e.target.value })}
                  error={errors.headcountBlanc}
                  placeholder="Facultatif"
                />
              </div>
              <p className="text-xs text-secondary -mt-2">
                Pas le nombre d’œufs.
                {(() => {
                  const r = parseOptInt(form.headcountRoux)
                  const bl = parseOptInt(form.headcountBlanc)
                  if ((r === null || typeof r === 'number') && (bl === null || typeof bl === 'number') && (r !== null || bl !== null)) {
                    return ` Effectif total : ${((r ?? 0) + (bl ?? 0)).toLocaleString('fr-FR')} poules.`
                  }
                  return ''
                })()}
              </p>
            </>
          ) : (
            <>
              <Field
                label="Nombre de poules (effectif)"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={form.headcount}
                onChange={(e) => setForm({ ...form, headcount: e.target.value })}
                error={errors.headcount}
                placeholder="Facultatif"
              />
              <p className="text-xs text-secondary -mt-2">Pas le nombre d’œufs.</p>
            </>
          )}
          <Field
            label="Date d’arrivée (facultatif)"
            type="date"
            value={form.arrivedOn}
            onChange={(e) => setForm({ ...form, arrivedOn: e.target.value })}
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="caliber-label">
              Calibre (facultatif)
            </span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="caliber-label">
              {(['petit', 'moyen', 'gros'] as BandCaliber[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={form.caliber === c}
                  className="chip cursor-pointer"
                  style={
                    form.caliber === c
                      ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                      : undefined
                  }
                  onClick={() => setForm({ ...form, caliber: form.caliber === c ? '' : c })}
                >
                  {CALIBER_LABEL[c]}
                </button>
              ))}
            </div>
          </div>
          <Field
            label="Note (facultatif)"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </form>
      </Modal>

      {/* Changement d'effectif */}
      <Modal
        open={headcountFor !== null}
        onClose={() => setHeadcountFor(null)}
        title={`Effectif — ${headcountFor?.name ?? ''}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setHeadcountFor(null)}>
              Annuler
            </Button>
            <Button type="submit" form="headcount-form">
              Enregistrer
            </Button>
          </div>
        }
      >
        <form id="headcount-form" onSubmit={(e) => void saveHeadcount(e)} className="flex flex-col gap-4" noValidate>
          <Field
            label="Nombre de poules (effectif)"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={hcValue}
            onChange={(e) => setHcValue(e.target.value)}
            error={hcError}
            required
          />
          {headcountFor?.eggColor === 'mixte' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Poules à œufs roux"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={hcRoux}
                  onChange={(e) => setHcRoux(e.target.value)}
                  placeholder="Facultatif"
                />
                <Field
                  label="Poules à œufs blancs"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={hcBlanc}
                  onChange={(e) => setHcBlanc(e.target.value)}
                  placeholder="Facultatif"
                />
              </div>
              <p className="text-xs text-secondary -mt-2">
                Répartition facultative ; le total reste l’effectif ci-dessus.
              </p>
            </>
          ) : null}
          <p className="text-xs text-secondary -mt-2">Pas le nombre d’œufs.</p>
          <Field
            label="Date"
            type="date"
            value={hcDate}
            max={todayISO()}
            onChange={(e) => setHcDate(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="reason-label">
              Motif
            </span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="reason-label">
              {(Object.keys(REASON_LABEL) as HeadcountReason[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={hcReason === r}
                  className="chip cursor-pointer"
                  style={
                    hcReason === r
                      ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                      : undefined
                  }
                  onClick={() => setHcReason(r)}
                >
                  {REASON_LABEL[r]}
                </button>
              ))}
            </div>
          </div>
          <Field
            label="Note (facultatif)"
            value={hcNote}
            onChange={(e) => setHcNote(e.target.value)}
          />
        </form>
      </Modal>

      {/* Confirmation clôture */}
      <Modal
        open={confirmClose !== null}
        onClose={() => setConfirmClose(null)}
        title="Clôturer la bande ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmClose(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void closeBand()}>
              Clôturer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          « {confirmClose?.name} » passera au statut Terminée. Elle ne pourra plus recevoir de
          nouvelles saisies de production.
        </p>
      </Modal>

      {/* Confirmation passage en mixte */}
      <Modal
        open={pendingMixte}
        onClose={() => setPendingMixte(false)}
        title="Passer la bande en mixte ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPendingMixte(false)
                setForm({ ...form, eggColor: editing?.eggColor ?? '' })
              }}
            >
              Annuler
            </Button>
            <Button
              type="button"
              onClick={() => {
                setPendingMixte(false)
                void save({ preventDefault: () => {} } as FormEvent, true)
              }}
            >
              Confirmer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          Les saisies existantes de « {editing?.name} » garderont leur couleur d’origine
          ({editing ? BAND_COLOR_LABEL[editing.eggColor] : ''}). Seules les nouvelles saisies
          demanderont une couleur.
        </p>
      </Modal>

      {/* Confirmation suppression */}
      <Modal
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Supprimer la bande ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void deleteBand()}>
              Supprimer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          « {confirmDelete?.name} » sera définitivement supprimée. Cette action est irréversible.
        </p>
      </Modal>
    </div>
  )
}
