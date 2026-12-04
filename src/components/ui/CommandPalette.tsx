import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import type { NavItem } from '../../nav'
import { useDialogOverlay } from './useDialogOverlay'

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  items: NavItem[]
}

/** Palette de commandes (Ctrl+K) : recherche rapide, actions de navigation. */
export function CommandPalette({ open, onClose, items }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const panelRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (i) => i.label.toLowerCase().includes(q) || i.keywords?.some((k) => k.includes(q)),
    )
  }, [query, items])

  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
    }
  }, [open])

  useEffect(() => setIndex(0), [query])

  useDialogOverlay({
    open,
    panelRef,
    onEscape: onClose,
    initialFocusRef: inputRef,
  })

  if (!open || typeof document === 'undefined') return null

  const go = (item: NavItem) => {
    onClose()
    if (item.action) item.action()
    else navigate(item.to)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && filtered[index]) {
      go(filtered[index])
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[var(--z-backdrop)] flex items-start justify-center pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Recherche rapide"
    >
      <div className="modal-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="glass-strong relative z-[var(--z-modal)] w-full max-w-lg max-h-[80dvh] flex flex-col toast-in overflow-hidden"
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Rechercher une page…"
          className="w-full px-4 py-3.5 text-base bg-transparent outline-none border-b shrink-0"
          style={{ borderColor: 'var(--glass-border)' }}
          aria-label="Recherche rapide"
        />
        <ul className="flex-1 min-h-0 max-h-80 overflow-y-auto py-2" role="listbox">
          {filtered.length === 0 ? (
            <li className="px-4 py-3 text-sm text-secondary">Aucun résultat</li>
          ) : (
            filtered.map((item, i) => (
              <li key={item.to}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === index}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm"
                  style={
                    i === index
                      ? { background: 'var(--glass-bg-strong)' }
                      : undefined
                  }
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(item)}
                >
                  <span aria-hidden="true">{item.icon}</span>
                  <span className="font-medium">{item.label}</span>
                </button>
              </li>
            ))
          )}
        </ul>
        <div className="px-4 py-2 text-xs text-secondary border-t shrink-0" style={{ borderColor: 'var(--glass-border)' }}>
          ↑↓ naviguer · Entrée ouvrir · Échap fermer
        </div>
      </div>
    </div>,
    document.body,
  )
}
