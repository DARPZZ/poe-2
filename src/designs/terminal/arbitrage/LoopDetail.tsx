import { ArrowRight, Check, ChevronDown, ClipboardList, Copy, PencilLine, RotateCcw, TrendingUp } from 'lucide-react'
import type { useTradePlan } from '../../../hooks/useTradePlan'
import { currencyName, MAX_VOLUME_SHARE, type Flip, type Offer } from '../../../lib/arbitrage'
import { CurrencyIcon } from '../CurrencyIcon'
import { Button, Tag } from '../ui'
import { fmtAmount, fmtPct, fmtShare, shortCode } from './format'

export function LoopDetail({ loop, budget, trade }: { loop: Flip; budget: number; trade: ReturnType<typeof useTradePlan> }) {
  const { plan, error, spread, offers, toggleOffers, editOffer, copy, copied, failed } = trade
  const code = shortCode(loop.path[0])
  const volume = plan?.maxVolumeShare
  const profit = plan?.profit ?? 0

  function amount(index: number, field: keyof Offer, currency: string) {
    const name = currencyName(currency)
    return (
      <div className="flip-side">
        <CurrencyIcon id={currency} size={26} />
        <div className="min-w-0">
          {offers ? (
            <input
              aria-label={`Trade ${index + 1} ${field} ${name}`}
              inputMode="numeric"
              className="t-input mb-1 max-w-24 tabular-nums"
              value={offers[index][field]}
              onChange={(e) => editOffer(index, field, e.target.value)}
            />
          ) : (
            <div className="font-semibold tabular-nums">{fmtAmount(loop.plan.trades[index][field])}</div>
          )}
          <div className="text-xs leading-4 text-t-muted">{name}</div>
        </div>
      </div>
    )
  }

  return (
    <section className="flip-plan" id="trade-plan" aria-label="Selected trade plan">
      <header className="flex items-center justify-between gap-2">
        <h2 className="t-title inline-flex items-center gap-2">
          <ClipboardList className="text-t-accent" size={19} />{offers ? 'Offer check' : 'Trade plan'}
        </h2>
        <Button size="sm" onClick={toggleOffers} aria-pressed={!!offers}>
          {offers ? <RotateCcw size={14} /> : <PencilLine size={14} />}
          {offers ? 'Reset to estimate' : 'Check offers'}
        </Button>
      </header>

      <div aria-live="polite">
        {plan ? (
          <div className="flip-totals" data-result={profit > 0 ? 'gain' : profit < 0 ? 'loss' : 'even'}>
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="text-[13px] text-t-muted">{offers ? 'Profit on offers' : 'Estimated profit'}</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-current">
                {profit > 0 && <TrendingUp size={15} />} {fmtPct(plan.roi)} ROI
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[26px] font-semibold tracking-tight">
              {profit === 0 ? 'Break even' : (
                <><CurrencyIcon id={loop.path[0]} size={32} />{profit > 0 ? '+' : ''}{fmtAmount(profit)} {currencyName(loop.path[0])}</>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-3 border-t border-current/15 pt-3">
              {([['Stake', plan.start], ['Return', plan.end], ['Unspent', budget - plan.start]] as const).map(([label, amount]) => (
                <div key={label}>
                  <dt className="text-xs text-t-muted">{label}</dt>
                  <dd className="mt-0.5 font-semibold text-t-text">{fmtAmount(amount)} <span className="text-xs font-medium text-t-muted">{code}</span></dd>
                </div>
              ))}
            </dl>
          </div>
        ) : <p className="my-4 rounded-lg bg-t-warn/10 p-3 text-t-warn">{error}</p>}
      </div>
      {offers && (
        <p className="mb-3 text-[13px] text-t-muted">Enter the total amounts offered in game. These already include the spread.</p>
      )}

      <div className="flip-step pb-1 text-[12px] font-medium text-t-faint" aria-hidden>
        <span>#</span><span>Give</span><span /><span>Get</span>
      </div>
      <ol>
        {loop.legs.map((leg, i) => {
          const left = plan?.trades[i].leftover
          return (
            <li key={leg.from} className="flip-step border-b border-t-rule-soft py-3 last:border-0">
              <span className="flip-step-number">{i + 1}</span>
              {amount(i, 'give', leg.from)}
              <ArrowRight size={16} className="text-t-faint" />
              {amount(i, 'get', leg.to)}
              {!!left && <span className="col-span-3 col-start-2 text-xs text-t-muted">Keep {fmtAmount(left)} {currencyName(leg.from)}</span>}
            </li>
          )
        })}
      </ol>
      <details className="group border-y border-t-rule-soft text-[13px]">
        <summary className="flex list-none items-center justify-between gap-2 py-3 text-t-muted hover:text-t-text">
          Rates and volume <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-2 pb-3 text-xs tabular-nums">
          <span className="text-t-muted">Pair</span>
          <span className="text-right text-t-muted">Avg. rate</span>
          <span className="text-right text-t-muted">Volume</span>
          {loop.legs.map((leg) => (
            <div key={leg.from} className="contents">
              <span title={`${currencyName(leg.from)} → ${currencyName(leg.to)}`}>{shortCode(leg.from)} → {shortCode(leg.to)}</span>
              <span className="text-right">{leg.rate.toLocaleString(undefined, { maximumSignificantDigits: 6 })}</span>
              <span className="text-right">{leg.volume === undefined ? '—' : fmtAmount(leg.volume)}</span>
            </div>
          ))}
        </div>
        <p className="mb-3 text-xs text-t-muted">Average rate per unit given, before the {spread} spread allowance. Volume is measured in units given.</p>
      </details>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[13px] text-t-warn">
        {volume !== undefined && volume > MAX_VOLUME_SHARE && <span>These offers use {fmtShare(volume)} of reported volume, above the search limit.</span>}
        {plan?.unknownVolume && <Tag tone="warn">Missing volume</Tag>}
        {loop.suspicious && <span>Unusually high return. Check for outdated quotes.</span>}
        {failed && <span role="alert">Clipboard unavailable. Select the trade details to copy them.</span>}
      </div>
      <Button variant="primary" className="w-full" onClick={copy} disabled={!plan} aria-label="Copy step-by-step instructions">
        {copied ? <Check size={17} /> : <Copy size={17} />}{copied ? 'Copied' : 'Copy steps'}
      </Button>
      <p className="mt-3 text-center text-xs leading-relaxed text-t-muted">Verify rates and stock in game. Profit excludes gold and leftover items.</p>
    </section>
  )
}
