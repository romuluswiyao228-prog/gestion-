/**
 * État de synchronisation exposé à l'interface (page Paramètres).
 * Le SyncEngine met à jour ce bus ; les composants s'y abonnent via
 * useSyncExternalStore — aucun contexte React supplémentaire requis.
 */

export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'no-session' | 'error'

export interface SyncStatus {
  /** Navigateur en ligne (navigator.onLine). */
  online: boolean
  /** Une synchronisation est en cours. */
  syncing: boolean
  /** Dernière phase atteinte. */
  phase: SyncPhase
  /** Modifications locales pas encore confirmées par le serveur. */
  pending: number
  /** Date/heure de la dernière synchronisation réussie. */
  lastSyncAt: string | null
  /** Nombre cumulé d'opérations confirmées par le serveur. */
  syncedTotal: number
  /** Nombre d'erreurs enregistrées dans le journal. */
  errorCount: number
  /** Dernier message d'erreur de synchronisation. */
  lastError: string | null
}

export interface SyncLogEntry {
  at: string
  message: string
}

export const INITIAL_SYNC_STATUS: SyncStatus = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  syncing: false,
  phase: 'idle',
  pending: 0,
  lastSyncAt: null,
  syncedTotal: 0,
  errorCount: 0,
  lastError: null,
}

type Listener = () => void

let state: SyncStatus = { ...INITIAL_SYNC_STATUS }
const listeners = new Set<Listener>()

export const syncBus = {
  getState(): SyncStatus {
    return state
  },
  set(patch: Partial<SyncStatus>) {
    state = { ...state, ...patch }
    for (const l of listeners) l()
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
