import type {
  Band,
  CashMovement,
  Channel,
  Client,
  EggColor,
  EggMovement,
  Expense,
  ExpenseCategory,
  ExpenseRecurrence,
  FarmEvent,
  HeadcountChange,
  Payment,
  PaymentAllocation,
  PriceChange,
  ProductionEntry,
  Sale,
  SaleLine,
  SaleStatus,
  SupplyMovement,
  Incubation,
} from '../data/types'
import { addDays } from './dates'
import { parsePO } from './format'

/** Œufs produits un jour donné (sains + cassés). */
export function entryEggs(e: ProductionEntry, eggsPerTray: number): number {
  return e.trays * eggsPerTray + e.looseEggs + e.brokenEggs
}

/** Œufs sains d'une entrée (hors cassés). */
export function healthyEggs(e: ProductionEntry, eggsPerTray: number): number {
  return e.trays * eggsPerTray + e.looseEggs
}

export interface ProductionTotals {
  trays: number
  looseEggs: number
  brokenEggs: number
  eggs: number
  healthy: number
}

export function emptyTotals(): ProductionTotals {
  return { trays: 0, looseEggs: 0, brokenEggs: 0, eggs: 0, healthy: 0 }
}

/** Totaux de production sur une liste d'entrées. */
export function productionTotals(
  entries: ProductionEntry[],
  eggsPerTray: number,
): ProductionTotals {
  const t = emptyTotals()
  for (const e of entries) {
    t.trays += e.trays
    t.looseEggs += e.looseEggs
    t.brokenEggs += e.brokenEggs
    t.eggs += e.trays * eggsPerTray + e.looseEggs
    t.healthy += healthyEggs(e, eggsPerTray)
  }
  return t
}

/** Production regroupée par date (ISO) puis par bande. */
export function productionByDate(
  entries: ProductionEntry[],
  eggsPerTray: number,
): Map<string, ProductionTotals> {
  const map = new Map<string, ProductionTotals>()
  for (const e of entries) {
    const cur = map.get(e.date) ?? emptyTotals()
    cur.trays += e.trays
    cur.looseEggs += e.looseEggs
    cur.brokenEggs += e.brokenEggs
    cur.eggs += e.trays * eggsPerTray + e.looseEggs
    cur.healthy += healthyEggs(e, eggsPerTray)
    map.set(e.date, cur)
  }
  return map
}

/** Production par bande. */
export function productionByBand(
  entries: ProductionEntry[],
  eggsPerTray: number,
): Map<string, ProductionTotals> {
  const map = new Map<string, ProductionTotals>()
  for (const e of entries) {
    const cur = map.get(e.bandId) ?? emptyTotals()
    cur.trays += e.trays
    cur.looseEggs += e.looseEggs
    cur.brokenEggs += e.brokenEggs
    cur.eggs += e.trays * eggsPerTray + e.looseEggs
    cur.healthy += healthyEggs(e, eggsPerTray)
    map.set(e.bandId, cur)
  }
  return map
}

/**
 * Stock d'œufs par bande : cumul des mouvements signés.
 * Les mouvements 'ponte'/'casse' sont dérivés de la production si absents ;
 * ici on fait la somme simple de tous les mouvements signés.
 */
export function stockByBand(
  movements: EggMovement[],
  bandIds: string[],
): Map<string, number> {
  const map = new Map<string, number>(bandIds.map((id) => [id, 0]))
  for (const m of movements) {
    map.set(m.bandId, (map.get(m.bandId) ?? 0) + m.eggs)
  }
  return map
}

/** Montant d'une ligne de vente : prix du plateau × plateaux + arrondi(prix × œufs détachés / œufs par plateau). */
export function lineAmount(
  unitPriceFcfa: number,
  trays: number,
  looseEggs: number,
  eggsPerTray: number,
): number {
  return unitPriceFcfa * trays + Math.round((unitPriceFcfa * looseEggs) / eggsPerTray)
}

/** Montant total d'une vente : Σ des montants de lignes. */
export function saleTotal(sale: Sale, lines: SaleLine[], eggsPerTray: number): number {
  return lines
    .filter((l) => l.saleId === sale.id)
    .reduce(
      (acc, l) => acc + lineAmount(l.unitPriceFcfa, l.trays, l.looseEggs, eggsPerTray),
      0,
    )
}

/** Liste triée des dates distinctes d'une collection. */
export function distinctDates(entries: { date: string }[]): string[] {
  return [...new Set(entries.map((e) => e.date))].sort()
}

/** Vrai si une chaîne ressemble à une notation P (ex. « 46P22 »). */
export function looksLikePO(s: string, eggsPerTray: number): boolean {
  return parsePO(s, eggsPerTray) !== null
}

export function bandById(bands: Band[], id: string | null): Band | undefined {
  if (!id) return undefined
  return bands.find((b) => b.id === id)
}

/** Couleur de lot « simple » d'une bande : null pour une bande mixte. */
export function bandLotColor(band: Band | null | undefined): EggColor | null {
  if (!band || band.eggColor === 'mixte') return null
  return band.eggColor
}

/**
 * Couleur de lot effective d'une saisie, d'un mouvement ou d'une ligne :
 * sa propre couleur, sinon la couleur de la bande (null pour une bande
 * mixte sans couleur renseignée).
 */
export function lotColorOf(
  item: { eggColor?: EggColor | null } | null | undefined,
  band: Band | null | undefined,
): EggColor | null {
  if (item?.eggColor === 'roux' || item?.eggColor === 'blanc') return item.eggColor
  return bandLotColor(band)
}

/** Effectif en vigueur à une date donnée (dernier changement ≤ date, sinon effectif de la bande). */
export function headcountAt(
  band: Band,
  changes: HeadcountChange[],
  date: string,
): number | null {
  const relevant = changes
    .filter((c) => c.bandId === band.id && c.date <= date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const last = relevant[relevant.length - 1]
  return last ? last.headcount : band.headcount
}

/**
 * Effectif d'une couleur donnée à une date : pour une bande simple,
 * identique à headcountAt ; pour une bande mixte, la répartition
 * (changement le plus récent ≤ date, sinon effectif de la bande).
 * Null si la répartition n'est pas renseignée.
 */
export function headcountAtColor(
  band: Band,
  changes: HeadcountChange[],
  date: string,
  color: EggColor,
): number | null {
  if (band.eggColor !== 'mixte') return headcountAt(band, changes, date)
  const relevant = changes
    .filter((c) => c.bandId === band.id && c.date <= date)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const last = relevant[relevant.length - 1]
  const split = last
    ? color === 'roux'
      ? last.headcountRoux
      : last.headcountBlanc
    : color === 'roux'
      ? band.headcountRoux
      : band.headcountBlanc
  if (split !== null && split !== undefined) return split
  // Repli sur la répartition actuelle de la bande.
  return color === 'roux' ? (band.headcountRoux ?? null) : (band.headcountBlanc ?? null)
}

/** Taux de ponte : œufs pondus (sains + cassés) / effectif × 100. Null si effectif inconnu. */
export function layingRatePct(eggsLaid: number, headcount: number | null): number | null {
  if (headcount === null || headcount <= 0) return null
  return (eggsLaid / headcount) * 100
}

/** Taux de ponte d'une saisie de production pour une bande. */
export function entryLayingRate(
  entry: ProductionEntry,
  band: Band | undefined,
  changes: HeadcountChange[],
  eggsPerTray: number,
): number | null {
  if (!band) return null
  const eggs = entry.trays * eggsPerTray + entry.looseEggs + entry.brokenEggs
  if (band.eggColor === 'mixte') {
    const color = lotColorOf(entry, band)
    if (!color) return null
    return layingRatePct(eggs, headcountAtColor(band, changes, entry.date, color))
  }
  const headcount = headcountAt(band, changes, entry.date)
  return layingRatePct(eggs, headcount)
}

/**
 * Évolution par rapport à la veille pour une bande, en plateaux.
 * Null si l'une des deux journées n'a pas de saisie.
 */
export function diffVsPreviousDay(
  entries: ProductionEntry[],
  bandId: string,
  date: string,
  eggsPerTray: number,
): number | null {
  const dayEggs = (d: string) =>
    entries
      .filter((e) => e.bandId === bandId && e.date === d)
      .reduce((a, e) => a + healthyEggs(e, eggsPerTray), 0)
  const d1 = addDaysLocal(date, -1)
  const hasToday = entries.some((e) => e.bandId === bandId && e.date === date)
  const hasYesterday = entries.some((e) => e.bandId === bandId && e.date === d1)
  if (!hasToday || !hasYesterday) return null
  return (dayEggs(date) - dayEggs(d1)) / eggsPerTray
}

function addDaysLocal(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Total des œufs cassés sur une liste d'entrées. */
export function brokenTotal(entries: ProductionEntry[]): number {
  return entries.reduce((acc, e) => acc + e.brokenEggs, 0)
}

/**
 * Taux de ponte moyen de la période : total des œufs pondus (sains + cassés)
 * divisé par la somme des effectifs. Seules les saisies dont la bande a un
 * effectif connu à leur date comptent ; une bande sans saisie ou sans
 * effectif n'entre pas dans le calcul (ni au numérateur ni au dénominateur).
 */
export function averageLayingRate(
  entries: ProductionEntry[],
  bands: Band[],
  changes: HeadcountChange[],
  eggsPerTray: number,
): number | null {
  let eggs = 0
  let headcount = 0
  for (const e of entries) {
    const band = bandById(bands, e.bandId)
    if (!band) continue
    const eggsEntry = e.trays * eggsPerTray + e.looseEggs + e.brokenEggs
    if (band.eggColor === 'mixte') {
      // Une couleur ne compte que si elle a une saisie ET un effectif renseigné.
      const color = lotColorOf(e, band)
      if (!color) continue
      const hc = headcountAtColor(band, changes, e.date, color)
      if (hc === null || hc <= 0) continue
      eggs += eggsEntry
      headcount += hc
      continue
    }
    const hc = headcountAt(band, changes, e.date)
    if (hc === null || hc <= 0) continue
    eggs += eggsEntry
    headcount += hc
  }
  if (headcount <= 0) return null
  return (eggs / headcount) * 100
}

// ==================== Couleurs de lot (bandes mixtes) ====================

/**
 * Stock d'œufs d'une couleur pour une bande : cumul signé des mouvements
 * de cette couleur. `bands` permet de résoudre la couleur des anciens
 * mouvements sans champ eggColor.
 */
export function stockOf(
  movements: EggMovement[],
  bandId: string,
  color: EggColor,
  bands: Band[] = [],
): number {
  const band = bandById(bands, bandId)
  let total = 0
  for (const m of movements) {
    if (m.bandId !== bandId) continue
    if (lotColorOf(m, band) === color) total += m.eggs
  }
  return total
}

/** Stock total par couleur, toutes bandes confondues. */
export function stockTotalByColor(
  movements: EggMovement[],
  bands: Band[],
): Record<EggColor, number> {
  const out: Record<EggColor, number> = { roux: 0, blanc: 0 }
  for (const m of movements) {
    const band = bandById(bands, m.bandId)
    const c = lotColorOf(m, band)
    if (c) out[c] += m.eggs
  }
  return out
}

/** Production (totaux) d'une couleur pour une bande sur une plage. */
export function productionOf(
  entries: ProductionEntry[],
  bandId: string,
  color: EggColor,
  range: DateRange,
  bands: Band[],
  eggsPerTray: number,
): ProductionTotals {
  const band = bandById(bands, bandId)
  return productionTotals(
    entries.filter(
      (e) =>
        e.bandId === bandId &&
        e.date >= range.from &&
        e.date <= range.to &&
        lotColorOf(e, band) === color,
    ),
    eggsPerTray,
  )
}

/**
 * Taux de ponte d'une couleur pour une bande sur une plage :
 * œufs pondus de cette couleur ÷ effectif de cette couleur.
 * Ne compte que les saisies dont la couleur a un effectif renseigné.
 * Null si aucune saisie comptable.
 */
export function layingRate(
  entries: ProductionEntry[],
  bands: Band[],
  changes: HeadcountChange[],
  bandId: string,
  color: EggColor,
  range: DateRange,
  eggsPerTray: number,
): number | null {
  const band = bandById(bands, bandId)
  if (!band) return null
  let eggs = 0
  let headcount = 0
  for (const e of entries) {
    if (e.bandId !== bandId || e.date < range.from || e.date > range.to) continue
    if (lotColorOf(e, band) !== color) continue
    const hc = headcountAtColor(band, changes, e.date, color)
    if (hc === null || hc <= 0) continue
    eggs += e.trays * eggsPerTray + e.looseEggs + e.brokenEggs
    headcount += hc
  }
  if (headcount <= 0) return null
  return (eggs / headcount) * 100
}

/** Totaux de production par couleur sur toutes les bandes, sur une plage. */
export function totalsByColor(
  entries: ProductionEntry[],
  bands: Band[],
  range: DateRange,
  eggsPerTray: number,
): Record<EggColor, ProductionTotals> {
  const out: Record<EggColor, ProductionTotals> = {
    roux: emptyTotals(),
    blanc: emptyTotals(),
  }
  for (const e of entries) {
    if (e.date < range.from || e.date > range.to) continue
    const band = bandById(bands, e.bandId)
    const c = lotColorOf(e, band)
    if (!c) continue
    const t = out[c]
    t.trays += e.trays
    t.looseEggs += e.looseEggs
    t.brokenEggs += e.brokenEggs
    t.eggs += e.trays * eggsPerTray + e.looseEggs
    t.healthy += healthyEggs(e, eggsPerTray)
  }
  return out
}

/** Production journalière par couleur (œufs sains), toutes bandes. */
export function dailyProductionByColor(
  entries: ProductionEntry[],
  bands: Band[],
  eggsPerTray: number,
): Map<EggColor, Map<string, number>> {
  const map: Map<EggColor, Map<string, number>> = new Map([
    ['roux', new Map()],
    ['blanc', new Map()],
  ])
  for (const e of entries) {
    const band = bandById(bands, e.bandId)
    const c = lotColorOf(e, band)
    if (!c) continue
    const m = map.get(c)!
    m.set(e.date, (m.get(e.date) ?? 0) + healthyEggs(e, eggsPerTray))
  }
  return map
}

// ==================== Tableau de bord ====================

export interface DateRange {
  from: string
  to: string
}

/** Période précédente de même durée, se terminant la veille du début. */
export function previousPeriod(range: DateRange): DateRange {
  const fromMs = new Date(`${range.from}T00:00:00Z`).getTime()
  const toMs = new Date(`${range.to}T00:00:00Z`).getTime()
  const len = toMs - fromMs + 86400000
  return {
    from: new Date(fromMs - len).toISOString().slice(0, 10),
    to: new Date(fromMs - 86400000).toISOString().slice(0, 10),
  }
}

export function daysBetween(range: DateRange): number {
  const fromMs = new Date(`${range.from}T00:00:00Z`).getTime()
  const toMs = new Date(`${range.to}T00:00:00Z`).getTime()
  return Math.round((toMs - fromMs) / 86400000) + 1
}

/** Liste des dates ISO incluses dans la plage. */
export function datesInRange(range: DateRange): string[] {
  const out: string[] = []
  let d = range.from
  while (d <= range.to) {
    out.push(d)
    d = addDaysLocal(d, 1)
  }
  return out
}

/** Œufs sains produits par bande et par date (pour les courbes). */
export function dailyProductionByBand(
  entries: ProductionEntry[],
  bands: Band[],
  eggsPerTray: number,
): Map<string, Map<string, number>> {
  const map = new Map<string, Map<string, number>>()
  for (const b of bands) map.set(b.id, new Map())
  for (const e of entries) {
    const m = map.get(e.bandId)
    if (!m) continue
    m.set(e.date, (m.get(e.date) ?? 0) + healthyEggs(e, eggsPerTray))
  }
  return map
}

/** Total journalier toutes bandes (sains). */
export function dailyProductionTotal(
  entries: ProductionEntry[],
  eggsPerTray: number,
): Map<string, number> {
  const map = new Map<string, number>()
  for (const e of entries) {
    map.set(e.date, (map.get(e.date) ?? 0) + healthyEggs(e, eggsPerTray))
  }
  return map
}

/**
 * Production journalière (œufs sains) par bande ET par couleur de lot :
 * sert aux courbes « une bande mixte = deux courbes (roux et blanc) ».
 * Map<bandeId, Map<couleur, Map<date, œufs>>>
 */
export function dailyProductionByBandColor(
  entries: ProductionEntry[],
  bands: Band[],
  eggsPerTray: number,
): Map<string, Map<EggColor, Map<string, number>>> {
  const map = new Map<string, Map<EggColor, Map<string, number>>>()
  for (const e of entries) {
    const band = bandById(bands, e.bandId)
    const c = lotColorOf(e, band)
    if (!c) continue
    let byColor = map.get(e.bandId)
    if (!byColor) {
      byColor = new Map()
      map.set(e.bandId, byColor)
    }
    let byDate = byColor.get(c)
    if (!byDate) {
      byDate = new Map()
      byColor.set(c, byDate)
    }
    byDate.set(e.date, (byDate.get(e.date) ?? 0) + healthyEggs(e, eggsPerTray))
  }
  return map
}

/** Montant total des ventes sur une plage (via les lignes de vente). */
export function salesTotalInRange(
  sales: Sale[],
  saleLines: SaleLine[],
  range: DateRange,
  eggsPerTray: number,
): number {
  return sales
    .filter((s) => s.date >= range.from && s.date <= range.to)
    .reduce((acc, s) => acc + saleTotal(s, saleLines, eggsPerTray), 0)
}

export function expensesTotalInRange(expenses: Expense[], range: DateRange): number {
  return expenses
    .filter((e) => e.date >= range.from && e.date <= range.to)
    .reduce((acc, e) => acc + e.amountFcfa, 0)
}

export function paymentsTotalInRange(payments: Payment[], range: DateRange): number {
  return payments
    .filter((p) => p.date >= range.from && p.date <= range.to)
    .reduce((acc, p) => acc + p.amountFcfa, 0)
}

/** Ventes par jour (FCFA). */
export function dailySales(
  sales: Sale[],
  saleLines: SaleLine[],
  eggsPerTray: number,
): Map<string, number> {
  const map = new Map<string, number>()
  for (const s of sales) {
    map.set(s.date, (map.get(s.date) ?? 0) + saleTotal(s, saleLines, eggsPerTray))
  }
  return map
}

/** Dépenses par jour (FCFA). */
export function dailyExpenses(expenses: Expense[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const e of expenses) {
    map.set(e.date, (map.get(e.date) ?? 0) + e.amountFcfa)
  }
  return map
}

/**
 * Stock par bande avec ancienneté FIFO : les sorties (mouvements négatifs)
 * consomment d'abord les œufs les plus anciens. Retourne, pour chaque bande,
 * la quantité d'œufs dont la date d'entrée est strictement avant `beforeISO`.
 */
export function stockOlderThan(
  movements: EggMovement[],
  bandId: string,
  beforeISO: string,
): number {
  const sorted = movements
    .filter((m) => m.bandId === bandId)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  // file de lots {date, qte}
  const lots: { date: string; qty: number }[] = []
  for (const m of sorted) {
    if (m.eggs > 0) {
      lots.push({ date: m.date, qty: m.eggs })
    } else {
      let remaining = -m.eggs
      while (remaining > 0 && lots.length > 0) {
        const lot = lots[0]
        const take = Math.min(lot.qty, remaining)
        lot.qty -= take
        remaining -= take
        if (lot.qty <= 0) lots.shift()
      }
    }
  }
  return lots.filter((l) => l.date < beforeISO).reduce((a, l) => a + l.qty, 0)
}

/** Baisse de production > 10 % par rapport à la veille, par bande.
 *  Retourne les bandes concernées avec les deux dates. */
export function productionDropsVsYesterday(
  entries: ProductionEntry[],
  bands: Band[],
  eggsPerTray: number,
  today: string,
): { bandId: string; fromDate: string; toDate: string; dropPct: number }[] {
  const out: { bandId: string; fromDate: string; toDate: string; dropPct: number }[] = []
  for (const b of bands) {
    const dates = [...new Set(entries.filter((e) => e.bandId === b.id).map((e) => e.date))].sort()
    if (dates.length < 2) continue
    const d2 = dates[dates.length - 1]
    const d1 = dates[dates.length - 2]
    if (d2 > today) continue
    const e1 = productionTotals(
      entries.filter((x) => x.bandId === b.id && x.date === d1),
      eggsPerTray,
    )
    const e2 = productionTotals(
      entries.filter((x) => x.bandId === b.id && x.date === d2),
      eggsPerTray,
    )
    if (e1.eggs <= 0) continue
    const drop = (e1.eggs - e2.eggs) / e1.eggs
    if (drop > 0.1) {
      out.push({ bandId: b.id, fromDate: d1, toDate: d2, dropPct: drop * 100 })
    }
  }
  return out
}

/** Échelle « ronde » pour l'axe Y : max arrondi + graduations. */
export function niceAxis(maxValue: number, targetTicks = 5): { max: number; ticks: number[] } {
  if (maxValue <= 0) return { max: 1, ticks: [0, 1] }
  const rawStep = maxValue / targetTicks
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const norm = rawStep / mag
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
  const max = Math.ceil(maxValue / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(v)
  return { max, ticks }
}

/** Rééchantillonne une série sur n points (interpolation linéaire). */
export function resample(values: number[], n = 60): number[] {
  if (values.length === 0) return new Array(n).fill(0)
  if (values.length === 1) return new Array(n).fill(values[0])
  if (values.length >= n) {
    // sous-échantillonnage régulier
    const out: number[] = []
    for (let i = 0; i < n; i++) {
      const idx = Math.min(values.length - 1, Math.round((i * (values.length - 1)) / (n - 1)))
      out.push(values[idx])
    }
    return out
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const pos = (i * (values.length - 1)) / (n - 1)
    const lo = Math.floor(pos)
    const hi = Math.min(values.length - 1, lo + 1)
    const t = pos - lo
    out.push(values[lo] * (1 - t) + values[hi] * t)
  }
  return out
}

/** Évolution en % entre deux totaux ; null si pas de base de comparaison. */
export function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return ((current - previous) / previous) * 100
}

/** Meilleure et pire journée d'une série journalière. */
export function bestWorstDay(
  series: Map<string, number>,
): { best: { date: string; value: number } | null; worst: { date: string; value: number } | null } {
  let best: { date: string; value: number } | null = null
  let worst: { date: string; value: number } | null = null
  for (const [date, value] of series) {
    if (value <= 0) continue
    if (!best || value > best.value) best = { date, value }
    if (!worst || value < worst.value) worst = { date, value }
  }
  return { best, worst }
}

function monthName(iso: string): string {
  const m = Number(iso.slice(5, 7))
  const names = [
    'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
  ]
  return names[m - 1] ?? ''
}

function weekdayName(iso: string): string {
  return ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][
    new Date(`${iso}T00:00:00Z`).getUTCDay()
  ]
}

/**
 * « Lecture » automatique du tableau de bord : chaque phrase vient d'un
 * calcul réel, aucune formulation inventée.
 */
export function autoReading(opts: {
  measureLabel: string
  range: DateRange
  total: number
  dailyAvg: number
  best: { date: string; value: number } | null
  worst: { date: string; value: number } | null
  biggestDrop: { date: string; bandName: string; dropPct: number } | null
  mostStableBand: string | null
  eventsOnWorstDay: FarmEvent[]
}): string {
  const parts: string[] = []
  const fmt = (n: number) => n.toLocaleString('fr-FR')
  const dmy = (iso: string) => iso.split('-').reverse().join('/')
  parts.push(
    `Sur la période du ${dmy(opts.range.from)} au ${dmy(opts.range.to)}, ${opts.measureLabel.toLowerCase()} totalise ${fmt(opts.total)}.`,
  )
  if (opts.dailyAvg > 0) {
    parts.push(`La moyenne par jour est de ${fmt(Math.round(opts.dailyAvg))}.`)
  }
  if (opts.best) {
    parts.push(
      `Meilleur jour : le ${weekdayName(opts.best.date)} ${Number(opts.best.date.slice(8))} ${monthName(opts.best.date)} avec ${fmt(opts.best.value)}.`,
    )
  }
  if (opts.worst && opts.worst.date !== opts.best?.date) {
    let s = `Jour le plus faible : le ${weekdayName(opts.worst.date)} ${Number(opts.worst.date.slice(8))} ${monthName(opts.worst.date)} avec ${fmt(opts.worst.value)}.`
    const ev = opts.eventsOnWorstDay[0]
    if (ev) s += ` Événement ce jour-là : « ${ev.title} ».`
    parts.push(s)
  }
  if (opts.biggestDrop) {
    parts.push(
      `Plus forte baisse : ${opts.biggestDrop.bandName} le ${weekdayName(opts.biggestDrop.date)} ${Number(opts.biggestDrop.date.slice(8))} ${monthName(opts.biggestDrop.date)} (−${opts.biggestDrop.dropPct.toFixed(0)} % par rapport à la veille).`,
    )
  }
  if (opts.mostStableBand) {
    parts.push(`Bande la plus stable : ${opts.mostStableBand}.`)
  }
  return parts.join(' ')
}

// ==================== Prix, ventes, clients ====================

/**
 * Prix du plateau en vigueur à une date : changement le plus récent dont
 * la date d'effet est antérieure ou égale. Null si aucun prix défini.
 */
export function priceInForce(
  priceChanges: PriceChange[],
  bandId: string,
  channel: Channel,
  date: string,
  color?: EggColor | null,
): PriceChange | null {
  let best: PriceChange | null = null
  for (const c of priceChanges) {
    if (c.bandId !== bandId || c.channel !== channel || c.effectiveFrom > date) continue
    if (color && c.eggColor !== color) continue
    if (!best || c.effectiveFrom > best.effectiveFrom) best = c
  }
  return best
}

/** Montant déjà encaissé sur une vente (somme des répartitions). */
export function salePaid(saleId: string, allocations: PaymentAllocation[]): number {
  return allocations
    .filter((a) => a.saleId === saleId)
    .reduce((acc, a) => acc + a.amountFcfa, 0)
}

export interface SaleAmounts {
  total: number
  paid: number
  remaining: number
}

/** Montants d'une vente : total, encaissé, reste à payer. */
export function saleAmounts(
  sale: Sale,
  lines: SaleLine[],
  allocations: PaymentAllocation[],
  eggsPerTray: number,
): SaleAmounts {
  const total = saleTotal(sale, lines, eggsPerTray)
  const paid = salePaid(sale.id, allocations)
  return { total, paid, remaining: Math.max(0, total - paid) }
}

/**
 * Statut calculé d'une vente (jamais saisi) :
 * Payée / Partielle / En retard / À payer.
 */
export function saleStatus(
  _sale: Sale,
  today: string,
  amounts: SaleAmounts,
  due: string,
): SaleStatus {
  if (amounts.total <= 0 || amounts.remaining <= 0) return 'payee'
  if (amounts.paid > 0) {
    return today > due ? 'en_retard' : 'partielle'
  }
  return today > due ? 'en_retard' : 'a_payer'
}

/**
 * Échéance d'une vente impayée :
 * - fin de semaine (dimanche) ou fin du mois de la vente selon le
 *   règlement habituel du client ;
 * - « à l'enlèvement » ou client de passage : date de vente + 7 jours.
 */
export function dueDate(client: Client | null, saleDate: string): string {
  const settlement = client?.settlement ?? 'enlevement'
  if (settlement === 'fin_semaine') {
    const dow = new Date(`${saleDate}T00:00:00Z`).getUTCDay()
    return addDays(saleDate, dow === 0 ? 0 : 7 - dow)
  }
  if (settlement === 'fin_mois') {
    const y = Number(saleDate.slice(0, 4))
    const m = Number(saleDate.slice(5, 7))
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return `${saleDate.slice(0, 7)}-${String(last).padStart(2, '0')}`
  }
  return addDays(saleDate, 7)
}

export interface UnpaidSale {
  id: string
  date: string
  remaining: number
}

/**
 * Répartition d'un encaissement sur les ventes impayées, de la plus
 * ancienne à la plus récente. `amount` ne doit pas dépasser le total
 * restant (vérifié par receivePayment côté store).
 */
export function allocatePayment(
  unpaidSales: UnpaidSale[],
  amount: number,
): { saleId: string; amountFcfa: number }[] {
  const sorted = [...unpaidSales].sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1,
  )
  const out: { saleId: string; amountFcfa: number }[] = []
  let left = amount
  for (const s of sorted) {
    if (left <= 0) break
    const take = Math.min(s.remaining, left)
    if (take > 0) {
      out.push({ saleId: s.id, amountFcfa: take })
      left -= take
    }
  }
  return out
}

export interface ClientBalance {
  total: number
  paid: number
  remaining: number
}

/** Solde d'un client : total vendu, encaissé, reste à payer. */
export function clientBalance(
  clientId: string,
  sales: Sale[],
  lines: SaleLine[],
  allocations: PaymentAllocation[],
  eggsPerTray: number,
): ClientBalance {
  let total = 0
  let paid = 0
  for (const s of sales) {
    if (s.clientId !== clientId) continue
    const a = saleAmounts(s, lines, allocations, eggsPerTray)
    total += a.total
    paid += a.paid
  }
  return { total, paid, remaining: Math.max(0, total - paid) }
}

/** Ventes impayées d'un client, triées de la plus ancienne à la plus récente. */
export function unpaidSalesForClient(
  client: Client | null,
  sales: Sale[],
  lines: SaleLine[],
  allocations: PaymentAllocation[],
  eggsPerTray: number,
): { sale: Sale; amounts: SaleAmounts; due: string }[] {
  const clientId = client?.id ?? null
  const out: { sale: Sale; amounts: SaleAmounts; due: string }[] = []
  for (const s of sales) {
    if (s.clientId !== clientId) continue
    const amounts = saleAmounts(s, lines, allocations, eggsPerTray)
    if (amounts.remaining <= 0) continue
    out.push({ sale: s, amounts, due: dueDate(client, s.date) })
  }
  return out.sort((a, b) =>
    a.sale.date < b.sale.date ? -1 : a.sale.date > b.sale.date ? 1 : a.sale.id < b.sale.id ? -1 : 1,
  )
}

/** Répartit un montant sur des poids (montants de lignes) ; la somme est exacte. */
export function distributeAmount(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum <= 0 || total <= 0) return weights.map(() => 0)
  const raw = weights.map((w) => (total * w) / sum)
  const out = raw.map(Math.floor)
  let left = total - out.reduce((a, b) => a + b, 0)
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac)
  for (const { i } of order) {
    if (left <= 0) break
    out[i] += 1
    left -= 1
  }
  return out
}

// ==================== Dépenses & caisse ====================

/** Prochaine échéance d'une récurrence ; null si aucune. 'mois' borne au dernier jour du mois. */
export function nextDueDate(date: string, recurrence: ExpenseRecurrence): string | null {
  if (recurrence === 'aucune') return null
  if (recurrence === 'semaine') return addDays(date, 7)
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const d = Number(date.slice(8, 10))
  const nm = m === 12 ? 1 : m + 1
  const ny = m === 12 ? y + 1 : y
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Œufs sains produits sur une plage (entrées de production). */
function healthyEggsInRange(entries: ProductionEntry[], range: DateRange, eggsPerTray: number): number {
  return entries
    .filter((e) => e.date >= range.from && e.date <= range.to)
    .reduce((acc, e) => acc + healthyEggs(e, eggsPerTray), 0)
}

function expensesInRange(expenses: Expense[], range: DateRange): Expense[] {
  return expenses.filter((e) => e.date >= range.from && e.date <= range.to)
}

/**
 * Prix de revient moyen par plateau : dépenses de la période ÷
 * plateaux sains produits sur la même période. Null si l'une des
 * deux données manque.
 */
export function costPerTray(
  expenses: Expense[],
  entries: ProductionEntry[],
  range: DateRange,
  eggsPerTray: number,
): number | null {
  const exp = expensesInRange(expenses, range).reduce((a, e) => a + e.amountFcfa, 0)
  const trays = healthyEggsInRange(entries, range, eggsPerTray) / eggsPerTray
  if (exp <= 0 || trays <= 0) return null
  return exp / trays
}

/**
 * Estimation du coût de revient par plateau pour une bande :
 * dépenses rattachées à la bande + part des dépenses « Toute la ferme »
 * répartie au prorata des œufs produits par chaque bande, le tout divisé
 * par les plateaux sains produits par la bande. Null si une donnée manque.
 */
export function bandCostEstimate(
  bandId: string,
  expenses: Expense[],
  entries: ProductionEntry[],
  bands: Band[],
  eggsPerTray: number,
): number | null {
  const bandIds = bands.map((b) => b.id)
  const bandEggs = new Map<string, number>()
  const eggsByBandDate = new Map<string, number>()
  for (const e of entries) {
    const h = healthyEggs(e, eggsPerTray)
    bandEggs.set(e.bandId, (bandEggs.get(e.bandId) ?? 0) + h)
    eggsByBandDate.set(e.bandId, (eggsByBandDate.get(e.bandId) ?? 0) + h)
  }
  void eggsByBandDate
  const totalEggs = [...bandEggs.values()].reduce((a, b) => a + b, 0)
  const myEggs = bandEggs.get(bandId) ?? 0
  if (myEggs <= 0 || totalEggs <= 0) return null

  let own = 0
  let farm = 0
  for (const e of expenses) {
    if (e.bandId === bandId) own += e.amountFcfa
    else if (e.bandId === null || e.bandId === '' || !bandIds.includes(e.bandId)) farm += e.amountFcfa
  }
  const share = farm * (myEggs / totalEggs)
  const trays = myEggs / eggsPerTray
  if (trays <= 0) return null
  return (own + share) / trays
}

export interface CategoryBreakdownRow {
  category: ExpenseCategory | null
  amount: number
  pct: number
}

/** Répartition des dépenses par catégorie sur une période (tri décroissant). */
export function categoryBreakdown(
  expenses: Expense[],
  categories: ExpenseCategory[],
  range: DateRange,
): CategoryBreakdownRow[] {
  const inRange = expensesInRange(expenses, range)
  const total = inRange.reduce((a, e) => a + e.amountFcfa, 0)
  const map = new Map<string, number>()
  for (const e of inRange) map.set(e.categoryId, (map.get(e.categoryId) ?? 0) + e.amountFcfa)
  return [...map.entries()]
    .map(([categoryId, amount]) => ({
      category: categories.find((c) => c.id === categoryId) ?? null,
      amount,
      pct: total > 0 ? (amount / total) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
}

export interface TreasuryResult {
  encaissements: number
  apports: number
  autresEntrees: number
  depenses: number
  remboursements: number
  retraits: number
  autresSorties: number
  solde: number
}

const TREASURY_IN: Record<string, 'entree' | 'sortie'> = {
  apport_promoteur: 'entree',
  remboursement: 'sortie',
  retrait: 'sortie',
  autre_entree: 'entree',
  autre_sortie: 'sortie',
}

/**
 * Trésorerie théorique : encaissements des ventes + apports + autres
 * entrées − dépenses − remboursements − retraits − autres sorties.
 * `range` null = depuis le début.
 */
export function treasury(
  payments: Payment[],
  expenses: Expense[],
  cashMovements: CashMovement[],
  range: DateRange | null,
): TreasuryResult {
  const inR = (d: string) => (range ? d >= range.from && d <= range.to : true)
  const r: TreasuryResult = {
    encaissements: 0,
    apports: 0,
    autresEntrees: 0,
    depenses: 0,
    remboursements: 0,
    retraits: 0,
    autresSorties: 0,
    solde: 0,
  }
  for (const p of payments) if (inR(p.date)) r.encaissements += p.amountFcfa
  for (const e of expenses) if (inR(e.date)) r.depenses += e.amountFcfa
  for (const m of cashMovements) {
    if (!inR(m.date)) continue
    if (m.kind === 'apport_promoteur') r.apports += m.amountFcfa
    else if (m.kind === 'remboursement') r.remboursements += m.amountFcfa
    else if (m.kind === 'retrait') r.retraits += m.amountFcfa
    else if (m.kind === 'autre_entree') r.autresEntrees += m.amountFcfa
    else if (m.kind === 'autre_sortie') r.autresSorties += m.amountFcfa
  }
  r.solde =
    r.encaissements +
    r.apports +
    r.autresEntrees -
    r.depenses -
    r.remboursements -
    r.retraits -
    r.autresSorties
  void TREASURY_IN
  return r
}

/** Écart de caisse : montant compté − trésorerie théorique (0 = aucun écart). */
export function cashGap(countedFcfa: number, theoreticalFcfa: number): number {
  return countedFcfa - theoreticalFcfa
}

// ==================== Approvisionnements ====================

/** Stock d'un article = somme signée de ses mouvements. */
export function supplyStock(movements: SupplyMovement[], itemId: string): number {
  return movements.filter((m) => m.itemId === itemId).reduce((a, m) => a + m.qty, 0)
}

/** Kinds comptés comme consommation (sorties). */
const CONSUMPTION_KINDS = new Set(['sortie', 'perte', 'fabrication_sortie'])

/**
 * Consommation moyenne par jour sur les `days` derniers jours
 * (jours avec au moins un mouvement de consommation comptés).
 * Retourne null s'il n'y a aucune sortie sur la période.
 */
export function supplyAvgDailyConsumption(
  movements: SupplyMovement[],
  itemId: string,
  range: DateRange,
): number | null {
  const inRange = movements.filter(
    (m) =>
      m.itemId === itemId &&
      m.date >= range.from &&
      m.date <= range.to &&
      CONSUMPTION_KINDS.has(m.kind),
  )
  if (inRange.length === 0) return null
  const days = daysBetween(range)
  const total = inRange.reduce((a, m) => a + Math.abs(m.qty), 0)
  return total / Math.max(1, days)
}

/** Autonomie estimée en jours = stock ÷ consommation moyenne/jour. */
export function autonomyDays(stock: number, avgDaily: number | null): number | null {
  if (avgDaily === null || avgDaily <= 0) return null
  return stock / avgDaily
}

/**
 * Kg (ou unité) d'article par plateau produit : sorties rattachées à une
 * bande ÷ plateaux sains produits par cette bande sur la période.
 * Null si aucune sortie avec bande ou aucune production.
 */
export function feedPerTray(
  movements: SupplyMovement[],
  itemId: string,
  entries: ProductionEntry[],
  eggsPerTray: number,
  range: DateRange,
): number | null {
  const bandQty = new Map<string, number>()
  for (const m of movements) {
    if (
      m.itemId !== itemId ||
      !m.bandId ||
      m.date < range.from ||
      m.date > range.to ||
      !CONSUMPTION_KINDS.has(m.kind)
    )
      continue
    bandQty.set(m.bandId, (bandQty.get(m.bandId) ?? 0) + Math.abs(m.qty))
  }
  if (bandQty.size === 0) return null
  // Œufs sains produits par bande sur la période.
  const traysByBand = new Map<string, number>()
  for (const e of entries) {
    if (e.date < range.from || e.date > range.to) continue
    const h = healthyEggs(e, eggsPerTray)
    traysByBand.set(e.bandId, (traysByBand.get(e.bandId) ?? 0) + h / eggsPerTray)
  }
  let num = 0
  let den = 0
  for (const [bandId, qty] of bandQty) {
    const trays = traysByBand.get(bandId) ?? 0
    if (trays > 0) {
      num += qty
      den += trays
    }
  }
  if (den <= 0) return null
  return num / den
}

// ==================== Incubation ====================

/** Jours restants avant l'éclosion prévue (négatif = dépassé). */
export function incubationDaysLeft(inc: Incubation, today: string): number {
  return Math.round(
    (Date.parse(`${inc.expectedHatchOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86400000,
  )
}

/** Taux de fertilité = fertiles ÷ œufs mis en incubation (%). */
export function fertilityPct(fertileCount: number, eggsSet: number): number | null {
  if (eggsSet <= 0) return null
  return (fertileCount / eggsSet) * 100
}

/**
 * Taux d'éclosion (%) : éclos ÷ fertiles si les fertiles sont connus,
 * sinon éclos ÷ mis en incubation. Retourne aussi la base utilisée.
 */
export function hatchRate(
  hatchedCount: number,
  fertileCount: number | null,
  eggsSet: number,
): { pct: number; base: 'fertiles' | 'mis' } | null {
  if (fertileCount !== null && fertileCount > 0) {
    return { pct: (hatchedCount / fertileCount) * 100, base: 'fertiles' }
  }
  if (eggsSet > 0) return { pct: (hatchedCount / eggsSet) * 100, base: 'mis' }
  return null
}
