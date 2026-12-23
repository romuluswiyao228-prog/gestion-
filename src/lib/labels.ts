import type { Band, BandColor, Channel, ClientType, EggColor, PaymentMethod, SaleStatus, Settlement } from '../data/types'

/** Nom complet de la couleur d'œuf : « Œufs roux » ou « Œufs blancs ». */
export function eggColorLabel(color: EggColor | 'mixte'): string {
  if (color === 'roux') return 'Œufs roux'
  if (color === 'mixte') return 'Mixte'
  return 'Œufs blancs'
}

export const EGG_COLOR_LABEL: Record<EggColor, string> = {
  roux: eggColorLabel('roux'),
  blanc: eggColorLabel('blanc'),
}

export const BAND_COLOR_LABEL: Record<BandColor, string> = {
  roux: 'Œufs roux',
  blanc: 'Œufs blancs',
  mixte: 'Mixte (roux et blanc)',
}

/** Étiquette « Œufs roux » / « Œufs blancs » d'une bande. */
export function bandEggLabel(band: Band): string {
  return eggColorLabel(band.eggColor)
}

/** Libellé d'option de sélection : « Nord — Œufs roux · ISA Brown ». */
export function bandOptionLabel(band: Band): string {
  return `${band.name} — ${bandEggLabel(band)}${band.breed ? ` · ${band.breed}` : ''}`
}

export const CHANNEL_LABEL: Record<Channel, string> = { ferme: 'Ferme', boutique: 'Boutique' }

export const CLIENT_TYPE_LABEL: Record<ClientType, string> = {
  revendeur: 'Revendeur',
  boutique: 'Boutique',
  particulier: 'Particulier',
}

export const SETTLEMENT_LABEL: Record<Settlement, string> = {
  enlevement: 'À l’enlèvement',
  fin_semaine: 'Fin de semaine',
  fin_mois: 'Fin de mois',
}

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  especes: 'Espèces',
  mobile: 'Mobile Money',
  virement: 'Virement',
  autre: 'Autre',
}

export const SALE_STATUS_LABEL: Record<SaleStatus, string> = {
  payee: 'Payée',
  partielle: 'Partielle',
  a_payer: 'À payer',
  en_retard: 'En retard',
}

export const SUPPLY_CATEGORY_LABEL: Record<string, string> = {
  aliment: 'Aliment',
  ingredient: 'Ingrédient',
  provende: 'Provende',
  medicament: 'Médicament',
  vaccin: 'Vaccin',
  materiel: 'Matériel',
  autre: 'Autre',
}

export const SUPPLY_MOVEMENT_LABEL: Record<string, string> = {
  entree: 'Entrée',
  sortie: 'Sortie',
  fabrication_entree: 'Fabrication (entrée)',
  fabrication_sortie: 'Fabrication (sortie)',
  perte: 'Perte',
  ajustement: 'Ajustement',
}
