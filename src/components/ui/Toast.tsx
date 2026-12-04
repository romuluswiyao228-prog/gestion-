import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ToastContext, type ToastContextValue, type ToastItem } from './toast-context'

let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const push = useCallback((message: string, kind: ToastItem['kind'] = 'info') => {
    const id = nextId++
    setToasts((t) => [...t, { id, message, kind }])
    window.setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id))
    }, 3500)
  }, [])

  const value = useMemo<ToastContextValue>(() => ({ toasts, push }), [toasts, push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed bottom-[calc(var(--mobile-nav-h,60px)+env(safe-area-inset-bottom,0px)+14px)] md:bottom-6 left-0 right-0 mx-auto z-[var(--z-toast)] flex flex-col items-center gap-2 pointer-events-none w-full max-w-sm px-4"
              aria-live="polite"
            >
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className="glass-strong toast-in pointer-events-auto px-4 py-2.5 text-sm font-medium flex items-center gap-2"
                  style={{ borderRadius: 14 }}
                >
                  {t.kind === 'success' ? '✓' : t.kind === 'error' ? '!' : 'ℹ'}
                  {t.message}
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </ToastContext.Provider>
  )
}
