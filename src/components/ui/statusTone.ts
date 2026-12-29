import type { SaleStatus } from '../../data/types'

export type StatusTone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral'

/** Ton de chaque statut de vente : Payée citron, Partielle ambre,
 *  À payer info, En retard danger. */
export const SALE_STATUS_TONE: Record<SaleStatus, StatusTone> = {
  payee: 'ok',
  partielle: 'warn',
  a_payer: 'info',
  en_retard: 'danger',
}
