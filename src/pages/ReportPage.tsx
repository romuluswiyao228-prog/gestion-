import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ProductionChart, type ChartSeries } from '../components/charts/ProductionChart'
import { Button } from '../components/ui/Button'
import { DateRangePicker } from '../components/ui/DateRangePicker'
import { Segmented } from '../components/ui/Segmented'
import { Skeleton } from '../components/ui/Skeleton'
import { useData } from '../data/hooks'
import {
  autoReading,
  bandById,
  bestWorstDay,
  brokenTotal,
  categoryBreakdown,
  clientBalance,
  costPerTray,
  dailyProductionByBand,
  dailyProductionByBandColor,
  dailyProductionTotal,
  datesInRange,
  expensesTotalInRange,
  healthyEggs,
  lineAmount,
  previousPeriod,
  productionDropsVsYesterday,
  productionTotals,
  saleAmounts,
  salesTotalInRange,
  stockByBand,
  stockOf,
  stockTotalByColor,
  supplyStock,
  totalsByColor,
  treasury,
} from '../lib/calc'
import { addDays, formatDateFR, isISODate, todayISO } from '../lib/dates'
import { fcfa, formatPO } from '../lib/format'
import { eggColorLabel, EGG_COLOR_LABEL, PAYMENT_METHOD_LABEL, SUPPLY_CATEGORY_LABEL } from '../lib/labels'
import { bandCurves } from '../lib/chartColors'
import { EggTag } from '../components/EggTag'
import type { Band, EggColor, ProductionEntry } from '../data/types'

function rangeFromParams(sp: URLSearchParams): { from: string; to: string } {
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  if (isISODate(from) && isISODate(to) && from <= to) return { from, to }
  const t = todayISO()
  return { from: addDays(t, -6), to: t }
}

/** Bande la plus stable : plus faible coefficient de variation des totaux journaliers (>= 3 jours). */
function mostStableBand(
  entries: ProductionEntry[],
  bands: Band[],
  dates: string[],
  eggsPerTray: number,
): string | null {
  let best: { name: string; cv: number } | null = null
  for (const b of bands) {
    const vals = dates
      .map((d) =>
        productionTotals(
          entries.filter((e) => e.bandId === b.id && e.date === d),
          eggsPerTray,
        ).eggs,
      )
      .filter((v) => v > 0)
    if (vals.length < 3) continue
    const mean = vals.reduce((a, v) => a + v, 0) / vals.length
    if (mean <= 0) continue
    const variance = vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length
    const cv = Math.sqrt(variance) / mean
    if (!best || cv < best.cv) best = { name: b.name, cv }
  }
  return best?.name ?? null
}

export function ReportPage() {
  const { ready, bands, productionEntries, sales, saleLines, paymentAllocations, payments, expenses, expenseCategories, cashMovements, cashCounts, supplyItems, supplyMovements, eggMovements, clients, farmEvents, settings } = useData()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const range = useMemo(() => rangeFromParams(searchParams), [searchParams])
  const setRange = (r: { from: string; to: string }) =>
    setSearchParams({ from: r.from, to: r.to })
  const [report, setReport] = useState<'production' | 'bilan' | 'client' | 'stocks' | 'caisse'>('production')
  const [reportClient, setReportClient] = useState('')
  const { eggsPerTray, farmName } = settings

  const dates = useMemo(() => datesInRange(range), [range])
  const entries = useMemo(
    () => productionEntries.filter((e) => e.date >= range.from && e.date <= range.to),
    [productionEntries, range.from, range.to],
  )
  const activeBands = useMemo(() => bands.filter((b) => b.status === 'active'), [bands])
  const prodByBand = useMemo(() => dailyProductionByBand(entries, bands, eggsPerTray), [entries, bands, eggsPerTray])
  const prodTotal = useMemo(() => dailyProductionTotal(entries, eggsPerTray), [entries, eggsPerTray])

  // ---------- Lecture automatique ----------
  const reading = useMemo(() => {
    const totals = productionTotals(entries, eggsPerTray)
    const daily = new Map<string, number>()
    for (const d of dates) daily.set(d, prodTotal.get(d) ?? 0)
    const { best, worst } = bestWorstDay(daily)

    const drops = productionDropsVsYesterday(productionEntries, bands, eggsPerTray, todayISO())
      .filter((d) => d.toDate >= range.from && d.toDate <= range.to)
      .sort((a, b) => b.dropPct - a.dropPct)
    const top = drops[0]

    const stable = mostStableBand(entries, activeBands, dates, eggsPerTray)

    return autoReading({
      measureLabel: 'Production',
      range,
      total: totals.eggs,
      dailyAvg: totals.eggs / Math.max(1, dates.length),
      best,
      worst,
      biggestDrop: top
        ? { date: top.toDate, bandName: bandById(bands, top.bandId)?.name ?? '', dropPct: top.dropPct }
        : null,
      mostStableBand: stable,
      eventsOnWorstDay: worst ? farmEvents.filter((e) => e.date === worst.date) : [],
    })
  }, [entries, bands, activeBands, dates, prodTotal, eggsPerTray, productionEntries, farmEvents, range])

  const prodByBandColor = useMemo(
    () => dailyProductionByBandColor(entries, bands, eggsPerTray),
    [entries, bands, eggsPerTray],
  )

  // ---------- Série pour le graphique (en plateaux) ----------
  const chartSeries = useMemo<ChartSeries[]>(() => {
    const toPlateaux = (m: Map<string, number> | undefined) =>
      dates.map((d) => ((m?.get(d) ?? 0) / eggsPerTray))
    const curves = bandCurves(activeBands)
    const out: ChartSeries[] = [
      {
        key: 'general',
        label: 'Général',
        values: toPlateaux(prodTotal),
        colorVar: 'var(--chart-general)',
        isGeneral: true,
      },
    ]
    for (const b of activeBands) {
      const sublabel = eggColorLabel(b.eggColor)
      for (const cv of curves.get(b.id) ?? []) {
        const key = cv.sub ? `${b.id}:${cv.sub}` : b.id
        const values = cv.sub
          ? dates.map(
              (d) =>
                ((prodByBandColor.get(b.id)?.get(cv.sub as EggColor)?.get(d) ?? 0) / eggsPerTray),
            )
          : toPlateaux(prodByBand.get(b.id))
        out.push({
          key,
          label: cv.label,
          sublabel,
          values,
          colorVar: cv.colorVar,
        })
      }
    }
    return out
  }, [dates, prodTotal, prodByBand, prodByBandColor, activeBands, eggsPerTray])

  // ---------- Tableau ----------
  const tableRows = useMemo(() => {
    return dates.map((d) => {
      const cells = activeBands.map((b) => {
        const e = entries.find((x) => x.bandId === b.id && x.date === d)
        return e ? healthyEggs(e, eggsPerTray) : null
      })
      const broken = entries.filter((e) => e.date === d).reduce((a, e) => a + e.brokenEggs, 0)
      const totalSains = cells.reduce<number>((a, c) => a + (c ?? 0), 0)
      const hasAny = cells.some((c) => c !== null)
      return { date: d, cells, broken: hasAny ? broken : null, total: hasAny ? totalSains : null }
    })
  }, [dates, entries, activeBands, eggsPerTray])

  const bandTotals = useMemo(
    () =>
      activeBands.map((b) => ({
        band: b,
        total: entries
          .filter((e) => e.bandId === b.id)
          .reduce((a, e) => a + healthyEggs(e, eggsPerTray), 0),
        broken: brokenTotal(entries.filter((e) => e.bandId === b.id)),
      })),
    [activeBands, entries, eggsPerTray],
  )
  const grandTotal = bandTotals.reduce((a, t) => a + t.total, 0)
  const grandBroken = bandTotals.reduce((a, t) => a + t.broken, 0)

  // Totaux par couleur de lot (toutes bandes, mixtes comprises).
  const colorTotals = useMemo(
    () => totalsByColor(entries, bands, range, eggsPerTray),
    [entries, bands, range, eggsPerTray],
  )
  const hasColorData = colorTotals.roux.eggs + colorTotals.roux.brokenEggs +
    colorTotals.blanc.eggs + colorTotals.blanc.brokenEggs > 0

  // ---------- Ventes de la période, par bande ----------
  const salesByBand = useMemo(() => {
    const rangeSales = sales.filter((s) => s.date >= range.from && s.date <= range.to)
    if (rangeSales.length === 0) return []
    const ids = new Set(rangeSales.map((s) => s.id))
    const map = new Map<string, { trays: number; loose: number; montant: number }>()
    for (const l of saleLines) {
      if (!ids.has(l.saleId)) continue
      const cur = map.get(l.bandId) ?? { trays: 0, loose: 0, montant: 0 }
      cur.trays += l.trays
      cur.loose += l.looseEggs
      cur.montant += lineAmount(l.unitPriceFcfa, l.trays, l.looseEggs, eggsPerTray)
      map.set(l.bandId, cur)
    }
    return [...map.entries()].map(([bandId, v]) => ({
      band: bandById(bands, bandId),
      ...v,
    }))
  }, [sales, saleLines, range, bands, eggsPerTray])
  const salesGrand = salesByBand.reduce(
    (acc, r) => ({
      trays: acc.trays + r.trays,
      loose: acc.loose + r.loose,
      montant: acc.montant + r.montant,
    }),
    { trays: 0, loose: 0, montant: 0 },
  )

  // ---------- Dépenses / trésorerie de la période ----------
  const expenseBreakdown = useMemo(
    () => categoryBreakdown(expenses, expenseCategories, range),
    [expenses, expenseCategories, range],
  )
  const expensesTotalPeriod = expenseBreakdown.reduce((a, r) => a + r.amount, 0)
  const costTray = useMemo(
    () => costPerTray(expenses, productionEntries, range, eggsPerTray),
    [expenses, productionEntries, range, eggsPerTray],
  )
  const treso = useMemo(
    () => treasury(payments, expenses, cashMovements, range),
    [payments, expenses, cashMovements, range],
  )

  // ---------- Données des autres rapports ----------
  const prevRange = useMemo(() => previousPeriod(range), [range])
  const ventesTotal = useMemo(
    () => salesTotalInRange(sales, saleLines, range, eggsPerTray),
    [sales, saleLines, range, eggsPerTray],
  )
  const ventesPrev = useMemo(
    () => salesTotalInRange(sales, saleLines, prevRange, eggsPerTray),
    [sales, saleLines, prevRange, eggsPerTray],
  )
  const depensesTotal = expensesTotalInRange(expenses, range)
  const depensesPrev = expensesTotalInRange(expenses, prevRange)
  const prodTotalPeriod = useMemo(() => productionTotals(entries, eggsPerTray).eggs, [entries, eggsPerTray])
  const prodTotalPrev = useMemo(
    () =>
      productionTotals(
        productionEntries.filter((e) => e.date >= prevRange.from && e.date <= prevRange.to),
        eggsPerTray,
      ).eggs,
    [productionEntries, prevRange, eggsPerTray],
  )
  const aEncaisserTotal = useMemo(
    () =>
      sales.reduce(
        (acc, s) => acc + saleAmounts(s, saleLines, paymentAllocations, eggsPerTray).remaining,
        0,
      ),
    [sales, saleLines, paymentAllocations, eggsPerTray],
  )
  const resultatNet = ventesTotal - depensesTotal
  const resultatPrev = ventesPrev - depensesPrev

  // Relevé client
  const clientSel = clients.find((c) => c.id === reportClient) ?? null
  const clientReport = useMemo(() => {
    if (!clientSel) return null
    const csales = sales.filter(
      (s) => s.clientId === clientSel.id && s.date >= range.from && s.date <= range.to,
    )
    const cpays = payments.filter(
      (p) => p.clientId === clientSel.id && p.date >= range.from && p.date <= range.to,
    )
    const solde = clientBalance(clientSel.id, sales, saleLines, paymentAllocations, eggsPerTray)
    const lines = csales.flatMap((s) =>
      saleLines
        .filter((l) => l.saleId === s.id)
        .map((l) => ({ sale: s, line: l, montant: lineAmount(l.unitPriceFcfa, l.trays, l.looseEggs, eggsPerTray) })),
    )
    return { csales, cpays, solde, lines }
  }, [clientSel, sales, saleLines, payments, paymentAllocations, range, eggsPerTray])

  // Journal de caisse : encaissements + mouvements + dépenses, triés par date.
  const journalCaisse = useMemo(() => {
    type Row = { date: string; label: string; detail: string; montant: number }
    const rows: Row[] = []
    for (const p of payments) {
      if (p.date < range.from || p.date > range.to) continue
      const c = clients.find((x) => x.id === p.clientId)
      rows.push({
        date: p.date,
        label: 'Encaissement',
        detail: `${c?.name ?? '—'} · ${PAYMENT_METHOD_LABEL[p.method]}`,
        montant: p.amountFcfa,
      })
    }
    for (const m of cashMovements) {
      if (m.date < range.from || m.date > range.to) continue
      const sign = m.kind === 'apport_promoteur' || m.kind === 'autre_entree' ? 1 : -1
      rows.push({
        date: m.date,
        label: m.kind === 'apport_promoteur' ? 'Apport du promoteur' : m.kind === 'remboursement' ? 'Remboursement' : m.kind === 'retrait' ? 'Retrait' : m.kind === 'autre_entree' ? 'Autre entrée' : 'Autre sortie',
        detail: m.note || '—',
        montant: sign * m.amountFcfa,
      })
    }
    for (const e of expenses) {
      if (e.date < range.from || e.date > range.to) continue
      const cat = expenseCategories.find((c) => c.id === e.categoryId)?.name ?? '—'
      rows.push({ date: e.date, label: 'Dépense', detail: cat, montant: -e.amountFcfa })
    }
    return rows.sort((a, b) => (a.date < b.date ? -1 : 1))
  }, [payments, cashMovements, expenses, clients, expenseCategories, range])

  // État des stocks
  const eggStocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const eggStocksByColor = useMemo(
    () => stockTotalByColor(eggMovements, bands),
    [eggMovements, bands],
  )
  const supplyRows = useMemo(
    () =>
      supplyItems
        .filter((i) => i.active)
        .map((i) => ({ item: i, stock: supplyStock(supplyMovements, i.id) }))
        .sort((a, b) => a.item.name.localeCompare(b.item.name)),
    [supplyItems, supplyMovements],
  )

  // ---------- Export CSV ----------
  const exportCsv = () => {
    let csv = ''
    let name = 'rapport'
    const download = (content: string, filename: string) => {
      const blob = new Blob(['﻿' + content], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
    }
    if (report === 'production') {
      const header = ['Date', ...activeBands.map((b) => b.name), 'Cassés', 'Total'].join(';')
      const rows = tableRows.map((r) =>
        [
          r.date,
          ...r.cells.map((c) => (c === null ? '' : String(c))),
          r.broken === null ? '' : String(r.broken),
          r.total === null ? '' : String(r.total),
        ].join(';'),
      )
      const totalsRow = [
        'TOTAL',
        ...bandTotals.map((t) => String(t.total)),
        String(grandBroken),
        String(grandTotal),
      ].join(';')
      const colorRows = hasColorData
        ? (['roux', 'blanc'] as EggColor[]).map((c) =>
            [
              `Œufs ${c === 'roux' ? 'roux' : 'blanc'}`,
              String(colorTotals[c].eggs + colorTotals[c].brokenEggs),
              String(colorTotals[c].brokenEggs),
            ].join(';'),
          )
        : []
      csv = [header, ...rows, totalsRow, ...colorRows].join('\n')
      name = `production-${range.from}-au-${range.to}.csv`
    } else if (report === 'bilan') {
      csv = [
        'Indicateur;Valeur',
        `Ventes;${ventesTotal}`,
        `Dépenses;${depensesTotal}`,
        `Résultat net;${resultatNet}`,
        `À encaisser;${aEncaisserTotal}`,
        `Trésorerie;${treso.solde}`,
        `Production (œufs);${prodTotalPeriod}`,
        `Production œufs roux (œufs);${colorTotals.roux.eggs + colorTotals.roux.brokenEggs}`,
        `Production œufs blancs (œufs);${colorTotals.blanc.eggs + colorTotals.blanc.brokenEggs}`,
        `Coût / plateau;${costTray ?? ''}`,
      ].join('\n')
      name = `bilan-${range.from}-au-${range.to}.csv`
    } else if (report === 'client' && clientReport) {
      csv = [
        'Date;Type;Détail;Montant',
        ...clientReport.lines.map((r) => [r.sale.date, 'Vente', bandById(bands, r.line.bandId)?.name ?? '', r.montant].join(';')),
        ...clientReport.cpays.map((p) => [p.date, 'Encaissement', PAYMENT_METHOD_LABEL[p.method], p.amountFcfa].join(';')),
        `SOLDE;;${clientReport.solde.remaining}`,
      ].join('\n')
      name = `releve-${clientSel?.name ?? 'client'}-${range.from}-au-${range.to}.csv`
    } else if (report === 'stocks') {
      csv = [
        'Article;Catégorie;Unité;Stock',
        ...supplyRows.map((r) => [r.item.name, SUPPLY_CATEGORY_LABEL[r.item.category], r.item.unit, r.stock].join(';')),
        ...bands.flatMap((b) =>
          b.eggColor === 'mixte'
            ? (['roux', 'blanc'] as EggColor[]).map((c) =>
                [`Œufs — ${b.name} (${EGG_COLOR_LABEL[c]})`, 'Œufs', 'œufs', stockOf(eggMovements, b.id, c, bands)].join(';'),
              )
            : [`Œufs — ${b.name}`, 'Œufs', 'œufs', eggStocks.get(b.id) ?? 0].join(';'),
        ),
        ['Œufs roux — total', 'Œufs', 'œufs', Math.max(0, eggStocksByColor.roux)].join(';'),
        ['Œufs blancs — total', 'Œufs', 'œufs', Math.max(0, eggStocksByColor.blanc)].join(';'),
      ].join('\n')
      name = 'etat-stocks.csv'
    } else {
      csv = [
        'Date;Type;Détail;Montant',
        ...journalCaisse.map((r) => [r.date, r.label, r.detail, r.montant].join(';')),
      ].join('\n')
      name = `journal-caisse-${range.from}-au-${range.to}.csv`
    }
    download(csv, name)
  }

  const sameDay = range.from === range.to
  const periodLabel = sameDay
    ? formatDateFR(range.from)
    : `${formatDateFR(range.from)} au ${formatDateFR(range.to)}`
  const title =
    report === 'production'
      ? `Production du ${periodLabel}`
      : report === 'bilan'
        ? `Bilan de la période — ${periodLabel}`
        : report === 'client'
          ? `Relevé client — ${periodLabel}`
          : report === 'stocks'
            ? 'État des stocks'
            : `Journal de caisse — ${periodLabel}`

  if (!ready) {
    return (
      <div className="flex flex-col gap-4 max-w-4xl">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-72" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  return (
    <div data-theme="blanc" className="report-page -mx-4 md:-mx-8 px-4 md:px-8 py-6 md:py-10" style={{ background: '#fff', color: '#111', minHeight: '100%' }}>
      <div className="max-w-4xl mx-auto flex flex-col gap-6">
        {/* Choix du rapport et de la période */}
        <div className="flex flex-col gap-3 no-print">
          <Segmented
            ariaLabel="Type de rapport"
            value={report}
            onChange={setReport}
            options={[
              { value: 'production', label: 'Production' },
              { value: 'bilan', label: 'Bilan' },
              { value: 'client', label: 'Relevé client' },
              { value: 'stocks', label: 'Stocks' },
              { value: 'caisse', label: 'Caisse' },
            ]}
          />
          <div className="flex flex-wrap items-end gap-3">
            <DateRangePicker value={range} onChange={setRange} />
            {report === 'client' ? (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Client
                <select
                  className="field-input !w-auto"
                  value={reportClient}
                  onChange={(e) => setReportClient(e.target.value)}
                >
                  <option value="">Choisir…</option>
                  {clients.filter((c) => !c.archived).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>

        {/* En-tête */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
            <p className="text-sm opacity-70 mt-1">
              {farmName} · Généré le {formatDateFR(todayISO())}
            </p>
          </div>
          <div className="flex gap-2 no-print">
            <Button variant="outline" onClick={exportCsv}>
              Exporter en CSV
            </Button>
            <Button onClick={() => window.print()}>Imprimer ou enregistrer en PDF</Button>
          </div>
        </div>

        {report === 'production' && (entries.length === 0 ? (
          <p className="text-sm opacity-70 py-10 text-center">
            Aucune production enregistrée sur cette période.
          </p>
        ) : (
          <>
            {/* Courbe */}
            <section>
              <h3 className="font-bold mb-2">Courbe de production</h3>
              <ProductionChart
                bare
                dates={dates}
                series={chartSeries}
                formatValue={(v) => formatPO(Math.round(v * eggsPerTray), eggsPerTray)}
                formatAxis={(v) => `${Math.round(v * 10) / 10}`.replace('.', ',')}
                ariaSummary={`Production du ${formatDateFR(range.from)} au ${formatDateFR(range.to)}.`}
              />
            </section>

            {/* Tableau jour par jour */}
            <section>
              <h3 className="font-bold mb-2">Détail jour par jour</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr>
                      <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Date</th>
                      {activeBands.map((b) => (
                        <th key={b.id} className="text-right py-1.5 px-3 border-b-2 border-black/20 whitespace-nowrap">
                          {b.name}
                        </th>
                      ))}
                      <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Cassés</th>
                      <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((r) => (
                      <tr key={r.date}>
                        <td className="py-1 pr-3 border-b border-black/10 whitespace-nowrap">
                          {formatDateFR(r.date)}
                        </td>
                        {r.cells.map((c, i) => (
                          <td key={i} className="text-right py-1 px-3 border-b border-black/10 tabular-nums">
                            {c === null ? '—' : formatPO(c, eggsPerTray)}
                          </td>
                        ))}
                        <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">
                          {r.broken === null ? '—' : r.broken}
                        </td>
                        <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums font-semibold">
                          {r.total === null ? '—' : formatPO(r.total, eggsPerTray)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="py-1.5 pr-3 border-t-2 border-black/30 font-bold">Total</td>
                      {bandTotals.map((t) => (
                        <td key={t.band.id} className="text-right py-1.5 px-3 border-t-2 border-black/30 tabular-nums font-bold">
                          {t.total > 0 ? formatPO(t.total, eggsPerTray) : '—'}
                        </td>
                      ))}
                      <td className="text-right py-1.5 px-3 border-t-2 border-black/30 tabular-nums font-bold">
                        {grandBroken > 0 ? grandBroken : '—'}
                      </td>
                      <td className="text-right py-1.5 pl-3 border-t-2 border-black/30 tabular-nums font-bold">
                        {grandTotal > 0 ? formatPO(grandTotal, eggsPerTray) : '—'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            {/* Totaux par couleur */}
            {hasColorData ? (
              <section>
                <h3 className="font-bold mb-2">Totaux par couleur</h3>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr>
                      <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Couleur</th>
                      <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Œufs sains</th>
                      <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Cassés</th>
                      <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['roux', 'blanc'] as EggColor[]).map((c) => {
                      const t = colorTotals[c]
                      const total = t.eggs + t.brokenEggs
                      return (
                        <tr key={c}>
                          <td className="py-1 pr-3 border-b border-black/10 font-semibold">
                            <EggTag color={c} />
                          </td>
                          <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">
                            {t.eggs > 0 ? formatPO(t.eggs, eggsPerTray) : '—'}
                          </td>
                          <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">
                            {t.brokenEggs > 0 ? t.brokenEggs : '—'}
                          </td>
                          <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums font-semibold">
                            {total > 0 ? formatPO(total, eggsPerTray) : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            ) : null}

            {/* Lecture */}
            <section>
              <h3 className="font-bold mb-2">Lecture</h3>
              <p className="text-sm leading-relaxed opacity-80">{reading}</p>
            </section>
          </>
        ))}

        {/* Ventes de la période */}
        {report === 'production' && salesByBand.length > 0 ? (
          <section>
            <h3 className="font-bold mb-2">Ventes de la période</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr>
                    <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Bande</th>
                    <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Plateaux</th>
                    <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Œufs détachés</th>
                    <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Montant</th>
                  </tr>
                </thead>
                <tbody>
                  {salesByBand.map((r) => (
                    <tr key={r.band?.id ?? 'inconnue'}>
                      <td className="py-1 pr-3 border-b border-black/10">{r.band?.name ?? '—'}</td>
                      <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">{r.trays}</td>
                      <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">{r.loose}</td>
                      <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums font-semibold">
                        {fcfa(r.montant)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="py-1.5 pr-3 border-t-2 border-black/30 font-bold">Total</td>
                    <td className="text-right py-1.5 px-3 border-t-2 border-black/30 tabular-nums font-bold">
                      {salesGrand.trays}
                    </td>
                    <td className="text-right py-1.5 px-3 border-t-2 border-black/30 tabular-nums font-bold">
                      {salesGrand.loose}
                    </td>
                    <td className="text-right py-1.5 pl-3 border-t-2 border-black/30 tabular-nums font-bold">
                      {fcfa(salesGrand.montant)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        ) : null}

        {/* Dépenses de la période */}
        {(report === 'production' || report === 'bilan') && expenseBreakdown.length > 0 ? (
          <section>
            <h3 className="font-bold mb-2">Dépenses de la période</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr>
                    <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Catégorie</th>
                    <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Montant</th>
                    <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Part</th>
                  </tr>
                </thead>
                <tbody>
                  {expenseBreakdown.map((r) => (
                    <tr key={r.category?.id ?? 'inconnue'}>
                      <td className="py-1 pr-3 border-b border-black/10">{r.category?.name ?? '—'}</td>
                      <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">{fcfa(r.amount)}</td>
                      <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">{r.pct.toFixed(0)} %</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="py-1.5 pr-3 border-t-2 border-black/30 font-bold">Total</td>
                    <td className="text-right py-1.5 px-3 border-t-2 border-black/30 tabular-nums font-bold" colSpan={2}>
                      {fcfa(expensesTotalPeriod)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {costTray !== null ? (
              <p className="text-sm mt-2">Prix de revient estimé : {fcfa(Math.round(costTray))} par plateau.</p>
            ) : null}
          </section>
        ) : null}

        {/* Trésorerie de la période */}
        {(report === 'production' || report === 'bilan') && payments.length + expenses.length + cashMovements.length > 0 ? (
          <section>
            <h3 className="font-bold mb-2">Trésorerie de la période</h3>
            <ul className="text-sm">
              <li className="flex justify-between py-1 border-b border-black/10">
                <span>Encaissements des ventes</span>
                <span className="tabular-nums">{fcfa(treso.encaissements)}</span>
              </li>
              <li className="flex justify-between py-1 border-b border-black/10">
                <span>Apports du promoteur</span>
                <span className="tabular-nums">{fcfa(treso.apports)}</span>
              </li>
              <li className="flex justify-between py-1 border-b border-black/10">
                <span>Dépenses</span>
                <span className="tabular-nums">−{fcfa(treso.depenses)}</span>
              </li>
              <li className="flex justify-between py-1 border-b border-black/10">
                <span>Remboursements</span>
                <span className="tabular-nums">−{fcfa(treso.remboursements)}</span>
              </li>
              <li className="flex justify-between py-1 border-b border-black/10">
                <span>Retraits</span>
                <span className="tabular-nums">−{fcfa(treso.retraits)}</span>
              </li>
              <li className="flex justify-between py-1 font-bold">
                <span>Solde</span>
                <span className="tabular-nums">{fcfa(treso.solde)}</span>
              </li>
            </ul>
          </section>
        ) : null}

        {/* ===== Bilan ===== */}
        {report === 'bilan' ? (
          <section>
            <h3 className="font-bold mb-2">Bilan de la période</h3>
            {ventesTotal === 0 && depensesTotal === 0 && prodTotalPeriod === 0 ? (
              <p className="text-sm opacity-70 py-4 text-center">Aucune donnée sur cette période.</p>
            ) : (
              <ul className="text-sm">
                <li className="flex justify-between py-1 border-b border-black/10">
                  <span>Ventes</span>
                  <span className="tabular-nums font-semibold">{fcfa(ventesTotal)}</span>
                </li>
                <li className="flex justify-between py-1 border-b border-black/10">
                  <span>Dépenses</span>
                  <span className="tabular-nums">−{fcfa(depensesTotal)}</span>
                </li>
                <li className="flex justify-between py-1 border-b border-black/10 font-bold">
                  <span>Résultat net</span>
                  <span className="tabular-nums">{fcfa(resultatNet)}</span>
                </li>
                <li className="flex justify-between py-1 border-b border-black/10">
                  <span>À encaisser (toutes ventes)</span>
                  <span className="tabular-nums">{aEncaisserTotal > 0 ? fcfa(aEncaisserTotal) : '—'}</span>
                </li>
                <li className="flex justify-between py-1 border-b border-black/10">
                  <span>Trésorerie (période)</span>
                  <span className="tabular-nums">{fcfa(treso.solde)}</span>
                </li>
                <li className="flex justify-between py-1 border-b border-black/10">
                  <span>Production (œufs)</span>
                  <span className="tabular-nums">{prodTotalPeriod > 0 ? prodTotalPeriod.toLocaleString('fr-FR') : '—'}</span>
                </li>
                <li className="flex justify-between py-1">
                  <span>Prix de revient / plateau</span>
                  <span className="tabular-nums">{costTray !== null ? fcfa(Math.round(costTray)) : '—'}</span>
                </li>
              </ul>
            )}
            {(ventesTotal !== 0 || depensesTotal !== 0 || prodTotalPeriod !== 0) && (
              <p className="text-sm mt-3 opacity-80">
                Période précédente : ventes {fcfa(ventesPrev)}, dépenses {fcfa(depensesPrev)},
                résultat {fcfa(resultatPrev)}, production{' '}
                {prodTotalPrev > 0 ? prodTotalPrev.toLocaleString('fr-FR') : '—'} œufs.
              </p>
            )}
          </section>
        ) : null}

        {/* ===== Relevé client ===== */}
        {report === 'client' ? (
          <section>
            <h3 className="font-bold mb-2">Relevé client</h3>
            {!clientSel ? (
              <p className="text-sm opacity-70 py-4 text-center">Choisissez un client pour afficher son relevé.</p>
            ) : !clientReport ? null : clientReport.csales.length === 0 && clientReport.cpays.length === 0 ? (
              <p className="text-sm opacity-70 py-4 text-center">Aucune vente ni encaissement sur cette période.</p>
            ) : (
              <>
                <ul className="text-sm mb-4">
                  <li className="flex justify-between py-1 border-b border-black/10">
                    <span>Total vendu (toutes périodes)</span>
                    <span className="tabular-nums font-semibold">{fcfa(clientReport.solde.total)}</span>
                  </li>
                  <li className="flex justify-between py-1 border-b border-black/10">
                    <span>Encaissé</span>
                    <span className="tabular-nums">{fcfa(clientReport.solde.paid)}</span>
                  </li>
                  <li className="flex justify-between py-1 font-bold">
                    <span>Reste à payer</span>
                    <span className="tabular-nums">{fcfa(clientReport.solde.remaining)}</span>
                  </li>
                </ul>
                {clientReport.lines.length > 0 ? (
                  <table className="w-full text-sm border-collapse mb-4">
                    <thead>
                      <tr>
                        <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Date</th>
                        <th className="text-left py-1.5 px-3 border-b-2 border-black/20">Bande</th>
                        <th className="text-right py-1.5 px-3 border-b-2 border-black/20">Plateaux</th>
                        <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientReport.lines.map((r) => (
                        <tr key={r.line.id}>
                          <td className="py-1 pr-3 border-b border-black/10">{formatDateFR(r.sale.date)}</td>
                          <td className="py-1 px-3 border-b border-black/10">{bandById(bands, r.line.bandId)?.name ?? '—'}</td>
                          <td className="text-right py-1 px-3 border-b border-black/10 tabular-nums">
                            {r.line.trays}{r.line.looseEggs > 0 ? `P${r.line.looseEggs}` : ''}
                          </td>
                          <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">{fcfa(r.montant)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {clientReport.cpays.length > 0 ? (
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr>
                        <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Date</th>
                        <th className="text-left py-1.5 px-3 border-b-2 border-black/20">Type</th>
                        <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Montant</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientReport.cpays.map((p) => (
                        <tr key={p.id}>
                          <td className="py-1 pr-3 border-b border-black/10">{formatDateFR(p.date)}</td>
                          <td className="py-1 px-3 border-b border-black/10">Encaissement · {PAYMENT_METHOD_LABEL[p.method]}</td>
                          <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">{fcfa(p.amountFcfa)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </>
            )}
          </section>
        ) : null}

        {/* ===== État des stocks ===== */}
        {report === 'stocks' ? (
          <section>
            <h3 className="font-bold mb-2">État des stocks</h3>
            {supplyRows.length === 0 && bands.every((b) => (eggStocks.get(b.id) ?? 0) === 0) ? (
              <p className="text-sm opacity-70 py-4 text-center">Aucune donnée de stock.</p>
            ) : (
              <>
                {supplyRows.length > 0 ? (
                  <table className="w-full text-sm border-collapse mb-4">
                    <thead>
                      <tr>
                        <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Article</th>
                        <th className="text-left py-1.5 px-3 border-b-2 border-black/20">Catégorie</th>
                        <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {supplyRows.map((r) => (
                        <tr key={r.item.id}>
                          <td className="py-1 pr-3 border-b border-black/10">{r.item.name}</td>
                          <td className="py-1 px-3 border-b border-black/10">{SUPPLY_CATEGORY_LABEL[r.item.category]}</td>
                          <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">
                            {r.stock} {r.item.unit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                <h4 className="font-bold mb-1">Œufs par bande</h4>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr>
                      <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Bande</th>
                      <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bands.flatMap((b) => {
                      if (b.eggColor === 'mixte') {
                        return (['roux', 'blanc'] as EggColor[]).map((c) => {
                          const s = stockOf(eggMovements, b.id, c, bands)
                          return (
                            <tr key={`${b.id}-${c}`}>
                              <td className="py-1 pr-3 border-b border-black/10">
                                {b.name} — <EggTag color={c} />
                              </td>
                              <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">
                                {s > 0 ? `${formatPO(s, eggsPerTray)} (${s.toLocaleString('fr-FR')})` : '—'}
                              </td>
                            </tr>
                          )
                        })
                      }
                      const s = eggStocks.get(b.id) ?? 0
                      return [
                        <tr key={b.id}>
                          <td className="py-1 pr-3 border-b border-black/10">{b.name}</td>
                          <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">
                            {s > 0 ? `${formatPO(s, eggsPerTray)} (${s.toLocaleString('fr-FR')})` : '—'}
                          </td>
                        </tr>,
                      ]
                    })}
                    <tr>
                      <td className="py-1.5 pr-3 border-t-2 border-black/30 font-bold">Œufs roux (total)</td>
                      <td className="text-right py-1.5 pl-3 border-t-2 border-black/30 tabular-nums font-bold">
                        {eggStocksByColor.roux !== 0
                          ? `${formatPO(Math.max(0, eggStocksByColor.roux), eggsPerTray)} (${Math.max(0, eggStocksByColor.roux).toLocaleString('fr-FR')})`
                          : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 pr-3 border-t border-black/30 font-bold">Œufs blancs (total)</td>
                      <td className="text-right py-1.5 pl-3 border-t border-black/30 tabular-nums font-bold">
                        {eggStocksByColor.blanc !== 0
                          ? `${formatPO(Math.max(0, eggStocksByColor.blanc), eggsPerTray)} (${Math.max(0, eggStocksByColor.blanc).toLocaleString('fr-FR')})`
                          : '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}
          </section>
        ) : null}

        {/* ===== Journal de caisse ===== */}
        {report === 'caisse' ? (
          <section>
            <h3 className="font-bold mb-2">Journal de caisse</h3>
            {journalCaisse.length === 0 ? (
              <p className="text-sm opacity-70 py-4 text-center">Aucun mouvement sur cette période.</p>
            ) : (
              <>
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr>
                      <th className="text-left py-1.5 pr-3 border-b-2 border-black/20">Date</th>
                      <th className="text-left py-1.5 px-3 border-b-2 border-black/20">Type</th>
                      <th className="text-left py-1.5 px-3 border-b-2 border-black/20">Détail</th>
                      <th className="text-right py-1.5 pl-3 border-b-2 border-black/20">Montant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journalCaisse.map((r, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-3 border-b border-black/10">{formatDateFR(r.date)}</td>
                        <td className="py-1 px-3 border-b border-black/10 font-semibold">{r.label}</td>
                        <td className="py-1 px-3 border-b border-black/10">{r.detail}</td>
                        <td className="text-right py-1 pl-3 border-b border-black/10 tabular-nums">
                          {r.montant >= 0 ? '+' : '−'}{fcfa(Math.abs(r.montant))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="py-1.5 pr-3 border-t-2 border-black/30 font-bold" colSpan={3}>Solde de la période</td>
                      <td className="text-right py-1.5 pl-3 border-t-2 border-black/30 tabular-nums font-bold">
                        {fcfa(journalCaisse.reduce((a, r) => a + r.montant, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                {cashCounts.length > 0 ? (
                  <p className="text-xs opacity-60 mt-3">
                    {cashCounts.length} comptage{cashCounts.length > 1 ? 's' : ''} enregistré{cashCounts.length > 1 ? 's' : ''} (voir la page Caisse).
                  </p>
                ) : null}
              </>
            )}
          </section>
        ) : null}

        <p className="text-xs opacity-50 no-print">
          <button type="button" className="underline" onClick={() => navigate(-1)}>
            ← Retour au tableau de bord
          </button>
        </p>
      </div>
    </div>
  )
}
