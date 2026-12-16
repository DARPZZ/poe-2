import { useEffect, useState } from 'react'
import type { PriceSnapshot } from '../lib/prices'
import { ageOf } from './format'

export function PriceStatus({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(t)
  }, [])

  const age = prices.isFallback ? undefined : ageOf(prices.updatedAt, now)
  const stale = !prices.isFallback && (age?.stale ?? false)
  const tone = prices.isFallback || stale ? 'text-ochre' : 'text-verdigris'

  return (
    <p
      className="inline-flex max-w-full items-center gap-2 border border-rule bg-paper px-3 py-1.5 font-mono text-xs leading-snug text-ink"
      aria-live="polite"
    >
      <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full bg-current ${loading ? 'animate-pulse text-ink-soft' : tone}`} />
      {loading ? (
        <span>Checking prices…</span>
      ) : prices.isFallback ? (
        <span>
          Prices: {prices.source}, <span className="text-ochre">estimates, not live</span>
        </span>
      ) : (
        <span>
          Prices: {prices.source}
          {prices.league ? ` (${prices.league})` : ''}
          {age && (
            <>
              , <time dateTime={prices.updatedAt} className={stale ? 'text-ochre' : undefined} title={stale ? 'Older than 6 hours' : undefined}>{age.label}</time>
            </>
          )}
        </span>
      )}
    </p>
  )
}
