import { describe, expect, it } from 'vitest'
import {
  divineRate,
  estimateListingPrice,
  lookupUniquePrice,
  roundDivines,
  roundExalts,
  scoreToExalts,
  type ListingEstimate,
} from '../listing-price'
import { fallbackPrices, type PriceSnapshot } from '../prices'
import { parseItemText } from '../parser'
import { analyzeItem } from '../advisor'
import type { Analysis, ModAssessment, ModKind, ParsedItem, Rarity, Verdict } from '../types'

// ---------------------------------------------------------------- helpers

const NOTE_RE = /^~price \d+(\.5)? (exalted|divine)$/

function snap(over: Partial<PriceSnapshot> = {}): PriceSnapshot {
  return {
    source: 'test',
    exalts: { 'exalted-orb': 1, 'divine-orb': 200 },
    divineInExalts: 200,
    isFallback: false,
    ...over,
  }
}

function mkItem(over: Partial<ParsedItem> = {}): ParsedItem {
  return {
    rarity: 'Rare',
    name: 'Test Thing',
    baseType: 'Expert Leather Vest',
    itemClass: 'Body Armour',
    itemLevel: 75,
    corrupted: false,
    mirrored: false,
    unidentified: false,
    requirements: {},
    implicits: [],
    explicits: [],
    rawText: '',
    unparsed: [],
    ...over,
  }
}

function mkMod(rating: ModAssessment['rating'], kind: ModKind = 'prefix', rollQuality?: number): ModAssessment {
  return { mod: { text: `${rating} ${kind}`, kind, values: [] }, rating, comment: '', ...(rollQuality === undefined ? {} : { rollQuality }) }
}

function mkAnalysis(opts: { item?: Partial<ParsedItem>; score?: number; verdict?: Verdict; mods?: ModAssessment[] } = {}): Analysis {
  return {
    item: mkItem(opts.item),
    score: opts.score ?? 50,
    verdict: opts.verdict ?? 'sell-as-is',
    summary: '',
    openPrefixes: 0,
    openSuffixes: 0,
    mods: opts.mods ?? [],
    steps: [],
    shoppingList: [],
    targetMods: [],
    tradeTips: [],
    warnings: [],
  }
}

/** Parse the note and check it agrees with listIn and suggestExalts. */
function checkNote(e: ListingEstimate, div: number) {
  expect(e.note).toMatch(NOTE_RE)
  const m = NOTE_RE.exec(e.note)!
  const amount = Number(e.note.split(' ')[1])
  expect(m[2]).toBe(e.listIn === 'divine-orb' ? 'divine' : 'exalted')
  if (e.listIn === 'divine-orb') expect(amount * div).toBeCloseTo(e.suggestExalts, 6)
  else expect(amount).toBe(e.suggestExalts)
}

function checkInvariants(e: ListingEstimate | undefined, div: number) {
  expect(e).toBeDefined()
  const est = e!
  for (const v of [est.lowExalts, est.suggestExalts, est.highExalts]) {
    expect(Number.isFinite(v)).toBe(true)
    expect(v).toBeGreaterThan(0)
  }
  expect(est.lowExalts).toBeLessThanOrEqual(est.suggestExalts)
  expect(est.suggestExalts).toBeLessThanOrEqual(est.highExalts)
  expect(['market', 'estimate', 'rough']).toContain(est.confidence)
  expect(est.basis).toBeTruthy()
  expect(Array.isArray(est.notes)).toBe(true)
  if (est.listIn === 'divine-orb') expect(est.suggestExalts).toBeGreaterThanOrEqual(0.75 * div - 1e-9)
  else expect(est.suggestExalts).toBeLessThanOrEqual(0.75 * div + 5) // rounding to 5s/10s may nudge it up
  checkNote(est, div)
}

const MOD_MIXES: Record<string, ModAssessment[]> = {
  none: [],
  fillers: [mkMod('filler', 'prefix'), mkMod('ok', 'suffix')],
  twoGreat: [mkMod('great', 'prefix', 90), mkMod('great', 'suffix', 80), mkMod('ok', 'suffix')],
  manyGood: [mkMod('good', 'prefix', 50), mkMod('good', 'prefix', 40), mkMod('good', 'suffix', 60), mkMod('good', 'suffix', 70)],
  perfect: [
    mkMod('great', 'prefix', 100),
    mkMod('great', 'prefix', 100),
    mkMod('great', 'prefix', 100),
    mkMod('great', 'suffix', 100),
    mkMod('great', 'suffix', 100),
    mkMod('great', 'suffix', 100),
  ],
  bottomRolls: [mkMod('great', 'prefix', 0), mkMod('good', 'suffix', 0)],
  weirdRolls: [mkMod('great', 'prefix', NaN), mkMod('good', 'suffix', 250), mkMod('good', 'suffix', -40)],
  mostlyUnknown: [mkMod('unknown', 'unknown'), mkMod('unknown', 'unknown'), mkMod('good', 'prefix', 50)],
  implicitsOnly: [mkMod('great', 'implicit', 100), mkMod('great', 'enchant', 100), mkMod('great', 'rune', 100)],
}

// ---------------------------------------------------------------- helpers under test

describe('divineRate', () => {
  it('prefers divineInExalts, then the divine-orb value, then a default', () => {
    expect(divineRate(snap({ divineInExalts: 250 }))).toBe(250)
    expect(divineRate(snap({ divineInExalts: undefined, exalts: { 'divine-orb': 300 } }))).toBe(300)
    expect(divineRate(snap({ divineInExalts: undefined, exalts: {} }))).toBe(200)
    expect(divineRate(undefined)).toBe(200)
  })

  it('never returns NaN, zero or negative', () => {
    for (const d of [NaN, 0, -5, Infinity]) {
      const r = divineRate(snap({ divineInExalts: d, exalts: {} }))
      expect(Number.isFinite(r)).toBe(true)
      expect(r).toBeGreaterThan(0)
    }
  })

  it('falls back to the divine-orb value when divineInExalts is invalid', () => {
    expect(divineRate(snap({ divineInExalts: 0, exalts: { 'divine-orb': 300 } }))).toBe(300)
    expect(divineRate(snap({ divineInExalts: NaN, exalts: { 'divine-orb': 300 } }))).toBe(300)
  })
})

describe('lookupUniquePrice', () => {
  const prices = snap({ uniques: { Headhunter: 5000, "Atziri's Step": 40, 'Bad Entry': 0, "Kaom's Heart": NaN } })

  it('finds exact names', () => {
    expect(lookupUniquePrice('Headhunter', prices)).toEqual({ name: 'Headhunter', exalts: 5000 })
  })

  it('is case-insensitive and normalises apostrophes', () => {
    expect(lookupUniquePrice('HEADHUNTER', prices)).toEqual({ name: 'Headhunter', exalts: 5000 })
    expect(lookupUniquePrice('atziri\u2019s step', prices)).toEqual({ name: "Atziri's Step", exalts: 40 })
    expect(lookupUniquePrice('Atziri\u2018s Step', prices)?.exalts).toBe(40)
    expect(lookupUniquePrice('Atziris Step', prices)?.exalts).toBe(40)
    expect(lookupUniquePrice('  Atziri\u2019s   Step ', prices)?.exalts).toBe(40)
  })

  it('prefers an exact match over a normalised one', () => {
    const p = snap({ uniques: { Foo: 10, foo: 20 } })
    expect(lookupUniquePrice('foo', p)?.exalts).toBe(20)
    expect(lookupUniquePrice('Foo', p)?.exalts).toBe(10)
  })

  it('returns undefined for unknown, empty, invalid-priced or missing tables', () => {
    expect(lookupUniquePrice('Mageblood', prices)).toBeUndefined()
    expect(lookupUniquePrice(undefined, prices)).toBeUndefined()
    expect(lookupUniquePrice('', prices)).toBeUndefined()
    expect(lookupUniquePrice("'''", prices)).toBeUndefined()
    expect(lookupUniquePrice('Bad Entry', prices)).toBeUndefined()
    expect(lookupUniquePrice("Kaom's Heart", prices)).toBeUndefined()
    expect(lookupUniquePrice('Headhunter', snap())).toBeUndefined()
  })
})

describe('scoreToExalts', () => {
  it('hits the anchor points', () => {
    expect(scoreToExalts(0, 200)).toBeCloseTo(0.5, 6)
    expect(scoreToExalts(25, 200)).toBeCloseTo(1, 6)
    expect(scoreToExalts(70, 200)).toBeCloseTo(50, 6)
    expect(scoreToExalts(80, 200)).toBeCloseTo(200, 6)
    expect(scoreToExalts(90, 200)).toBeCloseTo(800, 6)
    expect(scoreToExalts(100, 200)).toBeCloseTo(4000, 6)
    expect(scoreToExalts(100, 300)).toBeCloseTo(6000, 6)
  })

  it('is monotonic non-decreasing in score for realistic divine rates', () => {
    for (const div of [60, 100, 200, 225.9, 400, 1000]) {
      let prev = -Infinity
      for (let s = -10; s <= 110; s += 0.5) {
        const v = scoreToExalts(s, div)
        expect(Number.isFinite(v)).toBe(true)
        expect(v).toBeGreaterThan(0)
        expect(v).toBeGreaterThanOrEqual(prev - 1e-9)
        prev = v
      }
    }
  })

  it('clamps out-of-range and non-finite scores', () => {
    expect(scoreToExalts(-50, 200)).toBe(scoreToExalts(0, 200))
    expect(scoreToExalts(500, 200)).toBe(scoreToExalts(100, 200))
    expect(scoreToExalts(NaN, 200)).toBe(scoreToExalts(0, 200))
    expect(scoreToExalts(Infinity, 200)).toBe(scoreToExalts(0, 200))
  })
})

describe('roundExalts / roundDivines', () => {
  it('rounds exalts to whole, 5s above 50, 10s above 150, minimum 1', () => {
    expect(roundExalts(0.2)).toBe(1)
    expect(roundExalts(1)).toBe(1)
    expect(roundExalts(NaN)).toBe(1)
    expect(roundExalts(-3)).toBe(1)
    expect(roundExalts(Infinity)).toBe(1)
    expect(roundExalts(7.4)).toBe(7)
    expect(roundExalts(49.6)).toBe(50)
    expect(roundExalts(62)).toBe(60)
    expect(roundExalts(63)).toBe(65)
    expect(roundExalts(151)).toBe(150)
    expect(roundExalts(1234)).toBe(1230)
  })

  it('rounds divines to halves below 5, whole above, minimum 0.5', () => {
    expect(roundDivines(0.1)).toBe(0.5)
    expect(roundDivines(NaN)).toBe(0.5)
    expect(roundDivines(-1)).toBe(0.5)
    expect(roundDivines(0.75)).toBe(1)
    expect(roundDivines(1.2)).toBe(1)
    expect(roundDivines(1.3)).toBe(1.5)
    expect(roundDivines(4.6)).toBe(4.5)
    expect(roundDivines(5.4)).toBe(5)
    expect(roundDivines(12.6)).toBe(13)
  })
})

// ---------------------------------------------------------------- estimateListingPrice

describe('estimateListingPrice: not listable', () => {
  it.each<Rarity>(['Currency', 'Gem', 'Unknown'])('returns undefined for %s rarity', (rarity) => {
    expect(estimateListingPrice(mkAnalysis({ item: { rarity }, score: 90 }), snap())).toBeUndefined()
  })

  it.each<Rarity>(['Normal', 'Magic', 'Rare', 'Unique'])("returns undefined for a 'vendor' verdict (%s)", (rarity) => {
    // item level 70 and no open slots: not a crafting base either
    expect(estimateListingPrice(mkAnalysis({ item: { rarity, itemLevel: 70 }, verdict: 'vendor' }), snap())).toBeUndefined()
  })

  it('returns undefined when there is no item', () => {
    expect(estimateListingPrice({ ...mkAnalysis(), item: undefined } as unknown as Analysis, snap())).toBeUndefined()
  })
})

describe('estimateListingPrice: invariants', () => {
  const rarities: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique']
  const verdicts: Verdict[] = ['sell-as-is', 'craft', 'premium']

  for (const div of [80, 200, 225.9, 500]) {
    it(`holds across scores, rarities and mod mixes (div ${div})`, () => {
      const prices = snap({ divineInExalts: div, exalts: { 'divine-orb': div, 'exalted-orb': 1 } })
      let n = 0
      for (let score = 0; score <= 100; score += 1) {
        for (const [mixName, mods] of Object.entries(MOD_MIXES)) {
          const rarity = rarities[(score + mixName.length) % rarities.length]
          const item: Partial<ParsedItem> = {
            rarity,
            itemLevel: score % 3 === 0 ? 82 : 60,
            corrupted: score % 7 === 0,
            mirrored: score % 11 === 0,
            unidentified: score % 13 === 0,
          }
          const e = estimateListingPrice(mkAnalysis({ item, score, mods, verdict: verdicts[score % 3] }), prices)
          checkInvariants(e, div)
          n++
        }
      }
      expect(n).toBeGreaterThan(800)
    })
  }

  it('holds for market-priced uniques across a wide price range', () => {
    for (const div of [100, 200, 225.9]) {
      for (let market = 0.01; market < 100_000; market *= 1.37) {
        const prices = snap({ divineInExalts: div, uniques: { Thing: market } })
        checkInvariants(estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'Thing' } }), prices), div)
      }
    }
  })

  it('is non-decreasing in score for the same item', () => {
    for (const mods of Object.values(MOD_MIXES)) {
      let prev = 0
      for (let score = 0; score <= 100; score++) {
        const e = estimateListingPrice(mkAnalysis({ score, mods }), snap())!
        expect(e.suggestExalts).toBeGreaterThanOrEqual(prev)
        prev = e.suggestExalts
      }
    }
  })

  it('does not produce NaN for a NaN / infinite score or junk mods', () => {
    for (const score of [NaN, Infinity, -Infinity, -20, 1e9]) {
      const e = estimateListingPrice(mkAnalysis({ score, mods: MOD_MIXES.weirdRolls }), snap())
      checkInvariants(e, 200)
      expect(e!.basis).not.toMatch(/NaN|Infinity/)
    }
    const noMods = { ...mkAnalysis(), mods: undefined } as unknown as Analysis
    checkInvariants(estimateListingPrice(noMods, snap()), 200)
  })

  it('lists in divines once the price reaches 0.75 div', () => {
    const div = 200
    const at = (market: number) =>
      estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'U' } }), snap({ uniques: { U: market } }))!
    // centre = 0.95 x market
    expect(at(140 / 0.95).listIn).toBe('exalted-orb')
    expect(at(149 / 0.95).listIn).toBe('exalted-orb')
    expect(at((0.75 * div) / 0.95).listIn).toBe('divine-orb')
    expect(at(400).listIn).toBe('divine-orb')
    expect(at(400).note).toBe('~price 2 divine')
    expect(at(400).suggestExalts).toBe(2 * div)
  })
})

describe('estimateListingPrice: uniques', () => {
  it("uses the market price with 'market' confidence and a slight undercut", () => {
    for (const [market, expected] of [
      [20, 19],
      [40, 38],
      [100, 95],
    ] as const) {
      const e = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'Thing' } }), snap({ uniques: { Thing: market } }))!
      expect(e.confidence).toBe('market')
      expect(e.suggestExalts).toBe(expected)
      expect(e.suggestExalts).toBeCloseTo(market * 0.95, 0)
      expect(e.listIn).toBe('exalted-orb')
      expect(e.note).toBe(`~price ${expected} exalted`)
      expect(e.basis).toContain('Thing')
      expect(e.lowExalts).toBeLessThan(e.suggestExalts)
      expect(e.highExalts).toBeGreaterThan(e.suggestExalts)
    }
  })

  it('matches unique names case- and apostrophe-insensitively', () => {
    const prices = snap({ uniques: { "Atziri's Step": 40 } })
    for (const name of ['Atziri\u2019s Step', "ATZIRI'S STEP", 'atziris step']) {
      const e = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name } }), prices)!
      expect(e.confidence).toBe('market')
      expect(e.suggestExalts).toBe(38)
      expect(e.basis).toContain("Atziri's Step")
    }
  })

  it("falls back to a 'rough' score-based guess without a market price", () => {
    const e = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'Unpriced' }, score: 60 }), snap({ uniques: { Other: 10 } }))!
    expect(e.confidence).toBe('rough')
    expect(e.notes.some((n) => n.includes('Unpriced'))).toBe(true)
    const noTable = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'Unpriced' }, score: 60 }), snap())!
    expect(noTable.confidence).toBe('rough')
    const noName = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: undefined }, score: 60 }), snap())!
    expect(noName.confidence).toBe('rough')
    checkInvariants(noName, 200)
  })

  it('corruption lowers an unpriced unique and adds a note', () => {
    const clean = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'X' }, score: 75 }), snap())!
    const corr = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'X', corrupted: true }, score: 75 }), snap())!
    expect(corr.suggestExalts).toBeLessThan(clean.suggestExalts)
    expect(corr.notes.some((n) => /corrupt/i.test(n))).toBe(true)
    expect(clean.notes.some((n) => /corrupt/i.test(n))).toBe(false)
  })

  it('a corrupted market-priced unique gets a warning note', () => {
    const e = estimateListingPrice(mkAnalysis({ item: { rarity: 'Unique', name: 'T', corrupted: true } }), snap({ uniques: { T: 50 } }))!
    expect(e.confidence).toBe('market')
    expect(e.notes.some((n) => /corrupt/i.test(n))).toBe(true)
  })
})

describe('estimateListingPrice: rares and others', () => {
  const great = MOD_MIXES.twoGreat

  it("gives an 'estimate' for identified items with matched mods", () => {
    const e = estimateListingPrice(mkAnalysis({ score: 60, mods: great }), snap())!
    expect(e.confidence).toBe('estimate')
    expect(e.basis).toMatch(/2 great mods/)
    expect(e.notes).toContain('Check the trade site for similar items before listing.')
  })

  it('great mods and better rolls raise the price', () => {
    const base = estimateListingPrice(mkAnalysis({ score: 60, mods: MOD_MIXES.fillers }), snap())!
    const withGreat = estimateListingPrice(mkAnalysis({ score: 60, mods: MOD_MIXES.perfect }), snap())!
    const bottom = estimateListingPrice(mkAnalysis({ score: 60, mods: [mkMod('great', 'prefix', 0)] }), snap())!
    const top = estimateListingPrice(mkAnalysis({ score: 60, mods: [mkMod('great', 'prefix', 100)] }), snap())!
    expect(withGreat.suggestExalts).toBeGreaterThan(base.suggestExalts)
    expect(top.suggestExalts).toBeGreaterThan(bottom.suggestExalts)
  })

  it("is 'rough' when unidentified or most mods are unknown", () => {
    const unid = estimateListingPrice(mkAnalysis({ item: { unidentified: true }, score: 50 }), snap())!
    expect(unid.confidence).toBe('rough')
    expect(unid.notes.some((n) => /unidentified/i.test(n))).toBe(true)
    const unk = estimateListingPrice(mkAnalysis({ score: 50, mods: MOD_MIXES.mostlyUnknown }), snap())!
    expect(unk.confidence).toBe('rough')
  })

  it('corruption lowers the price and adds a note', () => {
    for (const score of [30, 60, 75, 90]) {
      const clean = estimateListingPrice(mkAnalysis({ score, mods: great }), snap())!
      const corr = estimateListingPrice(mkAnalysis({ score, mods: great, item: { corrupted: true } }), snap())!
      expect(corr.suggestExalts).toBeLessThan(clean.suggestExalts)
      expect(corr.notes.some((n) => /corrupt/i.test(n))).toBe(true)
      expect(clean.notes.some((n) => /corrupt/i.test(n))).toBe(false)
    }
  })

  it('values a high item level normal/magic base as a crafting base', () => {
    for (const rarity of ['Normal', 'Magic'] as const) {
      const e = estimateListingPrice(mkAnalysis({ item: { rarity, itemLevel: 82 }, score: 10 }), snap())!
      expect(e.suggestExalts).toBeGreaterThanOrEqual(5)
      expect(e.notes.some((n) => n.includes('crafting base'))).toBe(true)
      const low = estimateListingPrice(mkAnalysis({ item: { rarity, itemLevel: 70 }, score: 10 }), snap())!
      expect(low.notes.some((n) => n.includes('crafting base'))).toBe(false)
      const corr = estimateListingPrice(mkAnalysis({ item: { rarity, itemLevel: 82, corrupted: true }, score: 10 }), snap())!
      expect(corr.notes.some((n) => n.includes('crafting base'))).toBe(false)
    }
  })

  it('adds a note when prices are the built-in fallback', () => {
    const live = estimateListingPrice(mkAnalysis({ score: 60, mods: great }), snap())!
    expect(live.notes.some((n) => n.includes('built-in estimates'))).toBe(false)
    for (const analysis of [
      mkAnalysis({ score: 60, mods: great }),
      mkAnalysis({ item: { rarity: 'Unique', name: 'Nope' } }),
      mkAnalysis({ item: { rarity: 'Unique', name: 'Yes' } }),
    ]) {
      const e = estimateListingPrice(analysis, { ...fallbackPrices(), uniques: { Yes: 30 } })!
      expect(e.notes.some((n) => n.includes('built-in estimates'))).toBe(true)
    }
  })

  it('falls back sanely when the divine rate is missing', () => {
    const prices: PriceSnapshot = { source: 'x', exalts: {}, isFallback: false }
    for (const score of [0, 50, 85, 100]) checkInvariants(estimateListingPrice(mkAnalysis({ score, mods: great }), prices), 200)
    const hi = estimateListingPrice(mkAnalysis({ score: 100, mods: MOD_MIXES.perfect }), prices)!
    expect(hi.listIn).toBe('divine-orb')
  })

  it('uses the live divine rate for divine listings', () => {
    const a = estimateListingPrice(mkAnalysis({ score: 95, mods: great }), snap({ divineInExalts: 200 }))!
    const b = estimateListingPrice(mkAnalysis({ score: 95, mods: great }), snap({ divineInExalts: 400 }))!
    expect(a.listIn).toBe('divine-orb')
    expect(b.listIn).toBe('divine-orb')
    checkNote(a, 200)
    checkNote(b, 400)
  })
})

describe('estimateListingPrice: crafting-base floor', () => {
  const vendorAt = (rarity: Rarity, itemLevel: number, open: number, over: Partial<ParsedItem> = {}) => ({
    ...mkAnalysis({ item: { rarity, itemLevel, ...over }, verdict: 'vendor', score: 5, mods: [mkMod('filler', 'prefix')] }),
    openPrefixes: open,
    openSuffixes: 0,
  })

  it.each<Rarity>(['Normal', 'Magic', 'Rare'])("lists a 'vendor' %s with room for mods as a crafting base by item level", (rarity) => {
    const hi = estimateListingPrice(vendorAt(rarity, 82, 2), snap())
    checkInvariants(hi, 200)
    expect(hi!.suggestExalts).toBeGreaterThanOrEqual(5)
    expect(hi!.basis + hi!.notes.join(' ')).toMatch(/crafting base/)
    const mid = estimateListingPrice(vendorAt(rarity, 77, 2), snap())
    checkInvariants(mid, 200)
    expect(mid!.suggestExalts).toBeGreaterThanOrEqual(2)
    expect(mid!.suggestExalts).toBeLessThan(hi!.suggestExalts)
    expect(estimateListingPrice(vendorAt(rarity, 74, 2), snap())).toBeUndefined()
  })

  it('does not floor a full rare', () => {
    expect(estimateListingPrice(vendorAt('Rare', 82, 0), snap())).toBeUndefined()
    const sell = { ...vendorAt('Rare', 82, 0), verdict: 'sell-as-is' as const }
    const open = { ...vendorAt('Rare', 82, 1), verdict: 'sell-as-is' as const }
    expect(estimateListingPrice(sell, snap())!.suggestExalts).toBeLessThan(estimateListingPrice(open, snap())!.suggestExalts)
  })

  it('never floors corrupted, mirrored or unidentified items', () => {
    for (const over of [{ corrupted: true }, { mirrored: true }, { unidentified: true }])
      for (const rarity of ['Normal', 'Magic', 'Rare'] as const)
        expect(estimateListingPrice(vendorAt(rarity, 84, 3, over), snap())).toBeUndefined()
  })

  it('uses 80% of the market base price for a rare with open slots', () => {
    const bases = { 'Expert Leather Vest': [{ ilvl: 80, exalts: 50 }] }
    const e = estimateListingPrice(vendorAt('Rare', 82, 1), snap({ bases }))!
    expect(e.suggestExalts).toBe(40)
    expect(e.basis).toMatch(/crafting base.*Expert Leather Vest/)
  })

  it('does not lower a rare whose mods are worth more than the base', () => {
    const mods = [mkMod('great', 'prefix', 90), mkMod('great', 'suffix', 90)]
    const a = { ...mkAnalysis({ item: { itemLevel: 82 }, score: 75, mods }), openPrefixes: 2, openSuffixes: 2 }
    const full = { ...a, openPrefixes: 0, openSuffixes: 0 }
    expect(estimateListingPrice(a, snap())).toEqual(estimateListingPrice(full, snap()))
  })

  it('keeps a crafted-on high item level base near its white value (robe chain)', () => {
    const robe = (rarity: string, mods: string) => `Item Class: Body Armours
Rarity: ${rarity}
${rarity === 'Rare' ? 'Doom Shell\n' : ''}Expert Hexer's Robe
--------
Energy Shield: 150
--------
Item Level: 82${mods}`
    const price = (t: string) => estimateListingPrice(analyzeItem(parseItemText(t)), snap())?.suggestExalts ?? 0
    const white = price(robe('Normal', ''))
    const magic = price(robe('Magic', '\n--------\n+12 to Strength'))
    const rare = price(robe('Rare', '\n--------\n+12 to Strength\n+8 to Dexterity\n+5% to Chaos Resistance'))
    expect(white).toBeGreaterThanOrEqual(5)
    expect(magic).toBeGreaterThanOrEqual(5)
    expect(rare).toBeGreaterThanOrEqual(5)
  })
})

describe('estimateListingPrice: from parsed item text', () => {
  const rare = `Item Class: Body Armours
Rarity: Rare
Doom Shell
Expert Leather Vest
--------
Item Level: 82
--------
+95 to maximum Life
+40% to Fire Resistance
+38% to Cold Resistance
+30% to Lightning Resistance`

  it('prices a real parsed rare consistently', () => {
    const a = analyzeItem(parseItemText(rare))
    expect(a.item.rarity).toBe('Rare')
    const e = estimateListingPrice(a, snap())
    if (a.verdict === 'vendor') expect(e).toBeUndefined()
    else checkInvariants(e, 200)
  })

  it('prices a parsed unique from the market table', () => {
    const a = analyzeItem(parseItemText('Item Class: Rings\nRarity: Unique\nAndvarius\nGold Ring'))
    expect(a.item.rarity).toBe('Unique')
    const e = estimateListingPrice(a, snap({ uniques: { andvarius: 60 } }))
    if (a.verdict === 'vendor') return
    expect(e?.confidence).toBe('market')
    expect(e?.suggestExalts).toBe(55) // 57 rounded to 5s above 50
  })

  it('ignores currency text', () => {
    const a = analyzeItem(parseItemText('Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 3/20'))
    expect(estimateListingPrice(a, snap())).toBeUndefined()
  })
})

describe('estimateListingPrice: plain base market prices', () => {
  const beltText = (rarity: 'Normal' | 'Magic', ilvl: number, extra = '', name = 'Heavy Belt') =>
    `Item Class: Belts
Rarity: ${rarity}
${name}
--------
Requires: Level 70
--------
Item Level: ${ilvl}
--------
Charm Slots: 1 (implicit)
--------
+102 to Stun Threshold (implicit)${extra}`

  const bases = { 'Heavy Belt': [{ ilvl: 75, exalts: 4 }, { ilvl: 82, exalts: 40 }] }
  const withBases = (over: Partial<PriceSnapshot> = {}) => snap({ bases, ...over })
  const parsed = (text: string) => analyzeItem(parseItemText(text))

  it("prices a normal Heavy Belt from the market with 'market' confidence and a slight undercut", () => {
    const a = parsed(beltText('Normal', 82))
    expect(a.item.rarity).toBe('Normal')
    expect(a.item.baseType).toBe('Heavy Belt')
    const e = estimateListingPrice(a, withBases())!
    checkInvariants(e, 200)
    expect(e.confidence).toBe('market')
    expect(e.suggestExalts).toBe(38) // 0.95 x 40
    expect(e.note).toBe('~price 38 exalted')
    expect(e.lowExalts).toBe(32) // 0.8 x 40
    expect(e.highExalts).toBe(44) // 1.1 x 40
    expect(e.basis).toBe('poe.ninja price for a normal Heavy Belt, item level 82+')
  })

  it('picks the highest price point at or below the item level', () => {
    const at = (ilvl: number) => estimateListingPrice(parsed(beltText('Normal', ilvl)), withBases())
    expect(at(86)!.basis).toContain('item level 82+')
    expect(at(86)!.suggestExalts).toBe(38)
    expect(at(81)!.basis).toContain('item level 75+')
    expect(at(81)!.suggestExalts).toBe(4) // 0.95 x 4 = 3.8 -> 4
    expect(at(75)!.confidence).toBe('market')
    // below every point: no market price, so the old heuristic path decides
    const low = at(60)
    if (low) expect(low.confidence).not.toBe('market')
  })

  it('does not depend on the order of the price points', () => {
    const e = estimateListingPrice(parsed(beltText('Normal', 84)), snap({ bases: { 'Heavy Belt': [...bases['Heavy Belt']].reverse() } }))!
    expect(e.basis).toContain('item level 82+')
  })

  it('matches the base name case- and apostrophe-insensitively', () => {
    const e = estimateListingPrice(parsed(beltText('Normal', 82)), snap({ bases: { 'HEAVY BELT': [{ ilvl: 82, exalts: 40 }] } }))!
    expect(e.confidence).toBe('market')
    expect(e.basis).toContain('HEAVY BELT')
    const apos = mkAnalysis({ item: { rarity: 'Normal', baseType: 'Kaom\u2019s Band', itemLevel: 80 } })
    const e2 = estimateListingPrice(apos, snap({ bases: { "Kaom's Band": [{ ilvl: 1, exalts: 10 }] } }))!
    expect(e2.confidence).toBe('market')
    expect(e2.suggestExalts).toBe(10) // 9.5 -> 10
  })

  it("still lists a normal base with a market price even when the verdict is 'vendor'", () => {
    const a = { ...parsed(beltText('Normal', 82)), verdict: 'vendor' as const }
    const e = estimateListingPrice(a, withBases())
    checkInvariants(e, 200)
    expect(e!.confidence).toBe('market')
    // without a market price it is still a crafting base at item level 82...
    expect(estimateListingPrice(a, snap())!.suggestExalts).toBeGreaterThanOrEqual(5)
    // ...but a low item level vendor base without a market price is not listed
    const low = { ...a, item: { ...a.item, itemLevel: 70 } }
    expect(estimateListingPrice(low, snap())).toBeUndefined()
    expect(estimateListingPrice({ ...low, item: { ...low.item, baseType: 'Rawhide Belt' } }, withBases())).toBeUndefined()
  })

  it('does not use the market path for a corrupted normal base', () => {
    const a = parsed(beltText('Normal', 82, '\n--------\nCorrupted'))
    expect(a.item.corrupted).toBe(true)
    const e = estimateListingPrice(a, withBases())
    if (a.verdict === 'vendor') expect(e).toBeUndefined()
    else {
      expect(e!.confidence).not.toBe('market')
      expect(e!.basis).not.toContain('poe.ninja')
    }
  })

  it('adds a note for quality or sockets without changing the price', () => {
    const at = (over: Partial<ParsedItem>) =>
      estimateListingPrice(mkAnalysis({ item: { rarity: 'Normal', baseType: 'Heavy Belt', itemLevel: 82, ...over } }), withBases())!
    const plain = at({})
    const q = at({ quality: 20 })
    const s = at({ sockets: 2 })
    const lowQ = at({ quality: 10 })
    expect(q.suggestExalts).toBe(plain.suggestExalts)
    expect(s.suggestExalts).toBe(plain.suggestExalts)
    expect(q.notes.some((n) => n.includes('20% quality'))).toBe(true)
    expect(s.notes.some((n) => n.includes('2 sockets'))).toBe(true)
    expect(plain.notes.some((n) => /quality|socket/.test(n))).toBe(false)
    expect(lowQ.notes.some((n) => /quality/.test(n))).toBe(false)
  })

  it('floors a magic base with junk mods near the base value', () => {
    const a = parsed(beltText('Magic', 82, '\n--------\n+12 to Strength', 'Heavy Belt of the Brute'))
    expect(a.item.rarity).toBe('Magic')
    const junk = { ...a, verdict: 'sell-as-is' as const, score: 5, mods: [mkMod('filler', 'suffix')], item: { ...a.item, baseType: 'Heavy Belt' } }
    const e = estimateListingPrice(junk, withBases())!
    checkInvariants(e, 200)
    expect(e.confidence).toBe('estimate')
    expect(e.suggestExalts).toBe(32) // 0.8 x 40
    expect(e.notes.some((n) => n.startsWith('Base alone is worth about 40 exalted'))).toBe(true)
    expect(e.basis).toContain('Heavy Belt')
    const noData = estimateListingPrice(junk, snap())!
    expect(noData.suggestExalts).toBeLessThan(e.suggestExalts)
  })

  it("lists a junk magic base with a market price even when the verdict is 'vendor'", () => {
    const a = parsed(beltText('Magic', 82, '\n--------\n+12 to Strength', 'Heavy Belt of the Brute'))
    const junk = { ...a, verdict: 'vendor' as const, score: 5, mods: [mkMod('filler', 'suffix')], item: { ...a.item, baseType: 'Heavy Belt' } }
    const e = estimateListingPrice(junk, withBases())!
    checkInvariants(e, 200)
    expect(e.suggestExalts).toBe(32)
    // without base data it falls back to the item level floor
    expect(estimateListingPrice(junk, snap())!.suggestExalts).toBe(5)
    expect(estimateListingPrice({ ...junk, item: { ...junk.item, itemLevel: 70 } }, snap())).toBeUndefined()
    // corrupted magic bases don't get the bypass
    expect(estimateListingPrice({ ...junk, item: { ...junk.item, corrupted: true } }, withBases())).toBeUndefined()
  })

  it('floors a magic item with good mods at the base price without the junk note; never a corrupted one', () => {
    const good = mkAnalysis({ item: { rarity: 'Magic', baseType: 'Heavy Belt', itemLevel: 82 }, score: 5, mods: [mkMod('good', 'prefix', 50)] })
    const g = estimateListingPrice(good, withBases())!
    expect(g.suggestExalts).toBe(32)
    expect(g.notes.some((n) => n.startsWith('Base alone'))).toBe(false)
    const corr = mkAnalysis({ item: { rarity: 'Magic', baseType: 'Heavy Belt', itemLevel: 82, corrupted: true }, score: 5 })
    expect(estimateListingPrice(corr, withBases())).toEqual(estimateListingPrice(corr, snap()))
  })

  it('keeps the old behaviour when there is no bases data', () => {
    for (const rarity of ['Normal', 'Magic'] as const) {
      for (const score of [0, 10, 40, 70]) {
        const an = mkAnalysis({ item: { rarity, baseType: 'Heavy Belt', itemLevel: 82 }, score })
        const e = estimateListingPrice(an, snap())!
        expect(e.confidence).not.toBe('market')
        expect(estimateListingPrice(an, snap({ bases: {} }))).toEqual(e)
        expect(estimateListingPrice(an, snap({ bases: { 'Other Belt': [{ ilvl: 1, exalts: 99 }] } }))).toEqual(e)
      }
    }
  })

  it('ignores invalid price points', () => {
    const bad = snap({ bases: { 'Heavy Belt': [{ ilvl: 82, exalts: NaN }, { ilvl: NaN, exalts: 30 }, { ilvl: 82, exalts: 0 }] } })
    const an = mkAnalysis({ item: { rarity: 'Normal', baseType: 'Heavy Belt', itemLevel: 82 }, score: 10 })
    expect(estimateListingPrice(an, bad)).toEqual(estimateListingPrice(an, snap()))
  })

  it('uses the lowest point when the item level is unknown', () => {
    const e = estimateListingPrice(mkAnalysis({ item: { rarity: 'Normal', baseType: 'Heavy Belt', itemLevel: undefined } }), withBases())!
    expect(e.basis).toContain('item level 75+')
  })

  it('holds the invariants across a wide market price range', () => {
    for (const div of [100, 200, 225.9]) {
      for (let p = 0.01; p < 100_000; p *= 1.37) {
        const prices = snap({ divineInExalts: div, bases: { 'Heavy Belt': [{ ilvl: 1, exalts: p }] } })
        for (const rarity of ['Normal', 'Magic'] as const) {
          checkInvariants(estimateListingPrice(mkAnalysis({ item: { rarity, baseType: 'Heavy Belt', itemLevel: 82 }, score: 20 }), prices), div)
        }
      }
    }
  })
})

describe('estimateListingPrice: quality barely moves the price', () => {
  const vest = (quality: number) => `Item Class: Body Armours
Rarity: Rare
Doom Shell
Expert Leather Vest
--------
Quality: +${quality}% (augmented)
Evasion Rating: 600
--------
Item Level: 82
--------
+120 to maximum Life
+45% to Fire Resistance
+44% to Cold Resistance
+43% to Lightning Resistance
+30% increased Evasion Rating
+40 to Dexterity`

  it('a parsed rare at 0% vs 20% quality differs by at most 6%', () => {
    const a0 = analyzeItem(parseItemText(vest(0)))
    const a20 = analyzeItem(parseItemText(vest(20)))
    expect(a20.item.quality).toBe(20)
    const e0 = estimateListingPrice(a0, snap())
    const e20 = estimateListingPrice(a20, snap())
    if (!e0 || !e20) return // vendor verdict: nothing to compare
    checkInvariants(e0, 200)
    checkInvariants(e20, 200)
    expect(e20.suggestExalts).toBeGreaterThanOrEqual(e0.suggestExalts)
    // the unrounded centre moves <= ~4%; low/high show it with fine rounding (5s/10s)
    expect(e20.lowExalts / e0.lowExalts).toBeLessThanOrEqual(1.06)
    expect(e20.highExalts / e0.highExalts).toBeLessThanOrEqual(1.06)
    // the suggested price may cross at most one rounding step (0.5 div below 5 div)
    const step = e0.listIn === 'divine-orb' && e0.suggestExalts < 5 * 200 ? 100 : e0.suggestExalts > 150 ? 10 : 5
    expect(e20.suggestExalts - e0.suggestExalts).toBeLessThanOrEqual(Math.max(step, e0.suggestExalts * 0.06))
  })

  it('centreExalts is the unrounded price: quality moves it by at most 6% on a parsed rare', () => {
    const e0 = estimateListingPrice(analyzeItem(parseItemText(vest(0))), snap())
    const e20 = estimateListingPrice(analyzeItem(parseItemText(vest(20))), snap())
    if (!e0 || !e20) return
    expect(Number.isFinite(e0.centreExalts) && e0.centreExalts > 0).toBe(true)
    expect(e20.centreExalts / e0.centreExalts).toBeGreaterThanOrEqual(1)
    expect(e20.centreExalts / e0.centreExalts).toBeLessThanOrEqual(1.06)
  })

  it('removes the advisor quality bonus from the score, leaving a small factor', () => {
    const mods = MOD_MIXES.twoGreat
    for (const base of [40, 60, 75, 85, 92]) {
      // the advisor adds +3 score for 20% quality
      const q0 = estimateListingPrice(mkAnalysis({ score: base, mods, item: { quality: 0 } }), snap())!
      const q20 = estimateListingPrice(mkAnalysis({ score: base + 3, mods, item: { quality: 20 } }), snap())!
      checkInvariants(q0, 200)
      checkInvariants(q20, 200)
      expect(q20.suggestExalts).toBeGreaterThanOrEqual(q0.suggestExalts)
      expect(q20.centreExalts / q0.centreExalts).toBeLessThanOrEqual(1.06)
      // the listed price may cross at most one rounding step (whole divines above 5 div)
      const step = q0.listIn === 'divine-orb' ? (q0.suggestExalts < 5 * 200 ? 100 : 200) : q0.suggestExalts > 150 ? 10 : 5
      expect(q20.suggestExalts - q0.suggestExalts).toBeLessThanOrEqual(Math.max(step, q0.suggestExalts * 0.06))
      // and quality never makes it cheaper than the same item without it
      const qOnly = estimateListingPrice(mkAnalysis({ score: base, mods, item: { quality: 20 } }), snap())!
      expect(qOnly.suggestExalts).toBeLessThanOrEqual(q20.suggestExalts)
    }
  })

  it('jewellery gets no quality factor', () => {
    const at = (quality: number) =>
      estimateListingPrice(mkAnalysis({ score: 70 + (quality / 20) * 3, mods: MOD_MIXES.twoGreat, item: { itemClass: 'Ring', quality } }), snap())!
    expect(at(20).suggestExalts).toBe(at(0).suggestExalts)
  })

  it('unpriced uniques also ignore the quality score bonus', () => {
    const at = (quality: number) =>
      estimateListingPrice(mkAnalysis({ score: 80 + (quality / 20) * 3, item: { rarity: 'Unique', name: 'Nope', quality } }), snap())!
    expect(at(20).suggestExalts / at(0).suggestExalts).toBeLessThanOrEqual(1.06)
  })
})

describe('estimateListingPrice: top-end rares', () => {
  const DIV = 200
  const divs = (e: ListingEstimate) => e.centreExalts / DIV
  /** A great mod with a real definition: `tier` is the rank among 6 tiers (1 = best). */
  function greatMod(kind: ModKind, tier: number, rollQuality: number, value = 9): ModAssessment {
    const tiers = [1, 2, 3, 4, 5, 6].map((t) => ({ tier: t, ilvl: 90 - t * 10, min: 100 - t * 10, max: 109 - t * 10 }))
    return {
      mod: { text: `T${tier} ${kind}`, kind, values: [], tier },
      def: { id: `m-${kind}-${tier}`, group: `g-${kind}`, kind, text: '', tags: [], tiers, value } as unknown as ModAssessment['def'],
      rating: 'great',
      comment: '',
      rollQuality,
    }
  }
  const sixPerfect = (['prefix', 'prefix', 'prefix', 'suffix', 'suffix', 'suffix'] as const).map((k) => greatMod(k, 1, 100))
  const price = (score: number, mods: ModAssessment[]) => estimateListingPrice(mkAnalysis({ score, mods }), snap())!

  it('prices a near-perfect 6 x T1 rare well above 50 divine', () => {
    const e = price(100, sixPerfect)
    checkInvariants(e, DIV)
    expect(e.listIn).toBe('divine-orb')
    expect(divs(e)).toBeGreaterThan(100)
    expect(divs(e)).toBeLessThan(500)
    expect(e.note).toMatch(/^~price \d+ divine$/)
    // the test-helper mods without tier data also clear 50 div
    expect(divs(price(100, MOD_MIXES.perfect))).toBeGreaterThan(50)
  })

  it('separates items inside the score-100 band by their mods', () => {
    const four = [greatMod('prefix', 2, 60), greatMod('prefix', 2, 60), greatMod('suffix', 2, 60), greatMod('suffix', 2, 60), mkMod('good', 'suffix', 50)]
    const five = [...sixPerfect.slice(0, 5).map((m) => greatMod(m.mod.kind, 1, 80)), mkMod('good', 'suffix', 70)]
    const p4 = divs(price(100, four))
    const p5 = divs(price(100, five))
    const p6 = divs(price(100, sixPerfect))
    expect(p4).toBeGreaterThan(12)
    expect(p4).toBeLessThan(50)
    expect(p5).toBeGreaterThan(p4)
    expect(p6).toBeGreaterThan(p5 * 1.5)
  })

  it('keeps mid items in the same ballpark as before', () => {
    // previous model: score 70, two great (rq 90/80) -> 50 x 1.3 x 1.175 ~ 76 exalted
    const mid = price(70, MOD_MIXES.twoGreat)
    expect(mid.centreExalts).toBeGreaterThan(65)
    expect(mid.centreExalts).toBeLessThan(90)
    expect(mid.listIn).toBe('exalted-orb')
    // three great mods at score 70 get no stacking premium: 50 x 1.45 x 1.25
    const three = price(70, [greatMod('prefix', 1, 100), greatMod('prefix', 1, 100), greatMod('suffix', 1, 100)])
    expect(three.centreExalts).toBeCloseTo(50 * 1.45 * 1.25, 6)
    for (const s of [0, 20, 40, 55, 70]) {
      expect(scoreToExalts(s, DIV)).toBeLessThanOrEqual(50 + 1e-9)
    }
  })

  it('is monotone: better tiers, better rolls, more great mods never lower the price', () => {
    for (const score of [40, 70, 90, 100]) {
      // tier: T6 -> T1
      for (let n = 1; n <= 6; n++) {
        let prev = 0
        for (let tier = 6; tier >= 1; tier--) {
          const c = price(score, sixPerfect.slice(0, n).map((m) => greatMod(m.mod.kind, tier, 50))).centreExalts
          expect(c).toBeGreaterThanOrEqual(prev - 1e-9)
          prev = c
        }
      }
      // roll quality on every great mod
      let prev = 0
      for (let rq = 0; rq <= 100; rq += 5) {
        const c = price(score, sixPerfect.map((m) => greatMod(m.mod.kind, 1, rq))).centreExalts
        expect(c).toBeGreaterThanOrEqual(prev - 1e-9)
        prev = c
      }
      // demand
      prev = 0
      for (let value = 5; value <= 10; value++) {
        const c = price(score, sixPerfect.map((m) => greatMod(m.mod.kind, 1, 80, value))).centreExalts
        expect(c).toBeGreaterThanOrEqual(prev - 1e-9)
        prev = c
      }
      // upgrading good mods to great one at a time (same rolls)
      prev = 0
      for (let g = 0; g <= 6; g++) {
        const mods = sixPerfect.map((m, i) => (i < g ? greatMod(m.mod.kind, 1, 80) : { ...mkMod('good', m.mod.kind, 80) }))
        const c = price(score, mods).centreExalts
        expect(c).toBeGreaterThan(prev)
        prev = c
      }
    }
  })

  it('handles big numbers: divine rounding and range stay consistent', () => {
    for (const div of [80, 200, 500]) {
      const e = estimateListingPrice(mkAnalysis({ score: 100, mods: sixPerfect, item: { quality: 20 } }), snap({ divineInExalts: div }))!
      checkInvariants(e, div)
      expect(e.lowExalts).toBeLessThan(e.suggestExalts)
      expect(e.highExalts).toBeGreaterThan(e.suggestExalts)
      expect(Number.isInteger(e.suggestExalts / div)).toBe(true)
    }
  })
})
