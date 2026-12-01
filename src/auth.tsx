import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  AUTH_STORAGE_KEY,
  AuthContext,
  readSession,
  type AuthContextValue,
} from './auth-context'

/**
 * Authentification provisoire en mode local : n'importe quel e-mail /
 * mot de passe est accepté et la session est mémorisée dans localStorage.
 *
 * BRANCHEMENT SUPABASE (plus tard) :
 * remplacer login() par supabase.auth.signInWithPassword({ email, password })
 * et initialiser la session depuis supabase.auth.getSession() /
 * onAuthStateChange. Le reste de l'app (routes protégées, useAuth) ne change pas.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState(() => readSession())

  useEffect(() => {
    // Ici plus tard : supabase.auth.onAuthStateChange(...)
  }, [])

  const login = useCallback((email: string) => {
    const session = { email }
    setUser(session)
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
    } catch {
      // ignore
    }
  }, [])

  const logout = useCallback(() => {
    setUser(null)
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
    } catch {
      // ignore
    }
  }, [])

  const value: AuthContextValue = { user, login, logout }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
