import { describe, expect, it } from 'vitest'
// Plain-JS build script without type declarations (results are typed via PriceHistory below).
// @ts-expect-error TS7016 untyped .mjs module
import { appendSnapshot, mergeHourly, trimHistory, serializeHistory, MIN_POINT_INTERVAL_MS, RETENTION_DAYS } from '../../../scripts/price-history.mjs'
import { PRICE_HISTORY_RETENTION_DAYS, type PriceHistory } from '../price-history-types'

const HOUR = 3_600_000
const T0 = Date.parse('2026-12-01T00:07:00Z')

function snap(exalts: Record<string, number>, extra: { league?: string; divine?: number; uniques?: Record<string, number> } = {}) {
  const divine = extra.divine ?? 200
  return {
    source: 'test',
    updatedAt: new Date(T0).toISOString(),
    league: extra.league ?? 'L1',
    exalts: { 'exalted-orb': 1, 'divine-orb': divine, ...exalts },
    divineInExalts: divine,
    isFallback: false,
    uniques: extra.uniques,
  }
}

const col = (h: PriceHistory, id: string) => h.points.map((p) => p.v[h.ids.indexOf(id)])

describe('price-history script', () => {
  it('matches the contract retention and samples every ~6 h', () => {
    expect(RETENTION_DAYS).toBe(PRICE_HISTORY_RETENTION_DAYS)
    expect(MIN_POINT_INTERVAL_MS).toBe(5 * HOUR)
  })

  it('starts a history from nothing and rounds to 4 significant digits', () => {
    const h: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9.123456 }, { divine: 220.56 }), T0)
    expect(h.version).toBe(1)
    expect(h.league).toBe('L1')
    expect(h.updatedAt).toBe(new Date(T0).toISOString())
    expect(h.points).toHaveLength(1)
    expect(h.points[0].d).toBe(220.6)
    expect(col(h, 'chaos-orb')).toEqual([9.123])
    expect(h.ids).toHaveLength(h.points[0].v.length)
  })

  it('appends new ids and back-fills older points with null', () => {
    let h: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9 }), T0)
    h = appendSnapshot(h, snap({ 'chaos-orb': 10, 'orb-of-annulment': 50 }), T0 + 6 * HOUR)
    expect(h.points).toHaveLength(2)
    expect(col(h, 'orb-of-annulment')).toEqual([null, 50])
    expect(col(h, 'chaos-orb')).toEqual([9, 10])
    for (const p of h.points) expect(p.v).toHaveLength(h.ids.length)
    // An id missing from a later snapshot is null there, not dropped.
    h = appendSnapshot(h, snap({ 'orb-of-annulment': 55 }), T0 + 12 * HOUR)
    expect(col(h, 'chaos-orb')).toEqual([9, 10, null])
  })

  it('skips a point when the newest one is younger than 5 hours', () => {
    const h1: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9 }), T0)
    const h2: PriceHistory = appendSnapshot(h1, snap({ 'chaos-orb': 99 }), T0 + 5 * HOUR - 60_000)
    expect(h2.points).toHaveLength(1)
    expect(col(h2, 'chaos-orb')).toEqual([9])
    const h3: PriceHistory = appendSnapshot(h2, snap({ 'chaos-orb': 11 }), T0 + 5 * HOUR)
    expect(col(h3, 'chaos-orb')).toEqual([9, 11])
  })

  it('resets the history when the league changes', () => {
    let h: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9, 'old-thing': 3 }), T0)
    h = appendSnapshot(h, snap({ 'chaos-orb': 1 }, { league: 'L2' }), T0 + HOUR)
    expect(h.league).toBe('L2')
    expect(h.points).toHaveLength(1)
    expect(h.ids).not.toContain('old-thing')
    expect(col(h, 'chaos-orb')).toEqual([1])
  })

  it('does not track unique items', () => {
    const h: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9, 'kalandras-touch': 5000 }, { uniques: { "Kalandra's Touch": 5000 } }), T0)
    expect(h.ids).toContain('chaos-orb')
    expect(h.ids).not.toContain('kalandras-touch')
  })

  it('trims points older than the retention window and ids left without prices', () => {
    let h: PriceHistory = appendSnapshot(undefined, snap({ 'gone-orb': 4 }), T0)
    h = appendSnapshot(h, snap({ 'chaos-orb': 9 }), T0 + 2 * 24 * HOUR)
    const later = T0 + (RETENTION_DAYS + 1) * 24 * HOUR
    const t = trimHistory(h, later)
    expect(t.points).toHaveLength(1)
    expect(t.points[0].t).toBe(new Date(T0 + 2 * 24 * HOUR).toISOString())
    expect(t.ids).not.toContain('gone-orb')
    expect(t.points[0].v).toHaveLength(t.ids.length)
    expect(t.updatedAt).toBe(t.points[0].t)
    expect(trimHistory(h, T0 + 100 * 24 * HOUR).points).toEqual([])
  })

  describe('mergeHourly (poe2scout hourly rows)', () => {
    const H = Date.parse('2026-12-10T00:00:00Z')
    const row = (hoursAfter: number, chaos: number, divine = 200, extra: Record<string, number> = {}) => ({
      t: new Date(H + hoursAfter * HOUR + 58 * 60_000 - HOUR).toISOString(), // poe2scout stamps at :58
      d: divine,
      exalts: { 'chaos-orb': chaos, 'divine-orb': divine, ...extra },
    })
    const now = H + 30 * HOUR
    const times = (h: PriceHistory) => h.points.map((p) => (Date.parse(p.t) - H) / HOUR)

    it('builds hourly points in time order from unsorted rows, on whole hours', () => {
      const h: PriceHistory = mergeHourly(undefined, { league: 'L1', rows: [row(2, 12), row(0, 10), row(1, 11)] }, now)
      expect(h.league).toBe('L1')
      expect(times(h)).toEqual([0, 1, 2])
      expect(h.points[0].t).toBe('2026-12-10T00:00:00.000Z')
      expect(col(h, 'chaos-orb')).toEqual([10, 11, 12])
      expect(col(h, 'exalted-orb')).toEqual([1, 1, 1])
      expect(h.updatedAt).toBe(h.points[2].t)
    })

    it('ignores overlap with existing points and dedupes rows by hour', () => {
      let h: PriceHistory = mergeHourly(undefined, { league: 'L1', rows: [row(0, 10), row(1, 11)] }, now)
      // Re-fetched window overlaps hours 0-1 (with different values) and repeats hour 3.
      h = mergeHourly(h, { league: 'L1', rows: [row(0, 99), row(1, 99), row(2, 12), row(3, 13), row(3, 14)] }, now)
      expect(times(h)).toEqual([0, 1, 2, 3])
      expect(col(h, 'chaos-orb')).toEqual([10, 11, 12, 14])
    })

    it('keeps gaps as gaps and back-fills new ids with null', () => {
      let h: PriceHistory = mergeHourly(undefined, { league: 'L1', rows: [row(0, 10)] }, now)
      h = mergeHourly(h, { league: 'L1', rows: [row(7, 17, 210, { 'orb-of-annulment': 50 })] }, now)
      expect(times(h)).toEqual([0, 7])
      expect(col(h, 'orb-of-annulment')).toEqual([null, 50])
      expect(h.points.map((p) => p.d)).toEqual([200, 210])
      for (const p of h.points) expect(p.v).toHaveLength(h.ids.length)
    })

    it('skips rows without a divine price, in the future, or past retention; resets on league change', () => {
      let h: PriceHistory = mergeHourly(undefined, { league: 'L1', rows: [{ ...row(0, 10), d: 0 }, row(1, 11), row(40, 50)] }, now)
      expect(times(h)).toEqual([1])
      h = mergeHourly(h, { league: 'L2', rows: [row(2, 5)] }, now)
      expect(h.league).toBe('L2')
      expect(times(h)).toEqual([2])
      const old: PriceHistory = mergeHourly(undefined, { league: 'L1', rows: [row(0, 10), row(1, 11)] }, H + (RETENTION_DAYS * 24 + 0.5) * HOUR)
      expect(times(old)).toEqual([1])
    })
  })

  it('serializes to valid JSON matching the input', () => {
    let h: PriceHistory = appendSnapshot(undefined, snap({ 'chaos-orb': 9 }), T0)
    h = appendSnapshot(h, snap({ 'chaos-orb': 10 }), T0 + 6 * HOUR)
    expect(JSON.parse(serializeHistory(h))).toEqual(h)
  })
})
