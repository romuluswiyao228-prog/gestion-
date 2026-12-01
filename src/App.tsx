import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { useLightMode } from './lib/useLightMode'
import { BandesPage } from './pages/BandesPage'
import { ClientsPage } from './pages/ClientsPage'
import { CaissePage } from './pages/CaissePage'
import { DashboardPage } from './pages/DashboardPage'
import { DepensesPage } from './pages/DepensesPage'
import { IncubationPage } from './pages/IncubationPage'
import { RappelsPage } from './pages/RappelsPage'
import { LoginPage } from './pages/LoginPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { ProductionPage } from './pages/ProductionPage'
import { ReportPage } from './pages/ReportPage'
import { SettingsPage } from './pages/SettingsPage'
import { StocksPage } from './pages/StocksPage'
import { VentesPage } from './pages/VentesPage'
import { AuthProvider } from './auth'
import { useAuth } from './auth-context'
import { DataProvider } from './data/provider'
import { PwaManager } from './components/PwaManager'
import { ThemeProvider } from './theme'
import { ToastProvider } from './components/ui/Toast'
import { NAV_ITEMS } from './navItems'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return <Navigate to="/connexion" replace />
  return <>{children}</>
}

function LightModeAttribute() {
  const light = useLightMode()
  useEffect(() => {
    if (light) document.documentElement.setAttribute('data-light-mode', '')
    else document.documentElement.removeAttribute('data-light-mode')
  }, [light])
  return null
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <DataProvider>
          <ToastProvider>
            <LightModeAttribute />
            <PwaManager />
            <BrowserRouter>
              <Routes>
                <Route path="/connexion" element={<LoginPage />} />
                <Route
                  element={
                    <RequireAuth>
                      <Layout />
                    </RequireAuth>
                  }
                >
                  <Route index element={<Navigate to="/tableau-de-bord" replace />} />
                  <Route path="/tableau-de-bord" element={<DashboardPage />} />
                  <Route path="/bandes" element={<BandesPage />} />
                  <Route path="/production" element={<ProductionPage />} />
                  <Route path="/stocks" element={<StocksPage />} />
                  <Route path="/ventes" element={<VentesPage />} />
                  <Route path="/clients" element={<ClientsPage />} />
                  <Route path="/depenses" element={<DepensesPage />} />
                  <Route path="/caisse" element={<CaissePage />} />
                  <Route path="/incubation" element={<IncubationPage />} />
                  <Route path="/rappels" element={<RappelsPage />} />
                  <Route path="/parametres" element={<SettingsPage />} />
                  <Route path="/rapport" element={<ReportPage />} />
                  <Route path="/rapports" element={<ReportPage />} />
                  {NAV_ITEMS.filter(
                    (i) =>
                      !['/tableau-de-bord', '/parametres', '/bandes', '/production', '/stocks', '/ventes', '/clients', '/depenses', '/caisse', '/incubation', '/rappels', '/rapports'].includes(
                        i.to,
                      ),
                  ).map((item) => (
                    <Route key={item.to} path={item.to.slice(1)} element={<PlaceholderPage />} />
                  ))}
                  <Route path="*" element={<Navigate to="/tableau-de-bord" replace />} />
                </Route>
                <Route path="*" element={<Navigate to="/connexion" replace />} />
              </Routes>
            </BrowserRouter>
          </ToastProvider>
        </DataProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
