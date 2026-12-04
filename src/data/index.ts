import type { DataStore } from './store'
import { LocalDataStore, emptyDb } from './localStore'
import { OfflineDataStore } from './offlineStore'
import type { Settings } from './types'
import { getSupabase } from '../lib/supabase'

const DEFAULT_SETTINGS: Settings = { eggsPerTray: 30, farmName: 'Ferme Avicole' }

/**
 * Choix de l'implémentation du DataStore via VITE_DATA_MODE :
 * - local    : stockage local navigateur (localStorage), sans synchro ;
 * - supabase : mode hors-ligne prioritaire — données dans IndexedDB,
 *   synchronisation automatique avec Supabase au retour du réseau.
 * Mode inconnu ou variables manquantes : getStore() rejette avec un
 * message clair affiché par le provider (écran d'erreur, pas de vide).
 */
let storePromise: Promise<DataStore> | null = null

export function getStore(): Promise<DataStore> {
  if (!storePromise) {
    storePromise = (async () => {
      const mode = import.meta.env.VITE_DATA_MODE ?? 'local'
      if (mode === 'local') {
        return LocalDataStore.open(emptyDb(DEFAULT_SETTINGS))
      }
      if (mode === 'supabase') {
        return OfflineDataStore.open(getSupabase())
      }
      throw new Error(`Mode de données inconnu : ${mode} (attendu : local ou supabase)`)
    })().catch((err) => {
      storePromise = null
      throw err
    })
  }
  return storePromise
}
