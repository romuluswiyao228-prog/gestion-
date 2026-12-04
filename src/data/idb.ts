import type { DbBackend } from './localStore'

/**
 * Persistance IndexedDB pour le mode hors-ligne.
 * Une seule base, un seul object store « kv » :
 *  - 'db'        : la base applicative sérialisée (JSON) ;
 *  - 'db:version': version du schéma local ;
 *  - 'sync:*'    : état et instantané de synchronisation (voir syncEngine).
 * Les écritures sont sérialisées via une file d'attente pour garantir
 * l'ordre et éviter les écritures concurrentes contradictoires.
 */

const DB_NAME = 'farm-manager-offline'
const STORE = 'kv'
const DB_KEY = 'db'
const VERSION_KEY = 'db:version'
const CHANNEL = 'farm-manager-db'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB indisponible'))
      req.onblocked = () => reject(new Error('IndexedDB bloqué par un autre onglet'))
    })
  }
  return dbPromise
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode)
        const req = run(t.objectStore(STORE))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('Erreur IndexedDB'))
        t.onerror = () => reject(t.error ?? new Error('Erreur IndexedDB'))
      }),
  )
}

export function idbGet<T>(key: string): Promise<T | undefined> {
  return tx('readonly', (s) => s.get(key) as IDBRequest<T | undefined>)
}

/** Valeurs simples pour le store de synchro (snapshot = Db, state = objet). */
export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite')
    t.objectStore(STORE).put(value, key)
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error ?? new Error('Erreur IndexedDB'))
    t.onabort = () => reject(t.error ?? new Error('IndexedDB aborté'))
  })
}

export { idbGet as idbGetValue }
export { DB_KEY as IDB_DB_KEY, VERSION_KEY as IDB_VERSION_KEY }

/**
 * Backend DbBackend adossé à IndexedDB.
 * Les save() sont bufferisés : seule la dernière valeur en attente est
 * écrite, dans l'ordre, ce qui évite les races entre mutations rapides.
 */
export class IdbBackend implements DbBackend {
  private queue: Promise<void> = Promise.resolve()
  private pendingDb: string | null = null
  private pendingVersion: number | null = null
  private channel: BroadcastChannel | null = null
  private changeCallbacks = new Set<() => void>()

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL)
      this.channel.onmessage = () => {
        for (const cb of this.changeCallbacks) cb()
      }
    }
  }

  async load(): Promise<{ raw: string | null; version: number }> {
    const [raw, version] = await Promise.all([
      idbGet<string>(DB_KEY),
      idbGet<number>(VERSION_KEY),
    ])
    return { raw: raw ?? null, version: typeof version === 'number' ? version : 0 }
  }

  save(raw: string): void {
    this.pendingDb = raw
    this.enqueue()
  }

  setVersion(version: number): void {
    this.pendingVersion = version
    this.enqueue()
  }

  onChange(callback: () => void): void {
    this.changeCallbacks.add(callback)
  }

  private enqueue(): void {
    this.queue = this.queue.then(() => this.flush()).catch(() => {
      /* IndexedDB indisponible : le store passe en mode mémoire */
    })
  }

  private async flush(): Promise<void> {
    const raw = this.pendingDb
    const version = this.pendingVersion
    this.pendingDb = null
    this.pendingVersion = null
    if (raw !== null) {
      await idbSet(DB_KEY, raw)
      // Avertit les autres onglets (même mécanisme que « storage »).
      this.channel?.postMessage('changed')
    }
    if (version !== null) await idbSet(VERSION_KEY, version)
  }

  /** Force l'écriture immédiate des données en attente (tests, synchro). */
  async flushNow(): Promise<void> {
    await this.queue
  }
}
