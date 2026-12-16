import { useId, useMemo, useState } from 'react'
import * as currencyData from '../data/currency'
import type { PriceSnapshot } from '../lib/prices'
import { fmtDiv, fmtEx, priceOf } from './format'

const PATCH_NOTES = (currencyData as { CURRENCY_PATCH_NOTES?: string[] }).CURRENCY_PATCH_NOTES ?? []

export function CurrencyReference({ prices }: { prices: PriceSnapshot }) {
  const [q, setQ] = useState('')
  const searchId = useId()
  const list = currencyData.CURRENCY
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return list
    return list.filter((c) =>
      [c.name, c.effect, c.notes ?? '', c.role, c.appliesTo.join(' ')].join(' ').toLowerCase().includes(needle),
    )
  }, [q, list])
  const live = !prices.isFallback

  return (
    <details className="sheet group mt-12">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1 p-4 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-2xl font-medium">Currency reference</span>
          <span className="text-ink-soft">{list.length} orbs, their 1.0 behaviour and {live ? 'market prices' : 'estimated values'}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
          <span className="group-open:hidden">Open</span>
          <span className="hidden group-open:inline">Close</span>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 6l5 5 5-5" /></svg>
        </span>
      </summary>

      <div className="space-y-6 border-t border-rule px-4 pt-5 pb-6 sm:px-6">
        {PATCH_NOTES.length > 0 && (
          <div className="max-w-[75ch]">
            <h3 className="mb-2 text-lg">What changed in 1.0</h3>
            <ul className="list-disc space-y-1 pl-5 text-[0.95rem] marker:text-oxblood">
              {PATCH_NOTES.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          </div>
        )}

        <div>
          <label htmlFor={searchId} className="mb-1 block text-sm font-semibold">Filter currency</label>
          <input
            id={searchId}
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. exalted, socket, remove"
            className="field max-w-sm text-[0.95rem] placeholder:text-ink-soft"
          />
        </div>

        {list.length === 0 ? (
          <p className="text-ink-soft">Currency data is not loaded yet.</p>
        ) : filtered.length === 0 ? (
          <p className="text-ink-soft">No currency matches &ldquo;{q}&rdquo;. Try a shorter word, like &ldquo;orb&rdquo;.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-left">
              <caption className="sr-only">Currency items, their effects and value in Exalted Orbs</caption>
              <thead>
                <tr className="border-b border-ink/70 text-sm text-ink-soft">
                  <th scope="col" className="py-2 pr-4 font-normal">Currency</th>
                  <th scope="col" className="py-2 pr-4 font-normal">Effect</th>
                  <th scope="col" className="py-2 text-right font-normal">{live ? 'Market value' : 'Est. value'}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => {
                  const ex = priceOf(prices, c.id)
                  const div = fmtDiv(ex, prices)
                  return (
                    <tr key={c.id} className="border-b border-rule-blue align-top">
                      <th scope="row" className="w-[14rem] py-2.5 pr-4 font-semibold">{c.name}</th>
                      <td className="py-2.5 pr-4 text-[0.95rem]">
                        <p>{c.effect}</p>
                        {c.notes && <p className="mt-0.5 text-ink-soft">{c.notes}</p>}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right font-mono text-sm tabular-nums">
                        {fmtEx(ex)}
                        {div && <span className="block text-xs text-ink-soft">≈ {div}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="mt-2 text-sm text-ink-soft">
              {live
                ? `Values in Exalted Orbs from ${prices.source}. Markets move; check before trading.`
                : 'Values are rough guides relative to one Exalted Orb; check current prices in game.'}
            </p>
          </div>
        )}
      </div>
    </details>
  )
}
