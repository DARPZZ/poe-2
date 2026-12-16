import type { PriceSnapshot } from '../lib/prices'
import { getCurrency } from '../data/currency'

/** Value of one unit of a currency, in Exalted Orbs: live snapshot first, built-in estimate second. */
export function priceOf(prices: PriceSnapshot, id: string): number | undefined {
  const live = prices.exalts[id]
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) return live
  const est = getCurrency(id)?.approxExalts
  return typeof est === 'number' && est > 0 ? est : undefined
}

export function fmtEx(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return '—'
  if (n < 0.01) return '<0.01 ex'
  if (n < 1) return `${n.toFixed(2).replace(/0$/, '')} ex`
  if (n >= 100) return `${Math.round(n).toLocaleString('en')} ex`
  return `${+n.toFixed(1)} ex`
}

/** Divine equivalent, only when it reads meaningfully (at least half a Divine). */
export function fmtDiv(n: number | undefined, prices: PriceSnapshot): string | undefined {
  const d = prices.divineInExalts
  if (n === undefined || !d || d <= 0) return undefined
  const v = n / d
  if (v < 0.5) return undefined
  return `${v >= 10 ? Math.round(v) : +v.toFixed(1)} div`
}

/** "updated 12 min ago" style age, or undefined if no timestamp. */
export function ageOf(updatedAt: string | undefined, now: number): { label: string; stale: boolean } | undefined {
  if (!updatedAt) return undefined
  const t = Date.parse(updatedAt)
  if (Number.isNaN(t)) return undefined
  const mins = Math.max(0, Math.round((now - t) / 60000))
  const label =
    mins < 1 ? 'updated just now'
    : mins < 60 ? `updated ${mins} min ago`
    : mins < 48 * 60 ? `updated ${Math.round(mins / 60)} h ago`
    : `updated ${Math.round(mins / 1440)} days ago`
  return { label, stale: mins > 6 * 60 }
}
