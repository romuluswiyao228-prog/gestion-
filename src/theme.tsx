import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { THEME_STORAGE_KEY, ThemeContext, type Theme, type ThemeContextValue } from './theme-context'

function initialTheme(): Theme {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (v === 'blanc' || v === 'noir') return v
  } catch {
    // localStorage indisponible : thème noir par défaut
  }
  return 'noir'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'blanc' ? 'blanc' : ''
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // ignore
    }
  }, [theme])

  const toggle = useCallback(() => {
    setTheme((t) => (t === 'noir' ? 'blanc' : 'noir'))
  }, [])

  const value: ThemeContextValue = { theme, toggle }
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
