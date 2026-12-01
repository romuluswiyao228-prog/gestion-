import { createContext, useContext } from 'react'

export interface ToastItem {
  id: number
  message: string
  kind?: 'info' | 'success' | 'error'
}

export interface ToastContextValue {
  toasts: ToastItem[]
  push: (message: string, kind?: ToastItem['kind']) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast doit être utilisé dans un ToastProvider')
  return ctx
}
