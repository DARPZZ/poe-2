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
  Analysis, CraftStep, ItemClass, ModAssessment, ModDef, ModKind, ParsedItem, ParsedMod, ShoppingItem, StepEffect, Verdict,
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

type Branch = NonNullable<CraftStep['branch']>

/** Default branch from the title wording ("Alternative…", "Optional…", "Don't…"). Call sites may override. */
function branchOf(title: string): Branch {
  if (/^(alternative|or\b)/i.test(title)) return 'alternative'
  if (/^(optional|later|consider)/i.test(title)) return 'optional'
  if (/^(avoid|don't|do not)/i.test(title)) return 'avoid'
  return 'main'
}

/**
 * Build a step with the currency name resolved. `effect` (required) says what the step does to
 * the item, for value projection; `branch` defaults to what the title implies.
 */
function step(
  currency: string | undefined,
  fallbackName: string,
  title: (name: string) => string,
  why: string,
  risk: CraftStep['risk'],
  effect: StepEffect,
  successChance?: number,
  branch?: Branch,
): CraftStep {
  const name = currency ? cname(currency, fallbackName) : fallbackName
  const t = title(name)
  const s: CraftStep = { title: t, why, risk }
  if (currency) s.currency = currency
  if (successChance !== undefined && Number.isFinite(successChance)) s.successChance = round(clamp(successChance, 0, 1))
  s.effect = effect
  s.branch = branch ?? branchOf(t)
  return s
}

// StepEffect builders. The kebab-case kinds are written as `template` literals on purpose:
// data.test.ts treats every quoted kebab-case literal in this file as a currency id.
type EffectOf<K extends StepEffect['kind']> = Extract<StepEffect, { kind: K }>
const addMod = (o: Omit<EffectOf<`add-mod`>, 'kind'> = {}): StepEffect => ({ kind: `add-mod`, count: 1, ...o })
const guaranteedMod = (o: Omit<EffectOf<`guaranteed-mod`>, 'kind'>): StepEffect => ({ kind: `guaranteed-mod`, ...o })
const removeMod = (o: Omit<EffectOf<`remove-mod`>, 'kind'>): StepEffect => ({ kind: `remove-mod`, ...o })
const replaceMod = (target: EffectOf<`replace-mod`>['target']): StepEffect => ({ kind: `replace-mod`, target })
const REROLL_VALUES: StepEffect = { kind: `reroll-values` }
const NONE: StepEffect = { kind: 'none' }
const MODIFIER: StepEffect = { kind: 'modifier' }

const WEAPON_CLASSES: ItemClass[] = [
  'One Hand Mace', 'Two Hand Mace', 'Spear', 'Quarterstaff', 'Bow', 'Crossbow', 'Claw', 'Dagger',
  'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'Flail',
]
const CASTER_CLASSES: ItemClass[] = ['Wand', 'Staff', 'Sceptre', 'Focus']
const ARMOUR_CLASSES: ItemClass[] = ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield']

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

/**
 * Essences (Magic -> Rare with one guaranteed mod). `match` is tested against ModDef.template
 * so we only suggest an essence whose mod can actually roll on the item's class.
 * Ids must exist in data/currency.ts. Order is the tie-break (earlier wins).
 */
interface EssenceSpec { id: string; name: string; match: RegExp }
const ESSENCES: EssenceSpec[] = [
  { id: 'essence-of-abrasion', name: 'Essence of Abrasion', match: /^Adds # to # Physical Damage/i },
  { id: 'essence-of-the-body', name: 'Essence of the Body', match: /^\+# to maximum Life$/i },
  { id: 'essence-of-sorcery', name: 'Essence of Sorcery', match: /^#% increased Spell Damage/i },
  { id: 'essence-of-command', name: 'Essence of Command', match: /^Allies in your Presence deal #% increased Damage$/i },
  { id: 'essence-of-haste', name: 'Essence of Haste', match: /^#% increased Attack Speed$/i },
  { id: 'essence-of-alacrity', name: 'Essence of Alacrity', match: /^#% increased Cast Speed$/i },
  { id: 'essence-of-enhancement', name: 'Essence of Enhancement', match: /^#% increased (Armour|Evasion|Energy Shield)/i },
  { id: 'essence-of-seeking', name: 'Essence of Seeking', match: /^#% increased Critical Hit Chance/i },
  { id: 'essence-of-insulation', name: 'Essence of Insulation', match: /^\+#% to Fire Resistance$/i },
  { id: 'essence-of-thawing', name: 'Essence of Thawing', match: /^\+#% to Cold Resistance$/i },
  { id: 'essence-of-grounding', name: 'Essence of Grounding', match: /^\+#% to Lightning Resistance$/i },
  { id: 'essence-of-ruin', name: 'Essence of Ruin', match: /^\+#% to Chaos Resistance$/i },
  { id: 'essence-of-flames', name: 'Essence of Flames', match: /^Adds # to # Fire Damage/i },
  { id: 'essence-of-ice', name: 'Essence of Ice', match: /^Adds # to # Cold Damage/i },
  { id: 'essence-of-electricity', name: 'Essence of Electricity', match: /^Adds # to # Lightning Damage/i },
  { id: 'essence-of-the-mind', name: 'Essence of the Mind', match: /^\+# to maximum Mana$/i },
  { id: 'essence-of-the-infinite', name: 'Essence of the Infinite', match: /^\+# to (Strength|Dexterity|Intelligence|all Attributes)$/i },
  { id: 'essence-of-opulence', name: 'Essence of Opulence', match: /Rarity of Items found/i },
  { id: 'essence-of-battle', name: 'Essence of Battle', match: /^\+# to Accuracy Rating$/i },
]

interface EssencePick { id: string; name: string; gives: string; reason: string; /** ModDef.group of the guaranteed mod. */ group: string }

/** Tags too generic to say two mods "belong together". */
const GENERIC_TAGS = new Set(['defence', 'utility', 'attack', 'caster', 'elemental', 'regen'])

/**
 * Pick the essence whose guaranteed mod is worth the most on this item:
 * it must roll on the item class, not duplicate a present mod group, and it is
 * boosted when it fits the archetype or shares tags with the good mods already there.
 */
function essenceFor(item: ParsedItem, arch: Archetype | undefined, presentGroups: Set<string>, good: Assessed[]): EssencePick | undefined {
  const pool = modsForClass(item.itemClass)
  const archTags = arch?.tags ?? []
  const goodTags = [...new Set(good.flatMap((a) => a.def?.tags ?? []))].filter((t) => !GENERIC_TAGS.has(t))
  let best: (EssencePick & { score: number }) | undefined
  for (const e of ESSENCES) {
    const defs = pool.filter((d) => e.match.test(d.template) && !presentGroups.has(d.group))
    if (!defs.length) continue
    const d = defs.reduce((a, b) => (b.value > a.value ? b : a))
    const fitsArch = archTags.length > 0 && hasTag(d.tags, ...archTags)
    const fitsMods = !fitsArch && goodTags.length > 0 && hasTag(d.tags, ...goodTags)
    const score = d.value + (fitsArch ? 3 : fitsMods ? 1.5 : 0)
    if (best && score <= best.score) continue
    const cls = item.itemClass === 'Unknown' ? 'this item' : `a ${item.itemClass}`
    const reason = fitsArch
      ? `it fits the ${arch!.name} direction`
      : fitsMods
        ? 'it pairs with the good mods already on it'
        : `it is the most valuable guaranteed mod ${cls} can roll that it doesn't already have`
    best = { id: e.id, name: e.name, gives: d.template, reason, group: d.group, score }
  }
  if (!best) return undefined
  const { score: _score, ...pick } = best
  return pick
}

/** Quality added per use of a quality currency, by rarity (PoE 2: 5 / 2 / 1). */
function qualityPerUse(item: ParsedItem): number {
  return item.rarity === 'Normal' ? 5 : item.rarity === 'Magic' ? 2 : 1
}

/** What a step needs bought; `false` = the step names a currency you should NOT use. */
interface Buy { currency?: string; count?: number; optional?: boolean; why?: string }

/** Short default "why" for the shopping list: first sentence/clause of the step's why. */
function shortWhy(s: CraftStep): string {
  const first = s.why.split(/(?<=\.)\s|\s—\s|;\s/)[0].trim()
  return first.length > 90 ? `${first.slice(0, 87).trimEnd()}...` : first
}

/** Steps whose title marks them as a side branch: their currency is optional. */
const OPTIONAL_TITLE = /^(alternative|or\b|optional|later|consider)/i

/** Merge buys by currency id, in order of first use. Required wins over optional; counts add up. */
function buildShoppingList(buys: Required<Pick<Buy, 'currency' | 'count' | 'optional' | 'why'>>[]): ShoppingItem[] {
  const out: ShoppingItem[] = []
  for (const b of buys) {
    if (b.count <= 0) continue
    const prev = out.find((x) => x.currency === b.currency)
    if (prev) {
      prev.count += b.count
      if (!b.optional && prev.optional) {
        delete prev.optional
        prev.why = b.why
      }
      continue
    }
    const item: ShoppingItem = { currency: b.currency, count: b.count, why: b.why }
    if (b.optional) item.optional = true
    out.push(item)
  }
  return out
}

const canHaveSockets = (cls: ItemClass) => WEAPON_CLASSES.includes(cls) || ARMOUR_CLASSES.includes(cls) || CASTER_CLASSES.includes(cls)

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/** Effects that finish an item (or modify the next step) rather than being the craft itself. */
const FINISH_KINDS = new Set<StepEffect['kind']>(['quality', 'socket', 'modifier', 'none'])

/** The first main-line crafting step: what the user should actually do next. */
function primaryStep(steps: CraftStep[]): { step: CraftStep; omen?: CraftStep } | undefined {
  const i = steps.findIndex((s) => (s.branch ?? 'main') === 'main' && s.currency && !FINISH_KINDS.has(s.effect?.kind ?? 'none'))
  if (i < 0) return undefined
  const prev = steps[i - 1]
  return { step: steps[i], omen: prev?.effect?.kind === 'modifier' && prev.currency && (prev.branch ?? 'main') === 'main' ? prev : undefined }
}

/** "Next step: …" sentence for a craft summary, built from the plan so it always matches the steps. */
function nextMove(steps: CraftStep[]): string {
  const p = primaryStep(steps)
  if (!p) return 'A little crafting should add value.'
  const t = p.step.title
  const omen = p.omen?.currency ? ` (with an ${cname(p.omen.currency, 'omen')})` : ''
  return `Next step: ${t.charAt(0).toLowerCase()}${t.slice(1)}${omen}.`
}

export function analyzeItem(item: ParsedItem): Analysis {
  const warnings: string[] = []
  const steps: CraftStep[] = []
  const tradeTips: string[] = []
  const buys: Required<Pick<Buy, 'currency' | 'count' | 'optional' | 'why'>>[] = []

  /**
   * Push a step and record what to buy for it. By default a step with a currency needs one of it
   * (optional if the title marks a side branch). Pass `false` for "don't use X" steps, or a list
   * of buys to set counts or add currencies used alongside (e.g. the Chaos Orb after a Whittling omen).
   */
  const add = (s: CraftStep, buy?: Buy | Buy[] | false) => {
    steps.push(s)
    if (buy === false) return
    const list = buy === undefined ? [{}] : Array.isArray(buy) ? buy : [buy]
    for (const b of list) {
      const currency = b.currency ?? s.currency
      if (!currency) continue
      buys.push({
        currency,
        count: b.count ?? 1,
        optional: b.optional ?? OPTIONAL_TITLE.test(s.title),
        why: b.why ?? shortWhy(s),
      })
    }
  }

  // Non-equipment: nothing to craft here.
  if (item.rarity === 'Currency' || item.rarity === 'Gem') {
    return {
      item, score: 0, verdict: 'sell-as-is', openPrefixes: 0, openSuffixes: 0, mods: [], steps: [], shoppingList: [], targetMods: [],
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
  // Unidentified: the mods are hidden, so we can't claim any slot is open.
  const { openP, openS } = item.unidentified ? { openP: 0, openS: 0 } : slots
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
  if (item.corrupted) warnings.push('Corrupted items cannot be modified with currency.')
  if (item.rarity === 'Unknown') warnings.push("Couldn't detect rarity — advice may be off.")

  // ---- 5. Steps & verdict per rarity --------------------------------------
  let verdict: Verdict = 'vendor'
  const goodBase = (ilvl ?? 0) >= 75
  const hasFracture = affixes.some((a) => a.mod.fractured)
  const avgGoodRoll = (() => {
    const r = good.map((a) => a.rollQuality).filter((x): x is number => x !== undefined)
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : undefined
  })()


  // Essence choice is shared by the Normal and Magic branches.
  // Every essence step here upgrades a magic item (or the magic item a Transmute just made) to rare.
  const essenceStep = (title: (n: string) => string, extra: string, risk: CraftStep['risk'], buy?: Buy) => {
    const ess = essenceFor(item, arch, presentGroups, good)
    if (!ess) return
    add(step(ess.id, ess.name, title,
      `Guarantees "${ess.gives}" — ${ess.reason}. ${extra}`, risk,
      guaranteedMod({ modGroup: ess.group, toRarity: 'Rare' })),
    { why: `Guarantees "${ess.gives}" when going rare`, ...buy })
  }

  if (item.unidentified) {
    // Mods are hidden: any currency that adds/removes/rerolls mods would be a blind gamble.
    verdict = 'sell-as-is'
    add(step(undefined, 'Identify the item', (n) => n,
      'Mods are hidden until identified; re-run the analysis afterwards before spending any currency on it.', 'none',
      { kind: 'identify' }))
  } else if (item.mirrored) {
    verdict = score >= 60 ? 'premium' : 'sell-as-is'
  } else if (item.rarity === 'Unique') {
    verdict = 'sell-as-is'
    if (!item.corrupted) {
      if (avgGoodRoll !== undefined && avgGoodRoll < 60)
        add(step('divine-orb', 'Divine Orb', (n) => `Reroll values with a ${n}`,
          'Rolls look below average; a Divine rerolls all numeric values and can noticeably raise the price.', 'low',
          REROLL_VALUES),
        { why: 'Reroll the low values' })
      else
        add(step('divine-orb', 'Divine Orb', (n) => `Consider a ${n} only if rolls are low`,
          'Compare your rolls with trade listings; Divine is only worth it on valuable uniques with poor rolls.', 'low',
          REROLL_VALUES, undefined, 'optional'),
        { why: 'Only if the rolls are below what trade listings show' })
      add(step('vaal-orb', 'Vaal Orb', (n) => `Avoid ${n} unless you're gambling`,
        'Corrupting is unpredictable (can add an enchant or socket, reroll values, or do nothing) and locks the item forever. Sell the uncorrupted version unless you want the gamble.', 'high',
        { kind: 'corrupt' }, undefined, 'avoid'),
      false)
    } else {
      add(step(undefined, 'No crafting possible', (n) => n, 'Corrupted uniques cannot be modified — price-check and sell or use it.', 'none', NONE))
    }
  } else if (item.corrupted) {
    verdict = score >= 70 ? 'premium' : score >= 40 ? 'sell-as-is' : 'vendor'
    add(step(undefined, 'No crafting possible', (n) => n,
      'Corrupted items cannot be modified with currency. Judge it as-is: list it if the mods are good, otherwise vendor.', 'none', NONE))
  } else if (item.rarity === 'Normal' || (item.rarity === 'Unknown' && affixes.length === 0)) {
    // ---- Normal ----
    if (goodBase) {
      verdict = 'craft'
      const greaterT = (ilvl ?? 0) >= 55
      add(step(greaterT ? 'greater-orb-of-transmutation' : 'orb-of-transmutation',
        greaterT ? 'Greater Orb of Transmutation' : 'Orb of Transmutation', (n) => `Make it magic with a ${n}`,
        `High item level (${ilvl}) means top tiers are possible${greaterT ? '; the Greater version skips weak low-level mods' : ''}.`, 'low',
        addMod({ toRarity: 'Magic', ...(greaterT ? { minTierBonus: true } : {}) })),
      { why: 'Normal -> magic with one mod' })
      add(step('orb-of-augmentation', 'Orb of Augmentation', (n) => `Fill the other slot with an ${n}`,
        'Cheap way to see a second mod before committing a Regal.', 'low', addMod()),
      { why: 'Adds the second magic mod' })
      add(step('regal-orb', 'Regal Orb', (n) => `If either mod is good, ${n} it`,
        'Makes it rare with a third mod; then Exalt the open slots (re-run the analysis on the result).', 'low',
        addMod({ toRarity: 'Rare' })),
      { why: 'Magic -> rare, keeps both mods' })
      essenceStep((n) => `Alternative: upgrade with ${n} (instead of Augment + Regal)`,
        'An essence turns the magic item rare with that mod — the most controlled start for this base.', 'low')
      add(step('orb-of-alchemy', 'Orb of Alchemy', (n) => `Or gamble straight to rare with an ${n}`,
        'Fast but fully random — best when you have spare Alchemy orbs.', 'medium',
        addMod({ count: 4, toRarity: 'Rare' }), undefined, 'alternative'),
      { why: 'Fast random rare instead of the steps above' })
    } else {
      verdict = 'vendor'
      add(step(undefined, 'Vendor it', (n) => n,
        ilvl !== undefined ? `Item level ${ilvl} is too low to roll the mods buyers want.` : 'Plain white items are rarely worth listing.', 'none', NONE))
    }
    if (canHaveSockets(item.itemClass) && goodBase && (item.sockets ?? 0) === 0)
      add(step('artificers-orb', "Artificer's Orb", (n) => `Add a rune socket with an ${n}`,
        'Sockets add value for buyers who want to slot runes/soul cores.', 'none', { kind: 'socket' }, 1),
      { why: 'Rune socket — small value add' })
  } else if (item.rarity === 'Magic') {
    // ---- Magic ----
    const rareGroups = presentGroups
    if (good.length >= 2) {
      verdict = 'craft'
      const greaterR = (ilvl ?? 0) >= 75
      add(step(greaterR ? 'greater-regal-orb' : 'regal-orb', greaterR ? 'Greater Regal Orb' : 'Regal Orb',
        (n) => `Upgrade to rare with a ${n}`,
        'Two good mods is a great start — make it rare to keep them and add a third.', 'low',
        addMod({ toRarity: 'Rare', ...(greaterR ? { minTierBonus: true } : {}) }),
        hitChance(item, ['prefix', 'suffix'], rareGroups, greaterR ? 35 : 0)),
      { why: 'Magic -> rare, keeps both good mods' })
      add(step('exalted-orb', 'Exalted Orb', (n) => `Then add mods with ${n}s`,
        'Each Exalt adds a random mod; stop once you hit a valuable one and price-check.', 'medium',
        addMod(),
        hitChance(item, ['prefix', 'suffix'], rareGroups)),
      { count: 3, why: 'One per open slot after the Regal (up to 3)' })
    } else if (good.length === 1 && open > 0) {
      verdict = 'craft'
      add(step('orb-of-augmentation', 'Orb of Augmentation', (n) => `Add a second mod with an ${n}`,
        `The ${good[0].side} is good and the ${openSides.join('/')} slot is empty — an Aug is nearly free.`, 'low',
        addMod(),
        hitChance(item, openSides, rareGroups)),
      { why: `Fills the empty ${openSides.join('/')} slot` })
      add(step('regal-orb', 'Regal Orb', (n) => `If the Aug hits, ${n} it`, 'Lock in two good mods as a rare and keep building.', 'low',
        addMod({ toRarity: 'Rare' })),
        { why: 'Magic -> rare once the Aug hits' })
    } else if (good.length === 1) {
      verdict = goodBase ? 'craft' : 'sell-as-is'
      add(step('regal-orb', 'Regal Orb', (n) => `${n} anyway`,
        'One good mod plus filler: the filler stays, but a Regal + Exalts can still produce a sellable rare.', 'medium',
        addMod({ toRarity: 'Rare' }),
        hitChance(item, ['prefix', 'suffix'], rareGroups)),
      { why: 'Magic -> rare, keeps the good mod' })
      essenceStep((n) => `Or upgrade with ${n} instead of the Regal`,
        'Same upgrade as a Regal, but the new mod is chosen instead of random.', 'low')
    } else {
      verdict = 'vendor'
      add(step(undefined, 'Vendor it', (n) => n, 'No mod worth keeping and magic items have no cheap reroll.', 'none', NONE))
      if (goodBase)
        essenceStep((n) => `Or use it as an ${n} base`,
          'High item level: if you have spare essences, upgrading still gives one guaranteed useful mod.', 'medium')
    }
  } else if (item.rarity === 'Rare' || item.rarity === 'Unknown') {
    // ---- Rare ----
    const removable = (list: Assessed[]) => list.filter((a) => !a.mod.fractured)
    const badRemovable = removable(filler)

    // Fracture first-look: lots of excellent mods → lock one in before risky crafts.
    if (great.length >= 4 || (great.length >= 3 && good.length >= 4 && open > 0)) {
      if (!hasFracture && affixes.length >= 4) {
        add(step('fracturing-orb', 'Fracturing Orb', (n) => `Consider a ${n} to lock a mod`,
          'With this many strong mods, fracturing makes one permanent so further Chaos/Annul crafting is safer. It picks a random mod — chance shown is landing on an excellent one.',
          'medium', { kind: 'fracture' }, great.length / affixes.length),
        { why: 'Locks a random mod before risky crafting' })
      }
    }

    if (open > 0 && good.length >= 1) {
      // An open slot next to good mods is exactly where crafting pays most — always worth trying.
      // Strong items are still 'craft'; the summary flags them as a high-ceiling gamble.
      verdict = 'craft'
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
        const sideOpen = omen[2] === 'prefix' ? openP : openS
        add(step(omen[0], omen[1], (n) => `Use an ${n} with each Exalt`,
          `Forces the Exalt onto a ${omen[2]} — that pool has the better hit rate for this item (${pct(omen[2] === 'prefix' ? pChance! : sChance!)} vs ${pct(omen[2] === 'prefix' ? sChance! : pChance!)}).`, 'none', MODIFIER),
        { count: sideOpen, why: `Forces each Exalt onto a ${omen[2]} (${sideOpen} open)` })
      } else if (openP && openS && open >= 2 && !strong) {
        add(step('omen-of-greater-exaltation', 'Omen of Greater Exaltation', (n) => `Optional: an ${n} on the first Exalt`,
          `Your next Exalt adds two mods at once — a cheap way to fill a low-value item fast. Skip it on items where filler would hurt.`, 'low', MODIFIER),
        { why: 'One Exalt adds two mods' })
      }
      const sideNote = !openP || !openS
        ? ` Only ${openP ? 'prefixes' : 'suffixes'} are open, so the Exalt can only land there — no directional omen needed.`
        : ''
      const evNote = strong
        ? ` This is a gamble on an already good item: roughly ${chanceT !== undefined ? pct(chanceT) : 'a modest share'} of outcomes add value, the rest add filler that lowers the ceiling. If the current price is already good, selling as-is is the safe EV play.`
        : ' Low risk: the item is cheap now, so any good hit is pure upside.'
      add(step(exId, exName, (n) => `Add a mod with ${n === 'Exalted Orb' ? 'an' : 'a'} ${n}`,
        `${open} open slot${open > 1 ? 's' : ''} (${openP}P/${openS}S).${sideNote}${evNote}`, strong ? 'medium' : 'low',
        addMod({
          // A directional omen forces the side; with only one side open the Exalt can only land there anyway.
          ...(omen ? { side: omen[2] } : openSides.length === 1 ? { side: openSides[0] } : {}),
          ...(exId !== 'exalted-orb' ? { minTierBonus: true } : {}),
        }),
        chanceT),
      { count: open, why: `One per open slot (${openP}P/${openS}S)` })

      if (badRemovable.length) {
        add(step('omen-of-whittling', 'Omen of Whittling', (n) => `Later: ${n} + Chaos Orb to replace filler`,
          'Whittling makes the Chaos Orb remove the lowest-level mod — usually your filler.', 'medium',
          // Omen and Chaos are one combined step here, so the step carries the Chaos Orb's effect.
          replaceMod('worst')),
        [
          { why: 'Makes the Chaos Orb remove the lowest-level (filler) mod' },
          { currency: 'chaos-orb', why: 'Swaps the filler mod for a new random one' },
        ])
      }
    } else if (badRemovable.length && good.length >= 2) {
      // Full (or no good room) but a bad mod is blocking a better item: replacing it is the craft.
      verdict = 'craft'
      const lowest = Math.min(...affixes.filter((a) => !a.mod.fractured && a.modLevel !== undefined).map((a) => a.modLevel!))
      const lowestMods = affixes.filter((a) => !a.mod.fractured && a.modLevel === lowest)
      const whittleHitsBad = lowestMods.length > 0 && lowestMods.every((a) => a.rating === 'filler' || a.rating === 'ok')
      const nMods = removable(affixes).length
      if (whittleHitsBad) {
        add(step('omen-of-whittling', 'Omen of Whittling', (n) => `Use an ${n}`,
          'Your weakest mod is also the lowest level, so Whittling will make the Chaos Orb remove exactly it.', 'none', MODIFIER),
        { why: 'Makes the Chaos Orb remove your weakest (lowest-level) mod' })
        add(step('chaos-orb', 'Chaos Orb', (n) => `Then a ${n}`,
          'Removes that weak mod and adds a random one — chance shown is the new mod being desirable.', 'medium',
          replaceMod('worst'),
          hitChance(item, ['prefix', 'suffix'], presentGroups)),
        { why: 'Swaps the weak mod for a new random one' })
      } else {
        add(step('chaos-orb', 'Chaos Orb', (n) => `${n} (risky)`,
          `Removes a random mod: only ${badRemovable.length} of ${nMods} are filler, so it may hit a good one.`, 'high',
          replaceMod('random'), badRemovable.length / nMods),
        { count: 3, why: 'Random swaps — expect a few tries' })
      }
      // Side-targeted annul: omen + Annulment, then Exalt the freed slot.
      const badSide = badRemovable[0].side
      if (badSide !== 'unknown') {
        const sideMods = removable(affixes).filter((a) => a.side === badSide)
        const sideBad = sideMods.filter((a) => a.rating === 'filler').length
        const [oid, oname] = badSide === 'prefix'
          ? ['omen-of-sinistral-annulment', 'Omen of Sinistral Annulment']
          : ['omen-of-dextral-annulment', 'Omen of Dextral Annulment']
        add(step(oid, oname, (n) => `Alternative: ${n} + Orb of Annulment`,
          `The omen restricts the Annulment to ${badSide}es (${sideBad} of ${sideMods.length} are filler), raising the odds of hitting the filler. Can still remove a good mod.`,
          'high',
          // Omen and Annulment are one combined step: a random removal limited to that side.
          removeMod({ target: 'random', side: badSide }),
          sideMods.length ? sideBad / sideMods.length : undefined),
        [
          { why: `Limits the Annulment to ${badSide}es` },
          { currency: 'orb-of-annulment', why: `Removes a ${badSide} (hopefully the filler)` },
        ])
        add(step('exalted-orb', 'Exalted Orb', (n) => `Alternative, then: ${n} the freed ${badSide}`,
          `Only the ${badSide} slot is open after the Annul, so the Exalt can only land there — no directional omen needed.`, 'medium',
          addMod({ side: badSide }),
          hitChance(item, [badSide], presentGroups)),
        { why: `Refills the freed ${badSide} slot` })
      }
    } else if (
      open === 0 && filler.length === 0 && avgGoodRoll !== undefined &&
      ((good.length >= 3 && avgGoodRoll < 50) || (great.length >= 2 && avgGoodRoll < 70))
    ) {
      // Full of wanted mods but the numbers are low/middling: a Divine is the craft.
      verdict = 'craft'
      const low = avgGoodRoll < 50
      add(step('divine-orb', 'Divine Orb', (n) => `Reroll values with a ${n}`,
        low
          ? `All mods are wanted but rolls are low (avg ${Math.round(avgGoodRoll)}% of range). A Divine rerolls numbers only — no risk to the mods.`
          : `Excellent mods with middling rolls (avg ${Math.round(avgGoodRoll)}% of range). A Divine rerolls numbers only — the mods stay, but the new values can land lower too, so it is a gamble with a high ceiling.`,
        low ? 'low' : 'medium', REROLL_VALUES),
      { why: 'Reroll the low values (mods stay)' })
    } else if (open === 0) {
      verdict = score >= 70 ? 'premium' : score >= 35 ? 'sell-as-is' : 'vendor'
      add(step(undefined, verdict === 'vendor' ? 'Vendor it' : 'Sell as-is', (n) => n,
        verdict === 'premium' ? 'Full item with strong mods — crafting further can only lose value. List it.'
          : verdict === 'sell-as-is' ? 'All slots are used and the mods are middling; list it cheaply rather than spending currency.'
            : 'Full of weak mods; not worth the currency to fix.', 'none', NONE))
    } else {
      // Open slots but nothing good yet: vendor it; a high-ilvl base only earns an optional gamble.
      verdict = 'vendor'
      if (goodBase) {
        add(step('exalted-orb', 'Exalted Orb', (n) => `Optional: one cheap ${n} gamble`,
          'Nothing valuable yet but the base has high item level; only worth it if Exalts are cheap for you.', 'medium',
          addMod({ ...(openSides.length === 1 ? { side: openSides[0] } : {}) }),
          hitChance(item, openSides, presentGroups)),
        { why: 'One cheap gamble on the open slot' })
      }
      add(step(undefined, 'Vendor it', (n) => n, 'No mods buyers want right now.', 'none', NONE))
    }

    // Unconditional low-risk polish for crafting/selling rares.
    if (verdict !== 'vendor' && avgGoodRoll !== undefined && avgGoodRoll < 40 && !steps.some((s) => s.currency === 'divine-orb') && good.length >= 3)
      add(step('divine-orb', 'Divine Orb', (n) => `Finish with a ${n}`, 'Good mods with low rolls — a Divine at the end can raise the price.', 'low', REROLL_VALUES),
        { why: 'Finisher: reroll the low values' })
  }

  // Quality & sockets polish for anything we'd sell or craft.
  if (craftable && !item.unidentified && verdict !== 'vendor' && (item.quality ?? 0) < 20) {
    const q = qualityCurrency(item.itemClass)
    const need = Math.ceil((20 - (item.quality ?? 0)) / qualityPerUse(item))
    if (q) add(step(q[0], q[1], (n) => `Top up quality with ${n}`, 'Cheap and raises the base stats buyers filter on.', 'none', { kind: 'quality', to: 20 }, 1),
      { count: need, why: `${item.quality ?? 0}% -> 20% quality (+${qualityPerUse(item)}% each on ${item.rarity.toLowerCase()})` })
  }
  if (craftable && !item.unidentified && item.rarity !== 'Normal' && verdict !== 'vendor' && canHaveSockets(item.itemClass) && (item.sockets ?? 0) === 0)
    add(step('artificers-orb', "Artificer's Orb", (n) => `Add a socket with an ${n}`, 'An empty rune socket is a small value add.', 'none', { kind: 'socket' }, 1),
      { why: 'Rune socket — small value add' })
  if (craftable && item.rarity === 'Rare' && verdict === 'premium' && !hasFracture)
    add(step('vaal-orb', 'Vaal Orb', (n) => `Don't use a ${n}`, 'Corrupting a premium item risks its value; buyers prefer it uncorrupted so they can keep crafting.', 'high',
      { kind: 'corrupt' }, undefined, 'avoid'), false)

  // ---- 6. Target mods ----------------------------------------------------
  const targetMods: Analysis['targetMods'] = []
  if (craftable && !item.unidentified) {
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
  let summary: string
  if (item.unidentified) summary = 'Unidentified — its mods are hidden, so there is nothing to judge yet. Identify it and re-run the analysis.'
  else switch (verdict) {
    case 'premium':
      summary = `Strong${archTxt} with ${goodTxt} — this one is worth real currency. Nothing sensible is left to craft, so price-check carefully and list it.`
      break
    case 'craft': {
      const valuable = item.rarity === 'Rare' && score >= 80
      summary = `${valuable ? 'Strong' : 'Promising'}${archTxt} with ${goodTxt}${open ? ` and ${open} open slot${open > 1 ? 's' : ''}` : ''} — try crafting it. ${nextMove(steps)}`
      if (valuable)
        summary += " It's already valuable as-is, so the craft is a gamble with a high ceiling; if you'd rather take the safe price, list it now."
      break
    }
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
    mods, steps, shoppingList: buildShoppingList(buys), targetMods, tradeTips, warnings,
  }
}

// ---------------------------------------------------------------------------
// Price awareness
// ---------------------------------------------------------------------------

/** A main step (with its omen) costing more than this many times the item's value is demoted. */
const DEMOTE_RATIO = 1.5
/**
 * Same limit for a craft on an item with an excellent mod and an open slot: its upside is judged
 * against what it can become, not only what it is worth now (a cheap base can jump in value).
 */
const UPSIDE_RATIO = 4
/** An optional / alternative step (with its omen) costing more than this many times the item's value is dropped. */
const DROP_RATIO = 1

/** Cheaper Exalted Orb tiers to fall back to, best first. */
const EXALT_FALLBACK: Record<string, string[]> = {
  'perfect-exalted-orb': ['greater-exalted-orb', 'exalted-orb'],
  'greater-exalted-orb': ['exalted-orb'],
}
/** Minimum modifier level each Exalted Orb tier guarantees (mirrors the plan builder). */
const EXALT_MIN_LEVEL: Record<string, number> = { 'perfect-exalted-orb': 50, 'greater-exalted-orb': 35, 'exalted-orb': 0 }

const fmtEx = (n: number) => (n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10))
const article = (name: string) => (/^[aeiou]/i.test(name) ? 'an' : 'a')
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * analyzeItem builds its plan without prices. This adjusts the plan to what the currency costs
 * against what the item is worth (`itemValueExalts`, e.g. the listing estimate):
 *  - optional / alternative steps that cost more than the item is worth are dropped;
 *  - a main step that costs too much (1.5x the item's value, 4x for a craft with an excellent mod
 *    and an open slot) first drops to a cheaper Exalted Orb tier (Perfect -> Greater -> regular);
 *    only if no tier is affordable does it become optional ("Optional (pricey): ...");
 *  - an omen (modifier step) is always judged, kept or dropped together with the step it modifies,
 *    and an "Alternative, then: ..." step together with the alternative before it;
 *  - the shopping list is pruned to match; a craft plan left without main steps becomes "Sell as-is".
 * Unknown prices or item value (0 / missing) leave the analysis unchanged. Returns a new object.
 */
export function applyPriceAwareness(
  analysis: Analysis,
  prices: { exalts?: Record<string, number> } | undefined,
  itemValueExalts: number | undefined,
): Analysis {
  const value = itemValueExalts
  const table = prices?.exalts
  if (!analysis || !table || typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return analysis
  const priceOf = (id: string | undefined) => {
    const p = id ? table[id] : undefined
    return typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : 0
  }
  const openP = analysis.openPrefixes ?? 0
  const openS = analysis.openSuffixes ?? 0
  const upside = analysis.verdict === 'craft' && openP + openS > 0 && analysis.mods.some((m) => m.rating === 'great')
  const mainLimit = value * (upside ? UPSIDE_RATIO : DEMOTE_RATIO)

  // Group steps: an omen + the step it modifies; an alternative + its "then" follow-ups.
  const groups: CraftStep[][] = []
  for (let i = 0; i < analysis.steps.length; i++) {
    const g = [analysis.steps[i]]
    while (g[g.length - 1].effect?.kind === 'modifier' && i + 1 < analysis.steps.length) g.push(analysis.steps[++i])
    const head = g[0].branch ?? 'main'
    while (
      head === 'alternative' && i + 1 < analysis.steps.length &&
      analysis.steps[i + 1].branch === 'alternative' && /^alternative,\s*then\b/i.test(analysis.steps[i + 1].title)
    ) g.push(analysis.steps[++i])
    groups.push(g)
  }

  /** The same Exalt step with a cheaper tier of the orb. */
  const presentGroups = new Set(analysis.mods
    .filter((m) => m.def && !['implicit', 'enchant', 'rune'].includes(m.mod.kind))
    .map((m) => m.def!.group))
  const downgrade = (s: CraftStep, to: string, cost: number): CraftStep => {
    const from = s.currency!
    const oldName = cname(from, from)
    const newName = cname(to, to)
    const title = s.title
      .replace(new RegExp(`\\ban? ${escapeRe(oldName)}`), `${article(newName)} ${newName}`)
      .replace(oldName, newName)
    const out: CraftStep = {
      ...s, currency: to, title,
      why: `${s.why} A ${oldName} costs about ${fmtEx(priceOf(from))} ex, too much for an item worth about ${fmtEx(value)} ex, so use ${article(newName)} ${newName} (this step then costs about ${fmtEx(cost)} ex) — cheaper, with less control over the new mod's tier.`,
    }
    if (s.effect?.kind === `add-mod`) {
      const effect = { ...s.effect }
      if (to === 'exalted-orb') delete effect.minTierBonus
      else effect.minTierBonus = true
      out.effect = effect
      const sides: ('prefix' | 'suffix')[] = effect.side ? [effect.side] : [...(openP ? ['prefix' as const] : []), ...(openS ? ['suffix' as const] : [])]
      const chance = sides.length ? hitChance(analysis.item, sides, presentGroups, EXALT_MIN_LEVEL[to] ?? 0) : undefined
      if (chance !== undefined) out.successChance = round(clamp(chance, 0, 1))
      else delete out.successChance
    }
    return out
  }

  const steps: CraftStep[] = []
  const swapped = new Map<string, string>() // currency id -> cheaper tier used instead
  let changed = false
  for (const g of groups) {
    const branch = g[g.length - 1].branch ?? 'main'
    const cost = g.reduce((a, s) => a + priceOf(s.currency), 0)
    if (branch === 'avoid' || cost <= 0) {
      steps.push(...g)
      continue
    }
    if ((branch === 'optional' || branch === 'alternative') && cost > value * DROP_RATIO) {
      changed = true
      continue
    }
    if (branch === 'main' && cost > mainLimit) {
      changed = true
      // Prefer a cheaper Exalted Orb tier over giving up on the craft.
      const k = g.findIndex((s) => s.currency && EXALT_FALLBACK[s.currency])
      const fallback = k >= 0
        ? EXALT_FALLBACK[g[k].currency!].find((id) => {
          const p = priceOf(id)
          return p > 0 && cost - priceOf(g[k].currency) + p <= mainLimit
        })
        : undefined
      if (fallback) {
        const newCost = cost - priceOf(g[k].currency) + priceOf(fallback)
        swapped.set(g[k].currency!, fallback)
        g.forEach((s, j) => steps.push(j === k ? downgrade(s, fallback, newCost) : s))
        continue
      }
      const note = ` Costs about ${fmtEx(cost)} ex, more than the item is worth (about ${fmtEx(value)} ex); only do it if you want the item for yourself.`
      g.forEach((s, j) => steps.push({
        ...s,
        title: `Optional (pricey): ${s.title}`,
        why: j === g.length - 1 ? s.why + note : s.why,
        branch: 'optional',
      }))
      continue
    }
    steps.push(...g)
  }
  if (!changed) return analysis

  let verdict = analysis.verdict
  let summary = analysis.summary
  // Quality / sockets are finishing touches, not a reason to keep crafting.
  const hasMain = steps.some((s) => (s.branch ?? 'main') === 'main' && s.currency && !FINISH_KINDS.has(s.effect?.kind ?? 'none'))
  if (!hasMain && verdict === 'craft') {
    verdict = 'sell-as-is'
    summary = `Decent item, but at current prices every useful crafting step costs more than it is worth (about ${fmtEx(value)} ex), so don't craft it — list it as-is.`
    steps.unshift({
      title: 'Sell as-is',
      why: 'The useful crafting steps cost more than this item would gain; list it rather than spending the currency.',
      risk: 'none',
      effect: NONE,
      branch: 'main',
    })
  } else if (verdict === 'craft') {
    // Keep the "Next step: ..." sentence in line with the repriced plan.
    const before = nextMove(analysis.steps)
    const after = nextMove(steps)
    if (before !== after && summary.includes(before)) summary = summary.replace(before, after)
  }

  // Shopping list: swap downgraded tiers, keep what remaining steps use; optional when only non-main steps use it.
  const used = new Map<string, boolean>() // currency -> needed by a main step
  for (const s of steps) {
    if (!s.currency || s.branch === 'avoid') continue
    used.set(s.currency, (used.get(s.currency) ?? false) || (s.branch ?? 'main') === 'main')
  }
  const merged = new Map<string, ShoppingItem>()
  for (const b of analysis.shoppingList) {
    const currency = swapped.get(b.currency) ?? b.currency
    const prev = merged.get(currency)
    if (prev) prev.count += b.count
    else merged.set(currency, { ...b, currency })
  }
  const shoppingList: ShoppingItem[] = [...merged.values()]
    .filter((b) => used.has(b.currency))
    .map((b) => {
      const out: ShoppingItem = { ...b }
      if (used.get(b.currency)) delete out.optional
      else out.optional = true
      return out
    })

  return { ...analysis, verdict, summary, steps, shoppingList }
}
