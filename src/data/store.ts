import type {
  Channel,
  CollectionName,
  Db,
  EggColor,
  Expense,
  ExpenseRecurrence,
  Payment,
  PaymentMethod,
  Sale,
} from './types'
import type { SyncStatus } from './syncState'

/** Ligne de vente fournie à createSale / updateSale. */
export interface SaleLineInput {
  bandId: string
  /** Couleur de lot (obligatoire pour une bande mixte). */
  eggColor?: EggColor | null
  trays: number
  looseEggs: number
  unitPriceFcfa: number
}

export interface SaleInput {
  date: string
  clientId: string | null
  channel: Channel
  note: string
  lines: SaleLineInput[]
}

/**
 * Couche d'accès aux données interchangeable.
 * Aujourd'hui : implémentation locale (localStorage).
 * Plus tard : une implémentation Supabase respectant cette
 * même interface permettra de brancher le backend sans
 * toucher aux écrans ni aux hooks.
 */
export interface DataStore {
  get<K extends keyof Db>(key: K): Promise<Db[K]>
  set<K extends keyof Db>(key: K, value: Db[K]): Promise<void>
  list<C extends CollectionName>(collection: C): Promise<Db[C]>
  create<C extends CollectionName>(collection: C, item: Db[C][number]): Promise<void>
  update<C extends CollectionName>(collection: C, id: string, patch: Partial<Db[C][number]>): Promise<void>
  remove<C extends CollectionName>(collection: C, id: string): Promise<void>
  /**
   * Enregistre une saisie de production pour une bande à une date.
   * Sans `entryId`, une nouvelle saisie est toujours ajoutée (plusieurs
   * saisies par jour et par bande s'additionnent). Avec `entryId`, la
   * saisie existante est modifiée. Atomique : met à jour l'entrée
   * ProductionEntry et recrée les mouvements associés (ponte = sains +
   * cassés, casse = - cassés) dans le même appel.
   */
  recordProduction(input: {
    bandId: string
    date: string
    /** Couleur de lot (obligatoire pour une bande mixte). */
    eggColor?: EggColor | null
    trays: number
    looseEggs: number
    brokenEggs: number
    entryId?: string
  }): Promise<import('./types').ProductionEntry>
  /**
   * Crée une vente de façon atomique : vente, lignes, paiement éventuel
   * (réparti sur la vente) et mouvements d'œufs « vente » (négatifs).
   */
  createSale(
    input: SaleInput & {
      payment?: { amountFcfa: number; method: PaymentMethod; note: string } | null
    },
  ): Promise<Sale>
  /**
   * Modifie une vente : remplace ses lignes, recrée les mouvements
   * d'œufs et recalcule les encaissements (répartitions et paiements
   * orphelins supprimés).
   */
  updateSale(saleId: string, input: SaleInput): Promise<void>
  /**
   * Supprime une vente : retire lignes, mouvements d'œufs, répartitions
   * et paiements orphelins (les œufs reviennent en stock).
   */
  deleteSale(saleId: string): Promise<void>
  /**
   * Encaissement client : répartit le montant sur les ventes impayées
   * du client, de la plus ancienne à la plus récente (PaymentAllocation).
   * Refuse un montant supérieur au solde du client.
   */
  receivePayment(input: {
    clientId: string
    amountFcfa: number
    date: string
    method: PaymentMethod
    note: string
  }): Promise<Payment>
  /**
   * Enregistre une dépense de façon atomique : calcule nextDueOn pour
   * les dépenses récurrentes.
   */
  recordExpense(input: {
    date: string
    categoryId: string
    amountFcfa: number
    note: string
    bandId: string | null
    recurrence: ExpenseRecurrence
  }): Promise<Expense>
  /**
   * « Enregistrer cette dépense » depuis une échéance : crée la dépense
   * à la date donnée avec le même montant (modifiable) et avance
   * atomiquement l'échéance de la dépense source.
   */
  postDueExpense(
    sourceId: string,
    input: { date: string; amountFcfa: number },
  ): Promise<Expense>
  /**
   * Entrée de stock d'approvisionnement (achat) ; si `expense` est fourni,
   * crée atomiquement la dépense liée (expenseId sur le mouvement).
   */
  recordSupplyEntry(input: {
    itemId: string
    qty: number
    date: string
    unitCost: number | null
    note: string
    expense?: {
      categoryId: string
      amountFcfa: number
      note: string
    } | null
  }): Promise<void>
  /**
   * Sortie / perte / ajustement d'approvisionnement.
   * Refuse une sortie supérieure au stock ; note obligatoire pour ajustement.
   */
  recordSupplyExit(input: {
    itemId: string
    qty: number
    kind: 'sortie' | 'perte' | 'ajustement'
    date: string
    bandId: string | null
    note: string
  }): Promise<void>
  /**
   * Fabrication de provende : entrée pour le produit + une sortie par
   * ingrédient consommé, le tout atomique. Refuse un ingrédient en
   * quantité insuffisante.
   */
  recordFabrication(input: {
    productItemId: string
    qty: number
    date: string
    lines: { itemId: string; qty: number }[]
    note: string
  }): Promise<void>
  /**
   * Mettre des œufs en incubation : crée l'Incubation et le mouvement
   * d'œufs « incubation » (négatif) atomiquement. Refuse si la quantité
   * dépasse le stock d'œufs sains de la bande.
   */
  startIncubation(input: {
    bandId: string
    /** Couleur de lot (obligatoire pour une bande mixte). */
    eggColor?: EggColor | null
    eggsSet: number
    startedOn: string
    incubationDays: number
    note: string
  }): Promise<import('./types').Incubation>
  /**
   * Enregistre le mirage (fertiles) et/ou l'éclosion d'une incubation ;
   * option `band` crée une bande de poussins (effectif = éclos).
   */
  finishIncubation(
    incubationId: string,
    input: {
      fertileCount?: number | null
      hatchedCount?: number | null
      hatchOn?: string
      band?: { name: string } | null
      note?: string
    },
  ): Promise<void>
  /** Export complet (sauvegarde JSON) : version + toutes les collections. */
  exportBackup(): Promise<unknown>
  /** Restaure une sauvegarde après validation de sa structure. */
  importBackup(data: unknown, onProgress?: (done: number, total: number) => void): Promise<void>
  /** Abonnement aux mises à jour en direct d'une collection. */
  subscribe<C extends CollectionName>(
    collection: C,
    callback: (items: Db[C]) => void,
  ): () => void
  /** Abonnement aux changements de settings. */
  subscribeSettings(callback: (settings: Db['settings']) => void): () => void
  /** Vider toutes les données (utile pour « Vider les données de démonstration »). */
  clear(): Promise<void>
  /**
   * Synchronisation avec le serveur (mode hors-ligne). Présent
   * uniquement sur les stores synchronisés (OfflineDataStore).
   */
  syncNow?(): Promise<void>
  getSyncState?(): SyncStatus
  subscribeSync?(callback: () => void): () => void
}
