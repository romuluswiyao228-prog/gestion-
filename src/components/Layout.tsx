import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth-context'
import { useData } from '../data/hooks'
import { useTheme } from '../theme-context'
import { MOBILE_MAIN_PATHS, MOBILE_QUICK_ACTIONS, NAV_ITEMS, NAV_SECTIONS, NAV_SETTINGS, QUICK_ACTIONS, navLabel } from '../navItems'
import { CommandPalette } from './ui/CommandPalette'
import { Sheet } from './ui/Sheet'
import { Button } from './ui/Button'
import { GlassCard } from './ui/GlassCard'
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
  IconUser,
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
  const { settings, error: dataError, retry } = useData()
  const { theme, toggle } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [fabOpen, setFabOpen] = useState(false)
  const [plusOpen, setPlusOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [online, setOnline] = useState(() => navigator.onLine)

  // Point « En ligne / Hors ligne » discret dans l'en-tête.
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])

  // Clavier virtuel : masque la barre du bas / le bouton + et garde le
  // champ actif visible.
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
    const onFocusIn = (e: FocusEvent) => {
      if (!isField(e.target)) return
      document.documentElement.setAttribute('data-kb-open', '')
      ;(e.target as HTMLElement).scrollIntoView({ block: 'center' })
    }
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isField(document.activeElement)) {
          document.documentElement.removeAttribute('data-kb-open')
        }
      }, 50)
    }
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.documentElement.removeAttribute('data-kb-open')
    }
  }, [])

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
  const mobileQuickActions = MOBILE_QUICK_ACTIONS.filter((a) => !a.incubationOnly || incOn)
  const showSettings = !NAV_SETTINGS.incubationOnly || incOn

  // Barre du bas téléphone : 4 pages principales + « Plus » (autres pages + actions).
  const mobileMain = MOBILE_MAIN_PATHS.map((p) => navItems.find((i) => i.to === p)).filter(
    (i): i is NonNullable<typeof i> => !!i,
  )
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
        {/* En-tête collant : ordinateur = flou ; téléphone = opaque, 56 px */}
        <header
          className="mobile-header sticky top-0 z-[var(--z-header)] flex items-center gap-2 px-4 md:px-8 h-14 md:h-16 shrink-0 pt-[env(safe-area-inset-top,0px)]"
          style={{
            background: 'color-mix(in srgb, var(--bg) 88%, transparent)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderBottom: '1px solid var(--glass-border)',
          }}
        >
          <h1 className="text-[22px] md:text-2xl font-bold tracking-tight flex-1 min-w-0 truncate">{title}</h1>
          <span
            className="inline-flex items-center gap-1.5 text-[11px] text-secondary shrink-0"
            title={online ? 'En ligne' : 'Hors ligne'}
            aria-label={online ? 'En ligne' : 'Hors ligne'}
          >
            <span
              className="inline-block w-1.5 h-1.5 rounded-full"
              style={{ background: online ? 'var(--ok)' : 'var(--danger)' }}
            />
            <span className="hidden sm:inline">{online ? 'En ligne' : 'Hors ligne'}</span>
          </span>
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
          <button
            type="button"
            className="btn btn-outline md:hidden"
            onClick={() => setAccountOpen(true)}
            aria-label="Menu compte"
            aria-expanded={accountOpen}
          >
            <IconUser />
          </button>
        </header>

        <main
          className="flex-1 px-4 md:px-8 pt-4 pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+20px)] md:pb-10"
        >
          {dataError ? (
            <GlassCard className="p-10 flex flex-col items-center text-center gap-4 max-w-lg mx-auto mt-10">
              <h2 className="text-lg font-bold">Erreur de chargement</h2>
              <p className="text-sm text-secondary whitespace-pre-wrap">{dataError}</p>
              <Button onClick={retry}>Réessayer</Button>
            </GlassCard>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      {/* Bouton d'actions rapides — flotte au-dessus de la barre */}
      <button
        type="button"
        className="mobile-fab md:hidden fixed right-4 z-[var(--z-bottom-bar)] rounded-full shadow-lg"
        style={{
          bottom: 'calc(var(--mobile-nav-h) + env(safe-area-inset-bottom, 0px) + 16px)',
          width: 56,
          height: 56,
          background: 'var(--accent)',
          color: 'var(--accent-text)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        onClick={() => setFabOpen(true)}
        aria-label="Actions rapides"
        aria-expanded={fabOpen}
      >
        <IconPlus width={26} height={26} />
      </button>

      {/* Barre de navigation — téléphone : 4 pages principales + Plus, opaque */}
      <nav
        className="mobile-nav md:hidden fixed bottom-0 left-0 right-0 z-[var(--z-bottom-bar)] border-t"
        style={{
          background: 'var(--bg)',
          borderColor: 'var(--glass-border)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        aria-label="Navigation mobile"
      >
        <div
          className="flex items-stretch justify-around px-1"
          style={{ height: 'var(--mobile-nav-h)' }}
        >
          {mobileMain.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold leading-[1.15] text-center"
              style={({ isActive }) =>
                isActive
                  ? {
                      color: 'var(--accent-text)',
                      background: 'var(--accent)',
                      borderRadius: 14,
                      margin: '6px 2px',
                    }
                  : { color: 'var(--text-secondary)', margin: '6px 2px', borderRadius: 14 }
              }
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
          <button
            type="button"
            className="flex-1 flex flex-col items-center justify-center gap-0.5 px-1 text-[10px] font-semibold leading-[1.15] text-center"
            style={
              plusOpen
                ? {
                    color: 'var(--accent-text)',
                    background: 'var(--accent)',
                    borderRadius: 14,
                    margin: '6px 2px',
                  }
                : { color: 'var(--text-secondary)', margin: '6px 2px', borderRadius: 14 }
            }
            onClick={() => setPlusOpen((o) => !o)}
            aria-label="Plus de pages"
            aria-expanded={plusOpen}
          >
            <IconPlus width={20} height={20} />
            Plus
          </button>
        </div>
      </nav>

      {/* Feuille « + » : actions rapides */}
      <Sheet open={fabOpen} onClose={() => setFabOpen(false)} title="Actions rapides">
        <div className="flex flex-col gap-1">
          {mobileQuickActions.map((a) => (
            <NavLink
              key={a.label}
              to={a.to}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold hover:bg-white/5 text-left min-h-[44px]"
              onClick={() => setFabOpen(false)}
            >
              <span aria-hidden="true">{a.icon}</span>
              {a.label}
            </NavLink>
          ))}
        </div>
      </Sheet>

      {/* Feuille « Plus » : toutes les pages, regroupées comme le menu ordinateur */}
      <Sheet open={plusOpen} onClose={() => setPlusOpen(false)} title="Toutes les pages">
        <div className="flex flex-col gap-3">
          {navSections.map((section) => (
            <div key={section.title} className="flex flex-col gap-0.5">
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-secondary">
                {section.title}
              </p>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold hover:bg-white/5 text-left min-h-[44px]"
                  style={({ isActive }) =>
                    isActive ? { color: 'var(--accent)' } : { color: 'var(--text)' }
                  }
                  onClick={() => setPlusOpen(false)}
                >
                  <span aria-hidden="true">{item.icon}</span>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
          {showSettings ? (
            <div className="flex flex-col gap-0.5 pt-2 border-t" style={{ borderColor: 'var(--glass-border)' }}>
              <NavLink
                to={NAV_SETTINGS.to}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-semibold hover:bg-white/5 text-left min-h-[44px]"
                style={({ isActive }) =>
                  isActive ? { color: 'var(--accent)' } : { color: 'var(--text)' }
                }
                onClick={() => setPlusOpen(false)}
              >
                <span aria-hidden="true">{NAV_SETTINGS.icon}</span>
                {NAV_SETTINGS.label}
              </NavLink>
            </div>
          ) : null}
        </div>
      </Sheet>

      {/* Feuille compte : email + déconnexion */}
      <Sheet open={accountOpen} onClose={() => setAccountOpen(false)} title="Compte">
        <div className="flex flex-col gap-3 px-1">
          <p className="text-sm font-semibold">{user?.name ?? user?.email ?? ''}</p>
          <p className="text-xs text-secondary break-all -mt-2">{user?.email ?? ''}</p>
          <button
            type="button"
            className="btn btn-outline w-full"
            onClick={() => {
              setAccountOpen(false)
              logout()
            }}
          >
            <IconLogout width={16} height={16} />
            Se déconnecter
          </button>
        </div>
      </Sheet>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={[...paletteExtras, ...quickActions, ...navItems]}
      />
    </div>
  )
}
