// CONTRACT shared by scripts/price-history.mjs (writer), src/lib/market.ts (analysis) and the Market UI.
// File: public/price-history.json, served next to prices.json.

/**
 * Rolling price history, columnar to stay small.
 * `ids[i]` is a currency id (same ids as PriceSnapshot.exalts); `points[k].v[i]` is its price in
 * Exalted Orbs at time `points[k].t`, or null when that source had no price for it then.
 * Points are sorted by time ascending, roughly hourly, kept for RETENTION_DAYS.
 */
export interface PriceHistory {
  version: 1
  league?: string
  /** ISO time of the newest point. */
  updatedAt?: string
  ids: string[]
  points: PricePoint[]
}

export interface PricePoint {
  /** ISO time (UTC) the prices were sampled. */
  t: string
  /** Exalted Orbs per Divine Orb at that time. */
  d: number
  /** Price in Exalted Orbs, aligned with PriceHistory.ids. */
  v: (number | null)[]
}

export const PRICE_HISTORY_RETENTION_DAYS = 21
