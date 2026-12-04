import { useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useDialogOverlay } from './useDialogOverlay'

interface SheetProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
  /** Pied fixe visible sans défiler (ex. boutons Enregistrer / Annuler). */
  footer?: ReactNode
}

/**
 * Feuille qui monte du bas sur téléphone (< 640 px) ; à partir de 640 px,
 * le contenu s'affiche centré comme une fenêtre modale classique.
 */
export function Sheet({ open, onClose, title, children, footer }: SheetProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  useDialogOverlay({
    open,
    panelRef,
    onEscape: onClose,
  })

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : 'Panneau'}
    >
      <div className="modal-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} tabIndex={-1} className="modal-panel">
        <div className="sheet-handle sm:hidden" aria-hidden="true" />
        <div className="modal-header">
          {title ? (
            <h2 id={titleId} className="text-lg font-bold min-w-0 truncate">
              {title}
            </h2>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="btn btn-outline !px-3 !py-1 shrink-0"
            onClick={onClose}
            aria-label="Fermer"
          >
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
