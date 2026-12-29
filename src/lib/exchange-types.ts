// CONTRACT shared by scripts/exchange-pairs.mjs (writer), src/lib/arbitrage.ts (analysis) and the Arbitrage page.
// File: public/exchange-pairs.json, refreshed with prices every 6 hours.

/**
 * One direct trade on the in-game currency exchange: give `from`, receive `to`.
 * `rate` is the historical average amount of `to` per `from`. The two directions are reciprocal
 * estimates. The snapshot contains neither bid/ask quotes nor current stock.
 * `volume` is the amount of `from` traded over the source's window, when known.
 */
export interface ExchangePair {
  from: string // currency id, same ids as PriceSnapshot.exalts
  to: string
  rate: number
  volume?: number
}

export interface ExchangeSnapshot {
  version: 1
  source: string // e.g. "poe.ninja exchange" or "poe2scout"
  league?: string
  updatedAt: string // ISO
  pairs: ExchangePair[]
  /**
   * Optional reference values in Exalted Orbs from a second source (e.g. poe2scout when pairs come from
   * poe.ninja), for cross-source price gaps.
   */
  altExalts?: Record<string, number>
  altSource?: string
}
