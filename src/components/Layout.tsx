import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth-context'
import { useData } from '../data/hooks'
import { useTheme } from '../theme-context'
import { MOBILE_MAIN_PATHS, NAV_ITEMS, NAV_SECTIONS, NAV_SETTINGS, QUICK_ACTIONS, navLabel } from '../navItems'
import { CommandPalette } from './ui/CommandPalette'
import { addDays, todayISO } from '../lib/dates'
import {
  IconDashboard,
  IconLogout,
  IconMoon,
  IconPlus,
  IconProduction,
  IconReports,
  IconSearch,
  IconSun,
} from './layout/icons'

function linkClass({ isActive }: { isActive: boolean }) {
  return `flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
    isActive ? '' : 'hover:bg-white/5'
  }`
}
function linkStyle(isActive: boolean) {
  return isActive
    ? { background: 'var(--accent)', color: 'var(--accent-text)' }
    : { color: 'var(--text-secondary)' }
}

export function Layout() {
  const { logout, user } = useAuth()
  const { settings } = useData()
  const { theme, toggle } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const title = navLabel(location.pathname) || settings.farmName

  // Module Incubation : masqué du menu et des actions rapides s'il est désactivé.
  const incOn = !!settings.incubationEnabled
  const navItems = NAV_ITEMS.filter((i) => !i.incubationOnly || incOn)
  const navSections = NAV_SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.incubationOnly || incOn),
  })).filter((s) => s.items.length > 0)
  const quickActions = QUICK_ACTIONS.filter((a) => !a.incubationOnly || incOn)
  const showSettings = !NAV_SETTINGS.incubationOnly || incOn

  // Barre du bas téléphone : 4 pages principales + « Plus » (autres pages + actions).
  const mobileMain = MOBILE_MAIN_PATHS.map((p) => navItems.find((i) => i.to === p)).filter(
    (i): i is NonNullable<typeof i> => !!i,
  )
  const mobileOthers = navItems.filter((i) => !MOBILE_MAIN_PATHS.includes(i.to))

  // Actions supplémentaires de la palette (thème, périodes, export)
  const t = todayISO()
  const firstOfMonth = `${t.slice(0, 8)}01`
  const paletteExtras: import('../nav').NavItem[] = [
    {
      to: '#tableau-de-bord',
      label: 'Aller au tableau de bord',
      icon: <IconDashboard />,
      keywords: ['dashboard', 'accueil', 'tableau'],
      action: () => navigate('/tableau-de-bord'),
    },
    {
      to: '#export-rapport',
      label: 'Exporter le rapport',
      icon: <IconReports />,
      keywords: ['exporter', 'pdf', 'imprimer', 'rapport'],
      action: () => navigate('/rapport'),
    },
    {
      to: '#theme',
      label: 'Changer de thème',
      icon: theme === 'noir' ? <IconSun /> : <IconMoon />,
      keywords: ['thème', 'noir', 'blanc', 'dark', 'light'],
      action: toggle,
    },
    {
      to: '#periode-hier',
      label: 'Période : hier',
      icon: <IconProduction />,
      keywords: ['période', 'hier', 'jour'],
      action: () => navigate(`/tableau-de-bord?from=${addDays(t, -1)}&to=${addDays(t, -1)}`),
    },
    {
      to: '#periode-7j',
      label: 'Période : 7 jours',
      icon: <IconProduction />,
      keywords: ['période', 'semaine', '7 jours'],
      action: () => navigate(`/tableau-de-bord?from=${addDays(t, -6)}&to=${t}`),
    },
    {
      to: '#periode-mois',
      label: 'Période : ce mois',
      icon: <IconProduction />,
      keywords: ['période', 'mois'],
      action: () => navigate(`/tableau-de-bord?from=${firstOfMonth}&to=${t}`),
    },
  ]

  return (
    <div className="min-h-full flex">
      {/* Menu latéral — ordinateur : sections, défilement propre, bloc fixe en bas */}
      <aside className="hidden md:flex flex-col w-60 shrink-0 sticky top-0 h-screen p-3 gap-1">
        <div className="px-2.5 py-1.5 mb-1">
          <p className="font-bold text-base tracking-tight">Farm Manager</p>
          <p className="text-[11px] text-secondary truncate">{settings.farmName}</p>
        </div>
        <nav
          aria-label="Navigation principale"
          className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-0.5 pb-3"
          style={{ maskImage: 'linear-gradient(to bottom, black 92%, transparent)' }}
        >
          {navSections.map((section) => (
            <div key={section.title} className="flex flex-col gap-0.5 pt-2 first:pt-0">
              <p className="px-2.5 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-secondary">
                {section.title}
              </p>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={linkClass}
                  style={({ isActive }) => linkStyle(isActive)}
                >
                  {item.icon}
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        {showSettings ? (
          <NavLink
            to={NAV_SETTINGS.to}
            className={linkClass}
            style={({ isActive }) => linkStyle(isActive)}
          >
            {NAV_SETTINGS.icon}
            {NAV_SETTINGS.label}
          </NavLink>
        ) : null}
        <div className="flex flex-col gap-1.5 pt-2 border-t shrink-0" style={{ borderColor: 'var(--glass-border)' }}>
          <button
            type="button"
            className="btn btn-outline w-full !py-1.5 text-xs"
            onClick={() => setPaletteOpen(true)}
          >
            <IconSearch width={14} height={14} />
            Recherche
            <kbd className="ml-auto text-[10px] opacity-60">Ctrl K</kbd>
          </button>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-secondary truncate flex-1">{user?.email}</span>
            <button
              type="button"
              className="btn btn-outline !px-2 !py-1.5"
              onClick={toggle}
              aria-label={theme === 'noir' ? 'Passer au mode blanc' : 'Passer au mode noir'}
              title={theme === 'noir' ? 'Mode blanc' : 'Mode noir'}
            >
              {theme === 'noir' ? <IconSun /> : <IconMoon />}
            </button>
            <button
              type="button"
              className="btn btn-outline !px-2 !py-1.5"
              onClick={logout}
              aria-label="Se déconnecter"
              title="Se déconnecter"
            >
              <IconLogout />
            </button>
          </div>
        </div>
      </aside>

      {/* Contenu */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* En-tête collant : fond opaque + flou, hauteur fixe, rien ne transparaît */}
        <header
          className="sticky top-0 z-30 flex items-center gap-3 px-4 md:px-8 h-16 shrink-0"
          style={{
            background: 'color-mix(in srgb, var(--bg) 88%, transparent)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderBottom: '1px solid var(--glass-border)',
          }}
        >
          <div className="md:hidden">
            <p className="font-bold">Farm Manager</p>
          </div>
          <h1 className="text-lg md:text-2xl font-bold tracking-tight flex-1 min-w-0 truncate">{title}</h1>
          <button
            type="button"
            className="btn btn-outline md:hidden"
            onClick={() => setPaletteOpen(true)}
            aria-label="Recherche rapide"
          >
            <IconSearch />
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={toggle}
            aria-label={theme === 'noir' ? 'Passer au mode blanc' : 'Passer au mode noir'}
            title={theme === 'noir' ? 'Mode blanc' : 'Mode noir'}
          >
            {theme === 'noir' ? <IconSun /> : <IconMoon />}
            <span className="hidden md:inline">{theme === 'noir' ? 'Mode blanc' : 'Mode noir'}</span>
          </button>
          <button
            type="button"
            className="btn btn-outline hidden md:inline-flex"
            onClick={logout}
          >
            <IconLogout width={16} height={16} />
            Déconnexion
          </button>
        </header>

        <main className="flex-1 px-4 md:px-8 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Barre de navigation — téléphone : 4 pages principales + Plus */}
      <nav
        className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40 glass-strong flex items-center gap-1 px-2 py-1.5"
        style={{ borderRadius: 20 }}
        aria-label="Navigation mobile"
      >
        {mobileMain.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-semibold"
            style={({ isActive }) =>
              isActive
                ? { color: 'var(--accent-text)', background: 'var(--accent)' }
                : { color: 'var(--text-secondary)' }
            }
          >
            {item.icon}
            {item.label.split(' ')[0]}
          </NavLink>
        ))}
        <button
          type="button"
          className="flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[10px] font-semibold"
          style={
            quickOpen
              ? { color: 'var(--accent-text)', background: 'var(--accent)' }
              : { color: 'var(--text-secondary)' }
          }
          onClick={() => setQuickOpen((o) => !o)}
          aria-label="Plus de pages et d’actions"
          aria-expanded={quickOpen}
        >
          <IconPlus width={20} height={20} />
          Plus
        </button>
      </nav>

      {/* Feuille « Plus » mobile : actions rapides puis autres pages */}
      {quickOpen ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setQuickOpen(false)} aria-hidden="true" />
          <div
            className="md:hidden fixed bottom-24 left-1/2 -translate-x-1/2 z-50 glass-strong p-2 w-72 max-h-[70vh] overflow-y-auto toast-in"
            role="menu"
          >
            <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
              Actions rapides
            </p>
            {quickActions.map((a) => (
              <NavLink
                key={a.label}
                to={a.to}
                role="menuitem"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold hover:bg-white/5 text-left"
                onClick={() => setQuickOpen(false)}
              >
                <span aria-hidden="true">{a.icon}</span>
                {a.label}
              </NavLink>
            ))}
            <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
              Autres pages
            </p>
            {mobileOthers.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                role="menuitem"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold hover:bg-white/5 text-left"
                onClick={() => setQuickOpen(false)}
              >
                <span aria-hidden="true">{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </div>
        </>
      ) : null}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={[...paletteExtras, ...quickActions, ...navItems]}
      />
    </div>
  )
}
