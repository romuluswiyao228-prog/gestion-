import { useEffect, useState } from 'react'

const QUERY = '(max-width: 767.98px)'

/** Vrai sous le breakpoint « téléphone » (≤ 767 px). */
export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(QUERY).matches,
  )
  useEffect(() => {
    const q = window.matchMedia(QUERY)
    const onChange = () => setMobile(q.matches)
    q.addEventListener('change', onChange)
    return () => q.removeEventListener('change', onChange)
  }, [])
  return mobile
}
