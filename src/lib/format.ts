/** Formate un nombre d'œufs en notation plateaux : 46P22. */
export function formatPO(eggs: number, eggsPerTray: number): string {
  const trays = Math.floor(eggs / eggsPerTray)
  const loose = eggs % eggsPerTray
  return `${trays}P${String(loose).padStart(2, '0')}`
}

/** Parse « 46P22 » → nombre total d'œufs (avec réglage plateau). */
export function parsePO(po: string, eggsPerTray: number): number | null {
  const m = po.trim().match(/^(\d+)\s*P\s*(\d{1,2})$/i)
  if (!m) return null
  return Number(m[1]) * eggsPerTray + Number(m[2])
}

const SEP = ' '

/** Formate des FCFA : 190 400 FCFA (espace fine insécable). */
export function fcfa(n: number): string {
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(Math.round(n))
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, SEP)
  return `${sign}${grouped}${SEP}FCFA`
}
