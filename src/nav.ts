import type { ReactNode } from 'react'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  keywords?: string[]
  /** Action personnalisée exécutée par la palette (prioritaire sur `to`). */
  action?: () => void
  /** Masqué quand le module Incubation est désactivé. */
  incubationOnly?: boolean
}
