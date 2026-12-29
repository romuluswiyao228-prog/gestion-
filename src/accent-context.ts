import { createContext, useContext } from 'react'

/** Thème d'accent choisissable (Paramètres > Apparence). */
export type AccentTheme = 'citron' | 'ambre' | 'bleu' | 'blanc'

export interface AccentContextValue {
  accent: AccentTheme
  setAccent: (a: AccentTheme) => void
}

export const AccentContext = createContext<AccentContextValue | null>(null)
export const ACCENT_STORAGE_KEY = 'farm-manager:accent'

export const ACCENT_THEMES: { value: AccentTheme; label: string; color: string }[] = [
  { value: 'citron', label: 'Citron', color: '#c8f542' },
  { value: 'ambre', label: 'Ambre', color: '#f0a35c' },
  { value: 'bleu', label: 'Bleu', color: '#7aa2ff' },
  { value: 'blanc', label: 'Blanc pur', color: '#f5f5f3' },
]

export function isAccentTheme(v: unknown): v is AccentTheme {
  return v === 'citron' || v === 'ambre' || v === 'bleu' || v === 'blanc'
}

export function useAccent(): AccentContextValue {
  const ctx = useContext(AccentContext)
  if (!ctx) throw new Error('useAccent doit être utilisé dans un AccentProvider')
  return ctx
}
