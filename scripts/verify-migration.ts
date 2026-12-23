/** Vérifie la migration v3 → v4 : eggColor déduit de la bande. */
import { LocalDataStore, emptyDb, type DbBackend } from '../src/data/localStore'
import { stockOf } from '../src/lib/calc'

const db = emptyDb({ eggsPerTray: 30, farmName: 'Mig' })
db.bands.push(
  { id: 'b1', name: 'Roux', breed: '', eggColor: 'roux', headcount: 100, arrivedOn: '2026-01-01', status: 'active' },
  { id: 'b2', name: 'Blanc', breed: '', eggColor: 'blanc', headcount: 50, arrivedOn: '2026-01-01', status: 'active' },
)
// Données « v3 » : aucun champ eggColor.
db.productionEntries.push({ id: 'p1', date: '2026-02-01', bandId: 'b1', trays: 2, looseEggs: 0, brokenEggs: 0 } as never)
db.eggMovements.push({ id: 'm1', date: '2026-02-01', bandId: 'b2', kind: 'ponte', eggs: 40, note: '' } as never)
db.sales.push({ id: 's1', date: '2026-02-01', clientId: null, channel: 'ferme', note: '' } as never)
db.saleLines.push({ id: 'l1', saleId: 's1', bandId: 'b1', trays: 1, looseEggs: 0, unitPriceFcfa: 100 } as never)
db.priceChanges.push({ id: 'c1', bandId: 'b2', channel: 'ferme', priceFcfa: 200, effectiveFrom: '2026-01-01', note: '' } as never)

const raw = JSON.stringify(db)
const backend: DbBackend = {
  async load() { return { raw, version: 3 } },
  save() {},
  setVersion() {},
}
const store = await LocalDataStore.open(emptyDb({ eggsPerTray: 30, farmName: 'Mig' }), backend)

const entries = await store.list('productionEntries')
const mvs = await store.list('eggMovements')
const lines = await store.list('saleLines')
const pcs = await store.list('priceChanges')
const bands = await store.list('bands')

let fail = 0
const ck = (l: string, c: boolean, x = '') => { console.log(`${c ? 'OK ' : 'KO '}${l} ${x}`); if (!c) fail++ }
ck('entrée colorée roux', entries[0].eggColor === 'roux', JSON.stringify(entries[0]))
ck('mouvement coloré blanc', mvs[0].eggColor === 'blanc', JSON.stringify(mvs[0]))
ck('ligne vente colorée roux', lines[0].eggColor === 'roux')
ck('prix coloré blanc', pcs[0].eggColor === 'blanc')
ck('stock blanc 40', stockOf(mvs, 'b2', 'blanc', bands) === 40)
ck('bandes inchangées', bands.length === 2 && bands[0].eggColor === 'roux' && bands[1].eggColor === 'blanc')

console.log(fail === 0 ? 'MIGRATION OK' : `${fail} ÉCHEC(S)`)
process.exit(fail ? 1 : 0)
