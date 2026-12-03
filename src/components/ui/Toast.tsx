import { useCallback, useMemo, useState, type ReactNode } from 'react'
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
      <div
        className="fixed bottom-[calc(var(--mobile-nav-h,60px)+env(safe-area-inset-bottom,0px)+14px)] md:bottom-6 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 pointer-events-none w-full max-w-sm px-4"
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
      </div>
    </ToastContext.Provider>
  )
}
