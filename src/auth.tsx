import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session as SupabaseSession } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { dataMode, getSupabase, supabaseConfigError } from './lib/supabase'
import {
  AUTH_STORAGE_KEY,
  AuthContext,
  readSession,
  type AuthContextValue,
  type Session,
} from './auth-context'

/** Traduit les erreurs Supabase Auth en français. */
function authErrorMessage(err: { message?: string }): string {
  const m = (err.message ?? '').toLowerCase()
  if (m.includes('invalid login credentials')) return 'E-mail ou mot de passe incorrect.'
  if (m.includes('email not confirmed')) return 'Confirmez d’abord votre adresse e-mail.'
  if (m.includes('rate limit') || m.includes('too many requests')) {
    return 'Trop de tentatives : réessayez plus tard.'
  }
  if (m.includes('invalid email') || m.includes('unable to validate')) {
    return 'Adresse e-mail invalide.'
  }
  return err.message?.trim() || 'Connexion impossible.'
}

/**
 * Authentification :
 * - mode local    : session provisoire en localStorage (comportement inchangé) ;
 * - mode supabase : Supabase Auth (e-mail / mot de passe), session conservée,
 *   onAuthStateChange, vérification is_admin() après connexion — un compte
 *   sans rôle admin est déconnecté (« Accès réservé » côté écran de connexion).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const supabaseMode = dataMode() === 'supabase'
  const configError = supabaseMode ? supabaseConfigError() : null
  const sbRef = useRef<SupabaseClient | null>(null)
  if (supabaseMode && !configError && !sbRef.current) {
    try {
      sbRef.current = getSupabase()
    } catch {
      // configError couvre déjà ce cas.
    }
  }

  const [user, setUser] = useState<Session | null>(() =>
    supabaseMode ? null : readSession(),
  )
  const [checking, setChecking] = useState(supabaseMode && !configError)

  /** Session Supabase → Session applicative, ou 'denied' si non admin. */
  const sessionToUser = useCallback(
    async (session: SupabaseSession | null): Promise<Session | 'denied' | null> => {
      const sb = sbRef.current
      if (!sb || !session?.user) return null
      const email = session.user.email ?? ''
      try {
        const { data: isAdmin } = await sb.rpc('is_admin')
        if (!isAdmin) {
          await sb.auth.signOut()
          return 'denied'
        }
        const { data: profile } = await sb
          .from('profiles')
          .select('display_name')
          .eq('id', session.user.id)
          .maybeSingle()
        const name =
          typeof profile?.display_name === 'string' && profile.display_name.trim()
            ? profile.display_name.trim()
            : undefined
        return { email, name }
      } catch {
        return null
      }
    },
    [],
  )

  // Restauration de session + suivi des changements d'état (Supabase).
  useEffect(() => {
    const sb = sbRef.current
    if (!sb) return
    let active = true

    void sb.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return
        const u = await sessionToUser(data.session)
        if (!active) return
        if (u && u !== 'denied') setUser(u)
        setChecking(false)
      })
      .catch(() => {
        if (active) setChecking(false)
      })

    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      void sessionToUser(session).then((u) => {
        if (u === 'denied') {
          setUser(null)
        } else {
          setUser(u)
        }
      })
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [sessionToUser])

  const login = useCallback(
    async (email: string, password: string) => {
      const sb = sbRef.current
      if (!sb) {
        throw new Error(
          configError ??
            'Configuration Supabase incomplète : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.',
        )
      }
      const { data, error } = await sb.auth.signInWithPassword({ email, password })
      if (error) throw new Error(authErrorMessage(error))
      const u = await sessionToUser(data.session)
      if (u === 'denied') {
        throw new Error('Accès réservé : ce compte n’est pas administrateur.')
      }
      if (!u) throw new Error('Connexion impossible : session invalide.')
      setUser(u)
    },
    [configError, sessionToUser],
  )

  const logout = useCallback(() => {
    setUser(null)
    const sb = sbRef.current
    if (sb) void sb.auth.signOut()
    try {
      window.localStorage.removeItem(AUTH_STORAGE_KEY)
    } catch {
      // ignore
    }
  }, [])

  const resetPassword = useCallback(
    async (email: string) => {
      const sb = sbRef.current
      if (!sb) {
        throw new Error(
          configError ??
            'Configuration Supabase incomplète : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.',
        )
      }
      const { error } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/connexion`,
      })
      if (error) throw new Error(authErrorMessage(error))
    },
    [configError],
  )

  const value: AuthContextValue = {
    user,
    checking,
    login,
    logout,
    ...(supabaseMode ? { resetPassword } : {}),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
