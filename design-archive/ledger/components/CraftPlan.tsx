import type { CraftStep } from '../lib/types'
import type { PriceSnapshot } from '../lib/prices'
import { getCurrency } from '../data/currency'
import { SectionTitle } from './SectionTitle'
import { fmtDiv, fmtEx, priceOf } from './format'

const RISK: Record<CraftStep['risk'], { label: string; tone: string }> = {
  none: { label: 'No risk', tone: 'text-verdigris' },
  low: { label: 'Low risk', tone: 'text-verdigris' },
  medium: { label: 'Medium risk', tone: 'text-ochre' },
  high: { label: 'High risk', tone: 'text-oxblood' },
}

function Figure({ ex, prices }: { ex: number | undefined; prices: PriceSnapshot }) {
  if (ex === undefined) return <span className="text-ink-soft">—</span>
  const div = fmtDiv(ex, prices)
  return (
    <>
      <span className="block">{fmtEx(ex)}</span>
      {div && <span className="block text-xs text-ink-soft">≈ {div}</span>}
    </>
  )
}

export function CraftPlan({ steps, prices }: { steps: CraftStep[]; prices: PriceSnapshot }) {
  let running = 0
  const rows = steps.map((s) => {
    const cost = s.currency ? priceOf(prices, s.currency) : undefined
    if (cost !== undefined) running += cost
    return { s, cost, running: s.currency ? running : undefined }
  })
  const total = running
  const priced = rows.some((r) => r.cost !== undefined)

  return (
    <section aria-labelledby="plan-title">
      <SectionTitle
        id="plan-title"
        aside={<span className="text-sm text-ink-soft">{prices.isFallback ? 'Costs at estimated prices' : `Costs at ${prices.source} prices`}</span>}
      >
        Crafting plan
      </SectionTitle>
      {steps.length === 0 ? (
        <p className="text-ink-soft">No crafting steps suggested for this item.</p>
      ) : (
        <>
          <div aria-hidden="true" className="hidden grid-cols-[2rem_minmax(0,1fr)_6.5rem_6.5rem] gap-3 pb-1 text-sm text-ink-soft sm:grid">
            <span>No.</span><span>Step</span><span className="text-right">Cost</span><span className="text-right">Running</span>
          </div>
          <ol>
            {rows.map(({ s, cost, running }, i) => {
              const risk = RISK[s.risk]
              const cur = s.currency ? getCurrency(s.currency)?.name ?? s.currency : undefined
              return (
                <li
                  key={i}
                  className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-rule-blue py-3 sm:grid-cols-[2rem_minmax(0,1fr)_6.5rem_6.5rem]"
                >
                  <span aria-hidden="true" className="font-mono text-lg leading-tight text-oxblood tabular-nums">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[1.05rem] leading-snug">
                      <span className="sr-only">Step {i + 1}: </span>{s.title}
                    </h3>
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                      {cur && <span className="italic">{cur}</span>}
                      <span className={risk.tone}>{risk.label}</span>
                      {s.successChance !== undefined && (
                        <span className="font-mono text-ink-soft tabular-nums">~{Math.round(s.successChance * 100)}% chance it works</span>
                      )}
                    </p>
                    <p className="mt-1.5 text-[0.95rem] text-ink-soft">{s.why}</p>
                  </div>
                  <div className="col-start-2 flex gap-6 font-mono text-sm tabular-nums sm:contents">
                    <div className="sm:text-right">
                      <span className="text-ink-soft sm:sr-only">Cost </span>
                      <Figure ex={cost} prices={prices} />
                    </div>
                    <div className="text-ink-soft sm:text-right">
                      <span className="sm:sr-only">Running total </span>
                      {running !== undefined ? fmtEx(running) : <span aria-label="no change">—</span>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
          {priced && (
            <div className="double-rule grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 sm:grid-cols-[2rem_minmax(0,1fr)_13.75rem]">
              <p className="text-[0.95rem] sm:col-start-2">
                <span className="font-semibold">Estimated cost</span>
                <span className="block text-sm text-ink-soft">One of each currency listed. Repeated attempts cost more.</span>
              </p>
              <p className="text-right font-mono text-lg font-medium tabular-nums">
                <Figure ex={total} prices={prices} />
              </p>
            </div>
          )}
        </>
      )}
    </section>
  )
}
