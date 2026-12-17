import { describe, expect, it } from 'vitest'
import { analyzeItem, applyPriceAwareness } from '../advisor'
import { parseItemText } from '../parser'
import { CURRENCY } from '../../data/currency'
import { MODS } from '../../data/mods'
import type { Analysis, CraftStep, ParsedItem, ParsedMod } from '../types'

// ---------------------------------------------------------------------------
// Fixtures: realistic Ctrl+C item text, parsed the way the app does it.
// ---------------------------------------------------------------------------

const TEXT = {
  normalHigh: `Item Class: Body Armours
Rarity: Normal
Expert Hexer's Robe
--------
Energy Shield: 150
--------
Item Level: 82`,

  normalLow: `Item Class: Body Armours
Rarity: Normal
Expert Hexer's Robe
--------
Item Level: 40`,

  magicTwoGood: `Item Class: Boots
Rarity: Magic
Hale Expert Bound Boots of the Fox
--------
Item Level: 80
--------
+130 to maximum Life
+40% to Fire Resistance`,

  magicOneGoodOpen: `Item Class: Boots
Rarity: Magic
Hale Expert Bound Boots
--------
Item Level: 80
--------
+130 to maximum Life`,

  magicOneGoodFull: `Item Class: Boots
Rarity: Magic
Hale Expert Bound Boots of Stun
--------
Item Level: 82
--------
+130 to maximum Life
+8 to Stun Threshold`,

  magicNoGood: `Item Class: Boots
Rarity: Magic
Expert Bound Boots of Light
--------
Item Level: 82
--------
+8 to Stun Threshold`,

  magicJunkLowIlvl: `Item Class: Rings
Rarity: Magic
Shining Ring of Light
--------
Item Level: 30
--------
7% increased Light Radius`,

  rareOpen: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+40% to Fire Resistance
+38% to Cold Resistance`,

  rareOpenFiller: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
+130 to maximum Life
+40% to Fire Resistance
+8 to Stun Threshold`,

  rareSuffixOnlyOpen: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
100% increased Energy Shield
+40% to Fire Resistance`,

  rareFullFiller: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+12 to maximum Mana
+40% to Fire Resistance
+38% to Cold Resistance
+8 to Stun Threshold`,

  rareFullLowRolls: `Item Class: Rings
Rarity: Rare
Grim Loop
Gold Ring
--------
Item Level: 80
--------
+110 to maximum Life
+60 to maximum Energy Shield
+100 to maximum Mana
+44% to Fire Resistance
+43% to Cold Resistance
+42% to Lightning Resistance`,

  rarePremium: `Item Class: Rings
Rarity: Rare
Grim Loop
Gold Ring
--------
Quality: +20% (augmented)
--------
Item Level: 82
--------
+119 to maximum Life
+65 to maximum Energy Shield
+114 to maximum Mana
+45% to Fire Resistance
+45% to Cold Resistance
+45% to Lightning Resistance`,

  rareJunk: `Item Class: Rings
Rarity: Rare
Grim Loop
Gold Ring
--------
Item Level: 20
--------
+12 to maximum Life
+12 to maximum Mana
+12 to maximum Energy Shield
6% increased Light Radius
+7% to Fire Resistance
+5 to Strength`,

  rareCorrupted: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+40% to Fire Resistance
--------
Corrupted`,

  rareFractured: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed (fractured)
+130 to maximum Life
+40% to Fire Resistance
+38% to Cold Resistance`,

  rareMirrored: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+40% to Fire Resistance
--------
Mirrored`,

  rareUnidentified: `Item Class: Boots
Rarity: Rare
Expert Bound Boots
--------
Item Level: 82
--------
Unidentified`,

  unique: `Item Class: Boots
Rarity: Unique
Wanderlust
Wrapped Sandals
--------
Item Level: 50
--------
+20 to Dexterity
10% increased Movement Speed`,

  uniqueCorrupted: `Item Class: Boots
Rarity: Unique
Wanderlust
Wrapped Sandals
--------
Item Level: 50
--------
+20 to Dexterity
10% increased Movement Speed
--------
Corrupted`,

  currency: `Item Class: Stackable Currency
Rarity: Currency
Exalted Orb
--------
Stack Size: 1/20`,

  gem: `Item Class: Skill Gems
Rarity: Gem
Fireball`,
} as const

type Key = keyof typeof TEXT
const analyze = (k: Key): Analysis => analyzeItem(parseItemText(TEXT[k]))
const ALL_KEYS = Object.keys(TEXT) as Key[]

/** Hand-built item for edge cases the parser can't easily produce. */
function make(over: Partial<ParsedItem>): ParsedItem {
  return {
    rarity: 'Rare', itemClass: 'Boots', itemLevel: 82, corrupted: false, mirrored: false, unidentified: false,
    requirements: {}, implicits: [], explicits: [], rawText: '', unparsed: [], ...over,
  }
}
const mod = (text: string, kind: ParsedMod['kind'], values: number[], extra: Partial<ParsedMod> = {}): ParsedMod =>
  ({ text, kind, values, ...extra })

const CURRENCY_IDS = new Set(CURRENCY.map((c) => c.id))
/** Steps that name a currency only to tell you NOT to use it. */
const isDontUse = (title: string) => /^(avoid|don't|do not)\b/i.test(title)
/** Mirrors the advisor's "side branch" title convention. */
const isOptionalTitle = (title: string) => /^(alternative|or\b|optional|later|consider)/i.test(title)
/** Currencies a step may bring along without naming them (omen + orb combos). */
const COMPANIONS = new Set(['chaos-orb', 'orb-of-annulment'])
/** Currencies that change an item's mods (illegal on corrupted items). */
const stepCurrencies = (a: Analysis) => a.steps.map((s) => s.currency).filter((c): c is string => !!c)

// ---------------------------------------------------------------------------

describe('analyzeItem — non-equipment short-circuit', () => {
  it.each(['currency', 'gem'] as const)('%s: nothing to craft', (k) => {
    const a = analyze(k)
    expect(a.item.rarity).toBe(k === 'currency' ? 'Currency' : 'Gem')
    expect(a.score).toBe(0)
    expect(a.verdict).toBe('sell-as-is')
    expect(a.steps).toEqual([])
    expect(a.shoppingList).toEqual([])
    expect(a.targetMods).toEqual([])
    expect(a.mods).toEqual([])
    expect(a.openPrefixes).toBe(0)
    expect(a.openSuffixes).toBe(0)
    expect(a.summary).toMatch(/nothing to craft/i)
    expect(a.tradeTips.length).toBeGreaterThan(0)
  })

  it('short-circuits even if a Gem somehow has mod lines', () => {
    const a = analyzeItem(make({ rarity: 'Gem', explicits: [mod('+130 to maximum Life', 'prefix', [130])] }))
    expect(a.mods).toEqual([])
    expect(a.steps).toEqual([])
  })
})

describe('analyzeItem — global invariants over all fixtures', () => {
  it.each(ALL_KEYS)('%s: score is an integer in 0..100', (k) => {
    const { score } = analyze(k)
    expect(Number.isInteger(score)).toBe(true)
    expect(score).toBeGreaterThanOrEqual(0)
    expect(score).toBeLessThanOrEqual(100)
  })

  it.each(ALL_KEYS)('%s: summary, tradeTips, verdict and steps are well-formed', (k) => {
    const a = analyze(k)
    expect(['vendor', 'sell-as-is', 'craft', 'premium']).toContain(a.verdict)
    expect(typeof a.summary).toBe('string')
    expect(a.summary.trim().length).toBeGreaterThan(0)
    for (const t of a.tradeTips) expect(t.trim().length).toBeGreaterThan(0)
    for (const w of a.warnings) expect(w.trim().length).toBeGreaterThan(0)
    for (const s of a.steps) {
      expect(s.title.trim().length).toBeGreaterThan(0)
      expect(s.why.trim().length).toBeGreaterThan(0)
      expect(['none', 'low', 'medium', 'high']).toContain(s.risk)
      if (s.successChance !== undefined) {
        expect(s.successChance).toBeGreaterThanOrEqual(0)
        expect(s.successChance).toBeLessThanOrEqual(1)
      }
      if (s.currency) expect(CURRENCY_IDS.has(s.currency), s.currency).toBe(true)
    }
  })

  it.each(ALL_KEYS)('%s: open slot counts are within rarity limits', (k) => {
    const a = analyze(k)
    const max = a.item.rarity === 'Rare' ? 3 : a.item.rarity === 'Magic' ? 1 : 0
    expect(a.openPrefixes).toBeGreaterThanOrEqual(0)
    expect(a.openSuffixes).toBeGreaterThanOrEqual(0)
    expect(a.openPrefixes).toBeLessThanOrEqual(max)
    expect(a.openSuffixes).toBeLessThanOrEqual(max)
  })

  it.each(ALL_KEYS)('%s: targetMods ≤ 6, unique groups, none already on the item', (k) => {
    const a = analyze(k)
    expect(a.targetMods.length).toBeLessThanOrEqual(6)
    const groups = a.targetMods.map((t) => t.def.group)
    expect(new Set(groups).size).toBe(groups.length)
    const present = new Set(a.mods.filter((m) => m.def).map((m) => m.def!.group))
    for (const g of groups) expect(present.has(g), g).toBe(false)
    for (const t of a.targetMods) {
      expect(t.def.itemClasses).toContain(a.item.itemClass)
      expect(t.reason.length).toBeGreaterThan(0)
    }
  })

  it.each(ALL_KEYS)('%s: is deterministic (same input -> deep-equal output)', (k) => {
    expect(analyze(k)).toEqual(analyze(k))
    const item = parseItemText(TEXT[k])
    expect(analyzeItem(item)).toEqual(analyzeItem(item))
  })
})

describe('analyzeItem — shoppingList', () => {
  it.each(ALL_KEYS)('%s: valid ids, positive integer counts, no duplicates, non-empty why', (k) => {
    const { shoppingList } = analyze(k)
    const ids = shoppingList.map((s) => s.currency)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of shoppingList) {
      expect(CURRENCY_IDS.has(s.currency), s.currency).toBe(true)
      expect(Number.isInteger(s.count)).toBe(true)
      expect(s.count).toBeGreaterThan(0)
      expect(s.why.trim().length).toBeGreaterThan(0)
    }
  })

  it.each(ALL_KEYS)('%s: consistent with step currencies', (k) => {
    const a = analyze(k)
    const shop = new Set(a.shoppingList.map((s) => s.currency))
    const used = new Set(a.steps.filter((s) => s.currency && !isDontUse(s.title)).map((s) => s.currency!))
    // Everything a step uses is on the list...
    for (const c of used) expect(shop.has(c), `missing ${c}`).toBe(true)
    // ...and everything on the list comes from a step (or is a known omen companion).
    for (const c of shop) expect(used.has(c) || COMPANIONS.has(c), `stray ${c}`).toBe(true)
  })

  it.each(ALL_KEYS)('%s: "don\'t use" currencies are never on the list', (k) => {
    const a = analyze(k)
    const shop = new Set(a.shoppingList.map((s) => s.currency))
    for (const s of a.steps.filter((x) => x.currency && isDontUse(x.title))) {
      const alsoNeeded = a.steps.some((x) => x.currency === s.currency && !isDontUse(x.title))
      if (!alsoNeeded) expect(shop.has(s.currency!), s.currency).toBe(false)
    }
  })

  it.each(ALL_KEYS)('%s: a currency a required step needs is not marked optional', (k) => {
    const a = analyze(k)
    for (const s of a.steps) {
      if (!s.currency || isDontUse(s.title) || isOptionalTitle(s.title)) continue
      const entry = a.shoppingList.find((x) => x.currency === s.currency)
      expect(entry, s.currency).toBeDefined()
      expect(entry!.optional, `${s.currency} required by "${s.title}"`).not.toBe(true)
    }
  })

  it('side-branch steps (Alternative/Or) produce optional entries', () => {
    const a = analyze('normalHigh')
    const alch = a.shoppingList.find((s) => s.currency === 'orb-of-alchemy')
    expect(alch?.optional).toBe(true)
    const ess = a.shoppingList.find((s) => s.currency.startsWith('essence-of-'))
    expect(ess?.optional).toBe(true)
    expect(a.shoppingList.find((s) => s.currency === 'greater-orb-of-transmutation')?.optional).toBeUndefined()
  })

  it('quality top-up count depends on rarity (5/2/1 per use)', () => {
    const scrap = (k: Key) => analyze(k).shoppingList.find((s) => s.currency === 'armourers-scrap')?.count
    expect(scrap('normalHigh')).toBe(4) // 20 / 5
    expect(scrap('magicTwoGood')).toBe(10) // 20 / 2
    expect(scrap('rareOpen')).toBe(20) // 20 / 1
    const partial = analyzeItem({ ...parseItemText(TEXT.rareOpen), quality: 15 })
    expect(partial.shoppingList.find((s) => s.currency === 'armourers-scrap')?.count).toBe(5)
  })

  it('no quality step when the item is already at 20% quality', () => {
    const a = analyze('rarePremium')
    expect(a.item.quality).toBe(20)
    expect(a.steps.some((s) => /quality/i.test(s.title))).toBe(false)
  })

  it('Exalts are counted once per open slot on a rare', () => {
    const a = analyze('rareOpenFiller') // 2P / 1S open
    expect(a.shoppingList.find((s) => s.currency === 'exalted-orb')?.count).toBe(3)
    // Whittling brings its Chaos Orb along as a companion
    expect(a.shoppingList.some((s) => s.currency === 'omen-of-whittling')).toBe(true)
    expect(a.shoppingList.some((s) => s.currency === 'chaos-orb')).toBe(true)
  })
})

describe('analyzeItem — slots', () => {
  it('Magic: 1 prefix + 1 suffix', () => {
    expect(analyzeItem(make({ rarity: 'Magic' }))).toMatchObject({ openPrefixes: 1, openSuffixes: 1 })
    expect(analyze('magicOneGoodOpen')).toMatchObject({ openPrefixes: 0, openSuffixes: 1 })
    expect(analyze('magicTwoGood')).toMatchObject({ openPrefixes: 0, openSuffixes: 0 })
    expect(analyze('magicJunkLowIlvl')).toMatchObject({ openPrefixes: 1, openSuffixes: 0 })
  })

  it('Rare: 3 prefixes + 3 suffixes', () => {
    expect(analyzeItem(make({ rarity: 'Rare' }))).toMatchObject({ openPrefixes: 3, openSuffixes: 3 })
    expect(analyze('rareOpen')).toMatchObject({ openPrefixes: 1, openSuffixes: 1 })
    expect(analyze('rareOpenFiller')).toMatchObject({ openPrefixes: 2, openSuffixes: 1 })
    expect(analyze('rareSuffixOnlyOpen')).toMatchObject({ openPrefixes: 0, openSuffixes: 2 })
    expect(analyze('rareFullFiller')).toMatchObject({ openPrefixes: 0, openSuffixes: 0 })
  })

  it('Rare Jewel: 2 prefixes + 2 suffixes', () => {
    expect(analyzeItem(make({ itemClass: 'Jewel' }))).toMatchObject({ openPrefixes: 2, openSuffixes: 2 })
  })

  it('Normal / Unique have no open affix slots', () => {
    expect(analyze('normalHigh')).toMatchObject({ openPrefixes: 0, openSuffixes: 0 })
    expect(analyze('unique')).toMatchObject({ openPrefixes: 0, openSuffixes: 0 })
  })

  it('implicits, enchants and runes do not take affix slots', () => {
    const a = analyzeItem(make({
      implicits: [mod('+20 to Stun Threshold', 'implicit', [20])],
      explicits: [
        mod('10% increased Armour', 'enchant', [10]),
        mod('+12% to Fire Resistance', 'rune', [12]),
        mod('+130 to maximum Life', 'prefix', [130], { modId: 'life_hgb', tier: 1 }),
      ],
    }))
    expect(a.openPrefixes).toBe(2)
    expect(a.openSuffixes).toBe(3)
    expect(a.mods).toHaveLength(4)
  })

  it('unrecognised mods are allocated conservatively and warned about', () => {
    const a = analyzeItem(make({
      explicits: [mod('Totally weird mod 5', 'unknown', [5]), mod('Another odd line 7', 'unknown', [7])],
    }))
    expect(a.openPrefixes + a.openSuffixes).toBe(4)
    expect(a.openPrefixes).toBe(2)
    expect(a.openSuffixes).toBe(2)
    expect(a.mods.every((m) => m.rating === 'unknown' && !m.def)).toBe(true)
    expect(a.warnings.some((w) => /2 mods not recognised/.test(w))).toBe(true)
  })
})

describe('analyzeItem — mod ratings', () => {
  it('top-tier high-value mods are great, low-tier utility mods are filler', () => {
    const a = analyze('rareFullFiller')
    const rating = (re: RegExp) => a.mods.find((m) => re.test(m.mod.text))!.rating
    expect(rating(/maximum Life/)).toBe('great')
    expect(rating(/Movement Speed/)).toBe('great')
    expect(rating(/Fire Resistance/)).toBe('great')
    expect(rating(/Stun Threshold/)).toBe('filler')
    expect(rating(/maximum Mana/)).toBe('filler')
  })

  it('every known mod has a def, rollQuality in 0..100 and a comment', () => {
    for (const k of ALL_KEYS) {
      for (const m of analyze(k).mods) {
        expect(['great', 'good', 'ok', 'filler', 'unknown']).toContain(m.rating)
        expect(m.comment.length).toBeGreaterThan(0)
        if (m.rating !== 'unknown') expect(m.def).toBeDefined()
        if (m.rollQuality !== undefined) {
          expect(Number.isInteger(m.rollQuality)).toBe(true)
          expect(m.rollQuality).toBeGreaterThanOrEqual(0)
          expect(m.rollQuality).toBeLessThanOrEqual(100)
        }
      }
    }
  })

  it('roll quality reflects position within the tier', () => {
    const hi = analyze('rarePremium').mods.find((m) => /maximum Life/.test(m.mod.text))!
    const lo = analyze('rareFullLowRolls').mods.find((m) => /maximum Life/.test(m.mod.text))!
    expect(hi.rollQuality).toBe(100) // 119 in 100-119
    expect(lo.rollQuality).toBe(53) // 110 in 100-119
    expect(hi.comment).toMatch(/near-max roll/)
  })

  it('resolves the tier from the value when the parser gave none', () => {
    const a = analyzeItem(make({ explicits: [mod('+130 to maximum Life', 'prefix', [130])] }))
    expect(a.mods[0].def?.id).toBe('life_hgb')
    expect(a.mods[0].rating).toBe('great')
    expect(a.mods[0].comment).toMatch(/T1/)
  })
})

describe('analyzeItem — archetype', () => {
  it('detects movement speed boots with life + resistances', () => {
    expect(analyze('rareOpen').archetype).toBe('Movement speed boots with Life + Resistances')
  })

  it('detects Life + Resistances', () => {
    expect(analyze('magicTwoGood').archetype).toBe('Life + Resistances')
    expect(analyze('rareFullLowRolls').archetype).toBe('Life + Resistances')
  })

  it('no archetype for a single mod or a pile of filler', () => {
    expect(analyze('magicOneGoodOpen').archetype).toBeUndefined()
    expect(analyze('rareJunk').archetype).toBeUndefined()
    expect(analyzeItem(make({})).archetype).toBeUndefined()
  })
})

describe('analyzeItem — verdicts and steps per rarity', () => {
  it('Normal, high item level: craft via Transmute -> Aug -> Regal', () => {
    const a = analyze('normalHigh')
    expect(a.verdict).toBe('craft')
    const ids = stepCurrencies(a)
    expect(ids[0]).toBe('greater-orb-of-transmutation')
    expect(ids).toContain('orb-of-augmentation')
    expect(ids).toContain('regal-orb')
    expect(ids.indexOf('orb-of-augmentation')).toBeLessThan(ids.indexOf('regal-orb'))
    // No rare-only currency suggested on a white item
    expect(ids).not.toContain('exalted-orb')
    expect(ids).not.toContain('chaos-orb')
    expect(a.targetMods.length).toBeGreaterThan(0)
  })

  it('Normal, low item level: vendor with no currency spent', () => {
    const a = analyze('normalLow')
    expect(a.verdict).toBe('vendor')
    expect(a.shoppingList).toEqual([])
    expect(a.warnings.some((w) => /below 75/.test(w))).toBe(true)
  })

  it('Magic with two good mods: Regal then Exalt', () => {
    const a = analyze('magicTwoGood')
    expect(a.verdict).toBe('craft')
    const ids = stepCurrencies(a)
    expect(ids[0]).toBe('greater-regal-orb')
    expect(ids).toContain('exalted-orb')
    expect(ids).not.toContain('orb-of-transmutation')
  })

  it('Magic with one good mod and an open slot: Augment first', () => {
    const a = analyze('magicOneGoodOpen')
    expect(a.verdict).toBe('craft')
    expect(a.steps[0].currency).toBe('orb-of-augmentation')
  })

  it('Magic with one good mod and no open slot: no Augment', () => {
    const a = analyze('magicOneGoodFull')
    expect(stepCurrencies(a)).not.toContain('orb-of-augmentation')
    expect(a.steps[0].currency).toBe('regal-orb')
  })

  it('Magic with nothing good: vendor (essence only as an optional side branch)', () => {
    const a = analyze('magicNoGood')
    expect(a.verdict).toBe('vendor')
    expect(a.shoppingList.every((s) => s.optional)).toBe(true)
    expect(analyze('magicJunkLowIlvl').verdict).toBe('vendor')
  })

  it('Rare with open slots and good mods: craft with an Exalt variant', () => {
    const a = analyze('rareOpen')
    expect(a.verdict).toBe('craft')
    expect(stepCurrencies(a).some((c) => /exalted-orb$/.test(c))).toBe(true)
  })

  it('Rare with only suffixes open: target mods are suffixes and no directional omen', () => {
    const a = analyze('rareSuffixOnlyOpen')
    expect(a.targetMods.length).toBeGreaterThan(0)
    expect(a.targetMods.every((t) => t.def.kind === 'suffix')).toBe(true)
    expect(stepCurrencies(a).some((c) => /exaltation/.test(c))).toBe(false)
  })

  it('Full rare with filler: replace the filler, never suggest an Exalt into a full item first', () => {
    const a = analyze('rareFullFiller')
    expect(a.verdict).toBe('craft')
    const ids = stepCurrencies(a)
    expect(ids).toContain('chaos-orb')
    // An Exalt is only valid after an Annul frees a slot
    const exIdx = ids.indexOf('exalted-orb')
    if (exIdx >= 0) expect(ids.slice(0, exIdx).some((c) => /annulment/.test(c))).toBe(true)
    expect(a.targetMods).toEqual([]) // no open slots on a full rare
  })

  it('Full rare, all great mods and high rolls: premium, no risky currency, warns off Vaal', () => {
    const a = analyze('rarePremium')
    expect(a.verdict).toBe('premium')
    expect(a.score).toBeGreaterThanOrEqual(70)
    const risky = ['chaos-orb', 'orb-of-annulment', 'exalted-orb', 'vaal-orb']
    expect(a.shoppingList.some((s) => risky.includes(s.currency))).toBe(false)
    expect(a.steps.some((s) => s.currency === 'vaal-orb' && isDontUse(s.title))).toBe(true)
  })

  it('Full rare with low rolls on wanted mods: Divine', () => {
    const a = analyze('rareFullLowRolls')
    expect(stepCurrencies(a)).toContain('divine-orb')
  })

  it('Rare full of low-tier filler: vendor', () => {
    const a = analyze('rareJunk')
    expect(a.verdict).toBe('vendor')
    expect(a.score).toBeLessThan(20)
    expect(a.shoppingList).toEqual([])
    expect(a.summary).toMatch(/vendor/i)
  })

  it('strong items score higher than mid items, which score higher than junk', () => {
    const premium = analyze('rarePremium').score
    const mid = analyze('rareOpenFiller').score
    const junk = analyze('rareJunk').score
    expect(premium).toBeGreaterThan(mid)
    expect(mid).toBeGreaterThan(junk)
  })

  it('score stays clamped for an absurd item', () => {
    const lines = Array.from({ length: 12 }, () => mod('+214 to maximum Life', 'prefix', [214], { modId: 'life_body_shield', tier: 1 }))
    const a = analyzeItem(make({ itemClass: 'Body Armour', explicits: lines, quality: 40 }))
    expect(a.score).toBe(100)
  })
})

describe('analyzeItem — corrupted / mirrored / fractured / unidentified / unique', () => {
  it('corrupted rare: no step uses currency', () => {
    const a = analyze('rareCorrupted')
    expect(a.steps.length).toBeGreaterThan(0)
    expect(stepCurrencies(a)).toEqual([])
    expect(a.shoppingList).toEqual([])
    expect(a.targetMods).toEqual([])
    expect(a.steps[0].title).toMatch(/no crafting/i)
  })

  it('corrupted unique: no step uses currency', () => {
    const a = analyze('uniqueCorrupted')
    expect(stepCurrencies(a)).toEqual([])
    expect(a.shoppingList).toEqual([])
  })

  it('corrupted items get a warning like mirrored ones do', () => {
    expect(analyze('rareCorrupted').warnings.some((w) => /corrupt/i.test(w))).toBe(true)
  })

  it('mirrored: warns, plans no crafting, buys nothing', () => {
    const a = analyze('rareMirrored')
    expect(a.warnings.some((w) => /mirrored/i.test(w))).toBe(true)
    expect(stepCurrencies(a)).toEqual([])
    expect(a.shoppingList).toEqual([])
    expect(a.targetMods).toEqual([])
    expect(['sell-as-is', 'premium']).toContain(a.verdict)
  })

  it('fractured: no Fracturing Orb, fractured-filter trade tip', () => {
    const plain = analyze('rareOpen')
    const frac = analyze('rareFractured')
    expect(stepCurrencies(plain)).toContain('fracturing-orb')
    expect(stepCurrencies(frac)).not.toContain('fracturing-orb')
    expect(frac.tradeTips.some((t) => /fractured/i.test(t))).toBe(true)
  })

  it('fractured filler is never targeted for removal', () => {
    const base = parseItemText(TEXT.rareFullFiller)
    const explicits = base.explicits.map((m) => (/Stun|Mana/.test(m.text) ? { ...m, fractured: true } : m))
    const a = analyzeItem({ ...base, explicits })
    const ids = stepCurrencies(a)
    expect(ids).not.toContain('chaos-orb')
    expect(ids.some((c) => /annulment/.test(c))).toBe(false)
    expect(ids).not.toContain('fracturing-orb')
  })

  it('unidentified: warns and the first step is to identify', () => {
    const a = analyze('rareUnidentified')
    expect(a.item.unidentified).toBe(true)
    expect(a.warnings.some((w) => /unidentified/i.test(w))).toBe(true)
    expect(a.steps[0].title).toMatch(/identify/i)
    expect(a.steps[0].currency).toBeUndefined()
  })

  it('unidentified: no mod-adding currency until it is identified', () => {
    const a = analyze('rareUnidentified')
    const modAdding = ['exalted-orb', 'greater-exalted-orb', 'perfect-exalted-orb', 'chaos-orb', 'regal-orb']
    expect(stepCurrencies(a).some((c) => modAdding.includes(c))).toBe(false)
    // Hidden mods: no slot is claimed open, nothing is bought, no mods are targeted.
    expect(a).toMatchObject({ openPrefixes: 0, openSuffixes: 0, shoppingList: [], targetMods: [] })
    expect(stepCurrencies(a)).toEqual([])
    expect(a.verdict).not.toBe('vendor')
  })

  it('rare with open slots, nothing good, high ilvl: vendor with only an optional Exalt gamble', () => {
    const a = analyzeItem(make({ explicits: [mod('+8 to Stun Threshold', 'suffix', [8])] }))
    expect(a.verdict).toBe('vendor')
    expect(a.steps.some((s) => s.title === 'Vendor it')).toBe(true)
    expect(a.shoppingList.every((s) => s.optional)).toBe(true)
  })

  it('verdict and "Vendor it" step agree', () => {
    for (const k of ALL_KEYS) {
      const a = analyze(k)
      if (a.steps.some((s) => s.title === 'Vendor it')) expect(a.verdict, k).toBe('vendor')
    }
  })

  it('uncorrupted unique: sell-as-is, Divine optional, Vaal never bought', () => {
    const a = analyze('unique')
    expect(a.verdict).toBe('sell-as-is')
    expect(a.shoppingList.find((s) => s.currency === 'divine-orb')?.optional).toBe(true)
    expect(a.shoppingList.some((s) => s.currency === 'vaal-orb')).toBe(false)
    expect(a.targetMods).toEqual([])
    expect(a.tradeTips.some((t) => /Wanderlust/.test(t))).toBe(true)
  })
})

describe('analyzeItem — warnings and trade tips', () => {
  it('missing item level and unknown rarity are warned about', () => {
    const a = analyzeItem(make({ rarity: 'Unknown', itemLevel: undefined }))
    expect(a.warnings.some((w) => /Item level not found/.test(w))).toBe(true)
    expect(a.warnings.some((w) => /rarity/i.test(w))).toBe(true)
  })

  it('unparsed lines and noisy OCR are warned about', () => {
    const a = analyzeItem(make({ unparsed: ['?? junk', '|| noise', '{{x'], rawText: '?? junk\n|| noise\n{{x' }))
    expect(a.warnings.some((w) => /3 lines couldn't be read/.test(w))).toBe(true)
    expect(a.warnings.some((w) => /noisy/.test(w))).toBe(true)
  })

  it('clean high-level items have no warnings', () => {
    expect(analyze('rareOpen').warnings).toEqual([])
    expect(analyze('normalHigh').warnings).toEqual([])
  })

  it('resistance and life pseudo tips use ~85% of the item totals', () => {
    const a = analyze('rareFullLowRolls') // 44 + 43 + 42 = 129 res, 110 life
    expect(a.tradeTips).toContain('Search trade with pseudo "+% total Elemental Resistance" ≥ 109.')
    expect(a.tradeTips).toContain('Add pseudo "+# total maximum Life" ≥ 93.')
  })

  it('crafting bases get a base-price tip; vendor items get no listing tip', () => {
    expect(analyze('normalHigh').tradeTips.some((t) => /Crafting bases sell too/.test(t))).toBe(true)
    expect(analyze('rareJunk').tradeTips.some((t) => /^List in/.test(t))).toBe(false)
  })
})

describe('analyzeItem — step effects and branches (for value projection)', () => {
  /** Every fixture plus hand-built items that reach branches the fixtures don't (whittle, sided annul, fractured filler). */
  const extraItems = (): ParsedItem[] => {
    const full = parseItemText(TEXT.rareFullFiller)
    return [
      make({ explicits: [mod('+8 to Stun Threshold', 'suffix', [8])] }),
      { ...full, explicits: full.explicits.map((m) => (/Stun|Mana/.test(m.text) ? { ...m, fractured: true } : m)) },
    ]
  }
  const allAnalyses = (): [string, Analysis][] => [
    ...ALL_KEYS.map((k) => [k, analyze(k)] as [string, Analysis]),
    ...extraItems().map((it, i) => [`extra${i}`, analyzeItem(it)] as [string, Analysis]),
  ]
  const allSteps = (): [string, CraftStep][] => allAnalyses().flatMap(([k, a]) => a.steps.map((s) => [k, s] as [string, CraftStep]))
  const MOD_GROUPS = new Set(MODS.map((m) => m.group))

  it.each(ALL_KEYS)('%s: every step has an effect and a branch', (k) => {
    for (const s of analyze(k).steps) {
      expect(s.effect, s.title).toBeDefined()
      expect(['main', 'alternative', 'optional', 'avoid'], s.title).toContain(s.branch)
    }
  })

  it('hand-built items: every step has an effect and a branch', () => {
    for (const it of extraItems())
      for (const s of analyzeItem(it).steps) {
        expect(s.effect, s.title).toBeDefined()
        expect(s.branch, s.title).toBeDefined()
      }
  })

  it('currency ids map to the expected effect kinds', () => {
    const expected: Record<string, NonNullable<CraftStep['effect']>['kind']> = {
      'orb-of-transmutation': 'add-mod', 'greater-orb-of-transmutation': 'add-mod', 'orb-of-augmentation': 'add-mod',
      'regal-orb': 'add-mod', 'greater-regal-orb': 'add-mod', 'orb-of-alchemy': 'add-mod',
      'exalted-orb': 'add-mod', 'greater-exalted-orb': 'add-mod', 'perfect-exalted-orb': 'add-mod',
      'divine-orb': 'reroll-values', 'chaos-orb': 'replace-mod', 'orb-of-annulment': 'remove-mod',
      'vaal-orb': 'corrupt', 'fracturing-orb': 'fracture', 'artificers-orb': 'socket',
      'armourers-scrap': 'quality', 'blacksmiths-whetstone': 'quality', 'arcanists-etcher': 'quality', 'glassblowers-bauble': 'quality',
      'omen-of-sinistral-exaltation': 'modifier', 'omen-of-dextral-exaltation': 'modifier', 'omen-of-greater-exaltation': 'modifier',
    }
    const seen = new Set<string>()
    for (const [k, s] of allSteps()) {
      if (!s.currency || !(s.currency in expected)) continue
      seen.add(s.currency)
      expect(s.effect?.kind, `${k}: ${s.title}`).toBe(expected[s.currency])
    }
    // The fixtures must actually exercise the core orbs.
    for (const id of ['exalted-orb', 'divine-orb', 'chaos-orb', 'vaal-orb', 'orb-of-augmentation', 'regal-orb'])
      expect(seen.has(id), id).toBe(true)
  })

  it('quality steps go to 20%; steps without currency change nothing except Identify', () => {
    for (const [k, s] of allSteps()) {
      if (s.effect?.kind === 'quality') expect(s.effect.to, k).toBe(20)
      if (!s.currency) expect(s.effect?.kind, `${k}: ${s.title}`).toBe(/identify/i.test(s.title) ? 'identify' : 'none')
    }
  })

  it('essence steps add a guaranteed mod whose group exists in the mod DB and make the item rare', () => {
    let n = 0
    for (const [k, s] of allSteps()) {
      if (!s.currency?.startsWith('essence-')) continue
      n++
      expect(s.effect?.kind, k).toBe('guaranteed-mod')
      if (s.effect?.kind !== 'guaranteed-mod') continue
      expect(s.effect.modGroup && MOD_GROUPS.has(s.effect.modGroup), `${k}: ${s.effect.modGroup}`).toBe(true)
      expect(s.effect.toRarity).toBe('Rare')
    }
    expect(n).toBeGreaterThan(0)
  })

  it('greater / perfect orbs carry minTierBonus, plain ones do not', () => {
    for (const [k, s] of allSteps()) {
      if (s.effect?.kind !== 'add-mod' || !s.currency) continue
      const bonus = /^(greater|perfect)-/.test(s.currency)
      expect(!!s.effect.minTierBonus, `${k}: ${s.currency}`).toBe(bonus)
    }
  })

  it('Whittling: the omen is a modifier and the following Chaos Orb replaces the worst mod', () => {
    const a = analyze('rareFullFiller')
    const i = a.steps.findIndex((s) => s.currency === 'omen-of-whittling')
    if (i >= 0 && a.steps[i].effect?.kind === 'modifier') {
      expect(a.steps[i + 1].currency).toBe('chaos-orb')
      expect(a.steps[i + 1].effect).toEqual({ kind: 'replace-mod', target: 'worst' })
    } else {
      // No whittle line: the plain Chaos Orb is a random swap.
      const chaos = a.steps.find((s) => s.currency === 'chaos-orb')!
      expect(chaos.effect).toEqual({ kind: 'replace-mod', target: 'random' })
    }
  })

  it('directional omens set the side of the Exalt / Annul they modify', () => {
    for (const [k, a] of allAnalyses()) {
      a.steps.forEach((s, i) => {
        const m = s.currency?.match(/^omen-of-(sinistral|dextral)-(exaltation|annulment)$/)
        if (!m) return
        const side = m[1] === 'sinistral' ? 'prefix' : 'suffix'
        if (m[2] === 'annulment') {
          // Omen + Annulment are a single combined step.
          expect(s.effect, k).toEqual({ kind: 'remove-mod', target: 'random', side })
        } else {
          expect(s.effect?.kind, k).toBe('modifier')
          const ex = a.steps.slice(i + 1).find((x) => x.currency && /exalted-orb$/.test(x.currency))
          expect(ex?.effect && ex.effect.kind === 'add-mod' && ex.effect.side, k).toBe(side)
        }
      })
    }
  })

  it('steps whose currency is not bought ("Avoid"/"Don\'t") are branch avoid; nothing else is', () => {
    let n = 0
    for (const [k, a] of allAnalyses()) {
      const bought = new Set(a.shoppingList.map((b) => b.currency))
      for (const s of a.steps) {
        if (isDontUse(s.title)) {
          n++
          expect(s.branch, `${k}: ${s.title}`).toBe('avoid')
          if (s.currency) expect(bought.has(s.currency), k).toBe(false)
        } else expect(s.branch, `${k}: ${s.title}`).not.toBe('avoid')
      }
    }
    expect(n).toBeGreaterThan(0)
  })

  it('side-branch titles are alternative/optional, everything else main', () => {
    for (const [k, s] of allSteps()) {
      if (/^(alternative|or\b)/i.test(s.title)) expect(s.branch, `${k}: ${s.title}`).toBe('alternative')
      else if (/^(optional|later|consider)/i.test(s.title)) expect(s.branch, `${k}: ${s.title}`).toBe('optional')
      else if (!isDontUse(s.title)) expect(s.branch, `${k}: ${s.title}`).toBe('main')
      // Mirrors the shopping list: a non-main branch is exactly an optional-title step (or an avoid step).
      expect(s.branch === 'alternative' || s.branch === 'optional', s.title).toBe(isOptionalTitle(s.title))
    }
  })

  it('Normal line: Transmute -> Aug -> Regal goes Magic, stays, then Rare', () => {
    const a = analyze('normalHigh')
    const byId = (id: string) => a.steps.find((s) => s.currency === id)!.effect
    expect(byId('greater-orb-of-transmutation')).toEqual({ kind: 'add-mod', count: 1, toRarity: 'Magic', minTierBonus: true })
    const aug = byId('orb-of-augmentation')
    expect(aug).toEqual({ kind: 'add-mod', count: 1 })
    expect(aug && aug.kind === 'add-mod' ? aug.toRarity : 'x').toBeUndefined()
    expect(byId('regal-orb')).toEqual({ kind: 'add-mod', count: 1, toRarity: 'Rare' })
    const alch = a.steps.find((s) => s.currency === 'orb-of-alchemy')
    expect(alch?.effect).toEqual({ kind: 'add-mod', count: 4, toRarity: 'Rare' })
    expect(alch?.branch).toBe('alternative')
    for (const id of ['greater-orb-of-transmutation', 'orb-of-augmentation', 'regal-orb'])
      expect(a.steps.find((s) => s.currency === id)!.branch, id).toBe('main')
  })

  it('unidentified: the Identify step has an identify effect', () => {
    expect(analyze('rareUnidentified').steps[0].effect).toEqual({ kind: 'identify' })
  })
})

describe('applyPriceAwareness', () => {
  // Prices in Exalted Orbs, roughly the live snapshot that showed the problem.
  const PRICES = {
    exalts: {
      'omen-of-whittling': 513, 'chaos-orb': 7, 'fracturing-orb': 436, 'orb-of-annulment': 480,
      'omen-of-sinistral-annulment': 480, 'omen-of-sinistral-exaltation': 6.3, 'exalted-orb': 1,
      'perfect-exalted-orb': 289, 'armourers-scrap': 2.2, 'artificers-orb': 1.3, 'divine-orb': 226,
    } as Record<string, number>,
  }
  const titles = (a: Analysis) => a.steps.map((s) => s.title)
  const currencies = (a: Analysis) => a.steps.map((s) => s.currency)

  it('demotes Whittling + Chaos (~520 ex) on a ~218 ex item, keeping the omen with its Chaos', () => {
    const raw = analyze('rareFullFiller')
    expect(currencies(raw)).toContain('omen-of-whittling')
    const a = applyPriceAwareness(raw, PRICES, 218)
    const omen = a.steps.findIndex((s) => s.currency === 'omen-of-whittling')
    expect(omen).toBeGreaterThanOrEqual(0)
    expect(a.steps[omen].branch).toBe('optional')
    expect(a.steps[omen].title).toMatch(/^Optional \(pricey\): /)
    expect(a.steps[omen + 1].currency).toBe('chaos-orb')
    expect(a.steps[omen + 1].branch).toBe('optional')
    expect(a.steps[omen + 1].why).toMatch(/more than the item is worth/)
    // the 436 ex Fracturing Orb side step is dropped outright
    expect(currencies(a)).not.toContain('fracturing-orb')
    expect(a.shoppingList.map((b) => b.currency)).not.toContain('fracturing-orb')
    expect(a.shoppingList.find((b) => b.currency === 'omen-of-whittling')?.optional).toBe(true)
    // the expensive Annulment alternative goes too, together with its "then" Exalt
    expect(titles(a).some((t) => /^Alternative/i.test(t))).toBe(false)
    // nothing left on the main line -> sell as-is
    expect(a.verdict).toBe('sell-as-is')
    expect(a.steps[0]).toMatchObject({ title: 'Sell as-is', branch: 'main' })
    // input untouched
    expect(raw.steps.find((s) => s.currency === 'omen-of-whittling')?.branch).toBe('main')
  })

  it('drops a Fracturing Orb (436 ex) on a ~343 ex item but keeps the affordable main line', () => {
    const raw = analyze('rareOpen')
    expect(currencies(raw)).toContain('fracturing-orb')
    const a = applyPriceAwareness(raw, PRICES, 343)
    expect(currencies(a)).not.toContain('fracturing-orb')
    const omen = a.steps.findIndex((s) => s.effect?.kind === 'modifier')
    if (omen >= 0) expect(a.steps[omen + 1]?.effect?.kind).not.toBe('modifier')
    expect(a.steps.some((s) => (s.branch ?? 'main') === 'main' && s.currency === 'perfect-exalted-orb')).toBe(true)
    expect(a.verdict).toBe(raw.verdict)
  })

  it('changes nothing when currency is cheap relative to the item', () => {
    const raw = analyze('rareFullFiller')
    expect(applyPriceAwareness(raw, PRICES, 100_000)).toBe(raw)
  })

  it('changes nothing when prices or the item value are missing', () => {
    const raw = analyze('rareFullFiller')
    expect(applyPriceAwareness(raw, undefined, 218)).toBe(raw)
    expect(applyPriceAwareness(raw, { exalts: {} }, 218)).toBe(raw)
    expect(applyPriceAwareness(raw, PRICES, 0)).toBe(raw)
    expect(applyPriceAwareness(raw, PRICES, undefined)).toBe(raw)
    expect(applyPriceAwareness(raw, PRICES, Number.NaN)).toBe(raw)
  })

  it('never leaves an omen without the step it modifies', () => {
    for (const k of Object.keys(TEXT) as Key[]) {
      for (const v of [1, 5, 50, 500]) {
        const a = applyPriceAwareness(analyze(k), PRICES, v)
        a.steps.forEach((s, i) => {
          if (s.effect?.kind === 'modifier') expect(a.steps[i + 1], `${k}@${v}: ${s.title}`).toBeDefined()
        })
        // invariant shared with the plan builder: non-main branch <=> optional-style title
        for (const s of a.steps) if (s.branch === 'optional') expect(s.title, k).toMatch(/^(optional|later|consider)/i)
      }
    }
  })
})

describe('analyzeItem — recommends crafting whenever a sensible craft exists', () => {
  /** rarePremium with every value lowered to middling rolls (avg ~68% of range on the good mods). */
  const middlingText = TEXT.rarePremium
    .replace('+119', '+114').replace('+65', '+62').replace('+114 to maximum Mana', '+108 to maximum Mana')
    .replace('+45% to Fire', '+44% to Fire').replace('+45% to Cold', '+44% to Cold').replace('+45% to Lightning', '+43% to Lightning')

  it('strong rare (score >= 80) with an open slot: craft, flagged as a high-ceiling gamble', () => {
    const a = analyzeItem({ ...parseItemText(TEXT.rareOpen), quality: 20 })
    expect(a.score).toBeGreaterThanOrEqual(80)
    expect(a.verdict).toBe('craft')
    expect(a.summary).toMatch(/try crafting/i)
    expect(a.summary).toMatch(/Next step: add a mod with a Perfect Exalted Orb/)
    expect(a.summary).toMatch(/already valuable.*gamble with a high ceiling/i)
    expect(stepCurrencies(a)).toContain('perfect-exalted-orb')
  })

  it('every craft verdict says to try crafting and names the next step', () => {
    for (const k of ALL_KEYS) {
      const a = analyze(k)
      if (a.verdict !== 'craft') continue
      expect(a.summary, k).toMatch(/try crafting/i)
      expect(a.summary, k).toMatch(/Next step: /)
    }
  })

  it('perfect full rare: premium, and the summary does not push crafting', () => {
    const a = analyze('rarePremium')
    expect(a.verdict).toBe('premium')
    expect(a.summary).not.toMatch(/try crafting/i)
    expect(a.summary).toMatch(/nothing sensible is left to craft/i)
  })

  it('full rare with excellent mods but middling rolls: craft with a Divine (medium risk)', () => {
    const a = analyzeItem(parseItemText(middlingText))
    expect(a.verdict).toBe('craft')
    const div = a.steps.find((s) => s.currency === 'divine-orb')!
    expect(div.branch).toBe('main')
    expect(div.risk).toBe('medium')
    expect(a.summary).toMatch(/Next step: reroll values with a Divine Orb/)
  })

  it('full rare with filler and good mods: craft regardless of score', () => {
    const a = analyzeItem({ ...parseItemText(TEXT.rareFullFiller), quality: 20 })
    expect(a.verdict).toBe('craft')
    expect(a.summary).toMatch(/try crafting/i)
  })

  it('never recommends crafting on corrupted, mirrored, unique or vendor items', () => {
    for (const k of ['rareCorrupted', 'rareMirrored', 'unique', 'uniqueCorrupted', 'rareJunk', 'normalLow', 'magicNoGood'] as const) {
      const a = analyze(k)
      expect(a.verdict, k).not.toBe('craft')
      expect(a.summary, k).not.toMatch(/try crafting/i)
    }
  })
})

describe('applyPriceAwareness — cheaper Exalt tiers instead of giving up', () => {
  const PRICES = {
    exalts: {
      'exalted-orb': 1, 'greater-exalted-orb': 30, 'perfect-exalted-orb': 289, 'omen-of-sinistral-exaltation': 6.3,
      'fracturing-orb': 436, 'armourers-scrap': 2.2, 'artificers-orb': 1.3, 'divine-orb': 226,
    } as Record<string, number>,
  }

  it('cheap high-ilvl base with a great mod: Perfect Exalt drops to a regular Exalt and stays craft', () => {
    const raw = analyze('rareOpen')
    expect(raw.verdict).toBe('craft')
    expect(stepCurrencies(raw)).toContain('perfect-exalted-orb')
    const a = applyPriceAwareness(raw, PRICES, 5)
    expect(a.verdict).toBe('craft')
    const ids = stepCurrencies(a)
    expect(ids).not.toContain('perfect-exalted-orb')
    const ex = a.steps.find((s) => s.currency === 'exalted-orb')!
    expect(ex.branch).toBe('main')
    expect(ex.title).toMatch(/an Exalted Orb/)
    expect(ex.effect && ex.effect.kind === 'add-mod' && ex.effect.minTierBonus).toBeFalsy()
    expect(ex.why).toMatch(/Perfect Exalted Orb costs about 289 ex/)
    // the omen still sits right before the Exalt it modifies
    const i = a.steps.indexOf(ex)
    expect(a.steps[i - 1].effect?.kind).toBe('modifier')
    // shopping list follows the swap, summary names the cheaper orb
    const buys = a.shoppingList.map((b) => b.currency)
    expect(buys).toContain('exalted-orb')
    expect(buys).not.toContain('perfect-exalted-orb')
    expect(a.shoppingList.find((b) => b.currency === 'exalted-orb')?.optional).toBeUndefined()
    expect(a.summary).toMatch(/Next step: add a mod with an Exalted Orb/)
    expect(a.summary).toMatch(/try crafting/i)
  })

  it('picks the best affordable tier (Greater) when it fits', () => {
    // 4x upside limit on a 10 ex item = 40 ex: Perfect (295 with omen) no, Greater (36.3) yes.
    const a = applyPriceAwareness(analyze('rareOpen'), PRICES, 10)
    expect(a.verdict).toBe('craft')
    const g = a.steps.find((s) => s.currency === 'greater-exalted-orb')!
    expect(g.branch).toBe('main')
    expect(g.effect && g.effect.kind === 'add-mod' && g.effect.minTierBonus).toBe(true)
  })

  it('only gives up (sell-as-is) when even the cheapest tier is too expensive', () => {
    const pricey = { exalts: { ...PRICES.exalts, 'exalted-orb': 50, 'greater-exalted-orb': 120 } }
    const a = applyPriceAwareness(analyze('rareOpen'), pricey, 5)
    expect(a.verdict).toBe('sell-as-is')
    expect(a.steps[0]).toMatchObject({ title: 'Sell as-is', branch: 'main' })
    expect(a.summary).not.toMatch(/try crafting/i)
    expect(a.summary).toMatch(/list it as-is/i)
  })
})
