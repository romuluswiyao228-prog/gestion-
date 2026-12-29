import type { Band } from '../data/types'
import { bandEggLabel } from '../lib/labels'
import { Chip } from './ui/Chip'
import { EggDots } from './EggTag'

/**
 * Étiquette d'une bande : pastille « Œufs roux » / « Œufs blancs »
 * et la race en petit (si renseignée).
 */
export function BandTag({ band }: { band: Band }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Chip>
        <EggDots color={band.eggColor} size={9} />
        {bandEggLabel(band)}
      </Chip>
      {band.breed ? <span className="text-xs text-secondary">{band.breed}</span> : null}
    </span>
  )
}
