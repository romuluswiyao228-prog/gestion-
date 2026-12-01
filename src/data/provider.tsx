import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { getStore } from './index'
import type { DataStore } from './store'
import type { Settings } from './types'
import { COLLECTIONS, DataContext, useCollection, type DataContextValue } from './hooks'

export function DataProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<DataStore | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings>({ eggsPerTray: 30, farmName: 'Ferme Avicole' })
  const loaded = useRef(false)

  const load = useCallback(() => {
    setError(null)
    let active = true
    void getStore()
      .then(async (s) => {
        if (!active) return
        setStore(s)
        if (!loaded.current) {
          loaded.current = true
          const st = await s.get('settings')
          if (active) setSettings(st)
        }
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Erreur de chargement')
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => load(), [load])

  useEffect(() => {
    if (!store) return
    return store.subscribeSettings(setSettings)
  }, [store])

  const bands = useCollection(store, 'bands')
  const productionEntries = useCollection(store, 'productionEntries')
  const eggMovements = useCollection(store, 'eggMovements')
  const headcountChanges = useCollection(store, 'headcountChanges')
  const clients = useCollection(store, 'clients')
  const sales = useCollection(store, 'sales')
  const saleLines = useCollection(store, 'saleLines')
  const payments = useCollection(store, 'payments')
  const paymentAllocations = useCollection(store, 'paymentAllocations')
  const priceChanges = useCollection(store, 'priceChanges')
  const expenses = useCollection(store, 'expenses')
  const expenseCategories = useCollection(store, 'expenseCategories')
  const cashMovements = useCollection(store, 'cashMovements')
  const cashCounts = useCollection(store, 'cashCounts')
  const farmEvents = useCollection(store, 'farmEvents')
  const supplyItems = useCollection(store, 'supplyItems')
  const supplyMovements = useCollection(store, 'supplyMovements')
  const reminders = useCollection(store, 'reminders')
  const incubations = useCollection(store, 'incubations')

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      if (!store) return
      await store.set('settings', { ...settings, ...patch })
    },
    [store, settings],
  )

  const value = useMemo<DataContextValue>(
    () => ({
      store,
      ready: store !== null,
      bands,
      productionEntries,
      eggMovements,
      headcountChanges,
      clients,
      sales,
      saleLines,
      payments,
      paymentAllocations,
      priceChanges,
      expenses,
      expenseCategories,
      cashMovements,
      cashCounts,
      farmEvents,
      supplyItems,
      supplyMovements,
      reminders,
      incubations,
      settings,
      error,
      retry: load,
      updateSettings,
    }),
    [
      store,
      error,
      load,
      bands,
      productionEntries,
      eggMovements,
      headcountChanges,
      clients,
      sales,
      saleLines,
      payments,
      paymentAllocations,
      priceChanges,
      expenses,
      expenseCategories,
      cashMovements,
      cashCounts,
      farmEvents,
      supplyItems,
      supplyMovements,
      reminders,
      incubations,
      settings,
      updateSettings,
    ],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

export { COLLECTIONS }
