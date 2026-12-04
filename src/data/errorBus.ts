/**
 * Bus d'erreurs du store : les écrans ne catchent pas tous les appels
 * (create/update/remove), une erreur d'écriture doit quand même être
 * visible. Le ToastProvider s'abonne et affiche chaque message.
 */
type Listener = (message: string) => void

const listeners = new Set<Listener>()

export const storeErrors = {
  emit(message: string) {
    for (const l of listeners) l(message)
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
