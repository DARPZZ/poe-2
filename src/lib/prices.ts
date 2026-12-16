// Live price layer: dev live API -> localStorage cache -> bundled prices.json -> built-in estimates.
import { CURRENCY } from '../data/currency'

export interface PriceSnapshot {
  /** Where the numbers came from, e.g. "poe.ninja" or "built-in estimates". */
  source: string
  /** ISO time the snapshot was taken; undefined for built-in estimates. */
  updatedAt?: string
  league?: string
  /** Currency id (CurrencyDef.id) -> value in Exalted Orbs. */
  exalts: Record<string, number>
  /** Exalted Orbs per Divine Orb, if known. */
  divineInExalts?: number
  /** True when these are the built-in fallback numbers, not live data. */
  isFallback: boolean
  /** Unique item name (exact in-game name, e.g. "Headhunter") -> typical price in Exalted Orbs, if known. */
  uniques?: Record<string, number>
  /** Currency ids missing from the live/bundled data and filled from built-in estimates. */
  estimatedIds?: string[]
}

export function fallbackPrices(): PriceSnapshot {
  return {
    source: 'built-in estimates',
    exalts: Object.fromEntries(CURRENCY.map((c) => [c.id, c.approxExalts])),
    divineInExalts: CURRENCY.find((c) => c.id === 'divine-orb')?.approxExalts,
    isFallback: true,
  }
}

const CACHE_KEY = 'poe2-prices-v2' // v2: snapshots carry `uniques`
const CACHE_TTL_MS = 30 * 60 * 1000
const FETCH_TIMEOUT_MS = 8000

const isPosNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** Validate an untrusted object and merge it over the built-in estimates. Returns undefined if unusable. */
function normalize(raw: unknown): PriceSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  if (!r.exalts || typeof r.exalts !== 'object') return undefined
  const live: Record<string, number> = {}
  for (const [k, v] of Object.entries(r.exalts as Record<string, unknown>)) if (isPosNum(v)) live[k] = v
  if (Object.keys(live).length < 5) return undefined

  const fb = fallbackPrices()
  const estimatedIds = Object.keys(fb.exalts).filter((id) => !(id in live))
  const divine = isPosNum(r.divineInExalts) ? r.divineInExalts : (live['divine-orb'] ?? fb.divineInExalts)
  const uniques: Record<string, number> = {}
  if (r.uniques && typeof r.uniques === 'object' && !Array.isArray(r.uniques)) {
    for (const [k, v] of Object.entries(r.uniques as Record<string, unknown>)) if (k && isPosNum(v)) uniques[k] = v
  }
  return {
    source: typeof r.source === 'string' && r.source ? r.source : 'unknown',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
    league: typeof r.league === 'string' ? r.league : undefined,
    exalts: { ...fb.exalts, ...live },
    divineInExalts: divine,
    isFallback: false,
    ...(Object.keys(uniques).length ? { uniques } : {}),
    estimatedIds,
  }
}

async function fetchJson(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function tryFetch(url: string, init?: RequestInit, timeoutMs?: number): Promise<PriceSnapshot | undefined> {
  try {
    return normalize(await fetchJson(url, init, timeoutMs))
  } catch {
    return undefined
  }
}

function readCache(): PriceSnapshot | undefined {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return undefined
    const { fetchedAt, data } = JSON.parse(raw) as { fetchedAt?: number; data?: unknown }
    if (typeof fetchedAt !== 'number' || Date.now() - fetchedAt > CACHE_TTL_MS || fetchedAt > Date.now()) return undefined
    return normalize(data)
  } catch {
    return undefined
  }
}

function writeCache(s: PriceSnapshot): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: Date.now(), data: s }))
  } catch {
    /* storage full / disabled */
  }
}

/** Load the freshest prices available. Never throws; falls back to built-in estimates. */
export async function loadPrices(): Promise<PriceSnapshot> {
  try {
    if (import.meta.env.DEV) {
      const live = await tryFetch('/api/live-prices', { cache: 'no-store' }, 45_000) // first upstream fetch (currency + uniques) takes ~25 s
      if (live) {
        writeCache(live)
        return live
      }
    }
    const cached = readCache()
    if (cached) return cached
    const bundled = await tryFetch(`${import.meta.env.BASE_URL}prices.json`, { cache: 'no-cache' })
    if (bundled) {
      writeCache(bundled)
      return bundled
    }
  } catch {
    /* fall through */
  }
  return fallbackPrices()
}

/** Hours since the snapshot was taken, or undefined if unknown. */
export function priceAgeHours(s: PriceSnapshot): number | undefined {
  if (!s.updatedAt) return undefined
  const t = Date.parse(s.updatedAt)
  if (Number.isNaN(t)) return undefined
  return Math.max(0, (Date.now() - t) / 3_600_000)
}

function trim(n: number, digits: number): string {
  const s = n.toFixed(digits)
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}

/** "0.35 ex", "12 ex", or "1.4 div" when the amount is at least half a Divine Orb. */
export function formatExalts(n: number, divineInExalts?: number): string {
  if (!Number.isFinite(n)) return '? ex'
  if (divineInExalts && divineInExalts > 0 && n >= divineInExalts * 0.5) {
    const d = n / divineInExalts
    return `${trim(d, d >= 10 ? 0 : 1)} div`
  }
  const a = Math.abs(n)
  const digits = a === 0 ? 0 : a < 0.1 ? 3 : a < 10 ? 2 : a < 100 ? 1 : 0
  return `${trim(n, digits) || '0'} ex`
}

