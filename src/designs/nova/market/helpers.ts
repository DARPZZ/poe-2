// Pure helpers for the Nova Market page (formatting, update schedule, flip wording).
import { FLIP_FEE, formatPct, hourLabel, type CurrencyTrend, type MarketUnit, type TimeBlockKey } from '../../../lib/market'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** Days of data before day/night patterns are worth trusting (4 updates a day). */
export const FIRM_DAYS = 3

/** Colours for SVG (CSS vars with fallbacks in case the theme var is not emitted). */
export const C = {
  up: 'var(--color-nova-up, #34d399)',
  down: 'var(--color-nova-down, #f87171)',
  gold: 'var(--color-nova-gold, #f5c451)',
  accent: 'var(--color-nova-accent, #8b5cf6)',
  accent2: 'var(--color-nova-accent-2, #22d3ee)',
  line: 'var(--color-nova-line, #2a2a3d)',
  muted: 'var(--color-nova-muted, #9a9ab2)',
  text: 'var(--color-nova-text, #eeeef6)',
  surface: 'var(--color-nova-surface, #12121c)',
  surface2: 'var(--color-nova-surface-2, #1b1b29)',
}

/** Prices are refreshed every 6 h, at :07 past 03, 09, 15 and 21 UTC. */
export function nextUpdate(now: Date): Date {
  for (let d = 0; d < 2; d++) {
    for (const h of [3, 9, 15, 21]) {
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

/** Milliseconds from `now` until the next local `hour`:00. */
export function untilHour(now: Date, hour: number): number {
  const t = new Date(now)
  t.setHours(hour, 0, 0, 0)
  if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1)
  return t.getTime() - now.getTime()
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
    return `Not enough history yet to see when ${t.name} is cheap or pricey — each price needs about half a day of data on both sides.`
  }
  const swing = formatPct(t.daySwing).replace('+', '')
  let s = `${t.name} is usually cheapest ${BLOCK_WORD[buyBlock]} (around ${hourLabel(buyHour)}) and priciest ${BLOCK_WORD[sellBlock]} (around ${hourLabel(sellHour)}), ≈${swing} swing.`
  if (worthIt) s += ` ${flipAdvice(t)}.`
  else if (t.daySwing <= FLIP_FEE) s += ` That is smaller than the ~2% trading spread, so timing alone won't pay.`
  else if (confidence === 'low') s += ` ${flipAdvice(t)} looks promising, but the pattern hasn't held on enough days to trust yet.`
  return s
}
