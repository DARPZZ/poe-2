// CONTRACT shared by scripts/exchange-pairs.mjs (writer), src/lib/arbitrage.ts (analysis) and the Arbitrage page.
// File: public/exchange-pairs.json, refreshed with prices every 6 hours.

/**
 * One direct trade on the in-game currency exchange: give `from`, receive `to`.
 * `rate` = how many `to` you get for ONE `from` at the current market (after the exchange's own spread
 * as reported by the source). `volume` = traded amount of `from` over the source's window (liquidity),
 * when known.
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
