import type { Band, EggColor } from '../data/types'

/**
 * Attribution des couleurs de courbes pour les bandes :
 * - une bande « Œufs roux » reprend --band-roux (var(--egg-roux)),
 * - une bande « Œufs blancs » reprend --band-blanc,
 * - une bande mixte a deux courbes (roux et blanc),
 * - au-delà (deuxième bande d'une même couleur, mixte supplémentaire),
 *   couleurs de secours --series-1..3 dans l'ordre.
 */

export interface BandCurve {
  /** Suffixe de clé de série : '' pour une bande simple, 'roux'/'blanc' pour une mixte. */
  sub: EggColor | null
  label: string
  colorVar: string
}

const BACKUP = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)']

/** Couleurs des courbes « par couleur » (mode couleur du tableau de bord). */
export const COLOR_CURVE_VAR: Record<EggColor, string> = {
  roux: 'var(--band-roux)',
  blanc: 'var(--band-blanc)',
}

/**
 * Renvoie, pour chaque bande, la ou les courbes à tracer (une par bande
 * simple, deux pour une bande mixte). `valuesOf` n'est pas géré ici :
 * l'appelant fournit les valeurs par sous-clé.
 */
export function bandCurves(bands: Band[]): Map<string, BandCurve[]> {
  const used = { roux: false, blanc: false, mixte: false }
  let backupIdx = 0
  const nextBackup = () => BACKUP[backupIdx++ % BACKUP.length]

  const out = new Map<string, BandCurve[]>()
  for (const b of bands) {
    if (b.eggColor === 'mixte') {
      if (!used.mixte) {
        used.mixte = true
        out.set(b.id, [
          { sub: 'roux', label: `${b.name} — Roux`, colorVar: 'var(--band-roux)' },
          { sub: 'blanc', label: `${b.name} — Blanc`, colorVar: 'var(--band-blanc)' },
        ])
      } else {
        out.set(b.id, [
          { sub: 'roux', label: `${b.name} — Roux`, colorVar: nextBackup() },
          { sub: 'blanc', label: `${b.name} — Blanc`, colorVar: nextBackup() },
        ])
      }
    } else {
      const c = b.eggColor as EggColor
      if (!used[c]) {
        used[c] = true
        out.set(b.id, [
          {
            sub: null,
            label: b.name,
            colorVar: c === 'roux' ? 'var(--band-roux)' : 'var(--band-blanc)',
          },
        ])
      } else {
        out.set(b.id, [{ sub: null, label: b.name, colorVar: nextBackup() }])
      }
    }
  }
  return out
}
