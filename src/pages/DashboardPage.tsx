import { useMemo, useRef, useState } from 'react'
import { NavLink, useNavigate, useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { BarChart } from '../components/charts/BarChart'
import { ProductionChart, type ChartSeries } from '../components/charts/ProductionChart'
import { Button } from '../components/ui/Button'
import { DateRangePicker, type DateRange } from '../components/ui/DateRangePicker'
import { EmptyState } from '../components/ui/EmptyState'
import { GlassCard } from '../components/ui/GlassCard'
import { Skeleton } from '../components/ui/Skeleton'
import { StatCard } from '../components/ui/StatCard'
import { useToast } from '../components/ui/toast-context'
import { useAuth } from '../auth-context'
import { useData } from '../data/hooks'
import {
  averageLayingRate,
  bandById,
  bestWorstDay,
  brokenTotal,
  cashGap,
  dailyExpenses,
  dailyProductionByBand,
  dailyProductionByBandColor,
  dailyProductionByColor,
  dailyProductionTotal,
  dailySales,
  datesInRange,
  daysBetween,
  expensesTotalInRange,
  pctChange,
  previousPeriod,
  productionDropsVsYesterday,
  productionTotals,
  saleAmounts,
  salesTotalInRange,
  stockByBand,
  stockOlderThan,
  stockTotalByColor,
  supplyStock,
  totalsByColor,
  treasury,
  unpaidSalesForClient,
} from '../lib/calc'
import { addDays, formatDateFR, isISODate, MONTHS_FR, todayISO, weekdayFR } from '../lib/dates'
import { fcfa, formatPO } from '../lib/format'
import { bandCurves, COLOR_CURVE_VAR } from '../lib/chartColors'
import { eggColorLabel, SUPPLY_MOVEMENT_LABEL } from '../lib/labels'
import { EggDots, EggTag } from '../components/EggTag'
import {
  IconCash,
  IconExpenses,
  IconProduction,
  IconSales,
  IconStock,
} from '../components/layout/icons'
import type { CashMovementKind, EggColor, MovementKind } from '../data/types'

const DELAY = 55

type Measure = 'production' | 'ventes' | 'depenses' | 'benefice'

const MEASURES: { key: Measure; label: string }[] = [
  { key: 'production', label: 'Production' },
  { key: 'ventes', label: 'Ventes' },
  { key: 'depenses', label: 'Dépenses' },
  { key: 'benefice', label: 'Bénéfice' },
]

const KIND_LABEL: Record<MovementKind, string> = {
  ponte: 'Pondu',
  casse: 'Cassé',
  vente: 'Vente',
  perte: 'Perdu',
  don: 'Don',
  ajustement: 'Ajustement',
  incubation: 'Incubation',
}

const CASH_KIND_LABEL: Record<CashMovementKind, string> = {
  apport_promoteur: 'Apport du promoteur',
  remboursement: 'Remboursement',
  retrait: 'Retrait',
  autre_entree: 'Autre entrée',
  autre_sortie: 'Autre sortie',
}

function greeting(identity: string | undefined): string {
  if (!identity) return 'Bonjour'
  // Nom affiché (profiles.display_name) : premier mot ; sinon partie locale de l'e-mail.
  const raw = identity.includes('@') ? identity.split('@')[0] : identity.trim().split(/\s+/)[0]
  const local = raw ?? ''
  if (!local) return 'Bonjour'
  return `Bonjour, ${local.charAt(0).toUpperCase()}${local.slice(1)}`
}

/** Parse ?from=&to= ; renvoie null si absent/invalide. */
function rangeFromParams(sp: URLSearchParams): DateRange | null {
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  if (!isISODate(from) || !isISODate(to) || from > to) return null
  return { from, to }
}

function defaultRange(): DateRange {
  const t = todayISO()
  return { from: addDays(t, -6), to: t }
}

export function DashboardPage() {
  const { user } = useAuth()
  const {
    ready,
    error,
    retry,
    bands,
    productionEntries,
    eggMovements,
    headcountChanges,
    sales,
    saleLines,
    payments,
    paymentAllocations,
    clients,
    expenses,
    expenseCategories,
    cashMovements,
    cashCounts,
    supplyItems,
    supplyMovements,
    reminders,
    incubations,
    farmEvents,
    settings,
    store,
  } = useData()
  const { push } = useToast()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { eggsPerTray, farmName } = settings

  const today = todayISO()
  const [y, m, d] = today.split('-').map(Number)
  const dateLabel = `${weekdayFR(today)} ${d} ${MONTHS_FR[m - 1]} ${y}`

  // ---------- Période (dans l'URL) ----------
  const range = useMemo(() => rangeFromParams(searchParams) ?? defaultRange(), [searchParams])
  const setRange = (r: DateRange) => {
    setSearchParams({ from: r.from, to: r.to })
  }
  const [compare, setCompare] = useState(false)
  const [measure, setMeasure] = useState<Measure>('production')
  // Regroupement des courbes de production : par bande ou par couleur de lot.
  const [chartMode, setChartMode] = useState<'bande' | 'couleur'>('bande')

  const prevRange = useMemo(() => previousPeriod(range), [range])
  const dates = useMemo(() => datesInRange(range), [range])
  const prevDates = useMemo(() => datesInRange(prevRange), [prevRange])

  // ---------- Données de la période ----------
  const entriesInRange = useMemo(
    () => productionEntries.filter((e) => e.date >= range.from && e.date <= range.to),
    [productionEntries, range],
  )
  const entriesPrev = useMemo(
    () => productionEntries.filter((e) => e.date >= prevRange.from && e.date <= prevRange.to),
    [productionEntries, prevRange],
  )

  const totals = useMemo(() => productionTotals(entriesInRange, eggsPerTray), [entriesInRange, eggsPerTray])
  const totalsPrev = useMemo(() => productionTotals(entriesPrev, eggsPerTray), [entriesPrev, eggsPerTray])
  const brokenPeriod = brokenTotal(entriesInRange)
  const brokenPrev = brokenTotal(entriesPrev)

  const ventes = useMemo(
    () => salesTotalInRange(sales, saleLines, range, eggsPerTray),
    [sales, saleLines, range, eggsPerTray],
  )
  const ventesPrev = useMemo(
    () => salesTotalInRange(sales, saleLines, prevRange, eggsPerTray),
    [sales, saleLines, prevRange, eggsPerTray],
  )
  const depenses = useMemo(() => expensesTotalInRange(expenses, range), [expenses, range])
  const depensesPrev = useMemo(() => expensesTotalInRange(expenses, prevRange), [expenses, prevRange])
  const benefice = ventes - depenses
  const beneficePrev = ventesPrev - depensesPrev
  // Total des soldes clients (toutes ventes confondues, pas seulement la période).
  const aEncaisser = useMemo(
    () =>
      sales.reduce(
        (acc, s) => acc + saleAmounts(s, saleLines, paymentAllocations, eggsPerTray).remaining,
        0,
      ),
    [sales, saleLines, paymentAllocations, eggsPerTray],
  )

  // Trésorerie théorique (depuis le début) : calculée, jamais saisie.
  const tresorerie = useMemo(
    () => treasury(payments, expenses, cashMovements, null),
    [payments, expenses, cashMovements],
  )
  const hasCashData = payments.length + expenses.length + cashMovements.length > 0

  const stocks = useMemo(
    () => stockByBand(eggMovements, bands.map((b) => b.id)),
    [eggMovements, bands],
  )
  const stockTotal = [...stocks.values()].reduce((a, b) => a + b, 0)

  // Production et stock par couleur de lot (toutes bandes, mixtes comprises).
  const prodByColor = useMemo(
    () => totalsByColor(entriesInRange, bands, range, eggsPerTray),
    [entriesInRange, bands, range, eggsPerTray],
  )
  const prodByColorPrev = useMemo(
    () => totalsByColor(entriesPrev, bands, prevRange, eggsPerTray),
    [entriesPrev, bands, prevRange, eggsPerTray],
  )
  const stockByColor = useMemo(
    () => stockTotalByColor(eggMovements, bands),
    [eggMovements, bands],
  )
  const avgRate = useMemo(
    () => averageLayingRate(entriesInRange, bands, headcountChanges, eggsPerTray),
    [entriesInRange, bands, headcountChanges, eggsPerTray],
  )

  const activeBands = useMemo(() => bands.filter((b) => b.status === 'active'), [bands])

  // Production affichée : le dernier jour de la période s'il a une saisie,
  // sinon la saisie la plus récente de la période. Null = aucune saisie.
  const displayDay = useMemo(() => {
    const withEntries = new Set(entriesInRange.map((e) => e.date))
    let best: string | null = null
    for (const d of dates) {
      if (withEntries.has(d)) best = d
    }
    return best
  }, [entriesInRange, dates])

  const lastDayByBand = useMemo(() => {
    if (!displayDay) return new Map<string, Map<string, number>>()
    return dailyProductionByBand(
      productionEntries.filter((e) => e.date === displayDay),
      bands,
      eggsPerTray,
    )
  }, [productionEntries, displayDay, bands, eggsPerTray])
  const lastDayTotal = displayDay
    ? dailyProductionTotal(
        productionEntries.filter((e) => e.date === displayDay),
        eggsPerTray,
      ).get(displayDay)
    : undefined
  const lastDayBroken = displayDay
    ? productionEntries
        .filter((e) => e.date === displayDay)
        .reduce((a, e) => a + e.brokenEggs, 0)
    : 0
  const prevDayTotal = displayDay
    ? dailyProductionTotal(
        productionEntries.filter((e) => e.date === addDays(displayDay, -1)),
        eggsPerTray,
      ).get(addDays(displayDay, -1))
    : undefined
  const dayEvolution =
    lastDayTotal !== undefined && prevDayTotal !== undefined && prevDayTotal > 0
      ? pctChange(lastDayTotal, prevDayTotal)
      : null

  // ---------- Alertes ----------
  // info = alerte d'information masquable (choix mémorisé localement) ;
  // les alertes importantes ne peuvent pas être masquées.
  const alerts = useMemo(() => {
    interface AlertItem {
      id: string
      text: string
      info?: boolean
      tone?: 'warn' | 'danger' | 'info' | 'ok'
      action?: { label: string; to: string }
    }
    const out: AlertItem[] = []
    for (const drop of productionDropsVsYesterday(productionEntries, bands, eggsPerTray, today)) {
      const b = bandById(bands, drop.bandId)
      out.push({
        id: `drop-${drop.bandId}`,
        tone: 'warn',
        text: `Baisse de production de ${drop.dropPct.toFixed(0)} % pour ${b?.name ?? 'une bande'} (${formatDateFR(drop.toDate)} vs ${formatDateFR(drop.fromDate)}).`,
      })
    }
    const weekAgo = addDays(today, -7)
    // Stock de plus de 7 jours : regroupé en une ligne, uniquement s'il
    // existe au moins une vente (sinon tout le stock serait signalé à tort).
    if (sales.length > 0) {
      const parts = bands
        .map((b) => ({ b, old: stockOlderThan(eggMovements, b.id, weekAgo) }))
        .filter((x) => x.old > 0)
        .map((x) => `${x.b.name} ${formatPO(x.old, eggsPerTray)}`)
      if (parts.length > 0) {
        out.push({
          id: 'stock-old',
          tone: 'warn',
          text: `Stock de plus de 7 jours : ${parts.join(', ')}.`,
        })
      }
    }
    // Effectif non renseigné : regroupé, alerte d'information masquable.
    const noHeadcount = bands.filter((b) => b.status === 'active' && b.headcount === null)
    if (noHeadcount.length > 0) {
      out.push({
        id: 'hc-group',
        info: true,
        tone: 'info',
        text: `Effectif non renseigné pour ${noHeadcount.length} bande${noHeadcount.length > 1 ? 's' : ''} : ${noHeadcount.map((b) => b.name).join(', ')} — le taux de ponte ne peut pas être calculé.`,
        action: { label: 'Renseigner', to: '/bandes' },
      })
    }
    for (const c of clients) {
      if (c.archived) continue
      const overdue = unpaidSalesForClient(c, sales, saleLines, paymentAllocations, eggsPerTray).filter(
        (u) => today > u.due,
      )
      if (overdue.length > 0) {
        const earliest = overdue.map((u) => u.due).sort()[0]
        out.push({
          id: `impaye-${c.id}`,
          tone: 'danger',
          text: `${c.name} a un impayé en retard (échéance ${formatDateFR(earliest)}).`,
        })
      }
    }
    // Échéances de dépenses récurrentes (dépassées ou à moins de 3 jours).
    const limit = addDays(today, 3)
    for (const e of expenses) {
      if (!e.nextDueOn || e.nextDueOn > limit) continue
      const cat = expenseCategories.find((c) => c.id === e.categoryId)?.name ?? 'Dépense'
      const overdue = e.nextDueOn < today
      out.push({
        id: `due-${e.id}`,
        info: !overdue || undefined,
        tone: overdue ? 'danger' : 'info',
        text: overdue
          ? `Échéance dépassée : ${cat} (${fcfa(e.amountFcfa)}) depuis le ${formatDateFR(e.nextDueOn)}.`
          : `Échéance proche : ${cat} (${fcfa(e.amountFcfa)}) le ${formatDateFR(e.nextDueOn)}.`,
      })
    }
    // Écart du dernier comptage de caisse.
    const lastCount = [...cashCounts].sort((a, b) => (a.date < b.date ? -1 : 1)).pop()
    if (lastCount) {
      const theoretical = treasury(payments, expenses, cashMovements, {
        from: '0000-01-01',
        to: lastCount.date,
      }).solde
      const gap = cashGap(lastCount.countedFcfa, theoretical)
      if (gap !== 0) {
        out.push({
          id: `gap-${lastCount.id}`,
          tone: 'danger',
          text: `Écart de caisse au comptage du ${formatDateFR(lastCount.date)} : ${
            gap > 0 ? `excédent de ${fcfa(gap)}` : `manque de ${fcfa(Math.abs(gap))}`
          }.`,
        })
      }
    }
    // Stocks d'approvisionnement sous le seuil ou périmés.
    for (const item of supplyItems) {
      if (!item.active) continue
      const stock = supplyStock(supplyMovements, item.id)
      if (item.alertThreshold !== null && stock <= item.alertThreshold) {
        out.push({
          id: `supply-low-${item.id}`,
          tone: 'warn',
          text: `Stock bas : ${item.name} (${stock} ${item.unit}, seuil ${item.alertThreshold}).`,
        })
      }
      if (item.expiryDate) {
        const expLimit = addDays(today, 14)
        if (item.expiryDate <= expLimit) {
          const overdue = item.expiryDate < today
          out.push({
            id: `supply-exp-${item.id}`,
            info: !overdue || undefined,
            tone: overdue ? 'warn' : 'info',
            text: overdue
              ? `Péremption dépassée : ${item.name} (${formatDateFR(item.expiryDate)}).`
              : `Péremption proche : ${item.name} le ${formatDateFR(item.expiryDate)}.`,
          })
        }
      }
    }
    // Éclosion proche et rappels en retard : alertes d'information.
    const hatchLimit = addDays(today, 3)
    for (const inc of incubations) {
      if (inc.status === 'en_cours' && inc.expectedHatchOn <= hatchLimit) {
        out.push({
          id: `hatch-${inc.id}`,
          info: true,
          tone: 'info',
          text: `Éclosion prévue ${formatDateFR(inc.expectedHatchOn)} (${inc.eggsSet} œufs).`,
        })
      }
    }
    for (const r of reminders) {
      if (!r.done && r.dueOn < today) {
        out.push({
          id: `rem-${r.id}`,
          info: true,
          tone: 'info',
          text: `Rappel en retard : ${r.title} (échéance ${formatDateFR(r.dueOn)}).`,
        })
      }
    }
    return out
  }, [productionEntries, bands, eggMovements, eggsPerTray, today, clients, sales, saleLines, paymentAllocations, expenses, expenseCategories, cashMovements, cashCounts, payments, supplyItems, supplyMovements, incubations, reminders])

  // Alertes d'information masquées (mémorisé localement, par alerte).
  const [hiddenAlerts, setHiddenAlerts] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('farm-manager:alerts-hidden')
      const arr = raw ? (JSON.parse(raw) as unknown) : []
      return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [])
    } catch {
      return new Set()
    }
  })
  const visibleAlerts = useMemo(
    () => alerts.filter((a) => !a.info || !hiddenAlerts.has(a.id)),
    [alerts, hiddenAlerts],
  )
  const [alertToggle, setAlertToggle] = useState<boolean | null>(null)
  const alertsExpanded = alertToggle ?? visibleAlerts.length <= 2
  const hideAlert = (id: string) => {
    setHiddenAlerts((prev) => {
      const next = new Set(prev)
      next.add(id)
      try {
        window.localStorage.setItem('farm-manager:alerts-hidden', JSON.stringify([...next]))
      } catch {
        /* stockage indisponible */
      }
      return next
    })
  }

  // ---------- Sauvegarde : carte dédiée (fermable pour la session) ----------
  const [backupDismissed, setBackupDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem('farm-manager:backup-banner-dismissed') === '1'
    } catch {
      return false
    }
  })
  const backupStale = useMemo(() => {
    try {
      const last = window.localStorage.getItem('farm-manager:last-backup')
      return !last || today > addDays(last.slice(0, 10), 7)
    } catch {
      return false
    }
  }, [today])
  const dismissBackup = () => {
    setBackupDismissed(true)
    try {
      window.sessionStorage.setItem('farm-manager:backup-banner-dismissed', '1')
    } catch {
      /* stockage indisponible */
    }
  }
  const exportBackup = async () => {
    if (!store) return
    const backup = await store.exportBackup()
    const stamp = todayISO().replaceAll('-', '')
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `farm-manager-sauvegarde-${stamp}.json`
    a.click()
    URL.revokeObjectURL(url)
    try {
      window.localStorage.setItem('farm-manager:last-backup', new Date().toISOString())
    } catch {
      /* stockage indisponible */
    }
    push('Sauvegarde exportée', 'success')
  }

  // ---------- Données du graphique ----------
  const chartData = useMemo(() => {
    const prodByBand = dailyProductionByBand(entriesInRange, bands, eggsPerTray)
    const prodByColorDay = dailyProductionByColor(entriesInRange, bands, eggsPerTray)
    const prodTotal = dailyProductionTotal(entriesInRange, eggsPerTray)
    const salesMap = dailySales(sales, saleLines, eggsPerTray)
    const expMap = dailyExpenses(expenses)

    const prevProdTotal = dailyProductionTotal(entriesPrev, eggsPerTray)
    const prevSalesMap = dailySales(sales, saleLines, eggsPerTray)
    const prevExpMap = dailyExpenses(expenses)

    const at = (map: Map<string, number> | undefined, d: string) => map?.get(d) ?? 0

    // Valeurs par date selon la mesure
    const valueAt = (date: string, key: string): number => {
      switch (measure) {
        case 'production':
          if (chartMode === 'couleur') {
            if (key === 'general') return at(prodTotal, date) / eggsPerTray
            const cm = prodByColorDay.get(key as EggColor)
            return cm ? (cm.get(date) ?? 0) / eggsPerTray : 0
          }
          if (key === 'general') return (at(prodTotal, date)) / eggsPerTray
          return (at(prodByBand.get(key), date)) / eggsPerTray
        case 'ventes':
          return at(salesMap, date)
        case 'depenses':
          return at(expMap, date)
        case 'benefice':
          return at(salesMap, date) - at(expMap, date)
      }
    }
    const prevValueAt = (dateIdxFromEnd: number): number => {
      // valeur agrégée de la période précédente, alignée par index
      const pd = prevDates[prevDates.length - 1 - Math.min(dateIdxFromEnd, prevDates.length - 1)]
      if (!pd) return 0
      switch (measure) {
        case 'production':
          return at(prevProdTotal, pd) / eggsPerTray
        case 'ventes':
          return at(prevSalesMap, pd)
        case 'depenses':
          return at(prevExpMap, pd)
        case 'benefice':
          return at(prevSalesMap, pd) - at(prevExpMap, pd)
      }
    }

    // Production par bande et par couleur de lot (bandes mixtes : 2 courbes).
    const prodByBandColor = dailyProductionByBandColor(entriesInRange, bands, eggsPerTray)
    const curves = bandCurves(activeBands)

    const series: ChartSeries[] = []
    if (measure === 'production') {
      series.push({
        key: 'general',
        label: 'Général',
        values: dates.map((d) => valueAt(d, 'general')),
        colorVar: 'var(--chart-general)',
        isGeneral: true,
      })
      if (chartMode === 'couleur') {
        // Les bandes mixtes comptent dans les deux couleurs selon leur saisie.
        for (const c of ['roux', 'blanc'] as EggColor[]) {
          series.push({
            key: c,
            label: c === 'roux' ? 'Roux' : 'Blanc',
            values: dates.map((d) => valueAt(d, c)),
            colorVar: COLOR_CURVE_VAR[c],
          })
        }
      } else {
        for (const b of activeBands) {
          const sublabel = eggColorLabel(b.eggColor)
          for (const cv of curves.get(b.id) ?? []) {
            const key = cv.sub ? `${b.id}:${cv.sub}` : b.id
            const values = cv.sub
              ? dates.map(
                  (d) =>
                    ((prodByBandColor.get(b.id)?.get(cv.sub as EggColor)?.get(d) ?? 0) /
                      eggsPerTray),
                )
              : dates.map((d) => valueAt(d, b.id))
            series.push({
              key,
              label: cv.label,
              sublabel,
              values,
              colorVar: cv.colorVar,
            })
          }
        }
      }
    } else {
      const label = MEASURES.find((m) => m.key === measure)?.label ?? ''
      series.push({
        key: 'general',
        label,
        values: dates.map((d) => valueAt(d, 'general')),
        colorVar: 'var(--chart-general)',
        isGeneral: true,
      })
    }

    // Période précédente agrégée (total), alignée par position
    const prevValues = compare
      ? dates.map((_, i) => prevValueAt(i))
      : null

    // Résumé accessible
    const agg = new Map<string, number>()
    dates.forEach((d, i) => {
      const v = series.find((s) => s.isGeneral)?.values[i] ?? 0
      agg.set(d, v)
    })
    const { best, worst } = bestWorstDay(agg)
    const measureLabel = MEASURES.find((m) => m.key === measure)?.label ?? ''
    const fmtSum = (v: number) =>
      measure === 'production' ? formatPO(Math.round(v * eggsPerTray), eggsPerTray) : fcfa(Math.round(v))
    const summary = `Graphique ${measureLabel.toLowerCase()} du ${formatDateFR(range.from)} au ${formatDateFR(range.to)} : total ${fmtSum([...agg.values()].reduce((a, b) => a + b, 0))}${best ? `, meilleur jour le ${weekdayFR(best.date)}` : ''}${worst && worst.date !== best?.date ? `, jour le plus faible le ${weekdayFR(worst.date)}` : ''}.`

    return { series, prevValues, summary }
  }, [
    measure, chartMode, dates, prevDates, entriesInRange, entriesPrev, bands, activeBands,
    eggsPerTray, sales, saleLines, expenses, range, compare,
  ])

  const chartHasData = chartData.series.some((s) => s.values.some((v) => v !== 0))

  const moneyHasData =
    measure !== 'production' && (ventes !== 0 || depenses !== 0 || benefice !== 0)

  // ---------- Activités récentes ----------
  type Activity = {
    id: string
    date: string
    kind: 'production' | 'stock' | 'evenement' | 'vente' | 'encaissement' | 'depense' | 'caisse' | 'appro' | 'rappel' | 'incubation'
    label: string
    detail: string
    qty: string | null
  }
  const activities = useMemo<Activity[]>(() => {
    const out: Activity[] = []
    for (const s of sales) {
      const amounts = saleAmounts(s, saleLines, paymentAllocations, eggsPerTray)
      const client = clients.find((c) => c.id === s.clientId)
      out.push({
        id: `v-${s.id}`,
        date: s.date,
        kind: 'vente',
        label: 'Vente',
        detail: `${client?.name ?? 'Client de passage'} · ${amounts.total > 0 ? fcfa(amounts.total) : ''}`.trim(),
        qty: null,
      })
    }
    for (const p of payments) {
      const client = clients.find((c) => c.id === p.clientId)
      out.push({
        id: `pay-${p.id}`,
        date: p.date,
        kind: 'encaissement',
        label: 'Encaissement',
        detail: client?.name ?? '—',
        qty: fcfa(p.amountFcfa),
      })
    }
    for (const e of productionEntries) {
      const b = bandById(bands, e.bandId)
      const sains = e.trays * eggsPerTray + e.looseEggs
      out.push({
        id: `p-${e.id}`,
        date: e.date,
        kind: 'production',
        label: 'Production saisie',
        detail: b?.name ?? '—',
        qty: formatPO(sains + e.brokenEggs, eggsPerTray),
      })
    }
    for (const mv of eggMovements) {
      if (mv.sourceId) continue // mouvements automatiques déjà couverts par la saisie
      out.push({
        id: `m-${mv.id}`,
        date: mv.date,
        kind: 'stock',
        label: KIND_LABEL[mv.kind],
        detail: bandById(bands, mv.bandId)?.name ?? '—',
        qty: `${mv.eggs >= 0 ? '+' : '−'}${formatPO(Math.abs(mv.eggs), eggsPerTray)}`,
      })
    }
    for (const ev of farmEvents) {
      out.push({
        id: `e-${ev.id}`,
        date: ev.date,
        kind: 'evenement',
        label: ev.title,
        detail: bandById(bands, ev.bandId)?.name ?? 'Toute la ferme',
        qty: null,
      })
    }
    for (const e of expenses) {
      const cat = expenseCategories.find((c) => c.id === e.categoryId)?.name ?? '—'
      out.push({
        id: `exp-${e.id}`,
        date: e.date,
        kind: 'depense',
        label: 'Dépense',
        detail: cat,
        qty: fcfa(e.amountFcfa),
      })
    }
    for (const m of cashMovements) {
      out.push({
        id: `cm-${m.id}`,
        date: m.date,
        kind: 'caisse',
        label: CASH_KIND_LABEL[m.kind],
        detail: m.note || '—',
        qty: fcfa(m.amountFcfa),
      })
    }
    for (const m of supplyMovements) {
      const item = supplyItems.find((i) => i.id === m.itemId)
      out.push({
        id: `sm-${m.id}`,
        date: m.date,
        kind: 'appro',
        label: SUPPLY_MOVEMENT_LABEL[m.kind] ?? m.kind,
        detail: item?.name ?? '—',
        qty: `${m.qty >= 0 ? '+' : '−'}${Math.abs(m.qty)} ${item?.unit ?? ''}`.trim(),
      })
    }
    for (const r of reminders) {
      if (!r.done) continue
      out.push({
        id: `rem-${r.id}`,
        date: r.dueOn,
        kind: 'rappel',
        label: 'Rappel fait',
        detail: r.title,
        qty: null,
      })
    }
    for (const inc of incubations) {
      out.push({
        id: `inc-${inc.id}`,
        date: inc.startedOn,
        kind: 'incubation',
        label: inc.status === 'terminee' ? 'Incubation terminée' : 'Mise en incubation',
        detail: `${bandById(bands, inc.bandId)?.name ?? '—'} · ${inc.eggsSet} œufs`,
        qty: null,
      })
    }
    return out.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10)
  }, [productionEntries, eggMovements, farmEvents, bands, eggsPerTray, sales, saleLines, paymentAllocations, payments, clients, expenses, expenseCategories, cashMovements, supplyItems, supplyMovements, reminders, incubations])

  const [activityFilter, setActivityFilter] = useState<'all' | 'production' | 'stock' | 'evenement' | 'vente' | 'encaissement' | 'depense' | 'caisse' | 'appro' | 'rappel' | 'incubation'>('all')
  const [activityQuery, setActivityQuery] = useState('')
  const filteredActivities = useMemo(() => {
    const q = activityQuery.trim().toLowerCase()
    return activities.filter((a) => {
      if (activityFilter !== 'all' && a.kind !== activityFilter) return false
      if (q && !`${a.label} ${a.detail}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [activities, activityFilter, activityQuery])

  // Anim « nouvelle activité en tête » : ids absents de la render précédente
  const prevIdsRef = useRef<Set<string>>(new Set())
  const newIds = useMemo(() => {
    const ids = new Set(activities.map((a) => a.id))
    const fresh = new Set([...ids].filter((id) => !prevIdsRef.current.has(id) && prevIdsRef.current.size > 0))
    prevIdsRef.current = ids
    return fresh
  }, [activities])

  // ---------- Rendu ----------
  if (error) {
    return (
      <Reveal delay={0}>
        <GlassCard className="p-10 flex flex-col items-center text-center gap-4">
          <h2 className="text-lg font-bold">Erreur de chargement</h2>
          <p className="text-sm text-secondary">{error}</p>
          <Button onClick={retry}>Réessayer</Button>
        </GlassCard>
      </Reveal>
    )
  }

  if (!ready) {
    return (
      <div className="flex flex-col gap-5 max-w-6xl">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
        <Skeleton className="h-56" />
      </div>
    )
  }

  const measureHasData =
    measure === 'production'
      ? chartHasData
      : moneyHasData

  const fmtMeasure = (v: number) =>
    measure === 'production'
      ? formatPO(Math.round(v * eggsPerTray), eggsPerTray)
      : fcfa(Math.round(v))
  const fmtAxis = (v: number) =>
    measure === 'production'
      ? `${Math.round(v * 10) / 10}`.replace('.', ',')
      : v >= 1000
        ? `${Math.round(v / 1000)} k`
        : `${Math.round(v)}`

  return (
    <div className="flex flex-col gap-5 max-w-6xl">
      {/* ---------- En-tête ---------- */}
      <Reveal delay={0}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold tracking-tight">{greeting(user?.name ?? user?.email)}</h2>
              <span className="chip" style={{ gap: 6 }}>
                <span
                  aria-hidden="true"
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ background: 'var(--accent)', animation: 'live-pulse 1.6s ease-in-out infinite' }}
                />
                En direct
              </span>
            </div>
            <p className="text-sm text-secondary">
              {dateLabel} · {farmName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={() => navigate(`/rapport?from=${range.from}&to=${range.to}`)}>
              Exporter
            </Button>
          </div>
        </div>
      </Reveal>

      <Reveal delay={DELAY}>
        <DateRangePicker
          value={range}
          onChange={setRange}
          mode="auto"
          popoverExtra={
            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={compare}
                onChange={(e) => setCompare(e.target.checked)}
                style={{ accentColor: 'var(--ac)' }}
                className="w-4 h-4"
              />
              Comparer avec la période précédente
            </label>
          }
        />
      </Reveal>

      {/* ---------- Rappel sauvegarde : ligne discrète ---------- */}
      {backupStale && !backupDismissed ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary">
          <span className="flex-1 min-w-40">
            {(() => {
              try {
                const last = window.localStorage.getItem('farm-manager:last-backup')
                return last
                  ? `Dernière sauvegarde le ${formatDateFR(last.slice(0, 10))} : pensez à exporter vos données.`
                  : 'Aucune sauvegarde exportée : pensez à exporter vos données.'
              } catch {
                return 'Pensez à exporter une sauvegarde de vos données.'
              }
            })()}
          </span>
          <Button variant="outline" className="!py-0.5 !px-2.5 text-xs" onClick={() => void exportBackup()}>
            Exporter
          </Button>
          <Button variant="outline" className="!py-0.5 !px-2.5 text-xs" onClick={dismissBackup} aria-label="Fermer ce rappel">
            Fermer
          </Button>
        </div>
      ) : null}

      {/* ---------- Alertes regroupées ---------- */}
      {visibleAlerts.length > 0 ? (
        <Reveal delay={DELAY * 2}>
          <GlassCard className="p-4">
            <button
              type="button"
              className="w-full flex items-center justify-between gap-2 text-left"
              onClick={() => setAlertToggle(!alertsExpanded)}
              aria-expanded={alertsExpanded}
            >
              <span className="font-bold">
                Alertes ({visibleAlerts.length})
              </span>
              <span className="text-secondary text-sm" aria-hidden="true">
                {alertsExpanded ? '▴' : '▾'}
              </span>
            </button>
            {alertsExpanded ? (
              <div className="flex flex-wrap gap-2 mt-3" role="status" aria-label="Alertes">
                {visibleAlerts.map((a) => (
                  <span key={a.id} className={`alert tone-${a.tone ?? 'warn'}`}>
                    {a.text}
                    {a.action ? (
                      <NavLink
                        to={a.action.to}
                        className="font-bold underline underline-offset-2"
                        style={{ color: 'var(--tone)' }}
                      >
                        {a.action.label}
                      </NavLink>
                    ) : null}
                    {a.info ? (
                      <button
                        type="button"
                        className="font-bold underline underline-offset-2 opacity-70 hover:opacity-100"
                        onClick={() => hideAlert(a.id)}
                      >
                        Masquer
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            ) : null}
          </GlassCard>
        </Reveal>
      ) : null}

      {/* ---------- Grande carte Production ---------- */}
      <Reveal delay={DELAY * 3}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="font-bold text-lg">Production</h3>
              <p className="text-sm text-secondary">
                {displayDay
                  ? displayDay === range.to
                    ? `${formatDateFR(displayDay)} — ${weekdayFR(displayDay)}`
                    : `Dernière saisie : ${weekdayFR(displayDay)} ${formatDateFR(displayDay)}`
                  : 'Aucune saisie sur la période'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => navigate('/production')} className="!py-1.5 text-xs">
                Saisir la production
              </Button>
              <Button variant="outline" onClick={() => navigate('/stocks?action=sortie')} className="!py-1.5 text-xs">
                Sortie de stock
              </Button>
            </div>
          </div>

          {!displayDay ? (
            <div className="min-h-[120px] flex flex-col items-center justify-center gap-2 text-center">
              <p className="text-sm text-secondary">Aucune saisie sur cette période</p>
              <Button onClick={() => navigate('/production')} className="!py-1.5 text-xs">
                Saisir la production
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-x-8 gap-y-3 mb-4">
                <div>
                  <p className="text-[32px] md:text-4xl font-bold tabular-nums tracking-tight">
                    {formatPO(lastDayTotal ?? 0, eggsPerTray)}
                  </p>
                  <p className="text-sm text-secondary">
                    {(lastDayTotal ?? 0).toLocaleString('fr-FR')} œufs sains
                    {dayEvolution !== null ? (
                      <span className={`trend ml-2 ${dayEvolution >= 0 ? 'up' : 'down'}`}>
                        {dayEvolution >= 0 ? '+' : ''}
                        {dayEvolution.toFixed(1)} % vs veille
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {activeBands.map((b) => {
                  const v = lastDayByBand.get(b.id)?.get(displayDay ?? '') ?? 0
                  return (
                    <div
                      key={b.id}
                      className="rounded-xl p-3"
                      style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
                    >
                      <p className="text-xs font-semibold leading-snug break-words">{b.name}</p>
                      <p className="text-xs text-secondary"><EggTag color={b.eggColor} /></p>
                      <p className="text-lg font-bold tabular-nums mt-1">
                        {v > 0 ? formatPO(v, eggsPerTray) : '—'}
                      </p>
                    </div>
                  )
                })}
                <div
                  className="rounded-xl p-3"
                  style={{ border: '1px solid var(--glass-border)', background: 'var(--glass-bg)' }}
                >
                  <p className="text-xs font-semibold">Cassés</p>
                  <p className="text-xs text-secondary">{formatDateFR(displayDay ?? '')}</p>
                  <p className="text-lg font-bold tabular-nums mt-1">
                    {lastDayBroken > 0 ? lastDayBroken.toLocaleString('fr-FR') : '—'}
                  </p>
                </div>
              </div>
            </>
          )}
        </GlassCard>
      </Reveal>

      {/* ---------- Cartes stats ---------- */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        <StatCard
          label="Stock œufs sains"
          icon={<IconStock width={20} height={20} />}
          tone="neutral"
          value={stockTotal > 0 ? formatPO(stockTotal, eggsPerTray) : '—'}
          revealDelay={DELAY * 4}
        />
        <StatCard
          label="Taux de ponte moyen"
          icon={<IconProduction width={20} height={20} />}
          tone="ok"
          value={
            avgRate === null ? (
              '—'
            ) : avgRate > 100 ? (
              <span className="alert tone-warn" title="Vérifie l’effectif de la bande ou la saisie" style={{ fontSize: '0.8rem' }}>
                Taux supérieur à 100 %
              </span>
            ) : (
              `${avgRate.toFixed(1)} %`
            )
          }
          revealDelay={DELAY * 5}
        />
        <StatCard
          label="Cassés (période)"
          icon={<IconExpenses width={20} height={20} />}
          tone="warn"
          value={entriesInRange.length === 0 ? '—' : brokenPeriod}
          revealDelay={DELAY * 6}
          trend={
            compare && brokenPrev > 0
              ? {
                  direction: brokenPeriod <= brokenPrev ? 'up' : 'down',
                  label: `${(((brokenPrev - brokenPeriod) / brokenPrev) * 100).toFixed(0)} %`,
                }
              : undefined
          }
        />
        <StatCard
          label="Ventes"
          icon={<IconSales width={20} height={20} />}
          tone="info"
          value={sales.length === 0 ? '—' : ventes > 0 ? fcfa(ventes) : '—'}
          revealDelay={DELAY * 7}
          trend={
            compare && ventesPrev > 0
              ? { direction: ventes >= ventesPrev ? 'up' : 'down', label: `${pctChange(ventes, ventesPrev)?.toFixed(0)} %` }
              : undefined
          }
        />
        <StatCard
          label="Dépenses"
          icon={<IconExpenses width={20} height={20} />}
          tone="warn"
          value={expenses.length === 0 ? '—' : depenses > 0 ? fcfa(depenses) : '—'}
          revealDelay={DELAY * 8}
          trend={
            compare && depensesPrev > 0
              ? { direction: depenses <= depensesPrev ? 'up' : 'down', label: `${pctChange(depenses, depensesPrev)?.toFixed(0)} %` }
              : undefined
          }
        />
        <StatCard
          label="Bénéfice"
          icon={<IconCash width={20} height={20} />}
          tone="ok"
          value={expenses.length === 0 ? '—' : fcfa(benefice)}
          revealDelay={DELAY * 9}
          trend={
            compare && beneficePrev !== 0
              ? { direction: benefice >= beneficePrev ? 'up' : 'down', label: `${pctChange(Math.abs(benefice), Math.abs(beneficePrev))?.toFixed(0) ?? '—'} %` }
              : undefined
          }
        />
        <StatCard
          label="À encaisser"
          icon={<IconCash width={20} height={20} />}
          tone="warn"
          value={aEncaisser > 0 ? fcfa(aEncaisser) : '—'}
          revealDelay={DELAY * 10}
        />
        <StatCard
          label="Trésorerie"
          icon={<IconCash width={20} height={20} />}
          tone="info"
          value={hasCashData ? fcfa(tresorerie.solde) : '—'}
          revealDelay={DELAY * 11}
        />
        {(['roux', 'blanc'] as EggColor[]).map((c, i) => {
          const t = prodByColor[c]
          const tPrev = prodByColorPrev[c]
          const stock = stockByColor[c]
          const hasData = t.eggs > 0 || t.brokenEggs > 0 || stock !== 0
          return (
            <StatCard
              key={c}
              label={`Œufs ${c === 'roux' ? 'roux' : 'blanc'}`}
              icon={<EggDots color={c} size={14} />}
              tone="neutral"
              value={
                !hasData ? (
                  '—'
                ) : (
                  <span className="flex flex-col gap-0.5">
                    <span className="tabular-nums">
                      {formatPO(t.eggs + t.brokenEggs, eggsPerTray)}
                    </span>
                    <span className="text-xs font-normal text-secondary tabular-nums">
                      stock {formatPO(Math.max(0, stock), eggsPerTray)}
                      {t.eggs !== tPrev.eggs && tPrev.eggs + tPrev.brokenEggs > 0 ? (
                        <span className={`trend ml-1 ${t.eggs >= tPrev.eggs ? 'up' : 'down'}`}>
                          {t.eggs >= tPrev.eggs ? '+' : ''}
                          {(((t.eggs - tPrev.eggs) / Math.max(1, tPrev.eggs)) * 100).toFixed(0)} %
                        </span>
                      ) : null}
                    </span>
                  </span>
                )
              }
              revealDelay={DELAY * 12 + i}
            />
          )
        })}
      </div>
      {(sales.length === 0 || expenses.length === 0) && productionEntries.length > 0 ? (
        <p className="text-xs text-secondary -mt-2">
          {sales.length === 0 ? 'Aucune vente enregistrée. ' : ''}
          {expenses.length === 0 ? 'Aucune dépense enregistrée.' : ''}
        </p>
      ) : null}

      {/* ---------- Barre de progression vs période précédente ---------- */}
      {compare && totalsPrev.eggs > 0 ? (
        <Reveal delay={DELAY * 11}>
          <GlassCard className="p-4">
            <div className="flex justify-between text-sm mb-2">
              <span className="font-semibold">Production vs période précédente</span>
              <span className="tabular-nums text-secondary">
                {formatPO(totals.eggs, eggsPerTray)} / {formatPO(totalsPrev.eggs, eggsPerTray)}
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--glass-bg-strong)' }}>
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{
                  width: `${Math.min(100, (totals.eggs / totalsPrev.eggs) * 100)}%`,
                  background: 'var(--accent)',
                }}
              />
            </div>
          </GlassCard>
        </Reveal>
      ) : null}

      {/* ---------- Courbes ---------- */}
      <Reveal delay={DELAY * 12}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="font-bold text-lg">Évolution</h3>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Mesure affichée">
              {MEASURES.map((m) => {
                const disabled =
                  m.key === 'production'
                    ? !chartHasData && entriesInRange.length === 0
                    : m.key === 'ventes'
                      ? ventes === 0 && ventesPrev === 0
                      : m.key === 'depenses'
                        ? depenses === 0 && depensesPrev === 0
                        : benefice === 0 && beneficePrev === 0
                return (
                  <button
                    key={m.key}
                    type="button"
                    role="tab"
                    aria-selected={measure === m.key}
                    disabled={disabled}
                    title={disabled ? 'Aucune donnée' : undefined}
                    onClick={() => setMeasure(m.key)}
                    className="chip cursor-pointer"
                    style={
                      measure === m.key
                        ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent', opacity: disabled ? 0.5 : 1 }
                        : { opacity: disabled ? 0.45 : 1 }
                    }
                  >
                    {m.label}
                  </button>
                )
              })}
            </div>
            {measure === 'production' ? (
              <div className="flex gap-1.5" role="tablist" aria-label="Regroupement des courbes">
                {(
                  [
                    ['bande', 'Par bande'],
                    ['couleur', 'Par couleur'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={chartMode === k}
                    onClick={() => setChartMode(k)}
                    className="chip cursor-pointer"
                    style={
                      chartMode === k
                        ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                        : undefined
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {!measureHasData ? (
            <EmptyState
              title="Aucune production enregistrée sur cette période"
              message={
                measure === 'production'
                  ? undefined
                  : 'Aucune donnée pour cette mesure sur la période.'
              }
              action={
                measure === 'production' ? (
                  <Button onClick={() => navigate('/production')} className="!py-1.5 text-xs">
                    Saisir la production
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ProductionChart
              dates={dates}
              series={chartData.series}
              prevValues={compare ? chartData.prevValues : null}
              compare={compare}
              events={farmEvents.filter((e) => e.date >= range.from && e.date <= range.to)}
              formatValue={fmtMeasure}
              formatAxis={fmtAxis}
              ariaSummary={chartData.summary}
              onAddEvent={() => navigate('/production?action=event')}
            />
          )}
        </GlassCard>
      </Reveal>

      {/* ---------- Ventes / dépenses ---------- */}
      <Reveal delay={DELAY * 13}>
        <GlassCard className="p-5 md:p-6">
          <h3 className="font-bold text-lg mb-4">Ventes et dépenses</h3>
          {sales.length === 0 && expenses.length === 0 ? (
            <EmptyState title="Aucune vente ni dépense sur cette période" />
          ) : (
            <>
              <BarChart
                dates={dates}
                sales={dailySales(sales, saleLines, eggsPerTray)}
                expenses={dailyExpenses(expenses)}
                byMonth={daysBetween(range) > 90}
              />
              <div className="grid grid-cols-3 gap-3 mt-4 text-center">
                <div>
                  <p className="text-xs text-secondary">Ventes</p>
                  <p className="font-bold tabular-nums">{fcfa(ventes)}</p>
                </div>
                <div>
                  <p className="text-xs text-secondary">Dépenses</p>
                  <p className="font-bold tabular-nums">{fcfa(depenses)}</p>
                </div>
                <div>
                  <p className="text-xs text-secondary">Bénéfice</p>
                  <p className="font-bold tabular-nums">{fcfa(benefice)}</p>
                </div>
              </div>
            </>
          )}
        </GlassCard>
      </Reveal>

      {/* ---------- Activités récentes ---------- */}
      <Reveal delay={DELAY * 14}>
        <GlassCard className="p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="font-bold text-lg">Activités récentes</h3>
            <input
              type="search"
              className="field-input !w-48"
              placeholder="Filtrer…"
              aria-label="Filtrer les activités"
              value={activityQuery}
              onChange={(e) => setActivityQuery(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-1.5 mb-4">
            {(
              [
                ['all', 'Toutes'],
                ['production', 'Production'],
                ['vente', 'Ventes'],
                ['encaissement', 'Encaissements'],
                ['depense', 'Dépenses'],
                ['caisse', 'Caisse'],
                ['appro', 'Stocks'],
                ['rappel', 'Rappels'],
                ['incubation', 'Incubations'],
                ['stock', 'Stock œufs'],
                ['evenement', 'Événements'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className="chip cursor-pointer"
                style={
                  activityFilter === k
                    ? { background: 'var(--accent)', color: 'var(--accent-text)', borderColor: 'transparent' }
                    : undefined
                }
                onClick={() => setActivityFilter(k)}
                aria-pressed={activityFilter === k}
              >
                {label}
              </button>
            ))}
          </div>
          {filteredActivities.length === 0 ? (
            <p className="text-sm text-secondary py-6 text-center">Aucune activité pour l’instant</p>
          ) : (
            <ul className="flex flex-col">
              {filteredActivities.map((a) => (
                <li
                  key={a.id}
                  className="py-2.5 flex flex-wrap items-center gap-3 border-t border-(--glass-border) first:border-t-0"
                  style={newIds.has(a.id) ? { animation: 'toast-in 0.3s var(--ease) both' } : undefined}
                >
                  <span className="chip shrink-0">
                    {a.kind === 'production'
                      ? 'Production'
                      : a.kind === 'stock'
                        ? 'Stock'
                        : a.kind === 'vente'
                          ? 'Vente'
                          : a.kind === 'encaissement'
                            ? 'Encaissement'
                            : a.kind === 'depense'
                              ? 'Dépense'
                              : a.kind === 'caisse'
                                ? 'Caisse'
                                : a.kind === 'appro'
                                  ? 'Stock'
                                  : a.kind === 'rappel'
                                    ? 'Rappel'
                                    : a.kind === 'incubation'
                                      ? 'Incubation'
                                      : 'Événement'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{a.label}</p>
                    <p className="text-xs text-secondary line-clamp-2">{a.detail}</p>
                  </div>
                  {a.qty ? <span className="text-sm font-bold tabular-nums shrink-0">{a.qty}</span> : null}
                  <span className="text-xs text-secondary tabular-nums shrink-0 w-20 text-right">
                    {formatDateFR(a.date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </GlassCard>
      </Reveal>
      <style>{`@keyframes live-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }`}</style>
    </div>
  )
}
