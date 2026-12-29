import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  crossSourceGaps,
  currencyName,
  describeLoop,
  findLoops,
  loadExchangeSnapshot,
  type ArbLoop,
} from '../arbitrage'
import type { ExchangePair, ExchangeSnapshot } from '../exchange-types'
import type { PriceSnapshot } from '../prices'

const D = 'divine-orb'
const C = 'chaos-orb'
const A = 'orb-of-annulment'
const E = 'exalted-orb'
const V = 'vaal-orb'

function snap(pairs: ExchangePair[], extra: Partial<ExchangeSnapshot> = {}): ExchangeSnapshot {
  return { version: 1, source: 'test', updatedAt: '2026-12-17T00:00:00Z', pairs, ...extra }
}

const p = (from: string, to: string, rate: number, volume?: number): ExchangePair =>
  volume === undefined ? { from, to, rate } : { from, to, rate, volume }

/** Add the reverse of every pair at fair rate with a 10% spread (so reverse trips always lose). */
function withReverse(pairs: ExchangePair[]): ExchangePair[] {
  return [...pairs, ...pairs.map((x) => p(x.to, x.from, (1 / x.rate) * 0.9, x.volume))]
}

const loopKey = (l: ArbLoop) => l.path.join('>')

// Values in exalts: divine 400, annul 40, chaos 20, vaal 2, exalt 1.
// 3-loop D -> C -> A -> D: 21 * 0.5 * 0.1 = 1.05 (divine->chaos is 5% cheap).
const LOOP3 = [p(D, C, 21), p(C, A, 0.5), p(A, D, 0.1)]
// 4-loop D -> C -> V -> E -> D: 20 * 10 * 2.2 * 0.0025 = 1.1 (vaal->exalt is 10% rich).
const LOOP4 = [p(D, C, 20), p(C, V, 10), p(V, E, 2.2), p(E, D, 0.0025)]

describe('findLoops', () => {
  it('finds a known profitable 3-loop', () => {
    const loops = findLoops(snap(withReverse(LOOP3)))
    expect(loops).toHaveLength(1)
    const [l] = loops
    expect(l.path).toEqual([D, C, A, D])
    expect(l.legs.map((x) => x.rate)).toEqual([21, 0.5, 0.1])
    expect(l.gross).toBeCloseTo(1.05, 10)
    expect(l.net).toBeCloseTo(1.05 * 0.995 ** 3, 10)
    expect(l.profitPct).toBeCloseTo(l.net - 1, 12)
    expect(l.feePerTrade).toBe(0.005)
    expect(l.suspicious).toBeUndefined()
  })

  it('finds a known profitable 4-loop, and respects maxLength 3', () => {
    const s = snap(withReverse(LOOP4))
    const loops = findLoops(s)
    expect(loops.map(loopKey)).toEqual([[D, C, V, E, D].join('>')])
    expect(loops[0].gross).toBeCloseTo(1.1, 10)
    expect(loops[0].net).toBeCloseTo(1.1 * 0.995 ** 4, 10)
    expect(findLoops(s, { maxLength: 3 })).toEqual([])
  })

  it('returns both loops sorted by profit when they share a graph', () => {
    // Merge; D->C has two rates (21 and 20): the better one (21) is kept for both loops.
    const loops = findLoops(snap(withReverse([...LOOP3, ...LOOP4])))
    const keys = loops.map(loopKey)
    expect(keys).toContain([D, C, A, D].join('>'))
    expect(keys).toContain([D, C, V, E, D].join('>'))
    for (let i = 1; i < loops.length; i++) expect(loops[i - 1].profitPct).toBeGreaterThanOrEqual(loops[i].profitPct)
    for (const l of loops) {
      expect(l.profitPct).toBeGreaterThan(0)
      expect(l.path[0]).toBe(l.path[l.path.length - 1])
    }
  })

  it('returns nothing for a fair (non-profitable) market', () => {
    const fair = [p(D, C, 20), p(C, A, 0.5), p(A, D, 0.1), p(C, V, 10), p(V, E, 2), p(E, D, 0.0025)]
    expect(findLoops(snap(withReverse(fair)))).toEqual([])
    expect(findLoops(snap([]))).toEqual([])
    expect(findLoops(undefined)).toEqual([])
  })

  it('lets the per-trade fee eat a small edge', () => {
    const thin = [p(D, C, 20.2), p(C, A, 0.5), p(A, D, 0.1)] // gross 1.01
    expect(findLoops(snap(withReverse(thin)))).toEqual([]) // 1.01 * 0.995^3 < 1
    const free = findLoops(snap(withReverse(thin)), { feePerTrade: 0 })
    expect(free).toHaveLength(1)
    expect(free[0].profitPct).toBeCloseTo(0.01, 10)
  })

  it('deduplicates rotations and reports from the preferred currency', () => {
    const loops = findLoops(snap(withReverse(LOOP3)), { start: [A, C, D] })
    expect(loops).toHaveLength(1)
    expect(loops[0].path[0]).toBe(D)

    // Cycle without divine/exalt: chaos is preferred over the others.
    // annul = 20 vaal, vaal = 0.1 chaos, chaos buys 10% too many annuls -> gross 1.1
    const noDiv = [p(A, V, 20), p(V, C, 0.1), p(C, A, 0.55)]
    const l2 = findLoops(snap(withReverse(noDiv)), { start: [V, A, C] })
    expect(l2).toHaveLength(1)
    expect(l2[0].path).toEqual([C, A, V, C])
  })

  it('uses the most liquid currency when no preferred currency is in the cycle', () => {
    const pairs = [p(A, V, 22, 5), p(V, 'regal-orb', 4, 500), p('regal-orb', A, 0.0125, 50)] // 22*4*0.0125 = 1.1
    const l = findLoops(snap(pairs), { start: [A, V, 'regal-orb'] })
    expect(l).toHaveLength(1)
    expect(l[0].path[0]).toBe(V) // V has the most volume
  })

  it('flags implausible loops as suspicious and hides them by default', () => {
    const stale = [p(D, C, 40), p(C, A, 0.5), p(A, D, 0.1)] // gross 2.0
    expect(findLoops(snap(withReverse(stale)))).toEqual([])
    const all = findLoops(snap(withReverse(stale)), { includeSuspicious: true })
    expect(all).toHaveLength(1)
    expect(all[0].suspicious).toBe(true)
    expect(all[0].profitPct).toBeGreaterThan(0.5)
  })

  it('computes the volume bottleneck in start-currency units', () => {
    // 1 divine -> 21 chaos -> 10.5 annul -> 1.05 divine (fee 0)
    const pairs = [p(D, C, 21, 1000), p(C, A, 0.5, 210), p(A, D, 0.1, 1000)]
    const [l] = findLoops(snap(withReverse(pairs)), { feePerTrade: 0 })
    // chaos leg: 210 chaos / 21 chaos-per-divine = 10 divines; annul leg: 1000 / 10.5 = 95
    expect(l.bottleneckVolume).toBeCloseTo(10, 10)
    expect(l.legs[1].volume).toBe(210)

    // No volume data -> no bottleneck estimate.
    const [nv] = findLoops(snap(withReverse(LOOP3)))
    expect(nv.bottleneckVolume).toBeUndefined()
  })

  it('drops legs below minVolume (legs without volume are kept)', () => {
    const pairs = [p(D, C, 21, 1000), p(C, A, 0.5, 5), p(A, D, 0.1)]
    expect(findLoops(snap(withReverse(pairs)))).toHaveLength(1)
    expect(findLoops(snap(withReverse(pairs)), { minVolume: 10 })).toEqual([])
    expect(findLoops(snap(withReverse(pairs)), { minVolume: 5 })).toHaveLength(1)
  })

  it('ignores legs with missing, zero or NaN rates', () => {
    for (const bad of [0, NaN, -1, Infinity, undefined, null]) {
      const pairs = [p(D, C, 21), { from: C, to: A, rate: bad } as unknown as ExchangePair, p(A, D, 0.1)]
      expect(findLoops(snap(pairs))).toEqual([])
    }
    // Garbage entries do not crash the search.
    const junk = [null, { from: 1 }, p(D, D, 2), ...LOOP3] as unknown as ExchangePair[]
    expect(findLoops(snap(junk))).toHaveLength(1)
  })

  it('keeps the better rate for duplicate pairs', () => {
    const pairs = [p(D, C, 19), p(D, C, 21), p(C, A, 0.5), p(A, D, 0.1)]
    const [l] = findLoops(snap(pairs))
    expect(l.legs[0].rate).toBe(21)
  })

  it('honours limit and start', () => {
    const s = snap(withReverse([...LOOP3, ...LOOP4]))
    expect(findLoops(s, { limit: 1 })).toHaveLength(1)
    expect(findLoops(s, { start: ['mirror-of-kalandra'] })).toEqual([])
  })

  it('stays fast on a large dense graph', () => {
    let seed = 42
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    const ids = [D, C, E, ...Array.from({ length: 297 }, (_, i) => `cur-${i}`)]
    const value = new Map(ids.map((id) => [id, 0.1 + rnd() * 500]))
    const pairs: ExchangePair[] = []
    for (const a of ids)
      for (let k = 0; k < 30; k++) {
        const b = ids[Math.floor(rnd() * ids.length)]
        if (a === b) continue
        pairs.push(p(a, b, (value.get(a)! / value.get(b)!) * (0.97 + rnd() * 0.05), Math.floor(rnd() * 1000)))
      }
    const t0 = Date.now()
    const loops = findLoops(snap(pairs), { timeBudgetMs: 300 })
    expect(Date.now() - t0).toBeLessThan(2000)
    for (const l of loops) {
      expect(l.profitPct).toBeGreaterThan(0)
      expect(l.legs.length).toBeLessThanOrEqual(4)
      expect(new Set(l.path.slice(0, -1)).size).toBe(l.path.length - 1)
    }
    expect(new Set(loops.map(loopKey)).size).toBe(loops.length)
  })
})

describe('describeLoop', () => {
  it('writes plain steps that end with the net result', () => {
    const [l] = findLoops(snap(withReverse(LOOP3)), { feePerTrade: 0 })
    expect(describeLoop(l)).toEqual([
      'Trade 1 Divine Orb for 21 Chaos Orb',
      'Trade 20 Chaos Orb for 10 Orb of Annulment (keep 1 Chaos Orb)',
      'Trade 10 Orb of Annulment for 1 Divine Orb',
      'Estimated return 1 Divine Orb (0, 0.00%)',
    ])
    expect(describeLoop(l, 10).at(-1)).toBe('Estimated return 10 Divine Orb (0, 0.00%)')
    expect(describeLoop(l, 20).at(-1)).toBe('Estimated return 21 Divine Orb (+1, +5.00%)')
  })

  it('applies the fee in the amounts', () => {
    const [l] = findLoops(snap(withReverse(LOOP3)))
    expect(describeLoop(l)).toEqual([])
    expect(describeLoop(l, 20).at(-1)).toBe('Estimated return 20 Divine Orb (0, 0.00%)')
  })
})

describe('currencyName', () => {
  it('uses known names and title-cases unknown ids', () => {
    expect(currencyName(D)).toBe('Divine Orb')
    expect(currencyName('some-new-thing')).toBe('Some New Thing')
  })
})

describe('crossSourceGaps', () => {
  const prices: PriceSnapshot = {
    source: 'test',
    isFallback: false,
    exalts: { [D]: 400, [C]: 20, [A]: 40, [V]: 2, [E]: 1, 'cheap-thing': 0.2 },
  }

  it('returns [] without altExalts', () => {
    expect(crossSourceGaps(prices, snap([]))).toEqual([])
    expect(crossSourceGaps(prices, undefined)).toEqual([])
  })

  it('lists gaps above the threshold, sorted, with the cheaper side', () => {
    const s = snap([], {
      altExalts: { [D]: 410, [C]: 25, [A]: 34, [V]: 2.1, [E]: 2, 'cheap-thing': 1 },
    })
    const gaps = crossSourceGaps(prices, s, { minTurnoverExalts: 0 })
    expect(gaps.map((g) => g.id)).toEqual([C, A]) // 25% then ~17.6%; divine 2.5% and vaal 5% below 8%
    expect(gaps[0]).toMatchObject({ id: C, name: 'Chaos Orb', primaryExalts: 20, altExalts: 25, buyAt: 'primary' })
    expect(gaps[0].gapPct).toBeCloseTo(0.25, 10)
    expect(gaps[1].buyAt).toBe('alt')
    expect(gaps[1].gapPct).toBeCloseTo(6 / 34, 10)
  })

  it('respects minGapPct and minExalts', () => {
    const s = snap([], { altExalts: { [V]: 2.1, 'cheap-thing': 1 } })
    expect(crossSourceGaps(prices, s, { minGapPct: 0.04, minTurnoverExalts: 0 }).map((g) => g.id)).toEqual([V])
    expect(crossSourceGaps(prices, s, { minGapPct: 0.04, minExalts: 0.1, minTurnoverExalts: 0, maxGapPct: 10 }).map((g) => g.id)).toEqual([
      'cheap-thing',
      V,
    ])
  })

  it('prices from the exchange itself and skips thin markets and wild gaps', () => {
    const s = snap(
      [
        p(D, E, 400, 100), // divine -> 400 ex
        p(C, E, 18, 1000), // chaos on the exchange: 18 ex, 18000 ex traded
        p(A, D, 0.1, 500), // annul via divine: 40 ex, 20000 ex traded
        p(V, E, 2, 10), // vaal: only 20 ex traded -> too thin
        p('junk', E, 10, 1000), // 10 ex on exchange vs 100 alt -> 900% gap, noise
      ],
      { altExalts: { [C]: 25, [A]: 50, [V]: 4, junk: 100 } },
    )
    const gaps = crossSourceGaps(prices, s)
    expect(gaps.map((g) => g.id)).toEqual([C, A])
    expect(crossSourceGaps(undefined, s)).toEqual(gaps)
    expect(gaps[0].primaryExalts).toBe(18)
    expect(gaps[1].primaryExalts).toBeCloseTo(40, 10)
  })
})

describe('loadExchangeSnapshot', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns the snapshot on a good response', async () => {
    const good = snap(LOOP3)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => good })))
    expect(await loadExchangeSnapshot()).toEqual(good)
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(String(call[0])).toMatch(/exchange-pairs\.json$/)
    expect(call[1]).toEqual({ cache: 'no-cache' })
  })

  it('returns undefined on bad shape, http error or network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ version: 2, pairs: [] }) })))
    expect(await loadExchangeSnapshot()).toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
    expect(await loadExchangeSnapshot()).toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await loadExchangeSnapshot()).toBeUndefined()
  })
})
