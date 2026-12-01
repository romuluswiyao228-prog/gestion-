import type { DataStore } from './store'
import { LocalDataStore, emptyDb } from './localStore'
import type { Settings } from './types'

const DEFAULT_SETTINGS: Settings = { eggsPerTray: 30, farmName: 'Ferme Avicole' }

/**
 * Choix de l'implémentation du DataStore.
 * - VITE_DATA_MODE=local (défaut) : stockage local navigateur.
 * - Plus tard : VITE_DATA_MODE=supabase → une implémentation
 *   Supabase du même contrat DataStore, sans toucher aux écrans.
 * La base démarre vide : aucune donnée n'est créée automatiquement.
 */
let storePromise: Promise<DataStore> | null = null

export function getStore(): Promise<DataStore> {
  if (!storePromise) {
    storePromise = (async () => {
      const mode = import.meta.env.VITE_DATA_MODE ?? 'local'
      if (mode === 'local') {
        return LocalDataStore.open(emptyDb(DEFAULT_SETTINGS))
      }
      throw new Error(`Mode de données inconnu : ${mode}`)
    })().catch((err) => {
      storePromise = null
      throw err
    })
  }
  return storePromise
}
