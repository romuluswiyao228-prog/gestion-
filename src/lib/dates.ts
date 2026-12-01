/**
 * Helpers de dates au fuseau de Lomé (UTC — le Togo n'a pas d'heure
 * d'été, UTC correspond à l'heure locale de la ferme toute l'année).
 * Toutes les dates « métier » sont des chaînes ISO yyyy-mm-dd.
 */

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export type RangeKey = '7j' | '30j' | 'mois'

/** Renvoie la plage { from, to } correspondant à un raccourci. */
export function rangeFor(key: RangeKey, today: string = todayISO()): { from: string; to: string } {
  switch (key) {
    case '7j':
      return { from: addDays(today, -6), to: today }
    case '30j':
      return { from: addDays(today, -29), to: today }
    case 'mois': {
      const from = `${today.slice(0, 7)}-01`
      return { from, to: today }
    }
  }
}

export function isISODate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
}

/** « 2026-11-18 » → « 18/11/2026 » */
export function formatDateFR(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export const WEEKDAYS_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
export const MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
]

export function weekdayFR(iso: string): string {
  return WEEKDAYS_FR[new Date(`${iso}T00:00:00Z`).getUTCDay()]
}
