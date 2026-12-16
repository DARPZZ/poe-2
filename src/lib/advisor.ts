/**
 * Crafting advisor: turns a ParsedItem into an Analysis (mod ratings, score,
 * verdict, concrete currency steps, trade-search hints).
 *
 * Everything here is pure and deterministic: same item in, same advice out.
 * Numbers (thresholds, chances) are deliberately rough heuristics — they exist
 * to rank options, not to replace a real price check.
 *
 * PoE2 1.0 crafting rules assumed:
 *  - Rare: up to 3 prefixes + 3 suffixes. Magic: 1 prefix + 1 suffix.
 *  - Transmutation: normal -> magic (1 mod). Augmentation: adds a mod to magic.
 *  - Regal: magic -> rare, adds a mod. Exalted: adds a random mod to a rare.
 *  - Greater/Perfect orbs: same effect but the new mod has a minimum modifier level.
 *  - Chaos: removes one random mod and adds one random mod (rare).
 *  - Annulment: removes one random mod.
 *  - Omens: Dextral/Sinistral Exaltation force suffix/prefix on the next Exalt;
 *    Dextral/Sinistral Annulment force the removal to a suffix/prefix;
 *    Whittling makes Chaos remove the lowest-level mod.
 *  - Essence: magic -> rare with a guaranteed mod.
 *  - Divine: rerolls numeric values. Fracturing: locks a random mod (rare, 4+ mods).
 *  - Vaal: corrupts with unpredictable outcome; item can no longer be modified.
 */
import type {
  Analysis, CraftStep, ItemClass, ModAssessment, ModDef, ModKind, ParsedItem, ParsedMod, Verdict,
} from './types'
import { MODS, modsForClass } from '../data/mods'
import { getCurrency } from '../data/currency'

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d
const pct = (p: number) => `${Math.round(p * 100)}%`

/** Display name for a currency id, falling back gracefully if data is missing. */
function cname(id: string, fallback: string): string {
  return getCurrency(id)?.name ?? fallback
}

/** Build a step with the currency name resolved. */
function step(
  currency: string | undefined,
  fallbackName: string,
  title: (name: string) => string,
  why: string,
  risk: CraftStep['risk'],
  successChance?: number,
): CraftStep {
  const name = currency ? cname(currency, fallbackName) : fallbackName
  const s: CraftStep = { title: title(name), why, risk }
  if (currency) s.currency = currency
  if (successChance !== undefined && Number.isFinite(successChance)) s.successChance = round(clamp(successChance, 0, 1))
  return s
}

const WEAPON_CLASSES: ItemClass[] = [
  'One Hand Mace', 'Two Hand Mace', 'Spear', 'Quarterstaff', 'Bow', 'Crossbow', 'Claw', 'Dagger',
  'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'Flail',
]
const CASTER_CLASSES: ItemClass[] = ['Wand', 'Staff', 'Sceptre', 'Focus']
const ARMOUR_CLASSES: ItemClass[] = ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield']
const JEWELLERY_CLASSES: ItemClass[] = ['Amulet', 'Ring', 'Belt']

/** Tag test that tolerates naming variants ("energy_shield", "energy-shield", "es"). */
function hasTag(tags: string[], ...needles: string[]): boolean {
  return tags.some((t) => {
    const n = t.toLowerCase().replace(/[_\s]/g, '-')
    // Short needles like 'es' must match exactly, or 'resistance' would count as ES.
    return needles.some((x) => n === x || (x.length >= 4 && n.includes(x)))
  })
}

// ---------------------------------------------------------------------------
// 1. Per-mod assessment
// ---------------------------------------------------------------------------

/** Find the ModDef for a parsed mod: by id first, then by regex on the line. */
function findDef(mod: ParsedMod, itemClass: ItemClass): ModDef | undefined {
  if (mod.modId) {
    const byId = MODS.find((m) => m.id === mod.modId)
    if (byId) return byId
  }
  const tryList = (list: ModDef[]) =>
    list.find((d) => {
      try {
        return new RegExp(d.pattern, 'i').test(mod.text)
      } catch {
        return false
      }
    })
  return tryList(modsForClass(itemClass)) ?? tryList(MODS)
}

/** Determine the tier: trust the parser, else find the tier whose range contains the value. */
function resolveTier(mod: ParsedMod, def: ModDef): number | undefined {
  if (mod.tier !== undefined) return mod.tier
  const v = mod.values[0]
  if (v === undefined) return undefined
  const lo = (t: ModDef['tiers'][number]) => Math.min(t.min, t.max)
  const hi = (t: ModDef['tiers'][number]) => Math.max(t.min, t.max)
  const hit = def.tiers.find((t) => v >= lo(t) && v <= hi(t))
  if (hit) return hit.tier
  // Value above the best tier (e.g. hybrid/quality bonus): call it the best tier.
  if (def.tiers.length && v > hi(def.tiers[0])) return def.tiers[0].tier
  return undefined
}

/** Multiplier for how good a tier is. T1 = 1.0, sliding down to 0.3. */
function tierFactor(tier: number | undefined, def: ModDef): number {
  if (tier === undefined) return 0.7 // unknown tier: assume mid-pack
  const idx = def.tiers.findIndex((t) => t.tier === tier)
  const rank = idx >= 0 ? idx + 1 : tier // 1-based rank among tiers
  const table = [1, 0.9, 0.78, 0.65, 0.55, 0.45]
  const byTable = table[rank - 1] ?? 0.35
  // Also respect position among the tiers: the worst of 3 tiers is weak even if it's "T3".
  const pos = def.tiers.length > 1 && idx >= 0 ? idx / (def.tiers.length - 1) : 0
  return Math.min(byTable, 1 - 0.65 * pos)
}

/** 0..100: where the first value sits within its tier range. */
function rollQualityOf(mod: ParsedMod, def: ModDef, tier: number | undefined): number | undefined {
  const t = def.tiers.find((x) => x.tier === tier)
  const v = mod.values[0]
  if (!t || v === undefined) return undefined
  if (t.max === t.min) return 100
  return Math.round(clamp(((v - t.min) / (t.max - t.min)) * 100, 0, 100))
}

interface Assessed extends ModAssessment {
  side: 'prefix' | 'suffix' | 'unknown'
  /** Effective value 0..10 after tier & roll weighting. */
  eff: number
  tier?: number
  /** Modifier level of the matched tier (for Whittling logic). */
  modLevel?: number
}

function assessMod(mod: ParsedMod, item: ParsedItem): Assessed {
  const def = findDef(mod, item.itemClass)
  const sideFromKind = (k: ModKind): Assessed['side'] => (k === 'prefix' || k === 'suffix' ? k : 'unknown')

  if (!def) {
    return {
      mod, rating: 'unknown', side: sideFromKind(mod.kind), eff: 3,
      comment: "Couldn't match this line to a known mod — it may be fine, double-check it in game or on the trade site.",
    }
  }

  const tier = resolveTier(mod, def)
  const rq = rollQualityOf(mod, def, tier)
  const tf = tierFactor(tier, def)
  // Roll quality nudges the value a little (a T1 with a bottom roll is still a T1).
  const eff = def.value * tf * (rq === undefined ? 0.9 : 0.8 + 0.2 * (rq / 100))
  const tierRank = tier === undefined ? undefined : def.tiers.findIndex((t) => t.tier === tier) + 1

  let rating: ModAssessment['rating']
  if (def.value >= 7 && tierRank !== undefined && tierRank <= 2 && tf >= 0.75) rating = 'great'
  else if (eff >= 6.5) rating = 'great'
  else if (eff >= 4.5) rating = 'good'
  else if (eff >= 2.5) rating = 'ok'
  else rating = 'filler'

  const tierTxt = tier !== undefined ? `T${tier}${def.tiers.length ? ` of ${def.tiers.length}` : ''}` : 'tier unknown'
  const rollTxt = rq === undefined ? '' : rq >= 80 ? ', near-max roll' : rq <= 25 ? ', low roll' : ''
  const comments: Record<ModAssessment['rating'], string> = {
    great: `Excellent — ${tierTxt}${rollTxt}. Buyers actively search for this.`,
    good: `Solid mod (${tierTxt}${rollTxt}); adds real value.`,
    ok: `Usable but not exciting (${tierTxt}${rollTxt}).`,
    filler: `Filler (${tierTxt}) — takes a slot without adding much value.`,
    unknown: '',
  }

  return {
    mod, def, rating, rollQuality: rq, comment: comments[rating], side: def.kind, eff, tier,
    modLevel: def.tiers.find((t) => t.tier === tier)?.ilvl,
  }
}

const isGood = (a: Assessed) => a.rating === 'great' || a.rating === 'good'

// ---------------------------------------------------------------------------
// 2. Slots
// ---------------------------------------------------------------------------

function maxAffixes(item: ParsedItem): { p: number; s: number } {
  switch (item.rarity) {
    case 'Rare':
      return item.itemClass === 'Jewel' ? { p: 2, s: 2 } : { p: 3, s: 3 }
    case 'Magic':
      return { p: 1, s: 1 }
    default:
      return { p: 0, s: 0 }
  }
}

/**
 * Count used prefixes/suffixes. Unknown-side mods are allocated conservatively:
 * each goes to whichever side still has more room, so we never over-promise
 * open slots on one side.
 */
function countSlots(item: ParsedItem, mods: Assessed[]) {
  const max = maxAffixes(item)
  let p = mods.filter((m) => m.side === 'prefix').length
  let s = mods.filter((m) => m.side === 'suffix').length
  const unknown = mods.filter((m) => m.side === 'unknown').length
  for (let i = 0; i < unknown; i++) {
    if (max.p - p >= max.s - s) p++
    else s++
  }
  return {
    usedP: p, usedS: s, unknown,
    openP: Math.max(0, max.p - p), openS: Math.max(0, max.s - s),
  }
}

// ---------------------------------------------------------------------------
// 3. Archetype
// ---------------------------------------------------------------------------

interface Archetype { name: string; support: number; tags: string[] }

function detectArchetype(item: ParsedItem, mods: Assessed[]): Archetype | undefined {
  const useful = mods.filter((m) => m.def && (isGood(m) || m.rating === 'ok'))
  const count = (...needles: string[]) => useful.filter((m) => hasTag(m.def!.tags, ...needles)).length
  const textCount = (re: RegExp) => useful.filter((m) => re.test(m.mod.text)).length

  const life = count('life')
  const res = count('resist')
  const es = count('energy-shield', 'es')
  const eva = count('evasion')
  const arm = count('armour')
  const spell = count('caster', 'spell')
  const minion = count('minion')
  const attack = count('attack')
  const phys = count('physical')
  const ele = count('elemental', 'fire', 'cold', 'lightning')
  const ms = count('movement', 'speed') && textCount(/movement speed/i)
  const crit = count('critical', 'crit')

  const candidates: Archetype[] = []
  if (item.itemClass === 'Boots' && ms) {
    const extra = life && res ? ' with Life + Resistances' : res ? ' with Resistances' : ''
    candidates.push({ name: `Movement speed boots${extra}`, support: ms + life + res, tags: ['movement', 'life', 'resist'] })
  }
  if (minion >= 1) candidates.push({ name: 'Minion', support: minion * 2, tags: ['minion'] })
  if (spell >= 1) candidates.push({ name: crit ? 'Spell caster (crit)' : 'Spell caster', support: spell + crit, tags: ['caster', 'spell', 'critical'] })
  if (attack + phys >= 2 || (phys >= 1 && WEAPON_CLASSES.includes(item.itemClass)))
    candidates.push({ name: 'Physical attack', support: attack + phys + crit, tags: ['attack', 'physical', 'critical'] })
  if (ele >= 2 && attack >= 1) candidates.push({ name: 'Elemental attack', support: ele + attack, tags: ['attack', 'elemental'] })
  if (life >= 1 && res >= 1) candidates.push({ name: 'Life + Resistances', support: life + res, tags: ['life', 'resist'] })
  if (es >= 1 && eva >= 1) candidates.push({ name: 'Evasion/ES hybrid', support: es + eva + res, tags: ['evasion', 'energy-shield'] })
  if (arm >= 1 && eva >= 1) candidates.push({ name: 'Armour/Evasion hybrid', support: arm + eva + res, tags: ['armour', 'evasion'] })
  if (es >= 2) candidates.push({ name: 'Energy Shield', support: es + res, tags: ['energy-shield', 'mana'] })
  if (res >= 2 && !candidates.length) candidates.push({ name: 'Resistances', support: res, tags: ['resist'] })

  candidates.sort((a, b) => b.support - a.support)
  const best = candidates[0]
  if (!best || best.support < 2) return undefined
  return best
}

// ---------------------------------------------------------------------------
// Mod pools (for success chances and target mods)
// ---------------------------------------------------------------------------

/** Mods of a side that could still roll: right class, group not present, ilvl allows a tier >= minLevel. */
function poolFor(item: ParsedItem, side: 'prefix' | 'suffix', presentGroups: Set<string>, minLevel = 0): ModDef[] {
  const ilvl = item.itemLevel ?? 100
  return modsForClass(item.itemClass).filter(
    (d) => d.kind === side && !presentGroups.has(d.group) && d.tiers.some((t) => t.ilvl <= ilvl && t.ilvl >= minLevel),
  )
}

/** Rough chance that a random new mod on the given sides is desirable (value >= 7). Undefined if no data. */
function hitChance(item: ParsedItem, sides: ('prefix' | 'suffix')[], groups: Set<string>, minLevel = 0): number | undefined {
  const pool = sides.flatMap((s) => poolFor(item, s, groups, minLevel))
  if (!pool.length) return undefined
  return pool.filter((d) => d.value >= 7).length / pool.length
}

// ---------------------------------------------------------------------------
// Currency picks per item class
// ---------------------------------------------------------------------------

function qualityCurrency(cls: ItemClass): [string, string] | undefined {
  if (WEAPON_CLASSES.includes(cls) || cls === 'Quiver') return ['blacksmiths-whetstone', "Blacksmith's Whetstone"]
  if (ARMOUR_CLASSES.includes(cls)) return ['armourers-scrap', "Armourer's Scrap"]
  if (CASTER_CLASSES.includes(cls)) return ['arcanists-etcher', "Arcanist's Etcher"]
  if (cls === 'Flask' || cls === 'Charm') return ['glassblowers-bauble', "Glassblower's Bauble"]
  return undefined
}

/** Pick an essence that fits the item's direction. Ids follow 'essence-of-x'. */
function essenceFor(item: ParsedItem, arch?: Archetype): [string, string] {
  const name = arch?.name ?? ''
  if (/minion|spell|caster/i.test(name) || CASTER_CLASSES.includes(item.itemClass)) return ['essence-of-sorcery', 'Essence of Sorcery']
  if (/physical|attack/i.test(name) || WEAPON_CLASSES.includes(item.itemClass)) return ['essence-of-abrasion', 'Essence of Abrasion']
  if (/energy shield|evasion|armour/i.test(name)) return ['essence-of-enhancement', 'Essence of Enhancement']
  if (JEWELLERY_CLASSES.includes(item.itemClass) && /resist/i.test(name)) return ['essence-of-ruin', 'Essence of Ruin']
  return ['essence-of-the-body', 'Essence of the Body']
}

const canHaveSockets = (cls: ItemClass) => WEAPON_CLASSES.includes(cls) || ARMOUR_CLASSES.includes(cls) || CASTER_CLASSES.includes(cls)

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export function analyzeItem(item: ParsedItem): Analysis {
  const warnings: string[] = []
  const steps: CraftStep[] = []
  const tradeTips: string[] = []

  // Non-equipment: nothing to craft here.
  if (item.rarity === 'Currency' || item.rarity === 'Gem') {
    return {
      item, score: 0, verdict: 'sell-as-is', openPrefixes: 0, openSuffixes: 0, mods: [], steps: [], targetMods: [],
      summary: `This looks like a ${item.rarity.toLowerCase()} item, not gear — there's nothing to craft. Sell or use it.`,
      tradeTips: ['Check current exchange rates in the Currency Exchange before selling.'], warnings: [],
    }
  }

  // ---- 1. Assess mods ----------------------------------------------------
  const explicit = item.explicits.map((m) => assessMod(m, item))
  const implicit = item.implicits.map((m) => assessMod(m, item))
  // Implicits/enchants/runes don't use affix slots; keep them in the list but out of slot math.
  const affixes = explicit.filter((a) => !['implicit', 'enchant', 'rune'].includes(a.mod.kind))
  const allMods = [...implicit, ...explicit]

  const good = affixes.filter(isGood)
  const great = affixes.filter((a) => a.rating === 'great')
  const filler = affixes.filter((a) => a.rating === 'filler')
  const unknown = affixes.filter((a) => a.rating === 'unknown')
  const presentGroups = new Set(affixes.filter((a) => a.def).map((a) => a.def!.group))

  // ---- 2. Slots ----------------------------------------------------------
  const slots = countSlots(item, affixes)
  const { openP, openS } = slots
  const open = openP + openS
  const openSides: ('prefix' | 'suffix')[] = [...(openP ? ['prefix' as const] : []), ...(openS ? ['suffix' as const] : [])]

  // ---- 3. Archetype ------------------------------------------------------
  const arch = detectArchetype(item, affixes)

  // ---- 4. Score ----------------------------------------------------------
  const ilvl = item.itemLevel
  const craftable = !item.corrupted && !item.mirrored && item.rarity !== 'Unique'
  let score: number
  if (item.rarity === 'Unique') {
    // We can't price uniques from mods alone; use roll quality as the signal.
    const rqs = allMods.map((m) => m.rollQuality).filter((x): x is number => x !== undefined)
    const avg = rqs.length ? rqs.reduce((a, b) => a + b, 0) / rqs.length : 50
    score = 35 + avg * 0.3
  } else {
    // 6 mods of effective value 8 ≈ 100.
    score = (affixes.reduce((s, a) => s + a.eff, 0) / 48) * 100
    if (arch) score += Math.min(10, 4 * (arch.support - 1)) // synergy bonus for a coherent item
    if (item.rarity === 'Rare') score -= filler.length * 4 // filler is a wasted slot on rares
    if (craftable && ilvl !== undefined) score += ilvl >= 81 ? 6 : ilvl >= 75 ? 3 : 0
    if (item.rarity === 'Normal' && ilvl !== undefined) score = Math.max(score, ilvl >= 81 ? 25 : ilvl >= 75 ? 15 : 3)
  }
  score += clamp((item.quality ?? 0) / 20, 0, 1) * 3
  score = Math.round(clamp(score, 0, 100))

  // ---- warnings ----------------------------------------------------------
  if (item.unparsed.length)
    warnings.push(`${item.unparsed.length} line${item.unparsed.length > 1 ? 's' : ''} couldn't be read — check the mods list against the item in game.`)
  if (item.unparsed.length >= 3 || /[|¦{}\\~]{2,}|\?\?/.test(item.rawText))
    warnings.push('The screenshot text looks noisy (OCR uncertainty). A clearer or larger screenshot, or Ctrl+C item text, will give better advice.')
  if (unknown.length) warnings.push(`${unknown.length} mod${unknown.length > 1 ? 's' : ''} not recognised — slot counts treat them conservatively.`)
  if (ilvl === undefined && item.rarity !== 'Unique') warnings.push('Item level not found — top-tier mod availability is a guess.')
  else if (ilvl !== undefined && ilvl < 75 && craftable) warnings.push(`Item level ${ilvl} is below 75, so the best mod tiers can't roll on it.`)
  if (item.unidentified) warnings.push('Item is unidentified — identify it first; the advice below is only about the base.')
  if (item.mirrored) warnings.push('Mirrored items cannot be modified.')
  if (item.rarity === 'Unknown') warnings.push("Couldn't detect rarity — advice may be off.")

  // ---- 5. Steps & verdict per rarity --------------------------------------
  let verdict: Verdict = 'vendor'
  const goodBase = (ilvl ?? 0) >= 75
  const hasFracture = affixes.some((a) => a.mod.fractured)
  const avgGoodRoll = (() => {
    const r = good.map((a) => a.rollQuality).filter((x): x is number => x !== undefined)
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : undefined
  })()

  if (item.unidentified) {
    steps.push(step(undefined, 'Identify the item', (n) => n, 'Mods are hidden until identified; re-run the analysis afterwards.', 'none'))
  }

  if (item.mirrored) {
    verdict = score >= 60 ? 'premium' : 'sell-as-is'
  } else if (item.rarity === 'Unique') {
    verdict = 'sell-as-is'
    if (!item.corrupted) {
      if (avgGoodRoll !== undefined && avgGoodRoll < 60)
        steps.push(step('divine-orb', 'Divine Orb', (n) => `Reroll values with a ${n}`,
          'Rolls look below average; a Divine rerolls all numeric values and can noticeably raise the price.', 'low'))
      else
        steps.push(step('divine-orb', 'Divine Orb', (n) => `Consider a ${n} only if rolls are low`,
          'Compare your rolls with trade listings; Divine is only worth it on valuable uniques with poor rolls.', 'low'))
      steps.push(step('vaal-orb', 'Vaal Orb', (n) => `Avoid ${n} unless you're gambling`,
        'Corrupting is unpredictable (can add an enchant or socket, reroll values, or do nothing) and locks the item forever. Sell the uncorrupted version unless you want the gamble.', 'high'))
    } else {
      steps.push(step(undefined, 'No crafting possible', (n) => n, 'Corrupted uniques cannot be modified — price-check and sell or use it.', 'none'))
    }
  } else if (item.corrupted) {
    verdict = score >= 70 ? 'premium' : score >= 40 ? 'sell-as-is' : 'vendor'
    steps.push(step(undefined, 'No crafting possible', (n) => n,
      'Corrupted items cannot be modified with currency. Judge it as-is: list it if the mods are good, otherwise vendor.', 'none'))
  } else if (item.rarity === 'Normal' || (item.rarity === 'Unknown' && affixes.length === 0)) {
    // ---- Normal ----
    if (goodBase) {
      verdict = 'craft'
      const greaterT = (ilvl ?? 0) >= 55
      const [essId, essName] = essenceFor(item, arch)
      steps.push(step(greaterT ? 'greater-orb-of-transmutation' : 'orb-of-transmutation',
        greaterT ? 'Greater Orb of Transmutation' : 'Orb of Transmutation', (n) => `Make it magic with a ${n}`,
        `High item level (${ilvl}) means top tiers are possible${greaterT ? '; the Greater version skips weak low-level mods' : ''}.`, 'low'))
      steps.push(step('orb-of-augmentation', 'Orb of Augmentation', (n) => `Fill the other slot with an ${n}`,
        'Cheap way to see a second mod before committing a Regal.', 'low'))
      steps.push(step(essId, essName, (n) => `Alternative: upgrade with ${n} (after transmuting)`,
        'An essence turns a magic item rare with a guaranteed mod — the most controlled start for this base.', 'low'))
      steps.push(step('orb-of-alchemy', 'Orb of Alchemy', (n) => `Or gamble straight to rare with an ${n}`,
        'Fast but fully random — best when you have spare Alchemy orbs.', 'medium'))
    } else {
      verdict = 'vendor'
      steps.push(step(undefined, 'Vendor it', (n) => n,
        ilvl !== undefined ? `Item level ${ilvl} is too low to roll the mods buyers want.` : 'Plain white items are rarely worth listing.', 'none'))
    }
    if (canHaveSockets(item.itemClass) && goodBase && (item.sockets ?? 0) === 0)
      steps.push(step('artificers-orb', "Artificer's Orb", (n) => `Add a rune socket with an ${n}`,
        'Sockets add value for buyers who want to slot runes/soul cores.', 'none', 1))
  } else if (item.rarity === 'Magic') {
    // ---- Magic ----
    const rareGroups = presentGroups
    if (good.length >= 2) {
      verdict = 'craft'
      const greaterR = (ilvl ?? 0) >= 75
      steps.push(step(greaterR ? 'greater-regal-orb' : 'regal-orb', greaterR ? 'Greater Regal Orb' : 'Regal Orb',
        (n) => `Upgrade to rare with a ${n}`,
        'Two good mods is a great start — make it rare to keep them and add a third.', 'low',
        hitChance(item, ['prefix', 'suffix'], rareGroups, greaterR ? 35 : 0)))
      steps.push(step('exalted-orb', 'Exalted Orb', (n) => `Then add mods with ${n}s`,
        'Each Exalt adds a random mod; stop once you hit a valuable one and price-check.', 'medium',
        hitChance(item, ['prefix', 'suffix'], rareGroups)))
    } else if (good.length === 1 && open > 0) {
      verdict = 'craft'
      steps.push(step('orb-of-augmentation', 'Orb of Augmentation', (n) => `Add a second mod with an ${n}`,
        `The ${good[0].side} is good and the ${openSides.join('/')} slot is empty — an Aug is nearly free.`, 'low',
        hitChance(item, openSides, rareGroups)))
      steps.push(step('regal-orb', 'Regal Orb', (n) => `If the Aug hits, ${n} it`, 'Lock in two good mods as a rare and keep building.', 'low'))
    } else if (good.length === 1) {
      verdict = goodBase ? 'craft' : 'sell-as-is'
      const [essId, essName] = essenceFor(item, arch)
      steps.push(step('regal-orb', 'Regal Orb', (n) => `${n} anyway`,
        'One good mod plus filler: the filler stays, but a Regal + Exalts can still produce a sellable rare.', 'medium',
        hitChance(item, ['prefix', 'suffix'], rareGroups)))
      steps.push(step(essId, essName, (n) => `Or upgrade with ${n}`, 'Guarantees one more useful mod when going rare.', 'low'))
    } else {
      verdict = 'vendor'
      steps.push(step(undefined, 'Vendor it', (n) => n, 'No mod worth keeping and magic items have no cheap reroll.', 'none'))
      if (goodBase) {
        const [essId, essName] = essenceFor(item, arch)
        steps.push(step(essId, essName, (n) => `Or use it as an ${n} base`,
          'High item level: if you have spare essences, upgrading still gives a guaranteed mod.', 'medium'))
      }
    }
  } else if (item.rarity === 'Rare' || item.rarity === 'Unknown') {
    // ---- Rare ----
    const removable = (list: Assessed[]) => list.filter((a) => !a.mod.fractured)
    const badRemovable = removable(filler)

    // Fracture first-look: lots of excellent mods → lock one in before risky crafts.
    if (great.length >= 4 || (great.length >= 3 && good.length >= 4 && open > 0)) {
      if (!hasFracture && affixes.length >= 4) {
        steps.push(step('fracturing-orb', 'Fracturing Orb', (n) => `Consider a ${n} to lock a mod`,
          'With this many strong mods, fracturing makes one permanent so further Chaos/Annul crafting is safer. It picks a random mod — chance shown is landing on an excellent one.',
          'medium', great.length / affixes.length))
      }
    }

    if (open > 0 && good.length >= 1) {
      verdict = score >= 80 ? 'premium' : 'craft'
      // Choose a side via omen if both are open and one pool is clearly better.
      const pChance = openP ? hitChance(item, ['prefix'], presentGroups) : undefined
      const sChance = openS ? hitChance(item, ['suffix'], presentGroups) : undefined
      const anyChance = hitChance(item, openSides, presentGroups)
      let omen: [string, string, 'prefix' | 'suffix'] | undefined
      if (openP && openS && pChance !== undefined && sChance !== undefined && Math.abs(pChance - sChance) >= 0.05)
        omen = pChance > sChance
          ? ['omen-of-sinistral-exaltation', 'Omen of Sinistral Exaltation', 'prefix']
          : ['omen-of-dextral-exaltation', 'Omen of Dextral Exaltation', 'suffix']

      const strong = good.length >= 3
      const exId = strong && (ilvl ?? 0) >= 75 ? (score >= 70 ? 'perfect-exalted-orb' : 'greater-exalted-orb') : 'exalted-orb'
      const exName = exId === 'perfect-exalted-orb' ? 'Perfect Exalted Orb' : exId === 'greater-exalted-orb' ? 'Greater Exalted Orb' : 'Exalted Orb'
      const minLvl = exId === 'perfect-exalted-orb' ? 50 : exId === 'greater-exalted-orb' ? 35 : 0
      const chance = omen ? (omen[2] === 'prefix' ? pChance : sChance) : anyChance
      const chanceT = hitChance(item, omen ? [omen[2]] : openSides, presentGroups, minLvl) ?? chance

      if (omen) {
        steps.push(step(omen[0], omen[1], (n) => `Use an ${n} first`,
          `Forces the next Exalt onto a ${omen[2]} — that pool has the better hit rate for this item.`, 'none'))
      }
      const evNote = strong
        ? ` This is a gamble on an already good item: roughly ${chanceT !== undefined ? pct(chanceT) : 'a modest share'} of outcomes add value, the rest add filler that lowers the ceiling. If the current price is already good, selling as-is is the safe EV play.`
        : ' Low risk: the item is cheap now, so any good hit is pure upside.'
      steps.push(step(exId, exName, (n) => `Add a mod with ${n === 'Exalted Orb' ? 'an' : 'a'} ${n}`,
        `${open} open slot${open > 1 ? 's' : ''} (${openP}P/${openS}S).${evNote}`, strong ? 'medium' : 'low', chanceT))

      if (badRemovable.length) {
        steps.push(step('omen-of-whittling', 'Omen of Whittling', (n) => `Later: ${n} + Chaos Orb to replace filler`,
          'Whittling makes the Chaos Orb remove the lowest-level mod — usually your filler.', 'medium'))
      }
    } else if (badRemovable.length && good.length >= 2) {
      // Full (or no good room) but a bad mod is blocking a better item.
      // Already-strong items stay 'premium': the fix is optional upside.
      verdict = score >= 80 ? 'premium' : 'craft'
      const lowest = Math.min(...affixes.filter((a) => !a.mod.fractured && a.modLevel !== undefined).map((a) => a.modLevel!))
      const lowestMods = affixes.filter((a) => !a.mod.fractured && a.modLevel === lowest)
      const whittleHitsBad = lowestMods.length > 0 && lowestMods.every((a) => a.rating === 'filler' || a.rating === 'ok')
      const nMods = removable(affixes).length
      if (whittleHitsBad) {
        steps.push(step('omen-of-whittling', 'Omen of Whittling', (n) => `Use an ${n}`,
          'Your weakest mod is also the lowest level, so Whittling will make the Chaos Orb remove exactly it.', 'none'))
        steps.push(step('chaos-orb', 'Chaos Orb', (n) => `Then a ${n}`,
          'Removes that weak mod and adds a random one — chance shown is the new mod being desirable.', 'medium',
          hitChance(item, ['prefix', 'suffix'], presentGroups)))
      } else {
        steps.push(step('chaos-orb', 'Chaos Orb', (n) => `${n} (risky)`,
          `Removes a random mod: only ${badRemovable.length} of ${nMods} are filler, so it may hit a good one.`, 'high', badRemovable.length / nMods))
      }
      // Side-targeted annul.
      const badSide = badRemovable[0].side
      if (badSide !== 'unknown') {
        const sideMods = removable(affixes).filter((a) => a.side === badSide)
        const sideBad = sideMods.filter((a) => a.rating === 'filler').length
        const [oid, oname] = badSide === 'prefix'
          ? ['omen-of-sinistral-annulment', 'Omen of Sinistral Annulment']
          : ['omen-of-dextral-annulment', 'Omen of Dextral Annulment']
        steps.push(step('orb-of-annulment', 'Orb of Annulment', (n) => `Alternative: ${oname} + ${n}`,
          `${getCurrency(oid)?.name ?? oname} restricts removal to ${badSide}es, raising the odds of hitting the filler; then Exalt the open slot. Can still remove a good mod.`,
          'high', sideMods.length ? sideBad / sideMods.length : undefined))
      }
    } else if (open === 0 && good.length >= 3 && avgGoodRoll !== undefined && avgGoodRoll < 50 && filler.length === 0) {
      verdict = 'craft'
      steps.push(step('divine-orb', 'Divine Orb', (n) => `Reroll values with a ${n}`,
        `All mods are wanted but rolls are low (avg ${Math.round(avgGoodRoll)}% of range). A Divine rerolls numbers only — no risk to the mods.`, 'low'))
    } else if (open === 0) {
      verdict = score >= 70 ? 'premium' : score >= 35 ? 'sell-as-is' : 'vendor'
      steps.push(step(undefined, verdict === 'vendor' ? 'Vendor it' : 'Sell as-is', (n) => n,
        verdict === 'premium' ? 'Full item with strong mods — crafting further can only lose value. List it.'
          : verdict === 'sell-as-is' ? 'All slots are used and the mods are middling; list it cheaply rather than spending currency.'
            : 'Full of weak mods; not worth the currency to fix.', 'none'))
    } else {
      // Open slots but nothing good yet.
      verdict = goodBase ? 'sell-as-is' : 'vendor'
      if (goodBase) {
        steps.push(step('exalted-orb', 'Exalted Orb', (n) => `Optional: one cheap ${n} gamble`,
          'Nothing valuable yet but the base has high item level; only worth it if Exalts are cheap for you.', 'medium',
          hitChance(item, openSides, presentGroups)))
      }
      steps.push(step(undefined, 'Vendor it', (n) => n, 'No mods buyers want right now.', 'none'))
    }

    // Unconditional low-risk polish for crafting/selling rares.
    if (verdict !== 'vendor' && avgGoodRoll !== undefined && avgGoodRoll < 40 && !steps.some((s) => s.currency === 'divine-orb') && good.length >= 3)
      steps.push(step('divine-orb', 'Divine Orb', (n) => `Finish with a ${n}`, 'Good mods with low rolls — a Divine at the end can raise the price.', 'low'))
  }

  // Quality & sockets polish for anything we'd sell or craft.
  if (craftable && verdict !== 'vendor' && (item.quality ?? 0) < 20) {
    const q = qualityCurrency(item.itemClass)
    if (q) steps.push(step(q[0], q[1], (n) => `Top up quality with ${n}`, 'Cheap and raises the base stats buyers filter on.', 'none', 1))
  }
  if (craftable && item.rarity !== 'Normal' && verdict !== 'vendor' && canHaveSockets(item.itemClass) && (item.sockets ?? 0) === 0)
    steps.push(step('artificers-orb', "Artificer's Orb", (n) => `Add a socket with an ${n}`, 'An empty rune socket is a small value add.', 'none', 1))
  if (craftable && item.rarity === 'Rare' && verdict === 'premium' && !hasFracture)
    steps.push(step('vaal-orb', 'Vaal Orb', (n) => `Don't use a ${n}`, 'Corrupting a premium item risks its value; buyers prefer it uncorrupted so they can keep crafting.', 'high'))

  // ---- 6. Target mods ----------------------------------------------------
  const targetMods: Analysis['targetMods'] = []
  if (craftable) {
    // Normal/magic items are judged by what they can become as a rare.
    const sides: ('prefix' | 'suffix')[] =
      item.rarity === 'Rare' ? openSides : (['prefix', 'suffix'] as const).filter((s) =>
        s === 'prefix' ? slots.usedP < 3 : slots.usedS < 3)
    const archTags = arch?.tags ?? []
    const cands = sides.flatMap((s) => poolFor(item, s, presentGroups))
    const scored = cands
      .map((d) => ({ d, k: d.value + (archTags.length && hasTag(d.tags, ...archTags) ? 2 : 0) }))
      .sort((a, b) => b.k - a.k || b.d.value - a.d.value || a.d.id.localeCompare(b.d.id))
    const seen = new Set<string>()
    for (const { d } of scored) {
      if (seen.has(d.group) || d.value < 4) continue
      seen.add(d.group)
      const best = d.tiers.find((t) => t.ilvl <= (ilvl ?? 100))
      const fits = archTags.length && hasTag(d.tags, ...archTags) ? ` Fits the ${arch!.name} build.` : ''
      targetMods.push({
        def: d,
        reason: `${d.value >= 8 ? 'Top-demand' : d.value >= 6 ? 'Valuable' : 'Useful'} ${d.kind}${best ? `; best tier at this ilvl: T${best.tier}` : ''}.${fits}`,
      })
      if (targetMods.length >= 6) break
    }
  }

  // ---- 7. Trade tips -----------------------------------------------------
  const resTotal = affixes.reduce((sum, a) => {
    if (!/resistance/i.test(a.mod.text) || /chaos/i.test(a.mod.text)) return sum
    const v = a.mod.values[0] ?? 0
    return sum + (/all elemental/i.test(a.mod.text) ? v * 3 : v)
  }, 0)
  if (resTotal >= 30) tradeTips.push(`Search trade with pseudo "+% total Elemental Resistance" ≥ ${Math.floor(resTotal * 0.85)}.`)
  const lifeMod = affixes.find((a) => /maximum life/i.test(a.mod.text))
  if (lifeMod?.mod.values[0]) tradeTips.push(`Add pseudo "+# total maximum Life" ≥ ${Math.floor(lifeMod.mod.values[0] * 0.85)}.`)
  const topForSearch = [...affixes].filter((a) => a.def && a.mod.values[0] !== undefined).sort((a, b) => b.eff - a.eff).slice(0, 3)
  if (topForSearch.length && item.rarity !== 'Normal')
    tradeTips.push(`Price check: filter by ${topForSearch.map((a) => `"${a.def!.template}" ≥ ${Math.floor(a.mod.values[0] * 0.8)}`).join(', ')} (80% of your values) and compare.`)
  if (item.rarity === 'Unique') tradeTips.push(`Search the unique by name${item.name ? ` ("${item.name}")` : ''} and compare roll values; corrupted and uncorrupted price very differently.`)
  if ((item.rarity === 'Normal' || item.rarity === 'Magic') && goodBase && item.baseType)
    tradeTips.push(`Crafting bases sell too: search "${item.baseType}" with item level ≥ ${ilvl} to see base prices.`)
  if (hasFracture) tradeTips.push('Enable the fractured-mod filter — fractured bases with a good mod are sought by crafters.')
  if (verdict !== 'vendor')
    tradeTips.push(score > 85 ? 'List in Divine Orbs — this is a high-end item.' : score >= 50 ? 'List in Exalted Orbs; if similar items sell for 100+ Exalts, price in Divines.' : 'List in Exalted Orbs at a low price for a quick sale.')

  // ---- 8. Summary --------------------------------------------------------
  const archTxt = arch ? ` ${arch.name} item` : ' item'
  const goodTxt = good.length ? `${good.length} good mod${good.length > 1 ? 's' : ''}` : 'no standout mods'
  const firstStep = steps.find((s) => s.currency)?.title
  let summary: string
  switch (verdict) {
    case 'premium':
      summary = `Strong${archTxt} with ${goodTxt} — this one is worth real currency. ${steps.some((s) => s.risk === 'medium' || s.risk === 'high') && open ? 'You can push it further, but selling as-is is already a good outcome.' : 'Price-check carefully and list it.'}`
      break
    case 'craft':
      summary = `Promising${archTxt} with ${goodTxt}${open ? ` and ${open} open slot${open > 1 ? 's' : ''}` : ''}. ${firstStep ? `Next move: ${firstStep.charAt(0).toLowerCase()}${firstStep.slice(1)}.` : 'A little crafting should add value.'}`
      break
    case 'sell-as-is':
      summary = `Decent${archTxt} with ${goodTxt}, but crafting further probably won't pay off. List it at a fair price.`
      break
    default:
      summary = `Not much here — ${goodTxt}. Vendor it and keep mapping.`
  }

  const mods: ModAssessment[] = allMods.map(({ mod, def, rollQuality, rating, comment }) => {
    const m: ModAssessment = { mod, rating, comment }
    if (def) m.def = def
    if (rollQuality !== undefined) m.rollQuality = rollQuality
    return m
  })

  return {
    item, score, verdict, summary, archetype: arch?.name,
    openPrefixes: openP, openSuffixes: openS,
    mods, steps, targetMods, tradeTips, warnings,
  }
}
