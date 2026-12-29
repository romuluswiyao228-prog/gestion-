import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useData } from './data/hooks'
import {
  ACCENT_STORAGE_KEY,
  AccentContext,
  isAccentTheme,
  type AccentTheme,
} from './accent-context'

function storedAccent(): AccentTheme | null {
  try {
    const v = window.localStorage.getItem(ACCENT_STORAGE_KEY)
    return isAccentTheme(v) ? v : null
  } catch {
    return null
  }
}

/**
 * Thème d'accent : mémorisé dans localStorage puis, quand le magasin de
 * données est disponible, dans le réglage du profil (settings.accent).
 * L'application se fait via l'attribut data-accent sur <html> ; la
 * transition de 0,9 s est gérée en CSS (@property --ac).
 */
export function AccentProvider({ children }: { children: ReactNode }) {
  const { settings, updateSettings, ready } = useData()
  const [accent, setAccentState] = useState<AccentTheme>(() => storedAccent() ?? 'citron')
  const hydrated = useRef(false)

  // Applique l'attribut data-accent sur <html>.
  useEffect(() => {
    document.documentElement.dataset.accent = accent
  }, [accent])

  // Au premier chargement des réglages : si rien en localStorage mais un
  // accent en profil, on l'adopte (et on le mémorise localement).
  useEffect(() => {
    if (hydrated.current || !ready) return
    hydrated.current = true
    const profile = settings.accent
    if (storedAccent() === null && isAccentTheme(profile) && profile !== accent) {
      setAccentState(profile)
      try {
        window.localStorage.setItem(ACCENT_STORAGE_KEY, profile)
      } catch {
        /* stockage indisponible */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const setAccent = useCallback(
    (a: AccentTheme) => {
      setAccentState(a)
      try {
        window.localStorage.setItem(ACCENT_STORAGE_KEY, a)
      } catch {
        /* stockage indisponible */
      }
      // Mémorise aussi dans le profil quand c'est possible (mode local ;
      // ignoré silencieusement si le stockage ne le supporte pas).
      if (ready) void updateSettings({ accent: a }).catch(() => undefined)
    },
    [ready, updateSettings],
  )

  return <AccentContext.Provider value={{ accent, setAccent }}>{children}</AccentContext.Provider>
}
