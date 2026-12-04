import type { SupabaseClient } from '@supabase/supabase-js'
import type { LocalDataStore } from './localStore'
import type { CollectionName, Db, Settings } from './types'
import {
  IMPORT_ORDER,
  TABLES,
  fromDbRow,
  rowFingerprint,
  toDbRow,
  toFrenchError,
} from './supabaseStore'
import { idbGet, idbSet } from './idb'
import { syncBus, type SyncLogEntry } from './syncState'

/**
 * Moteur de synchronisation hors-ligne ↔ Supabase.
 *
 * Stratégie : « état partagé » (state-based sync), pas de file
 * d'opérations rejouées. Le serveur fait foi pour les données que
 * l'appareil n'a pas modifiées ; les modifications locales sont
 * poussées par upsert/delete sur la clé primaire (id uuid), dans
 * l'ordre des dépendances (IMPORT_ORDER). Toutes les écritures sont
 * idempotentes : une synchronisation peut être retentée sans risque
 * de doublon.
 *
 * Résolution des conflits (deux appareils ont modifié la même ligne
 * pendant la même fenêtre hors-ligne) : la version LOCALE est
 * prioritaire et le conflit est journalisé. C'est un choix
 * documenté : pour une exploitation agricole, ne pas perdre la saisie
 * de l'utilisateur courant prime sur la réécriture par un pair.
 *
 * Un « instantané » (snapshot) de l'état serveur connu est conservé
 * dans IndexedDB : c'est lui qui permet de savoir ce qui a changé
 * de chaque côté et ce qui reste à synchroniser.
 */

const META_KEY = 'sync:meta'
const UPSERT_CHUNK = 200
const DELETE_CHUNK = 200
const POLL_MS = 60_000
const MAX_LOG = 50

interface SyncMeta {
  /** État serveur connu au dernier sync réussi (objets camelCase). */
  snapshot: Partial<Db> | null
  lastSyncAt: string | null
  syncedTotal: number
  errorLog: SyncLogEntry[]
}

const DEFAULT_META: SyncMeta = {
  snapshot: null,
  lastSyncAt: null,
  syncedTotal: 0,
  errorLog: [],
}

/** Réglages par défaut : sert à distinguer « jamais personnalisés » d'une vraie modification locale. */
const DEFAULT_SETTINGS: Settings = { eggsPerTray: 30, farmName: 'Ferme Avicole', incubationEnabled: false }

const COLLECTIONS: CollectionName[] = [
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

function rowId(item: unknown): string {
  return String((item as { id?: unknown }).id ?? '')
}

function byId<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((i) => [i.id, i]))
}

function fp<C extends CollectionName>(collection: C, item: unknown): string {
  return rowFingerprint(collection, item as Record<string, unknown>)
}

function settingsFp(s: Settings): string {
  return JSON.stringify([s.eggsPerTray, s.farmName, Boolean(s.incubationEnabled)])
}

interface MergeResult {
  /** État fusionné à appliquer localement. */
  local: Partial<Record<CollectionName, { id: string }[]>>
  settings: Settings | null
  /** Lignes locales à pousser (upsert). */
  pushRows: Partial<Record<CollectionName, { id: string }[]>>
  /** Ids à supprimer côté serveur. */
  deleteIds: Partial<Record<CollectionName, string[]>>
  /** Version « serveur » de chaque ligne conservée (pour le snapshot). */
  snapRows: Partial<Record<CollectionName, { id: string }[]>>
  conflicts: string[]
  /** Vrai si les paramètres locaux doivent être poussés. */
  pushSettings?: boolean
}

export class SyncEngine {
  private readonly sb: SupabaseClient
  private readonly store: LocalDataStore
  private meta: SyncMeta = { ...DEFAULT_META }
  private syncing = false
  private syncPromise: Promise<void> | null = null
  private requestTimer: ReturnType<typeof setTimeout> | null = null
  private pendingTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(sb: SupabaseClient, store: LocalDataStore) {
    this.sb = sb
    this.store = store
  }

  /** Chargement du méta + abonnements aux déclencheurs. */
  async init(): Promise<void> {
    try {
      const saved = await idbGet<SyncMeta>(META_KEY)
      if (saved && typeof saved === 'object') {
        this.meta = { ...DEFAULT_META, ...saved, errorLog: saved.errorLog ?? [] }
      }
    } catch {
      /* meta illisible : on repart d'un snapshot vide */
    }
    syncBus.set({
      lastSyncAt: this.meta.lastSyncAt,
      syncedTotal: this.meta.syncedTotal,
      errorCount: this.meta.errorLog.length,
      lastError: this.meta.errorLog.at(-1)?.message ?? null,
    })
    this.refreshPending()

    const kick = () => this.requestSync()
    window.addEventListener('online', kick)
    window.addEventListener('offline', () => {
      syncBus.set({ online: false, phase: 'offline' })
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') kick()
    })
    window.addEventListener('focus', kick)
    const poll = setInterval(kick, POLL_MS)
    // Premières synchronisations dès que la session est prête.
    kick()
    void this.sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
        this.requestSync()
      }
    })
    // Stocke le timer pour pouvoir l'arrêter proprement si besoin.
    ;(this as unknown as { __poll?: ReturnType<typeof setInterval> }).__poll = poll
  }

  dispose(): void {
    this.disposed = true
    if (this.requestTimer) clearTimeout(this.requestTimer)
    if (this.pendingTimer) clearTimeout(this.pendingTimer)
    const poll = (this as unknown as { __poll?: ReturnType<typeof setInterval> }).__poll
    if (poll) clearInterval(poll)
  }

  /** Demande une synchronisation (débouncée pour les mutations en rafale). */
  requestSync(): void {
    if (this.disposed) return
    syncBus.set({ online: navigator.onLine })
    if (!navigator.onLine) {
      syncBus.set({ phase: 'offline' })
      return
    }
    if (this.requestTimer) clearTimeout(this.requestTimer)
    this.requestTimer = setTimeout(() => {
      this.requestTimer = null
      void this.syncNow()
    }, 1500)
  }

  /** Recalcule le nombre de modifications locales en attente (local seulement). */
  refreshPending(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer)
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null
      void this.computePending().then((pending) => syncBus.set({ pending }))
    }, 800)
  }

  private async computePending(): Promise<number> {
    try {
      const local = await this.store.dumpDb()
      const snap = this.meta.snapshot
      if (!snap) {
        // Jamais synchronisé : tout le contenu local est candidat à la
        // poussée (le serveur sera de toute façon interrogé au sync).
        let n = 0
        for (const c of COLLECTIONS) n += local[c].length
        return n
      }
      let n = 0
      for (const c of COLLECTIONS) {
        const L = byId(local[c] as { id: string }[])
        const S = byId((snap[c] ?? []) as { id: string }[])
        for (const [id, item] of L) {
          const s = S.get(id)
          if (!s || fp(c, item) !== fp(c, s)) n++
        }
        for (const id of S.keys()) {
          if (!L.has(id)) n++
        }
      }
      if (settingsFp(local.settings) !== settingsFp(snap.settings ?? local.settings)) n++
      return n
    } catch {
      return syncBus.getState().pending
    }
  }

  // ------------------------------------------------------------------
  // Lecture distante
  // ------------------------------------------------------------------

  private async pullCollection<C extends CollectionName>(c: C): Promise<Db[C]> {
    const { data, error } = await this.sb
      .from(TABLES[c])
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    if (error) throw error
    const rows = ((data ?? []) as Record<string, unknown>[]).map((r) => fromDbRow(c, r)) as Db[C]
    if (c === 'payments') {
      for (const p of rows as unknown as { clientId?: string | null }[]) {
        if (p.clientId === null || p.clientId === undefined) p.clientId = ''
      }
    }
    return rows
  }

  private async pullRemote(): Promise<Db> {
    const remote = {} as Record<string, unknown>
    // Lectures parallèles : 19 tables en une seule vague de requêtes.
    const entries = await Promise.all(
      COLLECTIONS.map(async (c) => [c, await this.pullCollection(c)] as const),
    )
    for (const [c, rows] of entries) remote[c] = rows
    const { data, error } = await this.sb
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
    if (error) throw error
    const row = (data ?? {}) as Record<string, unknown>
    remote.settings = {
      eggsPerTray: Number(row.eggs_per_tray ?? 30),
      farmName: String(row.farm_name ?? 'Ferme Avicole'),
      incubationEnabled: Boolean(row.incubation_enabled ?? false),
    }
    remote.seededAt = null
    return remote as unknown as Db
  }

  // ------------------------------------------------------------------
  // Fusion locale / distante / snapshot
  // ------------------------------------------------------------------

  private merge(local: Db, remote: Db, snap: Partial<Db> | null): MergeResult {
    const result: MergeResult = {
      local: {},
      settings: null,
      pushRows: {},
      deleteIds: {},
      snapRows: {},
      conflicts: [],
    }

    for (const c of COLLECTIONS) {
      const L = byId(local[c] as { id: string }[])
      const R = byId(remote[c] as { id: string }[])
      const S = snap ? byId((snap[c] ?? []) as { id: string }[]) : new Map<string, never>()
      const merged: { id: string }[] = []
      const push: { id: string }[] = []
      const dels: string[] = []
      const snapOut: { id: string }[] = []

      const ids = new Set([...L.keys(), ...R.keys()])
      for (const id of ids) {
        const l = L.get(id)
        const r = R.get(id)
        const s = S.get(id)

        if (l && !r) {
          // Présent localement, absent du serveur.
          if (s && fp(c, l) === fp(c, s)) {
            // Le serveur l'a supprimé et nous n'y avons pas touché → on accepte.
            continue
          }
          // Nouveau local OU modifié après suppression distante → on garde et pousse.
          merged.push(l)
          push.push(l)
          snapOut.push(l)
          if (s) result.conflicts.push(`${c}:${id} (modifiée localement, supprimée sur le serveur)`)
          continue
        }

        if (!l && r) {
          // Présent sur le serveur, absent localement.
          if (s) {
            if (fp(c, r) === fp(c, s)) {
              // Supprimé localement, inchangé sur le serveur → suppression à pousser.
              dels.push(id)
              continue
            }
            // Supprimé localement mais modifié par un pair → on conserve la version serveur.
            merged.push(r)
            snapOut.push(r)
            result.conflicts.push(`${c}:${id} (supprimée localement, modifiée sur le serveur)`)
            continue
          }
          // Nouvelle ligne créée par un pair → on l'adopte.
          merged.push(r)
          snapOut.push(r)
          continue
        }

        // Présent des deux côtés (l et r sont définis : l'id vient de
        // l'union des clés et les cas unilatéraux sont traités ci-dessus).
        if (!l || !r) continue
        const lf = fp(c, l)
        const rf = fp(c, r)
        if (lf === rf) {
          merged.push(l)
          snapOut.push(r)
          continue
        }
        const sf = s ? fp(c, s) : null
        if (s && lf === sf) {
          // Seul le serveur a changé → on prend la version distante.
          merged.push(r)
          snapOut.push(r)
          continue
        }
        if (s && rf === sf) {
          // Seule la version locale a changé → on pousse.
          merged.push(l)
          push.push(l)
          snapOut.push(l)
          continue
        }
        // Conflit (ou absence de référence) : priorité locale, journalisé.
        merged.push(l)
        push.push(l)
        snapOut.push(l)
        result.conflicts.push(`${c}:${id}`)
      }

      if (merged.length > 0 || (local[c] as unknown[]).length > 0 || (remote[c] as unknown[]).length > 0) {
        result.local[c] = merged
        result.snapRows[c] = snapOut
      }
      if (push.length > 0) result.pushRows[c] = push
      if (dels.length > 0) result.deleteIds[c] = dels
    }

    // Paramètres : même logique, objet unique.
    const ls = settingsFp(local.settings)
    const rs = settingsFp(remote.settings)
    const ss = snap?.settings ? settingsFp(snap.settings) : null
    let pushSettings = false
    if (ls === rs) {
      result.settings = remote.settings
    } else if (ss !== null && ls === ss) {
      // Seul le serveur a changé → on prend la version distante.
      result.settings = remote.settings
    } else if (ss !== null && rs === ss) {
      // Seule la version locale a changé → on pousse.
      result.settings = local.settings
      pushSettings = true
    } else if (ss === null) {
      // Première synchronisation : le serveur fait foi, sauf si les
      // réglages locaux ont été personnalisés (≠ défauts).
      const isDefault = settingsFp(DEFAULT_SETTINGS) === ls
      if (!isDefault && ls !== rs) {
        result.settings = local.settings
        pushSettings = true
        result.conflicts.push('settings (première synchronisation)')
      } else {
        result.settings = remote.settings
      }
    } else {
      // Les deux côtés ont changé → priorité locale, journalisé.
      result.settings = local.settings
      pushSettings = true
      result.conflicts.push('settings')
    }
    result.pushSettings = pushSettings
    return result
  }

  // ------------------------------------------------------------------
  // Poussée vers le serveur
  // ------------------------------------------------------------------

  private async pushCollection(
    c: CollectionName,
    items: { id: string }[],
  ): Promise<{ okIds: Set<string>; failed: SyncLogEntry[] }> {
    const okIds = new Set<string>()
    const failed: SyncLogEntry[] = []
    const table = TABLES[c]
    // Conversion ligne par ligne : une ligne invalide n'empêche pas les autres.
    const rows: { row: Record<string, unknown>; id: string }[] = []
    for (const item of items) {
      try {
        const row = toDbRow(c, item as unknown as Record<string, unknown>)
        rows.push({ row, id: rowId(item) })
      } catch (err) {
        failed.push({
          at: new Date().toISOString(),
          message: `${c} ${rowId(item)} : ${toFrenchError(err)}`,
        })
      }
    }

    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      const chunk = rows.slice(i, i + UPSERT_CHUNK)
      const { error } = await this.sb
        .from(table)
        .upsert(chunk.map((x) => x.row), { onConflict: 'id' })
      if (!error) {
        for (const x of chunk) okIds.add(x.id)
        continue
      }
      // Échec du lot : on isole la ligne fautive une par une.
      for (const x of chunk) {
        const { error: rowErr } = await this.sb.from(table).upsert(x.row, { onConflict: 'id' })
        if (rowErr) {
          failed.push({
            at: new Date().toISOString(),
            message: `${c} ${x.id} : ${toFrenchError(rowErr)}`,
          })
        } else {
          okIds.add(x.id)
        }
      }
    }
    return { okIds, failed }
  }

  private async deleteCollection(
    c: CollectionName,
    ids: string[],
  ): Promise<{ failed: SyncLogEntry[] }> {
    const failed: SyncLogEntry[] = []
    const table = TABLES[c]
    for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
      const chunk = ids.slice(i, i + DELETE_CHUNK)
      const { error } = await this.sb.from(table).delete().in('id', chunk)
      if (error) {
        failed.push({
          at: new Date().toISOString(),
          message: `${c} (suppression) : ${toFrenchError(error)}`,
        })
      }
    }
    return { failed }
  }

  // ------------------------------------------------------------------
  // Synchronisation complète
  // ------------------------------------------------------------------

  async syncNow(): Promise<void> {
    if (this.syncing) return this.syncPromise ?? undefined
    if (!navigator.onLine) {
      syncBus.set({ phase: 'offline' })
      return
    }
    this.syncing = true
    syncBus.set({ syncing: true, phase: 'syncing' })
    this.syncPromise = this.doSync()
      .catch((err) => {
        const message = toFrenchError(err)
        if (!navigator.onLine) {
          // Coupure réseau : pas une erreur applicative, on attend le retour.
          syncBus.set({ phase: 'offline' })
          return
        }
        this.logError(message)
        syncBus.set({ phase: 'error', lastError: message })
      })
      .finally(() => {
        this.syncing = false
        this.syncPromise = null
        syncBus.set({ syncing: false })
        this.refreshPending()
      })
    return this.syncPromise
  }

  private async doSync(): Promise<void> {
    // Session exigée : sans elle, aucune lecture/écriture n'est permise.
    const { data: sessionData } = await this.sb.auth.getSession()
    if (!sessionData.session) {
      syncBus.set({ phase: 'no-session' })
      return
    }

    // Ordre important : le pull réseau peut durer des secondes. On
    // charge l'état local APRÈS, juste avant la fusion : entre le
    // dump et l'application de la fusion il n'y a que du code
    // synchrone, donc aucune saisie utilisateur ne peut être perdue.
    const remote = await this.pullRemote()
    const local = await this.store.dumpDb()
    const snap = this.meta.snapshot
    const merged = this.merge(local, remote, snap)

    for (const conflict of merged.conflicts) {
      this.logError(`Conflit de synchronisation : ${conflict} (version locale conservée)`)
    }

    // Applique la fusion côté local AVANT la poussée : l'utilisateur voit
    // immédiatement l'union des données, même si le push échoue ensuite.
    const collectionsPatch: Partial<Record<CollectionName, { id: string }[]>> = {}
    for (const c of COLLECTIONS) {
      const next = merged.local[c]
      if (!next) continue
      const current = local[c] as { id: string }[]
      // N'applique que si différent (évite de notifier pour rien).
      if (next.length !== current.length || next.some((r, i) => rowId(r) !== rowId(current[i]))) {
        collectionsPatch[c] = next as never
      }
    }
    if (Object.keys(collectionsPatch).length > 0) {
      await this.store.replaceCollections(collectionsPatch)
    }
    if (merged.settings && settingsFp(merged.settings) !== settingsFp(local.settings)) {
      await this.store.set('settings', merged.settings)
    }

    // Snapshot mis à jour au fil de l'eau : seules les collections
    // effectivement synchronisées sont mémorisées.
    const newSnap: Db = { ...(snap ?? ({} as Db)) } as Db
    if (!newSnap.bands) {
      // Premier sync : le snapshot démarre vide, on le construit.
      for (const c of COLLECTIONS) (newSnap as unknown as Record<string, unknown>)[c] = []
    }
    let pushedCount = 0
    let hadFailure = false

    for (const c of IMPORT_ORDER) {
      const snapRows = merged.snapRows[c] ?? []
      const pushItems = merged.pushRows[c] ?? []

      // 1) Suppressions : traitées dans une passe séparée inversée
      //    (enfants → parents) après tous les upserts.

      // 2) Upserts dans l'ordre des dépendances.
      if (pushItems.length > 0) {
        try {
          const { okIds, failed } = await this.pushCollection(c, pushItems)
          for (const f of failed) this.logError(f.message)
          // Snapshot = lignes confirmées + lignes non modifiées.
          const pushIds = new Set(pushItems.map((p) => p.id))
          const confirmed = snapRows.filter((r) => !pushIds.has(r.id) || okIds.has(r.id))
          ;(newSnap as unknown as Record<string, unknown>)[c] = confirmed
          pushedCount += okIds.size
          if (failed.length > 0) hadFailure = true
        } catch (err) {
          this.logError(`${c} : ${toFrenchError(err)}`)
          hadFailure = true
          // Snapshot inchangé pour cette collection → retentative plus tard.
          continue
        }
      } else {
        ;(newSnap as unknown as Record<string, unknown>)[c] = snapRows
      }
    }

    // Suppressions dans l'ordre inverse des dépendances (enfants → parents).
    const reverseOrder = [...IMPORT_ORDER].reverse()
    const failedDeleteIds = new Map<CollectionName, Set<string>>()
    for (const c of reverseOrder) {
      const ids = merged.deleteIds[c] ?? []
      if (ids.length === 0) continue
      try {
        const { failed } = await this.deleteCollection(c, ids)
        for (const f of failed) this.logError(f.message)
        if (failed.length === 0) {
          pushedCount += ids.length
        } else {
          hadFailure = true
          const set = new Set(failedDeleteIds.get(c) ?? [])
          // deleteCollection signale un échec par lot : on conserve tout
          // le lot comme non confirmé pour rester conservateur.
          for (const id of ids) set.add(id)
          failedDeleteIds.set(c, set)
        }
      } catch (err) {
        this.logError(`${c} (suppression) : ${toFrenchError(err)}`)
        hadFailure = true
        failedDeleteIds.set(c, new Set(ids))
      }
    }

    // Les suppressions non confirmées doivent rester dans le snapshot :
    // sinon les lignes « ressusciteraient » comme nouveautés distantes
    // à la prochaine synchronisation.
    if (snap) {
      for (const [c, ids] of failedDeleteIds) {
        const oldRows = ((snap[c] ?? []) as { id: string }[]).filter((r) => ids.has(r.id))
        if (oldRows.length === 0) continue
        const cur = ((newSnap as unknown as Record<string, unknown>)[c] ?? []) as { id: string }[]
        const have = new Set(cur.map((r) => r.id))
        ;(newSnap as unknown as Record<string, unknown>)[c] = [...cur, ...oldRows.filter((r) => !have.has(r.id))]
      }
    }

    // Paramètres.
    const wantPushSettings = merged.pushSettings === true
    if (merged.settings && wantPushSettings) {
      try {
        const s = merged.settings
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
        newSnap.settings = merged.settings
        pushedCount++
      } catch (err) {
        this.logError(`settings : ${toFrenchError(err)}`)
        hadFailure = true
      }
    } else if (merged.settings) {
      newSnap.settings = merged.settings
    }

    newSnap.seededAt = null
    this.meta.snapshot = newSnap
    if (!hadFailure) {
      this.meta.lastSyncAt = new Date().toISOString()
    }
    this.meta.syncedTotal += pushedCount
    this.meta.errorLog = this.meta.errorLog.slice(-MAX_LOG)
    await idbSet(META_KEY, this.meta)
    syncBus.set({
      phase: hadFailure ? 'error' : 'idle',
      lastSyncAt: this.meta.lastSyncAt,
      syncedTotal: this.meta.syncedTotal,
      errorCount: this.meta.errorLog.length,
      lastError: this.meta.errorLog.at(-1)?.message ?? null,
    })
  }

  private logError(message: string): void {
    const last = this.meta.errorLog.at(-1)
    // Déduplique : la même erreur répétée (polling toutes les 60 s)
    // ne noie pas le journal.
    if (last && last.message === message) return
    this.meta.errorLog = [...this.meta.errorLog, { at: new Date().toISOString(), message }].slice(-MAX_LOG)
    syncBus.set({
      errorCount: this.meta.errorLog.length,
      lastError: message,
      phase: 'error',
    })
  }
}
