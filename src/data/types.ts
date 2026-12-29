export type EggColor = 'roux' | 'blanc'
/** Couleur d'œuf d'une bande : simple (roux/blanc) ou mixte (les deux). */
export type BandColor = EggColor | 'mixte'
export type BandStatus = 'active' | 'inactive'
export type BandCaliber = 'petit' | 'moyen' | 'gros'
export type HeadcountReason = 'arrivee' | 'mortalite' | 'vente' | 'ajustement'
export type MovementKind =
  | 'ponte'
  | 'casse'
  | 'vente'
  | 'perte'
  | 'don'
  | 'ajustement'
  | 'incubation'
export type Channel = 'ferme' | 'boutique'
export type ClientType = 'revendeur' | 'boutique' | 'particulier'
export type Settlement = 'enlevement' | 'fin_semaine' | 'fin_mois'
export type PaymentMethod = 'especes' | 'mobile' | 'virement' | 'autre'
export type SaleStatus = 'payee' | 'partielle' | 'a_payer' | 'en_retard'

export interface Band {
  id: string
  name: string
  breed: string
  eggColor: BandColor
  /** Effectif actuel (dérivé du dernier HeadcountChange). Null = à renseigner. */
  headcount: number | null
  /** Répartition de l'effectif pour une bande mixte (facultatif sinon). */
  headcountRoux?: number | null
  headcountBlanc?: number | null
  arrivedOn: string // ISO yyyy-mm-dd
  status: BandStatus
  caliber?: BandCaliber | null
  note?: string
}

export interface ProductionEntry {
  id: string
  date: string // ISO yyyy-mm-dd
  bandId: string
  /** Couleur de lot des œufs saisis (obligatoire pour une bande mixte). */
  eggColor?: EggColor | null
  trays: number
  looseEggs: number
  brokenEggs: number
}

export interface EggMovement {
  id: string
  date: string
  bandId: string
  /** Couleur de lot des œufs (obligatoire pour une bande mixte). */
  eggColor?: EggColor | null
  kind: MovementKind
  eggs: number // signé : + entrées, - sorties
  note: string
  /** Lien vers la saisie de production d'origine (null pour les mouvements manuels). */
  sourceId?: string | null
}

/** Historique des changements d'effectif d'une bande. */
export interface HeadcountChange {
  id: string
  bandId: string
  date: string
  headcount: number
  /** Répartition de l'effectif pour une bande mixte (facultatif sinon). */
  headcountRoux?: number | null
  headcountBlanc?: number | null
  reason: HeadcountReason
  note: string
}

export interface Client {
  id: string
  name: string
  phone: string | null
  type: ClientType
  /** Règlement habituel : à l'enlèvement, fin de semaine ou fin de mois. */
  settlement: Settlement
  /** Client archivé : masqué des listes actives, jamais supprimé s'il a des ventes. */
  archived: boolean
  note: string
}

export interface Sale {
  id: string
  date: string
  clientId: string | null
  channel: Channel
  note: string
}

export interface SaleLine {
  id: string
  saleId: string
  bandId: string
  /** Couleur de lot vendue (obligatoire pour une bande mixte). */
  eggColor?: EggColor | null
  trays: number
  looseEggs: number
  unitPriceFcfa: number
}

export interface Payment {
  id: string
  /** Client qui règle ; la répartition sur les ventes est dans paymentAllocations. */
  clientId: string
  date: string
  amountFcfa: number
  method: PaymentMethod
  note: string
}

/** Répartition d'un encaissement sur une vente (plus ancienne d'abord). */
export interface PaymentAllocation {
  id: string
  paymentId: string
  saleId: string
  amountFcfa: number
}

export type ExpenseRecurrence = 'aucune' | 'semaine' | 'mois'

export interface ExpenseCategory {
  id: string
  name: string
  active: boolean
  sortOrder: number
}

export interface Expense {
  id: string
  date: string
  categoryId: string
  amountFcfa: number
  note: string
  /** null = « Toute la ferme ». */
  bandId: string | null
  recurrence: ExpenseRecurrence
  /** Prochaine échéance pour les dépenses récurrentes, null sinon. */
  nextDueOn: string | null
}

export type CashMovementKind =
  | 'apport_promoteur'
  | 'remboursement'
  | 'retrait'
  | 'autre_entree'
  | 'autre_sortie'

export interface CashMovement {
  id: string
  date: string
  kind: CashMovementKind
  amountFcfa: number
  note: string
}

/** Comptage physique de la caisse (« Compter la caisse »). */
export interface CashCount {
  id: string
  date: string
  countedFcfa: number
  note: string
}

export type SupplyCategory =
  | 'aliment'
  | 'ingredient'
  | 'provende'
  | 'medicament'
  | 'vaccin'
  | 'materiel'
  | 'autre'

export type SupplyMovementKind =
  | 'entree'
  | 'sortie'
  | 'fabrication_entree'
  | 'fabrication_sortie'
  | 'perte'
  | 'ajustement'

export interface SupplyItem {
  id: string
  name: string
  category: SupplyCategory
  /** Unité libre : kg, sac, litre, unité… */
  unit: string
  alertThreshold: number | null
  expiryDate: string | null
  note: string
  active: boolean
}

export interface SupplyMovement {
  id: string
  itemId: string
  date: string
  /** Signé : + entrées, − sorties. */
  qty: number
  kind: SupplyMovementKind
  unitCost: number | null
  /** Consommation rattachée à une bande (facultatif). */
  bandId: string | null
  /** Dépense créée en même temps qu'une entrée d'achat. */
  expenseId: string | null
  note: string
}

export type ReminderRecurrence = 'aucune' | 'semaine' | 'mois'

export interface Reminder {
  id: string
  title: string
  dueOn: string
  done: boolean
  note: string
  recurrence: ReminderRecurrence
}

export type IncubationStatus = 'en_cours' | 'terminee'

export interface Incubation {
  id: string
  /** Bande d'origine des œufs ; null si saisie manuelle. */
  bandId: string | null
  startedOn: string
  eggsSet: number
  incubationDays: number
  /** Date d'éclosion prévue = startedOn + incubationDays. */
  expectedHatchOn: string
  fertileCount: number | null
  hatchedCount: number | null
  status: IncubationStatus
  note: string
}

export interface FarmEvent {
  id: string
  date: string
  bandId: string | null
  title: string
  note: string
}

export interface PriceChange {
  id: string
  bandId: string
  /** Couleur de lot concernée (une par couleur pour une bande mixte). */
  eggColor?: EggColor | null
  channel: Channel
  priceFcfa: number
  effectiveFrom: string
  note: string
}

export interface Settings {
  eggsPerTray: number
  farmName: string
  /** Module Incubation : désactivé par défaut. */
  incubationEnabled?: boolean
  /** Thème d'accent (Apparence) : 'citron' | 'ambre' | 'bleu' | 'blanc'. */
  accent?: 'citron' | 'ambre' | 'bleu' | 'blanc'
}

/** Ensemble des collections stockées. Les noms de champs
 *  sont pensés pour correspondre à des tables SQL plus tard. */
export interface Db {
  bands: Band[]
  productionEntries: ProductionEntry[]
  eggMovements: EggMovement[]
  clients: Client[]
  sales: Sale[]
  saleLines: SaleLine[]
  payments: Payment[]
  paymentAllocations: PaymentAllocation[]
  expenseCategories: ExpenseCategory[]
  expenses: Expense[]
  cashMovements: CashMovement[]
  cashCounts: CashCount[]
  farmEvents: FarmEvent[]
  headcountChanges: HeadcountChange[]
  priceChanges: PriceChange[]
  supplyItems: SupplyItem[]
  supplyMovements: SupplyMovement[]
  reminders: Reminder[]
  incubations: Incubation[]
  settings: Settings
  seededAt: string | null
}

export type CollectionName = keyof Omit<Db, 'settings' | 'seededAt'>
