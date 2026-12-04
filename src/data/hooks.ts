import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { DataStore } from './store'
import type {
  Band,
  Client,
  CollectionName,
  Db,
  EggMovement,
  Expense,
  FarmEvent,
  HeadcountChange,
  ProductionEntry,
  Sale,
  SaleLine,
  CashCount,
  CashMovement,
  ExpenseCategory,
  SupplyItem,
  SupplyMovement,
  Reminder,
  Incubation,
  Payment,
  PaymentAllocation,
  PriceChange,
  Settings,
} from './types'

export interface DataContextValue {
  store: DataStore | null
  ready: boolean
  bands: Band[]
  productionEntries: ProductionEntry[]
  eggMovements: EggMovement[]
  headcountChanges: HeadcountChange[]
  clients: Client[]
  sales: Sale[]
  saleLines: SaleLine[]
  payments: Payment[]
  paymentAllocations: PaymentAllocation[]
  priceChanges: PriceChange[]
  expenses: Expense[]
  expenseCategories: ExpenseCategory[]
  cashMovements: CashMovement[]
  cashCounts: CashCount[]
  farmEvents: FarmEvent[]
  supplyItems: SupplyItem[]
  supplyMovements: SupplyMovement[]
  reminders: Reminder[]
  incubations: Incubation[]
  settings: Settings
  /** Message d'erreur de chargement du store, null sinon. */
  error: string | null
  /** Recharge le store après une erreur. */
  retry: () => void
  updateSettings: (patch: Partial<Settings>) => Promise<void>
}

export const DataContext = createContext<DataContextValue | null>(null)

export const COLLECTIONS: CollectionName[] = [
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

export function useData(): DataContextValue {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData doit être utilisé dans un DataProvider')
  return ctx
}

export function useCollection<C extends CollectionName>(
  store: DataStore | null,
  name: C,
): Db[C] {
  const [items, setItems] = useState<Db[C]>([] as unknown as Db[C])
  const pending = useRef<Db[C] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!store) return
    let active = true
    void store
      .list(name)
      .then((data) => {
        if (active) setItems(data)
      })
      .catch(() => {
        // L'erreur est déjà signalée par le store (toast) ; on garde les données actuelles.
      })
    // Mises à jour « live » limitées à une par seconde (timer trailing).
    const unsub = store.subscribe(name, (data) => {
      pending.current = data as Db[C]
      if (timer.current === null) {
        timer.current = setTimeout(() => {
          timer.current = null
          if (pending.current !== null) {
            setItems(pending.current)
            pending.current = null
          }
        }, 1000)
      }
    })
    return () => {
      active = false
      unsub()
      if (timer.current !== null) {
        clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [store, name])
  return items
}

export function useBands(): Band[] {
  return useData().bands
}

export function useSettings(): Settings {
  return useData().settings
}

export function useProduction(range?: { from: string; to: string }): ProductionEntry[] {
  const { productionEntries } = useData()
  return useMemo(() => {
    if (!range) return productionEntries
    return productionEntries.filter((e) => e.date >= range.from && e.date <= range.to)
  }, [productionEntries, range])
}

export function useCollectionData<C extends CollectionName>(name: C): Db[C] {
  const { store } = useData()
  return useCollection(store, name)
}

/**
 * Abonnement « temps réel » à une collection du store.
 * Équivalent local des abonnements Supabase Realtime plus tard.
 */
export function useRealtime<C extends CollectionName>(
  collection: C,
  callback: (items: Db[C]) => void,
): void {
  const { store } = useData()
  const cbRef = useRef(callback)
  cbRef.current = callback
  useEffect(() => {
    if (!store) return
    return store.subscribe(collection, (items) => cbRef.current(items))
  }, [store, collection])
}
