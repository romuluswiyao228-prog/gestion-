import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth-context'
import { Button } from '../components/ui/Button'
import { Field } from '../components/ui/Field'
import { useData } from '../data/hooks'
import { dataMode, supabaseConfigError } from '../lib/supabase'

export function LoginPage() {
  const { login, resetPassword } = useAuth()
  const { settings } = useData()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const supabaseMode = dataMode() === 'supabase'
  const configError = supabaseMode ? supabaseConfigError() : null

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) {
      setError('Renseignez un e-mail et un mot de passe.')
      return
    }
    setBusy(true)
    setError('')
    setInfo('')
    try {
      await login(email.trim(), password)
      navigate('/tableau-de-bord', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible.')
      setBusy(false)
    }
  }

  const onForgot = async () => {
    setError('')
    setInfo('')
    if (!resetPassword) return
    if (!email.trim()) {
      setError('Renseignez votre e-mail pour recevoir le lien de réinitialisation.')
      return
    }
    setBusy(true)
    try {
      await resetPassword(email.trim())
      setInfo('Si ce compte existe, un lien de réinitialisation vient de vous être envoyé.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-full flex items-center justify-center p-4">
      <div className="glass-strong w-full max-w-sm p-8 toast-in">
        <div className="mb-6 text-center">
          <p className="text-2xl font-bold tracking-tight">Farm Manager</p>
          <p className="text-sm text-secondary mt-1">{settings.farmName}</p>
        </div>
        {configError ? (
          <p
            className="text-sm font-medium mb-4 rounded-xl p-3"
            style={{ color: 'var(--danger)', border: '1px solid var(--glass-border)' }}
            role="alert"
          >
            {configError}
          </p>
        ) : null}
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
          <Field
            label="E-mail"
            type="email"
            autoComplete="email"
            placeholder="vous@exemple.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Field
            label="Mot de passe"
            type="password"
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error ? (
            <p className="text-sm font-medium" style={{ color: 'var(--danger)' }} role="alert">
              {error}
            </p>
          ) : null}
          {info ? (
            <p className="text-sm font-medium text-secondary" role="status">
              {info}
            </p>
          ) : null}
          <Button type="submit" className="w-full mt-2" disabled={busy}>
            {busy ? 'Connexion…' : 'Se connecter'}
          </Button>
          {resetPassword ? (
            <button
              type="button"
              className="text-xs text-secondary hover:text-primary underline underline-offset-2 self-center"
              onClick={() => void onForgot()}
              disabled={busy}
            >
              Mot de passe oublié ?
            </button>
          ) : null}
          <p className="text-xs text-secondary text-center">
            {supabaseMode
              ? 'Connexion à la base partagée. Réservé aux administrateurs.'
              : 'Mode local : toute valeur est acceptée.'}
          </p>
        </form>
      </div>
    </div>
  )
}
