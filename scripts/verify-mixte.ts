import {
  averageLayingRate,
  dailyProductionByColor,
  entryLayingRate,
  layingRate,
  stockOf,
  stockTotalByColor,
  totalsByColor,
} from '../src/lib/calc'
import type { Band, EggMovement, ProductionEntry } from '../src/data/types'

const ept = 30
const band: Band = {
  id: 'b1', name: 'Mixte test', breed: '', eggColor: 'mixte',
  headcount: 3000, headcountRoux: 1800, headcountBlanc: 1200,
  arrivedOn: '2026-01-01', status: 'active',
}
const bands = [band]
const date = '2026-02-10'
const entries: ProductionEntry[] = [
  { id: 'e1', date, bandId: 'b1', eggColor: 'roux', trays: 26, looseEggs: 0, brokenEggs: 0 },
  { id: 'e2', date, bandId: 'b1', eggColor: 'blanc', trays: 18, looseEggs: 10, brokenEggs: 0 },
]
const changes = [] as never[]

const rRou = entryLayingRate(entries[0], band, changes, ept)
const rBlc = entryLayingRate(entries[1], band, changes, ept)
const rateRou = layingRate(entries, bands, changes, 'b1', 'roux', { from: date, to: date }, ept)
const rateBlc = layingRate(entries, bands, changes, 'b1', 'blanc', { from: date, to: date }, ept)
const rateAll = averageLayingRate(entries, bands, changes, ept)
console.log('taux roux', rRou?.toFixed(1), rateRou?.toFixed(1))
console.log('taux blanc', rBlc?.toFixed(1), rateBlc?.toFixed(1))
console.log('taux moyen', rateAll?.toFixed(1))

// stock: vente de 5 plateaux roux, 2 plateaux blanc
const mv: EggMovement[] = [
  { id: 'm1', date, bandId: 'b1', eggColor: 'roux', kind: 'ponte', eggs: 780, note: '', sourceId: 'e1' },
  { id: 'm2', date, bandId: 'b1', eggColor: 'blanc', kind: 'ponte', eggs: 550, note: '', sourceId: 'e2' },
  { id: 'm3', date, bandId: 'b1', eggColor: 'roux', kind: 'vente', eggs: -150, note: '' },
  { id: 'm4', date, bandId: 'b1', eggColor: 'blanc', kind: 'vente', eggs: -60, note: '' },
]
console.log('stock roux', stockOf(mv, 'b1', 'roux', bands), 'attendu 630')
console.log('stock blanc', stockOf(mv, 'b1', 'blanc', bands), 'attendu 490')
console.log('totaux couleur', JSON.stringify(totalsByColor(entries, bands, { from: date, to: date }, ept)))
console.log('par jour', JSON.stringify([...dailyProductionByColor(entries, bands, ept).entries()].map(([k, m]) => [k, [...m.entries()]])))
console.log('stock total', JSON.stringify(stockTotalByColor(mv, bands)))
