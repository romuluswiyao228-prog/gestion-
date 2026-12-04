import { useEffect, useState, type FormEvent } from 'react'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Modal } from './ui/Modal'
import { Segmented } from './ui/Segmented'
import { useToast } from './ui/toast-context'
import { useData } from '../data/hooks'
import { addDays, todayISO } from '../lib/dates'
import { CHANNEL_LABEL } from '../lib/labels'
import type { Channel, PriceChange } from '../data/types'

interface PriceChangeModalProps {
  open: boolean
  onClose: () => void
  /** Bande pré-sélectionnée (null = choix dans la modale). */
  bandId?: string | null
  /** Canal pré-sélectionné (défaut : ferme). */
  channel?: Channel | null
  /** Modification d'un changement existant. */
  editing?: PriceChange | null
}

/** Modale « Changer le prix » : enregistre un PriceChange. */
export function PriceChangeModal({ open, onClose, bandId, channel: channelPreset, editing }: PriceChangeModalProps) {
  const { store, bands } = useData()
  const { push } = useToast()
  const today = todayISO()
  // Pas de date d'effet trop lointaine : au plus 30 jours.
  const maxDate = addDays(today, 30)

  const [band, setBand] = useState('')
  const [channel, setChannel] = useState<Channel>('ferme')
  const [price, setPrice] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    if (editing) {
      setBand(editing.bandId)
      setChannel(editing.channel)
      setPrice(String(editing.priceFcfa))
      setEffectiveFrom(editing.effectiveFrom)
      setNote(editing.note)
    } else {
      setBand(bandId ?? bands.find((b) => b.status === 'active')?.id ?? bands[0]?.id ?? '')
      setChannel(channelPreset ?? 'ferme')
      setPrice('')
      setEffectiveFrom(today)
      setNote('')
    }
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id, bandId, channelPreset])

  const priceNum = Number(price)
  const priceValid = Number.isInteger(priceNum) && priceNum > 0

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!band) {
      setError('Choisissez une bande.')
      return
    }
    if (!priceValid) {
      setError('Le prix doit être un entier strictement positif (FCFA).')
      return
    }
    if (!effectiveFrom || effectiveFrom > maxDate) {
      setError('Date d’effet invalide.')
      return
    }
    const payload = {
      bandId: band,
      channel,
      priceFcfa: priceNum,
      effectiveFrom,
      note: note.trim(),
    }
    if (editing) {
      await store.update('priceChanges', editing.id, payload)
      push('Prix modifié', 'success')
    } else {
      await store.create('priceChanges', { id: crypto.randomUUID(), ...payload })
      push('Prix enregistré', 'success')
    }
    onClose()
  }

  const bandName = bands.find((b) => b.id === band)?.name ?? ''

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Modifier le prix' : 'Changer le prix'}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="price-change-form">
            {editing ? 'Enregistrer' : 'Enregistrer le prix'}
          </Button>
        </div>
      }
    >
      <form id="price-change-form" onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="pc-band" className="text-sm font-semibold">
            Bande
          </label>
          <select
            id="pc-band"
            className="field-input"
            value={band}
            onChange={(e) => setBand(e.target.value)}
            disabled={!!bandId && !editing}
          >
            {bands
              .filter((b) => b.status === 'active' || b.id === band)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold" id="pc-channel-label">
            Canal
          </span>
          <Segmented
            ariaLabel="Canal de vente"
            value={channel}
            onChange={setChannel}
            options={(Object.keys(CHANNEL_LABEL) as Channel[]).map((c) => ({
              value: c,
              label: CHANNEL_LABEL[c],
            }))}
          />
        </div>
        <Field
          label={`Prix du plateau${bandName ? ` — ${bandName}` : ''} (FCFA)`}
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={price}
          onChange={(e) => {
            setPrice(e.target.value)
            setError('')
          }}
          placeholder="Ex. : 2000"
          required
        />
        <Field
          label="Date d’effet"
          type="date"
          value={effectiveFrom}
          min={today}
          max={maxDate}
          onChange={(e) => setEffectiveFrom(e.target.value)}
          required
        />
        <Field
          label="Note (facultatif)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error ? (
          <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  )
}
