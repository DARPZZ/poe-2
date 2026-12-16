import type { PriceSnapshot } from '../lib/prices'
import { PriceStatus } from './PriceStatus'

export function Header({ prices, pricesLoading }: { prices: PriceSnapshot; pricesLoading: boolean }) {
  return (
    <header className="mx-auto w-full max-w-7xl px-4 pt-6 pb-8 sm:px-6 sm:pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
        <p className="flex items-center gap-2.5 text-[0.95rem] text-ink">
          <svg aria-hidden="true" viewBox="0 0 28 28" className="h-6 w-6 text-oxblood" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="4" y="3" width="20" height="22" rx="1" />
            <path d="M9 3v22M9 9h15M9 14h15M9 19h15" strokeWidth="1" />
          </svg>
          <span>
            <span className="font-semibold">The Trader&rsquo;s Ledger</span>
            <span className="text-ink-soft"> for Path of Exile 2, version 1.0</span>
          </span>
        </p>
        <PriceStatus prices={prices} loading={pricesLoading} />
      </div>
      <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
        <h1 className="max-w-[16ch] text-[2.5rem] font-medium leading-[1.02] tracking-[-0.02em] sm:text-6xl">
          Should you slam it, sell it, or vendor it?
        </h1>
        <p className="max-w-[46ch] text-lg leading-relaxed text-ink-soft">
          Bring a screenshot or the copied text of any item to the desk. The ledger reads each mod, grades it,
          prices the currency you&rsquo;d spend, and stamps a verdict.
        </p>
      </div>
    </header>
  )
}
