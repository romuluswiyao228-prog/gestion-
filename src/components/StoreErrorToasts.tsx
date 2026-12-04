import { useEffect } from 'react'
import { storeErrors } from '../data/errorBus'
import { useToast } from './ui/toast-context'

/**
 * Affiche en Toast les erreurs du store (écritures, RPC, import…) même quand
 * l'écran appelant ne les catch pas. Monté une fois dans App.
 */
export function StoreErrorToasts() {
  const { push } = useToast()
  useEffect(() => storeErrors.subscribe((message) => push(message, 'error')), [push])
  return null
}
