import { beforeAll, describe, expect, it } from 'vitest'
import { projectCraftValue, simulateEffect, type CraftProjection } from '../craft-value'
import { analyzeItem } from '../advisor'
import { parseItemText, matchMod } from '../parser'
import type { PriceSnapshot } from '../prices'
import { MODS } from '../../data/mods'
import type { Analysis, CraftStep, ItemClass, ParsedItem, StepEffect } from '../types'

// ---------------------------------------------------------------- fixtures

const TEXT = {
  normalHigh: `Item Class: Body Armours
Rarity: Normal
Expert Hexer's Robe
--------
Energy Shield: 150
--------
Item Level: 82`,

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

  rareTwoMods: `Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
+130 to maximum Life
+40% to Fire Resistance`,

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

  currency: `Item Class: Stackable Currency
Rarity: Currency
Exalted Orb
--------
Stack Size: 5/20`,
} as const

const PRICES: PriceSnapshot = {
  source: 'test',
  exalts: {
    'exalted-orb': 1,
    'greater-exalted-orb': 4,
    'perfect-exalted-orb': 40,
    'divine-orb': 200,
    'orb-of-transmutation': 0.1,
    'greater-orb-of-transmutation': 0.5,
    'orb-of-augmentation': 0.1,
    'regal-orb': 0.5,
    'greater-regal-orb': 2,
    'chaos-orb': 5,
    'orb-of-annulment': 10,
    'omen-of-greater-exaltation': 20,
    'omen-of-sinistral-exaltation': 10,
    'omen-of-whittling': 30,
    'vaal-orb': 1,
  },
  divineInExalts: 200,
  isFallback: false,
}

const analyse = (text: string): Analysis => analyzeItem(parseItemText(text))
const withSteps = (a: Analysis, steps: CraftStep[]): Analysis => ({ ...a, steps })
const st = (title: string, effect: StepEffect | undefined, currency?: string, branch?: CraftStep['branch']): CraftStep => ({
  title, why: '', risk: 'low', ...(currency ? { currency } : {}), ...(effect ? { effect } : {}), ...(branch ? { branch } : {}),
})

const affixes = (i: ParsedItem) => i.explicits.filter((m) => m.kind !== 'implicit' && m.kind !== 'enchant' && m.kind !== 'rune')
const sideCount = (i: ParsedItem) => {
  const a = affixes(i)
  return { p: a.filter((m) => m.kind === 'prefix').length, s: a.filter((m) => m.kind === 'suffix').length }
}

function checkInvariants(a: Analysis, p: CraftProjection) {
  expect(p.steps).toHaveLength(a.steps.length)
  expect(Number.isFinite(p.sellNowExalts) && p.sellNowExalts >= 0).toBe(true)
  expect(Number.isFinite(p.potentialExalts) && p.potentialExalts >= p.sellNowExalts).toBe(true)
  expect(p.summary.length).toBeGreaterThan(10)
  expect(p.samples).toBeGreaterThan(0)
  let lastMainCum = 0
  p.steps.forEach((s, i) => {
    expect(s.stepIndex).toBe(i)
    expect(Number.isFinite(s.costExalts) && s.costExalts >= 0).toBe(true)
    expect(Number.isFinite(s.cumulativeCostExalts) && s.cumulativeCostExalts >= s.costExalts - 1e-9).toBe(true)
    const branch = a.steps[i].branch ?? 'main'
    const effectKind = a.steps[i].effect?.kind
    // omens and finishing touches never carry a sell projection or a profit of their own
    if (effectKind === 'modifier') expect(s.kind).toBe('helper')
    if (effectKind === 'quality' || effectKind === 'socket' || effectKind === 'fracture') {
      if (s.kind === 'finishing') expect(s.worthIt).toBeUndefined()
    }
    if (s.kind === 'helper' || s.kind === 'finishing') {
      expect(s.expectedSellExalts).toBeUndefined()
      expect(s.expectedProfitExalts).toBeUndefined()
    }
    // the main line's running cost never goes down (finishing / helper rows sit beside it)
    if (branch === 'main' && s.kind !== 'helper' && s.kind !== 'finishing') {
      expect(s.cumulativeCostExalts).toBeGreaterThanOrEqual(lastMainCum - 1e-9)
      lastMainCum = s.cumulativeCostExalts
    }
    if (s.kind === 'helper') {
      // mirrors the step it modifies (or has no verdict)
      const next = p.steps[i + 1]
      if (s.worthIt !== undefined) expect(s.worthIt).toBe(next?.worthIt)
    } else if (s.expectedSellExalts !== undefined) {
      for (const n of [s.expectedSellExalts, s.bestCaseExalts!, s.worstCaseExalts!]) expect(Number.isFinite(n) && n >= 0).toBe(true)
      expect(s.worstCaseExalts!).toBeLessThanOrEqual(s.expectedSellExalts)
      expect(s.expectedSellExalts).toBeLessThanOrEqual(s.bestCaseExalts!)
      expect(Number.isFinite(s.expectedProfitExalts!)).toBe(true)
      expect(s.expectedProfitExalts!).toBeCloseTo(s.expectedSellExalts - p.sellNowExalts - s.cumulativeCostExalts, 0)
      expect(typeof s.worthIt).toBe('boolean')
    } else {
      expect(s.worthIt).toBeUndefined()
    }
  })
  if (p.bestStopIndex !== -1) {
    expect((a.steps[p.bestStopIndex].branch ?? 'main')).toBe('main')
    expect(p.steps[p.bestStopIndex].expectedSellExalts).toBeDefined()
  }
}

// ---------------------------------------------------------------- tests

describe('projectCraftValue: real advisor plans', () => {
  for (const [name, text] of Object.entries(TEXT)) {
    it(`${name}: invariants hold (or undefined for uncraftable)`, () => {
      const a = analyse(text)
      const p = projectCraftValue(a, PRICES)
      if (!p) return
      checkInvariants(a, p)
    })
  }

  it('is deterministic', () => {
    for (const text of [TEXT.rareOpen, TEXT.magicTwoGood, TEXT.normalHigh]) {
      const a = analyse(text)
      expect(projectCraftValue(a, PRICES)).toEqual(projectCraftValue(analyse(text), PRICES))
    }
  })

  it('projects the main crafting steps of a craftable rare', () => {
    const a = analyse(TEXT.rareOpen)
    const p = projectCraftValue(a, PRICES)!
    const projected = p.steps.filter((s, i) => (a.steps[i].branch ?? 'main') === 'main' && s.expectedSellExalts !== undefined)
    expect(projected.length).toBeGreaterThan(0)
  })

  it('does not project avoid steps (e.g. Vaal on a premium rare)', () => {
    const a = analyse(TEXT.rarePremium)
    const p = projectCraftValue(a, PRICES)!
    const avoid = a.steps.map((s, i) => [s, i] as const).filter(([s]) => s.branch === 'avoid')
    expect(avoid.length).toBeGreaterThan(0)
    for (const [, i] of avoid) {
      expect(p.steps[i].expectedSellExalts).toBeUndefined()
      expect(p.steps[i].worthIt).toBeUndefined()
      expect(p.steps[i].note).toMatch(/not recommended/i)
    }
  })

  it('Exalted Orb steps fill every open slot and cost one orb per slot', () => {
    // Greater Regal adds the 3rd mod; "Then add mods with Exalted Orbs" fills the remaining 3.
    const a = analyse(TEXT.magicTwoGood)
    const p = projectCraftValue(a, PRICES)!
    const i = a.steps.findIndex((s) => s.currency === 'exalted-orb' && s.effect?.kind === 'add-mod')
    expect(i).toBeGreaterThanOrEqual(0)
    expect(p.steps[i].costExalts).toBeCloseTo(3, 0)
    expect(p.steps[i].note).toMatch(/fills/i)
  })

  it('performance: a rare plan projects in well under 200 ms', () => {
    const a = analyse(TEXT.rareFullFiller)
    projectCraftValue(a, PRICES) // warm-up
    const t0 = performance.now()
    projectCraftValue(analyse(TEXT.rareOpenFiller), PRICES)
    projectCraftValue(a, PRICES)
    expect((performance.now() - t0) / 2).toBeLessThan(200)
  })
})

describe('projectCraftValue: returns undefined when nothing can be projected', () => {
  it.each(['rareCorrupted', 'rareMirrored', 'rareUnidentified', 'currency'] as const)('%s', (k) => {
    const a = analyse(TEXT[k])
    // Give it a plan anyway so only the item state decides.
    expect(projectCraftValue(withSteps(a, [st('Exalt', { kind: 'add-mod' }, 'exalted-orb')]), PRICES)).toBeUndefined()
  })

  it('no steps', () => {
    expect(projectCraftValue(withSteps(analyse(TEXT.rareOpen), []), PRICES)).toBeUndefined()
  })
})

describe('projectCraftValue: hand-built plans', () => {
  // Intermediate stages keep the crafting-base floor (listing-price), so blindly filling every slot
  // is not expected to beat the base on average; the Exalts should still add upside.
  it('a high-ilvl normal base plan (transmute -> aug -> regal -> exalt) keeps base value and adds upside', () => {
    const a = withSteps(analyse(TEXT.normalHigh), [
      st('Transmute', { kind: 'add-mod', toRarity: 'Magic' }, 'orb-of-transmutation'),
      st('Augment', { kind: 'add-mod' }, 'orb-of-augmentation'),
      st('Regal', { kind: 'add-mod', toRarity: 'Rare' }, 'regal-orb'),
      st('Exalt', { kind: 'add-mod' }, 'exalted-orb'),
    ])
    const p = projectCraftValue(a, PRICES)!
    checkInvariants(a, p)
    const e = p.steps.map((s) => s.expectedSellExalts!)
    expect(e.every((x) => x !== undefined)).toBe(true)
    expect(e.slice(0, 3).every((x) => x >= p.sellNowExalts)).toBe(true)
    expect(e[3]).toBeGreaterThan(0)
    expect(p.steps[3].bestCaseExalts!).toBeGreaterThan(e[2])
    expect(p.potentialExalts).toBeGreaterThanOrEqual(p.steps[3].bestCaseExalts!)
  })

  it('avoid and effect-less steps are not projected and do not move the main line', () => {
    const a = withSteps(analyse(TEXT.rareOpen), [
      st('Vaal it', { kind: 'corrupt' }, 'vaal-orb', 'avoid'),
      st('Mystery', undefined, 'chaos-orb'),
      st('Sell', { kind: 'none' }),
    ])
    const p = projectCraftValue(a, PRICES)!
    expect(p.steps[0].expectedSellExalts).toBeUndefined()
    expect(p.steps[0].note).toMatch(/not recommended/i)
    expect(p.steps[1].expectedSellExalts).toBeUndefined()
    expect(p.steps[1].worthIt).toBeUndefined()
    expect(p.steps[2].expectedSellExalts).toBe(p.sellNowExalts)
    // avoid cost is not on the main line; the effect-less main step still costs its currency
    expect(p.steps[2].cumulativeCostExalts).toBe(5)
  })

  it('Omen of Greater Exaltation makes the next Exalt add two mods (one fewer Exalt to fill)', () => {
    const base = analyse(TEXT.rareTwoMods) // 1P + 1S on a rare: 4 open slots
    const without = projectCraftValue(withSteps(base, [st('Exalt', { kind: 'add-mod' }, 'exalted-orb')]), PRICES)!
    const withOmen = projectCraftValue(withSteps(base, [
      st('Omen', { kind: 'modifier' }, 'omen-of-greater-exaltation'),
      st('Exalt', { kind: 'add-mod' }, 'exalted-orb'),
    ]), PRICES)!
    expect(without.steps[0].costExalts).toBeCloseTo(4, 0)
    // 3 Exalts + the omen, folded into the Exalt step
    expect(withOmen.steps[1].costExalts).toBeCloseTo(23, 0)
    expect(withOmen.steps[1].cumulativeCostExalts).toBeCloseTo(23, 0)
    // the omen row shows its own price but no verdict of its own
    expect(withOmen.steps[0].kind).toBe('helper')
    expect(withOmen.steps[0].costExalts).toBe(20)
    expect(withOmen.steps[0].expectedProfitExalts).toBeUndefined()
    expect(withOmen.steps[0].note).toMatch(/counted there/i)
    // a non-Exalt add-mod after the omen adds two mods in one go
    const single = projectCraftValue(withSteps(base, [
      st('Omen', { kind: 'modifier' }, 'omen-of-greater-exaltation'),
      st('Add', { kind: 'add-mod' }),
    ]), PRICES)!
    expect(single.steps[1].note).toMatch(/2 random mods/)
    // an optional omen still gets paid for by the step that relies on it
    const optional = projectCraftValue(withSteps(base, [
      st('Optional: omen', { kind: 'modifier' }, 'omen-of-greater-exaltation', 'optional'),
      st('Exalt', { kind: 'add-mod' }, 'exalted-orb'),
    ]), PRICES)!
    expect(optional.steps[1].costExalts).toBeCloseTo(23, 0)
  })

  it('"one cheap Exalt" steps use a single orb', () => {
    const p = projectCraftValue(withSteps(analyse(TEXT.rareTwoMods), [st('Optional: one cheap Exalted Orb gamble', { kind: 'add-mod' }, 'exalted-orb', 'optional')]), PRICES)!
    expect(p.steps[0].costExalts).toBe(1)
  })

  it('modifier steps inherit worthIt from the step they modify', () => {
    const a = withSteps(analyse(TEXT.rareOpen), [
      st('Omen', { kind: 'modifier' }, 'omen-of-sinistral-exaltation'),
      st('Exalt', { kind: 'add-mod', side: 'prefix' }, 'exalted-orb'),
    ])
    const p = projectCraftValue(a, PRICES)!
    expect(p.steps[0].worthIt).toBe(p.steps[1].worthIt)
    expect(p.steps[0].worthIt).toBeDefined()
    expect(p.steps[0].expectedSellExalts).toBeUndefined()
    expect(p.steps[0].expectedProfitExalts).toBeUndefined()
  })

  it('a directional omen is paid once per Exalt, inside the Exalt step', () => {
    const base = analyse(TEXT.rareTwoMods)
    const p = projectCraftValue(withSteps(base, [
      st('Omen', { kind: 'modifier' }, 'omen-of-sinistral-exaltation'),
      st('Exalt prefixes', { kind: 'add-mod', side: 'prefix' }, 'exalted-orb'),
    ]), PRICES)!
    // 2 open prefixes: 2 Exalts (1 each) + 2 omens (10 each)
    expect(p.steps[1].costExalts).toBeCloseTo(22, 0)
    expect(p.steps[1].cumulativeCostExalts).toBeCloseTo(22, 0)
    expect(p.steps[1].expectedProfitExalts).toBeCloseTo(p.steps[1].expectedSellExalts! - p.sellNowExalts - 22, 0)
  })

  it('an omen with nothing after it still costs, but gets no verdict', () => {
    const p = projectCraftValue(withSteps(analyse(TEXT.rareOpen), [
      st('Omen', { kind: 'modifier' }, 'omen-of-sinistral-exaltation'),
      st('Sell', { kind: 'none' }),
    ]), PRICES)!
    expect(p.steps[0].kind).toBe('helper')
    expect(p.steps[0].worthIt).toBeUndefined()
    expect(p.steps[1].cumulativeCostExalts).toBe(10)
  })

  it('quality, socket and fracture steps get no verdict and stay off the main line cost', () => {
    const a = withSteps(analyse(TEXT.rareTwoMods), [
      st('Fracture', { kind: 'fracture' }, 'fracturing-orb'),
      st('Exalt', { kind: 'add-mod' }, 'exalted-orb'),
      st('Quality', { kind: 'quality', to: 20 }, 'armourers-scrap'),
      st('Socket', { kind: 'socket' }, 'artificers-orb'),
    ])
    const prices: PriceSnapshot = { ...PRICES, exalts: { ...PRICES.exalts, 'fracturing-orb': 100, 'armourers-scrap': 2, 'artificers-orb': 3 } }
    const p = projectCraftValue(a, prices)!
    checkInvariants(a, p)
    for (const i of [0, 2, 3]) {
      expect(p.steps[i].kind).toBe('finishing')
      expect(p.steps[i].worthIt).toBeUndefined()
      expect(p.steps[i].expectedProfitExalts).toBeUndefined()
      expect(p.steps[i].note).toBeTruthy()
    }
    expect(p.steps[0].costExalts).toBe(100)
    expect(p.steps[0].note).toMatch(/protects a mod/i)
    expect(p.steps[2].note).toMatch(/use the item yourself/i)
    // the Exalt is judged on its own cost, not the Fracturing Orb's
    expect(p.steps[1].kind).toBe('value')
    expect(p.steps[1].cumulativeCostExalts).toBeCloseTo(p.steps[1].costExalts, 1)
    // finishing rows report what you'd have spent through them
    expect(p.steps[2].cumulativeCostExalts).toBeCloseTo(p.steps[1].cumulativeCostExalts + 2, 1)
    // only value rows can be the best stop
    expect(p.bestStopIndex === -1 || p.bestStopIndex === 1).toBe(true)
  })

  it('alternative steps start from the state before the main step they replace', () => {
    const a = withSteps(analyse(TEXT.magicOneGoodOpen), [
      st('Regal', { kind: 'add-mod', toRarity: 'Rare' }, 'regal-orb'),
      st('Or: essence', { kind: 'guaranteed-mod', modGroup: 'FireResistance', toRarity: 'Rare' }, 'regal-orb', 'alternative'),
    ])
    const p = projectCraftValue(a, PRICES)!
    checkInvariants(a, p)
    expect(p.steps[1].cumulativeCostExalts).toBe(0.5) // not regal + essence
  })
})

describe('simulateEffect (sampling rules)', () => {
  let magic: Analysis
  let rare: Analysis
  beforeAll(() => {
    magic = analyse(TEXT.magicOneGoodOpen)
    rare = analyse(TEXT.rareOpen)
  })

  it('add-mod on a magic item fills the open suffix and never exceeds 1 prefix / 1 suffix', () => {
    const out = simulateEffect(magic, { kind: 'add-mod', count: 3 }, { samples: 60 })
    expect(out).toHaveLength(60)
    for (const i of out) {
      expect(affixes(i)).toHaveLength(2)
      expect(sideCount(i)).toEqual({ p: 1, s: 1 })
      expect(i.rarity).toBe('Magic')
    }
    // the input item is untouched
    expect(affixes(magic.item)).toHaveLength(1)
  })

  it('add-mod on a full magic item changes nothing', () => {
    const full = analyse(TEXT.magicTwoGood)
    for (const i of simulateEffect(full, { kind: 'add-mod' }, { samples: 10 })) expect(affixes(i)).toHaveLength(2)
  })

  it('rare cap of 3 prefixes / 3 suffixes is respected', () => {
    for (const i of simulateEffect(rare, { kind: 'add-mod', count: 6 }, { samples: 60 })) {
      const c = sideCount(i)
      expect(c.p).toBeLessThanOrEqual(3)
      expect(c.s).toBeLessThanOrEqual(3)
      expect(affixes(i).length).toBe(6)
    }
  })

  it('fill mode tops up every open slot', () => {
    for (const i of simulateEffect(analyse(TEXT.rareTwoMods), { kind: 'add-mod' }, { samples: 20, fill: true }))
      expect(sideCount(i)).toEqual({ p: 3, s: 3 })
  })

  it('side is respected', () => {
    for (const side of ['prefix', 'suffix'] as const) {
      for (const i of simulateEffect(rare, { kind: 'add-mod', side }, { samples: 40 })) {
        const added = affixes(i).filter((m) => !rare.item.explicits.includes(m))
        expect(added).toHaveLength(1)
        expect(added[0].kind).toBe(side)
      }
    }
  })

  it('upgrades rarity (transmute / regal) and respects item level for tiers', () => {
    const normal = analyse(TEXT.normalHigh)
    const magicOut = simulateEffect(normal, { kind: 'add-mod', toRarity: 'Magic' }, { samples: 40 })
    for (const i of magicOut) {
      expect(i.rarity).toBe('Magic')
      expect(affixes(i)).toHaveLength(1)
      const m = affixes(i)[0]
      const def = MODS.find((d) => d.id === m.modId)!
      expect(def.tiers.find((t) => t.tier === m.tier)!.ilvl).toBeLessThanOrEqual(82)
    }
    for (const i of simulateEffect(magic, { kind: 'add-mod', toRarity: 'Rare' }, { samples: 20 })) {
      expect(i.rarity).toBe('Rare')
      expect(affixes(i)).toHaveLength(2)
    }
  })

  it('minTierBonus only rolls tiers with modifier level >= the threshold', () => {
    for (const i of simulateEffect(rare, { kind: 'add-mod', minTierBonus: true }, { samples: 40, minLevel: 50 })) {
      const m = affixes(i).find((x) => !rare.item.explicits.includes(x))!
      const def = MODS.find((d) => d.id === m.modId)!
      expect(def.tiers.find((t) => t.tier === m.tier)!.ilvl).toBeGreaterThanOrEqual(50)
    }
  })

  it('generated mods are recognised by analyzeItem and read back by the parser', () => {
    const classes: [ItemClass, string][] = [
      ['Boots', TEXT.rareTwoMods],
      ['Ring', TEXT.rareFullLowRolls],
    ]
    for (const [cls, text] of classes) {
      const base = analyse(text)
      const empty = analyzeItem({ ...base.item, explicits: [] })
      for (const i of simulateEffect(empty, { kind: 'add-mod', count: 6 }, { samples: 30 })) {
        const a = analyzeItem(i)
        for (const m of affixes(i)) {
          const as = a.mods.find((x) => x.mod === m)!
          expect(as.def?.id).toBe(m.modId)
          expect(as.rating).not.toBe('unknown')
          const def = MODS.find((d) => d.id === m.modId)!
          if ((def.template.match(/#/g) ?? []).length === m.values.length) {
            const back = matchMod(m.text, cls)
            expect(back?.def.group, m.text).toBe(def.group)
          }
          const t = def.tiers.find((x) => x.tier === m.tier)!
          expect(m.values[0]).toBeGreaterThanOrEqual(Math.min(t.min, t.max))
          expect(m.values[0]).toBeLessThanOrEqual(Math.max(t.min, t.max))
        }
      }
    }
  })

  it('remove-mod worst removes the lowest-rated mod', () => {
    const a = analyse(TEXT.rareFullFiller)
    const rank: Record<string, number> = { filler: 0, ok: 1, unknown: 2, good: 3, great: 4 }
    const minRank = Math.min(...a.mods.filter((m) => affixes(a.item).includes(m.mod)).map((m) => rank[m.rating]))
    const out = simulateEffect(a, { kind: 'remove-mod', target: 'worst' }, { samples: 10 })
    for (const i of out) {
      expect(affixes(i)).toHaveLength(5)
      const removed = a.item.explicits.filter((m) => !i.explicits.includes(m))
      expect(removed).toHaveLength(1)
      expect(rank[a.mods.find((m) => m.mod === removed[0])!.rating]).toBe(minRank)
    }
    // always the same mod
    expect(new Set(out.map((i) => a.item.explicits.find((m) => !i.explicits.includes(m))!.text)).size).toBe(1)
  })

  it('remove-mod honours the side and never removes fractured mods', () => {
    const a = analyse(TEXT.rareFullFiller)
    for (const i of simulateEffect(a, { kind: 'remove-mod', target: 'random', side: 'suffix' }, { samples: 30 }))
      expect(sideCount(i)).toEqual({ p: 3, s: 2 })
    const fr = analyzeItem({ ...a.item, explicits: a.item.explicits.map((m, k) => (k === 0 ? { ...m, fractured: true } : m)) })
    for (const i of simulateEffect(fr, { kind: 'remove-mod', target: 'random' }, { samples: 30 }))
      expect(i.explicits[0].fractured).toBe(true)
  })

  it('replace-mod keeps the mod count on a full rare', () => {
    const a = analyse(TEXT.rareFullFiller)
    for (const i of simulateEffect(a, { kind: 'replace-mod', target: 'random' }, { samples: 30 })) {
      expect(affixes(i)).toHaveLength(6)
      expect(sideCount(i).p).toBeLessThanOrEqual(3)
      expect(sideCount(i).s).toBeLessThanOrEqual(3)
    }
  })

  it('reroll-values keeps every mod and tier and stays inside the tier range', () => {
    const a = analyse(TEXT.rareFullLowRolls)
    const out = simulateEffect(a, { kind: 'reroll-values' }, { samples: 40 })
    let changed = 0
    for (const i of out) {
      expect(affixes(i)).toHaveLength(affixes(a.item).length)
      i.explicits.forEach((m, k) => {
        const orig = a.item.explicits[k]
        const def = MODS.find((d) => d.id === (m.modId ?? orig.modId))
        if (!def) return
        expect(m.modId).toBe(def.id)
        const t = def.tiers.find((x) => x.tier === m.tier)!
        expect(t).toBeDefined()
        expect(m.values[0]).toBeGreaterThanOrEqual(Math.min(t.min, t.max))
        expect(m.values[0]).toBeLessThanOrEqual(Math.max(t.min, t.max))
        if (m.values[0] !== orig.values[0]) changed++
      })
    }
    expect(changed).toBeGreaterThan(0)
  })

  it('reroll-all makes a rare with 4-6 mods; quality, socket and fracture change only their part', () => {
    for (const i of simulateEffect(analyse(TEXT.normalHigh), { kind: 'reroll-all' }, { samples: 30 })) {
      expect(i.rarity).toBe('Rare')
      expect(affixes(i).length).toBeGreaterThanOrEqual(4)
      expect(affixes(i).length).toBeLessThanOrEqual(6)
    }
    expect(simulateEffect(rare, { kind: 'quality', to: 20 }, { samples: 1 })[0].quality).toBe(20)
    expect(simulateEffect(rare, { kind: 'socket' }, { samples: 1 })[0].sockets).toBe((rare.item.sockets ?? 0) + 1)
    const fr = simulateEffect(rare, { kind: 'fracture' }, { samples: 1 })[0]
    expect(fr.explicits.filter((m) => m.fractured)).toHaveLength(1)
    expect(simulateEffect(rare, { kind: 'identify' })).toEqual([])
    expect(simulateEffect(rare, { kind: 'corrupt' })).toEqual([])
  })

  it('guaranteed-mod adds the requested group and upgrades rarity', () => {
    for (const i of simulateEffect(magic, { kind: 'guaranteed-mod', modGroup: 'FireResistance', toRarity: 'Rare' }, { samples: 10 })) {
      expect(i.rarity).toBe('Rare')
      const added = affixes(i).filter((m) => !magic.item.explicits.includes(m))
      expect(added).toHaveLength(1)
      expect(MODS.find((d) => d.id === added[0].modId)!.group).toBe('FireResistance')
    }
  })
})

describe('projectCraftValue: craft recommendation', () => {
  it('recommends crafting a strong rare with open slots', () => {
    const a = analyse(TEXT.rareOpen)
    const p = projectCraftValue(a, PRICES)!
    expect(p.recommendCraft).toBe(true)
    expect(p.expectedProfitExalts!).toBeGreaterThan(0)
    expect(p.upsideExalts!).toBeGreaterThanOrEqual(p.expectedProfitExalts!)
    expect(p.recommendStopIndex!).toBeGreaterThanOrEqual(0)
    expect(p.steps[p.recommendStopIndex!].expectedSellExalts).toBeDefined()
    expect(p.firstStepIndex!).toBeGreaterThanOrEqual(0)
    expect(p.firstStepIndex!).toBeLessThanOrEqual(p.recommendStopIndex!)
  })

  it('does not recommend crafting a full, near-perfect item', () => {
    const a = analyse(TEXT.rarePremium)
    const p = projectCraftValue(a, PRICES)!
    expect(p.recommendCraft).toBe(false)
    expect(p.recommendStopIndex).toBe(-1)
  })
})
