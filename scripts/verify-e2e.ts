/**
 * Vérification de bout en bout du store local pour les bandes mixtes.
 * Backend en mémoire : aucune donnée ne persiste.
 */
import { LocalDataStore, emptyDb, type DbBackend } from '../src/data/localStore'
import {
  averageLayingRate,
  entryLayingRate,
  layingRate,
  priceInForce,
  stockOf,
  totalsByColor,
} from '../src/lib/calc'
import type { Band } from '../src/data/types'

const mem: DbBackend = {
  async load() { return { raw: null, version: 0 } },
  save() {},
  setVersion() {},
}

const ept = 30
const today = new Date().toISOString().slice(0, 10)
const store = await LocalDataStore.open(
  emptyDb({ eggsPerTray: ept, farmName: 'Test' }),
  mem,
)

let failures = 0
const check = (label: string, cond: boolean, extra = '') => {
  if (cond) console.log(`  OK  ${label}`)
  else { failures++; console.log(`  KO  ${label} ${extra}`) }
}

// ---------- Bande mixte ----------
const mixte: Band = {
  id: 'band-mixte', name: 'Mixte test', breed: '', eggColor: 'mixte',
  headcount: 3000, headcountRoux: 1800, headcountBlanc: 1200,
  arrivedOn: '2026-01-01', status: 'active',
}
await store.create('bands', mixte)

// Saisie sans couleur sur bande mixte -> refus
let refused = false
try {
  await store.recordProduction({ bandId: 'band-mixte', date: today, trays: 1, looseEggs: 0, brokenEggs: 0 })
} catch { refused = true }
check('production mixte sans couleur refusée', refused)

// 26P00 roux + 18P10 blanc le même jour
await store.recordProduction({ bandId: 'band-mixte', date: today, eggColor: 'roux', trays: 26, looseEggs: 0, brokenEggs: 0 })
await store.recordProduction({ bandId: 'band-mixte', date: today, eggColor: 'blanc', trays: 18, looseEggs: 10, brokenEggs: 0 })

const entries = await store.list('productionEntries')
const bands = await store.list('bands')
const changes = await store.list('headcountChanges')
const range = { from: today, to: today }

const rateRou = layingRate(entries, bands, changes, 'band-mixte', 'roux', range, ept)
const rateBlc = layingRate(entries, bands, changes, 'band-mixte', 'blanc', range, ept)
const rateAvg = averageLayingRate(entries, bands, changes, ept)
check('taux roux 43,3 %', rateRou !== null && Math.abs(rateRou - 43.3) < 0.05, `(${rateRou})`)
check('taux blanc 45,8 %', rateBlc !== null && Math.abs(rateBlc - 45.8) < 0.05, `(${rateBlc})`)
check('taux moyen 44,3 %', rateAvg !== null && Math.abs(rateAvg - 44.3) < 0.05, `(${rateAvg})`)
check('taux par saisie roux', Math.abs((entryLayingRate(entries.find(e => e.eggColor === 'roux')!, bands[0], changes, ept) ?? 0) - 43.3) < 0.05)

const movements = await store.list('eggMovements')
check('stock roux 780', stockOf(movements, 'band-mixte', 'roux', bands) === 780)
check('stock blanc 550', stockOf(movements, 'band-mixte', 'blanc', bands) === 550)
const tc = totalsByColor(entries, bands, range, ept)
check('totaux par couleur', tc.roux.eggs === 780 && tc.blanc.eggs === 550)

// ---------- Prix par couleur ----------
await store.create('priceChanges', { id: crypto.randomUUID(), bandId: 'band-mixte', eggColor: 'roux', channel: 'ferme', priceFcfa: 300, effectiveFrom: '2020-01-01', note: '' })
await store.create('priceChanges', { id: crypto.randomUUID(), bandId: 'band-mixte', eggColor: 'blanc', channel: 'ferme', priceFcfa: 280, effectiveFrom: '2020-01-01', note: '' })
const pcs = await store.list('priceChanges')
check('prix roux 300', priceInForce(pcs, 'band-mixte', 'ferme', today, 'roux')?.priceFcfa === 300)
check('prix blanc 280', priceInForce(pcs, 'band-mixte', 'ferme', today, 'blanc')?.priceFcfa === 280)

// ---------- Ventes par couleur ----------
await store.createSale({
  date: today, clientId: null, channel: 'ferme', note: '',
  lines: [
    { bandId: 'band-mixte', eggColor: 'roux', trays: 5, looseEggs: 0, unitPriceFcfa: 300 },
    { bandId: 'band-mixte', eggColor: 'blanc', trays: 2, looseEggs: 0, unitPriceFcfa: 280 },
  ],
  payment: null,
})
// Vente sans couleur sur mixte -> refus
let saleRefused = false
try {
  await store.createSale({
    date: today, clientId: null, channel: 'ferme', note: '',
    lines: [{ bandId: 'band-mixte', trays: 1, looseEggs: 0, unitPriceFcfa: 300 }],
    payment: null,
  })
} catch { saleRefused = true }
check('vente mixte sans couleur refusée', saleRefused)

const saleLines = await store.list('saleLines')
check('lignes vente colorées', saleLines.every((l) => l.eggColor === 'roux' || l.eggColor === 'blanc'))
const mv2 = await store.list('eggMovements')
check('stock roux après vente 630', stockOf(mv2, 'band-mixte', 'roux', bands) === 630)
check('stock blanc après vente 490', stockOf(mv2, 'band-mixte', 'blanc', bands) === 490)

// ---------- Bandes simples inchangées ----------
await store.create('bands', { id: 'band-roux', name: 'Roux simple', breed: '', eggColor: 'roux', headcount: 100, arrivedOn: '2026-01-01', status: 'active' })
await store.create('bands', { id: 'band-blanc', name: 'Blanc simple', breed: '', eggColor: 'blanc', headcount: 50, arrivedOn: '2026-01-01', status: 'active' })
await store.recordProduction({ bandId: 'band-roux', date: today, trays: 3, looseEggs: 0, brokenEggs: 0 })
await store.recordProduction({ bandId: 'band-blanc', date: today, trays: 1, looseEggs: 5, brokenEggs: 0 })
const mv3 = await store.list('eggMovements')
check('bande roux stock 90 (couleur auto)', stockOf(mv3, 'band-roux', 'roux', bands) === 90)
check('bande blanc stock 35 (couleur auto)', stockOf(mv3, 'band-blanc', 'blanc', bands) === 35)
const entries2 = await store.list('productionEntries')
const bands2 = await store.list('bands')
const changes2 = await store.list('headcountChanges')
const avgAll = averageLayingRate(entries2, bands2, changes2, ept)
// (780+550+90+35) / (1800+1200+100+50) = 1455/3150 = 46,19 %
check('moyenne globale 46,2 %', avgAll !== null && Math.abs(avgAll - 46.19) < 0.05, `(${avgAll})`)

// ---------- Sortie de stock par couleur ----------
await store.update('eggMovements', '', {}) // no-op sanity
const mvt = await store.list('eggMovements')
const before = stockOf(mvt, 'band-mixte', 'roux', bands2)
await store.create('eggMovements', { id: crypto.randomUUID(), date: today, bandId: 'band-mixte', eggColor: 'roux', kind: 'don', eggs: -30, note: 'test' })
const mv4 = await store.list('eggMovements')
check('sortie roux -30', stockOf(mv4, 'band-mixte', 'roux', bands2) === before - 30)

// ---------- Incubation par couleur ----------
let incRefused = false
try {
  await store.startIncubation({ bandId: 'band-mixte', eggsSet: 10, startedOn: today, incubationDays: 21, note: '' })
} catch { incRefused = true }
check('incubation mixte sans couleur refusée', incRefused)
const inc = await store.startIncubation({ bandId: 'band-mixte', eggColor: 'blanc', eggsSet: 10, startedOn: today, incubationDays: 21, note: '' })
check('incubation blanc ok', inc.eggsSet === 10)
const mv5 = await store.list('eggMovements')
check('stock blanc après incubation 480', stockOf(mv5, 'band-mixte', 'blanc', bands2) === 480)

console.log(failures === 0 ? '\nTOUS LES TESTS SONT PASSÉS' : `\n${failures} ÉCHEC(S)`)
process.exit(failures === 0 ? 0 : 1)
