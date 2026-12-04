import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'
import { useDialogOverlay } from './useDialogOverlay'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** Pied fixe visible sans défiler (ex. boutons Annuler / Enregistrer). */
  footer?: ReactNode
  /** Indique explicitement que des champs ont été modifiés (en plus du suivi auto). */
  dirty?: boolean
}

export function Modal({ open, onClose, title, children, footer, dirty = false }: ModalProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const continueBtnRef = useRef<HTMLButtonElement>(null)
  const [autoDirty, setAutoDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  useEffect(() => {
    if (!open) {
      setAutoDirty(false)
      setConfirmDiscard(false)
    }
  }, [open])

  const isDirty = dirty || autoDirty

  const requestClose = () => {
    if (confirmDiscard) {
      setConfirmDiscard(false)
      return
    }
    if (isDirty) {
      setConfirmDiscard(true)
      window.requestAnimationFrame(() => {
        continueBtnRef.current?.focus({ preventScroll: true })
      })
      return
    }
    onClose()
  }

  useDialogOverlay({
    open,
    panelRef,
    onEscape: requestClose,
  })

  if (!open || typeof document === 'undefined') return null

  const markDirtyFromInteraction = (e: React.SyntheticEvent<HTMLElement>) => {
    if (!e.isTrusted) return
    setAutoDirty(true)
  }

  const onBodyClickCapture = (e: React.MouseEvent<HTMLElement>) => {
    if (!e.isTrusted) return
    const target = e.target as HTMLElement | null
    if (!target) return
    const btn = target.closest('button[role="radio"], button[role="checkbox"], button[role="switch"]')
    if (btn) setAutoDirty(true)
  }

  return createPortal(
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="modal-backdrop" onClick={requestClose} aria-hidden="true" />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="modal-panel"
      >
        <div className="sheet-handle sm:hidden" aria-hidden="true" />
        <div className="modal-header">
          <h2 id={titleId} className="text-lg font-bold min-w-0 truncate">
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-outline !px-3 !py-1 shrink-0"
            onClick={requestClose}
            aria-label="Fermer"
          >
            ×
          </button>
        </div>

        {confirmDiscard ? (
          <div
            className="mx-4 sm:mx-6 mb-3 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
            style={{
              border: '1px solid var(--glass-border)',
              background: 'var(--glass-bg)',
            }}
            role="alert"
          >
            <span className="font-medium">Abandonner les modifications ?</span>
            <div className="flex gap-2">
              <Button
                ref={continueBtnRef}
                type="button"
                variant="outline"
                className="!py-1.5 !px-3 text-xs"
                onClick={() => setConfirmDiscard(false)}
              >
                Continuer
              </Button>
              <Button
                type="button"
                className="!py-1.5 !px-3 text-xs"
                onClick={onClose}
              >
                Fermer
              </Button>
            </div>
          </div>
        ) : null}

        <div
          className="modal-body"
          onInputCapture={markDirtyFromInteraction}
          onChangeCapture={markDirtyFromInteraction}
          onClickCapture={onBodyClickCapture}
        >
          {children}
        </div>
        {footer ? <div className="modal-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
