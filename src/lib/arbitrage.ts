// Currency-exchange arbitrage: profitable trade loops (Divine -> Chaos -> Annulment -> Divine) and
// cross-source price gaps. Pure functions over the ExchangeSnapshot contract (src/lib/exchange-types.ts).
import { getCurrency } from '../data/currency'
import type { ExchangePair, ExchangeSnapshot } from './exchange-types'
import type { PriceSnapshot } from './prices'

export type { ExchangePair, ExchangeSnapshot } from './exchange-types'

// ---------- types ----------

export interface ArbLeg {
  from: string
  to: string
  /** Historical average units of `to` per `from`, before the spread allowance. */
  rate: number
  /** Traded amount of `from` over the source's window, when known. */
  volume?: number
}

export interface ArbLoop {
  /** Currency ids, first === last, e.g. ['divine-orb', 'chaos-orb', 'orb-of-annulment', 'divine-orb']. */
  path: string[]
  legs: ArbLeg[]
  /** Product of the leg rates (no fees). */
  gross: number
  /** gross * (1 - feePerTrade)^legs. */
  net: number
  /** Theoretical edge, before rounding. Use TradePlan.roi for the return on a whole stake. */
  profitPct: number
  /** Estimated spread loss per trade. */
  feePerTrade: number
  /**
   * Thinnest leg expressed in units of the start currency: the most start currency whose conversions
   * fit inside every leg's reported volume. Undefined when no leg reports volume.
   */
  bottleneckVolume?: number
  /** profitPct above SUSPICIOUS_PROFIT: almost always stale or broken data. */
  suspicious?: boolean
}

export interface FindLoopsOptions {
  /** Longest loop in trades (default 4). Loops of 2..maxLength legs are searched. */
  maxLength?: 3 | 4
  /** Fraction lost per trade (default 0.005 = 0.5%). */
  feePerTrade?: number
  /** Skip legs whose known volume is below this. Legs without volume data are kept. */
  minVolume?: number
  /** Currencies loops must start/end at. Default: divine, exalted, chaos (those present in the data). */
  start?: string[]
  /** Max loops returned (default 50), best first. */
  limit?: number
  /** Also return loops with profitPct > SUSPICIOUS_PROFIT (flagged `suspicious: true`). */
  includeSuspicious?: boolean
  /** Outgoing legs explored per currency, most traded first (default 15). */
  maxBranching?: number
  /** Wall-clock budget for the search in ms (default 250). Results so far are returned when exceeded. */
  timeBudgetMs?: number
}

export interface CrossSourceGap {
  id: string
  name: string
  primaryExalts: number
  altExalts: number
  /** (higher - lower) / lower. */
  gapPct: number
  /** Which source lists it cheaper. */
  buyAt: 'primary' | 'alt'
}

export const DEFAULT_FEE = 0.005
export const SUSPICIOUS_PROFIT = 0.2
export const DEFAULT_START = ['divine-orb', 'exalted-orb', 'chaos-orb']
const PREFERRED = DEFAULT_START
export const MAX_BUDGET = 100_000
export const MAX_VOLUME_SHARE = 0.1

// ---------- loading ----------

function isSnapshot(x: unknown): x is ExchangeSnapshot {
  if (!x || typeof x !== 'object') return false
  const s = x as Record<string, unknown>
  if (s.version !== 1 || typeof s.source !== 'string' || typeof s.updatedAt !== 'string') return false
  if (!Array.isArray(s.pairs)) return false
  if (
    !s.pairs.every((p) => {
      if (!p || typeof p !== 'object') return false
      const q = p as Record<string, unknown>
      return typeof q.from === 'string' && typeof q.to === 'string'
    })
  )
    return false
  if (s.altExalts !== undefined && (typeof s.altExalts !== 'object' || s.altExalts === null)) return false
  return true
}

/** Fetch public/exchange-pairs.json. Never throws; undefined on any error or bad shape. */
export async function loadExchangeSnapshot(): Promise<ExchangeSnapshot | undefined> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}exchange-pairs.json`, { cache: 'no-cache' })
    if (!res.ok) return undefined
    const data: unknown = await res.json()
    return isSnapshot(data) ? data : undefined
  } catch {
    return undefined
  }
}

// ---------- names / formatting ----------

/** Display name for a currency id; falls back to a title-cased id. */
export function currencyName(id: string): string {
  const known = getCurrency(id)?.name
  if (known) return known
  return id
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ')
}

// ---------- graph ----------

const validRate = (r: unknown): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0

interface Graph {
  /** Best edge per (from, to). */
  edge: Map<string, Map<string, ArbLeg>>
  /** Top-K outgoing edges per node (for branching). */
  out: Map<string, ArbLeg[]>
  /** Total known volume per node (liquidity ranking). */
  liquidity: Map<string, number>
}

function buildGraph(pairs: ExchangePair[], minVolume: number | undefined, maxBranching: number): Graph {
  const edge = new Map<string, Map<string, ArbLeg>>()
  const liquidity = new Map<string, number>()
  for (const p of pairs) {
    if (!p || typeof p.from !== 'string' || typeof p.to !== 'string' || p.from === p.to) continue
    if (!validRate(p.rate)) continue
    const vol = typeof p.volume === 'number' && Number.isFinite(p.volume) && p.volume >= 0 ? p.volume : undefined
    if (minVolume !== undefined && vol !== undefined && vol < minVolume) continue
    if (vol !== undefined) liquidity.set(p.from, (liquidity.get(p.from) ?? 0) + vol)
    let m = edge.get(p.from)
    if (!m) edge.set(p.from, (m = new Map()))
    const prev = m.get(p.to)
    // Duplicate pairs: keep the better rate (that is the one you would trade at).
    if (!prev || p.rate > prev.rate) {
      const leg: ArbLeg = { from: p.from, to: p.to, rate: p.rate }
      if (vol !== undefined) leg.volume = vol
      m.set(p.to, leg)
    }
  }
  const out = new Map<string, ArbLeg[]>()
  for (const [from, m] of edge) {
    const legs = [...m.values()].sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1))
    out.set(from, legs.slice(0, maxBranching))
  }
  return { edge, out, liquidity }
}

/**
 * Node values (arbitrary unit) so that edge efficiency rate * v(to) / v(from) is ~1 along a BFS tree.
 * The product of efficiencies around any cycle equals the product of its rates, so the max efficiency
 * gives an upper bound for pruning.
 */
function potentials(g: Graph, starts: string[]): Map<string, number> {
  const v = new Map<string, number>()
  const queue: string[] = []
  for (const s of starts) {
    if (v.has(s)) continue
    v.set(s, 1)
    queue.push(s)
    while (queue.length) {
      const n = queue.shift()!
      for (const leg of g.out.get(n) ?? []) {
        if (v.has(leg.to)) continue
        v.set(leg.to, v.get(n)! / leg.rate)
        queue.push(leg.to)
      }
    }
  }
  return v
}

function canonicalKey(cycle: string[]): string {
  let best = 0
  for (let i = 1; i < cycle.length; i++) {
    for (let k = 0; k < cycle.length; k++) {
      const a = cycle[(i + k) % cycle.length]
      const b = cycle[(best + k) % cycle.length]
      if (a !== b) {
        if (a < b) best = i
        break
      }
    }
  }
  return [...cycle.slice(best), ...cycle.slice(0, best)].join('>')
}

// ---------- loops ----------

function makeLoop(cycle: string[], g: Graph, fee: number): ArbLoop {
  const legs: ArbLeg[] = []
  for (let i = 0; i < cycle.length; i++) {
    const from = cycle[i]
    const to = cycle[(i + 1) % cycle.length]
    legs.push({ ...g.edge.get(from)!.get(to)! })
  }
  const gross = legs.reduce((p, l) => p * l.rate, 1)
  const net = gross * Math.pow(1 - fee, legs.length)
  // Capacity of each leg in start-currency units: volume of `from` / (amount of `from` per 1 start).
  let held = 1
  let bottleneck: number | undefined
  for (const l of legs) {
    if (l.volume !== undefined) {
      const cap = l.volume / held
      bottleneck = bottleneck === undefined ? cap : Math.min(bottleneck, cap)
    }
    held *= l.rate * (1 - fee)
  }
  const loop: ArbLoop = {
    path: [...cycle, cycle[0]],
    legs,
    gross,
    net,
    profitPct: net - 1,
    feePerTrade: fee,
  }
  if (bottleneck !== undefined) loop.bottleneckVolume = bottleneck
  if (loop.profitPct > SUSPICIOUS_PROFIT) loop.suspicious = true
  return loop
}

function rotateToPreferred(cycle: string[], g: Graph, starts: string[]): string[] {
  const rank = (id: string): number => {
    const p = PREFERRED.indexOf(id)
    return p >= 0 ? p : Number.POSITIVE_INFINITY
  }
  let best = 0
  for (let i = 1; i < cycle.length; i++) {
    const a = cycle[i]
    if (!starts.includes(a)) continue
    const b = cycle[best]
    const ra = rank(a)
    const rb = rank(b)
    if (ra < rb) best = i
    else if (ra === rb) {
      const la = g.liquidity.get(a) ?? 0
      const lb = g.liquidity.get(b) ?? 0
      if (la > lb || (la === lb && a < b)) best = i
    }
  }
  return [...cycle.slice(best), ...cycle.slice(0, best)]
}

/**
 * Find candidate loops with a positive theoretical edge. Only findFlips tests whole trade sizes.
 * Bounded DFS from the start currencies (top-K outgoing legs per currency by volume, pruned by the best
 * possible remaining rate, time-capped). Only rotate among the requested start currencies.
 */
export function findLoops(snap: ExchangeSnapshot | undefined, opts: FindLoopsOptions = {}): ArbLoop[] {
  const loops = scanLoops(snap, opts, false)
  loops.sort((a, b) => b.profitPct - a.profitPct || a.legs.length - b.legs.length)
  return loops.slice(0, Math.max(0, opts.limit ?? 50))
}

function scanLoops(snap: ExchangeSnapshot | undefined, opts: FindLoopsOptions, keepRotations: boolean): ArbLoop[] {
  if (!snap || !Array.isArray(snap.pairs)) return []
  const maxLength = opts.maxLength ?? 4
  const fee = Math.min(Math.max(opts.feePerTrade ?? DEFAULT_FEE, 0), 0.99)
  const maxBranching = Math.max(1, opts.maxBranching ?? 15)
  const budget = opts.timeBudgetMs ?? 250
  const g = buildGraph(snap.pairs, opts.minVolume, maxBranching)

  let starts = (opts.start ?? DEFAULT_START).filter((s) => g.edge.has(s))
  if (!opts.start && starts.length === 0) {
    starts = [...g.liquidity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id)
  }
  if (starts.length === 0) return []

  const v = potentials(g, starts)
  const eff = (l: ArbLeg) => (l.rate * (v.get(l.to) ?? 1)) / (v.get(l.from) ?? 1)
  let maxEff = 0
  for (const legs of g.out.values()) for (const l of legs) if (v.has(l.from) && v.has(l.to)) maxEff = Math.max(maxEff, eff(l))
  // Closing legs are looked up directly (not limited to top-K), include them in the bound too.
  for (const s of starts)
    for (const m of g.edge.values()) {
      const l = m.get(s)
      if (l && v.has(l.from)) maxEff = Math.max(maxEff, eff(l))
    }
  if (maxEff <= 0) return []

  const deadline = Date.now() + budget
  let steps = 0
  let timedOut = false
  const found = new Map<string, string[]>()

  for (const start of starts) {
    if (timedOut) break
    const path = [start]
    const onPath = new Set(path)
    const dfs = (node: string, partial: number) => {
      if (timedOut) return
      if (++steps % 1024 === 0 && Date.now() > deadline) {
        timedOut = true
        return
      }
      const depth = path.length - 1 // legs taken so far
      // Close the loop.
      if (depth >= 1) {
        const close = g.edge.get(node)?.get(start)
        if (close && partial * eff(close) * Math.pow(1 - fee, depth + 1) > 1) {
          // Whole-unit rounding can make one starting currency profitable and another break even.
          const key = keepRotations ? path.join('>') : canonicalKey(path)
          if (!found.has(key)) found.set(key, [...path])
        }
      }
      if (depth + 1 >= maxLength) return // need at least one more leg to close
      // Bound: best case for the remaining (r >= 2) legs.
      const r = maxLength - depth
      const bestRest = maxEff >= 1 ? Math.pow(maxEff, r) : maxEff * maxEff
      if (partial * bestRest * Math.pow(1 - fee, depth + 2) <= 1) return
      for (const leg of g.out.get(node) ?? []) {
        if (onPath.has(leg.to)) continue
        path.push(leg.to)
        onPath.add(leg.to)
        dfs(leg.to, partial * eff(leg))
        path.pop()
        onPath.delete(leg.to)
      }
    }
    dfs(start, 1)
  }

  const loops: ArbLoop[] = []
  for (const cycle of found.values()) {
    const loop = makeLoop(keepRotations ? cycle : rotateToPreferred(cycle, g, starts), g, fee)
    if (!Number.isFinite(loop.net) || !(loop.profitPct > 0)) continue
    if (loop.suspicious && !opts.includeSuspicious) continue
    loops.push(loop)
  }
  return loops
}

// ---------- whole-unit trade plans ----------

export interface Trade extends ArbLeg {
  give: number
  get: number
  /** Units of 'from' kept after buying the largest whole quantity of 'to'. */
  leftover: number
}

export interface TradePlan {
  start: number
  end: number
  profit: number
  roi: number
  trades: Trade[]
  maxVolumeShare?: number
  unknownVolume: boolean
}

export interface Flip extends ArbLoop {
  plan: TradePlan
}

// Correct multiplication noise like 100 * 0.29 = 28.999999999999996 at integer boundaries.
function snapInteger(n: number): number {
  const nearest = Math.round(n)
  return Math.abs(n - nearest) <= Math.min(1e-8, 2 * Number.EPSILON * n) ? nearest : n
}

const volumeLimit = (leg: ArbLeg) =>
  leg.volume === undefined ? Infinity : Math.floor(leg.volume * MAX_VOLUME_SHARE)

/** The search only needs the payout. Collect the same trades for the winning stake. */
function payout(loop: ArbLoop, start: number, trades?: Trade[]): number {
  let held = start
  for (const leg of loop.legs) {
    // Keep excess intermediate items if trading the entire stack would exceed the volume limit.
    const available = Math.min(held, volumeLimit(leg))
    const rate = leg.rate * (1 - loop.feePerTrade)
    const get = Math.floor(snapInteger(available * rate))
    if (!Number.isSafeInteger(get) || get < 1) return 0
    // The stake is fixed. On subsequent legs keep change in the original denomination.
    const give = leg === loop.legs[0] ? start : Math.min(available, Math.ceil(snapInteger(get / rate)))
    trades?.push({ ...leg, give, get, leftover: held - give })
    held = get
  }
  return held
}

/** Simulate one exact stake, including losses. Intermediate leftovers are never valued as profit. */
export function simulateLoop(loop: ArbLoop, start: number): TradePlan | undefined {
  if (!Number.isSafeInteger(start) || start < 1 || !loop.legs.length || start > volumeLimit(loop.legs[0])) return undefined
  const trades: Trade[] = []
  return payout(loop, start, trades) ? summarize(trades) : undefined
}

function summarize(trades: Trade[]): TradePlan {
  const start = trades[0].give
  const end = trades[trades.length - 1].get
  let maxVolumeShare: number | undefined
  let unknownVolume = false
  for (const t of trades) {
    if (t.volume === undefined) unknownVolume = true
    else maxVolumeShare = Math.max(maxVolumeShare ?? 0, t.give / t.volume)
  }
  const profit = end - start
  return { start, end, profit, roi: profit / start, trades, maxVolumeShare, unknownVolume }
}

export function wholeQuantity(text: string): number | undefined {
  const n = Number(text)
  return /^\d+$/.test(text) && Number.isSafeInteger(n) && n > 0 ? n : undefined
}

export interface Offer {
  give: string
  get: string
}

/** Check exact in-game amounts. These already include the spread, and may give a loss. */
export function checkOffers(
  loop: ArbLoop,
  budget: number,
  offers: Offer[],
): { plan: TradePlan; error?: never } | { error: string; plan?: never } {
  if (!Number.isSafeInteger(budget) || budget < 1 || !loop.legs.length || offers.length !== loop.legs.length) {
    return { error: 'Enter a whole budget and an offer for every trade.' }
  }
  const trades: Trade[] = []
  for (const [i, leg] of loop.legs.entries()) {
    const give = wholeQuantity(offers[i]?.give ?? '')
    const get = wholeQuantity(offers[i]?.get ?? '')
    if (!give || !get) return { error: `Enter positive whole amounts for trade ${i + 1}.` }
    const available = i === 0 ? budget : trades[i - 1].get
    if (give > available) return { error: `Trade ${i + 1} needs ${give} ${currencyName(leg.from)}. You have ${available}.` }
    trades.push({ ...leg, give, get, leftover: i === 0 ? 0 : available - give })
  }
  return { plan: summarize(trades) }
}

/** Maximise whole gain, using the smallest stake in a tie. */
function bestStake(loop: ArbLoop, budget: number): number {
  const high = Math.min(budget, volumeLimit(loop.legs[0]))
  let best = 0
  let target = 1
  // Rounding can only reduce the theoretical gain. The payout also cannot increase
  // as the stake falls, so skip any smaller stakes that cannot match the best gain.
  for (let stake = high; stake >= 1 && stake * loop.profitPct >= target - 1e-8;) {
    const end = payout(loop, stake)
    if (!end) break
    if (end - stake >= target) {
      best = stake
      target = end - stake
    }
    stake = Math.min(stake - 1, end - target)
  }
  return best
}

export function findFlips(
  snap: ExchangeSnapshot | undefined,
  opts: FindLoopsOptions & { budget: number },
): { flips: Flip[]; next?: Flip } {
  const { budget, limit = 50 } = opts
  if (!Number.isInteger(budget) || budget < 1 || budget > MAX_BUDGET || limit <= 0) return { flips: [] }
  const loops = scanLoops(snap, opts, true)
  const singleCurrency = opts.start?.length === 1
  const flips: Flip[] = []
  for (const loop of loops) {
    const stake = bestStake(loop, budget)
    if (stake) flips.push({ ...loop, plan: simulateLoop(loop, stake)! })
  }
  if (flips.length) {
    // A gain of one Divine and a gain of one Exalted are not directly comparable.
    flips.sort((a, b) =>
      (singleCurrency ? b.plan.profit - a.plan.profit : 0) ||
      b.plan.roi - a.plan.roi ||
      Number(a.plan.unknownVolume) - Number(b.plan.unknownVolume) ||
      (a.plan.maxVolumeShare ?? 1) - (b.plan.maxVolumeShare ?? 1) ||
      a.legs.length - b.legs.length,
    )
    return { flips: flips.slice(0, limit) }
  }

  // No win in budget. Offer the first larger stake that actually works, within the same caps.
  let next: Flip | undefined
  for (const loop of loops) {
    const lower = Math.max(budget + 1, Math.floor(1 / loop.profitPct))
    const high = Math.min(next ? next.plan.start - 1 : MAX_BUDGET, volumeLimit(loop.legs[0]))
    if (lower > high) continue
    const upper = Math.min(high, payout(loop, high) - 1)
    for (let stake = lower; stake <= upper; stake++) {
      const end = payout(loop, stake)
      if (end > stake) {
        next = { ...loop, plan: simulateLoop(loop, stake)! }
        break
      }
    }
  }
  return { flips, next }
}

/** Keep the sign and precision of a one-unit gain even at the largest budget. */
export function formatRoi(roi: number): string {
  const pct = roi * 100
  return `${pct > 0 ? '+' : ''}${pct !== 0 && Math.abs(pct) < 0.01 ? Number(pct.toPrecision(2)) : pct.toFixed(2)}%`
}

export function describePlan(plan: TradePlan): string[] {
  const lines = plan.trades.map(({ give, get, from, to, leftover }) => {
    const keep = leftover ? ` (keep ${leftover} ${currencyName(from)})` : ''
    return `Trade ${give} ${currencyName(from)} for ${get} ${currencyName(to)}${keep}`
  })
  const sign = plan.profit > 0 ? '+' : ''
  lines.push(`Estimated return ${plan.end} ${currencyName(plan.trades[0].from)} (${sign}${plan.profit}, ${formatRoi(plan.roi)})`)
  return lines
}

export function describeLoop(loop: ArbLoop, amount = 1): string[] {
  const plan = simulateLoop(loop, amount)
  return plan ? describePlan(plan) : []
}

// ---------- cross-source gaps ----------

/**
 * Currencies whose value on the exchange itself (implied by its direct pair to Exalted Orb, or via Divine Orb;
 * falling back to PriceSnapshot.exalts when the exchange has no such pair) differs from the snapshot's
 * second source (snap.altExalts) by at least `minGapPct` (default 8%). `primaryExalts` is that exchange value.
 * Only items where both values are >= `minExalts` (default 1) are considered. Sorted by gap, largest first.
 *
 * A gap is a HINT, not guaranteed profit: the two sources sample different windows and listings, one of
 * them may be stale, and the cheaper "source" is not always a place you can actually buy from. Check the
 * live exchange before trading. Returns [] when the snapshot has no altExalts.
 */
export function crossSourceGaps(
  prices: PriceSnapshot | undefined,
  snap: ExchangeSnapshot | undefined,
  opts: { minGapPct?: number; minExalts?: number; minTurnoverExalts?: number; maxGapPct?: number } = {},
): CrossSourceGap[] {
  const alt = snap?.altExalts
  if (!alt) return []
  const minGap = opts.minGapPct ?? 0.08
  const minExalts = opts.minExalts ?? 1
  const rate = new Map<string, number>()
  const turnover = new Map<string, number>() // id -> exalts' worth traded vs Exalted/Divine on the exchange
  for (const p of snap.pairs ?? []) if (validRate(p.rate)) rate.set(`${p.from}>${p.to}`, p.rate)
  const divEx = rate.get('divine-orb>exalted-orb')
  for (const p of snap.pairs ?? []) {
    if (!validRate(p.rate) || !p.volume || (p.to !== 'exalted-orb' && p.to !== 'divine-orb')) continue
    const ex = p.to === 'exalted-orb' ? p.rate : divEx !== undefined ? p.rate * divEx : undefined
    if (ex !== undefined) turnover.set(p.from, (turnover.get(p.from) ?? 0) + p.volume * ex)
  }
  // Thin markets and wild gaps are listing noise, not opportunities.
  const minTurnover = opts.minTurnoverExalts ?? 500
  const maxGap = opts.maxGapPct ?? 0.6
  const exchangeExalts = (id: string): number | undefined => {
    const direct = rate.get(`${id}>exalted-orb`)
    if (direct !== undefined) return direct
    const viaDiv = rate.get(`${id}>divine-orb`)
    return viaDiv !== undefined && divEx !== undefined ? viaDiv * divEx : undefined
  }
  const out: CrossSourceGap[] = []
  for (const id of Object.keys(alt)) {
    if (id === 'exalted-orb') continue // the unit itself, always 1
    if ((turnover.get(id) ?? 0) < minTurnover) continue
    const primary = exchangeExalts(id) ?? prices?.exalts?.[id]
    const a = alt[id]
    if (!validRate(primary) || !validRate(a)) continue
    const lo = Math.min(primary, a)
    const hi = Math.max(primary, a)
    if (lo < minExalts) continue
    const gapPct = (hi - lo) / lo
    if (gapPct < minGap || gapPct > maxGap) continue
    out.push({ id, name: currencyName(id), primaryExalts: primary, altExalts: a, gapPct, buyAt: primary <= a ? 'primary' : 'alt' })
  }
  return out.sort((x, y) => y.gapPct - x.gapPct)
}
