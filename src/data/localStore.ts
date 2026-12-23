import type { DataStore, SaleInput, SaleLineInput } from './store'
import type {
  CollectionName,
  Db,
  EggColor,
  EggMovement,
  Payment,
  PaymentAllocation,
  Expense,
  ProductionEntry,
  Sale,
  SaleLine,
  SupplyMovement,
  Incubation,
  Band,
} from './types'
import {
  allocatePayment,
  bandLotColor,
  clientBalance,
  nextDueDate,
  stockByBand,
  stockOf,
  unpaidSalesForClient,
} from '../lib/calc'
import { EGG_COLOR_LABEL } from '../lib/labels'
import { addDays } from '../lib/dates'

const STORAGE_KEY = 'farm-manager:db:v1'
const VERSION_KEY = 'farm-manager:db:version'
export const DB_VERSION = 4

/**
 * Backend de persistance du store local : charge et écrit l'état complet
 * de la base (JSON sérialisé) ainsi que le numéro de version.
 * - localStorageBackend : historique, mode « local » ;
 * - IdbBackend (idb.ts) : IndexedDB, mode hors-ligne/synchronisé.
 */
export interface DbBackend {
  /** Données brutes + version, ou null si rien n'est stocké. */
  load(): Promise<{ raw: string | null; version: number }>
  /** Écrit la base sérialisée (peut être asynchrone et bufferisé). */
  save(raw: string): void
  /** Enregistre le numéro de version de schéma. */
  setVersion(version: number): void
  /** Notifie quand un autre onglet/contexte a modifié les données. */
  onChange?(callback: () => void): void
}

/** Backend localStorage (comportement historique). */
export function localStorageBackend(): DbBackend {
  return {
    async load() {
      return {
        raw: window.localStorage.getItem(STORAGE_KEY),
        version: Number(window.localStorage.getItem(VERSION_KEY) ?? '0'),
      }
    },
    save(raw) {
      window.localStorage.setItem(STORAGE_KEY, raw)
    },
    setVersion(version) {
      window.localStorage.setItem(VERSION_KEY, String(version))
    },
    onChange(callback) {
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) callback()
      })
    },
  }
}

type CollectionCallback = (items: never[]) => void

/** Identifiants des données de démonstration de l'ancienne version. */
const DEMO_ID_PREFIXES = [
  'band-isa',
  'band-leghorn',
  'prod-band-',
  'sale-',
  'line-',
  'pay-',
  'exp-',
  'cash-',
  'evt-',
  'client-',
  'cat-',
]

function isDemoItem(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false
  const rec = item as { id?: string; note?: string }
  if (rec.note === 'Démo') return true
  if (rec.id && DEMO_ID_PREFIXES.some((p) => rec.id!.startsWith(p))) return true
  return false
}

const COLLECTION_KEYS: CollectionName[] = [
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
 * Migration v1 → v2 : les données de démonstration de la première version
 * (marquées « Démo » ou identifiants de seed) sont supprimées ; seules les
 * données saisies par l'utilisateur sont conservées.
 */
function migrate(db: Db, version: number): Db {
  const migrated = { ...db }
  for (const key of COLLECTION_KEYS) {
    const arr = migrated[key] as unknown[]
    if (Array.isArray(arr)) {
      migrated[key] = arr.filter((item) => !isDemoItem(item)) as never
    }
  }
  migrated.seededAt = null
  if (version < 3) {
    // v2 → v3 : les encaissements sont désormais par client avec
    // répartitions ; les anciens paiements liés à une vente sont abandonnés.
    migrated.payments = (migrated.payments as Payment[]).filter(
      (p) => typeof (p as { clientId?: unknown }).clientId === 'string',
    )
    migrated.paymentAllocations = []
  }
  if (version < 4) {
    // v3 → v4 : chaque saisie, mouvement, ligne de vente et changement de
    // prix reçoit la couleur de lot de sa bande. Rien n'est supprimé.
    const bandColor = new Map<string, EggColor | null>()
    for (const b of migrated.bands as Band[]) {
      bandColor.set(b.id, bandLotColor(b))
    }
    const colorOf = (bandId: string): EggColor | undefined =>
      bandColor.get(bandId) ?? undefined
    for (const e of migrated.productionEntries as ProductionEntry[]) {
      e.eggColor = e.eggColor ?? colorOf(e.bandId)
    }
    for (const m of migrated.eggMovements as EggMovement[]) {
      m.eggColor = m.eggColor ?? colorOf(m.bandId)
    }
    for (const l of migrated.saleLines as SaleLine[]) {
      l.eggColor = l.eggColor ?? colorOf(l.bandId)
    }
    for (const p of migrated.priceChanges) {
      p.eggColor = p.eggColor ?? colorOf(p.bandId)
    }
  }
  return migrated
}

/**
 * Implémentation locale du DataStore, persistée dans localStorage.
 * Repli en mémoire si localStorage est indisponible (navigation privée,
 * quota dépassé, etc.). Les abonnements simulent les mises à jour en
 * direct qui seront fournies par Supabase Realtime plus tard.
 */
export class LocalDataStore implements DataStore {
  private db: Db
  private listeners = new Map<CollectionName | 'settings', Set<CollectionCallback>>()
  private memoryOnly = false
  private backend: DbBackend

  private constructor(db: Db, memoryOnly: boolean, backend: DbBackend) {
    this.db = db
    this.memoryOnly = memoryOnly
    this.backend = backend
  }

  static async open(initial: Db, backend: DbBackend = localStorageBackend()): Promise<LocalDataStore> {
    let memoryOnly = false
    let db = initial
    try {
      const stored = await backend.load()
      const version = stored.version
      if (stored.raw) {
        db = { ...initial, ...(JSON.parse(stored.raw) as Partial<Db>) }
        if (version < DB_VERSION) {
          db = migrate(db, version)
          backend.save(JSON.stringify(db))
        }
      } else {
        backend.save(JSON.stringify(db))
      }
      if (version < DB_VERSION) {
        backend.setVersion(DB_VERSION)
      }
    } catch {
      memoryOnly = true
    }
    const store = new LocalDataStore(db, memoryOnly, backend)
    store.attachStorageSync()
    return store
  }

  /**
   * Synchronisation entre onglets/contextes : un autre onglet qui écrit
   * déclenche le callback du backend (« storage » ou BroadcastChannel) ;
   * on recharge la base et on notifie tous les abonnés.
   */
  private attachStorageSync(): void {
    if (this.memoryOnly) return
    this.backend.onChange?.(() => {
      void this.backend
        .load()
        .then(({ raw }) => {
          if (!raw) return
          const incoming = JSON.parse(raw) as Partial<Db>
          this.db = { ...this.db, ...incoming }
          for (const key of this.listeners.keys()) this.notify(key)
        })
        .catch(() => {
          // données illisibles : on ignore
        })
    })
  }

  private notify<C extends CollectionName | 'settings'>(key: C): void {
    const set = this.listeners.get(key as CollectionName | 'settings')
    if (!set) return
    const value = key === 'settings' ? this.db.settings : this.db[key as CollectionName]
    const snapshot = structuredClone(value)
    for (const cb of set) cb(snapshot as never[])
  }

  private save(): void {
    if (this.memoryOnly) return
    try {
      this.backend.save(JSON.stringify(this.db))
    } catch {
      this.memoryOnly = true
    }
  }

  /** Instantané complet de la base (pour la synchronisation). */
  async dumpDb(): Promise<Db> {
    return structuredClone(this.db)
  }

  /**
   * Remplace des collections entières (fusion distant → local) puis
   * notifie les abonnés des collections modifiées. Une seule écriture.
   */
  async replaceCollections(patch: Partial<Record<CollectionName, unknown[]>>): Promise<void> {
    const changed: (CollectionName | 'settings')[] = []
    for (const [key, items] of Object.entries(patch) as [CollectionName, unknown[]][]) {
      ;(this.db[key] as unknown[]) = items
      changed.push(key)
    }
    if (changed.length === 0) return
    this.save()
    for (const key of changed) this.notify(key)
  }

  /** Remplace toute la base (utilisé par la synchronisation et les imports). */
  async replaceAll(db: Db): Promise<void> {
    this.db = db
    this.save()
    for (const key of this.listeners.keys()) this.notify(key)
  }

  async get<K extends keyof Db>(key: K): Promise<Db[K]> {
    return structuredClone(this.db[key])
  }

  async set<K extends keyof Db>(key: K, value: Db[K]): Promise<void> {
    this.db[key] = value as Db[typeof key]
    this.save()
    if (key === 'settings') this.notify('settings')
  }

  async list<C extends CollectionName>(collection: C): Promise<Db[C]> {
    return structuredClone(this.db[collection])
  }

  async create<C extends CollectionName>(collection: C, item: Db[C][number]): Promise<void> {
    const arr = this.db[collection] as unknown[]
    arr.push(item)
    this.save()
    this.notify(collection)
  }

  async update<C extends CollectionName>(
    collection: C,
    id: string,
    patch: Partial<Db[C][number]>,
  ): Promise<void> {
    const arr = this.db[collection] as { id?: string }[]
    const idx = arr.findIndex((i) => i.id === id)
    if (idx === -1) return
    arr[idx] = { ...arr[idx], ...patch }
    this.save()
    this.notify(collection)
  }

  async remove<C extends CollectionName>(collection: C, id: string): Promise<void> {
    const arr = this.db[collection] as { id?: string }[]
    const idx = arr.findIndex((i) => i.id === id)
    if (idx === -1) return
    arr.splice(idx, 1)
    this.save()
    this.notify(collection)
  }

  /**
   * Enregistre une saisie de production pour une bande à une date.
   * Sans `entryId`, une nouvelle saisie est toujours ajoutée : plusieurs
   * saisies par jour et par bande s'additionnent. Avec `entryId`, la
   * saisie existante est modifiée. Un seul appel = une seule notification
   * par collection touchée.
   */
  /**
   * Couleur de lot effective : la couleur demandée si fournie, sinon la
   * couleur de la bande. Pour une bande mixte, une couleur est exigée.
   */
  private lotColor(bandId: string, requested?: EggColor | null, fallback?: EggColor | null): EggColor | null {
    const band = this.db.bands.find((b) => b.id === bandId)
    const color = requested ?? fallback ?? bandLotColor(band)
    if (band?.eggColor === 'mixte' && (color !== 'roux' && color !== 'blanc')) {
      throw new Error('Choisissez la couleur des œufs : cette bande est mixte (roux et blanc).')
    }
    return color === 'roux' || color === 'blanc' ? color : null
  }

  async recordProduction(input: {
    bandId: string
    date: string
    eggColor?: EggColor | null
    trays: number
    looseEggs: number
    brokenEggs: number
    entryId?: string
  }): Promise<ProductionEntry> {
    const existing = input.entryId
      ? this.db.productionEntries.find((e) => e.id === input.entryId)
      : undefined
    if (input.entryId && !existing) throw new Error('Saisie de production introuvable')

    const color = this.lotColor(input.bandId, input.eggColor, existing?.eggColor ?? null)

    let entry: ProductionEntry
    if (existing) {
      entry = {
        id: existing.id,
        bandId: input.bandId,
        date: input.date,
        eggColor: color,
        trays: input.trays,
        looseEggs: input.looseEggs,
        brokenEggs: input.brokenEggs,
      }
      const arr = this.db.productionEntries as ProductionEntry[]
      const idx = arr.findIndex((e) => e.id === entry.id)
      arr[idx] = entry
    } else {
      entry = {
        id: crypto.randomUUID(),
        bandId: input.bandId,
        date: input.date,
        eggColor: color,
        trays: input.trays,
        looseEggs: input.looseEggs,
        brokenEggs: input.brokenEggs,
      }
      this.db.productionEntries.push(entry)
    }

    // Recrée les mouvements liés à cette saisie (ponte + casse)
    const sains = input.trays * this.db.settings.eggsPerTray + input.looseEggs
    const total = sains + input.brokenEggs
    this.db.eggMovements = this.db.eggMovements.filter(
      (m) => !(m.sourceId === entry.id && (m.kind === 'ponte' || m.kind === 'casse')),
    )
    const movements: EggMovement[] = []
    if (total > 0) {
      movements.push({
        id: crypto.randomUUID(),
        date: input.date,
        bandId: input.bandId,
        eggColor: color,
        kind: 'ponte',
        eggs: total,
        note: 'Production',
        sourceId: entry.id,
      })
    }
    if (input.brokenEggs > 0) {
      movements.push({
        id: crypto.randomUUID(),
        date: input.date,
        bandId: input.bandId,
        eggColor: color,
        kind: 'casse',
        eggs: -input.brokenEggs,
        note: 'Œufs cassés',
        sourceId: entry.id,
      })
    }
    this.db.eggMovements.push(...movements)

    this.save()
    this.notify('productionEntries')
    this.notify('eggMovements')
    return structuredClone(entry)
  }

  // ==================== Ventes & encaissements ====================

  private saleLinesTotal(input: SaleLineInput[]): number {
    return input.reduce(
      (acc, l) => acc + l.unitPriceFcfa * l.trays + Math.round((l.unitPriceFcfa * l.looseEggs) / this.db.settings.eggsPerTray),
      0,
    )
  }

  /** Résout la couleur de lot de chaque ligne (bande mixte : exigée). */
  private resolveSaleLines(lines: SaleLineInput[]): SaleLineInput[] {
    return lines.map((l) => ({ ...l, eggColor: this.lotColor(l.bandId, l.eggColor) }))
  }

  /** Mouvements d'œufs « vente » pour les lignes d'une vente. */
  private saleMovements(saleId: string, date: string, lines: SaleLineInput[]): EggMovement[] {
    const ept = this.db.settings.eggsPerTray
    return lines
      .filter((l) => l.trays * ept + l.looseEggs > 0)
      .map((l) => ({
        id: crypto.randomUUID(),
        date,
        bandId: l.bandId,
        eggColor: l.eggColor ?? null,
        kind: 'vente' as const,
        eggs: -(l.trays * ept + l.looseEggs),
        note: 'Vente',
        sourceId: saleId,
      }))
  }

  /** Supprime les répartitions d'une vente et les paiements orphelins. */
  private dropAllocationsForSale(saleId: string): void {
    this.db.paymentAllocations = this.db.paymentAllocations.filter((a) => a.saleId !== saleId)
    const used = new Set(this.db.paymentAllocations.map((a) => a.paymentId))
    this.db.payments = this.db.payments.filter((p) => used.has(p.id))
  }

  async createSale(
    input: SaleInput & {
      payment?: { amountFcfa: number; method: import('./types').PaymentMethod; note: string } | null
    },
  ): Promise<Sale> {
    const lines = this.resolveSaleLines(input.lines)
    const sale: Sale = {
      id: crypto.randomUUID(),
      date: input.date,
      clientId: input.clientId,
      channel: input.channel,
      note: input.note,
    }
    const saleLines: SaleLine[] = lines.map((l) => ({
      id: crypto.randomUUID(),
      saleId: sale.id,
      bandId: l.bandId,
      eggColor: l.eggColor ?? null,
      trays: l.trays,
      looseEggs: l.looseEggs,
      unitPriceFcfa: l.unitPriceFcfa,
    }))
    this.db.sales.push(sale)
    this.db.saleLines.push(...saleLines)
    this.db.eggMovements.push(...this.saleMovements(sale.id, sale.date, lines))

    const pay = input.payment
    if (pay && pay.amountFcfa > 0) {
      const total = this.saleLinesTotal(lines)
      const payment: Payment = {
        id: crypto.randomUUID(),
        clientId: input.clientId ?? '',
        date: sale.date,
        amountFcfa: pay.amountFcfa,
        method: pay.method,
        note: pay.note,
      }
      this.db.payments.push(payment)
      const alloc: PaymentAllocation = {
        id: crypto.randomUUID(),
        paymentId: payment.id,
        saleId: sale.id,
        amountFcfa: Math.min(pay.amountFcfa, total),
      }
      this.db.paymentAllocations.push(alloc)
    }

    this.save()
    this.notify('sales')
    this.notify('saleLines')
    this.notify('eggMovements')
    this.notify('payments')
    this.notify('paymentAllocations')
    return structuredClone(sale)
  }

  async updateSale(saleId: string, input: SaleInput): Promise<void> {
    const sale = this.db.sales.find((s) => s.id === saleId)
    if (!sale) return
    Object.assign(sale, {
      date: input.date,
      clientId: input.clientId,
      channel: input.channel,
      note: input.note,
    })
    const lines = this.resolveSaleLines(input.lines)
    this.db.saleLines = this.db.saleLines.filter((l) => l.saleId !== saleId)
    this.db.saleLines.push(
      ...lines.map((l: SaleLineInput) => ({
        id: crypto.randomUUID(),
        saleId,
        bandId: l.bandId,
        eggColor: l.eggColor ?? null,
        trays: l.trays,
        looseEggs: l.looseEggs,
        unitPriceFcfa: l.unitPriceFcfa,
      })),
    )
    this.db.eggMovements = this.db.eggMovements.filter(
      (m) => !(m.sourceId === saleId && m.kind === 'vente'),
    )
    this.db.eggMovements.push(...this.saleMovements(saleId, sale.date, lines))
    this.dropAllocationsForSale(saleId)

    this.save()
    this.notify('sales')
    this.notify('saleLines')
    this.notify('eggMovements')
    this.notify('payments')
    this.notify('paymentAllocations')
  }

  async deleteSale(saleId: string): Promise<void> {
    this.db.sales = this.db.sales.filter((s) => s.id !== saleId)
    this.db.saleLines = this.db.saleLines.filter((l) => l.saleId !== saleId)
    this.db.eggMovements = this.db.eggMovements.filter(
      (m) => !(m.sourceId === saleId && m.kind === 'vente'),
    )
    this.dropAllocationsForSale(saleId)

    this.save()
    this.notify('sales')
    this.notify('saleLines')
    this.notify('eggMovements')
    this.notify('payments')
    this.notify('paymentAllocations')
  }

  async receivePayment(input: {
    clientId: string
    amountFcfa: number
    date: string
    method: import('./types').PaymentMethod
    note: string
  }): Promise<Payment> {
    const client = this.db.clients.find((c) => c.id === input.clientId)
    if (!client) throw new Error('Client introuvable')
    const ept = this.db.settings.eggsPerTray
    const balance = clientBalance(
      input.clientId,
      this.db.sales,
      this.db.saleLines,
      this.db.paymentAllocations,
      ept,
    )
    if (input.amountFcfa <= 0 || input.amountFcfa > balance.remaining) {
      throw new Error('Montant supérieur au solde du client')
    }
    const unpaid = unpaidSalesForClient(
      client,
      this.db.sales,
      this.db.saleLines,
      this.db.paymentAllocations,
      ept,
    ).map((u) => ({ id: u.sale.id, date: u.sale.date, remaining: u.amounts.remaining }))
    const parts = allocatePayment(unpaid, input.amountFcfa)

    const payment: Payment = {
      id: crypto.randomUUID(),
      clientId: input.clientId,
      date: input.date,
      amountFcfa: input.amountFcfa,
      method: input.method,
      note: input.note,
    }
    this.db.payments.push(payment)
    for (const p of parts) {
      this.db.paymentAllocations.push({
        id: crypto.randomUUID(),
        paymentId: payment.id,
        saleId: p.saleId,
        amountFcfa: p.amountFcfa,
      })
    }

    this.save()
    this.notify('payments')
    this.notify('paymentAllocations')
    return structuredClone(payment)
  }

  async recordExpense(input: {
    date: string
    categoryId: string
    amountFcfa: number
    note: string
    bandId: string | null
    recurrence: import('./types').ExpenseRecurrence
  }): Promise<Expense> {
    const expense: Expense = {
      id: crypto.randomUUID(),
      ...input,
      nextDueOn: nextDueDate(input.date, input.recurrence),
    }
    this.db.expenses.push(expense)
    this.save()
    this.notify('expenses')
    return structuredClone(expense)
  }

  async postDueExpense(
    sourceId: string,
    input: { date: string; amountFcfa: number },
  ): Promise<Expense> {
    const src = this.db.expenses.find((e) => e.id === sourceId)
    if (!src || !src.nextDueOn) throw new Error('Échéance introuvable')
    const expense: Expense = {
      id: crypto.randomUUID(),
      date: input.date,
      categoryId: src.categoryId,
      amountFcfa: input.amountFcfa,
      note: src.note,
      bandId: src.bandId,
      recurrence: src.recurrence,
      nextDueOn: null,
    }
    src.nextDueOn = nextDueDate(src.nextDueOn, src.recurrence)
    this.db.expenses.push(expense)
    this.save()
    this.notify('expenses')
    return structuredClone(expense)
  }

  // ==================== Approvisionnements ====================

  private supplyStockOf(itemId: string): number {
    return this.db.supplyMovements
      .filter((m) => m.itemId === itemId)
      .reduce((a, m) => a + m.qty, 0)
  }

  async recordSupplyEntry(input: {
    itemId: string
    qty: number
    date: string
    unitCost: number | null
    note: string
    expense?: { categoryId: string; amountFcfa: number; note: string } | null
  }): Promise<void> {
    if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error('Quantité invalide')
    if (!this.db.supplyItems.some((i) => i.id === input.itemId)) throw new Error('Article introuvable')

    let expenseId: string | null = null
    if (input.expense) {
      const amount = Math.round(input.expense.amountFcfa)
      if (!Number.isInteger(amount) || amount <= 0) throw new Error('Montant de dépense invalide')
      const exp: Expense = {
        id: crypto.randomUUID(),
        date: input.date,
        categoryId: input.expense.categoryId,
        amountFcfa: amount,
        note: input.expense.note,
        bandId: null,
        recurrence: 'aucune',
        nextDueOn: null,
      }
      this.db.expenses.push(exp)
      expenseId = exp.id
    }

    const mv: SupplyMovement = {
      id: crypto.randomUUID(),
      itemId: input.itemId,
      date: input.date,
      qty: input.qty,
      kind: 'entree',
      unitCost: input.unitCost,
      bandId: null,
      expenseId,
      note: input.note,
    }
    this.db.supplyMovements.push(mv)
    this.save()
    this.notify('supplyMovements')
    if (expenseId) this.notify('expenses')
  }

  async recordSupplyExit(input: {
    itemId: string
    qty: number
    kind: 'sortie' | 'perte' | 'ajustement'
    date: string
    bandId: string | null
    note: string
  }): Promise<void> {
    if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error('Quantité invalide')
    if (input.kind === 'ajustement' && !input.note.trim()) {
      throw new Error('Une note est obligatoire pour un ajustement.')
    }
    const stock = this.supplyStockOf(input.itemId)
    if (input.qty > stock) {
      throw new Error(`Stock insuffisant : il reste ${stock}.`)
    }
    const mv: SupplyMovement = {
      id: crypto.randomUUID(),
      itemId: input.itemId,
      date: input.date,
      qty: -input.qty,
      kind: input.kind,
      unitCost: null,
      bandId: input.bandId,
      expenseId: null,
      note: input.note,
    }
    this.db.supplyMovements.push(mv)
    this.save()
    this.notify('supplyMovements')
  }

  async recordFabrication(input: {
    productItemId: string
    qty: number
    date: string
    lines: { itemId: string; qty: number }[]
    note: string
  }): Promise<void> {
    if (!Number.isFinite(input.qty) || input.qty <= 0) throw new Error('Quantité invalide')
    const product = this.db.supplyItems.find((i) => i.id === input.productItemId)
    if (!product || product.category !== 'provende') {
      throw new Error('Choisissez un article de catégorie « provende ».')
    }
    if (input.lines.length === 0) throw new Error('Ajoutez au moins un ingrédient.')
    for (const l of input.lines) {
      if (!Number.isFinite(l.qty) || l.qty <= 0) throw new Error('Quantité d’ingrédient invalide')
      const stock = this.supplyStockOf(l.itemId)
      if (l.qty > stock) {
        const name = this.db.supplyItems.find((i) => i.id === l.itemId)?.name ?? 'Ingrédient'
        throw new Error(`Stock insuffisant pour ${name} : il reste ${stock}.`)
      }
    }
    const mvs: SupplyMovement[] = [
      {
        id: crypto.randomUUID(),
        itemId: input.productItemId,
        date: input.date,
        qty: input.qty,
        kind: 'fabrication_entree',
        unitCost: null,
        bandId: null,
        expenseId: null,
        note: input.note,
      },
      ...input.lines.map((l) => ({
        id: crypto.randomUUID(),
        itemId: l.itemId,
        date: input.date,
        qty: -l.qty,
        kind: 'fabrication_sortie' as const,
        unitCost: null,
        bandId: null,
        expenseId: null,
        note: input.note,
      })),
    ]
    this.db.supplyMovements.push(...mvs)
    this.save()
    this.notify('supplyMovements')
  }

  // ==================== Incubation ====================

  async startIncubation(input: {
    bandId: string
    eggColor?: EggColor | null
    eggsSet: number
    startedOn: string
    incubationDays: number
    note: string
  }): Promise<Incubation> {
    if (!Number.isInteger(input.eggsSet) || input.eggsSet <= 0) throw new Error('Nombre d’œufs invalide')
    if (!Number.isInteger(input.incubationDays) || input.incubationDays <= 0) {
      throw new Error('Durée d’incubation invalide')
    }
    const band = this.db.bands.find((b) => b.id === input.bandId)
    if (!band) throw new Error('Bande introuvable')
    const color = this.lotColor(input.bandId, input.eggColor)
    const stock = color
      ? stockOf(this.db.eggMovements, input.bandId, color, this.db.bands)
      : stockByBand(this.db.eggMovements, this.db.bands.map((b) => b.id)).get(input.bandId) ?? 0
    if (input.eggsSet > stock) {
      const suffix = band.eggColor === 'mixte' && color ? ` (${EGG_COLOR_LABEL[color]})` : ''
      throw new Error(`Stock insuffisant : il reste ${stock} œufs pour ${band.name}${suffix}.`)
    }
    const inc: Incubation = {
      id: crypto.randomUUID(),
      bandId: input.bandId,
      startedOn: input.startedOn,
      eggsSet: input.eggsSet,
      incubationDays: input.incubationDays,
      expectedHatchOn: addDays(input.startedOn, input.incubationDays),
      fertileCount: null,
      hatchedCount: null,
      status: 'en_cours',
      note: input.note,
    }
    const mv: EggMovement = {
      id: crypto.randomUUID(),
      date: input.startedOn,
      bandId: input.bandId,
      eggColor: color,
      kind: 'incubation',
      eggs: -input.eggsSet,
      note: `Mise en incubation (${inc.eggsSet} œufs)`,
      sourceId: inc.id,
    }
    this.db.incubations.push(inc)
    this.db.eggMovements.push(mv)
    this.save()
    this.notify('incubations')
    this.notify('eggMovements')
    return structuredClone(inc)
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
    const inc = this.db.incubations.find((i) => i.id === incubationId)
    if (!inc) throw new Error('Incubation introuvable')
    if (input.fertileCount !== undefined && input.fertileCount !== null) {
      if (!Number.isInteger(input.fertileCount) || input.fertileCount < 0 || input.fertileCount > inc.eggsSet) {
        throw new Error('Nombre de fertiles invalide')
      }
      inc.fertileCount = input.fertileCount
    }
    if (input.hatchedCount !== undefined && input.hatchedCount !== null) {
      if (!Number.isInteger(input.hatchedCount) || input.hatchedCount < 0) {
        throw new Error('Nombre d’éclos invalide')
      }
      inc.hatchedCount = input.hatchedCount
      inc.status = 'terminee'
    }
    if (input.hatchOn) inc.expectedHatchOn = input.hatchOn
    if (input.note !== undefined) inc.note = input.note
    if (input.band?.name?.trim() && inc.hatchedCount) {
      const band: Band = {
        id: crypto.randomUUID(),
        name: input.band.name.trim(),
        breed: '',
        eggColor: 'blanc',
        headcount: inc.hatchedCount,
        arrivedOn: input.hatchOn ?? inc.expectedHatchOn,
        status: 'active',
      }
      this.db.bands.push(band)
      this.db.headcountChanges.push({
        id: crypto.randomUUID(),
        bandId: band.id,
        date: band.arrivedOn,
        headcount: band.headcount ?? 0,
        reason: 'arrivee',
        note: 'Éclosion',
      })
      this.notify('bands')
      this.notify('headcountChanges')
    }
    this.save()
    this.notify('incubations')
  }

  // ==================== Sauvegarde ====================

  async exportBackup(): Promise<unknown> {
    return {
      app: 'farm-manager',
      schemaVersion: DB_VERSION,
      exportedAt: new Date().toISOString(),
      data: structuredClone(this.db),
    }
  }

  async importBackup(data: unknown): Promise<void> {
    const rec = data as { schemaVersion?: number; data?: Partial<Db> }
    if (!rec || typeof rec !== 'object' || !rec.data || typeof rec.data !== 'object') {
      throw new Error('Fichier de sauvegarde invalide.')
    }
    const d = rec.data
    const keys = COLLECTION_KEYS
    const isObj = (v: unknown) => v !== null && typeof v === 'object'
    for (const k of keys) {
      if (d[k] !== undefined && !Array.isArray(d[k])) {
        throw new Error(`Collection invalide : ${k}.`)
      }
    }
    if (d.settings !== undefined && !isObj(d.settings)) {
      throw new Error('Paramètres invalides dans la sauvegarde.')
    }
    const next: Db = { ...emptyDb(this.db.settings) }
    for (const k of keys) {
      if (Array.isArray(d[k])) (next[k] as unknown[]) = structuredClone(d[k])
    }
    if (isObj(d.settings)) next.settings = { ...next.settings, ...(d.settings as Db['settings']) }
    if ((rec.schemaVersion ?? 0) < 4) {
      // Ancienne sauvegarde : couleur de lot déduite de la bande,
      // comme la migration v3 → v4 (sans toucher au reste des données).
      const bandColor = new Map<string, EggColor | null>()
      for (const b of next.bands) bandColor.set(b.id, bandLotColor(b))
      const colorOf = (bandId: string): EggColor | undefined =>
        bandColor.get(bandId) ?? undefined
      for (const e of next.productionEntries) e.eggColor = e.eggColor ?? colorOf(e.bandId)
      for (const m of next.eggMovements) m.eggColor = m.eggColor ?? colorOf(m.bandId)
      for (const l of next.saleLines) l.eggColor = l.eggColor ?? colorOf(l.bandId)
      for (const p of next.priceChanges) p.eggColor = p.eggColor ?? colorOf(p.bandId)
    }
    this.db = next
    this.save()
    for (const key of this.listeners.keys()) this.notify(key)
  }

  subscribe<C extends CollectionName>(
    collection: C,
    callback: (items: Db[C]) => void,
  ): () => void {
    return this.on(collection, callback as CollectionCallback)
  }

  subscribeSettings(callback: (settings: Db['settings']) => void): () => void {
    return this.on('settings', callback as unknown as CollectionCallback)
  }

  private on(key: CollectionName | 'settings', callback: CollectionCallback): () => void {
    let set = this.listeners.get(key)
    if (!set) {
      set = new Set()
      this.listeners.set(key, set)
    }
    set.add(callback)
    return () => set!.delete(callback)
  }

  async clear(): Promise<void> {
    this.db = {
      bands: [],
      productionEntries: [],
      eggMovements: [],
      clients: [],
      sales: [],
      saleLines: [],
      payments: [],
      paymentAllocations: [],
      expenseCategories: [],
      expenses: [],
      cashMovements: [],
      cashCounts: [],
      farmEvents: [],
      headcountChanges: [],
      priceChanges: [],
      supplyItems: [],
      supplyMovements: [],
      reminders: [],
      incubations: [],
      settings: this.db.settings,
      seededAt: null,
    }
    this.save()
    for (const key of this.listeners.keys()) this.notify(key)
  }
}

export function emptyDb(settings: Db['settings']): Db {
  return {
    bands: [],
    productionEntries: [],
    eggMovements: [],
    clients: [],
    sales: [],
    saleLines: [],
    payments: [],
    paymentAllocations: [],
    expenseCategories: [],
    expenses: [],
    cashMovements: [],
    cashCounts: [],
    farmEvents: [],
    headcountChanges: [],
    priceChanges: [],
    supplyItems: [],
    supplyMovements: [],
    reminders: [],
    incubations: [],
    settings,
    seededAt: null,
  }
}
