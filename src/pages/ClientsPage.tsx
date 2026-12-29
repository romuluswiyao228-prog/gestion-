import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PaymentModal } from '../components/PaymentModal'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import {
  clientBalance,
  dueDate,
  saleAmounts,
  saleStatus,
  unpaidSalesForClient,
} from '../lib/calc'
import { formatDateFR, todayISO } from '../lib/dates'
import { fcfa } from '../lib/format'
import { CHANNEL_LABEL, CLIENT_TYPE_LABEL, PAYMENT_METHOD_LABEL, SETTLEMENT_LABEL } from '../lib/labels'
import { StatusChip } from '../components/ui/StatusChip'
import type { Client, ClientType, Payment, Settlement } from '../data/types'

interface ClientForm {
  name: string
  phone: string
  type: ClientType
  settlement: Settlement
  note: string
}

const emptyForm: ClientForm = {
  name: '',
  phone: '',
  type: 'revendeur',
  settlement: 'enlevement',
  note: '',
}

function clientToForm(c: Client): ClientForm {
  return {
    name: c.name,
    phone: c.phone ?? '',
    type: c.type,
    settlement: c.settlement,
    note: c.note,
  }
}

export function ClientsPage() {
  const {
    store,
    clients,
    sales,
    saleLines,
    payments,
    paymentAllocations,
    settings,
  } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()
  const ept = settings.eggsPerTray

  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [modal, setModal] = useState<{ open: boolean; client: Client | null }>({
    open: false,
    client: null,
  })
  const [form, setForm] = useState<ClientForm>(emptyForm)
  const [errors, setErrors] = useState<Partial<Record<keyof ClientForm, string>>>({})
  const [fiche, setFiche] = useState<Client | null>(null)
  const [payClient, setPayClient] = useState<Client | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Client | null>(null)

  // Action rapide (?action=new)
  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setModal({ open: true, client: null })
      setForm(emptyForm)
      setErrors({})
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const salesOf = (clientId: string) => sales.filter((s) => s.clientId === clientId)

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return clients
      .filter((c) => (showArchived ? true : !c.archived))
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q),
      )
      .map((c) => {
        const bal = clientBalance(c.id, sales, saleLines, paymentAllocations, ept)
        const cs = salesOf(c.id).sort((a, b) => (a.date < b.date ? 1 : -1))
        const unpaid = unpaidSalesForClient(c, sales, saleLines, paymentAllocations, ept)
        const dues = unpaid.map((u) => u.due).sort()
        return {
          client: c,
          balance: bal,
          lastSale: cs[0]?.date ?? null,
          nextDue: dues[0] ?? null,
          hasOverdue: unpaid.some((u) => today > u.due),
        }
      })
      .sort((a, b) => b.balance.remaining - a.balance.remaining)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, sales, saleLines, paymentAllocations, ept, query, showArchived, today])

  const openCreate = () => {
    setModal({ open: true, client: null })
    setForm(emptyForm)
    setErrors({})
  }
  const openEdit = (c: Client) => {
    setModal({ open: true, client: c })
    setForm(clientToForm(c))
    setErrors({})
  }

  const validate = (): boolean => {
    const e: Partial<Record<keyof ClientForm, string>> = {}
    if (!form.name.trim()) e.name = 'Le nom est obligatoire.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const save = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!store || !validate()) return
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      type: form.type,
      settlement: form.settlement,
      note: form.note.trim(),
    }
    if (modal.client) {
      await store.update('clients', modal.client.id, payload)
      push('Client modifié', 'success')
    } else {
      await store.create('clients', {
        id: crypto.randomUUID(),
        archived: false,
        ...payload,
      })
      push('Client créé', 'success')
    }
    setModal({ open: false, client: null })
  }

  const toggleArchive = async (c: Client) => {
    if (!store) return
    await store.update('clients', c.id, { archived: !c.archived })
    push(c.archived ? 'Client réactivé' : 'Client archivé', 'success')
    setFiche(null)
  }

  const deleteClient = async () => {
    if (!store || !confirmDelete) return
    await store.remove('clients', confirmDelete.id)
    push('Client supprimé', 'success')
    setConfirmDelete(null)
    setFiche(null)
  }

  // ---------- Fiche client ----------
  const ficheClient = fiche ? clients.find((c) => c.id === fiche.id) ?? fiche : null
  const ficheBalance = ficheClient
    ? clientBalance(ficheClient.id, sales, saleLines, paymentAllocations, ept)
    : null
  const ficheSales = ficheClient
    ? salesOf(ficheClient.id)
        .map((s) => {
          const amounts = saleAmounts(s, saleLines, paymentAllocations, ept)
          const due = dueDate(ficheClient, s.date)
          return { sale: s, amounts, due, status: saleStatus(s, today, amounts, due) }
        })
        .sort((a, b) => (a.sale.date < b.sale.date ? 1 : -1))
    : []
  const fichePayments = ficheClient
    ? payments
        .filter((p) => p.clientId === ficheClient.id)
        .sort((a, b) => (a.date < b.date ? 1 : -1))
    : []
  const ficheAllocations = (p: Payment) =>
    paymentAllocations.filter((a) => a.paymentId === p.id)

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            className="field-input !w-64"
            placeholder="Rechercher un client…"
            aria-label="Rechercher un client"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              style={{ accentColor: 'var(--ac)' }}
              className="w-4 h-4"
            />
            Voir les archivés
          </label>
        </div>
        <Button onClick={openCreate}>+ Nouveau client</Button>
      </Reveal>

      {clients.filter((c) => (showArchived ? true : !c.archived)).length === 0 ? (
        <Reveal delay={55}>
          <EmptyState
            title="Aucun client pour l’instant"
            message="Créez votre premier client pour suivre les ventes à crédit et les encaissements."
            action={
              <Button onClick={openCreate}>Créer un client</Button>
            }
          />
        </Reveal>
      ) : (
        <Reveal delay={55}>
          <GlassCard className="p-5 md:p-6">
            <DataTable
              columns={[
                {
                  key: 'nom',
                  header: 'Nom',
                  render: (r) => (
                    <button
                      type="button"
                      className="font-semibold text-left underline-offset-2 hover:underline"
                      onClick={() => setFiche(r.client)}
                    >
                      {r.client.name}
                      {r.client.archived ? (
                        <span className="ml-2 text-xs text-secondary">(archivé)</span>
                      ) : null}
                    </button>
                  ),
                },
                { key: 'type', header: 'Type', render: (r) => CLIENT_TYPE_LABEL[r.client.type] },
                {
                  key: 'tel',
                  header: 'Téléphone',
                  render: (r) => <span className="text-secondary">{r.client.phone ?? '—'}</span>,
                },
                {
                  key: 'reg',
                  header: 'Règlement',
                  render: (r) => SETTLEMENT_LABEL[r.client.settlement],
                },
                {
                  key: 'total',
                  header: 'Total acheté',
                  render: (r) => <span className="tabular-nums">{fcfa(r.balance.total)}</span>,
                },
                {
                  key: 'reste',
                  header: 'Reste à payer',
                  role: 'amount',
                  render: (r) =>
                    r.balance.remaining > 0 ? (
                      <span className="tabular-nums font-semibold inline-flex items-center gap-1.5">
                        {r.hasOverdue ? (
                          <span
                            className="inline-block w-2 h-2 rounded-full shrink-0"
                            style={{
                              background: 'var(--danger)',
                              boxShadow: '0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent)',
                            }}
                            aria-label="Échéance dépassée"
                          />
                        ) : null}
                        {fcfa(r.balance.remaining)}
                      </span>
                    ) : (
                      <span className="text-secondary">—</span>
                    ),
                },
                {
                  key: 'derniere',
                  header: 'Dernière vente',
                  render: (r) =>
                    r.lastSale ? formatDateFR(r.lastSale) : <span className="text-secondary">—</span>,
                },
                {
                  key: 'echeance',
                  header: 'Prochaine échéance',
                  render: (r) =>
                    r.nextDue ? (
                      <span className={r.hasOverdue ? 'font-semibold' : ''}>
                        {formatDateFR(r.nextDue)}
                        {r.hasOverdue ? ' (dépassée)' : ''}
                      </span>
                    ) : (
                      <span className="text-secondary">—</span>
                    ),
                },
                {
                  key: 'actions',
                  header: '',
                  render: (r) => (
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="!py-1 !px-2.5 text-xs"
                        onClick={() => setFiche(r.client)}
                      >
                        Fiche
                      </Button>
                      <Button
                        variant="outline"
                        className="!py-1 !px-2.5 text-xs"
                        onClick={() => openEdit(r.client)}
                      >
                        Modifier
                      </Button>
                    </div>
                  ),
                },
              ]}
              rows={rows}
              rowKey={(r) => r.client.id}
              emptyMessage="Aucun client ne correspond à la recherche"
            />
          </GlassCard>
        </Reveal>
      )}

      {/* Création / modification */}
      <Modal
        open={modal.open}
        onClose={() => setModal({ open: false, client: null })}
        title={modal.client ? 'Modifier le client' : 'Nouveau client'}
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setModal({ open: false, client: null })}>
              Annuler
            </Button>
            <Button type="submit" form="client-form">
              {modal.client ? 'Enregistrer' : 'Créer'}
            </Button>
          </div>
        }
      >
        <form id="client-form" onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
          <Field
            label="Nom"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            error={errors.name}
            placeholder="Nom du client"
            required
          />
          <Field
            label="Téléphone (facultatif)"
            type="tel"
            inputMode="tel"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            placeholder="Ex. : 90 00 00 00"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="client-type-label">
              Type
            </span>
            <Segmented
              ariaLabel="Type de client"
              value={form.type}
              onChange={(v) => setForm({ ...form, type: v })}
              options={(Object.keys(CLIENT_TYPE_LABEL) as ClientType[]).map((t) => ({
                value: t,
                label: CLIENT_TYPE_LABEL[t],
              }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold" id="client-settlement-label">
              Règlement habituel
            </span>
            <Segmented
              ariaLabel="Règlement habituel"
              value={form.settlement}
              onChange={(v) => setForm({ ...form, settlement: v })}
              options={(Object.keys(SETTLEMENT_LABEL) as Settlement[]).map((s) => ({
                value: s,
                label: SETTLEMENT_LABEL[s],
              }))}
            />
          </div>
          <Field
            label="Note (facultatif)"
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </form>
      </Modal>

      {/* Fiche client */}
      <Modal
        open={ficheClient !== null}
        onClose={() => setFiche(null)}
        title={ficheClient ? `Fiche — ${ficheClient.name}` : ''}
        footer={
          ficheClient ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="!py-1.5 text-xs" onClick={() => openEdit(ficheClient)}>
                Modifier
              </Button>
              <Button type="button" variant="outline" className="!py-1.5 text-xs" onClick={() => void toggleArchive(ficheClient)}>
                {ficheClient.archived ? 'Réactiver' : 'Archiver'}
              </Button>
              {salesOf(ficheClient.id).length === 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  className="!py-1.5 text-xs"
                  onClick={() => setConfirmDelete(ficheClient)}
                >
                  Supprimer
                </Button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {ficheClient && ficheBalance ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Chip>{CLIENT_TYPE_LABEL[ficheClient.type]}</Chip>
              <Chip>{SETTLEMENT_LABEL[ficheClient.settlement]}</Chip>
              {ficheClient.archived ? <Chip>Archivé</Chip> : null}
            </div>
            {ficheClient.phone ? (
              <p className="text-sm text-secondary">{ficheClient.phone}</p>
            ) : null}
            {ficheClient.note ? (
              <p className="text-sm text-secondary">{ficheClient.note}</p>
            ) : null}

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl p-3" style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}>
                <p className="text-xs text-secondary">Total acheté</p>
                <p className="font-bold tabular-nums">{fcfa(ficheBalance.total)}</p>
              </div>
              <div className="rounded-xl p-3" style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}>
                <p className="text-xs text-secondary">Encaissé</p>
                <p className="font-bold tabular-nums">{fcfa(ficheBalance.paid)}</p>
              </div>
              <div className="rounded-xl p-3" style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}>
                <p className="text-xs text-secondary">Reste à payer</p>
                <p className="font-bold tabular-nums">{fcfa(ficheBalance.remaining)}</p>
              </div>
            </div>

            {ficheBalance.remaining > 0 ? (
              <Button onClick={() => setPayClient(ficheClient)}>Encaisser</Button>
            ) : null}

            <div>
              <h3 className="font-bold text-sm mb-2">Ventes</h3>
              {ficheSales.length === 0 ? (
                <p className="text-sm text-secondary">Aucune vente.</p>
              ) : (
                <ul className="flex flex-col">
                  {ficheSales.map(({ sale, amounts, due, status }) => (
                    <li
                      key={sale.id}
                      className="py-2 flex flex-wrap items-center gap-2 border-t text-sm first:border-t-0"
                      style={{ borderColor: 'var(--glass-border)' }}
                    >
                      <span className="tabular-nums w-20">{formatDateFR(sale.date)}</span>
                      <span className="text-secondary">{CHANNEL_LABEL[sale.channel]}</span>
                      <span className="flex-1 tabular-nums font-semibold">{fcfa(amounts.total)}</span>
                      <span className="text-xs text-secondary">
                        reste {fcfa(amounts.remaining)} · échéance {formatDateFR(due)}
                      </span>
                      <StatusChip status={status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="font-bold text-sm mb-2">Encaissements</h3>
              {fichePayments.length === 0 ? (
                <p className="text-sm text-secondary">Aucun encaissement.</p>
              ) : (
                <ul className="flex flex-col">
                  {fichePayments.map((p) => (
                    <li
                      key={p.id}
                      className="py-2 flex flex-wrap items-center gap-2 border-t text-sm first:border-t-0"
                      style={{ borderColor: 'var(--glass-border)' }}
                    >
                      <span className="tabular-nums w-20">{formatDateFR(p.date)}</span>
                      <span className="flex-1 font-semibold tabular-nums">{fcfa(p.amountFcfa)}</span>
                      <span className="text-xs text-secondary">{PAYMENT_METHOD_LABEL[p.method]}</span>
                      {ficheAllocations(p).length > 0 ? (
                        <span className="text-xs text-secondary">
                          {ficheAllocations(p).length} vente{ficheAllocations(p).length > 1 ? 's' : ''}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </Modal>

      {payClient ? (
        <PaymentModal
          open
          onClose={() => setPayClient(null)}
          client={payClient}
          balance={clientBalance(payClient.id, sales, saleLines, paymentAllocations, ept).remaining}
        />
      ) : null}

      {/* Confirmation suppression */}
      <Modal
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Supprimer le client ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void deleteClient()}>
              Supprimer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          « {confirmDelete?.name} » sera définitivement supprimé. Cette action est irréversible.
        </p>
      </Modal>
    </div>
  )
}
