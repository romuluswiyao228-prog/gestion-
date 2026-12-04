import { useEffect, useRef, type RefObject } from 'react'

const openStack: symbol[] = []

let savedScroll: {
  htmlOverflow: string
  bodyOverflow: string
  bodyPaddingRight: string
} | null = null

function lockPage() {
  const root = document.getElementById('root')
  if (root) {
    root.setAttribute('aria-hidden', 'true')
    root.inert = true
  }
  if (!savedScroll) {
    savedScroll = {
      htmlOverflow: document.documentElement.style.overflow,
      bodyOverflow: document.body.style.overflow,
      bodyPaddingRight: document.body.style.paddingRight,
    }
    const gap = window.innerWidth - document.documentElement.clientWidth
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    if (gap > 0) {
      document.body.style.paddingRight = `${gap}px`
    }
  }
}

function unlockPage() {
  const root = document.getElementById('root')
  if (root) {
    root.removeAttribute('aria-hidden')
    root.inert = false
  }
  if (savedScroll) {
    document.documentElement.style.overflow = savedScroll.htmlOverflow
    document.body.style.overflow = savedScroll.bodyOverflow
    document.body.style.paddingRight = savedScroll.bodyPaddingRight
    savedScroll = null
  }
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([type="hidden"]):not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const FIELD_SELECTOR = [
  'input:not([type="hidden"]):not([disabled]):not([type="file"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
].join(', ')

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0,
  )
}

function isTextInput(el: HTMLElement): boolean {
  if (el.tagName === 'TEXTAREA') return true
  if (el.tagName !== 'INPUT') return false
  const type = (el as HTMLInputElement).type.toLowerCase()
  return ['text', 'search', 'tel', 'email', 'url', 'password', 'number'].includes(type)
}

/**
 * Gère la pile de fenêtres modales : blocage du défilement sans saut,
 * inert/aria-hidden sur #root, focus initial, piège Tab et restauration
 * du focus à la fermeture.
 */
export function useDialogOverlay(opts: {
  open: boolean
  panelRef: RefObject<HTMLElement | null>
  onEscape: () => void
  initialFocusRef?: RefObject<HTMLElement | null>
}) {
  const { open, panelRef, onEscape, initialFocusRef } = opts
  const onEscapeRef = useRef(onEscape)
  onEscapeRef.current = onEscape

  useEffect(() => {
    if (!open) return
    const token = Symbol('dialog')
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    openStack.push(token)
    if (openStack.length === 1) {
      lockPage()
    }

    const raf = window.requestAnimationFrame(() => {
      if (openStack[openStack.length - 1] !== token) return
      const panel = panelRef.current
      if (!panel) return

      const explicit = initialFocusRef?.current
      if (explicit && explicit.isConnected) {
        explicit.focus({ preventScroll: true })
        return
      }

      const body = panel.querySelector<HTMLElement>('.modal-body') ?? panel
      const fields = Array.from(body.querySelectorAll<HTMLElement>(FIELD_SELECTOR)).filter(
        (el) => el.getClientRects().length > 0,
      )
      const firstField = fields[0]
      if (firstField) {
        const isSmallOrTouch = window.matchMedia('(max-width: 639.98px), (pointer: coarse)').matches
        if (!isSmallOrTouch || isTextInput(firstField)) {
          firstField.focus({ preventScroll: true })
          return
        }
      }

      panel.focus({ preventScroll: true })
    })

    const onKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return

      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onEscapeRef.current()
        return
      }

      if (e.key === 'Tab') {
        const panel = panelRef.current
        if (!panel) return
        const focusables = getFocusable(panel)
        if (focusables.length === 0) {
          e.preventDefault()
          panel.focus({ preventScroll: true })
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement

        if (!active || !panel.contains(active)) {
          e.preventDefault()
          ;(e.shiftKey ? last : first).focus({ preventScroll: true })
          return
        }
        if (e.shiftKey && (active === first || active === panel)) {
          e.preventDefault()
          last.focus({ preventScroll: true })
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus({ preventScroll: true })
        }
      }
    }

    window.addEventListener('keydown', onKeyDown, true)

    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown, true)
      const idx = openStack.indexOf(token)
      if (idx !== -1) openStack.splice(idx, 1)
      if (openStack.length === 0) {
        unlockPage()
      }
      if (opener && opener.isConnected) {
        window.requestAnimationFrame(() => {
          if (opener.isConnected) opener.focus({ preventScroll: true })
        })
      }
    }
  }, [open, panelRef, initialFocusRef])
}
