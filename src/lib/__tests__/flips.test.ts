import { describe, expect, it } from 'vitest'
import { checkOffers, describePlan, findFlips, findLoops, simulateLoop, type ExchangePair, type ExchangeSnapshot } from '../arbitrage'

const D = 'divine-orb'
const E = 'exalted-orb'
const A = 'orb-of-annulment'
const opts = { start: [D], feePerTrade: 0 }

function snapshot(pairs: ExchangePair[]): ExchangeSnapshot {
  return { version: 1, source: 'test', updatedAt: '2026-12-17T00:00:00Z', pairs }
}

function route(first: number, second: number, last: number, via = [E, A]): ExchangePair[] {
  return [
    { from: D, to: via[0], rate: first },
    { from: via[0], to: via[1], rate: second },
    { from: via[1], to: D, rate: last },
  ]
}

// Continuous multiplier ×1.1241. The first complete extra Divine costs 9 to earn.
const example = route(100, 0.1, 0.11241)
const market = snapshot(example)

describe('simulateLoop', () => {
  it('counts only whole currency received and keeps unused currency out of the payout', () => {
    const [loop] = findLoops(market, opts)
    expect(loop.net).toBeCloseTo(1.1241)
    expect(simulateLoop(loop, 1)).toMatchObject({ end: 1, profit: 0, roi: 0 })
    const plan = simulateLoop(loop, 9)!
    expect(plan).toMatchObject({ start: 9, end: 10, profit: 1, unknownVolume: true })
    expect(plan.roi).toBeCloseTo(1 / 9)
    expect(plan.trades.map(({ give, get, leftover }) => [give, get, leftover])).toEqual([
      [9, 900, 0],
      [900, 90, 0],
      [89, 10, 1],
    ])
    const steps = describePlan(plan)
    expect(steps.at(-1)).toContain('10 Divine Orb')
    expect(steps.join(' ')).not.toMatch(/\d+[.,]\d+ Divine Orb/)
  })

  it('deducts the allowance before flooring each output and stops if a leg cannot buy one unit', () => {
    const [loop] = findLoops(snapshot(route(21, 0.5, 0.1)), { ...opts, feePerTrade: 0.005 })
    expect(simulateLoop(loop, 1)).toBeUndefined()
    const plan = simulateLoop(loop, 20)!
    expect(plan.trades.map((trade) => trade.get)).toEqual([417, 207, 20])
    expect(plan.trades.at(-1)).toMatchObject({ give: 202, leftover: 5 })
    expect(plan.profit).toBe(0)
  })

  it('corrects floating-point noise without rounding a genuine fractional output up', () => {
    for (const [rate, units] of [[0.29, 29], [0.289999, 28]]) {
      const [loop] = findLoops(snapshot(route(rate, 2, 1.8)), opts)
      expect(simulateLoop(loop, 100)?.trades[0].get).toBe(units)
    }
  })

  it('rejects fractional, nonpositive and unsafe stakes', () => {
    const [loop] = findLoops(market, opts)
    for (const amount of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(simulateLoop(loop, amount)).toBeUndefined()
    }
  })
})

describe('findFlips', () => {
  it('does not silently trade or suggest another stake for an invalid budget', () => {
    for (const budget of [0, -1, 9.5, 100_001, NaN, Infinity]) {
      const { flips, next } = findFlips(market, { ...opts, budget })
      expect(flips).toHaveLength(0)
      expect(next).toBeUndefined()
    }
  })

  it('suggests the smallest winning stake across routes only when the budget cannot earn a unit', () => {
    const snap = snapshot([...example, ...route(0.05, 20, 1.19, ['chaos-orb', 'vaal-orb'])])
    const low = findFlips(snap, { ...opts, budget: 8 })
    expect(low.flips).toHaveLength(0)
    expect(low.next?.plan).toMatchObject({ start: 9, end: 10, profit: 1 })
    const enough = findFlips(snap, { ...opts, budget: 16 })
    expect(enough.flips[0].plan).toMatchObject({ start: 9, end: 10, profit: 1 })
    expect(enough.next).toBeUndefined()
  })

  it('compares whole gains before applying the result limit, even if spending the budget loses', () => {
    // The ×1.19 route can earn +1 at 10 and loses 8 at 19. The ×1.1241 route earns +2 at 17.
    const snap = snapshot([...example, ...route(0.1, 10, 1.19, ['chaos-orb', 'vaal-orb'])])
    const { flips } = findFlips(snap, { ...opts, budget: 19, limit: 1 })
    expect(flips).toHaveLength(1)
    expect(flips[0].plan).toMatchObject({ start: 17, end: 19, profit: 2 })
    const smaller = findFlips(snapshot(route(0.1, 10, 1.19)), { ...opts, budget: 19 })
    expect(smaller.flips[0].plan).toMatchObject({ start: 10, end: 11, profit: 1 })
    expect(simulateLoop(smaller.flips[0], 19)).toMatchObject({ start: 19, end: 11, profit: -8 })
  })

  it('uses the requested currency for the budget even when a route passes through Divine', () => {
    const { flips } = findFlips(market, { ...opts, budget: 100, start: [E] })
    expect(flips[0].path).toEqual([E, A, D, E])
    expect(flips[0].plan).toMatchObject({ start: 90, end: 100, profit: 10 })
  })

  it('caps each actual offer at 10% of known turnover, including when a leg keeps change', () => {
    const sized = (volumes: number[]) => snapshot(example.map((p, i) => ({ ...p, volume: volumes[i] })))
    const search = { ...opts, budget: 100 }
    const result = findFlips(sized([90, 9000, 890]), search)
    expect(result.flips[0].plan).toMatchObject({ start: 9, maxVolumeShare: 0.1, unknownVolume: false })
    const partial = findFlips(sized([90, 8999, 890]), search).flips[0].plan
    expect(partial.trades[1]).toMatchObject({ give: 890, get: 89, leftover: 10 })
    expect(partial.profit).toBe(1)
    for (const volumes of [[89, 9000, 890], [90, 8899, 890], [90, 9000, 889]]) {
      const capped = findFlips(sized(volumes), search)
      expect(capped.flips).toHaveLength(0)
      expect(capped.next).toBeUndefined()
    }
    expect(findFlips(sized([90, 9000]), search).flips[0].plan.unknownVolume).toBe(true)
  })

  it('ranks different starting currencies by the whole-trade return on the stake', () => {
    const { flips } = findFlips(market, { ...opts, start: [D, E], budget: 100 })
    expect(flips.map((f) => f.path[0])).toEqual([D, E])
    expect(flips[0].plan.roi).toBeGreaterThan(flips[1].plan.roi)
  })

  it('includes the upper stake boundary and never recommends a stake beyond it', () => {
    const search = { ...opts, budget: 99_999 }
    const edge = findFlips(snapshot(route(1, 1, 1.00001)), search)
    expect(edge.next?.plan).toMatchObject({ start: 100_000, end: 100_001, profit: 1 })
    expect(describePlan(edge.next!.plan).at(-1)).toContain('+0.001%')
    expect(findFlips(snapshot(route(1, 1, 1.000009)), search).next).toBeUndefined()
  })
})


describe('checking in-game offers', () => {
  const [loop] = findLoops(market, { ...opts, feePerTrade: 0.02 })
  const offers = [
    { give: '9', get: '900' },
    { give: '875', get: '88' },
    { give: '88', get: '10' },
  ]

  it('uses the entered amounts directly and excludes both unspent budget and leftover items from profit', () => {
    const { plan } = checkOffers(loop, 12, offers)
    expect(plan).toMatchObject({ start: 9, end: 10, profit: 1 })
    expect(plan?.trades.map((t) => t.leftover)).toEqual([0, 25, 0])
  })

  it('shows a loss or break-even if the final offer gets worse', () => {
    for (const get of ['8', '9']) {
      const result = checkOffers(loop, 9, [...offers.slice(0, 2), { give: '88', get }])
      expect(result.plan?.profit).toBe(Number(get) - 9)
    }
  })

  it('rejects fractional, incomplete or unaffordable trades without generating steps', () => {
    expect(checkOffers(loop, 8, offers).plan).toBeUndefined()
    expect(checkOffers(loop, 10, offers.slice(0, 2)).plan).toBeUndefined()
    for (const give of ['89', '', '0', '-1', '1.1241', '1,1241', '1e1']) {
      const result = checkOffers(loop, 10, [...offers.slice(0, 2), { give, get: '11' }])
      expect(result.error).toBeTruthy()
      expect(result.plan).toBeUndefined()
    }
  })
})
