// Projects what an item could sell for after each step of its crafting plan.
// CONTRACT (shared by the engine and the UI): keep exported names and shapes stable.
//
// How it works (Monte Carlo, deterministic):
//  - Each step is simulated SAMPLES times. Every sample is an independent copy of the item that
//    gets the step's effect applied (StepEffect), then is re-analysed (analyzeItem) and priced
//    (estimateListingPrice). Main-line samples carry forward, so later steps compound.
//  - New mods: uniform over the mods that can still roll (right item class, group not on the item,
//    open slot on the side, a tier allowed at the item level). We have no spawn weights, so tiers are
//    weighted mildly toward the weaker ones: weight = 1 + 0.5 * (rank - 1) where rank 1 = best allowed
//    tier (with 12 tiers the best is ~6.5x rarer than the worst). Greater/Perfect orbs (minTierBonus)
//    only allow tiers with modifier level >= 35 / 50, like the advisor assumes.
//  - Values roll uniformly inside the tier range. Essences (guaranteed-mod) give the tier a third of the way
//    down the allowed list (e.g. T5 of 12): better than average, not top tier.
//  - Exalted Orb steps (any exalted-orb variant) mean "one per open slot": they are repeated until the
//    allowed side(s) are full, and the step's cost is the price times the average number used.
//    An Omen of Greater Exaltation right before makes the first Exalt add two mods.
//  - Omen rows ('helper') have no verdict of their own: their cost is added to the step they modify
//    (a directional exaltation omen once per Exalt used). Quality / socket / fracture rows ('finishing')
//    carry their effect forward but get no verdict and their cost stays off the main line.
//  - Randomness comes from a seeded PRNG (mulberry32 over a hash of the item text + step index), so
//    the same item and plan always give the same numbers.
import type { Analysis, ItemClass, ModDef, ParsedItem, ParsedMod, StepEffect } from './types'
import type { PriceSnapshot } from './prices'
import { formatExalts } from './prices'
import { analyzeItem } from './advisor'
import { divineRate, estimateListingPrice } from './listing-price'
import { MODS, modsForClass } from '../data/mods'
import { matchMod } from './parser'

export interface StepValue {
  /** Index into analysis.steps. */
  stepIndex: number
  /** This step's currency cost in Exalted Orbs (0 when it uses no currency or the price is unknown). */
  costExalts: number
  /** Sum of main-line step costs up to and including this one (for non-main steps: main costs before it + this step). */
  cumulativeCostExalts: number
  /** Expected sell price if you stop right after this step (average over simulated outcomes), in Exalted Orbs. */
  expectedSellExalts?: number
  /** Optimistic outcome (about the 90th percentile), in Exalted Orbs. */
  bestCaseExalts?: number
  /** Pessimistic outcome (about the 10th percentile), in Exalted Orbs; 0 when the item would be vendor trash. */
  worstCaseExalts?: number
  /** expectedSell − sellNow − cumulativeCost. Positive = worth doing on average. */
  expectedProfitExalts?: number
  /** False when this step is expected to lose value; undefined when it cannot be projected. */
  worthIt?: boolean
  /** Short explanation, e.g. "1 in 3 chance to hit a good prefix". */
  note?: string
  /**
   * How to read this row. 'value': a normal step with a sell projection.
   * 'helper': an omen; its cost is counted in the step it modifies and worthIt mirrors that step.
   * 'finishing': quality / socket / fracture; barely moves the sell price, so no profit verdict and its
   * cost is kept out of later steps' totals.
   */
  kind?: 'value' | 'helper' | 'finishing'
}

export interface CraftProjection {
  /** Listing price now, before any crafting (0 when not worth listing). */
  sellNowExalts: number
  /** One entry per analysis.steps entry, same order. */
  steps: StepValue[]
  /** Main-line step index after which expected profit peaks; -1 = selling now is best. */
  bestStopIndex: number
  /** Best-case sell price reachable along the main line, in Exalted Orbs. */
  potentialExalts: number
  /** One-sentence plain summary, e.g. "Crafting the first 2 steps should add about 40 ex on average." */
  summary: string
  /** Number of simulated outcomes per step (for transparency). */
  samples: number
  /**
   * True when crafting is worth trying: either it pays on average at the best stopping point, or the
   * realistic upside is big (the optimistic outcome at least doubles the item's value after costs)
   * while the expected loss stays small relative to the item.
   */
  recommendCraft?: boolean
  /** Expected gain vs selling now (after costs) at the best main-line stopping point; negative = expected loss. */
  expectedProfitExalts?: number
  /** Optimistic gain vs selling now (≈90th percentile sell price minus costs) at the best main-line step for it. */
  upsideExalts?: number
  /** Main-line step index the recommendation aims for (bestStopIndex, or the step with the biggest upside); -1 when none. */
  recommendStopIndex?: number
  /** First main-line step that changes the item (what to do first); -1 when none. */
  firstStepIndex?: number
}

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Simulated outcomes per step. */
const SAMPLES = 200
/** Item level assumed when the item doesn't show one. */
const DEFAULT_ILVL = 80
/** Minimum modifier level for Greater / Perfect orbs (matches the advisor). */
const GREATER_MIN_LEVEL = 35
const PERFECT_MIN_LEVEL = 50
/** Safety cap on repeated Exalts per sample. */
const MAX_FILL_USES = 6

// ---------------------------------------------------------------------------
// PRNG
// ---------------------------------------------------------------------------

type Rng = () => number

function hashString(s: string): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pickOne = <T>(rng: Rng, list: T[]): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]

// ---------------------------------------------------------------------------
// Mod database helpers
// ---------------------------------------------------------------------------

const MOD_BY_ID = new Map(MODS.map((m) => [m.id, m]))
const CLASS_MODS = new Map<ItemClass, ModDef[]>()
function classMods(cls: ItemClass): ModDef[] {
  let list = CLASS_MODS.get(cls)
  if (!list) {
    list = modsForClass(cls)
    CLASS_MODS.set(cls, list)
  }
  return list
}

const TEXT_DEF = new Map<string, ModDef | null>()
/** The ModDef behind a parsed mod: by id first, then by matching its text. */
function defOf(mod: ParsedMod, cls: ItemClass): ModDef | undefined {
  if (mod.modId) {
    const byId = MOD_BY_ID.get(mod.modId)
    if (byId) return byId
  }
  const key = `${cls}|${mod.text}`
  let hit = TEXT_DEF.get(key)
  if (hit === undefined) {
    hit = matchMod(mod.text, cls)?.def ?? null
    TEXT_DEF.set(key, hit)
  }
  return hit ?? undefined
}

type Tier = ModDef['tiers'][number]

/** Tiers that can roll at this item level (best first), optionally only those with modifier level >= minLevel. */
function allowedTiers(def: ModDef, ilvl: number, minLevel: number): Tier[] {
  return def.tiers.filter((t) => t.ilvl <= ilvl && t.ilvl >= minLevel)
}

function tierOf(mod: ParsedMod, def: ModDef): Tier | undefined {
  if (mod.tier !== undefined) {
    const t = def.tiers.find((x) => x.tier === mod.tier)
    if (t) return t
  }
  const v = mod.values[0]
  if (v === undefined) return undefined
  return def.tiers.find((t) => v >= Math.min(t.min, t.max) && v <= Math.max(t.min, t.max))
}

const decimals = (n: number) => (Number.isInteger(n) ? 0 : Math.min(2, (String(n).split('.')[1] ?? '').length))

/** Uniform roll inside [a, b] at the precision of the bounds. */
function rollRange(rng: Rng, a: number, b: number): number {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const dp = Math.max(decimals(lo), decimals(hi))
  const f = 10 ** dp
  const steps = Math.round((hi - lo) * f)
  return Math.round(lo * f + Math.min(steps, Math.floor(rng() * (steps + 1)))) / f
}

/** Build a ParsedMod for a def/tier with fresh rolls. Text follows the template so the parser reads it back. */
function makeMod(rng: Rng, def: ModDef, tier: Tier, keep?: ParsedMod): ParsedMod {
  const values = [rollRange(rng, tier.min, tier.max)]
  if (tier.min2 !== undefined && tier.max2 !== undefined) values.push(rollRange(rng, tier.min2, tier.max2))
  let i = 0
  const text = def.template.replace(/#/g, () => String(values[Math.min(i++, values.length - 1)]))
  const mod: ParsedMod = { text, kind: def.kind, values, modId: def.id, tier: tier.tier }
  if (keep?.desecrated) mod.desecrated = true
  return mod
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

type Side = 'prefix' | 'suffix'

const isAffix = (m: ParsedMod) => m.kind !== 'implicit' && m.kind !== 'enchant' && m.kind !== 'rune'

function sideOf(mod: ParsedMod, cls: ItemClass): Side | 'unknown' {
  if (mod.kind === 'prefix' || mod.kind === 'suffix') return mod.kind
  return defOf(mod, cls)?.kind ?? 'unknown'
}

function caps(item: ParsedItem): { p: number; s: number } {
  if (item.rarity === 'Rare') return item.itemClass === 'Jewel' ? { p: 2, s: 2 } : { p: 3, s: 3 }
  if (item.rarity === 'Magic') return { p: 1, s: 1 }
  return { p: 0, s: 0 }
}

/** Open prefix/suffix slots; unknown-side mods fill whichever side has more room (as the advisor does). */
function openSlots(item: ParsedItem): { p: number; s: number } {
  const max = caps(item)
  let p = 0
  let s = 0
  let unknown = 0
  for (const m of item.explicits) {
    if (!isAffix(m)) continue
    const side = sideOf(m, item.itemClass)
    if (side === 'prefix') p++
    else if (side === 'suffix') s++
    else unknown++
  }
  for (let i = 0; i < unknown; i++) {
    if (max.p - p >= max.s - s) p++
    else s++
  }
  return { p: Math.max(0, max.p - p), s: Math.max(0, max.s - s) }
}

const openSides = (item: ParsedItem, only?: Side): Side[] => {
  const open = openSlots(item)
  return (['prefix', 'suffix'] as Side[]).filter((s) => (s === 'prefix' ? open.p : open.s) > 0 && (!only || s === only))
}

function presentGroups(item: ParsedItem): Set<string> {
  const g = new Set<string>()
  for (const m of item.explicits) {
    if (!isAffix(m)) continue
    const d = defOf(m, item.itemClass)
    if (d) g.add(d.group)
  }
  return g
}

const ilvlOf = (item: ParsedItem) => (item.itemLevel !== undefined && Number.isFinite(item.itemLevel) ? item.itemLevel : DEFAULT_ILVL)

/** Mods that could roll right now on the given sides. */
function eligibleDefs(item: ParsedItem, sides: Side[], minLevel: number): ModDef[] {
  const groups = presentGroups(item)
  const ilvl = ilvlOf(item)
  return classMods(item.itemClass).filter(
    (d) => sides.includes(d.kind) && !groups.has(d.group) && allowedTiers(d, ilvl, minLevel).length > 0,
  )
}

/** Weighted tier pick: rank 1 (best allowed) weight 1, each worse tier +0.5. */
function pickTier(rng: Rng, tiers: Tier[]): Tier {
  const weights = tiers.map((_, i) => 1 + 0.5 * i)
  let r = rng() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < tiers.length; i++) {
    r -= weights[i]
    if (r < 0) return tiers[i]
  }
  return tiers[tiers.length - 1]
}

// ---------------------------------------------------------------------------
// Applying effects
// ---------------------------------------------------------------------------

interface Sample {
  item: ParsedItem
  analysis: Analysis
  price: number
}

interface Outcome {
  item: ParsedItem
  added: ParsedMod[]
  removed?: ParsedMod
  /** How many times the step's currency was used (repeated Exalts); 1 otherwise. */
  uses: number
}

/** How an add-mod step is played out. */
interface AddPlan {
  /** Repeat until the allowed sides are full (Exalted Orb steps). */
  fill: boolean
  /** Mods added by the first use (2 after an Omen of Greater Exaltation). */
  firstCount: number
  minLevel: number
}

const cloneItem = (item: ParsedItem): ParsedItem => ({ ...item, explicits: item.explicits.slice() })

function upgradeRarity(item: ParsedItem, to: 'Magic' | 'Rare' | undefined) {
  if (!to) return
  if (to === 'Magic' && item.rarity === 'Normal') item.rarity = 'Magic'
  if (to === 'Rare' && (item.rarity === 'Normal' || item.rarity === 'Magic')) item.rarity = 'Rare'
}

/** Add up to `count` random mods (mutates item). */
function addRandomMods(rng: Rng, item: ParsedItem, count: number, side: Side | undefined, minLevel: number): ParsedMod[] {
  const added: ParsedMod[] = []
  for (let c = 0; c < count; c++) {
    const sides = openSides(item, side)
    if (!sides.length) break
    const pool = eligibleDefs(item, sides, minLevel)
    if (!pool.length) break
    const def = pickOne(rng, pool)
    const tier = pickTier(rng, allowedTiers(def, ilvlOf(item), minLevel))
    const mod = makeMod(rng, def, tier)
    item.explicits.push(mod)
    added.push(mod)
  }
  return added
}

const RATING_RANK: Record<string, number> = { filler: 0, ok: 1, unknown: 2, good: 3, great: 4 }

/** Pick the mod to remove (does not mutate). 'worst' = lowest rating, then lowest base value, then lowest roll. */
function pickRemoval(rng: Rng, s: Sample, target: 'random' | 'worst', side: Side | undefined): ParsedMod | undefined {
  const cls = s.item.itemClass
  const cands = s.item.explicits.filter((m) => isAffix(m) && !m.fractured && (!side || sideOf(m, cls) === side))
  if (!cands.length) return undefined
  if (target === 'random') return pickOne(rng, cands)
  const score = (m: ParsedMod) => {
    const a = s.analysis.mods.find((x) => x.mod === m)
    const rank = RATING_RANK[a?.rating ?? 'unknown'] ?? 2
    const value = a?.def?.value ?? defOf(m, cls)?.value ?? 5
    return rank * 1000 + value * 10 + (a?.rollQuality ?? 50) / 100
  }
  return cands.reduce((worst, m) => (score(m) < score(worst) ? m : worst))
}

function dropMod(item: ParsedItem, mod: ParsedMod) {
  const i = item.explicits.indexOf(mod)
  if (i >= 0) item.explicits.splice(i, 1)
}

/** Apply one effect to one sample. Returns undefined when the effect can't be simulated. */
function applyEffect(rng: Rng, s: Sample, effect: StepEffect, plan: AddPlan): Outcome | undefined {
  const same = (): Outcome => ({ item: s.item, added: [], uses: 1 })
  switch (effect.kind) {
    case 'add-mod': {
      const item = cloneItem(s.item)
      upgradeRarity(item, effect.toRarity)
      const min = effect.minTierBonus ? plan.minLevel : 0
      const count = Math.max(1, Math.floor(effect.count ?? 1))
      const added = addRandomMods(rng, item, Math.max(count, plan.firstCount), effect.side, min)
      let uses = 1
      if (plan.fill) {
        while (uses < MAX_FILL_USES && openSides(item, effect.side).length) {
          const more = addRandomMods(rng, item, count, effect.side, min)
          if (!more.length) break
          added.push(...more)
          uses++
        }
      }
      return { item, added, uses }
    }
    case 'guaranteed-mod': {
      const item = cloneItem(s.item)
      upgradeRarity(item, effect.toRarity)
      const pool = eligibleDefs(item, openSides(item), 0)
      const def = effect.modGroup
        ? pool.find((d) => d.group === effect.modGroup)
        : pool.reduce<ModDef | undefined>((best, d) => (!best || d.value > best.value ? d : best), undefined)
      if (!def) return { item, added: [], uses: 1 }
      // Essences give fixed, moderately high tiers: take the tier a third of the way down the allowed list.
      const tiers = allowedTiers(def, ilvlOf(item), 0)
      const mod = makeMod(rng, def, tiers[Math.floor(tiers.length / 3)])
      item.explicits.push(mod)
      return { item, added: [mod], uses: 1 }
    }
    case 'remove-mod': {
      const victim = pickRemoval(rng, s, effect.target, effect.side)
      if (!victim) return same()
      const item = cloneItem(s.item)
      dropMod(item, victim)
      return { item, added: [], removed: victim, uses: 1 }
    }
    case 'replace-mod': {
      const victim = pickRemoval(rng, s, effect.target, undefined)
      const item = cloneItem(s.item)
      if (victim) dropMod(item, victim)
      const added = addRandomMods(rng, item, 1, undefined, 0)
      return { item, added, removed: victim, uses: 1 }
    }
    case 'reroll-values': {
      const item = cloneItem(s.item)
      item.explicits = item.explicits.map((m) => {
        if (!isAffix(m) || m.fractured) return m
        const def = defOf(m, item.itemClass)
        const tier = def && tierOf(m, def)
        if (!def || !tier) return m
        return makeMod(rng, def, tier, m)
      })
      return { item, added: [], uses: 1 }
    }
    case 'reroll-all': {
      const item = cloneItem(s.item)
      upgradeRarity(item, 'Rare')
      item.explicits = item.explicits.filter((m) => !isAffix(m) || m.fractured)
      const have = item.explicits.filter(isAffix).length
      const want = 4 + Math.floor(rng() * 3) // 4..6 mods
      const added = addRandomMods(rng, item, Math.max(0, want - have), undefined, 0)
      return { item, added, uses: 1 }
    }
    case 'quality': {
      const to = effect.to ?? 20
      if ((s.item.quality ?? 0) >= to) return same()
      return { item: { ...s.item, quality: to }, added: [], uses: 1 }
    }
    case 'socket':
      return { item: { ...s.item, sockets: (s.item.sockets ?? 0) + 1 }, added: [], uses: 1 }
    case 'fracture': {
      if (s.item.explicits.some((m) => m.fractured)) return same()
      const cands = s.item.explicits.filter(isAffix)
      if (!cands.length) return same()
      const pick = pickOne(rng, cands)
      const item = cloneItem(s.item)
      item.explicits[item.explicits.indexOf(pick)] = { ...pick, fractured: true }
      return { item, added: [], uses: 1 }
    }
    case 'modifier':
    case 'none':
      return same()
    case 'identify':
    case 'corrupt':
      return undefined
  }
}

// ---------------------------------------------------------------------------
// Evaluation (memoised per projection: many samples end up identical)
// ---------------------------------------------------------------------------

function itemKey(item: ParsedItem): string {
  const mods = item.explicits.map((m) => `${m.modId ?? ''}:${m.tier ?? ''}:${m.kind}:${m.fractured ? 'F' : ''}:${m.text}`)
  return `${item.rarity}|${item.quality ?? ''}|${item.sockets ?? ''}|${mods.join(';')}`
}

const finiteNonNeg = (n: number | undefined) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0)

/** Analyse + price an item; the price is memoised by content (the analysis is per object, since removals use mod references). */
function makeEvaluator(prices: PriceSnapshot): (item: ParsedItem) => { analysis: Analysis; price: number } {
  const memo = new Map<string, number>()
  return (item) => {
    const analysis = analyzeItem(item)
    const key = itemKey(item)
    let price = memo.get(key)
    if (price === undefined) {
      price = finiteNonNeg(estimateListingPrice(analysis, prices)?.centreExalts)
      memo.set(key, price)
    }
    return { analysis, price }
  }
}

// ---------------------------------------------------------------------------
// Statistics & wording
// ---------------------------------------------------------------------------

const r1 = (n: number) => Math.round(n * 10) / 10

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function stats(samples: Sample[]): { expected: number; best: number; worst: number } {
  const prices = samples.map((s) => s.price).sort((a, b) => a - b)
  const expected = prices.reduce((a, b) => a + b, 0) / Math.max(1, prices.length)
  // Skewed outcomes can put the mean outside p10..p90; keep worst <= expected <= best.
  return {
    expected: r1(expected),
    best: r1(Math.max(quantile(prices, 0.9), expected)),
    worst: r1(Math.min(quantile(prices, 0.1), expected)),
  }
}

const pctText = (share: number) => `${Math.round(share * 100)}%`
const isWanted = (s: Sample, m: ParsedMod) => {
  const r = s.analysis.mods.find((x) => x.mod === m)?.rating
  return r === 'good' || r === 'great'
}

function noteFor(effect: StepEffect, before: Sample[], after: Sample[], outcomes: Outcome[], plan: AddPlan): string {
  const n = Math.max(1, outcomes.length)
  switch (effect.kind) {
    case 'add-mod':
    case 'guaranteed-mod': {
      const landed = outcomes.filter((o) => o.added.length > 0).length
      if (!landed) return 'No open slot for another mod, so nothing changes.'
      const hits = outcomes.filter((o, i) => o.added.some((m) => isWanted(after[i], m))).length
      if (effect.kind === 'guaranteed-mod') {
        const first = outcomes.find((o) => o.added.length)?.added[0]
        const what = first ? `"${first.text.replace(/\d+(?:\.\d+)?/g, '#')}"` : 'a chosen mod'
        return `Adds ${what} for sure — ${pctText(hits / n)} chance it rolls well enough for buyers.`
      }
      const side = effect.side ?? 'mod'
      if (plan.fill) {
        const avgUses = outcomes.reduce((a, o) => a + o.uses, 0) / n
        const used = Math.round(avgUses * 10) / 10
        return `Fills the open ${effect.side ? `${side}es` : 'slots'} (~${used} orb${used === 1 ? '' : 's'}) — ${pctText(hits / n)} chance at least one new mod is one buyers want.`
      }
      const count = Math.max(1, Math.floor(effect.count ?? 1), plan.firstCount)
      const what = `${count} random ${side}${count > 1 ? 's' : ''}`
      return `Adds ${what} — ${pctText(hits / n)} chance ${count > 1 ? 'one of them is' : "it's"} one buyers want.`
    }
    case 'remove-mod': {
      const goodLost = outcomes.filter((o, i) => o.removed && isWanted(before[i], o.removed)).length
      return effect.target === 'worst'
        ? 'Removes the weakest mod.'
        : `Removes a random ${effect.side ?? 'mod'} — ${pctText(goodLost / n)} chance it takes a mod buyers want.`
    }
    case 'replace-mod': {
      const hits = outcomes.filter((o, i) => o.added.some((m) => isWanted(after[i], m))).length
      const lost = outcomes.filter((o, i) => o.removed && isWanted(before[i], o.removed)).length
      return effect.target === 'worst'
        ? `Swaps the weakest mod — ${pctText(hits / n)} chance the new one is wanted.`
        : `Swaps a random mod — ${pctText(hits / n)} chance the new one is wanted, ${pctText(lost / n)} chance it removes a good one.`
    }
    case 'reroll-values': {
      const up = after.filter((s, i) => s.price > before[i].price).length
      return `Rerolls the numbers — ${pctText(up / n)} chance the price goes up.`
    }
    case 'reroll-all': {
      const sellable = after.filter((s) => s.price > 0).length
      return `Rerolls every mod — ${pctText(sellable / n)} chance of a sellable item.`
    }
    case 'quality':
      return `Raises quality to ${effect.to ?? 20}% — a small, safe bump.`
    case 'socket':
      return 'Adds a socket — a small, safe bump.'
    case 'fracture':
      return 'Locks one random mod; the price barely changes, but later crafting gets safer.'
    case 'modifier':
      return 'Changes how the next step works; no change to the item by itself.'
    case 'none':
      return 'No change to the item.'
    case 'identify':
      return 'Mods are hidden until identified — re-check the item afterwards.'
    case 'corrupt':
      return 'Corrupting is a gamble that locks the item — not projected.'
  }
}

/**
 * Exposed for tests and debugging: apply one effect `samples` times to the analysed item and
 * return the resulting items. `fill` / `firstCount` / `minLevel` mirror how projectCraftValue plays
 * out Exalt steps and omens. Returns [] when the effect cannot be simulated (identify, corrupt).
 */
export function simulateEffect(
  analysis: Analysis,
  effect: StepEffect,
  opts: { samples?: number; seed?: number; fill?: boolean; firstCount?: number; minLevel?: number } = {},
): ParsedItem[] {
  const rng = mulberry32(opts.seed ?? 1)
  const start: Sample = { item: analysis.item, analysis, price: 0 }
  const plan: AddPlan = { fill: !!opts.fill, firstCount: opts.firstCount ?? 1, minLevel: opts.minLevel ?? GREATER_MIN_LEVEL }
  const out: ParsedItem[] = []
  for (let k = 0; k < (opts.samples ?? 50); k++) {
    const o = applyEffect(rng, start, effect, plan)
    if (!o) return []
    out.push(o.item)
  }
  return out
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

const EXALT_RE = /(^|-)exalted-orb$/
const GREATER_EXALTATION = 'omen-of-greater-exaltation'
const DIRECTIONAL_EXALTATION = /^omen-of-(sinistral|dextral)-exaltation$/
/** Steps that barely move the sell price: shown without a profit verdict, cost kept off the main line. */
const FINISHING = new Set<StepEffect['kind']>(['quality', 'socket', 'fracture'])
const HELPER_NOTE = 'Used with the next step; its cost is counted there.'
const FINISHING_NOTE: Partial<Record<StepEffect['kind'], string>> = {
  quality: "Worth it if you'll use the item yourself; barely changes the sell price.",
  socket: "Worth it if you'll use the item yourself; barely changes the sell price.",
  fracture: "Protects a mod for later crafting; its value isn't priced here.",
}

/** Whether the omen at `i` is paid for by the step after it (there is one, it does something, and it isn't an avoid step). */
function foldsIntoNext(plan: Analysis['steps'], i: number): boolean {
  const next = plan[i + 1]
  return !!next && next.branch !== 'avoid' && !!next.effect && next.effect.kind !== 'modifier' && next.effect.kind !== 'none'
}

/** Returns undefined when there is nothing to project (no steps, not craftable, not listable). */
export function projectCraftValue(analysis: Analysis, prices: PriceSnapshot): CraftProjection | undefined {
  const item = analysis?.item
  const plan = Array.isArray(analysis?.steps) ? analysis.steps : []
  if (!item || !plan.length) return undefined
  if (item.rarity === 'Currency' || item.rarity === 'Gem' || item.rarity === 'Unknown') return undefined
  if (item.corrupted || item.mirrored || item.unidentified) return undefined

  const sellNow = finiteNonNeg(estimateListingPrice(analysis, prices)?.centreExalts)
  const evaluate = makeEvaluator(prices)
  const baseSeed = hashString(item.rawText ?? '')
  const priceOf = (currency: string | undefined) => finiteNonNeg(currency ? prices.exalts?.[currency] : 0)

  const start: Sample = { item, analysis, price: sellNow }
  let main: Sample[] = Array.from({ length: SAMPLES }, () => start)
  let mainCum = 0
  let beforeLast = main
  let cumBeforeLast = 0
  /** State after the previous step, when it was an alternative (for chained alternatives). */
  let altPrev: { samples: Sample[]; cum: number; modifier: boolean } | undefined

  const out: StepValue[] = []
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i]
    const branch = step.branch ?? 'main'
    const effect = step.effect
    const prevAlt = altPrev
    altPrev = undefined

    if (branch === 'avoid') {
      const cost = priceOf(step.currency)
      out.push({ stepIndex: i, costExalts: r1(cost), cumulativeCostExalts: r1(mainCum + cost), note: 'Not recommended.' })
      continue
    }

    let input = main
    let inputCum = mainCum
    if (branch === 'alternative') {
      const chained = prevAlt && (prevAlt.modifier || /\bthen\b/i.test(step.title))
      input = chained ? prevAlt.samples : beforeLast
      inputCum = chained ? prevAlt.cum : cumBeforeLast
    }

    // An omen changes nothing by itself: its cost is folded into the step it modifies, and the row
    // gets no verdict of its own (worthIt mirrors that step below).
    if (effect?.kind === 'modifier') {
      const cost = priceOf(step.currency)
      const folds = foldsIntoNext(plan, i)
      out.push({
        stepIndex: i, costExalts: r1(cost), cumulativeCostExalts: r1(inputCum + cost),
        note: folds ? HELPER_NOTE : 'Changes how the next step works; no change to the item by itself.', kind: 'helper',
      })
      if (branch === 'alternative') altPrev = { samples: input, cum: inputCum, modifier: true }
      else if (branch === 'main' && !folds) mainCum += cost // nothing else pays for it
      continue
    }

    // How an add-mod step plays out: omens right before it, and Exalts filling every open slot.
    const prev = i > 0 ? plan[i - 1] : undefined
    const prevModifier = prev && prev.effect?.kind === 'modifier' && prev.branch !== 'avoid' ? prev : undefined
    const greaterOmen = prevModifier?.currency === GREATER_EXALTATION
    const directionalOmen = prevModifier && DIRECTIONAL_EXALTATION.test(prevModifier.currency ?? '') ? prevModifier : undefined
    const isExalt = EXALT_RE.test(step.currency ?? '')
    const addPlan: AddPlan = {
      fill: effect?.kind === 'add-mod' && isExalt && !/\bone\b/i.test(step.title),
      firstCount: effect?.kind === 'add-mod' && greaterOmen ? 2 : 1,
      minLevel: (step.currency ?? '').includes('perfect') ? PERFECT_MIN_LEVEL : GREATER_MIN_LEVEL,
    }

    const outcomes: Outcome[] = []
    let projectable = !!effect
    if (effect) {
      const rng = mulberry32(baseSeed ^ Math.imul(i + 1, 0x9e3779b1))
      for (const s of input) {
        const o = applyEffect(rng, s, effect, addPlan)
        if (!o) {
          projectable = false
          break
        }
        outcomes.push(o)
      }
    }

    // Cost: one orb per use, plus the omen right before it (folded in here): a directional omen is
    // needed for every Exalt used, any other omen once.
    const avgUses = outcomes.length ? outcomes.reduce((a, o) => a + o.uses, 0) / outcomes.length : 1
    let cost = priceOf(step.currency) * avgUses
    if (prevModifier && foldsIntoNext(plan, i - 1)) {
      cost += priceOf(prevModifier.currency) * (directionalOmen && addPlan.fill ? avgUses : 1)
    }
    const cum = inputCum + cost

    // Finishing touches: carry their effect forward (quality / fractured mods matter later), but give
    // no verdict and keep their cost off the main line so they don't make the plan look worse.
    if (effect && FINISHING.has(effect.kind) && projectable) {
      out.push({
        stepIndex: i, costExalts: r1(cost), cumulativeCostExalts: r1(cum),
        note: FINISHING_NOTE[effect.kind], kind: 'finishing',
      })
      const after: Sample[] = outcomes.map((o, k) => (o.item === input[k].item ? input[k] : { item: o.item, ...evaluate(o.item) }))
      if (branch === 'main') main = after
      continue
    }

    if (!projectable || !effect) {
      out.push({
        stepIndex: i, costExalts: r1(cost), cumulativeCostExalts: r1(cum),
        note: effect ? noteFor(effect, input, input, [], addPlan) : "Can't project this step.",
      })
      if (branch === 'main') {
        beforeLast = main
        cumBeforeLast = mainCum
        mainCum = cum
      }
      continue
    }

    const after: Sample[] = outcomes.map((o, k) => (o.item === input[k].item ? input[k] : { item: o.item, ...evaluate(o.item) }))
    const st = stats(after)
    const profit = r1(st.expected - sellNow - cum)
    out.push({
      stepIndex: i,
      costExalts: r1(cost),
      cumulativeCostExalts: r1(cum),
      expectedSellExalts: st.expected,
      bestCaseExalts: st.best,
      worstCaseExalts: st.worst,
      expectedProfitExalts: profit,
      worthIt: profit > 0,
      note: noteFor(effect, input, after, outcomes, addPlan),
      kind: 'value',
    })

    if (branch === 'main') {
      beforeLast = main
      cumBeforeLast = mainCum
      main = after
      mainCum = cum
    } else if (branch === 'alternative') {
      altPrev = { samples: after, cum, modifier: false }
    }
  }

  // An omen (modifier) is worth it exactly when the step it modifies is.
  for (let i = 0; i < out.length; i++) {
    if (plan[i].effect?.kind !== 'modifier' || plan[i].branch === 'avoid' || !foldsIntoNext(plan, i)) continue
    const next = out[i + 1]
    if (next && next.worthIt !== undefined) out[i].worthIt = next.worthIt
  }

  // Best stopping point and potential along the main line.
  let bestStopIndex = -1
  let bestNet = sellNow
  let potential = sellNow
  const mainIdx: number[] = []
  for (let i = 0; i < out.length; i++) {
    const v = out[i]
    if ((plan[i].branch ?? 'main') !== 'main' || v.expectedSellExalts === undefined) continue
    mainIdx.push(i)
    const net = v.expectedSellExalts - v.cumulativeCostExalts
    if (net > bestNet + 1e-9) {
      bestNet = net
      bestStopIndex = i
    }
    potential = Math.max(potential, v.bestCaseExalts ?? 0)
  }

  // Should the user try crafting? Expected profit at the best stop, and the biggest optimistic gain.
  let expectedProfit = Number.NEGATIVE_INFINITY
  let upside = Number.NEGATIVE_INFINITY
  let upsideIdx = -1
  for (const i of mainIdx) {
    const v = out[i]
    const gain = (v.bestCaseExalts ?? 0) - v.cumulativeCostExalts - sellNow
    if (gain > upside + 1e-9) {
      upside = gain
      upsideIdx = i
    }
    expectedProfit = Math.max(expectedProfit, v.expectedProfitExalts ?? Number.NEGATIVE_INFINITY)
  }
  if (bestStopIndex >= 0) expectedProfit = out[bestStopIndex].expectedProfitExalts ?? expectedProfit
  let recommendCraft = false
  let recommendStopIndex = -1
  if (mainIdx.length && Number.isFinite(expectedProfit)) {
    // Ignore tiny gains that are within simulation noise.
    const minGain = Math.max(0.5, sellNow * 0.03)
    const pays = bestStopIndex >= 0 && expectedProfit > minGain
    // Big upside (best case at least doubles the value, or 10+ ex on vendor trash) with a small expected loss.
    const bigUpside = upsideIdx >= 0 && upside >= Math.max(sellNow, 10)
    const lossAtUpside = -(out[upsideIdx]?.expectedProfitExalts ?? Number.NEGATIVE_INFINITY)
    const acceptableLoss = lossAtUpside <= Math.max(2, sellNow * 0.2)
    if (pays) {
      recommendCraft = true
      recommendStopIndex = bestStopIndex
    } else if (bigUpside && acceptableLoss) {
      recommendCraft = true
      recommendStopIndex = upsideIdx
      expectedProfit = out[upsideIdx].expectedProfitExalts ?? expectedProfit
    }
  }
  // What to do first: the first main-line action (an omen counts: it is used first), skipping finishing touches.
  const firstStepIndex = plan.findIndex(
    (s, i) => (s.branch ?? 'main') === 'main' && out[i].kind !== 'finishing' && !!s.effect && s.effect.kind !== 'none',
  )

  const fmt = (n: number) => formatExalts(n, divineRate(prices))
  let summary: string
  if (!mainIdx.length) {
    summary = "These steps can't be projected; price the item as it is."
  } else if (bestStopIndex === -1 && recommendCraft) {
    const target = out[recommendStopIndex]
    summary = `A gamble worth taking: up to step ${recommendStopIndex + 1} you lose about ${fmt(Math.max(0, -(target.expectedProfitExalts ?? 0)))} on average, but a good roll could take it to ${fmt(target.bestCaseExalts ?? 0)}.`
  } else if (bestStopIndex === -1) {
    summary = sellNow > 0
      ? 'Selling now is best: crafting is expected to lose value.'
      : "Crafting isn't expected to pay off: on average the item stays near vendor value."
  } else {
    const first = mainIdx[0] + 1
    const last = bestStopIndex + 1
    const gain = out[bestStopIndex].expectedProfitExalts ?? 0
    const skipsSideSteps = plan.slice(first - 1, last).some((s) => (s.branch ?? 'main') !== 'main')
    const range = first === last ? `step ${last}` : skipsSideSteps ? `the main steps up to step ${last}` : `steps ${first}–${last}`
    const later = mainIdx.some((i) => i > bestStopIndex)
    summary = `Doing ${range} should add about ${fmt(Math.max(0, gain))} on average after costs (best case ${fmt(out[bestStopIndex].bestCaseExalts ?? 0)})${later ? "; after that it isn't worth it" : ''}.`
  }

  return {
    sellNowExalts: r1(sellNow),
    steps: out,
    bestStopIndex,
    potentialExalts: r1(potential),
    summary,
    samples: SAMPLES,
    recommendCraft,
    ...(Number.isFinite(expectedProfit) ? { expectedProfitExalts: r1(expectedProfit) } : {}),
    ...(Number.isFinite(upside) ? { upsideExalts: r1(upside) } : {}),
    recommendStopIndex,
    firstStepIndex,
  }
}
