import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { DataTable } from '../components/ui/DataTable'
import { DateRangePicker, type DateRange } from '../components/ui/DateRangePicker'
import { EmptyState } from '../components/ui/EmptyState'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { StatCard } from '../components/ui/StatCard'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import { addDays, formatDateFR, todayISO } from '../lib/dates'
import { fcfa } from '../lib/format'
import { cashGap, treasury } from '../lib/calc'
import type { CashCount, CashMovement, CashMovementKind } from '../data/types'

const KIND_LABEL: Record<CashMovementKind, string> = {
  apport_promoteur: 'Apport du promoteur',
  remboursement: 'Remboursement',
  retrait: 'Retrait',
  autre_entree: 'Autre entrée',
  autre_sortie: 'Autre sortie',
}
const KIND_SIGN: Record<CashMovementKind, 1 | -1> = {
  apport_promoteur: 1,
  remboursement: -1,
  retrait: -1,
  autre_entree: 1,
  autre_sortie: -1,
}
const KIND_ORDER: CashMovementKind[] = [
  'apport_promoteur',
  'remboursement',
  'retrait',
  'autre_entree',
  'autre_sortie',
]

export function CaissePage() {
  const { store, payments, expenses, cashMovements, cashCounts } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()

  // ---------- Actions rapides ----------
  useEffect(() => {
    const a = searchParams.get('action')
    if (a === 'new') {
      openMoveModal()
      setSearchParams({}, { replace: true })
    } else if (a === 'count') {
      openCountModal()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  // ---------- Période ----------
  const [range, setRange] = useState<DateRange>(() => ({ from: addDays(today, -29), to: today }))
  const [fKind, setFKind] = useState<'all' | CashMovementKind>('all')

  const treasuryAll = useMemo(() => treasury(payments, expenses, cashMovements, null), [payments, expenses, cashMovements])
  const treasuryPeriod = useMemo(() => treasury(payments, expenses, cashMovements, range), [payments, expenses, cashMovements, range])

  const apportStats = useMemo(() => {
    const apports = cashMovements.filter((m) => m.kind === 'apport_promoteur').reduce((a, m) => a + m.amountFcfa, 0)
    const remb = cashMovements.filter((m) => m.kind === 'remboursement').reduce((a, m) => a + m.amountFcfa, 0)
    return { apports, remb, solde: apports - remb }
  }, [cashMovements])

  const filtered = useMemo(() => {
    return cashMovements
      .filter((m) => m.date >= range.from && m.date <= range.to)
      .filter((m) => fKind === 'all' || m.kind === fKind)
      .sort((a, b) => (a.date < b.date ? 1 : -1))
  }, [cashMovements, range, fKind])

  // ---------- Modale mouvement ----------
  const [moveModal, setMoveModal] = useState<{ open: boolean; movement: CashMovement | null }>({
    open: false,
    movement: null,
  })
  const [mvDate, setMvDate] = useState(today)
  const [mvKind, setMvKind] = useState<CashMovementKind>('autre_entree')
  const [mvAmount, setMvAmount] = useState('')
  const [mvNote, setMvNote] = useState('')
  const [mvError, setMvError] = useState('')

  function openMoveModal(movement: CashMovement | null = null) {
    setMoveModal({ open: true, movement })
    setMvDate(movement?.date ?? today)
    setMvKind(movement?.kind ?? 'autre_entree')
    setMvAmount(movement ? String(movement.amountFcfa) : '')
    setMvNote(movement?.note ?? '')
    setMvError('')
  }

  const saveMove = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const amount = Number(mvAmount)
    if (!mvDate || mvDate > today) {
      setMvError('Date invalide.')
      return
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      setMvError('Montant invalide : entier strictement positif (FCFA).')
      return
    }
    const payload = { date: mvDate, kind: mvKind, amountFcfa: amount, note: mvNote.trim() }
    if (moveModal.movement) {
      await store.update('cashMovements', moveModal.movement.id, payload)
      push('Mouvement modifié', 'success')
    } else {
      await store.create('cashMovements', { id: crypto.randomUUID(), ...payload })
      push('Mouvement enregistré', 'success')
    }
    setMoveModal({ open: false, movement: null })
  }

  // ---------- Comptage ----------
  const [countModal, setCountModal] = useState(false)
  const [countDate, setCountDate] = useState(today)
  const [countAmount, setCountAmount] = useState('')
  const [countNote, setCountNote] = useState('')
  const [countError, setCountError] = useState('')

  function openCountModal() {
    setCountModal(true)
    setCountDate(today)
    setCountAmount('')
    setCountNote('')
    setCountError('')
  }

  const theoreticalAt = (date: string) =>
    treasury(payments, expenses, cashMovements, { from: '0000-01-01', to: date }).solde

  const saveCount = async (e: FormEvent) => {
    e.preventDefault()
    if (!store) return
    const amount = Number(countAmount)
    if (!countDate || countDate > today) {
      setCountError('Date invalide.')
      return
    }
    if (!Number.isInteger(amount) || amount < 0) {
      setCountError('Montant invalide : entier positif ou nul (FCFA).')
      return
    }
    await store.create('cashCounts', {
      id: crypto.randomUUID(),
      date: countDate,
      countedFcfa: amount,
      note: countNote.trim(),
    })
    push('Comptage enregistré', 'success')
    setCountModal(false)
  }

  const countsSorted = useMemo(
    () => [...cashCounts].sort((a, b) => (a.date < b.date ? 1 : -1)),
    [cashCounts],
  )

  // ---------- Suppression ----------
  const [confirmDeleteMove, setConfirmDeleteMove] = useState<CashMovement | null>(null)
  const [confirmDeleteCount, setConfirmDeleteCount] = useState<CashCount | null>(null)
  const deleteMove = async () => {
    if (!store || !confirmDeleteMove) return
    await store.remove('cashMovements', confirmDeleteMove.id)
    push('Mouvement supprimé', 'success')
    setConfirmDeleteMove(null)
  }
  const deleteCount = async () => {
    if (!store || !confirmDeleteCount) return
    await store.remove('cashCounts', confirmDeleteCount.id)
    push('Comptage supprimé', 'success')
    setConfirmDeleteCount(null)
  }

  const exportCSV = () => {
    const header = 'Date;Type;Montant;Note\n'
    const lines = filtered.map((m) => [m.date, KIND_LABEL[m.kind], m.amountFcfa, m.note].join(';'))
    const blob = new Blob(['﻿' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `caisse-${range.from}-${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
    push('Export CSV téléchargé', 'success')
  }

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          {cashMovements.length === 0 && payments.length === 0 && expenses.length === 0
            ? 'Aucun mouvement de caisse pour l’instant.'
            : `Solde théorique : ${fcfa(treasuryAll.solde)}`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openCountModal}>Compter la caisse</Button>
          <Button onClick={() => openMoveModal()}>+ Mouvement de caisse</Button>
        </div>
      </Reveal>

      {/* Cartes */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <StatCard label="Trésorerie (depuis le début)" value={treasuryAll.solde !== 0 || payments.length + expenses.length + cashMovements.length > 0 ? fcfa(treasuryAll.solde) : '—'} revealDelay={0} />
        <StatCard label="Solde sur la période" value={treasuryPeriod.solde !== 0 ? fcfa(treasuryPeriod.solde) : '—'} revealDelay={55} />
        <StatCard label="Encaissements (période)" value={treasuryPeriod.encaissements > 0 ? fcfa(treasuryPeriod.encaissements) : '—'} revealDelay={110} />
        <StatCard label="Sorties (période)" value={treasuryPeriod.depenses + treasuryPeriod.remboursements + treasuryPeriod.retraits + treasuryPeriod.autresSorties > 0 ? fcfa(treasuryPeriod.depenses + treasuryPeriod.remboursements + treasuryPeriod.retraits + treasuryPeriod.autresSorties) : '—'} revealDelay={165} />
      </div>

      {/* Apports du promoteur */}
      <Reveal delay={220}>
        <GlassCard className="p-5">
          <h2 className="font-bold text-lg mb-3">Apports du promoteur</h2>
          {cashMovements.length === 0 ? (
            <p className="text-sm text-secondary">Aucun apport ni remboursement enregistré.</p>
          ) : (
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-xs text-secondary">Total des apports</p>
                <p className="font-bold tabular-nums">{apportStats.apports > 0 ? fcfa(apportStats.apports) : '—'}</p>
              </div>
              <div>
                <p className="text-xs text-secondary">Total des remboursements</p>
                <p className="font-bold tabular-nums">{apportStats.remb > 0 ? fcfa(apportStats.remb) : '—'}</p>
              </div>
              <div>
                <p className="text-xs text-secondary">Solde</p>
                <p className="font-bold tabular-nums">{apportStats.solde !== 0 ? fcfa(apportStats.solde) : '—'}</p>
              </div>
            </div>
          )}
        </GlassCard>
      </Reveal>

      {/* Détail trésorerie */}
      <Reveal delay={275}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-4">Détail de la trésorerie (période)</h2>
          {treasuryPeriod.encaissements + treasuryPeriod.apports + treasuryPeriod.autresEntrees +
            treasuryPeriod.depenses + treasuryPeriod.remboursements + treasuryPeriod.retraits +
            treasuryPeriod.autresSorties === 0 ? (
            <p className="text-sm text-secondary py-4 text-center">Aucun mouvement sur la période.</p>
          ) : (
            <ul className="flex flex-col text-sm">
              {([
                ['Encaissements des ventes', treasuryPeriod.encaissements, '+'],
                ['Apports du promoteur', treasuryPeriod.apports, '+'],
                ['Autres entrées', treasuryPeriod.autresEntrees, '+'],
                ['Dépenses', -treasuryPeriod.depenses, '−'],
                ['Remboursements', -treasuryPeriod.remboursements, '−'],
                ['Retraits', -treasuryPeriod.retraits, '−'],
                ['Autres sorties', -treasuryPeriod.autresSorties, '−'],
              ] as const).map(([label, val, sign]) =>
                val === 0 ? null : (
                  <li key={label} className="py-2 flex justify-between border-t first:border-t-0" style={{ borderColor: 'var(--glass-border)' }}>
                    <span>{label}</span>
                    <span className="tabular-nums font-semibold">{sign}{fcfa(Math.abs(val))}</span>
                  </li>
                ),
              )}
              <li className="py-2 flex justify-between border-t font-bold" style={{ borderColor: 'var(--glass-border)' }}>
                <span>Solde de la période</span>
                <span className="tabular-nums">{fcfa(treasuryPeriod.solde)}</span>
              </li>
            </ul>
          )}
        </GlassCard>
      </Reveal>

      {/* Liste des mouvements */}
      <Reveal delay={330}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-bold text-lg">Mouvements de caisse</h2>
            <Button variant="outline" onClick={exportCSV} disabled={filtered.length === 0}>Exporter CSV</Button>
          </div>
          <div className="flex flex-col gap-4 mb-4">
            <DateRangePicker value={range} onChange={setRange} />
            <Segmented
              ariaLabel="Filtrer par type"
              value={fKind}
              onChange={setFKind}
              options={[
                { value: 'all', label: 'Tous' },
                ...KIND_ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] })),
              ]}
            />
          </div>
          <DataTable<CashMovement>
            columns={[
              { key: 'date', header: 'Date', render: (m) => formatDateFR(m.date) },
              { key: 'type', header: 'Type', role: 'title', render: (m) => <Chip>{KIND_LABEL[m.kind]}</Chip> },
              {
                key: 'montant',
                header: 'Montant',
                role: 'amount',
                render: (m) => (
                  <span className="tabular-nums font-semibold">
                    {KIND_SIGN[m.kind] === 1 ? '+' : '−'}{fcfa(m.amountFcfa)}
                  </span>
                ),
              },
              { key: 'note', header: 'Note', render: (m) => <span className="text-secondary">{m.note || '—'}</span> },
              {
                key: 'actions',
                header: '',
                render: (m) => (
                  <div className="flex gap-2">
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => openMoveModal(m)}>Modifier</Button>
                    <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => setConfirmDeleteMove(m)}>Supprimer</Button>
                  </div>
                ),
              },
            ]}
            rows={filtered}
            rowKey={(m) => m.id}
            emptyMessage="Aucun mouvement sur la période"
          />
        </GlassCard>
      </Reveal>

      {/* Comptages */}
      <Reveal delay={385}>
        <GlassCard className="p-5 md:p-6">
          <h2 className="font-bold text-lg mb-4">Comptages de caisse</h2>
          {countsSorted.length === 0 ? (
            <EmptyState
              title="Aucun comptage"
              message="Comptez la caisse pour comparer le montant réel à la trésorerie théorique."
              action={<Button onClick={openCountModal} className="!py-1.5 text-xs">Compter la caisse</Button>}
            />
          ) : (
            <ul className="flex flex-col">
              {countsSorted.map((c) => {
                const gap = cashGap(c.countedFcfa, theoreticalAt(c.date))
                return (
                  <li key={c.id} className="py-3 border-t first:border-t-0" style={{ borderColor: 'var(--glass-border)' }}>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold tabular-nums">
                          {formatDateFR(c.date)} — compté {fcfa(c.countedFcfa)}
                        </p>
                        <p className="text-xs text-secondary">
                          Théorique à cette date : {fcfa(theoreticalAt(c.date))}
                          {c.note ? ` · ${c.note}` : ''}
                        </p>
                      </div>
                      {gap === 0 ? (
                        <Chip>Aucun écart</Chip>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-1 rounded-full"
                          style={{ border: '1.5px solid var(--danger)', color: 'var(--danger)' }}
                        >
                          <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: 'var(--danger)' }} />
                          {gap > 0 ? `Excédent ${fcfa(gap)}` : `Manque ${fcfa(Math.abs(gap))}`}
                        </span>
                      )}
                      <Button variant="outline" className="!py-1 !px-2.5 text-xs" onClick={() => setConfirmDeleteCount(c)}>Supprimer</Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </GlassCard>
      </Reveal>

      {/* Modales */}
      <Modal
        open={moveModal.open}
        onClose={() => setMoveModal({ open: false, movement: null })}
        title={moveModal.movement ? 'Modifier le mouvement' : 'Nouveau mouvement de caisse'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setMoveModal({ open: false, movement: null })}>Annuler</Button>
            <Button type="submit" form="cash-move-form">Enregistrer</Button>
          </div>
        }
      >
        <form id="cash-move-form" onSubmit={(e) => void saveMove(e)} className="flex flex-col gap-4" noValidate>
          <Field label="Date" type="date" value={mvDate} max={today} onChange={(e) => setMvDate(e.target.value)} required />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="mv-kind-label">Type</span>
            <Segmented
              ariaLabel="Type de mouvement"
              value={mvKind}
              onChange={setMvKind}
              options={KIND_ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
            />
          </div>
          <Field label="Montant (FCFA)" type="number" inputMode="numeric" min={1} step={1} value={mvAmount} onChange={(e) => setMvAmount(e.target.value)} required />
          <Field label="Note (facultatif)" value={mvNote} onChange={(e) => setMvNote(e.target.value)} />
          {mvError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{mvError}</p> : null}
        </form>
      </Modal>

      <Modal
        open={countModal}
        onClose={() => setCountModal(false)}
        title="Compter la caisse"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCountModal(false)}>Annuler</Button>
            <Button type="submit" form="cash-count-form">Enregistrer le comptage</Button>
          </div>
        }
      >
        <form id="cash-count-form" onSubmit={(e) => void saveCount(e)} className="flex flex-col gap-4" noValidate>
          <Field label="Date" type="date" value={countDate} max={today} onChange={(e) => setCountDate(e.target.value)} required />
          <Field label="Montant réellement compté (FCFA)" type="number" inputMode="numeric" min={0} step={1} value={countAmount} onChange={(e) => setCountAmount(e.target.value)} required />
          <Field label="Note (facultatif)" value={countNote} onChange={(e) => setCountNote(e.target.value)} />
          {countError ? <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{countError}</p> : null}
        </form>
      </Modal>

      <Modal
        open={confirmDeleteMove !== null}
        onClose={() => setConfirmDeleteMove(null)}
        title="Supprimer le mouvement ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteMove(null)}>Annuler</Button>
            <Button type="button" onClick={() => void deleteMove()}>Supprimer</Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          Le mouvement du {confirmDeleteMove ? formatDateFR(confirmDeleteMove.date) : ''} (
          {confirmDeleteMove ? fcfa(confirmDeleteMove.amountFcfa) : ''}) sera supprimé.
        </p>
      </Modal>

      <Modal
        open={confirmDeleteCount !== null}
        onClose={() => setConfirmDeleteCount(null)}
        title="Supprimer le comptage ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeleteCount(null)}>Annuler</Button>
            <Button type="button" onClick={() => void deleteCount()}>Supprimer</Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          Le comptage du {confirmDeleteCount ? formatDateFR(confirmDeleteCount.date) : ''} sera supprimé.
        </p>
      </Modal>
    </div>
  )
}
