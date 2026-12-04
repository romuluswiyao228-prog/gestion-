import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/toast-context'
import { stockByBand } from '../lib/calc'
import { formatDateFR, todayISO } from '../lib/dates'
import { formatPO } from '../lib/format'
import { useData } from '../data/hooks'
import { bandEggLabel, EGG_COLOR_LABEL } from '../lib/labels'
import type { Band, BandCaliber, EggColor, HeadcountReason } from '../data/types'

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
  eggColor: EggColor | ''
  headcount: string
  arrivedOn: string
  caliber: BandCaliber | ''
  note: string
}

const emptyForm: BandForm = {
  name: '',
  breed: '',
  eggColor: '',
  headcount: '',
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
    arrivedOn: b.arrivedOn ?? '',
    caliber: b.caliber ?? '',
    note: b.note ?? '',
  }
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

  const [confirmClose, setConfirmClose] = useState<Band | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Band | null>(null)

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )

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
    if (form.headcount.trim() !== '') {
      const n = Number(form.headcount)
      if (!Number.isInteger(n) || n < 0) e.headcount = 'Entier positif ou vide.'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const save = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!store || !validate()) return
    const headcount =
      form.headcount.trim() === '' ? null : Math.floor(Number(form.headcount))
    const payload = {
      name: form.name.trim(),
      breed: form.breed.trim(),
      eggColor: form.eggColor as EggColor,
      headcount,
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
    setModalOpen(false)
  }

  const bandHasData = (b: Band) =>
    productionEntries.some((e) => e.bandId === b.id) ||
    eggMovements.some((m) => m.bandId === b.id) ||
    headcountChanges.some((c) => c.bandId === b.id)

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
    setHcDate(todayISO())
    setHcReason('ajustement')
    setHcNote('')
    setHcError('')
  }

  const saveHeadcount = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!store || !headcountFor) return
    const n = Number(hcValue)
    if (!Number.isInteger(n) || n < 0) {
      setHcError('Entrez un entier positif ou nul.')
      return
    }
    await store.create('headcountChanges', {
      id: crypto.randomUUID(),
      bandId: headcountFor.id,
      date: hcDate,
      headcount: n,
      reason: hcReason,
      note: hcNote.trim(),
    })
    await store.update('bands', headcountFor.id, { headcount: n })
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
        <p className="alert" role="status">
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
                    <Chip>{bandEggLabel(b)}</Chip>
                    {b.caliber ? <Chip>{CALIBER_LABEL[b.caliber]}</Chip> : null}
                    <Chip>
                      {b.headcount === null ? 'Effectif à renseigner' : `${b.headcount} pondeuses`}
                    </Chip>
                  </div>
                  <dl className="text-sm grid grid-cols-2 gap-x-4 gap-y-1">
                    <dt className="text-secondary">Arrivée</dt>
                    <dd>{b.arrivedOn ? formatDateFR(b.arrivedOn) : '—'}</dd>
                    <dt className="text-secondary">Stock œufs sains</dt>
                    <dd className="font-semibold tabular-nums">
                      {stock > 0 ? formatPO(stock, settings.eggsPerTray) : '—'}
                    </dd>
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
            <div className="flex gap-2" role="radiogroup" aria-labelledby="eggcolor-label">
              {(['roux', 'blanc'] as EggColor[]).map((c) => (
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
                  {EGG_COLOR_LABEL[c]}
                </button>
              ))}
            </div>
            {errors.eggColor ? (
              <p className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                {errors.eggColor}
              </p>
            ) : null}
          </div>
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
