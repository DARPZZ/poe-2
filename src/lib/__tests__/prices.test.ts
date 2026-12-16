import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fallbackPrices, formatExalts, loadPrices, lookupBasePrice, priceAgeHours, type PriceSnapshot } from '../prices'
import { CURRENCY } from '../../data/currency'
import bundledRaw from '../../../public/prices.json?raw'

const CACHE_KEY = 'poe2-prices-v3'
const TTL_MS = 30 * 60 * 1000

/** Minimal in-memory Storage replacement. */
function fakeStorage() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
}

/** Five+ valid exalt values. */
const goodExalts = {
  'exalted-orb': 1,
  'divine-orb': 250,
  'chaos-orb': 8,
  'regal-orb': 0.5,
  'vaal-orb': 2,
}

function okResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as unknown as Response
}

let storage: ReturnType<typeof fakeStorage>
let fetchMock: ReturnType<typeof vi.fn>

function serve(body: unknown) {
  fetchMock.mockImplementation(async () => okResponse(body))
}

beforeEach(() => {
  storage = fakeStorage()
  fetchMock = vi.fn(async () => okResponse({}))
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('fetch', fetchMock)
  // vitest runs with DEV = true; pin it so loadPrices skips the dev-only live API path.
  vi.stubEnv('DEV', false)
  vi.stubEnv('BASE_URL', '/')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('formatExalts', () => {
  it('formats small amounts in exalts with sensible precision', () => {
    expect(formatExalts(12)).toBe('12 ex')
    expect(formatExalts(0)).toBe('0 ex')
    expect(formatExalts(0.35)).toBe('0.35 ex')
    expect(formatExalts(0.05)).toBe('0.05 ex')
    expect(formatExalts(0.0123)).toBe('0.012 ex')
    expect(formatExalts(3.456)).toBe('3.46 ex')
    expect(formatExalts(12.34)).toBe('12.3 ex')
    expect(formatExalts(123.6)).toBe('124 ex')
    expect(formatExalts(5.0)).toBe('5 ex')
  })

  it('switches to divines at half a divine', () => {
    expect(formatExalts(99, 200)).toBe('99 ex')
    expect(formatExalts(100, 200)).toBe('0.5 div')
    expect(formatExalts(280, 200)).toBe('1.4 div')
    expect(formatExalts(400, 200)).toBe('2 div')
    expect(formatExalts(2100, 200)).toBe('11 div') // >= 10 div: whole numbers
  })

  it('stays in exalts without a usable divine rate', () => {
    expect(formatExalts(500)).toBe('500 ex')
    expect(formatExalts(500, 0)).toBe('500 ex')
    expect(formatExalts(500, -5)).toBe('500 ex')
  })

  it('returns "? ex" for non-finite amounts', () => {
    expect(formatExalts(NaN)).toBe('? ex')
    expect(formatExalts(Infinity, 200)).toBe('? ex')
    expect(formatExalts(-Infinity)).toBe('? ex')
  })
})

describe('priceAgeHours', () => {
  it('is undefined without a usable timestamp', () => {
    expect(priceAgeHours(fallbackPrices())).toBeUndefined()
    expect(priceAgeHours({ ...fallbackPrices(), updatedAt: 'not a date' })).toBeUndefined()
  })

  it('measures hours since updatedAt and never goes negative', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
    expect(priceAgeHours({ ...fallbackPrices(), updatedAt: '2026-01-01T09:00:00Z' })).toBeCloseTo(3, 6)
    expect(priceAgeHours({ ...fallbackPrices(), updatedAt: '2026-01-01T12:00:00Z' })).toBe(0)
    expect(priceAgeHours({ ...fallbackPrices(), updatedAt: '2026-01-02T12:00:00Z' })).toBe(0)
  })
})

describe('fallbackPrices', () => {
  it('has one positive value per known currency and a divine rate', () => {
    const fb = fallbackPrices()
    expect(fb.isFallback).toBe(true)
    expect(fb.source).toBeTruthy()
    expect(fb.updatedAt).toBeUndefined()
    expect(Object.keys(fb.exalts).sort()).toEqual(CURRENCY.map((c) => c.id).sort())
    for (const v of Object.values(fb.exalts)) {
      expect(Number.isFinite(v)).toBe(true)
      expect(v).toBeGreaterThan(0)
    }
    expect(fb.exalts['exalted-orb']).toBe(1)
    expect(fb.divineInExalts).toBe(fb.exalts['divine-orb'])
    expect(fb.divineInExalts).toBeGreaterThan(1)
  })

  it('returns a fresh object each call', () => {
    const a = fallbackPrices()
    a.exalts['exalted-orb'] = 999
    expect(fallbackPrices().exalts['exalted-orb']).toBe(1)
  })
})

describe('loadPrices', () => {
  it('falls back to built-in estimates on garbage responses', async () => {
    for (const body of [null, 'nope', 42, [], {}, { exalts: 'x' }, { exalts: null }]) {
      storage.clear()
      serve(body)
      const p = await loadPrices()
      expect(p.isFallback).toBe(true)
      expect(storage.map.size).toBe(0)
    }
  })

  it('falls back when fetch rejects or the response is not ok', async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error('offline')
    })
    expect((await loadPrices()).isFallback).toBe(true)
    fetchMock.mockImplementation(async () => ({ ok: false, status: 404, json: async () => ({ exalts: goodExalts }) }) as unknown as Response)
    expect((await loadPrices()).isFallback).toBe(true)
  })

  it('fetches the bundled prices.json under BASE_URL', async () => {
    vi.stubEnv('BASE_URL', '/poe-2/')
    serve({ exalts: goodExalts })
    await loadPrices()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/poe-2/prices.json')
  })

  it('needs at least 5 valid exalt values', async () => {
    const four = { 'exalted-orb': 1, 'divine-orb': 250, 'chaos-orb': 8, 'regal-orb': 0.5 }
    serve({ exalts: { ...four, 'vaal-orb': 0, 'orb-of-chance': -1, 'orb-of-alchemy': 'x', 'mirror-of-kalandra': NaN } })
    expect((await loadPrices()).isFallback).toBe(true)
    serve({ exalts: { ...four, 'vaal-orb': 2 } })
    expect((await loadPrices()).isFallback).toBe(false)
  })

  it('filters invalid values, merges over the fallback, and lists estimated ids', async () => {
    const fb = fallbackPrices()
    serve({
      source: 'poe.ninja',
      updatedAt: '2026-01-01T00:00:00Z',
      league: 'Test League',
      exalts: { ...goodExalts, 'orb-of-chance': 0, 'orb-of-alchemy': -3, 'mirror-of-kalandra': 'lots', 'some-new-thing': 7 },
      divineInExalts: 240,
    })
    const p = await loadPrices()
    expect(p.isFallback).toBe(false)
    expect(p.source).toBe('poe.ninja')
    expect(p.updatedAt).toBe('2026-01-01T00:00:00Z')
    expect(p.league).toBe('Test League')
    expect(p.divineInExalts).toBe(240)
    expect(p.exalts['divine-orb']).toBe(250)
    expect(p.exalts['chaos-orb']).toBe(8)
    expect(p.exalts['some-new-thing']).toBe(7)
    // invalid live values do not override the built-in estimate
    expect(p.exalts['orb-of-chance']).toBe(fb.exalts['orb-of-chance'])
    expect(p.exalts['orb-of-alchemy']).toBe(fb.exalts['orb-of-alchemy'])
    expect(p.exalts['mirror-of-kalandra']).toBe(fb.exalts['mirror-of-kalandra'])
    for (const v of Object.values(p.exalts)) expect(v).toBeGreaterThan(0)
    // every fallback id is present
    for (const id of Object.keys(fb.exalts)) expect(p.exalts[id]).toBeGreaterThan(0)
    expect(p.estimatedIds).toBeDefined()
    expect(p.estimatedIds).toContain('orb-of-chance')
    expect(p.estimatedIds).toContain('mirror-of-kalandra')
    expect(p.estimatedIds).not.toContain('divine-orb')
    expect(p.estimatedIds).not.toContain('some-new-thing')
  })

  it('defaults source and derives divineInExalts from the divine-orb value', async () => {
    serve({ source: '', exalts: goodExalts, divineInExalts: -1, updatedAt: 5, league: {} })
    const p = await loadPrices()
    expect(p.source).toBe('unknown')
    expect(p.divineInExalts).toBe(250)
    expect(p.updatedAt).toBeUndefined()
    expect(p.league).toBeUndefined()
  })

  it('carries valid uniques through and drops invalid entries', async () => {
    serve({ exalts: goodExalts, uniques: { Headhunter: 5000, 'Bad One': 0, Worse: -2, NaNny: 'x', '': 10, "Atziri's Step": 12.5 } })
    const p = await loadPrices()
    expect(p.uniques).toEqual({ Headhunter: 5000, "Atziri's Step": 12.5 })
  })

  it('omits uniques when none are valid or the field is malformed', async () => {
    for (const uniques of [{}, { A: 0, B: 'x' }, [1, 2, 3], 'x', null, undefined]) {
      storage.clear()
      serve({ exalts: goodExalts, uniques })
      const p = await loadPrices()
      expect(p.isFallback).toBe(false)
      expect('uniques' in p).toBe(false)
    }
  })

  it('carries valid bases through, sorted by ilvl, dropping bad names and points', async () => {
    serve({
      exalts: goodExalts,
      bases: {
        'Heavy Belt': [
          { ilvl: 82, exalts: 3 },
          { ilvl: 1, exalts: 0.5 },
          { ilvl: 0, exalts: 9 },
          { ilvl: 101, exalts: 9 },
          { ilvl: 50.5, exalts: 9 },
          { ilvl: 60, exalts: 0 },
          { ilvl: 70, exalts: -1 },
          { ilvl: 75, exalts: 'x' },
          { ilvl: '80', exalts: 2 },
          null,
          7,
        ],
        'Stellar Amulet': [{ ilvl: 100, exalts: 12 }],
        'All Bad': [{ ilvl: 0, exalts: 1 }],
        Empty: [],
        NotArray: { ilvl: 1, exalts: 1 },
        '': [{ ilvl: 1, exalts: 1 }],
        '  ': [{ ilvl: 1, exalts: 1 }],
      },
    })
    const p = await loadPrices()
    expect(p.bases).toEqual({
      'Heavy Belt': [
        { ilvl: 1, exalts: 0.5 },
        { ilvl: 82, exalts: 3 },
      ],
      'Stellar Amulet': [{ ilvl: 100, exalts: 12 }],
    })
  })

  it('omits bases when none are valid or the field is malformed', async () => {
    for (const bases of [{}, { A: [] }, { A: [{ ilvl: 0, exalts: 1 }] }, [1, 2], 'x', null, undefined]) {
      storage.clear()
      serve({ exalts: goodExalts, bases })
      const p = await loadPrices()
      expect(p.isFallback).toBe(false)
      expect('bases' in p).toBe(false)
    }
  })

  it('keeps bases through the cache round trip', async () => {
    serve({ exalts: goodExalts, bases: { 'Heavy Belt': [{ ilvl: 1, exalts: 2 }] } })
    await loadPrices()
    fetchMock.mockClear()
    const p = await loadPrices()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(p.bases).toEqual({ 'Heavy Belt': [{ ilvl: 1, exalts: 2 }] })
  })

  it('writes the bundled snapshot to the cache', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'))
    serve({ source: 'poe.ninja', exalts: goodExalts })
    await loadPrices()
    const raw = storage.getItem(CACHE_KEY)
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as { fetchedAt: number; data: PriceSnapshot }
    expect(parsed.fetchedAt).toBe(Date.parse('2026-06-01T00:00:00Z'))
    expect(parsed.data.source).toBe('poe.ninja')
  })

  it('uses a cache entry within the TTL without fetching', async () => {
    const now = Date.now()
    storage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: now - TTL_MS + 60_000, data: { source: 'cached', exalts: goodExalts, uniques: { Foo: 3 } } }))
    const p = await loadPrices()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(p.source).toBe('cached')
    expect(p.uniques).toEqual({ Foo: 3 })
    expect(p.isFallback).toBe(false)
  })

  it('ignores expired, future-dated, malformed and invalid cache entries', async () => {
    const now = Date.now()
    const entries = [
      JSON.stringify({ fetchedAt: now - TTL_MS - 60_000, data: { source: 'cached', exalts: goodExalts } }),
      JSON.stringify({ fetchedAt: now + 60 * 60_000, data: { source: 'cached', exalts: goodExalts } }),
      JSON.stringify({ fetchedAt: 'yesterday', data: { source: 'cached', exalts: goodExalts } }),
      JSON.stringify({ fetchedAt: now, data: { source: 'cached', exalts: { 'exalted-orb': 1 } } }),
      '{not json',
    ]
    for (const entry of entries) {
      storage.clear()
      fetchMock.mockClear()
      storage.setItem(CACHE_KEY, entry)
      serve({ source: 'network', exalts: goodExalts })
      const p = await loadPrices()
      expect(p.source).toBe('network')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  })

  it('ignores caches stored under another key', async () => {
    storage.setItem('poe2-prices-v2', JSON.stringify({ fetchedAt: Date.now(), data: { source: 'old', exalts: goodExalts } }))
    storage.setItem('poe2-prices-v1', JSON.stringify({ fetchedAt: Date.now(), data: { source: 'old', exalts: goodExalts } }))
    serve({ source: 'network', exalts: goodExalts })
    expect((await loadPrices()).source).toBe('network')
  })

  it('survives a throwing localStorage', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    })
    serve({ source: 'network', exalts: goodExalts })
    expect((await loadPrices()).source).toBe('network')
  })

  it('in dev, prefers the live API and caches it', async () => {
    vi.stubEnv('DEV', true)
    fetchMock.mockImplementation(async (url: unknown) =>
      okResponse(String(url).includes('/api/live-prices') ? { source: 'live', exalts: goodExalts } : { source: 'bundled', exalts: goodExalts }),
    )
    const p = await loadPrices()
    expect(p.source).toBe('live')
    expect(fetchMock.mock.calls[0][0]).toBe('/api/live-prices')
    expect(storage.getItem(CACHE_KEY)).not.toBeNull()
  })

  it('in dev, falls through to the bundled file when the live API fails', async () => {
    vi.stubEnv('DEV', true)
    fetchMock.mockImplementation(async (url: unknown) =>
      String(url).includes('/api/live-prices')
        ? ({ ok: false, status: 502, json: async () => ({}) } as unknown as Response)
        : okResponse({ source: 'bundled', exalts: goodExalts }),
    )
    expect((await loadPrices()).source).toBe('bundled')
  })
})

describe('lookupBasePrice', () => {
  const snap: PriceSnapshot = {
    ...fallbackPrices(),
    isFallback: false,
    bases: {
      'Heavy Belt': [
        { ilvl: 1, exalts: 0.5 },
        { ilvl: 75, exalts: 2 },
        { ilvl: 82, exalts: 6 },
      ],
      "Gold Ring": [{ ilvl: 1, exalts: 1 }],
      "Hunter's Hood": [{ ilvl: 45, exalts: 4 }],
    },
  }

  it('picks the highest point at or below the item level', () => {
    expect(lookupBasePrice(snap, 'Heavy Belt', 1)).toEqual({ name: 'Heavy Belt', ilvl: 1, exalts: 0.5 })
    expect(lookupBasePrice(snap, 'Heavy Belt', 74)).toEqual({ name: 'Heavy Belt', ilvl: 1, exalts: 0.5 })
    expect(lookupBasePrice(snap, 'Heavy Belt', 75)).toEqual({ name: 'Heavy Belt', ilvl: 75, exalts: 2 })
    expect(lookupBasePrice(snap, 'Heavy Belt', 81)).toEqual({ name: 'Heavy Belt', ilvl: 75, exalts: 2 })
    expect(lookupBasePrice(snap, 'Heavy Belt', 82)).toEqual({ name: 'Heavy Belt', ilvl: 82, exalts: 6 })
    expect(lookupBasePrice(snap, 'Heavy Belt', 100)).toEqual({ name: 'Heavy Belt', ilvl: 82, exalts: 6 })
  })

  it('uses the lowest point when the item level is unknown', () => {
    expect(lookupBasePrice(snap, 'Heavy Belt', undefined)).toEqual({ name: 'Heavy Belt', ilvl: 1, exalts: 0.5 })
    expect(lookupBasePrice(snap, 'Heavy Belt', NaN)).toEqual({ name: 'Heavy Belt', ilvl: 1, exalts: 0.5 })
  })

  it('returns undefined when every point needs a higher item level', () => {
    expect(lookupBasePrice(snap, "Hunter's Hood", 30)).toBeUndefined()
    expect(lookupBasePrice(snap, "Hunter's Hood", 45)?.exalts).toBe(4)
  })

  it('matches names ignoring case and apostrophes, returning the stored name', () => {
    expect(lookupBasePrice(snap, 'heavy belt', 80)?.name).toBe('Heavy Belt')
    expect(lookupBasePrice(snap, '  HEAVY   BELT ', 80)?.exalts).toBe(2)
    expect(lookupBasePrice(snap, 'Hunters Hood', 50)?.name).toBe("Hunter's Hood")
    expect(lookupBasePrice(snap, 'Hunter\u2019s Hood', 50)?.name).toBe("Hunter's Hood")
  })

  it('returns undefined for unknown bases, empty names, or snapshots without bases', () => {
    expect(lookupBasePrice(snap, 'Plate Belt', 80)).toBeUndefined()
    expect(lookupBasePrice(snap, undefined, 80)).toBeUndefined()
    expect(lookupBasePrice(snap, '', 80)).toBeUndefined()
    expect(lookupBasePrice(fallbackPrices(), 'Heavy Belt', 80)).toBeUndefined()
    expect(lookupBasePrice({ ...snap, bases: { 'Heavy Belt': [] } }, 'Heavy Belt', 80)).toBeUndefined()
  })
})

describe('bundled public/prices.json', () => {
  const data = JSON.parse(bundledRaw) as {
    exalts?: Record<string, unknown>
    divineInExalts?: unknown
    uniques?: Record<string, unknown>
    bases?: unknown
    updatedAt?: unknown
  }

  it('has exalt values for the core currencies', () => {
    expect(data.exalts).toBeTypeOf('object')
    const ex = data.exalts!
    expect(ex['exalted-orb']).toBeTypeOf('number')
    expect(ex['exalted-orb'] as number).toBeCloseTo(1, 1)
    expect(ex['divine-orb']).toBeTypeOf('number')
    expect(ex['divine-orb'] as number).toBeGreaterThan(1)
    expect(Object.keys(ex).length).toBeGreaterThanOrEqual(5)
  })

  it('has a positive divine rate', () => {
    expect(data.divineInExalts).toBeTypeOf('number')
    expect(Number.isFinite(data.divineInExalts)).toBe(true)
    expect(data.divineInExalts as number).toBeGreaterThan(0)
  })

  it('has only positive finite numbers in uniques (if present)', () => {
    if (data.uniques === undefined) return
    expect(typeof data.uniques === 'object' && !Array.isArray(data.uniques)).toBe(true)
    const bad = Object.entries(data.uniques).filter(([k, v]) => !k || typeof v !== 'number' || !Number.isFinite(v) || v <= 0)
    expect(bad).toEqual([])
  })

  it('has well-formed bases (if present)', () => {
    if (data.bases === undefined) return
    expect(typeof data.bases === 'object' && data.bases !== null && !Array.isArray(data.bases)).toBe(true)
    for (const [name, pts] of Object.entries(data.bases as Record<string, unknown>)) {
      expect(name.trim()).not.toBe('')
      expect(Array.isArray(pts) && pts.length > 0).toBe(true)
      const list = pts as { ilvl: unknown; exalts: unknown }[]
      for (const p of list) {
        expect(Number.isInteger(p.ilvl) && (p.ilvl as number) >= 1 && (p.ilvl as number) <= 100).toBe(true)
        expect(typeof p.exalts === 'number' && Number.isFinite(p.exalts) && p.exalts > 0).toBe(true)
      }
      const ilvls = list.map((p) => p.ilvl as number)
      expect(ilvls).toEqual([...ilvls].sort((a, b) => a - b))
    }
  })

  it('normalises to a usable live snapshot', async () => {
    serve(data)
    const p = await loadPrices()
    expect(p.isFallback).toBe(false)
    expect(p.divineInExalts).toBeGreaterThan(0)
  })
})
