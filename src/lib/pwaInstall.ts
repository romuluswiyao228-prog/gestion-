import { useEffect, useState } from 'react'

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const CHANGE_EVENT = 'farm:pwa-install-change'

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installed = false

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

/**
 * Capture globale de `beforeinstallprompt` : à appeler une fois au démarrage
 * (main.tsx) pour ne pas perdre l'événement si l'utilisateur ne visite
 * jamais la page Paramètres.
 */
export function initPwaInstallCapture(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e as BeforeInstallPromptEvent
    window.dispatchEvent(new Event(CHANGE_EVENT))
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installed = true
    window.dispatchEvent(new Event(CHANGE_EVENT))
  })
}

export function isAppInstalled(): boolean {
  return installed || isStandalone()
}

/** Vrai si l'app tourne dans un navigateur de bureau (pas mobile). */
export function isDesktop(): boolean {
  return (
    !/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) &&
    window.matchMedia('(pointer: fine)').matches
  )
}

/** Vrai sur Windows (Chrome, Edge, Firefox…). */
export function isWindows(): boolean {
  return /windows/i.test(navigator.userAgent)
}

/** Vrai sur macOS. */
export function isMac(): boolean {
  return /macintosh|mac os/i.test(navigator.userAgent) && !/iphone|ipad|ipod/i.test(navigator.userAgent)
}

/** Chrome ou Edge (les deux navigateurs PWA-installables sur Windows). */
export function isChromium(): boolean {
  return /chrome|chromium|edg/i.test(navigator.userAgent) && !/opr|opera/i.test(navigator.userAgent)
}

/** iPhone / iPad / iPod. */
export function isIOSInstall(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export async function promptAppInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable'
  const evt = deferredPrompt
  deferredPrompt = null
  await evt.prompt()
  const { outcome } = await evt.userChoice
  window.dispatchEvent(new Event(CHANGE_EVENT))
  return outcome
}

export interface InstallPromptState {
  /** L'app est déjà installée (ou on est dans la version installée). */
  installed: boolean
  /** Le navigateur peut proposer l'installation native. */
  canInstall: boolean
  /** Affiche le prompt natif d'installation. */
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

/** État réactif du prompt d'installation PWA. */
export function useInstallPrompt(): InstallPromptState {
  const [canInstall, setCanInstall] = useState(false)
  const [isInstalled, setIsInstalled] = useState(isAppInstalled())

  useEffect(() => {
    const sync = () => {
      setCanInstall(deferredPrompt !== null)
      setIsInstalled(isAppInstalled())
    }
    sync()
    window.addEventListener(CHANGE_EVENT, sync)
    return () => window.removeEventListener(CHANGE_EVENT, sync)
  }, [])

  return { installed: isInstalled, canInstall, install: promptAppInstall }
}
