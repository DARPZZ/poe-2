import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  analyzeCurrency,
  analyzeMarket,
  biggestMovers,
  blockLabel,
  formatPct,
  hourLabel,
  loadPriceHistory,
  seriesFor,
  topFlips,
} from '../market'
import type { PriceHistory, PricePoint } from '../price-history-types'
import { nextHours, sortedPlans } from '../../designs/terminal/market/helpers'

const HOUR = 3_600_000
const START = Date.UTC(2026, 11, 1, 3, 7) // 03:07 UTC, then 09:07, 15:07, 21:07 ...

/** Build a 6-hourly history. `price(id, ms, k)` returns exalts or null; `d(ms,k)` exalts per divine. */
function makeHistory(
  ids: string[],
  days: number,
  price: (id: string, ms: number, k: number) => number | null,
  d: (ms: number, k: number) => number = () => 400,
  skip: (k: number) => boolean = () => false,
): PriceHistory {
  const points: PricePoint[] = []
  for (let k = 0; k < days * 4; k++) {
    if (skip(k)) continue
    const ms = START + k * 6 * HOUR
    points.push({ t: new Date(ms).toISOString(), d: d(ms, k), v: ids.map((id) => price(id, ms, k)) })
  }
  return { version: 1, ids, points, updatedAt: points.at(-1)?.t }
}

const utcHour = (ms: number) => new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60

/** Day/night pattern: cheapest ~03 UTC, priciest ~15 UTC, amplitude `amp`, on a linear rise. */
function dayNight(base: number, amp: number, risePerDay: number) {
  return (ms: number) => {
    const days = (ms - START) / (24 * HOUR)
    const cyc = Math.cos((2 * Math.PI * (utcHour(ms) - 15)) / 24)
    return base * (1 + risePerDay * days) * (1 + amp * cyc)
  }
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('seriesFor', () => {
  const h = makeHistory(
    ['chaos-orb', 'divine-orb'],
    1,
    (id, _ms, k) => (id === 'chaos-orb' ? (k === 1 ? null : 10 + k) : 999),
    (_ms, k) => 400 + k * 10,
  )

  it('returns exalt prices and drops nulls', () => {
    const s = seriesFor(h, 'chaos-orb', 'exalt')
    expect(s.map((p) => p.price)).toEqual([10, 12, 13])
    expect(s[0].t).toBeInstanceOf(Date)
  })

  it('converts to divines with that point’s d', () => {
    const s = seriesFor(h, 'chaos-orb', 'divine')
    expect(s[0].price).toBeCloseTo(10 / 400)
    expect(s[2].price).toBeCloseTo(13 / 430)
  })

  it('uses d for the divine orb in exalts and 1/d for the exalted orb in divines', () => {
    expect(seriesFor(h, 'divine-orb', 'exalt').map((p) => p.price)).toEqual([400, 410, 420, 430])
    expect(seriesFor(h, 'exalted-orb', 'divine').map((p) => p.price)).toEqual([1 / 400, 1 / 410, 1 / 420, 1 / 430])
    expect(seriesFor(h, 'exalted-orb', 'exalt').every((p) => p.price === 1)).toBe(true)
  })

  it('returns [] for unknown ids and missing history', () => {
    expect(seriesFor(h, 'nope', 'exalt')).toEqual([])
    expect(seriesFor(undefined, 'chaos-orb', 'exalt')).toEqual([])
  })
})

describe('analyzeCurrency: day/night pattern', () => {
  const f = dayNight(100, 0.05, 0.02) // ±5% daily wave on top of +2%/day
  const h = makeHistory(['chaos-orb'], 10, (_id, ms) => f(ms))

  it('finds cheapest/priciest hours in UTC and a detrended swing close to the true amplitude', () => {
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC', now: new Date(START + 10 * 24 * HOUR) })
    expect(t.cheapestHour).toBe(3)
    expect(t.priciestHour).toBe(15)
    expect(t.flip.buyHour).toBe(3)
    expect(t.flip.sellHour).toBe(15)
    expect(t.flip.buyBlock).toBe('night')
    expect(t.flip.sellBlock).toBe('afternoon')
    // true deviations are ±5% → swing ≈ 10%; the rise must not inflate it
    expect(t.daySwing).toBeGreaterThan(0.09)
    expect(t.daySwing).toBeLessThan(0.11)
    expect(t.hourProfile[3].avgDeviation).toBeCloseTo(-0.05, 2)
    expect(t.hourProfile[15].avgDeviation).toBeCloseTo(0.05, 2)
    expect(Math.abs(t.hourProfile[9].avgDeviation)).toBeLessThan(0.01)
    expect(t.flip.expectedMarginPct).toBeGreaterThan(0.09)
    expect(t.flip.confidence).toBe('high')
    expect(t.flip.consistency).toBe(1)
    expect(t.flip.worthIt).toBe(true)
    expect(t.trend).toBe('rising')
  })

  it('only sampled hours have samples; profile has 24 entries and 4 blocks', () => {
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.hourProfile).toHaveLength(24)
    expect(t.hourProfile.filter((x) => x.samples > 0).map((x) => x.hour)).toEqual([3, 9, 15, 21])
    expect(t.timeBlocks.map((b) => b.key)).toEqual(['night', 'morning', 'afternoon', 'evening'])
    expect(t.timeBlocks[0].label).toBe('Night 00–06')
    expect(t.timeBlocks.every((b) => b.samples > 0)).toBe(true)
    expect(t.timeBlocks[0].avgDeviation).toBeLessThan(-0.04)
    expect(t.timeBlocks[2].avgDeviation).toBeGreaterThan(0.04)
  })

  it('shifts hours to the given time zone', () => {
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'Europe/Copenhagen' })
    expect(t.cheapestHour).toBe(4)
    expect(t.priciestHour).toBe(16)
    expect(t.flip.buyBlock).toBe('night')
    expect(t.flip.sellBlock).toBe('afternoon')
  })

  it('a pure steady rise shows no fake day/night pattern', () => {
    const rise = makeHistory(['chaos-orb'], 10, (_id, ms) => 100 * (1 + (0.03 * (ms - START)) / (24 * HOUR)))
    const t = analyzeCurrency(rise, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.daySwing).toBeLessThan(0.002)
    expect(t.flip.worthIt).toBe(false)
    expect(t.trend).toBe('rising')
  })

  it('works in divine units (pattern in the item, steady divine price)', () => {
    const hd = makeHistory(['chaos-orb'], 10, (_id, ms) => f(ms), () => 500)
    const t = analyzeCurrency(hd, 'chaos-orb', { unit: 'divine', timeZone: 'UTC' })
    expect(t.current).toBeCloseTo(f(Date.parse(hd.points.at(-1)!.t)) / 500)
    expect(t.cheapestHour).toBe(3)
    expect(t.priciestHour).toBe(15)
  })
})

describe('flip plans', () => {
  const opts = { unit: 'exalt', timeZone: 'UTC' } as const
  const overnight = (k: number) => [105, 100, 100, 95][k % 4]

  it('only pairs an evening purchase with the following morning and counts wins after costs', () => {
    const h = makeHistory(['chaos-orb'], 10, (_id, _ms, k) => k === 12 ? null : k === 20 ? 96 : overnight(k))
    const { flip } = analyzeCurrency(h, 'chaos-orb', opts)
    const plan = flip.plan!
    expect(plan).toMatchObject({ buyHour: 21, sellHour: 3, wins: 7 })
    expect(flip.pairedDays).toBe(8)
    expect(flip.consistency).toBe(7 / 8)
    expect(plan.pairs.map((p) => p.day)).toEqual([1, 2, 4, 5, 6, 7, 8, 9].map((d) => `2026-12-0${d}`))
    expect(plan.pairs[3]).toMatchObject({ buy: 95, sell: 96 })
    expect(plan.pairs[3].netReturn).toBeLessThan(0)
    expect(plan.buyLimit).toBeCloseTo(95, 0)
    expect(plan.sellTarget).toBeCloseTo(105, 0)
    expect(plan.netProfit).toBeCloseTo(plan.sellTarget - 1.02 * plan.buyLimit, 8)
    expect(plan.netReturn).toBeCloseTo(plan.netProfit / plan.buyLimit, 8)
  })

  it('keeps hours local, scales targets with the price unit and never counts a day twice', () => {
    const h = makeHistory(['chaos-orb'], 10, (_id, _ms, k) => overnight(k))
    h.points.push(h.points[4])
    const { plan } = analyzeCurrency(h, 'chaos-orb', { unit: 'divine', timeZone: 'Europe/Copenhagen' }).flip
    expect(plan).toMatchObject({ buyHour: 22, sellHour: 4, wins: 9 })
    expect(plan?.buyLimit).toBeCloseTo(95 / 400, 3)
    expect(plan?.sellTarget).toBeCloseTo(105 / 400, 3)
  })

  it('rejects a falling market despite a repeating price cycle, and requires a recent baseline', () => {
    const falling = makeHistory(['chaos-orb'], 10, (_id, _ms, k) => [103, 100, 100, 97][k % 4] * 0.92 ** Math.floor(k / 4))
    const { flip } = analyzeCurrency(falling, 'chaos-orb', opts)
    expect(flip.consistency).toBe(0)
    expect(flip.plan).toBeUndefined()
    const gap = makeHistory(['chaos-orb'], 10, (_id, _ms, k) => overnight(k))
    gap.points.splice(34, 5)
    expect(analyzeCurrency(gap, 'chaos-orb', opts).flip.plan).toBeUndefined()
  })

  it('does not recommend a lagging item or a rise too small to pay for the spread', () => {
    const h = makeHistory(['lagging', 'small'], 10, (id, _ms, k) =>
      id === 'lagging' ? (k < 38 ? overnight(k) : null) : [101, 100, 100, 100][k % 4])
    expect(analyzeCurrency(h, 'lagging', opts).untradeableReason).toMatch(/behind/)
    expect(analyzeCurrency(h, 'small', opts).flip.consistency).toBe(0)
    expect(topFlips(analyzeMarket(h, opts), 5)).toEqual([])
  })

  it('orders by cost, return or the next local entry, with overnight sales after the purchase', () => {
    const h = makeHistory(['overnight', 'cheap'], 10, (id, _ms, k) =>
      id === 'overnight' ? overnight(k) : [9.7, 10, 10.3, 10][k % 4])
    const trends = analyzeMarket(h, opts)
    expect(sortedPlans(trends, 'net', 2)[0].id).toBe('overnight')
    expect(sortedPlans(trends, 'cost', 2)[0].id).toBe('cheap')
    expect(sortedPlans(trends, 'next', 2)[0].id).toBe('cheap')
    const first = sortedPlans(trends, 'next', 21)[0]
    expect(first.id).toBe('overnight')
    const plan = first.flip.plan!
    const now = new Date(2026, 11, 1, 21, 59)
    expect(nextHours(plan, now, false)).toEqual({ buy: '21:00 · now', sell: 'Tomorrow 03:00', active: true })
    expect(nextHours(plan, now, true).active).toBe(false)
    const after = nextHours(plan, new Date(2026, 11, 1, 22), false)
    expect(after.buy).toBe('Tomorrow 21:00')
    expect(after.sell).toBe(new Date(2026, 11, 3).toLocaleDateString(undefined, { weekday: 'short' }) + ' 03:00')
  })
})

describe('analyzeCurrency: noise and confidence', () => {
  it('flat noise is never worth flipping', () => {
    const r = rng(42)
    const h = makeHistory(['chaos-orb'], 14, () => 100 * (1 + (r() - 0.5) * 0.01))
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.flip.expectedMarginPct).toBeLessThan(0.02)
    expect(t.flip.worthIt).toBe(false)
    expect(t.trend).toBe('flat')
  })

  it('under 2 days of data → low confidence, not worth it', () => {
    const f = dayNight(100, 0.1, 0)
    const h = makeHistory(['chaos-orb'], 1.5, (_id, ms) => f(ms))
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.dataDays).toBeLessThan(2)
    expect(t.flip.confidence).toBe('low')
    expect(t.flip.worthIt).toBe(false)
    expect(t.hourProfile).toHaveLength(24)
  })

  it('3–7 days of clean pattern → medium', () => {
    const f = dayNight(100, 0.05, 0)
    const h = makeHistory(['chaos-orb'], 4.5, (_id, ms) => f(ms))
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.flip.confidence).toBe('medium')
    expect(t.flip.worthIt).toBe(true)
  })
})

describe('analyzeCurrency: changes and stats', () => {
  // +1% every 6h step
  const h = makeHistory(['chaos-orb'], 9, (_id, _ms, k) => 100 * 1.01 ** k)
  const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', now: new Date(START + (9 * 24 - 3) * HOUR) })

  it('computes last, 24h and 7d changes', () => {
    expect(t.changeLast?.change).toBeCloseTo(0.01)
    expect(t.changeLast?.hours).toBe(6)
    expect(t.change24h).toBeCloseTo(1.01 ** 4 - 1)
    expect(t.change7d).toBeCloseTo(1.01 ** 28 - 1)
    expect(t.ageHours).toBeCloseTo(3)
  })

  it('computes min/max over 7d, volatility and slope', () => {
    const last = 100 * 1.01 ** 35
    expect(t.max7d).toBeCloseTo(last)
    expect(t.min7d).toBeCloseTo(100 * 1.01 ** 7)
    expect(t.volatility).toBeCloseTo(0, 6) // constant log-returns
    expect(t.slopePerDay).toBeCloseTo(4 * Math.log(1.01), 4)
    expect(t.trend).toBe('rising')
    expect(t.points).toBe(36)
    expect(t.dataDays).toBeCloseTo(8.75)
  })

  it('short history → no 7d change', () => {
    const s = makeHistory(['chaos-orb'], 2, (_id, _ms, k) => 100 - k)
    const r = analyzeCurrency(s, 'chaos-orb', { unit: 'exalt' })
    expect(r.change7d).toBeUndefined()
    expect(r.change24h).toBeCloseTo(93 / 97 - 1)
    expect(r.trend).toBe('falling')
  })
})

describe('analyzeCurrency: gaps, nulls, empty', () => {
  it('handles nulls and a 2-day gap without throwing', () => {
    const f = dayNight(100, 0.05, 0)
    const h = makeHistory(
      ['chaos-orb'],
      10,
      (_id, ms, k) => (k % 7 === 0 ? null : f(ms)),
    )
    // cut out a 2-day chunk in the middle
    h.points = h.points.filter((_, i) => i < 12 || i >= 20)
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' })
    expect(t.points).toBeGreaterThan(10)
    expect(t.cheapestHour).toBe(3)
    expect(t.priciestHour).toBe(15)
    expect(Number.isFinite(t.volatility!)).toBe(true)
  })

  it('24h change is undefined when no point sits near 24h back', () => {
    const h = makeHistory(['chaos-orb'], 5, () => 100)
    h.points = h.points.filter((_, i) => i < 8 || i === 19)
    const t = analyzeCurrency(h, 'chaos-orb', { unit: 'exalt' })
    expect(t.change24h).toBeUndefined()
    expect(t.changeLast?.hours).toBe(72)
  })

  it('empty history gives an empty, safe trend', () => {
    const empty: PriceHistory = { version: 1, ids: [], points: [] }
    const t = analyzeCurrency(empty, 'chaos-orb', { unit: 'exalt' })
    expect(t.current).toBeUndefined()
    expect(t.points).toBe(0)
    expect(t.hourProfile).toHaveLength(24)
    expect(t.timeBlocks).toHaveLength(4)
    expect(t.flip.worthIt).toBe(false)
    expect(t.flip.confidence).toBe('low')
    expect(t.trend).toBe('flat')
    expect(analyzeMarket(empty, { unit: 'exalt' })).toEqual([])
    expect(analyzeMarket(undefined, { unit: 'exalt' })).toEqual([])
    expect(analyzeCurrency(undefined, 'x', { unit: 'divine' }).points).toBe(0)
  })
})

describe('analyzeMarket / topFlips / biggestMovers', () => {
  const wave = dayNight(100, 0.06, 0)
  const small = dayNight(50, 0.03, 0)
  const r = rng(7)
  const h = makeHistory(
    ['chaos-orb', 'orb-of-annulment', 'regal-orb', 'exalted-orb'],
    10,
    (id, ms, k) =>
      id === 'chaos-orb' ? wave(ms) : id === 'orb-of-annulment' ? small(ms) : id === 'regal-orb' ? 2 * 1.02 ** k * (1 + (r() - 0.5) * 0.001) : 1,
    (_ms, k) => 400 - 3 * k,
  )

  it('analyzes all ids, adds divine in exalt unit and skips the unit currency', () => {
    const ex = analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' })
    expect(ex.map((t) => t.id).sort()).toEqual(['chaos-orb', 'divine-orb', 'orb-of-annulment', 'regal-orb'])
    expect(ex.find((t) => t.id === 'chaos-orb')?.name).toBe('Chaos Orb')
    const dv = analyzeMarket(h, { unit: 'divine', timeZone: 'UTC' })
    expect(dv.map((t) => t.id).sort()).toEqual(['chaos-orb', 'exalted-orb', 'orb-of-annulment', 'regal-orb'])
    const exa = dv.find((t) => t.id === 'exalted-orb')!
    expect(exa.trend).toBe('rising') // divine gets cheaper in exalts → exalt worth more divines
  })

  it('topFlips sorts worthIt flips by margin', () => {
    const top = topFlips(analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' }), 5)
    expect(top.map((t) => t.id)).toEqual(['chaos-orb', 'orb-of-annulment'])
    expect(topFlips(analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' }), 1)).toHaveLength(1)
  })

  it('biggestMovers ranks by absolute change', () => {
    const m = biggestMovers(analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' }), 2, '7d')
    expect(m[0].id).toBe('regal-orb')
    expect(m).toHaveLength(2)
    expect(biggestMovers(analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' }), 9, '24h')[0].id).toBe('regal-orb')
  })
})

describe('thin, noisy items', () => {
  const wave = dayNight(100, 0.06, 0)
  const r = rng(11)
  const h = makeHistory(
    ['chaos-orb', 'lesser-essence-of-ruin', 'rune-of-vital-flame'],
    10,
    (id, ms) =>
      id === 'chaos-orb' ? wave(ms)
        // cheap and swinging by multiples on single listings
        : id === 'lesser-essence-of-ruin' ? 0.2 * (r() < 0.5 ? 1 : 4)
        // worth enough, but jumps ±40% every sample
        : 20 * (1 + (r() - 0.5) * 0.8),
  )
  const trends = analyzeMarket(h, { unit: 'exalt', timeZone: 'UTC' })
  const get = (id: string) => trends.find((t) => t.id === id)!

  it('marks cheap or jumpy items untradeable with a reason', () => {
    expect(get('chaos-orb').tradeable).toBe(true)
    expect(get('lesser-essence-of-ruin').tradeable).toBe(false)
    expect(get('lesser-essence-of-ruin').untradeableReason).toMatch(/under 1 exalted/)
    expect(get('rune-of-vital-flame').tradeable).toBe(false)
    expect(get('rune-of-vital-flame').untradeableReason).toMatch(/jumps/)
  })

  it('keeps them out of flips and movers', () => {
    expect(topFlips(trends, 5).map((t) => t.id)).toEqual(['chaos-orb'])
    expect(biggestMovers(trends, 5, '24h').map((t) => t.id)).not.toContain('lesser-essence-of-ruin')
    expect(biggestMovers(trends, 5, '24h').map((t) => t.id)).not.toContain('rune-of-vital-flame')
  })

  it('an implausibly large margin is never worth it', () => {
    const big = makeHistory(['chaos-orb'], 10, (_id, ms) => dayNight(100, 0.4, 0)(ms))
    expect(analyzeCurrency(big, 'chaos-orb', { unit: 'exalt', timeZone: 'UTC' }).flip.worthIt).toBe(false)
  })
})

describe('formatting', () => {
  it('formatPct', () => {
    expect(formatPct(0.0312)).toBe('+3.1%')
    expect(formatPct(-0.2)).toBe('-20%')
    expect(formatPct(0)).toBe('0.0%')
    expect(formatPct(undefined)).toBe('–')
    expect(formatPct(0.12345, 2)).toBe('+12.35%')
  })
  it('hourLabel / blockLabel', () => {
    expect(hourLabel(3)).toBe('03:00')
    expect(hourLabel(23)).toBe('23:00')
    expect(hourLabel(24)).toBe('00:00')
    expect(blockLabel('evening')).toBe('Evening 18–24')
  })
})

describe('loadPriceHistory', () => {
  const okRes = (body: unknown) => ({ ok: true, json: async () => body }) as Response

  it('fetches under BASE_URL with no-cache and validates', async () => {
    vi.stubEnv('BASE_URL', '/poe-2/')
    const good = makeHistory(['chaos-orb'], 1, () => 1)
    const fetchMock = vi.fn(async () => okRes(good))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadPriceHistory()).resolves.toEqual(good)
    expect(fetchMock).toHaveBeenCalledWith('/poe-2/price-history.json', { cache: 'no-cache' })
  })

  it('returns undefined on bad shape, http error or throw', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okRes({ ids: 'x', points: [] })))
    await expect(loadPriceHistory()).resolves.toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false }) as Response))
    await expect(loadPriceHistory()).resolves.toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('net') }))
    await expect(loadPriceHistory()).resolves.toBeUndefined()
  })
})
