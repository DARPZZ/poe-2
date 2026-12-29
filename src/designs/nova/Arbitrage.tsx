// Arbitrage page: currency-exchange trade loops that end with more than they start, plus cross-source price gaps.
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useId, type ReactNode } from 'react'
import { Badge, Button, Card, CardTitle, EmptyState, PageHeader, Segmented, Skeleton } from './ui'
import { useFlipSearch, REFRESH_HOURS, VOLUME_STEPS, type StartKey, type LenKey } from '../../hooks/useFlipSearch'
import { currencyName, MAX_BUDGET, MAX_VOLUME_SHARE } from '../../lib/arbitrage'
import { LoopCard } from './arbitrage/LoopCard'
import { GapsTable } from './arbitrage/GapsTable'

function timeAgo(iso: string, now: number): string {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'at an unknown time'
  const mins = Math.max(0, Math.round((now - t) / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

function refreshLabel(iso: string, now: number): string {
  const minutes = Math.ceil((Date.parse(iso) + REFRESH_HOURS * 3_600_000 - now) / 60_000)
  if (!Number.isFinite(minutes)) return 'Unknown age'
  if (minutes <= 0) return 'Stale snapshot'
  return `Next update in ~${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function Field({ label, htmlFor, children, hint }: { label: string; htmlFor?: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-xs font-medium uppercase tracking-wider text-nova-muted">{label}</label>
      ) : (
        <span className="text-xs font-medium uppercase tracking-wider text-nova-muted">{label}</span>
      )}
      {children}
      {hint && <span className="text-xs text-nova-muted">{hint}</span>}
    </div>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group inline-flex items-center gap-3 rounded-xl py-1 text-sm text-nova-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nova-accent-2"
    >
      <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${checked ? 'bg-amber-400/70' : 'bg-nova-surface-2 ring-1 ring-nova-line'}`}>
        <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }} className={`h-5 w-5 rounded-full bg-white shadow ${checked ? 'ml-auto' : ''}`} />
      </span>
      {label}
    </button>
  )
}

function LoadingView() {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Loading exchange data">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="rounded-2xl border border-nova-line bg-nova-surface/70 p-5">
          <div className="mb-5 flex justify-between">
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-8 w-20" />
          </div>
          <div className="flex items-center gap-3">
            {[0, 1, 2, 3].map((j) => (
              <div key={j} className="flex flex-1 items-center gap-3">
                <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
                {j < 3 && <Skeleton className="h-1 flex-1" />}
              </div>
            ))}
          </div>
          <Skeleton className="mt-5 h-12 w-full" />
        </div>
      ))}
    </div>
  )
}

export default function Arbitrage() {
  const budgetId = useId()
  const feeId = useId()
  const volId = useId()
  const {
    snap, gaps, loading, now, stale,
    start, setStart, len, setLen, feePct, setFeePct, volIdx, setVolIdx, minVolume,
    showSuspicious, setShowSuspicious, budgetText, setBudgetText, budget, flips, next,
  } = useFlipSearch()

  const subtitle =
    snap ? (
      <>
        Average rates from <span className="text-nova-text">{snap.source}</span>
        {snap.league ? ` (${snap.league})` : ''}, updated <span className="text-nova-text">{timeAgo(snap.updatedAt, now)}</span>.
      </>
    ) : (
      <>Estimate how much currency you could gain from a series of whole-item trades.</>
    )

  return (
    <div className="space-y-8">
      <PageHeader
        title="Arbitrage"
        subtitle={subtitle}
        actions={
          snap ? (
            <Badge tone={!stale ? 'accent' : 'warn'}>
              {snap.pairs.length.toLocaleString()} pairs · {refreshLabel(snap.updatedAt, now)}
            </Badge>
          ) : undefined
        }
      />

      <Card delay={0.05} lift={false}>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]">
          <Field label="Start with">
            <Segmented<StartKey>
              aria-label="Start currency"
              size="sm"
              className="flex-wrap [&>button]:grow"
              value={start}
              onChange={setStart}
              options={[
                { value: 'divine', label: 'Divine' },
                { value: 'exalted', label: 'Exalted' },
                { value: 'chaos', label: 'Chaos' },
                { value: 'any', label: 'Any' },
              ]}
            />
          </Field>
          <Field label={start === 'any' ? 'Budget per currency' : 'Budget'} htmlFor={budgetId}>
            <input
              id={budgetId}
              inputMode="numeric"
              value={budgetText}
              onChange={(e) => setBudgetText(e.target.value)}
              aria-invalid={budget === undefined}
              aria-describedby={budget === undefined ? `${budgetId}-error` : undefined}
              className="h-9 w-full rounded-xl border border-nova-line bg-nova-bg/60 px-3 font-nova-mono text-sm text-nova-text outline-none focus-visible:border-nova-accent-2"
            />
            {budget === undefined && (
              <span role="alert" id={`${budgetId}-error`} className="text-xs text-nova-warn">Enter a whole number from 1 to {MAX_BUDGET.toLocaleString()}.</span>
            )}
          </Field>
          <Field label="Max trades">
            <Segmented<LenKey>
              aria-label="Maximum loop length"
              size="sm"
              className="[&>button]:grow"
              value={len}
              onChange={setLen}
              options={[
                { value: '3', label: '3' },
                { value: '4', label: '4' },
              ]}
            />
          </Field>
          <Field label="Spread allowance per trade" htmlFor={feeId} hint={<span className="font-nova-mono text-nova-text">{feePct.toFixed(1)}%</span>}>
            <input
              id={feeId}
              type="range"
              min={0}
              max={6}
              step={0.1}
              value={feePct}
              onChange={(e) => setFeePct(Number(e.target.value))}
              aria-valuetext={`${feePct.toFixed(1)} percent`}
              className="h-6 w-full cursor-pointer accent-nova-accent"
            />
          </Field>
          <Field
            label="Min volume"
            htmlFor={volId}
            hint={<span className="font-nova-mono text-nova-text">{minVolume ? `≥ ${minVolume.toLocaleString()}` : 'any'}</span>}
          >
            <input
              id={volId}
              type="range"
              min={0}
              max={VOLUME_STEPS.length - 1}
              step={1}
              value={volIdx}
              onChange={(e) => setVolIdx(Number(e.target.value))}
              aria-valuetext={minVolume ? `at least ${minVolume} traded` : 'any volume'}
              className="h-6 w-full cursor-pointer accent-nova-accent-2"
            />
          </Field>
          <Field label="Outliers">
            <Toggle checked={showSuspicious} onChange={setShowSuspicious} label="Show suspicious" />
          </Field>
        </div>
        <p className="mt-4 border-t border-nova-line pt-4 text-sm text-nova-muted">
          Each route shows the largest whole gain within your budget. We round down after each spread allowance and limit each trade
          to {MAX_VOLUME_SHARE * 100}% of reported volume. Estimates exclude leftover items and gold costs.{' '}
          <span className="text-nova-warn">Check every rate and available quantity in game.</span>
        </p>
      </Card>

      <section aria-labelledby="arb-loops" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="arb-loops" className="text-lg font-semibold tracking-tight text-nova-text">Trade loops</h2>
          {snap && budget !== undefined && (
            <p className="text-sm text-nova-muted" aria-live="polite">
              {flips.length ? `${flips.length} estimate${flips.length === 1 ? '' : 's'} · highest ${start === 'any' ? 'ROI' : 'profit'} first` : 'No whole gain found'}
            </p>
          )}
        </div>

        {loading && <LoadingView />}

        {!snap && !loading && (
          <EmptyState title="Exchange rates unavailable">
            Could not load the exchange snapshot. Refresh the page to retry. Rates are published every {REFRESH_HOURS} hours.
          </EmptyState>
        )}

        {snap && budget !== undefined && (
          <LayoutGroup>
            <AnimatePresence mode="popLayout" initial>
              {flips.length > 0 ? (
                <motion.div key="grid" layout className="grid gap-4 lg:grid-cols-2">
                  <AnimatePresence mode="popLayout">
                    {flips.map((loop, i) => (
                      <LoopCard key={`${loop.path.join('>')}-${loop.plan.start}-${loop.feePerTrade}`} loop={loop} rank={i} budget={budget} />
                    ))}
                  </AnimatePresence>
                </motion.div>
              ) : (
                <motion.div key="empty" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <EmptyState title="No whole profit within your budget">
                    {next ? (
                      <>
                        <p>The smallest profitable plan found uses {next.plan.start.toLocaleString()} {currencyName(next.path[0])} for an estimated gain of +{next.plan.profit.toLocaleString()}.</p>
                        <Button size="sm" className="mt-3" onClick={() => setBudgetText(String(next.plan.start))}>
                          Set budget to {next.plan.start.toLocaleString()}
                        </Button>
                      </>
                    ) : (
                      <>No route met the spread and volume settings after rounding each trade down. Try another starting currency or check the next snapshot.</>
                    )}
                  </EmptyState>
                </motion.div>
              )}
            </AnimatePresence>
          </LayoutGroup>
        )}
      </section>

      {(snap || loading) && (
        <Card delay={0.15} as="section">
          <CardTitle
            id="arb-gaps"
            aside={snap?.altSource ? `${snap.source} vs ${snap.altSource}` : undefined}
          >
            Cross-source price gaps
          </CardTitle>
          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : gaps.length ? (
            <>
              <p className="mb-4 text-sm text-nova-muted">
                These are reference prices in Exalted Orbs. Sources may sample different times, so a gap alone does not establish a profitable trade.
              </p>
              <GapsTable gaps={gaps} primary={snap?.source ?? 'exchange'} alt={snap?.altSource ?? 'second source'} />
            </>
          ) : (
            <EmptyState title="No meaningful gaps">
              {snap?.altExalts
                ? 'No price differences met the comparison filters.'
                : 'Two price sources are needed for a comparison.'}
            </EmptyState>
          )}
        </Card>
      )}
    </div>
  )
}
