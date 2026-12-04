import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { registerSW } from 'virtual:pwa-register'
import { Button } from './ui/Button'

/**
 * Gère la PWA : enregistrement du service worker (mise à jour à la
 * demande), bannière « Nouvelle version disponible » et indicateur
 * « Hors ligne ».
 */
export function PwaManager() {
  const [needRefresh, setNeedRefresh] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [updateSW, setUpdateSW] = useState<(() => Promise<void>) | null>(null)

  useEffect(() => {
    const update = registerSW({
      onNeedRefresh() {
        setNeedRefresh(true)
      },
      onOfflineReady() {
        /* rien à afficher */
      },
    })
    setUpdateSW(() => update)
    const on = () => setOffline(false)
    const off = () => setOffline(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  const reload = async () => {
    await updateSW?.()
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <>
      {offline ? (
        <div
          className="fixed bottom-20 md:bottom-4 left-0 right-0 mx-auto w-fit z-[var(--z-bottom-bar)] glass-strong px-3 py-1.5 text-xs font-semibold rounded-full"
          role="status"
          aria-live="polite"
        >
          Hors ligne
        </div>
      ) : null}
      {needRefresh ? (
        <div
          className="fixed bottom-20 md:bottom-4 right-4 z-[var(--z-bottom-bar)] glass-strong p-3 flex items-center gap-3 toast-in"
          role="alert"
        >
          <span className="text-sm font-semibold">Nouvelle version disponible</span>
          <Button className="!py-1 !px-3 text-xs" onClick={() => void reload()}>
            Recharger
          </Button>
        </div>
      ) : null}
    </>,
    document.body,
  )
}
