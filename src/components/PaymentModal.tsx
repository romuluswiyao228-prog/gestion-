import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from './ui/Button'
import { Field } from './ui/Field'
import { Modal } from './ui/Modal'
import { Segmented } from './ui/Segmented'
import { useToast } from './ui/toast-context'
import { useData } from '../data/hooks'
import { fcfa } from '../lib/format'
import { PAYMENT_METHOD_LABEL } from '../lib/labels'
import { todayISO } from '../lib/dates'
import type { Client, PaymentMethod } from '../data/types'

interface PaymentModalProps {
  open: boolean
  onClose: () => void
  client: Client
  /** Solde restant du client (montant maximal accepté). */
  balance: number
}

/** Modale « Encaisser » : répartit le paiement sur les ventes impayées. */
export function PaymentModal({ open, onClose, client, balance }: PaymentModalProps) {
  const { store } = useData()
  const { push } = useToast()
  const today = todayISO()

  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [method, setMethod] = useState<PaymentMethod>('especes')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (open) {
      setAmount(balance > 0 ? String(balance) : '')
      setDate(today)
      setMethod('especes')
      setNote('')
      setError('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client.id])

  const amountNum = Number(amount)
  const validAmount = Number.isInteger(amountNum) && amountNum >= 1 && amountNum <= balance

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    if (!validAmount) {
      setError(`Montant invalide : entre 1 et ${fcfa(balance)}.`)
      return
    }
    try {
      await store.receivePayment({
        clientId: client.id,
        amountFcfa: amountNum,
        date,
        method,
        note: note.trim(),
      })
      push('Encaissement enregistré', 'success')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’encaissement.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Encaisser — ${client.name}`}
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm tabular-nums min-w-0">
            Solde <span className="font-bold">{fcfa(balance)}</span>
          </p>
          <div className="flex gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="button" disabled={!validAmount} onClick={() => formRef.current?.requestSubmit()}>
              Encaisser
            </Button>
          </div>
        </div>
      }
    >
      <form ref={formRef} onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-secondary">
          Solde restant : <span className="font-bold tabular-nums">{fcfa(balance)}</span>
        </p>
        <Field
          label="Montant (FCFA)"
          type="number"
          inputMode="numeric"
          min={1}
          max={balance}
          step={1}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            setError('')
          }}
          error={error}
          required
        />
        <Field
          label="Date"
          type="date"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value)}
          required
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold" id="pay-method-label">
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
        <Field
          label="Note (facultatif)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex justify-end gap-2 mt-2 max-md:hidden">
          <Button type="button" variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!validAmount}>
            Encaisser
          </Button>
        </div>
      </form>
    </Modal>
  )
}
