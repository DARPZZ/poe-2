import { currencyName } from '../../lib/arbitrage'

// Original decorative emblems. Related items share a motif and use their full names for identification.
const slot: Record<string, number> = {
  'divine-orb': 0, 'chaos-orb': 1, 'exalted-orb': 2, 'orb-of-augmentation': 3,
  'orb-of-chance': 4, 'regal-orb': 5, 'gemcutters-prism': 6, 'orb-of-annulment': 7,
  'vaal-orb': 8, 'orb-of-alchemy': 9, 'orb-of-transmutation': 10, 'artificers-orb': 11,
  'fracturing-orb': 12, 'mirrored-fossil': 13, 'scroll-of-wisdom': 14, 'mirror-of-kalandra': 15,
}

function artwork(id: string) {
  const base = id.replace(/^(perfect|greater|lesser)-/, '')
  if (slot[base] !== undefined) return slot[base]
  if (/lock|key|coin/.test(base)) return 4
  if (/legacy|lineage|decree/.test(base)) return 14
  if (/gaze|eye|soul/.test(base)) return 8
  if (/bone|cranium|jaw|rib|collar|fossil/.test(base)) return 13
  if (/rune|core|tablet/.test(base)) return 11
  if (/essence|omen/.test(base)) return 12
  if (/scroll|contract|logbook/.test(base)) return 14
  if (/shard|splinter|crystal/.test(base)) return 10
  if (/distill|flask|oil|catalyst/.test(base)) return 9
  if (/jewel|gem/.test(base)) return 6
  return 15
}

export function CurrencyIcon({ id, size = 28 }: { id: string; size?: number }) {
  const index = artwork(id)
  return (
    <span
      aria-hidden
      title={currencyName(id)}
      className="inline-block shrink-0 align-middle"
      style={{
        width: size, height: size,
        backgroundImage: `url("${import.meta.env.BASE_URL}art/orbs.png")`,
        backgroundSize: '400% 400%',
        backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 100 / 3}%`,
        clipPath: 'inset(1% round 14%)',
        filter: id.startsWith('perfect-') ? 'hue-rotate(34deg) brightness(1.2)' : id.startsWith('greater-') ? 'hue-rotate(-30deg)' : undefined,
      }}
    />
  )
}
