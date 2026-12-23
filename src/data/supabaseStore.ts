import type { SupabaseClient } from '@supabase/supabase-js'
import type { DataStore, SaleInput } from './store'
import type {
  CollectionName,
  Db,
  Expense,
  Incubation,
  Payment,
  ProductionEntry,
  Sale,
  Settings,
} from './types'
import { DB_VERSION } from './localStore'
import { storeErrors } from './errorBus'

// ---------------------------------------------------------------------------
// Correspondance collection ↔ table
// ---------------------------------------------------------------------------

export const TABLES = {
  bands: 'bands',
  productionEntries: 'production_entries',
  eggMovements: 'egg_movements',
  clients: 'clients',
  sales: 'sales',
  saleLines: 'sale_lines',
  payments: 'payments',
  paymentAllocations: 'payment_allocations',
  expenseCategories: 'expense_categories',
  expenses: 'expenses',
  cashMovements: 'cash_movements',
  cashCounts: 'cash_counts',
  farmEvents: 'farm_events',
  headcountChanges: 'headcount_changes',
  priceChanges: 'price_changes',
  supplyItems: 'supply_items',
  supplyMovements: 'supply_movements',
  reminders: 'reminders',
  incubations: 'incubations',
} as const satisfies Record<CollectionName, string>

const COLLECTION_NAMES = Object.keys(TABLES) as CollectionName[]

// Ordre d'import d'une sauvegarde : les tables référencées avant celles qui
// les référencent (clés étrangères).
export const IMPORT_ORDER: CollectionName[] = [
  'bands',
  'clients',
  'expenseCategories',
  'supplyItems',
  'sales',
  'payments',
  'productionEntries',
  'incubations',
  'expenses',
  'cashMovements',
  'cashCounts',
  'reminders',
  'farmEvents',
  'headcountChanges',
  'priceChanges',
  'eggMovements',
  'saleLines',
  'supplyMovements',
  'paymentAllocations',
]

// ---------------------------------------------------------------------------
// Conversion camelCase ↔ snake_case
// ---------------------------------------------------------------------------

function toSnakeKey(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
}

function toCamelKey(key: string): string {
  return key.replace(/_([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase())
}

function toSnakeRecord(item: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(item)) {
    if (v !== undefined) row[toSnakeKey(k)] = v
  }
  return row
}

// ---------------------------------------------------------------------------
// Typage des colonnes (toDb / fromDb)
// ---------------------------------------------------------------------------
// Chaque table décrit ses colonnes snake_case avec un type et un libellé
// français (utilisé dans les messages d'erreur). Les chaînes vides ou
// composées d'espaces deviennent null pour les colonnes nullables
// (dates, nombres, uuid, textes facultatifs) — c'est la cause principale
// des « invalid input syntax » envoyés à PostgreSQL.

type ColKind =
  | 'text' // texte obligatoire : null/undefined → ''
  | 'textNull' // texte facultatif : vide → null
  | 'int' // entier ≥ 0 obligatoire
  | 'intNull' // entier ≥ 0 facultatif : vide → null
  | 'intSigned' // entier signé obligatoire (mouvements d'œufs)
  | 'num' // numérique ≥ 0 obligatoire
  | 'numNull' // numérique ≥ 0 facultatif : vide → null
  | 'numSigned' // numérique signé obligatoire (stock)
  | 'date' // AAAA-MM-JJ obligatoire
  | 'dateNull' // date facultative : vide → null
  | 'bool'
  | 'uuid' // uuid obligatoire
  | 'uuidNull' // uuid facultatif : vide → null

type ColSpec = readonly [ColKind, string]

const COLS: Record<CollectionName, Record<string, ColSpec>> = {
  bands: {
    id: ['uuid', 'Identifiant'],
    name: ['text', 'Nom'],
    breed: ['text', 'Race'],
    egg_color: ['text', "Couleur d'œuf"],
    headcount: ['intNull', 'Effectif'],
    headcount_roux: ['intNull', 'Effectif roux'],
    headcount_blanc: ['intNull', 'Effectif blanc'],
    arrived_on: ['dateNull', "Date d'arrivée"],
    status: ['text', 'Statut'],
    caliber: ['textNull', 'Calibre'],
    note: ['text', 'Note'],
  },
  headcountChanges: {
    id: ['uuid', 'Identifiant'],
    band_id: ['uuid', 'Bande'],
    date: ['date', 'Date'],
    headcount: ['int', 'Effectif'],
    headcount_roux: ['intNull', 'Effectif roux'],
    headcount_blanc: ['intNull', 'Effectif blanc'],
    reason: ['text', 'Motif'],
    note: ['text', 'Note'],
  },
  productionEntries: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    band_id: ['uuid', 'Bande'],
    egg_color: ['text', 'Couleur'],
    trays: ['int', 'Plateaux'],
    loose_eggs: ['int', 'Œufs détachés'],
    broken_eggs: ['int', 'Œufs cassés'],
  },
  eggMovements: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    band_id: ['uuid', 'Bande'],
    egg_color: ['text', 'Couleur'],
    kind: ['text', 'Type de mouvement'],
    eggs: ['intSigned', 'Quantité d’œufs'],
    note: ['text', 'Note'],
    source_id: ['uuidNull', 'Saisie d’origine'],
  },
  clients: {
    id: ['uuid', 'Identifiant'],
    name: ['text', 'Nom'],
    phone: ['textNull', 'Téléphone'],
    type: ['text', 'Type'],
    settlement: ['text', 'Règlement'],
    archived: ['bool', 'Archivé'],
    note: ['text', 'Note'],
  },
  sales: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    client_id: ['uuidNull', 'Client'],
    channel: ['text', 'Canal'],
    note: ['text', 'Note'],
  },
  saleLines: {
    id: ['uuid', 'Identifiant'],
    sale_id: ['uuid', 'Vente'],
    band_id: ['uuid', 'Bande'],
    egg_color: ['text', 'Couleur'],
    trays: ['int', 'Plateaux'],
    loose_eggs: ['int', 'Œufs détachés'],
    unit_price_fcfa: ['int', 'Prix du plateau'],
  },
  payments: {
    id: ['uuid', 'Identifiant'],
    client_id: ['uuidNull', 'Client'],
    date: ['date', 'Date'],
    amount_fcfa: ['int', 'Montant'],
    method: ['text', 'Mode'],
    note: ['text', 'Note'],
  },
  paymentAllocations: {
    id: ['uuid', 'Identifiant'],
    payment_id: ['uuid', 'Paiement'],
    sale_id: ['uuid', 'Vente'],
    amount_fcfa: ['int', 'Montant'],
  },
  expenseCategories: {
    id: ['uuid', 'Identifiant'],
    name: ['text', 'Nom'],
    active: ['bool', 'Active'],
    sort_order: ['int', 'Ordre'],
  },
  expenses: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    category_id: ['uuid', 'Catégorie'],
    amount_fcfa: ['int', 'Montant'],
    note: ['text', 'Note'],
    band_id: ['uuidNull', 'Bande'],
    recurrence: ['text', 'Récurrence'],
    next_due_on: ['dateNull', 'Prochaine échéance'],
  },
  cashMovements: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    kind: ['text', 'Type'],
    amount_fcfa: ['int', 'Montant'],
    note: ['text', 'Note'],
  },
  cashCounts: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    counted_fcfa: ['int', 'Montant compté'],
    note: ['text', 'Note'],
  },
  farmEvents: {
    id: ['uuid', 'Identifiant'],
    date: ['date', 'Date'],
    band_id: ['uuidNull', 'Bande'],
    title: ['text', 'Titre'],
    note: ['text', 'Note'],
  },
  priceChanges: {
    id: ['uuid', 'Identifiant'],
    band_id: ['uuid', 'Bande'],
    channel: ['text', 'Canal'],
    egg_color: ['text', 'Couleur'],
    price_fcfa: ['int', 'Prix'],
    effective_from: ['date', "Date d'effet"],
    note: ['text', 'Note'],
  },
  supplyItems: {
    id: ['uuid', 'Identifiant'],
    name: ['text', "Nom de l'article"],
    category: ['text', 'Catégorie'],
    unit: ['text', 'Unité'],
    alert_threshold: ['numNull', "Seuil d'alerte"],
    expiry_date: ['dateNull', "Date d'expiration"],
    note: ['text', 'Note'],
    active: ['bool', 'Actif'],
  },
  supplyMovements: {
    id: ['uuid', 'Identifiant'],
    item_id: ['uuid', 'Article'],
    date: ['date', 'Date'],
    qty: ['numSigned', 'Quantité'],
    kind: ['text', 'Type'],
    unit_cost: ['numNull', 'Coût unitaire'],
    band_id: ['uuidNull', 'Bande'],
    expense_id: ['uuidNull', 'Dépense liée'],
    note: ['text', 'Note'],
  },
  reminders: {
    id: ['uuid', 'Identifiant'],
    title: ['text', 'Titre'],
    due_on: ['date', 'Échéance'],
    done: ['bool', 'Fait'],
    note: ['text', 'Note'],
    recurrence: ['text', 'Récurrence'],
  },
  incubations: {
    id: ['uuid', 'Identifiant'],
    band_id: ['uuidNull', 'Bande'],
    started_on: ['date', 'Date de départ'],
    eggs_set: ['int', "Nombre d'œufs"],
    incubation_days: ['int', "Durée d'incubation"],
    expected_hatch_on: ['date', "Date d'éclosion prévue"],
    fertile_count: ['intNull', 'Œufs fertiles'],
    hatched_count: ['intNull', 'Éclos'],
    status: ['text', 'Statut'],
    note: ['text', 'Note'],
  },
}

/** Libellé français par nom de colonne (erreurs « column "x" »). */
const COLUMN_LABELS: Record<string, string> = {}
for (const spec of Object.values(COLS)) {
  for (const [col, [, label]] of Object.entries(spec)) {
    if (!(col in COLUMN_LABELS)) COLUMN_LABELS[col] = label
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isBlankString(v: unknown): boolean {
  return typeof v === 'string' && v.trim() === ''
}

/** Vide au sens base de données : null, undefined ou chaîne blanche. */
function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || isBlankString(v)
}

function isIsoDate(v: string): boolean {
  if (!DATE_RE.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

function toFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

function invalid(label: string, what = 'valeur invalide'): Error {
  return new Error(`« ${label} » : ${what}.`)
}

/**
 * Convertit une valeur applicative vers le type PostgreSQL attendu.
 * Lève une Error en français si la valeur est invalide.
 */
function toDbScalar(kind: ColKind, value: unknown, label: string): unknown {
  switch (kind) {
    case 'text':
      return value === null || value === undefined ? '' : String(value)
    case 'textNull':
      return isEmptyValue(value) ? null : String(value)
    case 'bool': {
      if (typeof value === 'boolean') return value
      if (value === 'true' || value === 1 || value === '1') return true
      if (value === 'false' || value === 0 || value === '0') return false
      return Boolean(value)
    }
    case 'int':
    case 'intNull':
    case 'intSigned': {
      if (isEmptyValue(value)) {
        if (kind === 'intNull') return null
        throw invalid(label, 'nombre entier obligatoire')
      }
      const n = toFiniteNumber(value)
      if (n === null || !Number.isInteger(n)) throw invalid(label, 'nombre entier attendu')
      if (kind !== 'intSigned' && n < 0) throw invalid(label, 'ne peut pas être négatif')
      return n
    }
    case 'num':
    case 'numNull':
    case 'numSigned': {
      if (isEmptyValue(value)) {
        if (kind === 'numNull') return null
        throw invalid(label, 'nombre obligatoire')
      }
      const n = toFiniteNumber(value)
      if (n === null) throw invalid(label, 'nombre attendu')
      if (kind !== 'numSigned' && n < 0) throw invalid(label, 'ne peut pas être négatif')
      return n
    }
    case 'date':
    case 'dateNull': {
      if (isEmptyValue(value)) {
        if (kind === 'dateNull') return null
        throw invalid(label, 'date obligatoire (format AAAA-MM-JJ)')
      }
      const s = String(value).trim()
      if (!isIsoDate(s)) {
        throw invalid(label, 'date invalide (format AAAA-MM-JJ attendu)')
      }
      return s
    }
    case 'uuid':
    case 'uuidNull': {
      if (isEmptyValue(value)) {
        if (kind === 'uuidNull') return null
        throw invalid(label, 'identifiant obligatoire')
      }
      const s = String(value).trim()
      if (!UUID_RE.test(s)) throw invalid(label, 'identifiant invalide (uuid attendu)')
      return s
    }
  }
}

/**
 * Convertit un objet camelCase en ligne snake_case typée pour PostgreSQL.
 * Les colonnes inconnues sont ignorées ; les valeurs indéfinies sont
 * omises (les défauts SQL s'appliquent).
 */
export function toDbRow(collection: CollectionName, item: Record<string, unknown>): Record<string, unknown> {
  const spec = COLS[collection]
  const snake = toSnakeRecord(item)
  const row: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(snake)) {
    const col = spec[key]
    if (!col || raw === undefined) continue
    row[key] = toDbScalar(col[0], raw, col[1])
  }
  return row
}

// Valeurs par défaut côté applicatif pour les colonnes nullables
// dont le contrat local attend '' (jamais null).
const FROM_DB_DEFAULTS: Partial<Record<CollectionName, Record<string, unknown>>> = {
  bands: { arrivedOn: '' },
}

export function fromDbRow<C extends CollectionName>(
  collection: C,
  row: Record<string, unknown>,
): Db[C][number] {
  const item = fromRow(row) as Record<string, unknown>
  const defaults = FROM_DB_DEFAULTS[collection]
  if (defaults) {
    for (const [key, fallback] of Object.entries(defaults)) {
      if (item[key] === null || item[key] === undefined) item[key] = fallback
    }
  }
  return item as unknown as Db[C][number]
}

function fromRow<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) {
    if (k === 'created_at' || k === 'updated_at') continue
    out[toCamelKey(k)] = v
  }
  return out as T
}

/**
 * Empreinte canonique d'une ligne applicative : toutes les colonnes
 * connues, normalisées comme pour PostgreSQL, triées par nom.
 * Permet de comparer une ligne locale et une ligne distante sans se
 * soucier de l'ordre des clés ni des champs absents/vides.
 */
export function rowFingerprint(collection: CollectionName, item: Record<string, unknown>): string {
  const spec = COLS[collection]
  const snake = toSnakeRecord(item)
  const parts: [string, unknown][] = []
  for (const [col, [kind, label]] of Object.entries(spec)) {
    let v: unknown
    try {
      v = toDbScalar(kind, snake[col], label)
    } catch {
      v = snake[col] ?? null
    }
    parts.push([col, v === undefined ? null : v])
  }
  parts.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return JSON.stringify(parts)
}

// ---------------------------------------------------------------------------
// Erreurs : traduction française + toast via le bus
// ---------------------------------------------------------------------------

interface SbErrorLike {
  message?: string
  code?: string
  details?: string
  hint?: string
}

export function toFrenchError(err: unknown): string {
  const e = (err ?? {}) as SbErrorLike
  const msg = `${e.message ?? ''} ${e.details ?? ''} ${e.hint ?? ''}`.toLowerCase()
  const code = e.code ?? ''
  // Colonne citée par PostgreSQL (« column "x" » / « Key (x)=… »).
  const colName =
    /column "([^"]+)"/i.exec(`${e.message ?? ''} ${e.details ?? ''}`)?.[1] ??
    /Key \(([^)=]+)/i.exec(`${e.message ?? ''} ${e.details ?? ''}`)?.[1]
  const colLabel = colName ? COLUMN_LABELS[colName.toLowerCase()] : undefined

  if (code === '23505' || msg.includes('duplicate key') || msg.includes('unique')) {
    if (msg.includes('bands_name_lower_key') || (colName === 'name' && msg.includes('bands'))) {
      return 'Une bande porte déjà ce nom.'
    }
    return 'Cette valeur existe déjà (doublon).'
  }
  if (code === '23503' || msg.includes('foreign key')) {
    return 'Référence introuvable : un élément lié n’existe pas (bande, client, catégorie…).'
  }
  if (code === '23502' || msg.includes('not-null constraint') || msg.includes('not null')) {
    return colLabel ? `« ${colLabel} » est obligatoire.` : 'Un champ obligatoire est manquant.'
  }
  if (code === '23514' || msg.includes('check constraint')) {
    return colLabel
      ? `Valeur invalide pour « ${colLabel} ».`
      : 'Valeur invalide pour un champ (vérifiez les listes de choix).'
  }
  if (code === '22P02' || msg.includes('invalid input syntax')) {
    return 'Valeur invalide : vérifiez le format (dates AAAA-MM-JJ, nombres, identifiants).'
  }
  if (
    code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('not allowed')
  ) {
    return 'Droits insuffisants : un compte administrateur est requis.'
  }
  if (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('timed out') ||
    msg.includes('abort')
  ) {
    return 'Réseau indisponible : vérifiez votre connexion puis réessayez.'
  }
  if (
    code === '42P01' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  ) {
    return 'Table introuvable : le schéma n’est pas à jour (exécutez supabase/schema.sql).'
  }
  if (msg.includes('could not find the function') || code === 'PGRST202') {
    return 'Fonction introuvable : le schéma n’est pas à jour (exécutez supabase/schema.sql).'
  }
  if (code.startsWith('PGRST') || msg.includes('jwt') || msg.includes('unauthorized')) {
    return 'Session expirée ou accès refusé : reconnectez-vous.'
  }
  // Les fonctions SQL et nos conversions lèvent déjà des messages en français.
  const raw = e.message?.trim()
  if (raw && /[àâäéèêëïîôùûüç«»]/i.test(raw)) return raw
  return raw || 'Une erreur est survenue. Réessayez.'
}

// ---------------------------------------------------------------------------
// Paramètres des fonctions SQL (RPC) : même typage que les colonnes.
// 'raw' = texte passé tel quel (les colonnes cibles sont NOT NULL DEFAULT ''
// ou gérées par la fonction) ; 'jsonb' = objet/nettoyé récursivement.
// ---------------------------------------------------------------------------

type RpcKind = ColKind | 'raw' | 'jsonb' | 'jsonbNull'
type RpcSpec = readonly [RpcKind, string]

const RPC_PARAMS: Record<string, Record<string, RpcSpec>> = {
  record_production: {
    p_band_id: ['uuid', 'Bande'],
    p_date: ['date', 'Date'],
    p_trays: ['int', 'Plateaux'],
    p_loose_eggs: ['int', 'Œufs détachés'],
    p_broken_eggs: ['int', 'Œufs cassés'],
    p_entry_id: ['uuidNull', 'Saisie'],
    p_egg_color: ['textNull', 'Couleur'],
  },
  create_sale: {
    p_date: ['date', 'Date'],
    p_client_id: ['uuidNull', 'Client'],
    p_channel: ['raw', 'Canal'],
    p_note: ['raw', 'Note'],
    p_lines: ['jsonb', 'Lignes'],
    p_payment: ['jsonbNull', 'Paiement'],
  },
  update_sale: {
    p_sale_id: ['uuid', 'Vente'],
    p_date: ['date', 'Date'],
    p_client_id: ['uuidNull', 'Client'],
    p_channel: ['raw', 'Canal'],
    p_note: ['raw', 'Note'],
    p_lines: ['jsonb', 'Lignes'],
  },
  delete_sale: { p_sale_id: ['uuid', 'Vente'] },
  receive_payment: {
    p_client_id: ['uuid', 'Client'],
    p_amount: ['int', 'Montant'],
    p_date: ['date', 'Date'],
    p_method: ['raw', 'Mode'],
    p_note: ['raw', 'Note'],
  },
  record_expense: {
    p_date: ['date', 'Date'],
    p_category_id: ['uuid', 'Catégorie'],
    p_amount: ['int', 'Montant'],
    p_note: ['raw', 'Note'],
    p_band_id: ['uuidNull', 'Bande'],
    p_recurrence: ['raw', 'Récurrence'],
  },
  post_due_expense: {
    p_source_id: ['uuid', 'Dépense'],
    p_date: ['date', 'Date'],
    p_amount: ['int', 'Montant'],
  },
  record_supply_entry: {
    p_item_id: ['uuid', 'Article'],
    p_qty: ['num', 'Quantité'],
    p_date: ['date', 'Date'],
    p_unit_cost: ['numNull', 'Coût unitaire'],
    p_note: ['raw', 'Note'],
    p_expense: ['jsonbNull', 'Dépense'],
  },
  record_supply_exit: {
    p_item_id: ['uuid', 'Article'],
    p_qty: ['num', 'Quantité'],
    p_kind: ['raw', 'Type'],
    p_date: ['date', 'Date'],
    p_band_id: ['uuidNull', 'Bande'],
    p_note: ['raw', 'Note'],
  },
  record_fabrication: {
    p_product_item_id: ['uuid', 'Produit'],
    p_qty: ['num', 'Quantité'],
    p_date: ['date', 'Date'],
    p_lines: ['jsonb', 'Ingrédients'],
    p_note: ['raw', 'Note'],
  },
  start_incubation: {
    p_band_id: ['uuid', 'Bande'],
    p_eggs_set: ['int', "Nombre d'œufs"],
    p_started_on: ['date', 'Date de départ'],
    p_incubation_days: ['int', "Durée d'incubation"],
    p_note: ['raw', 'Note'],
    p_egg_color: ['textNull', 'Couleur'],
  },
  finish_incubation: {
    p_incubation_id: ['uuid', 'Incubation'],
    p_fertile_count: ['intNull', 'Fertiles'],
    p_hatched_count: ['intNull', 'Éclos'],
    p_hatch_on: ['dateNull', "Date d'éclosion"],
    p_band_name: ['raw', 'Bande de poussins'],
    p_note: ['raw', 'Note'],
  },
}

/** Nettoie récursivement un paramètre jsonb : '' → null. */
function cleanJsonValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(cleanJsonValue)
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = cleanJsonValue(val)
    }
    return out
  }
  return isBlankString(v) ? null : v
}

function toRpcScalar(kind: RpcKind, value: unknown, label: string): unknown {
  if (kind === 'raw') return value
  if (kind === 'jsonb') return cleanJsonValue(value)
  if (kind === 'jsonbNull') return isEmptyValue(value) ? null : cleanJsonValue(value)
  return toDbScalar(kind as ColKind, value, label)
}

/** Applique le typage connu à chaque paramètre d'une fonction SQL. */
function cleanRpcParams(name: string, params: Record<string, unknown>): Record<string, unknown> {
  const spec = RPC_PARAMS[name]
  if (!spec) return params
  const out: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(params)) {
    const col = spec[key]
    out[key] = col ? toRpcScalar(col[0], raw, col[1]) : raw
  }
  return out
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS: Settings = { eggsPerTray: 30, farmName: 'Ferme Avicole' }
const POLL_MS = 30_000
const UPSERT_CHUNK = 200

export class SupabaseDataStore implements DataStore {
  private readonly sb: SupabaseClient
  private readonly channels = new Map<string, ReturnType<SupabaseClient['channel']>>()
  private readonly pollers = new Map<CollectionName, ReturnType<typeof setInterval>>()

  constructor(sb: SupabaseClient) {
    this.sb = sb
  }

  /**
   * Exécute une opération et transforme toute erreur en message français.
   * `context` (données envoyées, sans secrets) est journalisé en console
   * avec l'erreur complète pour le débogage.
   */
  private async guard<T>(fn: () => Promise<T>, context?: unknown): Promise<T> {
    try {
      return await fn()
    } catch (err) {
      const message = toFrenchError(err)
      console.error('[supabase-store]', message, context ?? '', err)
      storeErrors.emit(message)
      throw new Error(message)
    }
  }

  // ---------- Lectures génériques ----------

  private async listRaw<C extends CollectionName>(collection: C): Promise<Db[C]> {
    const { data, error } = await this.sb
      .from(TABLES[collection])
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    if (error) throw error
    const rows = ((data ?? []) as Record<string, unknown>[]).map((r) =>
      fromDbRow(collection, r),
    ) as Db[C]
    // Les encaissements de ventes « client de passage » n'ont pas de client :
    // la base stocke null, le contrat attend '' (comme le store local).
    if (collection === 'payments') {
      for (const p of rows as unknown as Payment[]) {
        if (p.clientId === null || p.clientId === undefined) p.clientId = ''
      }
    }
    return rows
  }

  private async getSettingsRow(): Promise<Settings> {
    const { data, error } = await this.sb
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
    if (error) throw error
    if (!data) return { ...DEFAULT_SETTINGS }
    const row = data as Record<string, unknown>
    return {
      eggsPerTray: Number(row.eggs_per_tray ?? DEFAULT_SETTINGS.eggsPerTray),
      farmName: String(row.farm_name ?? DEFAULT_SETTINGS.farmName),
      incubationEnabled: Boolean(row.incubation_enabled ?? false),
    }
  }

  async list<C extends CollectionName>(collection: C): Promise<Db[C]> {
    return this.guard(() => this.listRaw(collection))
  }

  async get<K extends keyof Db>(key: K): Promise<Db[K]> {
    return this.guard(async () => {
      if (key === 'settings') return (await this.getSettingsRow()) as Db[K]
      if (key === 'seededAt') return null as Db[K]
      return (await this.listRaw(key as CollectionName)) as unknown as Db[K]
    })
  }

  async set<K extends keyof Db>(key: K, value: Db[K]): Promise<void> {
    await this.guard(async () => {
      if (key === 'settings') {
        const s = value as Settings
        const { error } = await this.sb.from('app_settings').upsert(
          {
            id: 1,
            eggs_per_tray: s.eggsPerTray,
            farm_name: s.farmName,
            incubation_enabled: Boolean(s.incubationEnabled),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' },
        )
        if (error) throw error
        return
      }
      if (key === 'seededAt') return
      throw new Error(`Écriture non supportée pour « ${String(key)} » en mode Supabase.`)
    })
  }

  // ---------- CRUD générique ----------

  async create<C extends CollectionName>(collection: C, item: Db[C][number]): Promise<void> {
    await this.guard(async () => {
      const src = { ...(item as unknown as Record<string, unknown>) }
      // Id absent ou non-uuid : on le retire pour laisser gen_random_uuid().
      if (src.id !== undefined && (typeof src.id !== 'string' || !UUID_RE.test(src.id))) {
        delete src.id
      }
      const row = toDbRow(collection, src)
      const { error } = await this.sb.from(TABLES[collection]).insert(row)
      if (error) throw error
    }, { op: 'create', collection })
  }

  async update<C extends CollectionName>(
    collection: C,
    id: string,
    patch: Partial<Db[C][number]>,
  ): Promise<void> {
    await this.guard(async () => {
      const row = toDbRow(collection, patch as Record<string, unknown>)
      const { error } = await this.sb.from(TABLES[collection]).update(row).eq('id', id)
      if (error) throw error
    }, { op: 'update', collection, id })
  }

  async remove<C extends CollectionName>(collection: C, id: string): Promise<void> {
    await this.guard(async () => {
      const { error } = await this.sb.from(TABLES[collection]).delete().eq('id', id)
      if (error) throw error
    }, { op: 'remove', collection, id })
  }

  // ---------- Opérations atomiques (RPC) ----------

  private async rpc<T>(name: string, params: Record<string, unknown>): Promise<T> {
    const clean = cleanRpcParams(name, params)
    const { data, error } = await this.sb.rpc(name, clean)
    if (error) {
      // Journalise la fonction et les paramètres envoyés (pas de secrets).
      console.error(`[rpc:${name}]`, clean, error)
      throw error
    }
    return (Array.isArray(data) ? data[0] : data) as T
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
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('record_production', {
        p_band_id: input.bandId,
        p_date: input.date,
        p_egg_color: input.eggColor ?? null,
        p_trays: input.trays,
        p_loose_eggs: input.looseEggs,
        p_broken_eggs: input.brokenEggs,
        p_entry_id: input.entryId ?? null,
      })
      return fromDbRow('productionEntries', row)
    })
  }

  async createSale(
    input: SaleInput & {
      payment?: { amountFcfa: number; method: Payment['method']; note: string } | null
    },
  ): Promise<Sale> {
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('create_sale', {
        p_date: input.date,
        p_client_id: input.clientId,
        p_channel: input.channel,
        p_note: input.note,
        p_lines: input.lines.map((l) => ({
          bandId: l.bandId,
          eggColor: l.eggColor ?? null,
          trays: l.trays,
          looseEggs: l.looseEggs,
          unitPriceFcfa: l.unitPriceFcfa,
        })),
        p_payment: input.payment
          ? {
              amountFcfa: input.payment.amountFcfa,
              method: input.payment.method,
              note: input.payment.note,
            }
          : null,
      })
      return fromDbRow('sales', row)
    })
  }

  async updateSale(saleId: string, input: SaleInput): Promise<void> {
    await this.guard(async () => {
      await this.rpc('update_sale', {
        p_sale_id: saleId,
        p_date: input.date,
        p_client_id: input.clientId,
        p_channel: input.channel,
        p_note: input.note,
        p_lines: input.lines.map((l) => ({
          bandId: l.bandId,
          eggColor: l.eggColor ?? null,
          trays: l.trays,
          looseEggs: l.looseEggs,
          unitPriceFcfa: l.unitPriceFcfa,
        })),
      })
    })
  }

  async deleteSale(saleId: string): Promise<void> {
    await this.guard(async () => {
      await this.rpc('delete_sale', { p_sale_id: saleId })
    })
  }

  async receivePayment(input: {
    clientId: string
    amountFcfa: number
    date: string
    method: Payment['method']
    note: string
  }): Promise<Payment> {
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('receive_payment', {
        p_client_id: input.clientId,
        p_amount: input.amountFcfa,
        p_date: input.date,
        p_method: input.method,
        p_note: input.note,
      })
      return fromDbRow('payments', row)
    })
  }

  async recordExpense(input: {
    date: string
    categoryId: string
    amountFcfa: number
    note: string
    bandId: string | null
    recurrence: Expense['recurrence']
  }): Promise<Expense> {
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('record_expense', {
        p_date: input.date,
        p_category_id: input.categoryId,
        p_amount: input.amountFcfa,
        p_note: input.note,
        p_band_id: input.bandId,
        p_recurrence: input.recurrence,
      })
      return fromDbRow('expenses', row)
    })
  }

  async postDueExpense(
    sourceId: string,
    input: { date: string; amountFcfa: number },
  ): Promise<Expense> {
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('post_due_expense', {
        p_source_id: sourceId,
        p_date: input.date,
        p_amount: input.amountFcfa,
      })
      return fromDbRow('expenses', row)
    })
  }

  async recordSupplyEntry(input: {
    itemId: string
    qty: number
    date: string
    unitCost: number | null
    note: string
    expense?: { categoryId: string; amountFcfa: number; note: string } | null
  }): Promise<void> {
    await this.guard(async () => {
      await this.rpc('record_supply_entry', {
        p_item_id: input.itemId,
        p_qty: input.qty,
        p_date: input.date,
        p_unit_cost: input.unitCost,
        p_note: input.note,
        p_expense: input.expense
          ? {
              categoryId: input.expense.categoryId,
              amountFcfa: input.expense.amountFcfa,
              note: input.expense.note,
            }
          : null,
      })
    })
  }

  async recordSupplyExit(input: {
    itemId: string
    qty: number
    kind: 'sortie' | 'perte' | 'ajustement'
    date: string
    bandId: string | null
    note: string
  }): Promise<void> {
    await this.guard(async () => {
      await this.rpc('record_supply_exit', {
        p_item_id: input.itemId,
        p_qty: input.qty,
        p_kind: input.kind,
        p_date: input.date,
        p_band_id: input.bandId,
        p_note: input.note,
      })
    })
  }

  async recordFabrication(input: {
    productItemId: string
    qty: number
    date: string
    lines: { itemId: string; qty: number }[]
    note: string
  }): Promise<void> {
    await this.guard(async () => {
      await this.rpc('record_fabrication', {
        p_product_item_id: input.productItemId,
        p_qty: input.qty,
        p_date: input.date,
        p_lines: input.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
        p_note: input.note,
      })
    })
  }

  async startIncubation(input: {
    bandId: string
    eggColor?: import('./types').EggColor | null
    eggsSet: number
    startedOn: string
    incubationDays: number
    note: string
  }): Promise<Incubation> {
    return this.guard(async () => {
      const row = await this.rpc<Record<string, unknown>>('start_incubation', {
        p_band_id: input.bandId,
        p_egg_color: input.eggColor ?? null,
        p_eggs_set: input.eggsSet,
        p_started_on: input.startedOn,
        p_incubation_days: input.incubationDays,
        p_note: input.note,
      })
      return fromDbRow('incubations', row)
    })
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
    await this.guard(async () => {
      await this.rpc('finish_incubation', {
        p_incubation_id: incubationId,
        p_fertile_count: input.fertileCount ?? null,
        p_hatched_count: input.hatchedCount ?? null,
        p_hatch_on: input.hatchOn ?? null,
        p_band_name: input.band?.name ?? null,
        p_note: input.note ?? null,
      })
    })
  }

  // ---------- Sauvegarde ----------

  async exportBackup(): Promise<unknown> {
    return this.guard(async () => {
      const data: Record<string, unknown> = {}
      for (const name of COLLECTION_NAMES) {
        data[name] = await this.listRaw(name)
      }
      data.settings = await this.getSettingsRow()
      data.seededAt = null
      return {
        app: 'farm-manager',
        schemaVersion: DB_VERSION,
        exportedAt: new Date().toISOString(),
        data,
      }
    })
  }

  /**
   * Restauration : upsert par id dans l'ordre des dépendances, par lots,
   * avec progression. Relançable sans doublons. Les identifiants non-uuid
   * des anciennes sauvegardes locales (production, mouvements) sont
   * régénérés et les références (source_id) recâblées.
   */
  async importBackup(
    data: unknown,
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    await this.guard(async () => {
      const rec = data as { schemaVersion?: number; data?: Record<string, unknown> }
      if (!rec || typeof rec !== 'object' || !rec.data || typeof rec.data !== 'object') {
        throw new Error('Fichier de sauvegarde invalide.')
      }
      const d = rec.data
      const isObj = (v: unknown) => v !== null && typeof v === 'object'
      for (const k of IMPORT_ORDER) {
        if (d[k] !== undefined && !Array.isArray(d[k])) {
          throw new Error(`Collection invalide : ${k}.`)
        }
      }
      if (d.settings !== undefined && !isObj(d.settings)) {
        throw new Error('Paramètres invalides dans la sauvegarde.')
      }

      // Prépare les lignes : camelCase → snake_case typé (toDbRow).
      // Les identifiants non-uuid des anciennes sauvegardes sont régénérés
      // et leur correspondance est mémorisée pour recâbler les références
      // (source_id des mouvements, expense_id, band_id…). IMPORT_ORDER
      // garantit que les tables parentes sont traitées avant les enfants.
      const rowsByCollection = new Map<CollectionName, Record<string, unknown>[]>()
      const regenIdMap = new Map<string, string>()

      for (const name of IMPORT_ORDER) {
        const arr = Array.isArray(d[name]) ? (d[name] as Record<string, unknown>[]) : []
        const spec = COLS[name]
        rowsByCollection.set(
          name,
          arr.map((item) => {
            const snake = toSnakeRecord(item)
            // Recâble ou régénère les références uuid non conformes.
            for (const [key, raw] of Object.entries(snake)) {
              if (raw === null || raw === undefined || raw === '') continue
              const kind = spec[key]?.[0]
              if (kind !== 'uuid' && kind !== 'uuidNull') continue
              if (typeof raw !== 'string' || UUID_RE.test(raw)) continue
              const mapped = regenIdMap.get(raw)
              if (mapped) {
                snake[key] = mapped
              } else if (key === 'id') {
                const nid = crypto.randomUUID()
                regenIdMap.set(raw, nid)
                snake[key] = nid
              } else if (kind === 'uuidNull') {
                // Référence facultative irrécupérable : pas de FK.
                snake[key] = null
              }
              // uuid obligatoire non mappé : on laisse → erreur claire.
            }
            return toDbRow(name, snake)
          }),
        )
      }

      // Couleur de lot : les anciennes sauvegardes n'ont pas egg_color.
      // On la déduit de la couleur de la bande (importée ou déjà en base),
      // comme le fait la migration locale v3 → v4.
      const bandColor = new Map<string, string>()
      for (const b of rowsByCollection.get('bands') ?? []) {
        if (typeof b.id === 'string' && typeof b.egg_color === 'string') {
          bandColor.set(b.id, b.egg_color)
        }
      }
      const lotCollections: CollectionName[] = [
        'productionEntries',
        'eggMovements',
        'saleLines',
        'priceChanges',
      ]
      const needsBandLookup = lotCollections.some((n) =>
        (rowsByCollection.get(n) ?? []).some(
          (r) => !r.egg_color && typeof r.band_id === 'string' && !bandColor.has(r.band_id),
        ),
      )
      if (needsBandLookup) {
        const { data: remoteBands, error: bandsErr } = await this.sb
          .from('bands')
          .select('id, egg_color')
        if (bandsErr) throw new Error(toFrenchError(bandsErr))
        for (const b of (remoteBands ?? []) as { id: string; egg_color: string }[]) {
          bandColor.set(b.id, b.egg_color)
        }
      }
      for (const name of lotCollections) {
        for (const r of rowsByCollection.get(name) ?? []) {
          if (r.egg_color) continue
          const c = typeof r.band_id === 'string' ? bandColor.get(r.band_id) : undefined
          r.egg_color = c === 'roux' || c === 'blanc' ? c : 'blanc'
        }
      }

      // Upsert par lots, dans l'ordre des dépendances.
      const total = IMPORT_ORDER.reduce(
        (acc, n) => acc + (rowsByCollection.get(n)?.length ?? 0),
        0,
      )
      let done = 0
      onProgress?.(0, total)

      for (const name of IMPORT_ORDER) {
        const rows = rowsByCollection.get(name) ?? []
        const table = TABLES[name]
        for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
          const chunk = rows.slice(i, i + UPSERT_CHUNK)
          const { error } = await this.sb.from(table).upsert(chunk, { onConflict: 'id' })
          if (error) {
            throw new Error(
              `Import interrompu à « ${name} » (lignes ${i + 1}–${Math.min(i + UPSERT_CHUNK, rows.length)}) : ${toFrenchError(error)}`,
            )
          }
          done += chunk.length
          onProgress?.(done, total)
        }
      }

      // Paramètres : fusion comme le mode local.
      if (isObj(d.settings)) {
        const current = await this.getSettingsRow()
        const s = d.settings as Partial<Settings>
        await this.set('settings', {
          eggsPerTray: Number(s.eggsPerTray ?? current.eggsPerTray) || current.eggsPerTray,
          farmName: String(s.farmName ?? current.farmName),
          incubationEnabled: Boolean(s.incubationEnabled ?? current.incubationEnabled),
        })
      }
    })
  }

  async clear(): Promise<void> {
    await this.guard(async () => {
      // Ordre enfants → parents (les cascades font le reste).
      const order: CollectionName[] = [
        'paymentAllocations',
        'saleLines',
        'supplyMovements',
        'eggMovements',
        'payments',
        'sales',
        'productionEntries',
        'headcountChanges',
        'priceChanges',
        'farmEvents',
        'expenses',
        'expenseCategories',
        'cashMovements',
        'cashCounts',
        'reminders',
        'incubations',
        'supplyItems',
        'clients',
        'bands',
      ]
      for (const name of order) {
        const { error } = await this.sb.from(TABLES[name]).delete().not('id', 'is', null)
        if (error) throw error
      }
    })
  }

  // ---------- Temps réel (Realtime) ----------

  private refreshQuietly(collection: CollectionName, callback: (items: never[]) => void) {
    void this.listRaw(collection)
      .then((items) => callback(items as never[]))
      .catch((err) => console.error('Realtime refresh', collection, err))
  }

  private startPolling(collection: CollectionName, callback: (items: never[]) => void) {
    if (this.pollers.has(collection)) return
    const timer = setInterval(() => {
      this.refreshQuietly(collection, callback)
    }, POLL_MS)
    this.pollers.set(collection, timer)
    // Rechargement immédiat pour rattraper le retard.
    this.refreshQuietly(collection, callback)
  }

  subscribe<C extends CollectionName>(
    collection: C,
    callback: (items: Db[C]) => void,
  ): () => void {
    const table = TABLES[collection]
    const key = `${table}:${Math.random().toString(36).slice(2)}`
    const cb = callback as (items: never[]) => void

    const channel = this.sb
      .channel(`farm-${table}-${key}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => this.refreshQuietly(collection, cb),
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.startPolling(collection, cb)
        }
      })

    this.channels.set(key, channel)

    return () => {
      this.channels.delete(key)
      void this.sb.removeChannel(channel)
      // Le polling est partagé par collection : on l'arrête quand plus
      // aucun abonné ne reste sur cette table.
      const stillUsed = [...this.channels.keys()].some((k) => k.startsWith(`${table}:`))
      if (!stillUsed) {
        const t = this.pollers.get(collection)
        if (t) {
          clearInterval(t)
          this.pollers.delete(collection)
        }
      }
    }
  }

  subscribeSettings(callback: (settings: Db['settings']) => void): () => void {
    const key = `app_settings:${Math.random().toString(36).slice(2)}`
    const channel = this.sb
      .channel(`farm-settings-${key}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings' },
        () => {
          void this.getSettingsRow()
            .then(callback)
            .catch((err) => console.error('Realtime settings', err))
        },
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          // Repli : rechargement des réglages toutes les 30 s.
          const timer = setInterval(() => {
            void this.getSettingsRow()
              .then(callback)
              .catch(() => {})
          }, POLL_MS)
          // Le timer est récupéré à la désinscription via une propriété.
          ;(channel as unknown as { __poll?: ReturnType<typeof setInterval> }).__poll = timer
        }
      })
    this.channels.set(key, channel)
    return () => {
      this.channels.delete(key)
      const poll = (channel as unknown as { __poll?: ReturnType<typeof setInterval> }).__poll
      if (poll) clearInterval(poll)
      void this.sb.removeChannel(channel)
    }
  }
}
