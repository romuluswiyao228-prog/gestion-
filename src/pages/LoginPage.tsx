import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth-context'
import { Button } from '../components/ui/Button'
import { Field } from '../components/ui/Field'
import { useData } from '../data/hooks'

export function LoginPage() {
  const { login } = useAuth()
  const { settings } = useData()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) {
      setError('Renseignez un e-mail et un mot de passe.')
      return
    }
    // Mode local : toute valeur est acceptée.
    // Supabase : remplacer par signInWithPassword + gestion d'erreur.
    login(email.trim(), password)
    navigate('/tableau-de-bord', { replace: true })
  }

  return (
    <div className="min-h-full flex items-center justify-center p-4">
      <div className="glass-strong w-full max-w-sm p-8 toast-in">
        <div className="mb-6 text-center">
          <p className="text-2xl font-bold tracking-tight">Farm Manager</p>
          <p className="text-sm text-secondary mt-1">{settings.farmName}</p>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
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
          <Button type="submit" className="w-full mt-2">
            Se connecter
          </Button>
          <p className="text-xs text-secondary text-center">
            Mode local : toute valeur est acceptée.
          </p>
        </form>
      </div>
    </div>
  )
}
