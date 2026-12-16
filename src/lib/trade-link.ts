import type { ItemClass, ParsedItem, ParsedMod } from './types'
import tradeStats from '../data/trade-stats.json'

/*
 * "Price check on trade" deep links for the official PoE 2 trade site.
 * Fully client-side: stat ids come from src/data/trade-stats.json (refresh with
 * `node scripts/update-trade-stats.mjs`); no API calls at runtime.
 */

export const DEFAULT_LEAGUE = 'Conquerors of Wraeclast'

const TRADE_BASE = 'https://www.pathofexile.com/trade2/search/poe2/'

type StatType = 'explicit' | 'implicit' | 'fractured' | 'desecrated' | 'rune' | 'enchant'
interface TradeStat { id: string; text: string; type: string }

export interface TradeStatMatch {
  id: string
  value?: number
  /** Other ids with the same text (e.g. local vs global variants we cannot tell apart). */
  alternatives?: string[]
}

export interface TradeLinkOptions {
  /** 0..1, fraction of each rolled value used as the filter minimum. Default 0.85. */
  strictness?: number
  /** Max number of stat filters. Default 6. */
  maxMods?: number
}

// ---------------------------------------------------------------------------
// Text normalisation and index
// ---------------------------------------------------------------------------

const NUM_RE = /[+-]?\d+(?:\.\d+)?/g

/** Lowercase, collapse whitespace, unify dashes/quotes. */
function norm(s: string): string {
  return s
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Index key: type + normalised trade text with any " (Local)" suffix removed. */
interface IndexEntry { id: string; local: boolean }
let index: Map<string, IndexEntry[]> | undefined

function getIndex(): Map<string, IndexEntry[]> {
  if (index) return index
  index = new Map()
  for (const s of tradeStats as TradeStat[]) {
    const local = /\s*\(local\)\s*$/i.test(s.text)
    // Multi-line trade texts: match on the first line only.
    const text = s.text.replace(/\s*\(local\)\s*$/i, '').split('\n')[0]
    const key = `${s.type}|${norm(text)}`
    const list = index.get(key)
    if (list) list.push({ id: s.id, local })
    else index.set(key, [{ id: s.id, local }])
  }
  return index
}

/** Remove copy-paste annotations: "(implicit)", "(rune)", roll ranges "(80-89)", etc. */
function cleanModText(text: string): string {
  return text
    .replace(/\((?:implicit|rune|augment(?:ed)?|enchant(?:ed)?|fractured|desecrated|crafted|unmet|veiled|corrupted)\)/gi, '')
    .replace(/\(\s*-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?\s*\)/g, '') // "+82(80-89) to ..."
    .replace(/\s+/g, ' ')
    .trim()
}

/** Mod text -> trade template form + the value to filter on (average for "# to #"). */
function toTemplate(text: string): { template: string; value?: number } {
  const clean = cleanModText(text)
  const nums = (clean.match(NUM_RE) ?? []).map(Number)
  const template = clean.replace(NUM_RE, '#')
  let value: number | undefined
  if (nums.length === 1) value = nums[0]
  else if (nums.length >= 2 && /# to #/.test(template)) value = (nums[0] + nums[1]) / 2
  else if (nums.length >= 2) value = nums[0]
  return { template, value }
}

function statTypeFor(mod: ParsedMod): StatType {
  if (mod.fractured) return 'fractured'
  if (mod.desecrated) return 'desecrated'
  switch (mod.kind) {
    case 'implicit': return 'implicit'
    case 'rune': return 'rune'
    case 'enchant': return 'enchant'
    default: return 'explicit'
  }
}

const WEAPONS = new Set<ItemClass>([
  'One Hand Mace', 'Two Hand Mace', 'Spear', 'Quarterstaff', 'Bow', 'Crossbow', 'Wand', 'Staff',
  'Sceptre', 'Claw', 'Dagger', 'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'Flail',
])
const ARMOUR = new Set<ItemClass>(['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus'])

/** Whether a "(Local)" trade stat applies to this text on this item class. */
function wantsLocal(cls: ItemClass | undefined, template: string): boolean {
  if (!cls) return false
  if (WEAPONS.has(cls)) return true
  if (ARMOUR.has(cls)) return /armour|evasion|energy shield|block/i.test(template)
  return false
}

function lookup(type: StatType, template: string, cls?: ItemClass): TradeStatMatch | undefined {
  const idx = getIndex()
  let list = idx.get(`${type}|${norm(template)}`)
  // Trade texts omit the leading "+" ("# to maximum Life"); our template turned "+82" into "#" already,
  // but also try without a stray leading sign just in case.
  if (!list) list = idx.get(`${type}|${norm(template.replace(/^[+-]\s*/, ''))}`)
  if (!list?.length) return undefined
  const local = wantsLocal(cls, template)
  const preferred = list.filter((e) => e.local === local)
  const pool = preferred.length ? preferred : list
  const [first, ...rest] = pool
  return rest.length ? { id: first.id, alternatives: rest.map((e) => e.id) } : { id: first.id }
}

function matchWithClass(mod: ParsedMod, cls?: ItemClass): TradeStatMatch | undefined {
  const { template, value } = toTemplate(mod.text)
  const type = statTypeFor(mod)
  const types: StatType[] = type === 'explicit' ? ['explicit'] : [type, 'explicit']

  for (const t of types) {
    const hit = lookup(t, template, cls)
    if (hit) return { ...hit, value }
    // "reduced"/"less" mods are listed on trade as the "increased"/"more" stat with a negative value.
    const flipped = template.replace(/\breduced\b/i, 'increased').replace(/\bless\b/i, 'more')
    if (flipped !== template) {
      const h2 = lookup(t, flipped, cls)
      if (h2) return { ...h2, value: value === undefined ? undefined : -value }
    }
  }
  return undefined
}

/** Match a parsed mod line to an official trade stat id. */
export function matchTradeStat(mod: ParsedMod): { id: string; value?: number } | undefined {
  const m = matchWithClass(mod)
  return m && { id: m.id, value: m.value }
}

// ---------------------------------------------------------------------------
// Query + URL
// ---------------------------------------------------------------------------

interface StatFilter { id: string; value?: { min: number }; disabled?: boolean }

function minFor(value: number | undefined, strictness: number): { min: number } | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  if (value < 0) return undefined // negative rolls: don't constrain
  return { min: Math.floor(value * strictness) }
}

/** Build the trade search body ({query, sort}) for an item. */
export function buildTradeQuery(item: ParsedItem, opts: TradeLinkOptions = {}): object {
  const strictness = Math.min(1, Math.max(0, opts.strictness ?? 0.85))
  const maxMods = opts.maxMods ?? 6
  const isUnique = item.rarity === 'Unique'

  const andFilters: StatFilter[] = []
  const countGroups: { type: 'count'; value: { min: 1 }; filters: StatFilter[] }[] = []
  const seen = new Set<string>()

  // Uniques are found by name; their stats only narrow rolls, so keep fewer.
  const mods = [...item.explicits, ...item.implicits.filter((m) => m.kind !== 'enchant' || isUnique)]
  for (const mod of mods) {
    if (andFilters.length + countGroups.length >= maxMods) break
    const m = matchWithClass(mod, item.itemClass)
    if (!m || seen.has(m.id)) continue
    seen.add(m.id)
    const value = minFor(m.value, strictness)
    if (m.alternatives?.length) {
      // Same text, several ids (e.g. local/global we can't tell apart): require any one of them.
      countGroups.push({
        type: 'count',
        value: { min: 1 },
        filters: [m.id, ...m.alternatives].map((id) => (value ? { id, value } : { id })),
      })
    } else {
      andFilters.push(value ? { id: m.id, value } : { id: m.id })
    }
  }

  const rarity = item.rarity === 'Unique' ? 'unique'
    : item.rarity === 'Rare' ? 'rare'
    : item.rarity === 'Magic' ? 'magic'
    : item.rarity === 'Normal' ? 'normal'
    : 'nonunique'

  const filters: Record<string, unknown> = {
    type_filters: { filters: { rarity: { option: rarity } } },
  }
  if (item.itemLevel !== undefined && item.itemLevel >= 75 && !isUnique) {
    filters.misc_filters = { filters: { ilvl: { min: item.itemLevel } } }
  }

  const query: Record<string, unknown> = { status: { option: 'online' } }
  if (isUnique && item.name) query.name = item.name
  if (item.baseType) query.type = item.baseType
  query.stats = [{ type: 'and', filters: andFilters }, ...countGroups]
  query.filters = filters

  return { query, sort: { price: 'asc' } }
}

function base64UrlNoPad(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * Official trade site URL pre-filled for the item.
 * Preferred: /trade2/search/poe2/{league}/{base64url(gzip(JSON of query))} (the site's own search-id format).
 * Fallback (no CompressionStream): ?q={JSON of {query, sort}}.
 */
export async function buildTradeUrl(
  item: ParsedItem,
  league: string = DEFAULT_LEAGUE,
  opts?: TradeLinkOptions,
): Promise<string> {
  const body = buildTradeQuery(item, opts) as { query: object; sort: object }
  const base = TRADE_BASE + encodeURIComponent(league)
  if (typeof CompressionStream !== 'undefined') {
    try {
      return `${base}/${base64UrlNoPad(await gzip(JSON.stringify(body.query)))}`
    } catch {
      /* fall through to ?q= */
    }
  }
  return buildTradeUrlLegacy(item, league, opts)
}

/** Synchronous `?q=` form (older link style used by PoB2 / Awakened Trade). */
export function buildTradeUrlLegacy(item: ParsedItem, league: string = DEFAULT_LEAGUE, opts?: TradeLinkOptions): string {
  return `${TRADE_BASE}${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(buildTradeQuery(item, opts)))}`
}
