// Shared contracts. Every module builds against these; change them only with care.

export type Rarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Currency' | 'Gem' | 'Unknown'

/** Broad item class used to look up which mods can roll. */
export type ItemClass =
  | 'Body Armour' | 'Helmet' | 'Gloves' | 'Boots' | 'Shield' | 'Focus' | 'Quiver'
  | 'Amulet' | 'Ring' | 'Belt'
  | 'One Hand Mace' | 'Two Hand Mace' | 'Spear' | 'Quarterstaff' | 'Bow' | 'Crossbow'
  | 'Wand' | 'Staff' | 'Sceptre' | 'Claw' | 'Dagger' | 'One Hand Sword' | 'Two Hand Sword'
  | 'One Hand Axe' | 'Two Hand Axe' | 'Flail'
  | 'Jewel' | 'Charm' | 'Flask'
  | 'Waystone' | 'Tablet' | 'Relic'
  | 'Unknown'

export type ModKind = 'prefix' | 'suffix' | 'implicit' | 'enchant' | 'rune' | 'unknown'

/** A single modifier line as read from the item. */
export interface ParsedMod {
  text: string            // the raw line, e.g. "+85 to maximum Life"
  kind: ModKind
  values: number[]        // numbers pulled from the line
  /** Matched entry in the mod database, if found. */
  modId?: string
  /** Tier matched (1 = best). */
  tier?: number
  fractured?: boolean
  desecrated?: boolean
  corrupted?: boolean
}

export interface ParsedItem {
  rarity: Rarity
  name?: string           // rare/unique name line
  baseType?: string       // e.g. "Expert Hunting Bow"
  itemClass: ItemClass
  itemLevel?: number
  quality?: number
  sockets?: number
  corrupted: boolean
  mirrored: boolean
  unidentified: boolean
  requirements: { level?: number; str?: number; dex?: number; int?: number }
  implicits: ParsedMod[]
  explicits: ParsedMod[]
  /** Raw text the parser worked from (OCR output or pasted text). */
  rawText: string
  /** Lines the parser couldn't place. */
  unparsed: string[]
}

/** An entry in the mod database. */
export interface ModDef {
  id: string
  kind: 'prefix' | 'suffix'
  group: string                 // mods in one group cannot roll together
  /** Regex source matched against a mod line (case-insensitive). Use (\d+) for numbers. */
  pattern: string
  /** Display template, e.g. "+# to maximum Life" */
  template: string
  itemClasses: ItemClass[]
  tags: string[]                // e.g. ['life', 'defence'], ['caster', 'spell'], ['attack', 'physical']
  /** Tiers, best first. min/max apply to the first number in the line. */
  tiers: { tier: number; ilvl: number; min: number; max: number; min2?: number; max2?: number }[]
  /** 0..10 — how much buyers care about this mod in general. */
  value: number
}

export interface CurrencyDef {
  id: string
  name: string
  /** What it does, short. */
  effect: string
  /** Which rarity it can be used on. */
  appliesTo: Rarity[]
  /** Rough value relative to Exalted Orb = 1 (adjust in-game). */
  approxExalts: number
  /** Crafting role, for the advisor. */
  role: 'upgrade' | 'add-mod' | 'reroll' | 'remove-mod' | 'quality' | 'socket' | 'corrupt' | 'special' | 'identify'
  notes?: string
}

/** One thing to buy or bring before crafting: the "which items do I use" answer. */
export interface ShoppingItem {
  /** CurrencyDef.id — must exist in data/currency.ts so name and price resolve. */
  currency: string
  /** How many to bring (a rough count for the plan, including a spare for retries). */
  count: number
  /** True if only some branches of the plan need it. */
  optional?: boolean
  /** Short reason, e.g. "Guarantees +Life when going rare". */
  why: string
}

export type Verdict = 'vendor' | 'sell-as-is' | 'craft' | 'premium'

/** What a craft step does to the item, so its outcome can be simulated and priced. */
export type StepEffect =
  /** Adds `count` (default 1) random mods; `side` limits prefix/suffix (directional omens). `toRarity` when it upgrades rarity (transmute, aug keeps magic, regal, alch). */
  | { kind: 'add-mod'; count?: number; side?: 'prefix' | 'suffix'; toRarity?: 'Magic' | 'Rare'; minTierBonus?: boolean }
  /** Adds one guaranteed mod (essence); `modGroup` is ModDef.group if known. Upgrades rarity when `toRarity` is set. */
  | { kind: 'guaranteed-mod'; modGroup?: string; toRarity?: 'Magic' | 'Rare' }
  /** Removes one mod: 'random' (annul) or 'worst' (whittling-style omen + annul/chaos picks the lowest-value mod). */
  | { kind: 'remove-mod'; target: 'random' | 'worst'; side?: 'prefix' | 'suffix' }
  /** Removes one mod and adds a new random one (chaos); `target` as for remove-mod. */
  | { kind: 'replace-mod'; target: 'random' | 'worst' }
  /** Rerolls all mod values within their tiers (divine). */
  | { kind: 'reroll-values' }
  /** Rerolls the whole rare (all mods). */
  | { kind: 'reroll-all' }
  | { kind: 'quality'; to?: number }
  | { kind: 'socket' }
  | { kind: 'fracture' }
  | { kind: 'identify' }
  | { kind: 'corrupt' }
  /** Modifies the next step only (omens): no item change by itself. */
  | { kind: 'modifier' }
  /** No change to the item (sell, vendor, informational). */
  | { kind: 'none' }

export interface CraftStep {
  title: string
  currency?: string       // CurrencyDef.id
  why: string
  /** Rough chance this step works out, 0..1, if meaningful. */
  successChance?: number
  risk: 'none' | 'low' | 'medium' | 'high'
  /** What the step does to the item (for value projection). Absent = unknown / treat as 'none'. */
  effect?: StepEffect
  /** 'main' = part of the recommended line; 'alternative' = instead of a main step; 'optional' = side branch; 'avoid' = advice not to do it. Absent = 'main'. */
  branch?: 'main' | 'alternative' | 'optional' | 'avoid'
}

export interface ModAssessment {
  mod: ParsedMod
  def?: ModDef
  /** 0..100 roll quality within its tier/range. */
  rollQuality?: number
  rating: 'great' | 'good' | 'ok' | 'filler' | 'unknown'
  comment: string
}

export interface Analysis {
  item: ParsedItem
  score: number               // 0..100 overall desirability
  verdict: Verdict
  summary: string
  archetype?: string          // e.g. "Life + Resist armour", "Spell caster wand"
  openPrefixes: number
  openSuffixes: number
  mods: ModAssessment[]
  steps: CraftStep[]
  /** Every currency/omen/essence the plan uses, merged and counted, in order of use. */
  shoppingList: ShoppingItem[]
  /** Mods worth targeting if slots are open, best first. */
  targetMods: { def: ModDef; reason: string }[]
  /** Hints for searching the trade site manually. */
  tradeTips: string[]
  warnings: string[]
}
