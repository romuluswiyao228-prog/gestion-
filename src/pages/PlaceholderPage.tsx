import { useLocation } from 'react-router-dom'
import { Reveal } from '../components/Reveal'
import { EmptyState } from '../components/ui/EmptyState'
import { NAV_ITEMS } from '../navItems'

export function PlaceholderPage() {
  const location = useLocation()
  const item = NAV_ITEMS.find((i) => i.to === location.pathname)
  return (
    <Reveal delay={0} className="max-w-3xl">
      <EmptyState
        title={item?.label ?? 'Bientôt disponible'}
        message="Cette section sera disponible dans une prochaine étape. Les données sont déjà prêtes côté stockage local."
      />
    </Reveal>
  )
}
