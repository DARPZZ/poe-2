import { useId, useState } from 'react'
import { ChevronDown, Clock3, Database, Info, Minus, Plus, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import { useFlipSearch, REFRESH_HOURS, VOLUME_STEPS, type StartKey, type LenKey } from '../../hooks/useFlipSearch'
import { MAX_BUDGET, MAX_VOLUME_SHARE } from '../../lib/arbitrage'
import { CurrencyIcon } from './CurrencyIcon'
import { Button, Empty, Loading, Tag, Toggle } from './ui'
import { cx } from './styles'
import { LoopsTable } from './arbitrage/LoopsTable'
import { GapsTable } from './arbitrage/GapsTable'
import { fmtAmount, routeNames, shortCode, timeAgo } from './arbitrage/format'
import './arbitrage/flip.css'

const currencyOptions = (['divine', 'exalted', 'chaos', 'any'] as const).map((id) => ({
  value: id,
  label: <>{id !== 'any' && <CurrencyIcon id={`${id}-orb`} size={22} />}{id.charAt(0).toUpperCase() + id.slice(1)}</>,
}))

function Filters({ search }: { search: ReturnType<typeof useFlipSearch> }) {
  const {
    start, setStart, len, setLen, feePct, setFeePct, volIdx, setVolIdx, minVolume,
    showSuspicious, setShowSuspicious, budgetText, setBudgetText, budget,
  } = search
  const [advanced, setAdvanced] = useState(false)
  const id = useId()
  const changed = minVolume !== 500 || showSuspicious

  return (
    <section className="t-panel p-4 sm:p-5" aria-label="Find trade routes">
      <div className="flip-settings">
        <div className="flip-currencies">
          <div className="t-label mb-2">Start currency</div>
          <Toggle<StartKey> aria-label="Start currency" value={start} onChange={setStart} options={currencyOptions} />
        </div>
        <div>
          <label htmlFor={id} className="t-label mb-2 block">{start === 'any' ? 'Budget per currency' : 'Budget'}</label>
          <div className="flip-amount">
            <button type="button" aria-label="Decrease budget" disabled={!budget || budget <= 1} onClick={() => setBudgetText(String(Number(budget) - 1))}><Minus size={16} /></button>
            <input id={id} inputMode="numeric" autoComplete="off" value={budgetText}
              onChange={(e) => setBudgetText(e.target.value)}
              aria-invalid={!budget} aria-describedby={!budget ? `${id}-error` : undefined} />
            <button type="button" aria-label="Increase budget" disabled={!budget || budget >= MAX_BUDGET} onClick={() => setBudgetText(String(Number(budget) + 1))}><Plus size={16} /></button>
          </div>
        </div>
        <div className="flip-length">
          <div className="t-label mb-2">Max trades</div>
          <Toggle<LenKey> aria-label="Maximum loop length" value={len} onChange={setLen}
            options={[{ value: '3', label: '3' }, { value: '4', label: '4' }]} />
        </div>
        <div>
          <label className="t-label mb-2 flex items-center justify-between gap-1" htmlFor={`${id}-spread`}>
            Spread per trade <span className="tabular-nums text-t-text">{feePct.toFixed(1)}%</span>
          </label>
          <div className="flex h-10 items-center">
            <input id={`${id}-spread`} type="range" min={0} max={6} step={0.1} value={feePct}
              className="flip-range" onChange={(e) => setFeePct(Number(e.target.value))}
              aria-valuetext={`${feePct.toFixed(1)} percent`} />
          </div>
        </div>
        <Button onClick={() => setAdvanced(!advanced)} aria-expanded={advanced} className="max-sm:px-2!">
          <SlidersHorizontal size={16} /> Filters {changed && <span className="size-1.5 rounded-full bg-t-accent" />}
          <ChevronDown size={14} className={cx('transition-transform', advanced && 'rotate-180')} />
        </Button>
      </div>
      {!budget && <p id={`${id}-error`} role="alert" className="mt-3 text-sm text-t-warn">Enter a whole budget from 1 to {fmtAmount(MAX_BUDGET)}.</p>}
      {advanced && (
        <div className="mt-4 grid items-center gap-x-8 gap-y-4 border-t border-t-rule pt-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.5fr_auto]">
          <div>
            <label htmlFor={`${id}-volume`} className="t-label mb-2 flex justify-between gap-3">
              Minimum traded volume <span className="text-t-text">{minVolume ? fmtAmount(minVolume) : 'Any'}</span>
            </label>
            <input type="range" id={`${id}-volume`} className="flip-range" min={0} max={VOLUME_STEPS.length - 1}
              value={volIdx} onChange={(e) => setVolIdx(Number(e.target.value))}
              aria-valuetext={minVolume ? `At least ${minVolume} traded` : 'Any volume'} />
          </div>
          <div>
            <label className="flex cursor-pointer items-center gap-2 font-medium">
              <input type="checkbox" className="size-4 accent-t-accent" checked={showSuspicious}
                onChange={(e) => setShowSuspicious(e.target.checked)} />
              Show outliers
            </label>
            <p className="mt-1 text-xs text-t-muted">Unusual rates can inflate the estimated profit.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => { setVolIdx(4); setShowSuspicious(false); setFeePct(2); setLen('4') }}>Reset filters</Button>
        </div>
      )}
    </section>
  )
}

export default function Arbitrage() {
  const search = useFlipSearch()
  const { snap, gaps, loading, now, stale, start, setBudgetText, budget, flips, next } = search
  const [help, setHelp] = useState(false)
  return (
    <div className="space-y-4 sm:space-y-5">
      <Filters search={search} />
      {snap && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-1 text-xs text-t-muted sm:gap-x-5 sm:text-[13px]">
            <span className={cx('inline-flex items-center gap-2', stale && 'text-t-warn')} title={snap.updatedAt}>
              <Clock3 size={15}/>{stale ? 'Stale data' : 'Updated'} · {timeAgo(snap.updatedAt, now)}
            </span>
            <span className="hidden items-center gap-2 sm:inline-flex" title={snap.source}>
              <Database size={14} />{snap.source.split(' (')[0]} · {fmtAmount(snap.pairs.length)} pairs
            </span>
            <button type="button" aria-expanded={help} onClick={() => setHelp(!help)}
              className="inline-flex items-center gap-1.5 hover:text-t-text ml-auto">
              <Info size={15} /> How estimates work
            </button>
          </div>
          {help && (
            <div className="t-panel grid gap-4 p-5 text-[13px] leading-relaxed text-t-muted sm:grid-cols-3">
              <p className="flex items-center gap-2 sm:hidden"><Database size={14} />{snap.source} · {fmtAmount(snap.pairs.length)} pairs</p>
              <p><strong className="mb-1 block text-t-text">Whole currency only</strong>
                We apply your spread allowance and round down each trade. The search picks the stake with the highest whole profit within your budget.</p>
              <p><strong className="mb-1 block text-t-text">Historical averages</strong>
                Each step uses up to {MAX_VOLUME_SHARE * 100}% of reported volume when available. The busiest markets are searched first. Actual stock and rates can change.</p>
              <p><strong className="mb-1 block text-t-text">Before trading</strong>
                Use Check offers to enter the amounts shown in game. Profit excludes gold costs and leftover items. Return on investment (ROI) uses only the amount spent.</p>
            </div>
          )}
        </div>
      )}
      {loading ? (
        <div className="t-panel p-6"><Loading label="Loading exchange rates" /></div>
      ) : !snap ? (
        <Empty title="Exchange rates unavailable">Refresh the page to retry. Rates are published every {REFRESH_HOURS} hours.</Empty>
      ) : !budget ? (
        <Empty title="Enter a valid budget to see trade plans" />
      ) : flips.length ? (
        <LoopsTable key={start} loops={flips} budget={budget} mixed={start === 'any'} />
      ) : (
        <div className="t-panel p-5 sm:p-7" role="status">
          <h2 className="t-title mb-2">No whole profit within your budget</h2>
          {next ? (
            <>
              <p className="text-t-muted">The smallest profitable stake found is {fmtAmount(next.plan.start)} {shortCode(next.path[0])} for an estimated return of {fmtAmount(next.plan.end)} {shortCode(next.path[0])}.</p>
              <div className="my-4 flex flex-wrap items-center gap-2">
                {routeNames(next.path)} {next.suspicious && <Tag tone="warn"><TriangleAlert size={14}/> Outlier</Tag>}
              </div>
              <Button variant="primary" onClick={() => setBudgetText(String(next.plan.start))}>Set budget to {fmtAmount(next.plan.start)}</Button>
            </>
          ) : <p className="text-t-muted">No route earned a whole unit after rounding and volume limits. Try another starting currency or check the next snapshot.</p>}
        </div>
      )}
      {snap && (
        <details className="t-panel group overflow-hidden">
          <summary className="flex list-none items-center gap-2 p-5">
            <h2 className="t-title">Price gaps</h2>
            <Tag>{gaps.length}</Tag>
            <span className="ml-auto hidden text-[13px] text-t-muted sm:block">{snap.altSource && `${snap.source} vs ${snap.altSource}`}</span>
            <ChevronDown size={18} className="ml-auto text-t-muted transition-transform group-open:rotate-180 sm:ml-2" />
          </summary>
          <p className="px-5 pb-4 text-[13px] text-t-muted">{!snap.altExalts ? 'Two price sources are needed for a comparison.' : !gaps.length ?
            'No differences met the comparison filters.' : 'Reference prices in Exalted Orbs. Sources can sample different times, so a gap alone does not establish a profitable trade.'}</p>
          {!!gaps.length && <GapsTable gaps={gaps} primary={snap.source} alt={snap.altSource ?? 'Second source'} />}
        </details>
      )}
    </div>
  )
}
