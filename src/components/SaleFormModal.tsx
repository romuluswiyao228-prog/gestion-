import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from './ui/Button'
import { EmptyState } from './ui/EmptyState'
import { Field } from './ui/Field'
import { Modal } from './ui/Modal'
import { Segmented } from './ui/Segmented'
import { useToast } from './ui/toast-context'
import { useData } from '../data/hooks'
import {
  bandLotColor,
  lineAmount,
  priceInForce,
  stockByBand,
  stockOf,
} from '../lib/calc'
import { fcfa, formatPO, parsePO } from '../lib/format'
import { bandOptionLabel, CHANNEL_LABEL, EGG_COLOR_LABEL, PAYMENT_METHOD_LABEL } from '../lib/labels'
import { EggDots } from './EggTag'
import { todayISO } from '../lib/dates'
import type { Channel, EggColor, PaymentMethod, Sale } from '../data/types'

interface LineDraft {
  key: string
  bandId: string
  /** Couleur de lot choisie (obligatoire pour une bande mixte). */
  eggColor: EggColor | ''
  quick: string
  trays: string
  loose: string
  price: string
  priceTouched: boolean
}

interface SaleFormModalProps {
  open: boolean
  onClose: () => void
  /** Vente à modifier (null = création). */
  sale?: Sale | null
  /** Ouvre la modale « Changer le prix » pour une bande/canal/couleur. */
  onDefinePrice: (bandId: string, channel: Channel, eggColor?: EggColor | null) => void
}

const newLine = (bandId = ''): LineDraft => ({
  key: crypto.randomUUID(),
  bandId,
  eggColor: '',
  quick: '',
  trays: '',
  loose: '',
  price: '',
  priceTouched: false,
})

function toInt(s: string): number | null {
  if (s.trim() === '') return 0
  const n = Number(s)
  return Number.isInteger(n) && n >= 0 ? n : null
}

/** Modale « Nouvelle vente » / « Modifier la vente ». */
export function SaleFormModal({ open, onClose, sale, onDefinePrice }: SaleFormModalProps) {
  const {
    store,
    bands,
    clients,
    saleLines,
    priceChanges,
    eggMovements,
    settings,
  } = useData()
  const { push } = useToast()
  const navigate = useNavigate()
  const today = todayISO()
  const ept = settings.eggsPerTray
  const editing = sale ?? null

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const activeClients = useMemo(() => clients.filter((c) => !c.archived), [clients])

  const [date, setDate] = useState(today)
  const [clientId, setClientId] = useState('')
  const [channel, setChannel] = useState<Channel>('ferme')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([newLine()])
  const [paidAll, setPaidAll] = useState(true)
  const [paidAmount, setPaidAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('especes')
  const [error, setError] = useState('')
  const [confirmOversell, setConfirmOversell] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  // Couleur de lot effective d'une ligne (null pour une mixte sans choix).
  const lineColor = useCallback((l: LineDraft): EggColor | null => {
    const band = bands.find((b) => b.id === l.bandId)
    if (band?.eggColor === 'mixte') return l.eggColor === 'roux' || l.eggColor === 'blanc' ? l.eggColor : null
    return bandLotColor(band)
  }, [bands])

  // Prix en vigueur pour une ligne (null si non défini).
  const priceFor = (bandId: string, ch: Channel, d: string, color?: EggColor | null): number | null =>
    priceInForce(priceChanges, bandId, ch, d, color)?.priceFcfa ?? null

  // Pré-remplit le formulaire à l'ouverture.
  useEffect(() => {
    if (!open) return
    setError('')
    setConfirmOversell(false)
    setPaidAll(true)
    setPaidAmount('')
    setMethod('especes')
    if (editing) {
      setDate(editing.date)
      setClientId(editing.clientId ?? '')
      setChannel(editing.channel)
      setNote(editing.note)
      const ls: LineDraft[] = saleLines
        .filter((l) => l.saleId === editing.id)
        .map((l) => ({
          key: l.id,
          bandId: l.bandId,
          eggColor: l.eggColor === 'roux' || l.eggColor === 'blanc' ? l.eggColor : '',
          quick: formatPO(l.trays * ept + l.looseEggs, ept),
          trays: String(l.trays),
          loose: String(l.looseEggs),
          price: String(l.unitPriceFcfa),
          priceTouched: true,
        }))
      setLines(ls.length > 0 ? ls : [newLine()])
    } else {
      setDate(today)
      setClientId('')
      setChannel('ferme')
      setNote('')
      setLines([newLine(bands.find((b) => b.status === 'active')?.id ?? bands[0]?.id ?? '')])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id])

  // Pré-remplit le prix quand bande/canal/couleur/date changent (sauf saisie manuelle).
  const applyPriceDefaults = (next: LineDraft[], ch: Channel, d: string) =>
    next.map((l) => {
      if (l.priceTouched || !l.bandId) return l
      const p = priceFor(l.bandId, ch, d, lineColor(l))
      return { ...l, price: p === null ? '' : String(p) }
    })

  useEffect(() => {
    setLines((prev) => applyPriceDefaults(prev, channel, date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, date, priceChanges])

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    setError('')
  }

  const onQuick = (line: LineDraft, value: string) => {
    const eggs = parsePO(value, ept)
    if (eggs !== null) {
      updateLine(line.key, {
        quick: value,
        trays: String(Math.floor(eggs / ept)),
        loose: String(eggs % ept),
      })
    } else {
      updateLine(line.key, { quick: value })
    }
  }

  const parsed = useMemo(
    () =>
      lines.map((l) => {
        const trays = toInt(l.trays)
        const loose = toInt(l.loose)
        const price = l.price.trim() === '' ? null : Number(l.price)
        const priceOk = price !== null && Number.isInteger(price) && price > 0
        const qtyOk = trays !== null && loose !== null && loose >= 0 && loose < ept
        return { line: l, trays, loose, price, priceOk, qtyOk }
      }),
    [lines, ept],
  )

  const total = parsed.reduce(
    (acc, p) => acc + (p.trays !== null && p.loose !== null && p.priceOk ? lineAmount(p.price!, p.trays, p.loose, ept) : 0),
    0,
  )

  const nonEmpty = parsed.filter((p) => (p.trays ?? 0) * ept + (p.loose ?? 0) > 0)

  // Dépassement de stock par bande et par couleur de lot.
  const oversellBands = useMemo(() => {
    const need = new Map<string, { bandId: string; color: EggColor | null; qty: number }>()
    for (const p of parsed) {
      if (!p.line.bandId || p.trays === null || p.loose === null) continue
      const eggs = p.trays * ept + p.loose
      if (eggs <= 0) continue
      const color = lineColor(p.line)
      const key = `${p.line.bandId}:${color ?? ''}`
      const cur = need.get(key) ?? { bandId: p.line.bandId, color, qty: 0 }
      need.set(key, { ...cur, qty: cur.qty + eggs })
    }
    const out: { bandId: string; color: EggColor | null; need: number; stock: number }[] = []
    for (const v of need.values()) {
      const stock = v.color
        ? stockOf(eggMovements, v.bandId, v.color, bands)
        : (stocks.get(v.bandId) ?? 0)
      if (v.qty > stock) out.push({ bandId: v.bandId, color: v.color, need: v.qty, stock })
    }
    return out
  }, [parsed, stocks, eggMovements, bands, ept, lineColor])

  const bandName = (id: string) => bands.find((b) => b.id === id)?.name ?? '—'

  const validate = (): boolean => {
    if (!date || date > today) {
      setError('Date invalide (pas de date future).')
      return false
    }
    if (nonEmpty.length === 0) {
      setError('Ajoutez au moins une ligne avec une quantité.')
      return false
    }
    for (const p of nonEmpty) {
      if (!p.line.bandId) {
        setError('Choisissez une bande pour chaque ligne.')
        return false
      }
      if (!lineColor(p.line)) {
        setError(`Choisissez la couleur des œufs pour ${bandName(p.line.bandId)} (bande mixte).`)
        return false
      }
      if (!p.qtyOk) {
        setError('Quantités invalides : œufs détachés entre 0 et 29, entiers positifs ou nuls.')
        return false
      }
      if (!p.priceOk) {
        setError(`Prix manquant ou invalide pour ${bandName(p.line.bandId)}.`)
        return false
      }
      if (p.line.quick.trim() !== '' && parsePO(p.line.quick, ept) === null) {
        setError(`Saisie rapide invalide (« ${p.line.quick} ») : format attendu 40P12.`)
        return false
      }
    }
    if (!editing) {
      const paid = paidAll ? total : Number(paidAmount)
      if (!Number.isInteger(paid) || paid < 0 || paid > total) {
        setError(`Montant payé invalide : entre 0 et ${fcfa(total)}.`)
        return false
      }
    }
    return true
  }

  const buildPayload = () => ({
    date,
    clientId: clientId || null,
    channel,
    note: note.trim(),
    lines: nonEmpty.map((p) => ({
      bandId: p.line.bandId,
      eggColor: lineColor(p.line),
      trays: p.trays!,
      looseEggs: p.loose!,
      unitPriceFcfa: p.price!,
    })),
  })

  const doSave = async () => {
    if (!store) return
    const payload = buildPayload()
    if (editing) {
      await store.updateSale(editing.id, payload)
      push('Vente modifiée', 'success')
    } else {
      const paid = paidAll ? total : Number(paidAmount.trim() === '' ? '0' : paidAmount)
      await store.createSale({
        ...payload,
        payment:
          paid > 0
            ? { amountFcfa: paid, method, note: '' }
            : null,
      })
      push('Vente enregistrée', 'success')
    }
    setConfirmOversell(false)
    onClose()
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!validate()) return
    if (oversellBands.length > 0) {
      setConfirmOversell(true)
      return
    }
    void doSave()
  }

  const oversellMessage = oversellBands
    .map(
      (o) =>
        `${bandName(o.bandId)}${o.color ? ` (${EGG_COLOR_LABEL[o.color]})` : ''} : il reste ${formatPO(o.stock, ept)}`,
    )
    .join(' · ')

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editing ? 'Modifier la vente' : 'Nouvelle vente'}
        footer={
          bands.length > 0 ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm tabular-nums min-w-0">
                Total <span className="font-bold">{fcfa(total)}</span>
              </p>
              <div className="flex gap-2 shrink-0">
                <Button type="button" variant="outline" onClick={onClose}>
                  Annuler
                </Button>
                <Button type="button" onClick={() => formRef.current?.requestSubmit()}>
                  {editing ? 'Enregistrer' : oversellBands.length > 0 ? 'Enregistrer quand même' : 'Enregistrer'}
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {bands.length === 0 ? (
          <EmptyState
            title="Aucune bande"
            message="Créez d’abord une bande pour pouvoir enregistrer une vente."
            action={
              <Button
                type="button"
                onClick={() => {
                  onClose()
                  navigate('/bandes?action=new')
                }}
              >
                Créer une bande
              </Button>
            }
          />
        ) : (
        <form ref={formRef} onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Date"
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sale-client" className="text-sm font-semibold">
                Client
              </label>
              <select
                id="sale-client"
                className="field-input"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              >
                <option value="">Client de passage</option>
                {activeClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="sale-channel-label">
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

          {/* Lignes */}
          <div className="flex flex-col gap-3">
            {lines.map((l, i) => {
              const p = parsed[i]
              const lineBand = bands.find((b) => b.id === l.bandId)
              const isMixte = lineBand?.eggColor === 'mixte'
              const color = lineColor(l)
              const stock =
                l.bandId && color ? stockOf(eggMovements, l.bandId, color, bands) : 0
              const priceMissing = !!l.bandId && p?.price === null && l.price.trim() === ''
              const noPriceAtAll =
                !!l.bandId &&
                priceFor(l.bandId, channel, date, color) === null &&
                (!isMixte || !!color)
              const amount =
                p && p.trays !== null && p.loose !== null && p.priceOk
                  ? lineAmount(p.price!, p.trays, p.loose, ept)
                  : null
              return (
                <div
                  key={l.key}
                  className="rounded-2xl p-3 flex flex-col gap-3"
                  style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold">Ligne {i + 1}</p>
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="!py-1 !px-2.5 text-xs"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                      >
                        Retirer
                      </Button>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor={`sl-band-${l.key}`} className="text-sm font-semibold">
                      Bande
                    </label>
                    <select
                      id={`sl-band-${l.key}`}
                      className="field-input"
                      value={l.bandId}
                      onChange={(e) => {
                        const bandId = e.target.value
                        const nb = bands.find((b) => b.id === bandId)
                        const color: EggColor | '' =
                          nb?.eggColor === 'mixte' ? '' : (bandLotColor(nb) ?? '')
                        const price = priceFor(bandId, channel, date, color || null)
                        updateLine(l.key, {
                          bandId,
                          eggColor: color,
                          priceTouched: false,
                          price: price === null ? '' : String(price),
                        })
                      }}
                    >
                      <option value="">Choisir…</option>
                      {bands
                        .filter((b) => b.status === 'active' || b.id === l.bandId)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {bandOptionLabel(b)}
                          </option>
                        ))}
                    </select>
                    {isMixte ? (
                      <div className="flex gap-2" role="radiogroup" aria-label="Couleur des œufs">
                        {(['roux', 'blanc'] as EggColor[]).map((c) => (
                          <button
                            key={c}
                            type="button"
                            role="radio"
                            aria-checked={l.eggColor === c}
                            className="chip cursor-pointer"
                            style={
                              l.eggColor === c
                                ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                                : undefined
                            }
                            onClick={() => {
                              const price = priceFor(l.bandId, channel, date, c)
                              updateLine(l.key, {
                                eggColor: c,
                                priceTouched: l.priceTouched ? l.priceTouched : false,
                                price: l.priceTouched ? l.price : price === null ? '' : String(price),
                              })
                            }}
                          >
                            <EggDots color={c} size={9} />
                            {EGG_COLOR_LABEL[c]}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {l.bandId && color ? (
                      <p className="text-xs text-secondary tabular-nums">
                        Stock : {stock > 0 ? formatPO(stock, ept) : '—'}
                        {isMixte ? ` (${EGG_COLOR_LABEL[color]})` : ''}
                      </p>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <Field
                      label="Saisie rapide"
                      inputMode="text"
                      value={l.quick}
                      onChange={(e) => onQuick(l, e.target.value)}
                      placeholder="40P12"
                    />
                    <Field
                      label="Plateaux"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      value={l.trays}
                      onChange={(e) => updateLine(l.key, { trays: e.target.value, quick: '' })}
                    />
                    <Field
                      label="Œufs détachés"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={ept - 1}
                      step={1}
                      value={l.loose}
                      onChange={(e) => updateLine(l.key, { loose: e.target.value, quick: '' })}
                    />
                    <Field
                      label="Prix du plateau (FCFA)"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={l.price}
                      onChange={(e) => updateLine(l.key, { price: e.target.value, priceTouched: true })}
                    />
                  </div>
                  {noPriceAtAll && priceMissing ? (
                    <p className="text-xs">
                      <button
                        type="button"
                        className="underline font-semibold"
                        style={{ color: 'var(--accent-text)' }}
                        onClick={() => onDefinePrice(l.bandId, channel, color)}
                      >
                        Définir le prix
                      </button>{' '}
                      <span className="text-secondary">— aucun prix pour cette bande et ce canal.</span>
                    </p>
                  ) : null}
                  {amount !== null ? (
                    <p className="text-sm tabular-nums">
                      Montant de la ligne : <span className="font-bold">{fcfa(amount)}</span>
                    </p>
                  ) : null}
                </div>
              )
            })}
            <div>
              <Button
                type="button"
                variant="outline"
                className="!py-1.5 text-xs"
                onClick={() => setLines((prev) => [...prev, newLine()])}
              >
                + Ajouter une ligne
              </Button>
            </div>
          </div>

          {/* Paiement (création uniquement) */}
          {!editing ? (
            <div className="rounded-2xl p-4 flex flex-col gap-3"
              style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
            >
              <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={paidAll}
                  onChange={(e) => setPaidAll(e.target.checked)}
                  style={{ accentColor: 'var(--ac)' }}
                  className="w-4 h-4"
                />
                Payé en totalité
              </label>
              {!paidAll ? (
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Montant payé (FCFA)"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={total}
                    step={1}
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    placeholder="0"
                  />
                  <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-semibold" id="sale-method-label">
                      Mode
                    </span>
                    <Segmented
                      ariaLabel="Mode de paiement"
                      value={method}
                      onChange={setMethod}
                      options={(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((m) => ({
                        value: m,
                        label: PAYMENT_METHOD_LABEL[m],
                      }))}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold" id="sale-method-label">
                    Mode
                  </span>
                  <Segmented
                    ariaLabel="Mode de paiement"
                    value={method}
                    onChange={setMethod}
                    options={(Object.keys(PAYMENT_METHOD_LABEL) as PaymentMethod[]).map((m) => ({
                      value: m,
                      label: PAYMENT_METHOD_LABEL[m],
                    }))}
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-secondary">
              La modification remplace les lignes et recalcule le stock ; les encaissements liés à
              cette vente sont recalculés (utilisez « Encaisser » pour un nouveau paiement).
            </p>
          )}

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
          {oversellBands.length > 0 ? (
            <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">
              Stock insuffisant : {oversellMessage}.
            </p>
          ) : null}
        </form>
        )}
      </Modal>

      {/* Confirmation dépassement de stock */}
      <Modal
        open={confirmOversell}
        onClose={() => setConfirmOversell(false)}
        title="Stock insuffisant"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmOversell(false)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void doSave()}>
              Enregistrer quand même
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary mb-2">
          La vente dépasse le stock disponible :
        </p>
        <ul className="text-sm flex flex-col gap-1">
          {oversellBands.map((o) => (
            <li key={o.bandId}>
              {bandName(o.bandId)} : il reste {formatPO(o.stock, ept)}
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}
