import { describe, expect, it } from 'vitest'
// Plain-JS build script without type declarations (results are typed via ExchangeSnapshot below).
// @ts-expect-error TS7016 untyped .mjs module
import { scoutPairs, ninjaPairs, buildSnapshot, serializeSnapshot } from '../../../scripts/exchange-pairs.mjs'
import type { ExchangePair, ExchangeSnapshot } from '../exchange-types'

function scoutRecord(one: string, two: string, volOne: number | string, volTwo: number | string, value = 1000) {
  return {
    Volume: value,
    CurrencyOne: { ApiId: one.toLowerCase(), Text: one },
    CurrencyTwo: { ApiId: two.toLowerCase(), Text: two },
    CurrencyOneData: { VolumeTraded: volOne, ValueTraded: value, RelativePrice: 1, StockValue: 1, HighestStock: 1 },
    CurrencyTwoData: { VolumeTraded: volTwo, ValueTraded: value, RelativePrice: 1, StockValue: 1, HighestStock: 1 },
  }
}

const find = (pairs: ExchangePair[], from: string, to: string) => pairs.find((p) => p.from === from && p.to === to)

describe('scoutPairs', () => {
  it('emits both directions from traded volumes, mapped to prices.json ids', () => {
    const pairs: ExchangePair[] = scoutPairs([scoutRecord('Divine Orb', 'Chaos Orb', 100, 2300)])
    expect(pairs).toHaveLength(2)
    expect(find(pairs, 'divine-orb', 'chaos-orb')).toEqual({ from: 'divine-orb', to: 'chaos-orb', rate: 23, volume: 100 })
    const back = find(pairs, 'chaos-orb', 'divine-orb')!
    expect(back.rate).toBeCloseTo(100 / 2300, 6)
    expect(back.volume).toBe(2300)
  })

  it("maps names with apostrophes like the price ids (Gemcutter's Prism -> gemcutters-prism)", () => {
    const pairs: ExchangePair[] = scoutPairs([scoutRecord("Gemcutter's Prism", 'Vaal Orb', '40', '160')])
    expect(find(pairs, 'gemcutters-prism', 'vaal-orb')?.rate).toBe(4)
  })

  it('drops zero, NaN, thin, low-value and self pairs', () => {
    const pairs: ExchangePair[] = scoutPairs([
      scoutRecord('A Orb', 'B Orb', 0, 50),
      scoutRecord('A Orb', 'C Orb', NaN, 50),
      scoutRecord('A Orb', 'D Orb', 'x', 50),
      scoutRecord('A Orb', 'E Orb', 1, 40), // integer volume of 1: rate is noise
      scoutRecord('A Orb', 'F Orb', 50, 50, 5), // below the turnover threshold
      scoutRecord('A Orb', 'A Orb', 50, 60),
      { CurrencyOne: null },
    ])
    expect(pairs).toEqual([])
  })
})

describe('ninjaPairs', () => {
  const core = {
    items: [
      { id: 'divine', name: 'Divine Orb' },
      { id: 'exalted', name: 'Exalted Orb' },
      { id: 'chaos', name: 'Chaos Orb' },
    ],
    rates: { exalted: 200, chaos: 20 },
    primary: 'divine',
  }
  it('reads rate as "pair currency per 1 item" and inverts the other direction, deduping repeats', () => {
    const chaos = { item: { id: 'chaos', name: 'Chaos Orb' }, core, pairs: [
      { id: 'divine', rate: 0.05, volumePrimaryValue: 1000 },
      { id: 'exalted', rate: 11, volumePrimaryValue: 100 },
      { id: 'chaos', rate: 1, volumePrimaryValue: 5 }, // self
      { id: 'exalted', rate: 0, volumePrimaryValue: 5 }, // zero
    ] }
    const divine = { item: { id: 'divine', name: 'Divine Orb' }, core, pairs: [{ id: 'chaos', rate: 99, volumePrimaryValue: 1 }] }
    const pairs: ExchangePair[] = ninjaPairs([chaos, divine])
    expect(find(pairs, 'chaos-orb', 'divine-orb')).toEqual({ from: 'chaos-orb', to: 'divine-orb', rate: 0.05, volume: 20000 })
    expect(find(pairs, 'divine-orb', 'chaos-orb')).toEqual({ from: 'divine-orb', to: 'chaos-orb', rate: 20, volume: 1000 })
    expect(find(pairs, 'chaos-orb', 'exalted-orb')?.rate).toBe(11)
    expect(find(pairs, 'exalted-orb', 'chaos-orb')?.volume).toBe(20000)
    expect(pairs).toHaveLength(4)
  })
})

describe('buildSnapshot', () => {
  it('keeps valid sorted pairs and alt prices for paired ids only', () => {
    const snap: ExchangeSnapshot = buildSnapshot({
      source: 'poe2scout',
      league: 'L',
      updatedAt: '2026-12-17T00:00:00.000Z',
      pairs: [
        { from: 'divine-orb', to: 'chaos-orb', rate: 23 },
        { from: 'chaos-orb', to: 'divine-orb', rate: 0.0435, volume: 10 },
        { from: 'chaos-orb', to: 'x', rate: NaN },
        { from: 'chaos-orb', to: 'y', rate: 0 },
        { from: 'z', to: 'z', rate: 1 },
      ],
      altExalts: { 'divine-orb': 230.123456, 'chaos-orb': 10, 'mirror-of-kalandra': 1e6, 'exalted-orb': 0 },
      altSource: 'poe.ninja',
    })
    expect(snap.version).toBe(1)
    expect(snap.pairs.map((p) => `${p.from}>${p.to}`)).toEqual(['chaos-orb>divine-orb', 'divine-orb>chaos-orb'])
    expect(snap.altExalts).toEqual({ 'chaos-orb': 10, 'divine-orb': 230.12 })
    expect(snap.altSource).toBe('poe.ninja')
    expect(JSON.parse(serializeSnapshot(snap))).toEqual(snap)
  })

  it('omits alt prices from the same source', () => {
    const snap: ExchangeSnapshot = buildSnapshot({ source: 's', pairs: [{ from: 'a', to: 'b', rate: 2 }], altExalts: { a: 1 }, altSource: 's' })
    expect(snap.altExalts).toBeUndefined()
    expect(JSON.parse(serializeSnapshot(snap))).toEqual(snap)
  })
})
