import { useEffect, type ReactNode } from 'react'

interface SheetProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  /** Pied fixe visible sur téléphone (ex. boutons Enregistrer / Annuler). */
  footer?: ReactNode
}

/**
 * Feuille qui monte du bas sur téléphone (≤ 767px) ; sur ordinateur,
 * le contenu s'affiche centré comme une fenêtre modale classique.
 */
export function Sheet({ open, onClose, title, children, footer }: SheetProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-[70] md:flex md:items-center md:justify-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div className="sheet w-full md:static md:max-w-md md:w-full md:glass-strong md:rounded-2xl md:p-6 md:toast-in">
        <div className="sheet-handle md:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between px-4 md:px-0 pt-1 md:pt-0 pb-3 shrink-0">
          {title ? <h2 className="text-lg font-bold">{title}</h2> : <span />}
          <button
            type="button"
            className="btn btn-outline !px-3 !py-1"
            onClick={onClose}
            aria-label="Fermer"
          >
            ✕
          </button>
        </div>
        <div className="sheet-body md:overflow-visible px-4 md:px-0 pb-4 md:pb-0">
          {children}
        </div>
        {footer ? <div className="sheet-footer md:hidden">{footer}</div> : null}
      </div>
    </div>
  )
}
