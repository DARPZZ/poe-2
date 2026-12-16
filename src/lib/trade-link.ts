import type { ItemClass, ModAssessment, ParsedItem, ParsedMod } from './types'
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

/**
 * How wide the trade search is.
 * - exact:   every matched mod required at ~90% of its roll, exact base type, ilvl min.
 * - similar: valuable mods required at ~75% of their rolls, filler added but unticked,
 *            rares searched by item category instead of base type, no ilvl min.
 * - broad:   only the top 2-3 mods at ~60% (at least 2 of 3 required), category search.
 */
export type TradeBreadth = 'exact' | 'similar' | 'broad'

export interface TradeLinkOptions {
  /**
   * 0..1, fraction of each rolled value used as the filter minimum. Overrides the breadth's
   * own factor when given (exact 0.9, similar 0.75, broad 0.6).
   */
  strictness?: number
  /**
   * Max number of mods turned into filters (active + unticked). Default 6. A mod with several
   * matching ids (e.g. local/global variants) can add several filters.
   */
  maxMods?: number
  /** Search breadth preset. Default 'similar'. */
  breadth?: TradeBreadth
  /** The advisor's ratings (Analysis.mods), used to tell valuable mods from filler. */
  assessments?: ModAssessment[]
}

const BREADTH_FACTOR: Record<TradeBreadth, number> = { exact: 0.9, similar: 0.75, broad: 0.6 }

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

/**
 * Index key: type + normalised trade text with any " (Local)" suffix removed.
 * Multi-line trade texts are keyed by their first line only, flagged `multiline`.
 */
interface IndexEntry { id: string; local: boolean; multiline: boolean }
let index: Map<string, IndexEntry[]> | undefined

function getIndex(): Map<string, IndexEntry[]> {
  if (index) return index
  index = new Map()
  for (const s of tradeStats as TradeStat[]) {
    const local = /\s*\(local\)\s*$/i.test(s.text)
    // Multi-line trade texts: match on the first line only (exact single-line stats win in lookup).
    const lines = s.text.replace(/\s*\(local\)\s*$/i, '').split('\n')
    const key = `${s.type}|${norm(lines[0])}`
    const entry: IndexEntry = { id: s.id, local, multiline: lines.length > 1 }
    const list = index.get(key)
    if (list) list.push(entry)
    else index.set(key, [entry])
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
  // A full-text (single-line) match beats multi-line stats that merely share the first line,
  // e.g. "#% increased Rarity of Items found" vs the unique-only
  // "...Rarity of Items found\nYour other Modifiers to Rarity of Items found do not apply".
  const single = list.filter((e) => !e.multiline)
  if (single.length) list = single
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
interface StatGroup { type: 'and' | 'count'; value?: { min: number }; filters: StatFilter[] }

/**
 * Filter minimum for a rolled value: `value × factor`, rounded down, never above the roll.
 * Values >= 1 become integers (min 1 so a small roll still counts); sub-1 values keep one decimal.
 * Negative rolls (e.g. "reduced" mods flipped to "increased") are left unconstrained.
 */
function minFor(value: number | undefined, factor: number): { min: number } | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  if (value < 0) return undefined // negative rolls: don't constrain
  const raw = value * factor + 1e-9 // 1e-9 absorbs float noise like 100 * 0.57 = 56.99999…
  let min: number
  if (value >= 1) min = Math.max(1, Math.floor(raw))
  else min = Math.floor(raw * 10) / 10
  if (min > value) min = Math.floor(value) // can't happen with factor <= 1, but never exceed the roll
  return min > 0 ? { min } : undefined
}

/*
 * Trade category ids for "similar"/"broad" searches (query.filters.type_filters.filters.category).
 * Verified against https://www.pathofexile.com/api/trade2/data/filters (type_filters → category).
 * "armour.shield" is the site's "Any Shield" option.
 */
const CATEGORY: Partial<Record<ItemClass, string>> = {
  'Body Armour': 'armour.chest', Helmet: 'armour.helmet', Gloves: 'armour.gloves', Boots: 'armour.boots',
  Shield: 'armour.shield', Focus: 'armour.focus', Quiver: 'armour.quiver',
  Amulet: 'accessory.amulet', Ring: 'accessory.ring', Belt: 'accessory.belt',
  'One Hand Mace': 'weapon.onemace', 'Two Hand Mace': 'weapon.twomace', Spear: 'weapon.spear',
  Quarterstaff: 'weapon.warstaff', Bow: 'weapon.bow', Crossbow: 'weapon.crossbow', Wand: 'weapon.wand',
  Staff: 'weapon.staff', Sceptre: 'weapon.sceptre', Claw: 'weapon.claw', Dagger: 'weapon.dagger',
  'One Hand Sword': 'weapon.onesword', 'Two Hand Sword': 'weapon.twosword',
  'One Hand Axe': 'weapon.oneaxe', 'Two Hand Axe': 'weapon.twoaxe', Flail: 'weapon.flail',
}

const RATING_RANK: Record<ModAssessment['rating'], number> = { unknown: 0, filler: 1, ok: 2, good: 3, great: 4 }

/** One matched mod, ready to become a stat filter. */
interface Candidate {
  ids: string[]          // primary id first, then alternatives (same text, can't tell apart)
  value?: number         // rolled value as the trade site counts it (average for "# to #")
  order: number          // position on the item, to keep output stable
  defValue: number       // ModDef.value, -1 if unknown
  rating: number         // RATING_RANK
  rollQuality: number    // 0..100, -1 if unknown
  hasDef: boolean
  valuable: boolean
}

/** Sort comparator: least wanted first (lowest ModDef.value, then worst rating, then worst roll). */
function leastWantedFirst(a: Candidate, b: Candidate): number {
  return a.defValue - b.defValue || a.rating - b.rating || a.rollQuality - b.rollQuality || b.order - a.order
}

interface Plan {
  breadth: TradeBreadth
  factor: number
  isUnique: boolean
  /** All filters kept, in item order. */
  candidates: Candidate[]
  /** The ones the search requires; the rest are listed unticked. */
  active: Set<Candidate>
}

function findAssessment(mod: ParsedMod, assessments: ModAssessment[] | undefined): ModAssessment | undefined {
  if (!assessments?.length) return undefined
  return assessments.find((a) => a.mod === mod) ?? assessments.find((a) => a.mod.text === mod.text)
}

function planQuery(item: ParsedItem, opts: TradeLinkOptions): Plan {
  const breadth: TradeBreadth = opts.breadth ?? 'similar'
  const factor = Math.min(1, Math.max(0, opts.strictness ?? BREADTH_FACTOR[breadth]))
  const maxMods = opts.maxMods ?? 6
  const isUnique = item.rarity === 'Unique'

  // Uniques are found by name; their stats only narrow rolls.
  const mods = [...item.explicits, ...item.implicits.filter((m) => m.kind !== 'enchant' || isUnique)]
  let candidates: Candidate[] = []
  const seen = new Set<string>()
  mods.forEach((mod, order) => {
    const m = matchWithClass(mod, item.itemClass)
    if (!m || seen.has(m.id)) return
    seen.add(m.id)
    const a = findAssessment(mod, opts.assessments)
    const defValue = a?.def?.value ?? -1
    const rating = RATING_RANK[a?.rating ?? 'unknown']
    candidates.push({
      ids: [m.id, ...(m.alternatives ?? [])],
      value: m.value,
      order,
      defValue,
      rating,
      rollQuality: a?.rollQuality ?? -1,
      hasDef: !!a?.def,
      valuable: rating >= RATING_RANK.good || defValue >= 6,
    })
  })

  // Too many filters: keep the most wanted, in item order.
  if (candidates.length > maxMods) {
    const keep = new Set([...candidates].sort(leastWantedFirst).slice(-maxMods))
    candidates = candidates.filter((c) => keep.has(c))
  }

  const byWant = [...candidates].sort(leastWantedFirst) // least wanted first
  let active: Candidate[]
  if (breadth === 'exact') {
    active = candidates
  } else if (breadth === 'similar') {
    active = candidates.filter((c) => c.valuable)
    // Nothing rated valuable on a non-unique: still require its two best mods, or the search is "any rare".
    if (!active.length && !isUnique) active = byWant.slice(-2)
  } else {
    const pool = isUnique ? byWant.filter((c) => c.hasDef) : byWant
    active = pool.slice(-3)
  }
  return { breadth, factor, isUnique, candidates, active: new Set(active) }
}

/** Build the trade search body ({query, sort}) for an item. */
export function buildTradeQuery(item: ParsedItem, opts: TradeLinkOptions = {}): object {
  const { breadth, factor, isUnique, candidates, active } = planQuery(item, opts)

  const statFilter = (id: string, c: Candidate, disabled?: boolean): StatFilter => {
    const value = minFor(c.value, factor)
    const f: StatFilter = value ? { id, value } : { id }
    if (disabled) f.disabled = true
    return f
  }

  const andFilters: StatFilter[] = []
  const groups: StatGroup[] = []
  const on = candidates.filter((c) => active.has(c))
  // "all but one" for many valuable mods (similar), "2 of 3" for broad.
  const countMin = breadth === 'similar' && on.length > 3 ? on.length - 1
    : breadth === 'broad' && on.length === 3 ? 2
    : undefined

  if (countMin !== undefined) {
    // Alternatives (same text, several ids) go in with the rest; an item only carries one of them.
    groups.push({ type: 'count', value: { min: countMin }, filters: on.flatMap((c) => c.ids.map((id) => statFilter(id, c))) })
  } else {
    for (const c of on) {
      if (c.ids.length > 1) {
        // Same text, several ids (e.g. local/global we can't tell apart): require any one of them.
        groups.push({ type: 'count', value: { min: 1 }, filters: c.ids.map((id) => statFilter(id, c)) })
      } else {
        andFilters.push(statFilter(c.ids[0], c))
      }
    }
  }
  // Everything else is listed but unticked, so it can be switched on in the trade UI.
  for (const c of candidates) if (!active.has(c)) andFilters.push(statFilter(c.ids[0], c, true))

  const rarity = item.rarity === 'Unique' ? 'unique'
    : item.rarity === 'Rare' ? 'rare'
    : item.rarity === 'Magic' ? 'magic'
    : item.rarity === 'Normal' ? 'normal'
    : 'nonunique'

  // Normal/Magic: the base (and its ilvl) is what is being priced. Uniques: the name decides.
  const isBase = item.rarity === 'Normal' || item.rarity === 'Magic'
  const category = CATEGORY[item.itemClass]
  const useCategory = breadth !== 'exact' && !isBase && !isUnique && !!category

  const typeFilters: Record<string, unknown> = { rarity: { option: rarity } }
  if (useCategory) typeFilters.category = { option: category }
  // The PoE 2 trade site has ilvl under type_filters (see /api/trade2/data/filters).
  if (item.itemLevel !== undefined && !isUnique) {
    if (isBase || (breadth === 'exact' && item.itemLevel >= 75)) typeFilters.ilvl = { min: item.itemLevel }
  }
  const filters: Record<string, unknown> = { type_filters: { filters: typeFilters } }
  if (isUnique) {
    filters.misc_filters = { filters: { corrupted: { option: item.corrupted ? 'true' : 'false' } } }
  }

  const query: Record<string, unknown> = { status: { option: 'online' } }
  if (isUnique && item.name) query.name = item.name
  if (item.baseType && !useCategory) query.type = item.baseType
  query.stats = [{ type: 'and', filters: andFilters }, ...groups]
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
