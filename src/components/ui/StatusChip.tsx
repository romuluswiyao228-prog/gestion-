import type { SaleStatus } from '../../data/types'
import { SALE_STATUS_LABEL } from '../../lib/labels'
import { SALE_STATUS_TONE } from './statusTone'
import { Chip } from './Chip'

/** Pastille de statut de vente teintée (le libellé reste toujours écrit). */
export function StatusChip({ status }: { status: SaleStatus }) {
  return <Chip tone={SALE_STATUS_TONE[status]}>{SALE_STATUS_LABEL[status]}</Chip>
}
