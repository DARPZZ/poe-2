// Formatting helpers for the Terminal arbitrage page: short currency codes, amounts, rates, data age.
import { currencyName } from '../../../lib/arbitrage'

const KNOWN: Record<string, string> = {
  'divine-orb': 'DIV',
  'chaos-orb': 'CHAOS',
  'exalted-orb': 'EXALT',
  'orb-of-annulment': 'ANNUL',
  'orb-of-alchemy': 'ALCH',
  'orb-of-chance': 'CHANCE',
  'orb-of-augmentation': 'AUG',
  'orb-of-transmutation': 'TRANS',
  'regal-orb': 'REGAL',
  'vaal-orb': 'VAAL',
  'mirror-of-kalandra': 'MIRROR',
  'gemcutters-prism': 'GCP',
  'glassblowers-bauble': 'BAUBLE',
  'artificers-orb': 'ARTIF',
  'armourers-scrap': 'SCRAP',
  'blacksmiths-whetstone': 'WHET',
  'fracturing-orb': 'FRACT',
  'jewellers-orb': 'JEWEL',
  'chance-shard': 'CHSHARD',
}
const PREFIX: Record<string, string> = { greater: 'G', perfect: 'P', lesser: 'L', ancient: 'A', diluted: 'D', concentrated: 'C' }
const STOP = new Set(['orb', 'of', 'the'])

/** Short ticker-style code for a currency id, e.g. divine-orb -> DIV, greater-exalted-orb -> G.EXALT. */
export function shortCode(id: string): string {
  if (KNOWN[id]) return KNOWN[id]
  const words = id.split(/[-_]/).filter(Boolean)
  const pre = words.length > 1 && PREFIX[words[0]] ? PREFIX[words[0]] : ''
  const rest = (pre ? words.slice(1) : words).filter((w) => !STOP.has(w))
  const restId = (pre ? words.slice(1) : words).join('-')
  const core = KNOWN[restId]
    ?? (rest.length === 0 ? words[0].slice(0, 6) : rest.length === 1 ? rest[0].slice(0, 6) : rest[0].slice(0, 3) + rest[rest.length - 1].slice(0, 3))
  return ((pre ? `${pre}.` : '') + core).toUpperCase()
}

/** The icons already show the starting currency at both ends. */
export const routeText = (path: string[]) => path.slice(1, -1)
  .map((id) => currencyName(id).replace(/\bOrb of | Orb$/gi, '').replace('Augmentation', 'Aug.').replace('Transmutation', 'Trans.'))
  .join(' → ')
export const routeNames = (path: string[]) => path.map(currencyName).join(' → ')

// Thin spaces keep thousands distinct from both dot and comma decimal separators.
export const fmtAmount = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
export const fmtShare = (share?: number) =>
  share === undefined ? '—' : share > 0 && share < 0.0001 ? '<0.01%' : `${(share * 100).toFixed(2)}%`
export { formatRoi as fmtPct } from '../../../lib/arbitrage'

export function timeAgo(iso: string | undefined, now: number): string {
  const t = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(t)) return 'unknown'
  const mins = Math.max(0, Math.round((now - t) / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const h = Math.round(mins / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}
