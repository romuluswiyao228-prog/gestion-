import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { Button } from '../components/ui/Button'
import { Field } from '../components/ui/Field'
import { GlassCard } from '../components/ui/GlassCard'
import { Segmented } from '../components/ui/Segmented'
import { useToast } from '../components/ui/toast-context'
import { useData } from '../data/hooks'
import { useTheme } from '../theme-context'
import { formatDateFR, todayISO } from '../lib/dates'
import { dataMode } from '../lib/supabase'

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

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export function SettingsPage() {
  const { store, settings, updateSettings } = useData()
  const { push } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [farmName, setFarmName] = useState(settings.farmName)
  const [eggsPerTray, setEggsPerTray] = useState(String(settings.eggsPerTray))
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null)
  const [canInstall, setCanInstall] = useState(false)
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

  // PWA : événement d'installation.
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setInstallEvt(e as BeforeInstallPromptEvent)
      setCanInstall(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  const install = async () => {
    if (!installEvt) return
    await installEvt.prompt()
    setInstallEvt(null)
    setCanInstall(false)
    push('Application installée', 'success')
  }

  const { theme, toggle } = useTheme()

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
              style={{ background: dataMode() === 'supabase' ? '#7ac74f' : 'var(--text-secondary)' }}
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
            <div>
              <Button onClick={() => void save()}>Enregistrer</Button>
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

      <Reveal delay={165}>
        <GlassCard className="p-6">
          <h2 className="font-bold text-lg mb-1">Application</h2>
          <p className="text-sm text-secondary mb-4">
            Installez Farm Manager sur votre appareil pour un accès rapide, même hors ligne.
          </p>
          {canInstall ? (
            <Button onClick={() => void install()}>Installer l’application</Button>
          ) : isIOS() ? (
            <p className="text-sm">
              Sur iPhone/iPad : ouvrez le menu <strong>Partager</strong> puis choisissez{' '}
              <strong>Sur l’écran d’accueil</strong>.
            </p>
          ) : (
            <p className="text-sm text-secondary">
              L’installation est disponible depuis le navigateur (menu ⋮ → « Installer l’application » ou « Ajouter à l’écran d’accueil »).
            </p>
          )}
        </GlassCard>
      </Reveal>
    </div>
  )
}

