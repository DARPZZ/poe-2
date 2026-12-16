// Opens the official PoE 2 trade site pre-filled with the item's mods.
// The stat table (~830 KB) is loaded only when the user first asks for a price check.
import { useState } from 'react'
import type { ParsedItem } from '../lib/types'
import type { TradeLinkOptions } from '../lib/trade-link'

export const TRADE_HOME = 'https://www.pathofexile.com/trade2/search/poe2'

export function usePriceCheck() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  /** Call directly from a click handler (the tab must open synchronously to dodge popup blockers). */
  async function priceCheck(item: ParsedItem, league?: string, opts?: TradeLinkOptions) {
    const win = window.open('about:blank', '_blank')
    setBusy(true)
    setFailed(false)
    try {
      const { buildTradeUrl, DEFAULT_LEAGUE } = await import('../lib/trade-link')
      const url = await buildTradeUrl(item, league ?? DEFAULT_LEAGUE, opts)
      if (win) win.location.href = url
      else window.open(url, '_blank', 'noopener')
    } catch (e) {
      console.error(e)
      setFailed(true)
      if (win) win.location.href = TRADE_HOME
    } finally {
      setBusy(false)
    }
  }

  return { priceCheck, busy, failed }
}
