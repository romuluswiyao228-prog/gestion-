/**
 * Vérification du store Supabase contre le projet réel.
 *
 * Usage :
 *   1. Donnez les droits admin au compte (voir supabase/schema.sql § admin)
 *      et appliquez : alter table public.bands alter column arrived_on drop not null;
 *   2. node_modules\.bin\esbuild scripts\verify-store.ts --bundle --platform=node --format=esm --outfile=scripts\.verify-bundle.mjs
 *   3. $env:SUPABASE_EMAIL="..."; $env:SUPABASE_PASSWORD="..."; node scripts\.verify-bundle.mjs
 *
 * Chaque type est créé avec champs facultatifs vides PUIS remplis,
 * mis à jour et supprimé. Les lignes de test sont supprimées à la fin.
 */
import { createClient } from '@supabase/supabase-js'
import { SupabaseDataStore } from '../src/data/supabaseStore'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as readline from 'node:readline'

// ---------- Config ----------
function env(name: string): string | undefined {
  if (process.env[name]) return process.env[name]
  try {
    const envFile = readFileSync(resolve(__dirname, '../.env'), 'utf8')
    const line = envFile.split(/\r?\n/).find((l) => l.startsWith(`${name}=`))
    return line?.slice(name.length + 1).trim()
  } catch {
    return undefined
  }
}

const URL_ = env('VITE_SUPABASE_URL')
const KEY = env('VITE_SUPABASE_ANON_KEY')
if (!URL_ || !KEY) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquants (.env).')
  process.exit(1)
}

async function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((res) => rl.question(question, (a) => { rl.close(); res(a.trim()) }))
}

const email = process.env.SUPABASE_EMAIL ?? (await ask('E-mail du compte admin : '))
const password = process.env.SUPABASE_PASSWORD ?? (await ask('Mot de passe : '))

const sb = createClient(URL_, KEY)
const { error: authErr } = await sb.auth.signInWithPassword({ email, password })
if (authErr) {
  console.error('Connexion impossible :', authErr.message)
  process.exit(1)
}
const { data: isAdmin } = await sb.rpc('is_admin')
if (!isAdmin) {
  console.error('Ce compte n’est pas administrateur (profiles.role).')
  process.exit(1)
}

const store = new SupabaseDataStore(sb)
const today = new Date().toISOString().slice(0, 10)
const stamp = Date.now().toString(36)

let failures = 0
const ok = (label: string) => console.log(`  ✅ ${label}`)
const ko = (label: string, err: unknown) => {
  failures++
  console.log(`  ❌ ${label} — ${err instanceof Error ? err.message : String(err)}`)
}
async function check(label: string, fn: () => Promise<void>) {
  try { await fn(); ok(label) } catch (e) { ko(label, e) }
}
async function must<T>(p: Promise<T>): Promise<T> {
  const r = await p
  return r
}
function findById<T extends { id: string }>(items: T[], id: string): T | undefined {
  return items.find((i) => i.id === id)
}

// ---------- Suivi des lignes créées (nettoyage final) ----------
const created: Record<string, string[]> = {}
const track = (col: string, id: string) => { (created[col] ??= []).push(id) }

// ======================================================================
console.log('\n■ BANDES')
let bandMin = '', bandFull = ''
await check('bande minimale (facultatifs vides)', async () => {
  const b = {
    id: crypto.randomUUID(), name: `Test min ${stamp}`, breed: '', eggColor: 'blanc' as const,
    headcount: null, arrivedOn: '', status: 'active' as const, caliber: null, note: '',
  }
  await store.create('bands', b)
  bandMin = b.id; track('bands', b.id)
  const list = await store.list('bands')
  if (!findById(list, b.id)) throw new Error('absente après insert')
})
await check('bande complète', async () => {
  const b = {
    id: crypto.randomUUID(), name: `Test plein ${stamp}`, breed: 'ISA', eggColor: 'roux' as const,
    headcount: 24, arrivedOn: '2026-01-15', status: 'active' as const,
    caliber: 'gros' as const, note: 'bande de test',
  }
  await store.create('bands', b)
  bandFull = b.id; track('bands', b.id)
  const got = findById(await store.list('bands'), b.id)
  if (!got || got.arrivedOn !== '2026-01-15' || got.headcount !== 24) throw new Error('champs non relus')
})
await check('mise à jour bande', async () => {
  if (!bandMin) throw new Error('bande min absente')
  await store.update('bands', bandMin, { caliber: 'moyen', headcount: 10, note: 'modifiée' })
  const got = findById(await store.list('bands'), bandMin)
  if (!got || got.caliber !== 'moyen' || got.headcount !== 10) throw new Error('patch non appliqué')
})
// historique d'effectif
await check('historique effectif', async () => {
  if (!bandMin) throw new Error('bande min absente')
  const hc = { id: crypto.randomUUID(), bandId: bandMin, date: today, headcount: 10, reason: 'ajustement' as const, note: '' }
  await store.create('headcountChanges', hc)
  track('headcountChanges', hc.id)
  if (!findById(await store.list('headcountChanges'), hc.id)) throw new Error('absent')
})

// ======================================================================
console.log('\n■ CLIENTS')
let clientMin = '', clientFull = ''
await check('client minimal', async () => {
  const c = { id: crypto.randomUUID(), name: `Test cli ${stamp}`, phone: null, type: 'particulier' as const, settlement: 'enlevement' as const, archived: false, note: '' }
  await store.create('clients', c)
  clientMin = c.id; track('clients', c.id)
  if (!findById(await store.list('clients'), c.id)) throw new Error('absent')
})
await check('client complet + archive', async () => {
  const c = { id: crypto.randomUUID(), name: `Test revendeur ${stamp}`, phone: '+229 00 00 00', type: 'revendeur' as const, settlement: 'fin_mois' as const, archived: true, note: 'note' }
  await store.create('clients', c)
  clientFull = c.id; track('clients', c.id)
  await store.update('clients', c.id, { archived: false, settlement: 'fin_semaine' })
  const got = findById(await store.list('clients'), c.id)
  if (!got || got.settlement !== 'fin_semaine') throw new Error('update KO')
})

// ======================================================================
console.log('\n■ CATÉGORIES DE DÉPENSE')
let catMin = '', catFull = ''
await check('catégorie minimale', async () => {
  const c = { id: crypto.randomUUID(), name: `Test cat ${stamp}`, active: true, sortOrder: 0 }
  await store.create('expenseCategories', c)
  catMin = c.id; track('expenseCategories', c.id)
  if (!findById(await store.list('expenseCategories'), c.id)) throw new Error('absente')
})
await check('catégorie complète', async () => {
  const c = { id: crypto.randomUUID(), name: `Test alim ${stamp}`, active: false, sortOrder: 3 }
  await store.create('expenseCategories', c)
  catFull = c.id; track('expenseCategories', c.id)
  await store.update('expenseCategories', c.id, { sortOrder: 5, name: `Test alim2 ${stamp}` })
})

// ======================================================================
console.log('\n■ DÉPENSES')
let expMin = '', expFull = ''
await check('dépense minimale (RPC)', async () => {
  if (!catMin) throw new Error('catégorie absente')
  const e = await store.recordExpense({ date: today, categoryId: catMin, amountFcfa: 500, note: '', bandId: null, recurrence: 'aucune' })
  expMin = e.id; track('expenses', e.id)
  const got = findById(await store.list('expenses'), e.id)
  if (!got || got.nextDueOn !== null) throw new Error('nextDueOn devrait être null')
})
await check('dépense complète récurrente (RPC)', async () => {
  if (!catFull || !bandFull) throw new Error('prérequis absents')
  const e = await store.recordExpense({ date: today, categoryId: catFull, amountFcfa: 12000, note: 'test', bandId: bandFull, recurrence: 'mois' })
  expFull = e.id; track('expenses', e.id)
  const got = findById(await store.list('expenses'), e.id)
  if (!got || !got.nextDueOn) throw new Error('nextDueOn non calculé')
})
await check('modification dépense', async () => {
  if (!expMin) throw new Error('dépense absente')
  await store.update('expenses', expMin, { amountFcfa: 700, note: 'modif', nextDueOn: null })
  const got = findById(await store.list('expenses'), expMin)
  if (!got || got.amountFcfa !== 700) throw new Error('montant non modifié')
})

// ======================================================================
console.log('\n■ CAISSE')
let cmMin = '', cmFull = '', ccId = ''
await check('mouvement caisse minimal', async () => {
  const m = { id: crypto.randomUUID(), date: today, kind: 'autre_entree' as const, amountFcfa: 1000, note: '' }
  await store.create('cashMovements', m)
  cmMin = m.id; track('cashMovements', m.id)
  if (!findById(await store.list('cashMovements'), m.id)) throw new Error('absent')
})
await check('mouvement caisse complet + update', async () => {
  const m = { id: crypto.randomUUID(), date: today, kind: 'retrait' as const, amountFcfa: 2500, note: 'test' }
  await store.create('cashMovements', m)
  cmFull = m.id; track('cashMovements', m.id)
  await store.update('cashMovements', m.id, { amountFcfa: 2600, kind: 'autre_sortie' })
  const got = findById(await store.list('cashMovements'), m.id)
  if (!got || got.kind !== 'autre_sortie') throw new Error('update KO')
})
await check('comptage caisse', async () => {
  const c = { id: crypto.randomUUID(), date: today, countedFcfa: 50000, note: 'test' }
  await store.create('cashCounts', c)
  ccId = c.id; track('cashCounts', c.id)
  if (!findById(await store.list('cashCounts'), c.id)) throw new Error('absent')
})

// ======================================================================
console.log('\n■ PRODUCTION + MOUVEMENTS D’ŒUFS')
let prodId = ''
await check('saisie production (RPC)', async () => {
  if (!bandFull) throw new Error('bande absente')
  const e = await store.recordProduction({ bandId: bandFull, date: today, trays: 2, looseEggs: 5, brokenEggs: 1 })
  prodId = e.id; track('productionEntries', e.id)
  const mvs = (await store.list('eggMovements')).filter((m) => m.sourceId === e.id)
  if (mvs.length < 2) throw new Error(`mouvements auto manquants (${mvs.length})`)
  for (const m of mvs) track('eggMovements', m.id)
})
await check('mouvement œufs manuel + update + delete', async () => {
  if (!bandMin) throw new Error('bande absente')
  const m = { id: crypto.randomUUID(), date: today, bandId: bandMin, kind: 'don' as const, eggs: -3, note: 'test', sourceId: null }
  await store.create('eggMovements', m)
  track('eggMovements', m.id)
  await store.update('eggMovements', m.id, { eggs: -4, note: 'modif' })
  const got = findById(await store.list('eggMovements'), m.id)
  if (!got || got.eggs !== -4) throw new Error('update KO')
  await store.remove('eggMovements', m.id)
  const after = await store.list('eggMovements')
  if (findById(after, m.id)) throw new Error('suppression KO')
  // retire l'id du suivi (déjà supprimé)
  created.eggMovements = (created.eggMovements ?? []).filter((x) => x !== m.id)
})

// ======================================================================
console.log('\n■ STOCK (articles + mouvements)')
let itemMin = '', itemProd = ''
await check('article minimal', async () => {
  const i = { id: crypto.randomUUID(), name: `Test aliment ${stamp}`, category: 'aliment' as const, unit: 'kg', alertThreshold: null, expiryDate: null, note: '', active: true }
  await store.create('supplyItems', i)
  itemMin = i.id; track('supplyItems', i.id)
  if (!findById(await store.list('supplyItems'), i.id)) throw new Error('absent')
})
await check('article provende complet', async () => {
  const i = { id: crypto.randomUUID(), name: `Test provende ${stamp}`, category: 'provende' as const, unit: 'sac', alertThreshold: 5, expiryDate: '2027-06-01', note: 'test', active: true }
  await store.create('supplyItems', i)
  itemProd = i.id; track('supplyItems', i.id)
  await store.update('supplyItems', i.id, { alertThreshold: 10, active: false })
})
let entryMvCount = 0
await check('entrée stock (RPC, avec dépense)', async () => {
  if (!itemMin || !catMin) throw new Error('prérequis absents')
  await store.recordSupplyEntry({
    itemId: itemMin, qty: 10, date: today, unitCost: 500, note: 'achat test',
    expense: { categoryId: catMin, amountFcfa: 5000, note: 'Achat test' },
  })
  const mvs = (await store.list('supplyMovements')).filter((m) => m.itemId === itemMin && m.kind === 'entree')
  entryMvCount = mvs.length
  for (const m of mvs) track('supplyMovements', m.id)
  const exps = (await store.list('expenses')).filter((e) => e.note === 'Achat test')
  for (const e of exps) track('expenses', e.id)
  if (mvs.length === 0) throw new Error('mouvement absent')
})
await check('sortie stock (RPC)', async () => {
  if (!itemMin || !bandFull) throw new Error('prérequis absents')
  await store.recordSupplyExit({ itemId: itemMin, qty: 2, kind: 'sortie', date: today, bandId: bandFull, note: 'test' })
  const mvs = (await store.list('supplyMovements')).filter((m) => m.itemId === itemMin && m.qty === -2)
  for (const m of mvs) track('supplyMovements', m.id)
  if (mvs.length === 0) throw new Error('sortie absente')
})
await check('fabrication provende (RPC)', async () => {
  if (!itemProd || !itemMin) throw new Error('prérequis absents')
  await store.recordFabrication({ productItemId: itemProd, qty: 1, date: today, lines: [{ itemId: itemMin, qty: 1 }], note: 'test' })
  const mvs = await store.list('supplyMovements')
  const fab = mvs.filter((m) => m.itemId === itemProd && m.kind === 'fabrication_entree')
  for (const m of mvs.filter((m) => m.note === 'test' && (m.kind === 'fabrication_entree' || m.kind === 'fabrication_sortie'))) track('supplyMovements', m.id)
  if (fab.length === 0) throw new Error('fabrication absente')
})

// ======================================================================
console.log('\n■ VENTES + PAIEMENTS')
let saleMin = '', saleFull = '', sale2 = ''
await check('vente minimale (client de passage, sans paiement)', async () => {
  if (!bandFull) throw new Error('bande absente')
  const s = await store.createSale({
    date: today, clientId: null, channel: 'ferme', note: '',
    lines: [{ bandId: bandFull, trays: 1, looseEggs: 2, unitPriceFcfa: 1000 }],
    payment: null,
  })
  saleMin = s.id; track('sales', s.id)
  const lines = (await store.list('saleLines')).filter((l) => l.saleId === s.id)
  for (const l of lines) track('saleLines', l.id)
  if (lines.length === 0) throw new Error('lignes absentes')
})
await check('vente complète + paiement partiel', async () => {
  if (!bandFull || !clientFull) throw new Error('prérequis absents')
  const s = await store.createSale({
    date: today, clientId: clientFull, channel: 'boutique', note: 'test',
    lines: [{ bandId: bandFull, trays: 1, looseEggs: 0, unitPriceFcfa: 1500 }],
    payment: { amountFcfa: 500, method: 'especes', note: '' },
  })
  saleFull = s.id; track('sales', s.id)
  for (const l of (await store.list('saleLines')).filter((x) => x.saleId === s.id)) track('saleLines', l.id)
  for (const p of (await store.list('payments')).filter((x) => x.clientId === clientFull)) track('payments', p.id)
  for (const a of (await store.list('paymentAllocations')).filter((x) => x.saleId === s.id)) track('paymentAllocations', a.id)
  const pays = await store.list('payments')
  if (!pays.some((p) => p.clientId === clientFull)) throw new Error('paiement absent')
})
await check('modification vente', async () => {
  if (!saleMin || !bandFull) throw new Error('prérequis absents')
  await store.updateSale(saleMin, {
    date: today, clientId: clientMin || null, channel: 'boutique', note: 'modif',
    lines: [{ bandId: bandFull, trays: 2, looseEggs: 0, unitPriceFcfa: 1200 }],
  })
  const lines = (await store.list('saleLines')).filter((l) => l.saleId === saleMin)
  if (lines.length !== 1 || lines[0].trays !== 2) throw new Error('lignes non remplacées')
})
await check('encaissement client (RPC)', async () => {
  if (!clientFull || !saleFull) throw new Error('prérequis absents')
  const p = await store.receivePayment({ clientId: clientFull, amountFcfa: 800, date: today, method: 'mobile', note: 'test' })
  track('payments', p.id)
  const allocs = (await store.list('paymentAllocations')).filter((a) => a.paymentId === p.id)
  for (const a of allocs) track('paymentAllocations', a.id)
  if (allocs.length === 0) throw new Error('répartition absente')
})
await check('suppression vente', async () => {
  if (!saleMin) throw new Error('vente absente')
  await store.deleteSale(saleMin)
  if (findById(await store.list('sales'), saleMin)) throw new Error('vente toujours là')
  created.sales = (created.sales ?? []).filter((x) => x !== saleMin)
  created.saleLines = (created.saleLines ?? []).filter((x) => !((x as unknown) && false))
})

// ======================================================================
console.log('\n■ PRIX')
let priceId = ''
await check('prix complet + update', async () => {
  if (!bandFull) throw new Error('bande absente')
  const p = { id: crypto.randomUUID(), bandId: bandFull, channel: 'ferme' as const, priceFcfa: 300, effectiveFrom: today, note: 'test' }
  await store.create('priceChanges', p)
  priceId = p.id; track('priceChanges', p.id)
  await store.update('priceChanges', p.id, { priceFcfa: 350, channel: 'boutique' })
  const got = findById(await store.list('priceChanges'), p.id)
  if (!got || got.priceFcfa !== 350) throw new Error('update KO')
})

// ======================================================================
console.log('\n■ RAPPELS')
let remMin = '', remFull = ''
await check('rappel minimal', async () => {
  const r = { id: crypto.randomUUID(), title: `Test rappel ${stamp}`, dueOn: today, done: false, note: '', recurrence: 'aucune' as const }
  await store.create('reminders', r)
  remMin = r.id; track('reminders', r.id)
  if (!findById(await store.list('reminders'), r.id)) throw new Error('absent')
})
await check('rappel complet + update', async () => {
  const r = { id: crypto.randomUUID(), title: `Test rappel2 ${stamp}`, dueOn: today, done: true, note: 'note', recurrence: 'semaine' as const }
  await store.create('reminders', r)
  remFull = r.id; track('reminders', r.id)
  await store.update('reminders', r.id, { done: false, recurrence: 'mois' })
})

// ======================================================================
console.log('\n■ ÉVÉNEMENTS')
let evMin = '', evFull = ''
await check('événement minimal', async () => {
  const e = { id: crypto.randomUUID(), date: today, bandId: null, title: `Test evt ${stamp}`, note: '' }
  await store.create('farmEvents', e)
  evMin = e.id; track('farmEvents', e.id)
  if (!findById(await store.list('farmEvents'), e.id)) throw new Error('absent')
})
await check('événement complet + update', async () => {
  if (!bandFull) throw new Error('bande absente')
  const e = { id: crypto.randomUUID(), date: today, bandId: bandFull, title: `Test evt2 ${stamp}`, note: 'note' }
  await store.create('farmEvents', e)
  evFull = e.id; track('farmEvents', e.id)
  await store.update('farmEvents', e.id, { title: `Test evt2b ${stamp}`, bandId: null })
})

// ======================================================================
console.log('\n■ INCUBATION')
let incId = ''
await check('incubation start + finish (RPC)', async () => {
  if (!bandFull) throw new Error('bande absente')
  const inc = await store.startIncubation({ bandId: bandFull, eggsSet: 3, startedOn: today, incubationDays: 21, note: 'test' })
  incId = inc.id; track('incubations', inc.id)
  await store.finishIncubation(inc.id, { fertileCount: 2, hatchedCount: 2, hatchOn: today, band: { name: `Test poussins ${stamp}` }, note: 'test' })
  const got = findById(await store.list('incubations'), inc.id)
  if (!got || got.status !== 'terminee') throw new Error('statut non terminé')
  const poussins = (await store.list('bands')).find((b) => b.name === `Test poussins ${stamp}`)
  if (poussins) track('bands', poussins.id)
})

// ======================================================================
console.log('\n■ NETTOYAGE')
// Ordre enfants → parents.
const cleanupOrder: [string, (id: string) => Promise<void>][] = [
  ['paymentAllocations', (id) => store.remove('paymentAllocations', id)],
  ['saleLines', (id) => store.remove('saleLines', id)],
  ['supplyMovements', (id) => store.remove('supplyMovements', id)],
  ['eggMovements', (id) => store.remove('eggMovements', id)],
  ['payments', (id) => store.remove('payments', id)],
  ['sales', (id) => store.remove('sales', id)],
  ['productionEntries', (id) => store.remove('productionEntries', id)],
  ['headcountChanges', (id) => store.remove('headcountChanges', id)],
  ['priceChanges', (id) => store.remove('priceChanges', id)],
  ['farmEvents', (id) => store.remove('farmEvents', id)],
  ['expenses', (id) => store.remove('expenses', id)],
  ['expenseCategories', (id) => store.remove('expenseCategories', id)],
  ['cashMovements', (id) => store.remove('cashMovements', id)],
  ['cashCounts', (id) => store.remove('cashCounts', id)],
  ['reminders', (id) => store.remove('reminders', id)],
  ['incubations', (id) => store.remove('incubations', id)],
  ['supplyItems', (id) => store.remove('supplyItems', id)],
  ['clients', (id) => store.remove('clients', id)],
  ['bands', (id) => store.remove('bands', id)],
]
for (const [col, del] of cleanupOrder) {
  for (const id of created[col] ?? []) {
    try { await del(id) } catch (e) { console.log(`  ⚠️ suppression ${col}/${id} : ${e instanceof Error ? e.message : e}`) }
  }
}

console.log(failures === 0 ? '\n✅ TOUS LES TESTS SONT PASSÉS' : `\n⚠️ ${failures} échec(s) — voir ci-dessus`)
process.exit(failures === 0 ? 0 : 1)
