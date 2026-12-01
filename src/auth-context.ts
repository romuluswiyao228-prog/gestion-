import { createContext, useContext } from 'react'

export interface Session {
  email: string
}

export interface AuthContextValue {
  user: Session | null
  login: (email: string, password: string) => void
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
export const AUTH_STORAGE_KEY = 'farm-manager:session'

export function readSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Session
    return parsed?.email ? parsed : null
  } catch {
    return null
  }
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans un AuthProvider')
  return ctx
}
