import { useEffect, useState } from 'react'

/**
 * Détecte le « mode léger » : réduction des animations/transparence du
 * système, données mobiles, mémoire ou CPU limitée.
 * Dans ce mode, on supprime flou et animations coûteuses.
 */
export function detectLightMode(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true
    if (window.matchMedia('(prefers-reduced-transparency: reduce)').matches) return true
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean }
      deviceMemory?: number
    }
    if (nav.connection?.saveData) return true
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) return true
    if (navigator.hardwareConcurrency <= 4) return true
  } catch {
    // accès refusé : on reste en mode normal
  }
  return false
}

export function useLightMode(): boolean {
  const [light, setLight] = useState(detectLightMode)
  useEffect(() => {
    const queries = [
      window.matchMedia('(prefers-reduced-motion: reduce)'),
      window.matchMedia('(prefers-reduced-transparency: reduce)'),
    ]
    const onChange = () => setLight(detectLightMode())
    queries.forEach((q) => q.addEventListener('change', onChange))
    return () => queries.forEach((q) => q.removeEventListener('change', onChange))
  }, [])
  return light
}
