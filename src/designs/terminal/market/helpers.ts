// Pure helpers for the Terminal Market page (formatting, update schedule, flip wording).
import { FLIP_FEE, formatPct, hourLabel, topFlips, type CurrencyTrend, type FlipPlan, type MarketUnit, type TimeBlockKey } from '../../../lib/market'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** Days of data before day/night patterns are worth trusting (4 updates a day). */
export const FIRM_DAYS = 3

/** SVG strokes and labels follow the current market theme. */
export const C = {
  up: 'var(--color-t-up)',
  down: 'var(--color-t-down)',
  accent: 'var(--color-t-accent)',
  rule: 'var(--color-t-rule)',
  muted: 'var(--color-t-muted)',
  text: 'var(--color-t-text)',
}

/** Prices are refreshed every 6 h, at :07 past 00, 06, 12 and 18 UTC (update-prices.yml). */
export function nextUpdate(now: Date): Date {
  for (let d = 0; d < 2; d++) {
    for (const h of [0, 6, 12, 18]) {
      const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d, h, 7))
      if (t.getTime() > now.getTime()) return t
    }
  }
  return new Date(now.getTime() + 6 * HOUR)
}

export function localTime(t: Date): string {
  return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000))
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h < 48) return m && h < 10 ? `${h}h ${m}m` : `${h}h`
  return `${Math.round(h / 24)}d`
}

export function ago(hours: number | undefined): string {
  if (hours === undefined) return 'never'
  return hours < 1 / 60 ? 'just now' : `${duration(hours * HOUR)} ago`
}

export function trimNum(n: number, digits: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: digits })
}

export function priceDigits(n: number): number {
  const a = Math.abs(n)
  return a === 0 ? 0 : a < 0.01 ? 4 : a < 0.1 ? 3 : a < 10 ? 2 : a < 100 ? 1 : 0
}

export function unitShort(unit: MarketUnit): string {
  return unit === 'exalt' ? 'ex' : 'div'
}

export function fmtNum(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '–'
  return trimNum(n, priceDigits(n))
}

export function fmtPrice(n: number | undefined, unit: MarketUnit): string {
  if (n === undefined || !Number.isFinite(n)) return '–'
  return `${fmtNum(n)} ${unitShort(unit)}`
}

export type Dir = 'up' | 'down' | 'flat'
export function dir(x: number | undefined): Dir {
  if (x === undefined || !Number.isFinite(x) || Math.abs(x) < 0.001) return 'flat'
  return x > 0 ? 'up' : 'down'
}

export const BLOCK_WORD: Record<TimeBlockKey, string> = {
  night: 'at night',
  morning: 'in the morning',
  afternoon: 'in the afternoon',
  evening: 'in the evening',
}

export const BLOCK_SHORT: Record<TimeBlockKey, string> = {
  night: 'Night',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
}

export function blockOfHour(h: number): TimeBlockKey {
  return (['night', 'morning', 'afternoon', 'evening'] as const)[Math.min(3, Math.floor(h / 6))]
}

export type FlipSort = 'net' | 'next' | 'cost'

// Keep fractional profits visible when working in divines.
export const planAmount = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 }).format

export function sortedPlans(trends: CurrencyTrend[], sort: FlipSort, hour: number) {
  const plans = topFlips(trends, trends.length)
  // Stable sort preserves descending net return within each hour or price.
  if (sort === 'next') {
    const wait = (t: CurrencyTrend) => (t.flip.plan!.buyHour + 24 - hour) % 24
    plans.sort((a, b) => wait(a) - wait(b))
  } else if (sort === 'cost') {
    plans.sort((a, b) => a.flip.plan!.buyLimit - b.flip.plan!.buyLimit)
  }
  return plans
}

/** The current hour stays open until the clock rolls over. Sell after that purchase. */
export function nextHours({ buyHour, sellHour }: FlipPlan, now: Date, stale: boolean) {
  const buyDay = Number(buyHour < now.getHours())
  const sellDay = buyDay + Number(sellHour < buyHour)
  const label = (day: number, hour: number) => {
    const date = new Date(now)
    date.setDate(now.getDate() + day)
    const when = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : date.toLocaleDateString(undefined, { weekday: 'short' })
    return `${when} ${hourLabel(hour)}`
  }
  const active = !stale && buyHour === now.getHours()
  return { buy: active ? `${hourLabel(buyHour)} · now` : label(buyDay, buyHour), sell: label(sellDay, sellHour), active }
}

export function flipAdvice(t: CurrencyTrend): string | undefined {
  const { buyBlock, sellBlock } = t.flip
  if (!buyBlock || !sellBlock) return undefined
  if (buyBlock === sellBlock) return `Buy and sell ${BLOCK_WORD[buyBlock]}, a few hours apart`
  return `Buy ${BLOCK_WORD[buyBlock]}, sell ${BLOCK_WORD[sellBlock]}`
}

export function patternSentence(t: CurrencyTrend): string {
  const { buyHour, sellHour, buyBlock, sellBlock, confidence, worthIt } = t.flip
  if (buyHour === undefined || sellHour === undefined || !buyBlock || !sellBlock || buyHour === sellHour) {
    return 'More observations are needed to identify cheaper hours.'
  }
  const swing = formatPct(t.daySwing).replace('+', '')
  const range = `Prices were lowest around ${hourLabel(buyHour)} and highest around ${hourLabel(sellHour)}, a ${swing} swing.`
  if (worthIt) return `${range} ${flipAdvice(t)}.`
  if (t.daySwing <= FLIP_FEE) return `${range} That may not cover the typical 2% spread.`
  if (confidence === 'low') return `${range} This pattern has low confidence.`
  return range
}

/** Sparkline samples ending at the last known price. */
export function recentValues(t: CurrencyTrend, days = 7): number[] {
  const last = t.series.at(-1)
  if (!last) return []
  const from = last.t.getTime() - days * DAY
  return t.series.filter((p) => p.t.getTime() >= from).map((p) => p.price)
}
