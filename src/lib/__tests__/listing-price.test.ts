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
    expect(scoreToExalts(100, 200)).toBeCloseTo(2400, 6)
    expect(scoreToExalts(100, 300)).toBeCloseTo(3600, 6)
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
    expect(estimateListingPrice(mkAnalysis({ item: { rarity }, verdict: 'vendor' }), snap())).toBeUndefined()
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
