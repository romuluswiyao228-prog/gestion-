import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Client Supabase unique de l'application.
 * Les variables viennent de .env (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).
 * La clé anon est publique par conception : la sécurité est assurée par
 * l'authentification et les politiques RLS (admins uniquement).
 */
let client: SupabaseClient | null = null

export type DataMode = 'local' | 'supabase'

export function dataMode(): DataMode {
  return import.meta.env.VITE_DATA_MODE === 'supabase' ? 'supabase' : 'local'
}

export function supabaseConfigError(): string | null {
  if (dataMode() !== 'supabase') return null
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !key) {
    return 'Mode Supabase activé mais la configuration est incomplète : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY dans le fichier .env (voir .env.example).'
  }
  return null
}

export function getSupabase(): SupabaseClient {
  const err = supabaseConfigError()
  if (err) throw new Error(err)
  if (!client) {
    client = createClient(
      import.meta.env.VITE_SUPABASE_URL as string,
      import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    )
  }
  return client
}

/** Vrai si le mode supabase est actif et configuré. */
export function isSupabaseMode(): boolean {
  return dataMode() === 'supabase' && supabaseConfigError() === null
}
