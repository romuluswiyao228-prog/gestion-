import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { PaymentModal } from '../components/PaymentModal'
import { PriceChangeModal } from '../components/PriceChangeModal'
import { SaleFormModal } from '../components/SaleFormModal'
import { Button } from '../components/ui/Button'
import { Chip } from '../components/ui/Chip'
import { DataTable } from '../components/ui/DataTable'
import { DateRangePicker, type DateRange } from '../components/ui/DateRangePicker'
import { EmptyState } from '../components/ui/EmptyState'
import { GlassCard } from '../components/ui/GlassCard'
import { Modal } from '../components/ui/Modal'
import { Segmented } from '../components/ui/Segmented'
import { StatCard } from '../components/ui/StatCard'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import {
  bandCostEstimate,
  clientBalance,
  costPerTray,
  distributeAmount,
  dueDate,
  lineAmount,
  lotColorOf,
  priceInForce,
  saleAmounts,
  saleStatus,
  unpaidSalesForClient,
} from '../lib/calc'
import { addDays, formatDateFR, todayISO } from '../lib/dates'
import { fcfa, formatPO } from '../lib/format'
import {
  bandOptionLabel,
  CHANNEL_LABEL,
  CLIENT_TYPE_LABEL,
  EGG_COLOR_LABEL,
  SALE_STATUS_LABEL,
  SETTLEMENT_LABEL,
} from '../lib/labels'
import type {
  Channel,
  Client,
  EggColor,
  PriceChange,
  Sale,
  SaleStatus,
} from '../data/types'

type Tab = 'ventes' | 'prix' | 'journee'

const STATUS_ORDER: SaleStatus[] = ['en_retard', 'a_payer', 'partielle', 'payee']

const ALL_RANGE: DateRange = { from: '0000-01-01', to: '9999-12-31' }

export function VentesPage() {
  const {
    store,
    bands,
    clients,
    sales,
    saleLines,
    payments,
    paymentAllocations,
    priceChanges,
    eggMovements,
    expenses,
    productionEntries,
    settings,
  } = useData()
  const { push } = useToast()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayISO()
  const ept = settings.eggsPerTray

  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get('tab')
    return t === 'prix' || t === 'journee' ? t : 'ventes'
  })

  // ---------- Modales ----------
  const [saleModal, setSaleModal] = useState<{ open: boolean; sale: Sale | null }>({
    open: false,
    sale: null,
  })
  const [priceModal, setPriceModal] = useState<{
    open: boolean
    bandId: string | null
    channel: Channel | null
    eggColor: EggColor | null
    editing: PriceChange | null
  }>({ open: false, bandId: null, channel: null, eggColor: null, editing: null })
  const [paymentClient, setPaymentClient] = useState<Client | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Sale | null>(null)
  const [confirmDeletePrice, setConfirmDeletePrice] = useState<PriceChange | null>(null)

  const openTab = (t: Tab) => {
    setTab(t)
    setSearchParams(t === 'ventes' ? {} : { tab: t }, { replace: true })
  }

  // Actions rapides (?action=new|prix|journee)
  // gérées via useEffect ci-dessous

  // ---------- Helpers ----------
  const clientById = (id: string | null) => (id ? clients.find((c) => c.id === id) : undefined)
  const clientName = (id: string | null) => clientById(id)?.name ?? 'Client de passage'
  const bandName = (id: string) => bands.find((b) => b.id === id)?.name ?? '—'

  const amountsOf = (s: Sale) => saleAmounts(s, saleLines, paymentAllocations, ept)
  const statusOf = (s: Sale) => {
    const a = amountsOf(s)
    const due = dueDate(clientById(s.clientId) ?? null, s.date)
    return { amounts: a, due, status: saleStatus(s, today, a, due) }
  }

  const saleBandsSummary = (s: Sale) =>
    saleLines
      .filter((l) => l.saleId === s.id)
      .map((l) => {
        const band = bands.find((b) => b.id === l.bandId)
        const c = lotColorOf(l, band)
        const suffix = band?.eggColor === 'mixte' && c ? ` (${c === 'roux' ? 'roux' : 'blanc'})` : ''
        return `${bandName(l.bandId)}${suffix} ${formatPO(l.trays * ept + l.looseEggs, ept)}`
      })
      .join(' · ')

  // ---------- Cartes du jour ----------
  const todaySales = useMemo(() => sales.filter((s) => s.date === today), [sales, today])
  const ventesJour = todaySales.reduce((acc, s) => acc + amountsOf(s).total, 0)
  const plateauxJour = todaySales.reduce(
    (acc, s) =>
      acc +
      saleLines
        .filter((l) => l.saleId === s.id)
        .reduce((a, l) => a + l.trays * ept + l.looseEggs, 0),
    0,
  )
  const encaisseJour = payments
    .filter((p) => p.date === today)
    .reduce((acc, p) => acc + p.amountFcfa, 0)
  const aEncaisser = sales.reduce((acc, s) => acc + amountsOf(s).remaining, 0)

  // ---------- À encaisser ----------
  const receivables = useMemo(() => {
    return clients
      .filter((c) => !c.archived)
      .map((c) => {
        const bal = clientBalance(c.id, sales, saleLines, paymentAllocations, ept)
        const unpaid = unpaidSalesForClient(c, sales, saleLines, paymentAllocations, ept)
        const overdue = unpaid.some((u) => today > u.due)
        return { client: c, balance: bal, unpaid, overdue }
      })
      .filter((r) => r.balance.remaining > 0)
      .sort((a, b) => b.balance.remaining - a.balance.remaining)
  }, [clients, sales, saleLines, paymentAllocations, ept, today])

  // ---------- Filtres & liste des ventes ----------
  const [range, setRange] = useState<DateRange>(() => ({ from: addDays(today, -29), to: today }))
  const [fClient, setFClient] = useState('all')
  const [fChannel, setFChannel] = useState<'all' | Channel>('all')
  const [fStatus, setFStatus] = useState<'all' | SaleStatus>('all')
  const [fBand, setFBand] = useState('all')

  const filteredSales = useMemo(() => {
    return sales
      .filter((s) => s.date >= range.from && s.date <= range.to)
      .filter((s) => fClient === 'all' || s.clientId === fClient)
      .filter((s) => fChannel === 'all' || s.channel === fChannel)
      .filter((s) => fBand === 'all' || saleLines.some((l) => l.saleId === s.id && l.bandId === fBand))
      .map((s) => ({ sale: s, ...statusOf(s) }))
      .filter((r) => fStatus === 'all' || r.status === fStatus)
      .sort((a, b) => (a.sale.date < b.sale.date ? 1 : -1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales, saleLines, range, fClient, fChannel, fStatus, fBand, clients, paymentAllocations, ept, today])

  const exportCSV = () => {
    const header = 'Date;Client;Canal;Bandes;Montant;Payé;Reste;Statut\n'
    const lines = filteredSales.map((r) =>
      [
        r.sale.date,
        clientName(r.sale.clientId),
        CHANNEL_LABEL[r.sale.channel],
        saleBandsSummary(r.sale),
        r.amounts.total,
        r.amounts.paid,
        r.amounts.remaining,
        SALE_STATUS_LABEL[r.status],
      ].join(';'),
    )
    const blob = new Blob(['﻿' + header + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ventes-${range.from}-${range.to}.csv`
    a.click()
    URL.revokeObjectURL(url)
    push('Export CSV téléchargé', 'success')
  }

  const deleteSale = async () => {
    if (!store || !confirmDelete) return
    await store.deleteSale(confirmDelete.id)
    push('Vente supprimée', 'success')
    setConfirmDelete(null)
  }

  const deletePrice = async () => {
    if (!store || !confirmDeletePrice) return
    await store.remove('priceChanges', confirmDeletePrice.id)
    push('Prix supprimé', 'success')
    setConfirmDeletePrice(null)
  }

  // ---------- Onglet Prix ----------
  const activeBands = useMemo(() => bands.filter((b) => b.status === 'active'), [bands])

  const priceHistory = useMemo(() => {
    return [...priceChanges].sort((a, b) =>
      a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : 0,
    )
  }, [priceChanges])

  // Variation vs changement précédent (même bande/couleur/canal, effet antérieur)
  const priceColorOf = (pc: PriceChange): EggColor | null =>
    pc.eggColor === 'roux' || pc.eggColor === 'blanc'
      ? pc.eggColor
      : lotColorOf({ eggColor: null }, bands.find((b) => b.id === pc.bandId))
  const priceVariation = (pc: PriceChange): number | null => {
    const prev = priceChanges
      .filter(
        (c) =>
          c.bandId === pc.bandId &&
          c.channel === pc.channel &&
          priceColorOf(c) === priceColorOf(pc) &&
          c.effectiveFrom < pc.effectiveFrom,
      )
      .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0]
    if (!prev || prev.priceFcfa <= 0) return null
    return ((pc.priceFcfa - prev.priceFcfa) / prev.priceFcfa) * 100
  }

  // Coût de revient moyen par plateau : dépenses ÷ plateaux sains produits
  // (toute la période). Null tant qu'il manque une des deux données.
  const avgCostPerTray = useMemo(
    () => costPerTray(expenses, productionEntries, ALL_RANGE, ept),
    [expenses, productionEntries, ept],
  )

  // ---------- Onglet Journée ----------
  const [dayDate, setDayDate] = useState(today)
  const dayRows = useMemo(() => {
    const daySales = sales.filter((s) => s.date === dayDate)
    const byBand = new Map<
      string,
      { trays: number; loose: number; montant: number; encaisse: number }
    >()
    for (const s of daySales) {
      const ls = saleLines.filter((l) => l.saleId === s.id)
      const amounts = ls.map((l) => lineAmount(l.unitPriceFcfa, l.trays, l.looseEggs, ept))
      const paid = salePaidOf(s.id)
      const shares = distributeAmount(paid, amounts)
      ls.forEach((l, i) => {
        const cur = byBand.get(l.bandId) ?? { trays: 0, loose: 0, montant: 0, encaisse: 0 }
        cur.trays += l.trays
        cur.loose += l.looseEggs
        cur.montant += amounts[i]
        cur.encaisse += shares[i]
        byBand.set(l.bandId, cur)
      })
    }
    return { daySales, byBand }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales, saleLines, paymentAllocations, dayDate, ept])

  function salePaidOf(saleId: string): number {
    return paymentAllocations
      .filter((a) => a.saleId === saleId)
      .reduce((acc, a) => acc + a.amountFcfa, 0)
  }

  const dayTotals = useMemo(() => {
    let trays = 0
    let loose = 0
    let montant = 0
    let encaisse = 0
    for (const v of dayRows.byBand.values()) {
      trays += v.trays
      loose += v.loose
      montant += v.montant
      encaisse += v.encaisse
    }
    return { trays, loose, montant, encaisse, restant: montant - encaisse }
  }, [dayRows])

  const daySorties = useMemo(
    () =>
      eggMovements
        .filter((m) => m.date === dayDate && (m.kind === 'casse' || m.kind === 'perte' || m.kind === 'don'))
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [eggMovements, dayDate],
  )
  const SORTIE_LABEL = { casse: 'Cassé', perte: 'Perdu', don: 'Don' } as const

  // ---------- Actions rapides (?action=new|prix, ?tab=prix|journee) ----------
  useEffect(() => {
    const a = searchParams.get('action')
    const t = searchParams.get('tab')
    if (t === 'prix' || t === 'journee') setTab(t)
    if (a === 'new') setSaleModal({ open: true, sale: null })
    else if (a === 'prix') setTab('prix')
    else if (a === 'journee') setTab('journee')
    if (a || t) setSearchParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      <Reveal delay={0} className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Section ventes"
          value={tab}
          onChange={(t) => openTab(t)}
          options={[
            { value: 'ventes', label: 'Ventes' },
            { value: 'prix', label: 'Prix' },
            { value: 'journee', label: 'Journée' },
          ]}
        />
        {tab === 'ventes' ? (
          <Button onClick={() => setSaleModal({ open: true, sale: null })}>+ Nouvelle vente</Button>
        ) : tab === 'prix' ? (
          <Button
            onClick={() =>
              setPriceModal({ open: true, bandId: activeBands[0]?.id ?? null, channel: null, eggColor: null, editing: null })
            }
            disabled={activeBands.length === 0}
          >
            + Changer le prix
          </Button>
        ) : null}
      </Reveal>

      {tab === 'ventes' ? (
        <>
          {/* Cartes du jour */}
          <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
            <StatCard label="Ventes du jour" value={ventesJour > 0 ? fcfa(ventesJour) : '—'} revealDelay={0} />
            <StatCard label="Encaissé du jour" value={encaisseJour > 0 ? fcfa(encaisseJour) : '—'} revealDelay={55} />
            <StatCard label="À encaisser" value={aEncaisser > 0 ? fcfa(aEncaisser) : '—'} revealDelay={110} />
            <StatCard
              label="Plateaux vendus du jour"
              value={plateauxJour > 0 ? formatPO(plateauxJour, ept) : '—'}
              revealDelay={165}
            />
          </div>

          {/* À encaisser */}
          <Reveal delay={220}>
            <GlassCard className="p-5 md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-bold text-lg">À encaisser</h2>
                  <p className="text-sm text-secondary">
                    {receivables.length === 0
                      ? 'Aucun solde client pour l’instant.'
                      : `${receivables.length} client${receivables.length > 1 ? 's' : ''} · total ${fcfa(aEncaisser)}`}
                  </p>
                </div>
              </div>
              {receivables.length === 0 ? (
                <p className="text-sm text-secondary py-4 text-center">
                  Les soldes des clients apparaîtront ici dès qu’une vente ne sera pas soldée.
                </p>
              ) : (
                <ul className="flex flex-col">
                  {receivables.map((r) => (
                    <li
                      key={r.client.id}
                      className="py-3 flex flex-wrap items-center gap-3 border-t first:border-t-0"
                      style={{ borderColor: 'var(--glass-border)' }}
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-sm flex items-center gap-2">
                          {r.client.name}
                          {r.overdue ? (
                            <span
                              className="inline-block w-2 h-2 rounded-full shrink-0"
                              style={{
                                background: 'var(--danger)',
                                boxShadow: '0 0 0 3px color-mix(in srgb, var(--danger) 25%, transparent)',
                              }}
                              title="Vente en retard"
                              aria-label="Vente en retard"
                            />
                          ) : null}
                        </p>
                        <p className="text-xs text-secondary">
                          {CLIENT_TYPE_LABEL[r.client.type]} · {SETTLEMENT_LABEL[r.client.settlement]}
                          {r.overdue ? ' · retard de paiement' : ''}
                        </p>
                      </div>
                      <span className="text-sm font-bold tabular-nums">{fcfa(r.balance.remaining)}</span>
                      <Button
                        variant="outline"
                        className="!py-1.5 !px-3 text-xs"
                        onClick={() => setPaymentClient(r.client)}
                      >
                        Encaisser
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </Reveal>

          {/* Liste des ventes */}
          <Reveal delay={275}>
            <GlassCard className="p-5 md:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="font-bold text-lg">Ventes</h2>
                <Button variant="outline" onClick={exportCSV} disabled={filteredSales.length === 0}>
                  Exporter CSV
                </Button>
              </div>

              <div className="flex flex-col gap-4 mb-4">
                <DateRangePicker value={range} onChange={setRange} />
                <div className="flex flex-wrap gap-3">
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Client
                    <select
                      className="field-input !w-auto"
                      value={fClient}
                      onChange={(e) => setFClient(e.target.value)}
                    >
                      <option value="all">Tous</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Canal
                    <select
                      className="field-input !w-auto"
                      value={fChannel}
                      onChange={(e) => setFChannel(e.target.value as 'all' | Channel)}
                    >
                      <option value="all">Tous</option>
                      <option value="ferme">Ferme</option>
                      <option value="boutique">Boutique</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Statut
                    <select
                      className="field-input !w-auto"
                      value={fStatus}
                      onChange={(e) => setFStatus(e.target.value as 'all' | SaleStatus)}
                    >
                      <option value="all">Tous</option>
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {SALE_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-semibold">
                    Bande
                    <select
                      className="field-input !w-auto"
                      value={fBand}
                      onChange={(e) => setFBand(e.target.value)}
                    >
                      <option value="all">Toutes</option>
                      {bands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {bandOptionLabel(b)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {filteredSales.length === 0 ? (
                <EmptyState
                  title="Aucune vente sur cette période"
                  message={
                    bands.length === 0
                      ? 'Créez d’abord une bande pour pouvoir enregistrer une vente.'
                      : 'Enregistrez votre première vente pour suivre les encaissements et le stock.'
                  }
                  action={
                    bands.length === 0 ? (
                      <Button
                        onClick={() => navigate('/bandes?action=new')}
                        className="!py-1.5 text-xs"
                      >
                        Créer une bande
                      </Button>
                    ) : (
                      <Button onClick={() => setSaleModal({ open: true, sale: null })} className="!py-1.5 text-xs">
                        Nouvelle vente
                      </Button>
                    )
                  }
                />
              ) : (
                <DataTable
                  columns={[
                    { key: 'date', header: 'Date', render: (r) => formatDateFR(r.sale.date) },
                    { key: 'client', header: 'Client', role: 'title', render: (r) => clientName(r.sale.clientId) },
                    { key: 'canal', header: 'Canal', render: (r) => CHANNEL_LABEL[r.sale.channel] },
                    {
                      key: 'bandes',
                      header: 'Bandes',
                      render: (r) => (
                        <span className="text-secondary text-xs">{saleBandsSummary(r.sale)}</span>
                      ),
                    },
                    {
                      key: 'montant',
                      header: 'Montant',
                      role: 'amount',
                      render: (r) => <span className="tabular-nums font-semibold">{fcfa(r.amounts.total)}</span>,
                    },
                    {
                      key: 'paye',
                      header: 'Payé',
                      render: (r) => <span className="tabular-nums">{fcfa(r.amounts.paid)}</span>,
                    },
                    {
                      key: 'reste',
                      header: 'Reste',
                      role: 'amount',
                      render: (r) =>
                        r.amounts.remaining > 0 ? (
                          <span className="tabular-nums font-semibold">{fcfa(r.amounts.remaining)}</span>
                        ) : (
                          <span className="text-secondary">—</span>
                        ),
                    },
                    {
                      key: 'statut',
                      header: 'Statut',
                      render: (r) =>
                        r.status === 'en_retard' ? (
                          <span
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded-full"
                            style={{
                              border: '1.5px solid var(--danger)',
                              color: 'var(--danger)',
                            }}
                          >
                            <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background: 'var(--danger)' }} />
                            {SALE_STATUS_LABEL[r.status]}
                          </span>
                        ) : (
                          <Chip>{SALE_STATUS_LABEL[r.status]}</Chip>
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
                            onClick={() => setSaleModal({ open: true, sale: r.sale })}
                          >
                            Modifier
                          </Button>
                          <Button
                            variant="outline"
                            className="!py-1 !px-2.5 text-xs"
                            onClick={() => setConfirmDelete(r.sale)}
                          >
                            Supprimer
                          </Button>
                        </div>
                      ),
                    },
                  ]}
                  rows={filteredSales}
                  rowKey={(r) => r.sale.id}
                  emptyMessage="Aucune vente pour ces filtres"
                />
              )}
            </GlassCard>
          </Reveal>
        </>
      ) : null}

      {tab === 'prix' ? (
        <>
          {/* Prix par bande */}
          <Reveal delay={0}>
            <GlassCard className="p-5 md:p-6">
              <h2 className="font-bold text-lg mb-1">Prix du plateau par bande</h2>
              <p className="text-sm text-secondary mb-4">
                Prix en vigueur aujourd’hui, par canal. Un changement s’applique à partir de sa date
                d’effet.
              </p>
              {activeBands.length === 0 ? (
                <EmptyState
                  title="Aucune bande active"
                  message="Créez ou réactivez une bande pour définir ses prix."
                />
              ) : (
                <div className="flex flex-col">
                  {activeBands.map((b) => {
                    const costEst = expenses.length > 0
                      ? bandCostEstimate(b.id, expenses, productionEntries, bands, ept)
                      : null
                    const isMixte = b.eggColor === 'mixte'
                    const colors: (EggColor | null)[] = isMixte ? ['roux', 'blanc'] : [null]
                    const priceLine = (color: EggColor | null) => {
                      const pf = priceInForce(priceChanges, b.id, 'ferme', today, color)
                      const pb = priceInForce(priceChanges, b.id, 'boutique', today, color)
                      const margin = (price: number | null) =>
                        price !== null && costEst !== null ? price - costEst : null
                      return (
                        <p className="text-xs text-secondary">
                          {color ? `${EGG_COLOR_LABEL[color]} · ` : ''}
                          Ferme : {pf ? `${fcfa(pf.priceFcfa)} (depuis le ${formatDateFR(pf.effectiveFrom)})` : '—'}
                          {' · '}
                          Boutique : {pb ? `${fcfa(pb.priceFcfa)} (depuis le ${formatDateFR(pb.effectiveFrom)})` : '—'}
                          {costEst !== null || pf || pb ? (
                            <span className="block mt-0.5" style={{ color: 'var(--secondary)' }}>
                              Coût estimé : {costEst !== null ? `${fcfa(Math.round(costEst))} / plateau` : '—'}
                              {' · '}Marge ferme : {margin(pf?.priceFcfa ?? null) !== null ? fcfa(Math.round(margin(pf!.priceFcfa)!)) : '—'}
                              {' · '}Marge boutique : {margin(pb?.priceFcfa ?? null) !== null ? fcfa(Math.round(margin(pb!.priceFcfa)!)) : '—'}
                            </span>
                          ) : null}
                        </p>
                      )
                    }
                    return (
                      <div
                        key={b.id}
                        className="py-3 flex flex-wrap items-center gap-3 border-t first:border-t-0"
                        style={{ borderColor: 'var(--glass-border)' }}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm">{b.name}</p>
                          {isMixte ? (
                            <div className="mt-1 flex flex-col gap-2">
                              {colors.map((c) => (
                                <div key={c ?? 'all'}>{priceLine(c)}</div>
                              ))}
                            </div>
                          ) : (
                            priceLine(null)
                          )}
                        </div>
                        {isMixte ? (
                          colors.map((c) => (
                            <Button
                              key={c ?? 'x'}
                              variant="outline"
                              className="!py-1.5 !px-3 text-xs"
                              onClick={() =>
                                setPriceModal({ open: true, bandId: b.id, channel: null, eggColor: c, editing: null })
                              }
                            >
                              {c ? `Prix ${c === 'roux' ? 'roux' : 'blanc'}` : 'Changer le prix'}
                            </Button>
                          ))
                        ) : (
                          <Button
                            variant="outline"
                            className="!py-1.5 !px-3 text-xs"
                            onClick={() =>
                              setPriceModal({ open: true, bandId: b.id, channel: null, eggColor: null, editing: null })
                            }
                          >
                            Changer le prix
                          </Button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </GlassCard>
          </Reveal>

          {/* Coût de revient */}
          <Reveal delay={55}>
            <GlassCard className="p-5">
              <p className="text-sm text-secondary">Prix de revient moyen par plateau</p>
              {avgCostPerTray === null ? (
                <p className="text-sm mt-1">
                  <span className="font-bold tabular-nums">—</span>{' '}
                  <span className="text-secondary">Disponible dès que des dépenses et de la production sont saisies</span>
                </p>
              ) : (
                <p className="text-2xl font-bold tabular-nums mt-1">{fcfa(Math.round(avgCostPerTray))}</p>
              )}
            </GlassCard>
          </Reveal>

          {/* Historique */}
          <Reveal delay={110}>
            <GlassCard className="p-5 md:p-6">
              <h2 className="font-bold text-lg mb-4">Historique des prix</h2>
              {priceHistory.length === 0 ? (
                <p className="text-sm text-secondary py-4 text-center">
                  Aucun changement de prix enregistré.
                </p>
              ) : (
                <ul className="flex flex-col">
                  {priceHistory.map((pc) => {
                    const v = priceVariation(pc)
                    return (
                      <li
                        key={pc.id}
                        className="py-3 flex flex-wrap items-center gap-3 border-t first:border-t-0"
                        style={{ borderColor: 'var(--glass-border)' }}
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm">
                            {bandName(pc.bandId)} · {CHANNEL_LABEL[pc.channel]}
                            {pc.eggColor ? ` · ${EGG_COLOR_LABEL[pc.eggColor]}` : ''}
                          </p>
                          <p className="text-xs text-secondary">
                            {fcfa(pc.priceFcfa)} · effet le {formatDateFR(pc.effectiveFrom)}
                            {v !== null ? (
                              <span className={`trend ml-2 ${v >= 0 ? 'up' : 'down'}`}>
                                {v >= 0 ? '+' : ''}
                                {v.toFixed(0)} %
                              </span>
                            ) : null}
                            {pc.note ? ` · ${pc.note}` : ''}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          className="!py-1 !px-2.5 text-xs"
                          onClick={() => setPriceModal({ open: true, bandId: null, channel: null, eggColor: null, editing: pc })}
                        >
                          Modifier
                        </Button>
                        <Button
                          variant="outline"
                          className="!py-1 !px-2.5 text-xs"
                          onClick={() => setConfirmDeletePrice(pc)}
                        >
                          Supprimer
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </GlassCard>
          </Reveal>
        </>
      ) : null}

      {tab === 'journee' ? (
        <>
          <Reveal delay={0}>
            <GlassCard className="p-5 md:p-6">
              <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
                <h2 className="font-bold text-lg">Journée du {formatDateFR(dayDate)}</h2>
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Date
                  <input
                    type="date"
                    className="field-input"
                    value={dayDate}
                    max={today}
                    onChange={(e) => setDayDate(e.target.value)}
                  />
                </label>
              </div>
              {dayRows.daySales.length === 0 ? (
                <p className="text-sm text-secondary py-6 text-center">
                  Aucune vente ce jour-là.
                </p>
              ) : (
                <>
                  <DataTable
                    columns={[
                      { key: 'bande', header: 'Bande', role: 'title', render: (r) => bandName(r[0]) },
                      {
                        key: 'p',
                        header: 'Plateaux vendus',
                        render: (r) => {
                          const v = r[1]
                          return (
                            <span className="tabular-nums">
                              {v.trays}
                              {v.loose > 0 ? ` + ${v.loose} œufs` : ''}
                            </span>
                          )
                        },
                      },
                      {
                        key: 'm',
                        header: 'Montant',
                        role: 'amount',
                        render: (r) => <span className="tabular-nums font-semibold">{fcfa(r[1].montant)}</span>,
                      },
                      {
                        key: 'e',
                        header: 'Encaissé',
                        render: (r) => <span className="tabular-nums">{fcfa(r[1].encaisse)}</span>,
                      },
                      {
                        key: 'r',
                        header: 'Restant',
                        render: (r) =>
                          r[1].montant - r[1].encaisse > 0 ? (
                            <span className="tabular-nums font-semibold">
                              {fcfa(r[1].montant - r[1].encaisse)}
                            </span>
                          ) : (
                            <span className="text-secondary">—</span>
                          ),
                      },
                    ]}
                    rows={[...dayRows.byBand.entries()]}
                    rowKey={(r) => r[0]}
                    emptyMessage="Aucune vente ce jour-là"
                  />
                  <div className="mt-4 pt-3 flex flex-wrap gap-x-8 gap-y-1 text-sm font-bold tabular-nums"
                    style={{ borderTop: '1px solid var(--glass-border)' }}
                  >
                    <span>Total : {formatPO(dayTotals.trays * ept + dayTotals.loose, ept)}</span>
                    <span>Montant : {fcfa(dayTotals.montant)}</span>
                    <span>Encaissé : {fcfa(dayTotals.encaisse)}</span>
                    <span>Restant : {dayTotals.restant > 0 ? fcfa(dayTotals.restant) : '—'}</span>
                  </div>
                </>
              )}
            </GlassCard>
          </Reveal>

          <Reveal delay={55}>
            <GlassCard className="p-5 md:p-6">
              <h2 className="font-bold text-lg mb-4">Sorties sans argent du jour</h2>
              {daySorties.length === 0 ? (
                <p className="text-sm text-secondary py-4 text-center">
                  Aucune sortie (cassé, perdu, don) ce jour-là.
                </p>
              ) : (
                <ul className="flex flex-col">
                  {daySorties.map((m) => (
                    <li
                      key={m.id}
                      className="py-2.5 flex items-center gap-3 border-t first:border-t-0 text-sm"
                      style={{ borderColor: 'var(--glass-border)' }}
                    >
                      <span className="font-semibold">{(SORTIE_LABEL as Record<string, string>)[m.kind]}</span>
                      <span className="text-secondary">{bandName(m.bandId)}</span>
                      <span className="ml-auto tabular-nums font-semibold">
                        −{formatPO(Math.abs(m.eggs), ept)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </GlassCard>
          </Reveal>
        </>
      ) : null}

      {/* Modales */}
      <SaleFormModal
        open={saleModal.open}
        onClose={() => setSaleModal({ open: false, sale: null })}
        sale={saleModal.sale}
        onDefinePrice={(bandId, ch, eggColor) => {
          setSaleModal({ open: false, sale: null })
          setPriceModal({ open: true, bandId, channel: ch, eggColor: eggColor ?? null, editing: null })
        }}
      />
      <PriceChangeModal
        open={priceModal.open}
        onClose={() => setPriceModal({ open: false, bandId: null, channel: null, eggColor: null, editing: null })}
        bandId={priceModal.bandId}
        channel={priceModal.channel}
        eggColor={priceModal.eggColor}
        editing={priceModal.editing}
      />
      {paymentClient ? (
        <PaymentModal
          open
          onClose={() => setPaymentClient(null)}
          client={paymentClient}
          balance={clientBalance(paymentClient.id, sales, saleLines, paymentAllocations, ept).remaining}
        />
      ) : null}

      <Modal
        open={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Supprimer la vente ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDelete(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void deleteSale()}>
              Supprimer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          La vente du {confirmDelete ? formatDateFR(confirmDelete.date) : ''} sera supprimée : ses
          lignes, ses mouvements d’œufs (le stock remontera) et ses répartitions d’encaissement
          seront retirés.
        </p>
      </Modal>

      <Modal
        open={confirmDeletePrice !== null}
        onClose={() => setConfirmDeletePrice(null)}
        title="Supprimer ce changement de prix ?"
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmDeletePrice(null)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => void deletePrice()}>
              Supprimer
            </Button>
          </div>
        }
      >
        <p className="text-sm text-secondary">
          Le prix {confirmDeletePrice ? fcfa(confirmDeletePrice.priceFcfa) : ''} pour{' '}
          {confirmDeletePrice ? bandName(confirmDeletePrice.bandId) : ''} (
          {confirmDeletePrice ? CHANNEL_LABEL[confirmDeletePrice.channel].toLowerCase() : ''}) sera
          retiré de l’historique.
        </p>
      </Modal>
    </div>
  )
}
