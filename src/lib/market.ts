// Market trend analysis over public/price-history.json: price changes, volatility, and the day/night
// pattern of each currency so the user can see when to buy (cheap hours) and when to sell (pricey hours).
// Pure functions except loadPriceHistory. The hourly feed can have gaps or six-hourly fallback quotes.
import { getCurrency } from '../data/currency'
import type { PriceHistory } from './price-history-types'

export type { PriceHistory, PricePoint } from './price-history-types'

export type MarketUnit = 'exalt' | 'divine'

export interface SeriesPoint {
  t: Date
  price: number
}

export interface HourStat {
  /** Local hour 0-23 in the chosen time zone. */
  hour: number
  /**
   * Median deviation (fraction, 0.03 = +3%) of prices sampled in this hour from the centred 24h
   * moving average. 0 when samples is 0.
   */
  avgDeviation: number
  /** Number of detrended samples in this hour. 0 = no data for this hour (not sampled). */
  samples: number
}

export type TimeBlockKey = 'night' | 'morning' | 'afternoon' | 'evening'

export interface TimeBlockStat {
  key: TimeBlockKey
  /** e.g. "Night 00–06" */
  label: string
  /** Local start hour (inclusive) and end hour (exclusive). */
  startHour: number
  endHour: number
  avgDeviation: number
  samples: number
}

export type Confidence = 'low' | 'medium' | 'high'

export interface FlipPair {
  /** Calendar date of purchase in the analysis time zone, as YYYY-MM-DD. */
  day: string
  buy: number
  sell: number
  netReturn: number
}

export interface FlipPlan {
  buyHour: number
  sellHour: number
  buyLimit: number
  sellTarget: number
  netProfit: number
  netReturn: number
  wins: number
  pairs: FlipPair[]
}

export interface FlipAdvice {
  /** Local hour that is cheapest on average (buy), among sampled hours. undefined without data. */
  buyHour?: number
  /** Local hour that is priciest on average (sell), among sampled hours. */
  sellHour?: number
  buyBlock?: TimeBlockKey
  sellBlock?: TimeBlockKey
  /**
   * Expected gross margin buying at buyHour and selling at sellHour, as a FRACTION
   * (0.05 = 5%; format with formatPct). 0 without data.
   */
  expectedMarginPct: number
  confidence: Confidence
  /** Share of complete pairs that cleared the estimated round-trip cost. */
  consistency?: number
  /** Days with a purchase quote and the following sale quote, including overnight sales. */
  pairedDays: number
  /** A positive net margin with sufficient evidence and a recent price baseline. */
  worthIt: boolean
  plan?: FlipPlan
}

export interface CurrencyTrend {
  id: string
  name: string
  unit: MarketUnit
  /** Latest known price in `unit`. undefined when the currency has no data. */
  current?: number
  /** Time of the latest known price. */
  lastAt?: Date
  /** Hours between `now` and lastAt. */
  ageHours?: number
  /** Change vs the previous known point (fraction), and how many hours apart those points are. */
  changeLast?: { change: number; hours: number }
  /** Changes as fractions (0.05 = +5%); undefined if there is no point near that far back. */
  change24h?: number
  change7d?: number
  /** Lowest / highest price over the last 7 days (in `unit`). */
  min7d?: number
  max7d?: number
  /** Standard deviation of per-step log returns (≈ typical move per sample step). */
  volatility?: number
  /** Least-squares slope of log price over the last 3 days, per day (≈ fraction per day). */
  slopePerDay?: number
  trend: 'rising' | 'falling' | 'flat'
  /** Always 24 entries, hour 0..23 local. Unsampled hours have samples 0. */
  hourProfile: HourStat[]
  /** Always 4 entries: night, morning, afternoon, evening (local). */
  timeBlocks: TimeBlockStat[]
  cheapestHour?: number
  priciestHour?: number
  /** priciest avgDeviation - cheapest avgDeviation (fraction). */
  daySwing: number
  flip: FlipAdvice
  /**
   * Liquid enough to trust: worth at least MIN_TRADE_EXALTS, priced in most hours, and not jumping
   * around wildly from hour to hour. Thinly traded items swing hundreds of percent on a single
   * listing, which is noise, not a day/night pattern.
   */
  tradeable: boolean
  /** Why it is not tradeable, for the UI. */
  untradeableReason?: string
  /** Days spanned by the known prices. */
  dataDays: number
  /** Number of known (non-null) prices. */
  points: number
  /** The price series in `unit`, for charts. */
  series: SeriesPoint[]
}

export interface AnalyzeOptions {
  unit: MarketUnit
  now?: Date
  /** IANA zone for hour-of-day grouping. Default: the browser's zone. */
  timeZone?: string
}

/** Assumed round-trip cost of a flip (spread + fees): a margin must beat this to be worth it. */
export const FLIP_FEE = 0.02
/** Items cheaper than this (in exalts) are too thin/noisy to flip or list as movers. */
export const MIN_TRADE_EXALTS = 1
/** Share of hours that must have a price for an item to count as tradeable. */
const MIN_COVERAGE = 0.6
/** Median hour-to-hour move above this means the price is listing noise. */
const MAX_TYPICAL_STEP = 0.08
/** A day/night margin above this is almost always noise from thin trading, not a real pattern. */
const MAX_PLAUSIBLE_MARGIN = 0.3

const HOUR = 3_600_000
const DAY = 24 * HOUR

const BLOCKS: { key: TimeBlockKey; label: string; startHour: number; endHour: number }[] = [
  { key: 'night', label: 'Night 00–06', startHour: 0, endHour: 6 },
  { key: 'morning', label: 'Morning 06–12', startHour: 6, endHour: 12 },
  { key: 'afternoon', label: 'Afternoon 12–18', startHour: 12, endHour: 18 },
  { key: 'evening', label: 'Evening 18–24', startHour: 18, endHour: 24 },
]

// ---------- loading ----------

function isPriceHistory(x: unknown): x is PriceHistory {
  if (!x || typeof x !== 'object') return false
  const h = x as Record<string, unknown>
  if (!Array.isArray(h.ids) || !h.ids.every((s) => typeof s === 'string')) return false
  if (!Array.isArray(h.points)) return false
  return h.points.every((p) => {
    if (!p || typeof p !== 'object') return false
    const q = p as Record<string, unknown>
    return (
      typeof q.t === 'string' &&
      typeof q.d === 'number' &&
      Array.isArray(q.v) &&
      q.v.every((n) => n === null || typeof n === 'number')
    )
  })
}

/** Fetch public/price-history.json. Never throws; undefined on any error or bad shape. */
export async function loadPriceHistory(): Promise<PriceHistory | undefined> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}price-history.json`, { cache: 'no-cache' })
    if (!res.ok) return undefined
    const data: unknown = await res.json()
    return isPriceHistory(data) ? data : undefined
  } catch {
    return undefined
  }
}

// ---------- series ----------

const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/**
 * Price series of one currency in the given unit, sorted by time, nulls/invalid values dropped.
 * 'divine-orb' in exalts uses `d`; 'exalted-orb' in divines is 1/d.
 */
export function seriesFor(history: PriceHistory | undefined, id: string, unit: MarketUnit): SeriesPoint[] {
  if (!history || !Array.isArray(history.points)) return []
  const idx = history.ids.indexOf(id)
  const out: SeriesPoint[] = []
  for (const p of history.points) {
    const ms = Date.parse(p.t)
    if (Number.isNaN(ms)) continue
    const d = ok(p.d) ? p.d : undefined
    let ex: number | undefined
    if (id === 'divine-orb') ex = d ?? (idx >= 0 && ok(p.v[idx]) ? (p.v[idx] as number) : undefined)
    else if (id === 'exalted-orb') ex = 1
    else ex = idx >= 0 && ok(p.v[idx]) ? (p.v[idx] as number) : undefined
    if (ex === undefined) continue
    let price: number
    if (unit === 'exalt') price = ex
    else {
      if (d === undefined) continue
      price = ex / d
    }
    out.push({ t: new Date(ms), price })
  }
  out.sort((a, b) => a.t.getTime() - b.t.getTime())
  return out
}

// ---------- time zone helpers ----------

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function formatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const key = timeZone ?? ''
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    })
    fmtCache.set(key, f)
  }
  return f
}

// A local calendar date encoded at UTC midnight for calendar arithmetic across DST.
function localParts(t: Date, timeZone: string | undefined): { hour: number; day: number } {
  if (!timeZone) return { hour: t.getHours(), day: Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) }
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = formatter(timeZone).formatToParts(t)
  } catch {
    parts = formatter(undefined).formatToParts(t)
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const hour = Number(get('hour')) % 24
  return { hour, day: Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))) }
}

// ---------- maths ----------

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0
}

function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function stddev(xs: number[]): number | undefined {
  if (xs.length < 2) return undefined
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}

/** Price at the point nearest to `target`, if one lies within `tol` ms. */
function priceNear(series: SeriesPoint[], target: number, tol: number): number | undefined {
  let best: SeriesPoint | undefined
  let bestDist = Infinity
  for (const p of series) {
    const dist = Math.abs(p.t.getTime() - target)
    if (dist < bestDist) {
      best = p
      bestDist = dist
    }
  }
  return best && bestDist <= tol ? best.price : undefined
}

/**
 * Deviation of each point from a centred 24h moving average (a "2×24h" MA: points exactly
 * ±12h away get half weight, so 6-hourly and hourly sampling both cancel a daily cycle).
 * Only points with data reaching ~12h on both sides get a value; detrending removes steady rises.
 */
function detrend(series: SeriesPoint[]): { index: number; dev: number }[] {
  const out: { index: number; dev: number }[] = []
  const half = 12 * HOUR
  const tol = 1.5 * HOUR
  const ts = series.map((p) => p.t.getTime())
  let left = 0
  for (let i = 0; i < series.length; i++) {
    const t0 = ts[i]
    while (ts[left] < t0 - half - tol) left++
    let sw = 0
    let sum = 0
    let minDt = 0
    let maxDt = 0
    for (let j = left; j < series.length && ts[j] <= t0 + half + tol; j++) {
      const dt = ts[j] - t0
      const a = Math.abs(dt)
      const w = a >= half - tol ? 0.5 : 1
      sw += w
      sum += w * Math.log(series[j].price)
      if (dt < minDt) minDt = dt
      if (dt > maxDt) maxDt = dt
    }
    if (minDt > -(half - tol) || maxDt < half - tol || sw < 2) continue
    const ma = Math.exp(sum / sw)
    out.push({ index: i, dev: series[i].price / ma - 1 })
  }
  return out
}

// ---------- analysis ----------

function currencyName(id: string): string {
  return (
    getCurrency(id)?.name ??
    id
      .split('-')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ')
  )
}

function emptyProfile(): HourStat[] {
  return Array.from({ length: 24 }, (_, hour) => ({ hour, avgDeviation: 0, samples: 0 }))
}

/** Key both legs by purchase date. A missing sale must never roll forward to a different day. */
function pairedPrices(series: SeriesPoint[], local: ReturnType<typeof localParts>[], buy: number, sell: number): FlipPair[] {
  const days = new Map<number, { buy?: number; sell?: number }>()
  for (const [i, { hour, day }] of local.entries()) {
    if (hour !== buy && hour !== sell) continue
    const key = hour === sell && sell < buy ? day - DAY : day
    const pair = days.get(key) ?? {}
    if (hour === buy) pair.buy = series[i].price
    else pair.sell = series[i].price
    days.set(key, pair)
  }
  const pairs: FlipPair[] = []
  for (const [key, { buy, sell }] of days) {
    if (buy === undefined || sell === undefined) continue
    pairs.push({ day: new Date(key).toISOString().slice(0, 10), buy, sell, netReturn: sell / buy - (1 + FLIP_FEE) })
  }
  return pairs
}

/** Full trend analysis for one currency. Never throws; empty/short histories give low-confidence results. */
export function analyzeCurrency(
  history: PriceHistory | undefined,
  id: string,
  opts: AnalyzeOptions,
): CurrencyTrend {
  const { unit, timeZone } = opts
  const now = opts.now ?? new Date()
  const series = seriesFor(history, id, unit)
  const last = series[series.length - 1]
  const lastMs = last?.t.getTime()

  // --- changes ---
  let changeLast: CurrencyTrend['changeLast']
  if (series.length >= 2) {
    const prev = series[series.length - 2]
    changeLast = { change: last.price / prev.price - 1, hours: (lastMs - prev.t.getTime()) / HOUR }
  }
  const changeOver = (ms: number, tol: number) => {
    if (!last) return undefined
    const p = priceNear(series, lastMs - ms, tol)
    return p === undefined ? undefined : last.price / p - 1
  }
  const change24h = changeOver(DAY, 4 * HOUR)
  const change7d = changeOver(7 * DAY, 12 * HOUR)

  // --- range / volatility / slope ---
  const week = last ? series.filter((p) => p.t.getTime() >= lastMs - 7 * DAY) : []
  const min7d = week.length ? Math.min(...week.map((p) => p.price)) : undefined
  const max7d = week.length ? Math.max(...week.map((p) => p.price)) : undefined

  const returns: number[] = []
  for (let i = 1; i < series.length; i++) {
    if (series[i].t.getTime() - series[i - 1].t.getTime() > 13 * HOUR) continue // skip across gaps
    returns.push(Math.log(series[i].price / series[i - 1].price))
  }
  const volatility = stddev(returns)

  let slopePerDay: number | undefined
  const recent = last ? series.filter((p) => p.t.getTime() >= lastMs - 3 * DAY) : []
  if (recent.length >= 3) {
    const xs = recent.map((p) => (p.t.getTime() - lastMs) / DAY)
    const ys = recent.map((p) => Math.log(p.price))
    const mx = mean(xs)
    const my = mean(ys)
    let num = 0
    let den = 0
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - mx) * (ys[i] - my)
      den += (xs[i] - mx) ** 2
    }
    if (den > 0) slopePerDay = num / den
  }

  const score = change24h ?? slopePerDay
  let trend: CurrencyTrend['trend'] = 'flat'
  if (score !== undefined) {
    const s = slopePerDay ?? score
    if (score > 0.015 && s > 0) trend = 'rising'
    else if (score < -0.015 && s < 0) trend = 'falling'
  }

  // --- day/night profile ---
  const local = series.map((p) => localParts(p.t, timeZone))
  const devs = detrend(series).map((x) => ({ dev: x.dev, hour: local[x.index].hour }))
  const hourProfile = emptyProfile()
  // Medians, not means: one odd listing must not decide the pattern.
  const hourDevs: number[][] = Array.from({ length: 24 }, () => [])
  for (const x of devs) hourDevs[x.hour].push(x.dev)
  for (const h of hourProfile) {
    h.samples = hourDevs[h.hour].length
    if (h.samples) h.avgDeviation = median(hourDevs[h.hour])
  }

  const timeBlocks: TimeBlockStat[] = BLOCKS.map((b) => {
    const inBlock = devs.filter((x) => x.hour >= b.startHour && x.hour < b.endHour)
    return { ...b, avgDeviation: median(inBlock.map((x) => x.dev)), samples: inBlock.length }
  })

  const sampled = hourProfile.filter((h) => h.samples > 0)
  let cheapestHour: number | undefined
  let priciestHour: number | undefined
  for (const h of sampled) {
    if (cheapestHour === undefined || h.avgDeviation < hourProfile[cheapestHour].avgDeviation) cheapestHour = h.hour
    if (priciestHour === undefined || h.avgDeviation > hourProfile[priciestHour].avgDeviation) priciestHour = h.hour
  }
  const daySwing =
    cheapestHour !== undefined && priciestHour !== undefined
      ? hourProfile[priciestHour].avgDeviation - hourProfile[cheapestHour].avgDeviation
      : 0

  // --- flip advice ---
  // Buy/sell windows are 6-hour blocks: picking the single best of 24 hours mostly finds noise.
  const dataDays = series.length >= 2 ? (lastMs - series[0].t.getTime()) / DAY : 0
  let buyBlock: TimeBlockStat | undefined
  let sellBlock: TimeBlockStat | undefined
  for (const b of timeBlocks) {
    if (b.samples < 2) continue
    if (!buyBlock || b.avgDeviation < buyBlock.avgDeviation) buyBlock = b
    if (!sellBlock || b.avgDeviation > sellBlock.avgDeviation) sellBlock = b
  }
  const inBlock = (h: number, b: TimeBlockStat) => h >= b.startHour && h < b.endHour
  const pickHour = (b: TimeBlockStat | undefined, best: (a: HourStat, c: HourStat) => boolean) => {
    let out: HourStat | undefined
    if (b) for (const h of sampled) if (inBlock(h.hour, b) && (!out || best(h, out))) out = h
    return out?.hour
  }
  const buyHour = pickHour(buyBlock, (a, c) => a.avgDeviation < c.avgDeviation)
  const sellHour = pickHour(sellBlock, (a, c) => a.avgDeviation > c.avgDeviation)
  const blockMargin = buyBlock && sellBlock ? (1 + sellBlock.avgDeviation) / (1 + buyBlock.avgDeviation) - 1 : 0
  const pairs = buyHour !== undefined && sellHour !== undefined && buyHour !== sellHour
    ? pairedPrices(series, local, buyHour, sellHour) : []
  const pairedDays = pairs.length
  const wins = pairs.filter((p) => p.netReturn > 0).length
  const consistency = pairedDays ? wins / pairedDays : undefined
  // Cap the detrended estimate at the actual median move between those two hours.
  const expectedMarginPct = Math.min(blockMargin, median(pairs.map((p) => p.sell / p.buy - 1)))

  // --- liquidity ---
  const exaltSeries = unit === 'exalt' ? series : seriesFor(history, id, 'exalt')
  const exaltNow = exaltSeries[exaltSeries.length - 1]?.price
  // Share of the history's own sample times (hourly or 6-hourly) in this item's span that have a price.
  const firstMs = series[0]?.t.getTime()
  let latest = lastMs
  let slots = 0
  for (const point of history?.points ?? []) {
    const ms = Date.parse(point.t)
    if (ms > latest) latest = ms
    if (ms >= firstMs && ms <= lastMs) slots++
  }
  const coverage = slots ? series.length / slots : 0
  const typicalStep = returns.length ? median(returns.map(Math.abs)) : 0
  let untradeableReason: string | undefined
  if (exaltNow === undefined) untradeableReason = 'No price data.'
  else if (exaltNow < MIN_TRADE_EXALTS) untradeableReason = `Worth under ${MIN_TRADE_EXALTS} exalted — too cheap and thinly traded to flip.`
  else if (latest - lastMs > 7 * HOUR) untradeableReason = 'The latest quote is more than 7 hours behind the market history.'
  else if (coverage < MIN_COVERAGE) untradeableReason = 'Rarely traded: many hours have no price.'
  else if (typicalStep > MAX_TYPICAL_STEP) untradeableReason = 'Price jumps a lot from hour to hour — too few listings to trust.'
  const tradeable = untradeableReason === undefined

  let confidence: Confidence = 'low'
  if (tradeable && blockMargin <= MAX_PLAUSIBLE_MARGIN && consistency !== undefined && dataDays >= 3 && pairedDays >= 3 && consistency >= 0.7) {
    confidence = dataDays >= 7 && pairedDays >= 5 && consistency >= 0.85 ? 'high' : 'medium'
  }
  const netReturn = expectedMarginPct - FLIP_FEE
  let plan: FlipPlan | undefined
  if (confidence !== 'low' && netReturn > 0 && buyBlock && buyHour !== undefined && sellHour !== undefined) {
    const day = series.filter((p) => lastMs - p.t.getTime() < DAY)
    if (day.length >= 3 && lastMs - day[0].t.getTime() >= 12 * HOUR) {
      const buyLimit = median(day.map((p) => p.price)) * (1 + buyBlock.avgDeviation)
      plan = {
        buyHour, sellHour, buyLimit, sellTarget: buyLimit * (1 + expectedMarginPct),
        netProfit: buyLimit * netReturn, netReturn, wins, pairs,
      }
    }
  }
  const flip: FlipAdvice = {
    buyHour,
    sellHour,
    buyBlock: buyBlock?.key,
    sellBlock: sellBlock?.key,
    expectedMarginPct,
    confidence,
    consistency,
    pairedDays,
    worthIt: !!plan,
    plan,
  }

  return {
    id,
    name: currencyName(id),
    unit,
    current: last?.price,
    lastAt: last?.t,
    ageHours: last ? Math.max(0, (now.getTime() - lastMs) / HOUR) : undefined,
    changeLast,
    change24h,
    change7d,
    min7d,
    max7d,
    volatility,
    slopePerDay,
    trend,
    hourProfile,
    timeBlocks,
    cheapestHour,
    priciestHour,
    daySwing,
    flip,
    tradeable,
    untradeableReason,
    dataDays,
    points: series.length,
    series,
  }
}

/**
 * Analyze every currency in the history (plus Divine Orb when pricing in exalts, and Exalted Orb
 * when pricing in divines). Currencies with no data, and the unit currency itself, are skipped.
 */
export function analyzeMarket(history: PriceHistory | undefined, opts: AnalyzeOptions): CurrencyTrend[] {
  if (!history) return []
  const ids = new Set(history.ids)
  ids.add(opts.unit === 'exalt' ? 'divine-orb' : 'exalted-orb')
  ids.delete(opts.unit === 'exalt' ? 'exalted-orb' : 'divine-orb')
  const out: CurrencyTrend[] = []
  for (const id of ids) {
    const t = analyzeCurrency(history, id, opts)
    if (t.points > 0) out.push(t)
  }
  return out
}

/** Best day/night flips: only worthIt ones, highest expected margin first. */
export function topFlips(trends: CurrencyTrend[], n: number): CurrencyTrend[] {
  return trends
    .filter((t) => t.flip.worthIt)
    .sort((a, b) => b.flip.expectedMarginPct - a.flip.expectedMarginPct)
    .slice(0, Math.max(0, n))
}

/** Largest absolute price moves over the window, biggest first (either direction). */
export function biggestMovers(trends: CurrencyTrend[], n: number, window: '24h' | '7d'): CurrencyTrend[] {
  const get = (t: CurrencyTrend) => (window === '24h' ? t.change24h : t.change7d)
  return trends
    .filter((t) => t.tradeable && get(t) !== undefined)
    .sort((a, b) => Math.abs(get(b)!) - Math.abs(get(a)!))
    .slice(0, Math.max(0, n))
}

// ---------- formatting ----------

/** 0.0312 -> "+3.1%", -0.2 -> "-20%", 0 -> "0.0%"; undefined/NaN -> "–". */
export function formatPct(x: number | undefined, digits?: number): string {
  if (x === undefined || !Number.isFinite(x)) return '–'
  const p = x * 100
  const a = Math.abs(p)
  const d = digits ?? (a >= 10 ? 0 : 1)
  const s = a.toFixed(d)
  if (Number(s) === 0) return `${(0).toFixed(d)}%`
  return `${p > 0 ? '+' : '-'}${s}%`
}

/** 3 -> "03:00" */
export function hourLabel(h: number): string {
  const n = ((Math.floor(h) % 24) + 24) % 24
  return `${String(n).padStart(2, '0')}:00`
}

/** "Night 00–06" etc. for a block key. */
export function blockLabel(key: TimeBlockKey): string {
  return BLOCKS.find((b) => b.key === key)!.label
}
