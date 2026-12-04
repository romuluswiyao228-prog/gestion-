/* eslint-disable react-refresh/only-export-components -- ErrorBoundary = classe (componentDidCatch), pas de fast-refresh */
import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from './ui/Button'

function isChunkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const msg = `${error.name} ${error.message}`
  return /chunk|dynamically imported|module script|importing a module|preload/i.test(msg)
}

interface FallbackProps {
  error: Error
  chunk: boolean
  onRetry: () => void
}

function ErrorFallback({ error, chunk, onRetry }: FallbackProps) {
  const navigate = useNavigate()
  return (
    <div className="glass p-6 md:p-8 flex flex-col items-center text-center gap-4 max-w-md mx-auto mt-6">
      <div>
        <h2 className="text-lg font-bold">
          {chunk ? 'Impossible de charger la page' : 'Cette page n’a pas pu s’afficher'}
        </h2>
        <p className="text-sm text-secondary mt-1">
          {chunk
            ? 'Le chargement a échoué (réseau ou fichier indisponible).'
            : 'Une erreur est survenue pendant l’affichage.'}
        </p>
      </div>
      <p className="text-xs text-secondary break-words max-w-full" style={{ fontFamily: 'monospace' }}>
        {error.message || String(error)}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {chunk ? (
          <Button onClick={() => window.location.reload()}>Recharger</Button>
        ) : (
          <Button onClick={onRetry}>Réessayer</Button>
        )}
        <Button variant="outline" onClick={() => navigate('/tableau-de-bord')}>
          Retour au tableau de bord
        </Button>
      </div>
    </div>
  )
}

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  resetKey: number
}

/**
 * Garde-fou par page : une erreur d'affichage affiche un message clair
 * au lieu d'un écran vide ; une erreur de chunk (lazy) propose « Recharger ».
 */
export class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: 0 }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PageErrorBoundary', error, info.componentStack)
  }

  private retry = () => {
    this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }))
  }

  render() {
    const { error, resetKey } = this.state
    if (error) {
      return <ErrorFallback error={error} chunk={isChunkError(error)} onRetry={this.retry} />
    }
    // Clé sur le fragment : « Réessayer » remonte réellement la page.
    return <Fragment key={resetKey}>{this.props.children}</Fragment>
  }
}
