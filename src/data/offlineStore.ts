import type { SupabaseClient } from '@supabase/supabase-js'
import type { DataStore, SaleInput } from './store'
import type {
  CollectionName,
  Db,
  Expense,
  ExpenseRecurrence,
  Incubation,
  Payment,
  PaymentMethod,
  ProductionEntry,
  Sale,
  Settings,
} from './types'
import { LocalDataStore, emptyDb, type DbBackend } from './localStore'
import { IdbBackend } from './idb'
import { SyncEngine } from './syncEngine'
import { syncBus, type SyncStatus } from './syncState'
import { UUID_RE } from './supabaseStore'

const DEFAULT_SETTINGS: Settings = { eggsPerTray: 30, farmName: 'Ferme Avicole' }

/**
 * Champs camelCase contenant une référence uuid par collection.
 * Utilisé pour recâbler les identifiants après normalisation.
 */
const REF_FIELDS: Record<CollectionName, string[]> = {
  bands: [],
  productionEntries: ['bandId'],
  eggMovements: ['bandId', 'sourceId'],
  headcountChanges: ['bandId'],
  clients: [],
  sales: ['clientId'],
  saleLines: ['saleId', 'bandId'],
  payments: ['clientId'],
  paymentAllocations: ['paymentId', 'saleId'],
  expenseCategories: [],
  expenses: ['categoryId', 'bandId'],
  cashMovements: [],
  cashCounts: [],
  farmEvents: ['bandId'],
  priceChanges: ['bandId'],
  supplyItems: [],
  supplyMovements: ['itemId', 'bandId', 'expenseId'],
  reminders: [],
  incubations: ['bandId'],
}

const ALL_COLLECTIONS: CollectionName[] = [
  'bands',
  'productionEntries',
  'eggMovements',
  'clients',
  'sales',
  'saleLines',
  'payments',
  'paymentAllocations',
  'expenseCategories',
  'expenses',
  'cashMovements',
  'cashCounts',
  'farmEvents',
  'headcountChanges',
  'priceChanges',
  'supplyItems',
  'supplyMovements',
  'reminders',
  'incubations',
]

/**
 * Garantit que tous les ids locaux sont des uuid (obligatoire côté
 * Supabase). Les anciennes données importées depuis le mode local
 * peuvent contenir des ids « prod-… », « mv-… », « sale-… » : ils sont
 * remplacés et toutes les références internes recâblées.
 * Retourne true si la base a été modifiée.
 */
export function normalizeIds(db: Db): boolean {
  const map = new Map<string, string>()
  let changed = false

  for (const c of ALL_COLLECTIONS) {
    for (const item of db[c] as { id?: unknown }[]) {
      const id = item.id
      if (typeof id === 'string' && id !== '' && !UUID_RE.test(id)) {
        const nid = crypto.randomUUID()
        map.set(id, nid)
        item.id = nid
        changed = true
      }
    }
  }
  if (map.size === 0) return changed

  for (const c of ALL_COLLECTIONS) {
    for (const item of db[c] as unknown as Record<string, unknown>[]) {
      for (const field of REF_FIELDS[c]) {
        const v = item[field]
        if (typeof v !== 'string' || v === '' || UUID_RE.test(v)) continue
        const mapped = map.get(v)
        if (mapped) {
          item[field] = mapped
        } else {
          // Référence irrécupérable : null. Pour les colonnes nullables
          // c'est accepté ; pour les obligatoires la synchronisation
          // échouera avec un message explicite (ligne conservée).
          item[field] = null
        }
        changed = true
      }
    }
  }
  return changed
}

/**
 * DataStore hors-ligne : toute la logique métier tourne sur le store
 * local persisté en IndexedDB (instantané, sans réseau). Le SyncEngine
 * réplique ensuite les différences vers Supabase et rapatrie les
 * données des autres appareils.
 *
 * Toutes les méthodes d'écriture restent identiques à DataStore :
 * l'écran ne voit jamais la différence, en ligne comme hors ligne.
 */
export class OfflineDataStore implements DataStore {
  private readonly inner: LocalDataStore
  private readonly engine: SyncEngine
  private readonly backend: DbBackend

  private constructor(inner: LocalDataStore, engine: SyncEngine, backend: DbBackend) {
    this.inner = inner
    this.engine = engine
    this.backend = backend
  }

  static async open(sb: SupabaseClient): Promise<OfflineDataStore> {
    const backend = new IdbBackend()
    const inner = await LocalDataStore.open(emptyDb(DEFAULT_SETTINGS), backend)
    const store = new OfflineDataStore(inner, new SyncEngine(sb, inner), backend)
    await store.ensureUuidIds()
    await store.engine.init()
    return store
  }

  /** Normalise les ids si nécessaire (premier lancement, ancien import…). */
  private async ensureUuidIds(): Promise<void> {
    const db = await this.inner.dumpDb()
    if (normalizeIds(db)) {
      await this.inner.replaceAll(db)
      if (this.backend instanceof IdbBackend) await this.backend.flushNow()
    }
  }

  // ---------- État de synchronisation (UI) ----------

  syncNow(): Promise<void> {
    return this.engine.syncNow()
  }

  getSyncState(): SyncStatus {
    return syncBus.getState()
  }

  subscribeSync(callback: () => void): () => void {
    return syncBus.subscribe(callback)
  }

  // ---------- Helpers ----------

  /** Déclenché après chaque écriture locale : file de synchro + compteur. */
  private afterWrite(): void {
    this.engine.requestSync()
    this.engine.refreshPending()
  }

  // ---------- Lectures (délégation directe, hors-ligne) ----------

  get<K extends keyof Db>(key: K): Promise<Db[K]> {
    return this.inner.get(key)
  }

  list<C extends CollectionName>(collection: C): Promise<Db[C]> {
    return this.inner.list(collection)
  }

  exportBackup(): Promise<unknown> {
    return this.inner.exportBackup()
  }

  subscribe<C extends CollectionName>(
    collection: C,
    callback: (items: Db[C]) => void,
  ): () => void {
    return this.inner.subscribe(collection, callback)
  }

  subscribeSettings(callback: (settings: Db['settings']) => void): () => void {
    return this.inner.subscribeSettings(callback)
  }

  // ---------- Écritures (local d'abord, sync ensuite) ----------

  async set<K extends keyof Db>(key: K, value: Db[K]): Promise<void> {
    await this.inner.set(key, value)
    this.afterWrite()
  }

  async create<C extends CollectionName>(collection: C, item: Db[C][number]): Promise<void> {
    await this.inner.create(collection, item)
    this.afterWrite()
  }

  async update<C extends CollectionName>(
    collection: C,
    id: string,
    patch: Partial<Db[C][number]>,
  ): Promise<void> {
    await this.inner.update(collection, id, patch)
    this.afterWrite()
  }

  async remove<C extends CollectionName>(collection: C, id: string): Promise<void> {
    await this.inner.remove(collection, id)
    this.afterWrite()
  }

  async recordProduction(input: {
    bandId: string
    date: string
    eggColor?: import('./types').EggColor | null
    trays: number
    looseEggs: number
    brokenEggs: number
    entryId?: string
  }): Promise<ProductionEntry> {
    const r = await this.inner.recordProduction(input)
    this.afterWrite()
    return r
  }

  async createSale(
    input: SaleInput & {
      payment?: { amountFcfa: number; method: PaymentMethod; note: string } | null
    },
  ): Promise<Sale> {
    const r = await this.inner.createSale(input)
    this.afterWrite()
    return r
  }

  async updateSale(saleId: string, input: SaleInput): Promise<void> {
    await this.inner.updateSale(saleId, input)
    this.afterWrite()
  }

  async deleteSale(saleId: string): Promise<void> {
    await this.inner.deleteSale(saleId)
    this.afterWrite()
  }

  async receivePayment(input: {
    clientId: string
    amountFcfa: number
    date: string
    method: PaymentMethod
    note: string
  }): Promise<Payment> {
    const r = await this.inner.receivePayment(input)
    this.afterWrite()
    return r
  }

  async recordExpense(input: {
    date: string
    categoryId: string
    amountFcfa: number
    note: string
    bandId: string | null
    recurrence: ExpenseRecurrence
  }): Promise<Expense> {
    const r = await this.inner.recordExpense(input)
    this.afterWrite()
    return r
  }

  async postDueExpense(
    sourceId: string,
    input: { date: string; amountFcfa: number },
  ): Promise<Expense> {
    const r = await this.inner.postDueExpense(sourceId, input)
    this.afterWrite()
    return r
  }

  async recordSupplyEntry(input: {
    itemId: string
    qty: number
    date: string
    unitCost: number | null
    note: string
    expense?: { categoryId: string; amountFcfa: number; note: string } | null
  }): Promise<void> {
    await this.inner.recordSupplyEntry(input)
    this.afterWrite()
  }

  async recordSupplyExit(input: {
    itemId: string
    qty: number
    kind: 'sortie' | 'perte' | 'ajustement'
    date: string
    bandId: string | null
    note: string
  }): Promise<void> {
    await this.inner.recordSupplyExit(input)
    this.afterWrite()
  }

  async recordFabrication(input: {
    productItemId: string
    qty: number
    date: string
    lines: { itemId: string; qty: number }[]
    note: string
  }): Promise<void> {
    await this.inner.recordFabrication(input)
    this.afterWrite()
  }

  async startIncubation(input: {
    bandId: string
    eggColor?: import('./types').EggColor | null
    eggsSet: number
    startedOn: string
    incubationDays: number
    note: string
  }): Promise<Incubation> {
    const r = await this.inner.startIncubation(input)
    this.afterWrite()
    return r
  }

  async finishIncubation(
    incubationId: string,
    input: {
      fertileCount?: number | null
      hatchedCount?: number | null
      hatchOn?: string
      band?: { name: string } | null
      note?: string
    },
  ): Promise<void> {
    await this.inner.finishIncubation(incubationId, input)
    this.afterWrite()
  }

  async importBackup(data: unknown, onProgress?: (done: number, total: number) => void): Promise<void> {
    void onProgress // le store local importe en une seule passe
    await this.inner.importBackup(data)
    await this.ensureUuidIds()
    this.afterWrite()
  }

  async clear(): Promise<void> {
    await this.inner.clear()
    this.afterWrite()
  }
}
