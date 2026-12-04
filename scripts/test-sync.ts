/**
 * Test unitaire rapide (hors navigateur) : normalisation des ids et
 * empreintes canoniques utilisées par la synchronisation.
 *
 *   node_modules\.bin\esbuild scripts\test-sync.ts --bundle --platform=node --format=esm --outfile=scripts\.test-sync.mjs
 *   node scripts\.test-sync.mjs
 */
import { normalizeIds } from '../src/data/offlineStore'
import { rowFingerprint } from '../src/data/supabaseStore'
import { emptyDb } from '../src/data/localStore'
import type { Db } from '../src/data/types'

let failures = 0
function check(label: string, cond: boolean) {
  if (cond) console.log(`  ✅ ${label}`)
  else {
    failures++
    console.log(`  ❌ ${label}`)
  }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ---------- normalizeIds ----------
console.log('\n■ normalizeIds')
const db: Db = emptyDb({ eggsPerTray: 30, farmName: 'Test' })
db.bands.push({
  id: 'band-isa', name: 'ISA', breed: '', eggColor: 'blanc',
  headcount: 10, arrivedOn: '', status: 'active',
} as Db['bands'][number])
db.productionEntries.push({
  id: 'prod-band-isa-2026-01-01-ab12', bandId: 'band-isa', date: '2026-01-01',
  trays: 1, looseEggs: 0, brokenEggs: 0,
} as Db['productionEntries'][number])
db.eggMovements.push({
  id: 'mv-vente-abc-b1', bandId: 'band-isa', sourceId: 'prod-band-isa-2026-01-01-ab12',
  date: '2026-01-01', kind: 'vente', eggs: -30, note: '',
} as Db['eggMovements'][number])
db.sales.push({
  id: 'sale-001', date: '2026-01-01', clientId: 'client-inconnu', channel: 'ferme', note: '',
} as Db['sales'][number])
// ids déjà uuid : ne doivent pas bouger
const uuidBand = crypto.randomUUID()
db.clients.push({
  id: uuidBand, name: 'Client UUID', phone: null, type: 'particulier',
  settlement: 'enlevement', archived: false, note: '',
})

const changed = normalizeIds(db)
check('des ids ont été normalisés', changed === true)
check('id bande → uuid', UUID_RE.test(db.bands[0].id))
check('id production → uuid', UUID_RE.test(db.productionEntries[0].id))
check('id mouvement → uuid', UUID_RE.test(db.eggMovements[0].id))
check('id vente → uuid', UUID_RE.test(db.sales[0].id))
check('référence bandId recâblée', db.productionEntries[0].bandId === db.bands[0].id)
check('sourceId recâblé', db.eggMovements[0].sourceId === db.productionEntries[0].id)
check('bandId mouvement recâblé', db.eggMovements[0].bandId === db.bands[0].id)
check('clientId inconnu → null (colonne nullable)', db.sales[0].clientId === null)
check('id uuid existant inchangé', db.clients[0].id === uuidBand)
check('seconde passe = no-op', normalizeIds(db) === false)

// ---------- rowFingerprint ----------
console.log('\n■ rowFingerprint')
const a = { id: crypto.randomUUID(), name: 'Bande A', breed: '', eggColor: 'blanc', headcount: 5, arrivedOn: '', status: 'active', note: undefined }
const b = { arrivedOn: '', status: 'active', headcount: 5, eggColor: 'blanc', breed: '', name: 'Bande A', id: a.id, note: '' }
check('même ligne, clés dans l’ordre inverse + note undefined vs "" → même empreinte',
  rowFingerprint('bands', a) === rowFingerprint('bands', b))
const c = { ...b, headcount: 6 }
check('headcount différent → empreinte différente', rowFingerprint('bands', b) !== rowFingerprint('bands', c))

console.log(failures === 0 ? '\nTous les tests passent.' : `\n${failures} échec(s).`)
process.exit(failures === 0 ? 0 : 1)
