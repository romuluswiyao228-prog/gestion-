/* eslint-disable react-refresh/only-export-components -- module de données de navigation (icônes JSX), pas un composant */
import type { NavItem } from './nav'
import {
  IconBands,
  IconCash,
  IconClients,
  IconDashboard,
  IconExpenses,
  IconIncubation,
  IconProduction,
  IconReminders,
  IconReports,
  IconSales,
  IconSettings,
  IconStock,
} from './components/layout/icons'

export interface NavSection {
  title: string
  items: NavItem[]
}

const DASHBOARD: NavItem = {
  to: '/tableau-de-bord',
  label: 'Tableau de bord',
  icon: <IconDashboard />,
  keywords: ['dashboard', 'accueil'],
}
const PRODUCTION: NavItem = {
  to: '/production',
  label: 'Production',
  icon: <IconProduction />,
  keywords: ['ponte', 'œufs', 'poussins'],
}
const BANDES: NavItem = {
  to: '/bandes',
  label: 'Bandes',
  icon: <IconBands />,
  keywords: ['lots', 'poules', 'isa', 'leghorn'],
}
const STOCKS: NavItem = {
  to: '/stocks',
  label: 'Stocks',
  icon: <IconStock />,
  keywords: ['stock', 'œufs'],
}
const INCUBATION: NavItem = {
  to: '/incubation',
  label: 'Incubation',
  icon: <IconIncubation />,
  keywords: ['poussins', 'œufs à couver'],
  incubationOnly: true,
}
const VENTES: NavItem = {
  to: '/ventes',
  label: 'Ventes',
  icon: <IconSales />,
  keywords: ['vente', 'prix'],
}
const CLIENTS: NavItem = {
  to: '/clients',
  label: 'Clients',
  icon: <IconClients />,
  keywords: ['client'],
}
const DEPENSES: NavItem = {
  to: '/depenses',
  label: 'Dépenses',
  icon: <IconExpenses />,
  keywords: ['charges', 'dépense'],
}
const CAISSE: NavItem = {
  to: '/caisse',
  label: 'Caisse',
  icon: <IconCash />,
  keywords: ['argent', 'paiement'],
}
const RAPPELS: NavItem = {
  to: '/rappels',
  label: 'Rappels',
  icon: <IconReminders />,
  keywords: ['rappel', 'événement'],
}
const RAPPORTS: NavItem = {
  to: '/rapports',
  label: 'Rapports',
  icon: <IconReports />,
  keywords: ['rapport', 'stats'],
}
const PARAMETRES: NavItem = {
  to: '/parametres',
  label: 'Paramètres',
  icon: <IconSettings />,
  keywords: ['réglages', 'config'],
}

export const NAV_SECTIONS: NavSection[] = [
  { title: 'Pilotage', items: [DASHBOARD] },
  { title: 'Production', items: [PRODUCTION, BANDES, STOCKS, INCUBATION] },
  { title: 'Ventes', items: [VENTES, CLIENTS] },
  { title: 'Finances', items: [DEPENSES, CAISSE] },
  { title: 'Suivi', items: [RAPPELS, RAPPORTS] },
]

/** Paramètres : épinglé en bas du menu latéral. */
export const NAV_SETTINGS = PARAMETRES

/** Liste plate (recherche rapide, étiquettes). */
export const NAV_ITEMS: NavItem[] = [...NAV_SECTIONS.flatMap((s) => s.items), PARAMETRES]

/** Les 4 pages principales de la barre du bas sur téléphone. */
export const MOBILE_MAIN_PATHS = ['/tableau-de-bord', '/production', '/ventes', '/depenses']

/** Actions du bouton « + » flottant du bas de l'écran téléphone. */
export const MOBILE_QUICK_ACTIONS: NavItem[] = [
  { to: '/production', label: 'Saisir la production', icon: <IconProduction />, keywords: ['saisie', 'ponte'] },
  { to: '/ventes?action=new', label: 'Nouvelle vente', icon: <IconSales />, keywords: ['vente'] },
  { to: '/depenses?action=new', label: 'Nouvelle dépense', icon: <IconExpenses />, keywords: ['dépense'] },
  { to: '/stocks?tab=appro&action=sortie', label: 'Sortie de stock', icon: <IconStock />, keywords: ['sortie', 'stock'] },
  { to: '/ventes', label: 'Encaisser', icon: <IconCash />, keywords: ['encaisser', 'paiement'] },
]

export const QUICK_ACTIONS: NavItem[] = [
  { to: '/ventes?action=new', label: 'Nouvelle vente', icon: <IconSales />, keywords: ['vente', 'vendre', 'plateau'] },
  { to: '/clients?action=new', label: 'Nouveau client', icon: <IconClients />, keywords: ['client', 'créer'] },
  { to: '/ventes', label: 'Encaisser', icon: <IconCash />, keywords: ['encaisser', 'paiement', 'impayé'] },
  { to: '/ventes?tab=prix', label: 'Changer un prix', icon: <IconSales />, keywords: ['prix', 'tarif'] },
  { to: '/depenses?action=new', label: 'Nouvelle dépense', icon: <IconExpenses />, keywords: ['dépense', 'charge', 'coût'] },
  { to: '/caisse?action=new', label: 'Mouvement de caisse', icon: <IconCash />, keywords: ['caisse', 'apport', 'retrait', 'entrée', 'sortie'] },
  { to: '/caisse?action=count', label: 'Compter la caisse', icon: <IconCash />, keywords: ['comptage', 'écart', 'caisse'] },
  { to: '/stocks?tab=appro&action=entree', label: 'Entrée de stock', icon: <IconStock />, keywords: ['entrée', 'achat', 'stock', 'approvisionnement'] },
  { to: '/stocks?tab=appro&action=sortie', label: 'Sortie de stock', icon: <IconStock />, keywords: ['sortie', 'consommation', 'stock'] },
  { to: '/stocks?tab=appro&action=fabrication', label: 'Fabrication de provende', icon: <IconStock />, keywords: ['provende', 'fabrication', 'aliment'] },
  { to: '/stocks?action=sortie', label: 'Sortie d’œufs', icon: <IconStock />, keywords: ['sortie œufs', 'casse', 'perte', 'don'] },
  { to: '/rappels?action=new', label: 'Nouveau rappel', icon: <IconReminders />, keywords: ['rappel', 'à faire'] },
  { to: '/incubation?action=new', label: 'Mettre en incubation', icon: <IconIncubation />, keywords: ['incubation', 'éclosion', 'poussins'], incubationOnly: true },
  { to: '/rapports', label: 'Ouvrir un rapport', icon: <IconReports />, keywords: ['rapport', 'bilan', 'impression'] },
  { to: '/parametres?action=backup', label: 'Exporter une sauvegarde', icon: <IconSettings />, keywords: ['sauvegarde', 'export', 'backup', 'json'] },
  { to: '/production', label: 'Saisir la production', icon: <IconProduction />, keywords: ['saisie', 'ponte'] },
  { to: '/bandes?action=new', label: 'Nouvelle bande', icon: <IconBands />, keywords: ['créer', 'lot'] },
  { to: '/production?action=event', label: 'Ajouter un événement', icon: <IconReminders />, keywords: ['événement', 'rappel'] },
]

export function navLabel(path: string): string {
  const clean = path.split('?')[0]
  return NAV_ITEMS.find((i) => i.to === clean)?.label ?? ''
}
