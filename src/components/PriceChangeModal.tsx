import { useEffect, useState, type FormEvent } from 'react'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Modal } from './ui/Modal'
import { Segmented } from './ui/Segmented'
import { useToast } from './ui/toast-context'
import { useData } from '../data/hooks'
import { addDays, todayISO } from '../lib/dates'
import { bandLotColor } from '../lib/calc'
import { CHANNEL_LABEL, EGG_COLOR_LABEL } from '../lib/labels'
import { EggDots } from './EggTag'
import type { Channel, EggColor, PriceChange } from '../data/types'

interface PriceChangeModalProps {
  open: boolean
  onClose: () => void
  /** Bande pré-sélectionnée (null = choix dans la modale). */
  bandId?: string | null
  /** Canal pré-sélectionné (défaut : ferme). */
  channel?: Channel | null
  /** Couleur de lot pré-sélectionnée (bandes mixtes). */
  eggColor?: EggColor | null
  /** Modification d'un changement existant. */
  editing?: PriceChange | null
}

/** Modale « Changer le prix » : enregistre un PriceChange. */
export function PriceChangeModal({ open, onClose, bandId, channel: channelPreset, eggColor: colorPreset, editing }: PriceChangeModalProps) {
  const { store, bands } = useData()
  const { push } = useToast()
  const today = todayISO()
  // Pas de date d'effet trop lointaine : au plus 30 jours.
  const maxDate = addDays(today, 30)

  const [band, setBand] = useState('')
  const [channel, setChannel] = useState<Channel>('ferme')
  const [color, setColor] = useState<EggColor | ''>('')
  const [price, setPrice] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    if (editing) {
      setBand(editing.bandId)
      setChannel(editing.channel)
      setColor(editing.eggColor === 'roux' || editing.eggColor === 'blanc' ? editing.eggColor : '')
      setPrice(String(editing.priceFcfa))
      setEffectiveFrom(editing.effectiveFrom)
      setNote(editing.note)
    } else {
      const presetBand = bands.find((b) => b.id === (bandId ?? ''))
      const resolvedColor =
        colorPreset === 'roux' || colorPreset === 'blanc'
          ? colorPreset
          : presetBand?.eggColor === 'mixte'
            ? 'roux'
            : ''
      setBand(bandId ?? bands.find((b) => b.status === 'active')?.id ?? bands[0]?.id ?? '')
      setChannel(channelPreset ?? 'ferme')
      setColor(resolvedColor)
      setPrice('')
      setEffectiveFrom(today)
      setNote('')
    }
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id, bandId, channelPreset, colorPreset])

  const selectedBand = bands.find((b) => b.id === band)
  const isMixte = selectedBand?.eggColor === 'mixte'
  const resolvedColor: EggColor | null = isMixte
    ? color === 'roux' || color === 'blanc'
      ? color
      : null
    : bandLotColor(selectedBand)

  const priceNum = Number(price)
  const priceValid = Number.isInteger(priceNum) && priceNum > 0

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!band) {
      setError('Choisissez une bande.')
      return
    }
    if (!resolvedColor) {
      setError('Choisissez la couleur des œufs : cette bande est mixte (roux et blanc).')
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
      eggColor: resolvedColor,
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

  const bandName = selectedBand?.name ?? ''
  const priceLabel = isMixte && resolvedColor
    ? `Prix du plateau — ${bandName} (${EGG_COLOR_LABEL[resolvedColor]}) (FCFA)`
    : `Prix du plateau${bandName ? ` — ${bandName}` : ''} (FCFA)`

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
            onChange={(e) => {
              const nb = bands.find((b) => b.id === e.target.value)
              setBand(e.target.value)
              setColor(nb?.eggColor === 'mixte' ? 'roux' : '')
            }}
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
        {isMixte ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="pc-color-label">
              Couleur des œufs
            </span>
            <div className="flex gap-2" role="radiogroup" aria-labelledby="pc-color-label">
              {(['roux', 'blanc'] as EggColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  className="chip cursor-pointer"
                  style={
                    color === c
                      ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                      : undefined
                  }
                  onClick={() => setColor(c)}
                >
                  <EggDots color={c} size={9} />
                  {EGG_COLOR_LABEL[c]}
                </button>
              ))}
            </div>
          </div>
        ) : null}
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
          label={priceLabel}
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
