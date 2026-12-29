import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Segmented } from '../components/ui/Segmented'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import { useTheme } from '../theme-context'
import { ACCENT_THEMES, useAccent } from '../accent-context'
import { formatDateFR, todayISO } from '../lib/dates'
import { dataMode } from '../lib/supabase'
import { useInstallPrompt, isChromium, isDesktop, isIOSInstall, isWindows } from '../lib/pwaInstall'
import { syncBus } from '../data/syncState'
import { IconCloudOff, IconDownload, IconSync } from '../components/layout/icons'

const BACKUP_KEY = 'farm-manager:last-backup'

/** Libellés français des collections pour le résumé d'import. */
const COLLECTION_LABELS: Record<string, string> = {
  bands: 'Bandes',
  productionEntries: 'Saisies de production',
  eggMovements: 'Mouvements d’œufs',
  clients: 'Clients',
  sales: 'Ventes',
  saleLines: 'Lignes de vente',
  payments: 'Encaissements',
  paymentAllocations: 'Répartitions de paiement',
  expenseCategories: 'Catégories de dépenses',
  expenses: 'Dépenses',
  cashMovements: 'Mouvements de caisse',
  cashCounts: 'Comptages de caisse',
  farmEvents: 'Événements',
  headcountChanges: 'Historique des effectifs',
  priceChanges: 'Historique des prix',
  supplyItems: 'Articles de stock',
  supplyMovements: 'Mouvements de stock',
  reminders: 'Rappels',
  incubations: 'Incubations',
  settings: 'Paramètres',
}

function isIOS(): boolean {
  return isIOSInstall()
}

export function SettingsPage() {
  const { store, settings, updateSettings } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [farmName, setFarmName] = useState(settings.farmName)
  const [eggsPerTray, setEggsPerTray] = useState(String(settings.eggsPerTray))
  const { install: installApp, canInstall, installed } = useInstallPrompt()
  const sync = useSyncExternalStore(syncBus.subscribe, syncBus.getState)
  const canSync = typeof store?.syncNow === 'function'
  const [lastBackup, setLastBackup] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(BACKUP_KEY)
    } catch {
      return null
    }
  })
  const fileRef = useRef<HTMLInputElement>(null)
  const [restoreSummary, setRestoreSummary] = useState<string[] | null>(null)
  const [restoreError, setRestoreError] = useState('')
  const [pendingRestore, setPendingRestore] = useState<unknown>(null)
  const [importing, setImporting] = useState(false)
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => {
    setFarmName(settings.farmName)
    setEggsPerTray(String(settings.eggsPerTray))
  }, [settings.farmName, settings.eggsPerTray])

  // Action rapide « Exporter une sauvegarde ».
  useEffect(() => {
    if (searchParams.get('action') === 'backup') {
      void exportBackup()
      setSearchParams({}, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const install = async () => {
    const outcome = await installApp()
    if (outcome === 'accepted') push('Application installée', 'success')
  }

  const syncNow = async () => {
    if (!store?.syncNow) return
    await store.syncNow()
    const phase = syncBus.getState().phase
    if (phase === 'error') push('Synchronisation incomplète : voir le journal ci-dessous', 'error')
    else if (phase === 'no-session') push('Connectez-vous pour synchroniser', 'error')
    else if (phase === 'offline') push('Hors ligne : la synchronisation reprendra au retour du réseau', 'info')
    else push('Synchronisation terminée', 'success')
  }

  const formatSyncDate = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString('fr-FR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Jamais'

  const { theme, toggle } = useTheme()
  const { accent, setAccent } = useAccent()

  const save = async () => {
    const n = Number(eggsPerTray)
    await updateSettings({
      farmName: farmName.trim() || settings.farmName,
      eggsPerTray: Number.isFinite(n) && n > 0 ? Math.floor(n) : settings.eggsPerTray,
    })
    push('Paramètres enregistrés', 'success')
  }

  const setIncubation = async (enabled: boolean) => {
    await updateSettings({ incubationEnabled: enabled })
    push(enabled ? 'Module Incubation activé' : 'Module Incubation désactivé', 'success')
  }

  const exportBackup = async () => {
    if (!store) return
    const backup = await store.exportBackup()
    const stamp = todayISO().replaceAll('-', '')
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `farm-manager-sauvegarde-${stamp}.json`
    a.click()
    URL.revokeObjectURL(url)
    const iso = new Date().toISOString()
    try {
      window.localStorage.setItem(BACKUP_KEY, iso)
    } catch {
      /* stockage indisponible */
    }
    setLastBackup(iso)
    push('Sauvegarde exportée', 'success')
  }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !store) return
    setRestoreError('')
    setRestoreSummary(null)
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as { data?: Record<string, unknown[]> }
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
        setRestoreError('Ce fichier n’est pas une sauvegarde Farm Manager valide.')
        return
      }
      const counts = Object.entries(parsed.data)
        .filter(([, v]) => Array.isArray(v) && (v as unknown[]).length > 0)
        .map(([k, v]) => `${COLLECTION_LABELS[k] ?? k} : ${(v as unknown[]).length}`)
      setRestoreSummary(counts.length > 0 ? counts : ['Aucune donnée dans ce fichier.'])
      setPendingRestore(parsed)
    } catch {
      setRestoreError('Impossible de lire ce fichier (JSON invalide).')
    }
  }

  const confirmRestore = async () => {
    if (!store || pendingRestore === null || importing) return
    setImporting(true)
    setImportProgress({ done: 0, total: 0 })
    setRestoreError('')
    try {
      await store.importBackup(pendingRestore, (done, total) =>
        setImportProgress({ done, total }),
      )
      setPendingRestore(null)
      setRestoreSummary(null)
      push('Sauvegarde restaurée', 'success')
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Restauration impossible.')
    } finally {
      setImporting(false)
      setImportProgress(null)
    }
  }

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <Reveal delay={0}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-4">Données</h2>
          <p className="text-sm">
            <span
              className="inline-block w-2 h-2 rounded-full mr-2 align-middle"
              style={{ background: dataMode() === 'supabase' ? 'var(--ok)' : 'var(--text-secondary)' }}
              aria-hidden="true"
            />
            {dataMode() === 'supabase' ? 'Connecté à Supabase' : 'Mode local'}
          </p>
          <p className="text-xs text-secondary mt-1">
            {dataMode() === 'supabase'
              ? 'Les données sont partagées entre tous les appareils connectés.'
              : 'Les données sont stockées dans ce navigateur uniquement.'}
          </p>
        </GlassCard>
      </Reveal>

      <Reveal delay={0}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-4">Général</h2>
          <div className="flex flex-col gap-4">
            <Field
              label="Nom de la ferme"
              value={farmName}
              onChange={(e) => setFarmName(e.target.value)}
              placeholder="Nom de la ferme"
            />
            <Field
              label="Œufs par plateau"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={eggsPerTray}
              onChange={(e) => setEggsPerTray(e.target.value)}
            />
            <div>
              <Button onClick={() => void save()}>Enregistrer</Button>
            </div>
          </div>
        </GlassCard>
      </Reveal>

      <Reveal delay={0}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-4">Apparence</h2>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Thème</span>
              <Segmented
                ariaLabel="Thème"
                value={theme}
                onChange={(t) => {
                  if (t !== theme) toggle()
                }}
                options={[
                  { value: 'noir', label: 'Noir' },
                  { value: 'blanc', label: 'Blanc' },
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Couleur d’accent</span>
              <Segmented
                ariaLabel="Couleur d’accent"
                value={accent}
                onChange={setAccent}
                options={ACCENT_THEMES.map((a) => ({
                  value: a.value,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-block w-2.5 h-2.5 rounded-full"
                        style={{
                          background: a.color,
                          border: a.value === 'blanc' ? '1px solid var(--glass-border)' : 'none',
                        }}
                      />
                      {a.label}
                    </span>
                  ),
                }))}
              />
              <p className="text-xs text-secondary">
                Seule la couleur d’accent change ; les couleurs d’alerte restent identiques.
              </p>
            </div>
          </div>
        </GlassCard>
      </Reveal>

      <Reveal delay={55}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-1">Modules</h2>
          <p className="text-sm text-secondary mb-4">
            Activez ou désactivez les modules facultatifs.
          </p>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Module Incubation</span>
            <Segmented
              ariaLabel="Module Incubation"
              value={settings.incubationEnabled ? 'oui' : 'non'}
              onChange={(v) => void setIncubation(v === 'oui')}
              options={[
                { value: 'non', label: 'Désactivé' },
                { value: 'oui', label: 'Activé' },
              ]}
            />
            <p className="text-xs text-secondary">
              {settings.incubationEnabled
                ? 'Le module Incubation est visible dans le menu et la recherche rapide.'
                : 'Le module Incubation est masqué du menu et de la recherche rapide.'}
            </p>
          </div>
        </GlassCard>
      </Reveal>

      <Reveal delay={110}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-1">Sauvegarde et restauration</h2>
          <p className="text-sm text-secondary mb-4">
            Exportez toutes vos données au format JSON, ou restaurez une sauvegarde précédente.
          </p>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={() => void exportBackup()}>
                Exporter toutes les données
              </Button>
              <span className="text-xs text-secondary">
                {lastBackup
                  ? `Dernière sauvegarde : ${formatDateFR(lastBackup.slice(0, 10))}`
                  : 'Aucune sauvegarde exportée pour l’instant.'}
              </span>
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => void onFile(e)}
                aria-label="Choisir une sauvegarde à restaurer"
              />
              <Button variant="outline" onClick={() => fileRef.current?.click()}>
                Restaurer une sauvegarde
              </Button>
            </div>
            {restoreSummary ? (
              <div className="rounded-xl p-3 text-sm" style={{ border: '1px solid var(--glass-border)' }}>
                <p className="font-semibold mb-1">Contenu du fichier :</p>
                <ul className="text-secondary text-xs list-disc pl-4">
                  {restoreSummary.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <p className="mt-2 font-medium">
                  {dataMode() === 'supabase'
                    ? 'Les données existantes avec le même identifiant seront mises à jour, les autres ajoutées.'
                    : 'Toutes les données actuelles seront remplacées.'}
                </p>
                {importProgress ? (
                  <div className="mt-3">
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--glass-bg-strong)' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: importProgress.total > 0
                            ? `${Math.round((importProgress.done / importProgress.total) * 100)}%`
                            : '100%',
                          background: 'var(--accent)',
                        }}
                      />
                    </div>
                    <p className="text-xs text-secondary mt-1">
                      Import en cours… {importProgress.done}/{importProgress.total || '…'} lignes
                    </p>
                  </div>
                ) : null}
                <div className="flex gap-2 mt-3">
                  <Button
                    className="!py-1.5 text-xs"
                    onClick={() => void confirmRestore()}
                    disabled={importing}
                  >
                    {importing ? 'Import en cours…' : 'Confirmer la restauration'}
                  </Button>
                  <Button
                    variant="outline"
                    className="!py-1.5 text-xs"
                    disabled={importing}
                    onClick={() => { setPendingRestore(null); setRestoreSummary(null); setImportProgress(null) }}
                  >
                    Annuler
                  </Button>
                </div>
              </div>
            ) : null}
            {restoreError ? (
              <p className="text-xs font-medium" style={{ color: 'var(--danger)' }} role="alert">{restoreError}</p>
            ) : null}
          </div>
        </GlassCard>
      </Reveal>

      {canSync ? (
        <Reveal delay={140}>
          <GlassCard className="p-6">
            <div className="flex items-center gap-2 mb-1">
              <IconSync width={18} height={18} style={{ color: 'var(--accent)' }} />
              <h2 className="font-bold text-lg">État de synchronisation</h2>
            </div>
            <p className="text-sm text-secondary mb-4">
              Vos données sont enregistrées sur cet appareil puis envoyées automatiquement vers le serveur dès que la connexion revient.
            </p>
            <div className="flex flex-col gap-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Connexion</span>
                <span className="font-semibold inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2 h-2 rounded-full"
                    style={{ background: sync.online ? 'var(--ok)' : 'var(--danger)' }}
                    aria-hidden="true"
                  />
                  {sync.online ? 'En ligne' : 'Hors ligne'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Synchronisation</span>
                <span className="font-semibold">
                  {sync.syncing
                    ? 'En cours…'
                    : sync.phase === 'no-session'
                      ? 'Connexion requise'
                      : sync.phase === 'error'
                        ? 'Erreur'
                        : sync.phase === 'offline'
                          ? 'En attente (hors ligne)'
                          : 'À jour'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Opérations en attente</span>
                <span className="font-semibold">{sync.pending}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Dernière synchronisation</span>
                <span className="font-semibold">{formatSyncDate(sync.lastSyncAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Opérations synchronisées</span>
                <span className="font-semibold">{sync.syncedTotal}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-secondary">Erreurs</span>
                <span className="font-semibold" style={sync.errorCount > 0 ? { color: 'var(--danger)' } : undefined}>
                  {sync.errorCount}
                </span>
              </div>
            </div>
            {sync.lastError ? (
              <p className="text-xs mt-3" style={{ color: 'var(--danger)' }} role="alert">
                {sync.lastError}
              </p>
            ) : null}
            <div className="mt-4">
              <Button
                variant="outline"
                onClick={() => void syncNow()}
                disabled={sync.syncing || !sync.online}
              >
                <span className="inline-flex items-center gap-2">
                  <IconSync width={16} height={16} />
                  {sync.syncing ? 'Synchronisation…' : 'Synchroniser maintenant'}
                </span>
              </Button>
            </div>
          </GlassCard>
        </Reveal>
      ) : null}

      <Reveal delay={165}>
        <GlassCard className="p-6">
          <div className="flex items-center gap-2 mb-1">
            <IconDownload width={18} height={18} style={{ color: 'var(--accent)' }} />
            <h2 className="font-bold text-lg">Installation de l’application</h2>
          </div>
          <p className="text-sm text-secondary mb-4">
            Installez Farm Manager comme un vrai logiciel sur votre appareil : icône
            dédiée, fenêtre indépendante sans navigateur, et fonctionnement hors ligne.
          </p>

          {installed ? (
            <div className="text-sm">
              <p className="font-medium inline-flex items-center gap-2 mb-2" style={{ color: 'var(--accent)' }}>
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ background: 'var(--ok)' }}
                  aria-hidden="true"
                />
                Logiciel déjà installé
              </p>
              <p className="text-secondary">
                {isDesktop()
                  ? 'Ouvrez Farm Manager depuis le menu Démarrer, la barre des tâches ou le bureau : il démarre dans sa propre fenêtre, sans navigateur.'
                  : 'Retrouvez l’application sur votre écran d’accueil.'}
              </p>
            </div>
          ) : canInstall ? (
            <div className="flex flex-col gap-3">
              <div>
                <Button onClick={() => void install()} className="!px-6 !py-2.5 text-base">
                  <span className="inline-flex items-center gap-2">
                    <IconDownload width={18} height={18} />
                    {isDesktop() ? 'Télécharger / Installer sur PC' : 'Installer l’application'}
                  </span>
                </Button>
              </div>
              <p className="text-xs text-secondary">
                {isDesktop() && isChromium()
                  ? 'Google Chrome et Microsoft Edge vont ouvrir la fenêtre officielle d’installation : Farm Manager sera ajouté au menu Démarrer avec sa propre icône et s’ouvrira dans une fenêtre indépendante.'
                  : 'Le navigateur va proposer d’ajouter Farm Manager à votre appareil.'}
              </p>
            </div>
          ) : isIOS() ? (
            <div className="text-sm">
              <p className="mb-2 font-semibold">Installer sur iPhone / iPad (Safari) :</p>
              <ol className="list-decimal pl-5 flex flex-col gap-1">
                <li>Ouvrez cette page dans <strong>Safari</strong> (pas Chrome).</li>
                <li>
                  Touchez le bouton <strong>Partager</strong> (icône carré avec flèche vers le haut).
                </li>
                <li>
                  Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>, puis{' '}
                  <strong>Ajouter</strong>.
                </li>
              </ol>
            </div>
          ) : isWindows() ? (
            <div className="text-sm">
              <p className="mb-2 font-semibold">Installer Farm Manager sur Windows :</p>
              <ol className="list-decimal pl-5 flex flex-col gap-1">
                <li>Ouvrez cette page dans <strong>Google Chrome</strong> ou <strong>Microsoft Edge</strong>.</li>
                <li>
                  Cliquez sur l’icône <strong>d’installation</strong> dans la barre d’adresse,
                  ou menu <strong>⋮ → « Installer Farm Manager »</strong> (Edge : menu → « Applications »).
                </li>
                <li>Confirmez : le logiciel est ajouté au menu Démarrer et peut être épinglé au bureau.</li>
              </ol>
              <p className="text-xs text-secondary mt-2">
                Astuce : dans la fenêtre d’installation, cochez « Créer un raccourci sur le bureau » si proposé.
              </p>
            </div>
          ) : (
            <div className="text-sm text-secondary">
              <p className="inline-flex items-center gap-2 mb-2">
                <IconCloudOff width={16} height={16} />
                {isDesktop()
                  ? 'Installation automatique disponible depuis Google Chrome ou Microsoft Edge (menu ⋮ → « Installer l’application »).'
                  : 'Installation disponible depuis le navigateur : menu ⋮ → « Installer l’application » ou « Ajouter à l’écran d’accueil ».'}
              </p>
              <p className="text-xs">
                L’application fonctionne hors ligne après le premier chargement de la page et
                les mises à jour s’installent automatiquement, sans désinstallation.
              </p>
            </div>
          )}
        </GlassCard>
      </Reveal>
    </div>
  )
}

