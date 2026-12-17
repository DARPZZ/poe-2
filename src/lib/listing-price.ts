// Suggested listing price for an appraised item.
// CONTRACT (shared by the estimator and the UI): keep the exported names and shapes stable.
import type { Analysis, ModAssessment } from './types'
import { lookupBasePrice, type PriceSnapshot } from './prices'

export type ListingConfidence = 'market' | 'estimate' | 'rough'

export interface ListingEstimate {
  /** Low end of the suggested list price, in Exalted Orbs. */
  lowExalts: number
  /** High end of the suggested list price, in Exalted Orbs. */
  highExalts: number
  /** The single number to type into the note, in Exalted Orbs (between low and high). */
  suggestExalts: number
  /** Unrounded estimate in Exalted Orbs, before rounding to a listable amount. Use this to compare prices. */
  centreExalts: number
  /** Currency to list in: 'exalted-orb' or 'divine-orb' (a CurrencyDef id). */
  listIn: 'exalted-orb' | 'divine-orb'
  /** Ready-to-paste in-game price note, e.g. "~price 15 exalted" or "~b/o 2 divine". */
  note: string
  /** 'market' = real market data (e.g. poe.ninja unique price); 'estimate' = heuristic from mods; 'rough' = little to go on. */
  confidence: ListingConfidence
  /** One-line explanation of where the number comes from. */
  basis: string
  /** Extra short hints (e.g. "Corrupted: buyers pay less", "Check trade before listing"). */
  notes: string[]
}

const DEFAULT_DIVINE_IN_EXALTS = 200
const CHECK_TRADE = 'Check the trade site for similar items before listing.'

const finitePos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Exalted Orbs per Divine Orb, never NaN / zero. */
export function divineRate(prices: PriceSnapshot | undefined): number {
  const d = prices?.divineInExalts
  if (finitePos(d)) return d
  const orb = prices?.exalts?.['divine-orb']
  return finitePos(orb) ? orb : DEFAULT_DIVINE_IN_EXALTS
}

/** Normalise a unique name for lookup: lower case, unified apostrophes, letters/digits only. */
function normName(s: string): string {
  return s.toLowerCase().replace(/[\u2018\u2019\u02bc`´]/g, "'").replace(/[^a-z0-9]+/g, '')
}

/** Market price (Exalted Orbs) of a unique by name, exact first then normalised. */
export function lookupUniquePrice(name: string | undefined, prices: PriceSnapshot): { name: string; exalts: number } | undefined {
  const table = prices.uniques
  if (!name || !table) return undefined
  const exact = table[name]
  if (finitePos(exact)) return { name, exalts: exact }
  const want = normName(name)
  if (!want) return undefined
  for (const [k, v] of Object.entries(table)) if (finitePos(v) && normName(k) === want) return { name: k, exalts: v }
  return undefined
}

/**
 * Score (0..100) -> typical price in Exalted Orbs. Log-linear interpolation between anchors;
 * the top end is expressed in divines so it follows the live divine rate. The advisor score caps at
 * 100, so the very top of the market (several top-tier mods) is reached through the mod multipliers
 * in estimateListingPrice, not through this curve alone.
 */
export function scoreToExalts(score: number, div: number): number {
  const anchors: [number, number][] = [
    [0, 0.5],
    [25, 1],
    [40, 2],
    [55, 9],
    [70, 50],
    [80, 1 * div],
    [90, 4 * div],
    [100, 20 * div],
  ]
  const s = clamp(Number.isFinite(score) ? score : 0, 0, 100)
  for (let i = 1; i < anchors.length; i++) {
    const [s0, v0] = anchors[i - 1]
    const [s1, v1] = anchors[i]
    if (s <= s1) {
      const t = (s - s0) / (s1 - s0)
      return Math.exp(Math.log(v0) + t * (Math.log(v1) - Math.log(v0)))
    }
  }
  return anchors[anchors.length - 1][1]
}

/** Whole exalts >= 1; to 5s above 50, to 10s above 150. */
export function roundExalts(n: number): number {
  if (!Number.isFinite(n) || n <= 1) return 1
  if (n > 150) return Math.round(n / 10) * 10
  if (n > 50) return Math.round(n / 5) * 5
  return Math.max(1, Math.round(n))
}

/** Divines in 0.5 steps below 5, whole above; at least 0.5. */
export function roundDivines(d: number): number {
  if (!Number.isFinite(d) || d <= 0.5) return 0.5
  if (d < 5) return Math.max(0.5, Math.round(d * 2) / 2)
  return Math.round(d)
}

/** Most a full 20% quality adds to a heuristic price (quality barely moves rare prices). */
const QUALITY_BONUS = 0.04
/** Jewellery has no quality; any reported value is ignored for pricing. */
const NO_QUALITY_CLASSES = new Set<string>(['Amulet', 'Ring', 'Belt', 'Jewel'])
/** Item quality as a 0..1 share of 20%, the same measure the advisor scores it by. */
function qualityShare(item: { quality?: number }): number {
  const q = item.quality
  return typeof q === 'number' && Number.isFinite(q) ? clamp(q / 20, 0, 1) : 0
}

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))

const isAffix = (m: ModAssessment) => m.mod.kind === 'prefix' || m.mod.kind === 'suffix' || m.mod.kind === 'unknown'

/** 1-based rank of the mod's tier among its definition's tiers (1 = best), or undefined if unknown. */
function tierRank(m: ModAssessment): number | undefined {
  const tiers = m.def?.tiers
  const t = m.mod.tier
  if (typeof t === 'number' && Number.isFinite(t)) {
    const idx = tiers ? tiers.findIndex((x) => x.tier === t) : -1
    return idx >= 0 ? idx + 1 : Math.max(1, t)
  }
  const v = m.mod.values?.[0]
  if (!tiers?.length || typeof v !== 'number' || !Number.isFinite(v)) return undefined
  const idx = tiers.findIndex((x) => v >= Math.min(x.min, x.max) && v <= Math.max(x.min, x.max))
  if (idx >= 0) return idx + 1
  return v > Math.max(tiers[0].min, tiers[0].max) ? 1 : undefined
}

/**
 * How strong a great mod is, 0.48..1: tier (T1 best), roll within the tier and buyer demand.
 * Missing information counts as "decent", never as perfect. Each part only rises as the mod gets
 * better, so the price stays monotone in mod quality.
 */
function greatStrength(m: ModAssessment): number {
  const rank = tierRank(m)
  const tierW = rank === undefined ? 0.85 : rank <= 1 ? 1 : rank === 2 ? 0.85 : 0.7
  const rq = m.rollQuality
  const rollW = typeof rq === 'number' && Number.isFinite(rq) ? 0.8 + 0.2 * clamp(rq / 100, 0, 1) : 0.9
  const value = m.def?.value
  const demandW = typeof value === 'number' && Number.isFinite(value) ? clamp(0.85 + 0.05 * (value - 6), 0.85, 1) : 1
  return tierW * rollW * demandW
}

/**
 * Premium for stacking several top mods: the number of strong mods is what drives a rare's price,
 * and it is super-linear (3 great mods is a nice item; 6 perfect T1 mods is a chase item).
 * 1x up to 3 "full-strength" great mods, then exp(0.18 * excess^2): ~1.2x at 4, ~2x at 5, ~5x at 6.
 */
const STACK_FROM = 3
const STACK_K = 0.18
const STACK_MAX_EXCESS = 3
function stackPremium(greatMods: ModAssessment[]): number {
  const strength = greatMods.reduce((s, m) => s + greatStrength(m), 0)
  const excess = clamp(strength - STACK_FROM, 0, STACK_MAX_EXCESS)
  return Math.exp(STACK_K * excess * excess)
}

/** Build the final, rounded, consistent estimate from a raw centre and a range multiplier pair. */
function finish(
  raw: number,
  lowMul: number,
  highMul: number,
  div: number,
  confidence: ListingConfidence,
  basis: string,
  notes: string[],
): ListingEstimate {
  const centre = finitePos(raw) ? raw : 1
  let listIn: ListingEstimate['listIn'] = centre >= 0.75 * div ? 'divine-orb' : 'exalted-orb'
  let suggestExalts: number
  let noteAmount: number
  if (listIn === 'divine-orb') {
    noteAmount = roundDivines(centre / div)
    suggestExalts = noteAmount * div
    if (suggestExalts < 0.75 * div) {
      // rounding pushed it back below the threshold; list in exalts instead
      listIn = 'exalted-orb'
      noteAmount = roundExalts(centre)
      suggestExalts = noteAmount
    }
  } else {
    noteAmount = roundExalts(centre)
    suggestExalts = noteAmount
  }
  let lowExalts = roundExalts(centre * lowMul)
  let highExalts = roundExalts(centre * highMul)
  if (lowExalts > suggestExalts) lowExalts = Math.max(1, Math.floor(suggestExalts))
  if (highExalts < suggestExalts) highExalts = Math.ceil(suggestExalts)
  if (lowExalts > suggestExalts) lowExalts = suggestExalts
  if (confidence !== 'market' && highExalts <= lowExalts) highExalts = roundExalts(Math.max(suggestExalts, lowExalts) * 2)
  const note = `~price ${fmtNum(noteAmount)} ${listIn === 'divine-orb' ? 'divine' : 'exalted'}`
  return { lowExalts, highExalts, suggestExalts, centreExalts: centre, listIn, note, confidence, basis, notes }
}

/** Crafting-base floor by item level when there is no market price for the base: 81+ / 75+. */
const BASE_FLOOR_EXALTS: [minIlvl: number, exalts: number][] = [[81, 5], [75, 2]]
/** Share of the plain base's market price a crafted-on base still fetches. */
const BASE_MARKET_SHARE = 0.8

/**
 * The least an item sells for as a crafting base, or undefined when it isn't one.
 * A crafting base is an identified, uncorrupted, unmirrored Normal / Magic item (it can always go
 * rare), or a Rare with an open prefix or suffix. Priced at 80% of the plain base's market price when
 * known, otherwise by item level (none below 75).
 */
function craftingBaseFloor(
  analysis: Analysis,
  prices: PriceSnapshot,
): { exalts: number; market?: { name: string; ilvl: number; exalts: number } } | undefined {
  const item = analysis.item
  if (item.corrupted || item.mirrored || item.unidentified) return undefined
  const open = (analysis.openPrefixes || 0) + (analysis.openSuffixes || 0)
  const room = item.rarity === 'Normal' || item.rarity === 'Magic' || (item.rarity === 'Rare' && open > 0)
  if (!room) return undefined
  const market = lookupBasePrice(prices, item.baseType, item.itemLevel)
  if (market && finitePos(market.exalts)) return { exalts: market.exalts * BASE_MARKET_SHARE, market }
  const ilvl = item.itemLevel
  if (!finitePos(ilvl)) return undefined
  const hit = BASE_FLOOR_EXALTS.find(([min]) => ilvl >= min)
  return hit ? { exalts: hit[1] } : undefined
}

/** Returns undefined when the item should not be listed at all (e.g. vendor trash, currency stacks). */
export function estimateListingPrice(analysis: Analysis, prices: PriceSnapshot): ListingEstimate | undefined {
  const item = analysis?.item
  if (!item) return undefined
  if (item.rarity === 'Currency' || item.rarity === 'Gem' || item.rarity === 'Unknown') return undefined

  const div = divineRate(prices)
  const notes: string[] = []

  // ---- Plain (normal / white) bases with a market price -------------------
  // Checked before the vendor verdict: the market says this base is worth something.
  if (item.rarity === 'Normal' && !item.corrupted) {
    const base = lookupBasePrice(prices, item.baseType, item.itemLevel)
    if (base) {
      const extras: string[] = []
      if (typeof item.quality === 'number' && item.quality >= 15) extras.push(`${item.quality}% quality`)
      if (typeof item.sockets === 'number' && item.sockets > 0) extras.push(`${item.sockets} socket${item.sockets === 1 ? '' : 's'}`)
      if (extras.length) notes.push(`Has ${extras.join(' and ')}: may sell a little above the plain base price.`)
      if (item.mirrored) notes.push('Mirrored: cannot be modified further; most crafters will skip it.')
      if (prices.isFallback) notes.push('Currency values are built-in estimates, not live data.')
      return finish(
        base.exalts * 0.95, // slight undercut to sell fast
        0.8 / 0.95,
        1.1 / 0.95,
        div,
        'market',
        `poe.ninja price for a normal ${base.name}, item level ${base.ilvl}+`,
        notes,
      )
    }
  }

  // Vendor trash is not listed, except a crafting base: an item that can still take mods, on a base the
  // market pays for or at a high item level. Crafters buy those for the base, whatever the mods are.
  const craftFloor = craftingBaseFloor(analysis, prices)
  if (analysis.verdict === 'vendor' && !craftFloor) return undefined

  const score = clamp(Number.isFinite(analysis.score) ? analysis.score : 0, 0, 100)
  const mods = Array.isArray(analysis.mods) ? analysis.mods : []
  // The advisor's score adds up to +3 for quality; near the top of the price curve that is ~+40%,
  // far more than quality really moves prices. Price from the score without it, then apply a
  // small quality factor instead.
  const qShare = qualityShare(item)
  const curveScore = clamp(score - qShare * 3, 0, 100)
  const qualityFactor = 1 + QUALITY_BONUS * (NO_QUALITY_CLASSES.has(item.itemClass) ? 0 : qShare)

  // ---- Uniques ------------------------------------------------------------
  if (item.rarity === 'Unique') {
    const market = lookupUniquePrice(item.name, prices)
    if (market !== undefined) {
      const centre = market.exalts * 0.95 // slight undercut to sell fast
      if (item.corrupted) notes.push('Corrupted: the implicit / corruption outcome swings the price a lot — compare with trade listings.')
      if (item.mirrored) notes.push('Mirrored: cannot be modified further; some buyers avoid these.')
      if (prices.isFallback) notes.push('Currency values are built-in estimates, not live data.')
      return finish(centre, 0.8 / 0.95, 1.1 / 0.95, div, 'market', `poe.ninja price for ${market.name}`, notes)
    }
    let centre = scoreToExalts(curveScore, div) * qualityFactor
    if (item.corrupted) {
      centre *= 0.6
      notes.push('Corrupted: the implicit / corruption outcome swings the price a lot.')
    }
    if (item.mirrored) notes.push('Mirrored: cannot be modified further; some buyers avoid these.')
    notes.push(`No market price found for ${item.name ?? 'this unique'} — check trade before listing.`)
    if (prices.isFallback) notes.push('Currency values are built-in estimates, not live data.')
    return finish(centre, 0.4, 2.5, div, 'rough', `Rough guess from roll quality (score ${score}); no market data for this unique`, notes)
  }

  // ---- Rare / Magic / Normal ----------------------------------------------
  const affixes = mods.filter(isAffix)
  const great = affixes.filter((m) => m.rating === 'great')
  const good = affixes.filter((m) => m.rating === 'good')
  const unknown = affixes.filter((m) => m.rating === 'unknown')
  const rough = item.unidentified || (affixes.length > 0 && unknown.length * 2 > affixes.length)

  let centre = scoreToExalts(curveScore, div) * qualityFactor

  // great mods are what buyers pay for; the score already rewards them, so this bump is modest...
  centre *= 1 + 0.15 * Math.min(great.length, 4)
  // ...until there are more than three strong ones: then the price climbs steeply (top of the market)
  centre *= stackPremium(great)
  // good mods: smaller bump
  centre *= 1 + 0.08 * Math.min(good.length, 6)
  // how well the good/great mods rolled: 0.75x (bottom rolls) .. 1.25x (perfect rolls)
  const rqs = [...great, ...good].map((m) => m.rollQuality).filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
  if (rqs.length) {
    const mean = rqs.reduce((a, b) => a + b, 0) / rqs.length
    centre *= 0.75 + 0.5 * clamp(mean / 100, 0, 1)
  }
  // crafting base value
  const ilvl = item.itemLevel
  const baseValue = (item.rarity === 'Normal' || item.rarity === 'Magic') && finitePos(ilvl) && ilvl >= 81 && !item.corrupted
  if (baseValue) {
    centre = Math.max(centre * 1.3, 5)
    notes.push(`Item level ${ilvl}: valuable as a crafting base.`)
  }
  if (item.corrupted) {
    centre *= 0.6
    notes.push('Corrupted: buyers pay less because it cannot be crafted further.')
  }
  // An item that can still take mods sells at least for its base: crafters buy it to finish it.
  // (Without this, every half-finished craft step would look like vendor trash.)
  let baseFloor: { name: string; ilvl: number; exalts: number } | undefined
  let floorApplied = false
  if (craftFloor) {
    if (craftFloor.market && !great.length && !good.length)
      notes.push(`Base alone is worth about ${fmtNum(roundExalts(craftFloor.market.exalts))} exalted (poe.ninja, item level ${craftFloor.market.ilvl}+).`)
    if (craftFloor.exalts > centre) {
      centre = craftFloor.exalts
      floorApplied = true
      baseFloor = craftFloor.market
      if (!baseValue) notes.push(`Item level ${ilvl}: priced as a crafting base (it still has room for mods).`)
    }
  }
  if (item.mirrored) notes.push('Mirrored: cannot be modified further; price as-is.')
  if (item.unidentified) notes.push('Unidentified: identify it first — the price depends entirely on the mods.')

  const parts: string[] = []
  if (great.length) parts.push(`${great.length} great`)
  if (good.length) parts.push(`${good.length} good`)
  const lastCount = good.length || great.length
  const modsText = parts.length ? `${parts.join(' and ')} mod${lastCount === 1 ? '' : 's'}` : 'its mods'
  const basis = baseFloor
    ? `Priced as a crafting base from the poe.ninja price for a normal ${baseFloor.name}, item level ${baseFloor.ilvl}+ (mods add little)`
    : floorApplied && !item.unidentified
      ? `Priced as a crafting base: item level ${ilvl} with room for more mods (score ${score})`
    : item.unidentified
      ? `Rough guess for an unidentified ${item.rarity.toLowerCase()} item (score ${score})`
    : rough
      ? `Rough guess from score ${score}; most mods could not be matched`
    : baseValue && !great.length && !good.length
      ? `Estimated from base and item level ${ilvl} (score ${score})`
      : `Estimated from ${modsText} (score ${score})`

  notes.push(CHECK_TRADE)
  if (prices.isFallback) notes.push('Currency values are built-in estimates, not live data.')

  // a market-backed base floor is a real number, not a rough guess
  return rough && !baseFloor
    ? finish(centre, 0.4, 2.5, div, 'rough', basis, notes)
    : finish(centre, 0.6, 1.7, div, 'estimate', basis, notes)
}
