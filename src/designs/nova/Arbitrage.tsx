// Arbitrage page: currency-exchange trade loops that end with more than they start, plus cross-source price gaps.
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useDeferredValue, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Badge, Card, CardTitle, EmptyState, PageHeader, Segmented, Skeleton } from './ui'
import { crossSourceGaps, findLoops, loadExchangeSnapshot } from '../../lib/arbitrage'
import { loadPrices, type PriceSnapshot } from '../../lib/prices'
import type { ExchangeSnapshot } from '../../lib/exchange-types'
import { LoopCard } from './arbitrage/LoopCard'
import { GapsTable } from './arbitrage/GapsTable'

type StartKey = 'divine' | 'exalted' | 'chaos' | 'any'
type LenKey = '3' | '4'

const START_IDS: Record<Exclude<StartKey, 'any'>, string> = {
  divine: 'divine-orb',
  exalted: 'exalted-orb',
  chaos: 'chaos-orb',
}
const VOLUME_STEPS = [0, 10, 50, 100, 500, 1000, 5000]
const REFRESH_HOURS = 6

type State =
  | { status: 'loading' }
  | { status: 'missing'; prices?: PriceSnapshot }
  | { status: 'error'; message: string }
  | { status: 'ready'; snap: ExchangeSnapshot; prices?: PriceSnapshot }

function timeAgo(iso?: string): string {
  if (!iso) return 'at an unknown time'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'at an unknown time'
  const mins = Math.max(0, Math.round((Date.now() - t) / 60_000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

function nextRefresh(iso?: string): string {
  const t = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(t)) return `every ${REFRESH_HOURS} hours`
  const due = t + REFRESH_HOURS * 3_600_000 - Date.now()
  if (due <= 0) return `any moment now (data refreshes every ${REFRESH_HOURS} hours)`
  const h = Math.floor(due / 3_600_000)
  const m = Math.round((due % 3_600_000) / 60_000)
  return `in about ${h ? `${h} h ` : ''}${m} min (every ${REFRESH_HOURS} hours)`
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
  const [state, setState] = useState<State>({ status: 'loading' })
  const [start, setStart] = useState<StartKey>('divine')
  const [len, setLen] = useState<LenKey>('4')
  const [feePct, setFeePct] = useState(2)
  const [volIdx, setVolIdx] = useState(4) // 500: thin markets give noise rates
  const [showSuspicious, setShowSuspicious] = useState(false)
  const feeId = useId()
  const volId = useId()

  useEffect(() => {
    let alive = true
    Promise.all([loadExchangeSnapshot(), loadPrices().catch(() => undefined)])
      .then(([snap, prices]) => {
        if (!alive) return
        setState(snap && snap.pairs?.length ? { status: 'ready', snap, prices } : { status: 'missing', prices })
      })
      .catch((e: unknown) => alive && setState({ status: 'error', message: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
  }, [])

  const snap = state.status === 'ready' ? state.snap : undefined
  const prices = state.status === 'ready' || state.status === 'missing' ? state.prices : undefined
  const minVolume = useDeferredValue(VOLUME_STEPS[volIdx])
  const deferredFee = useDeferredValue(feePct)

  // "Any": the big three plus the most traded currencies (search is time-capped in findLoops).
  const anyStarts = useMemo(() => {
    if (!snap) return []
    const vol = new Map<string, number>()
    for (const p of snap.pairs) vol.set(p.from, (vol.get(p.from) ?? 0) + (p.volume ?? 0))
    const liquid = [...vol.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
    return [...new Set([...Object.values(START_IDS), ...liquid])].slice(0, 15)
  }, [snap])

  const loops = useMemo(() => {
    if (!snap) return []
    return findLoops(snap, {
      maxLength: len === '3' ? 3 : 4,
      feePerTrade: deferredFee / 100,
      minVolume: minVolume || undefined,
      start: start === 'any' ? anyStarts : [START_IDS[start]],
      limit: 24,
      includeSuspicious: showSuspicious,
    })
  }, [snap, len, deferredFee, minVolume, start, showSuspicious, anyStarts])

  const gaps = useMemo(() => {
    if (!snap || !prices || prices.isFallback || !snap.altExalts) return []
    return crossSourceGaps(prices, snap)
  }, [snap, prices])

  const subtitle =
    state.status === 'ready' ? (
      <>
        Opportunities vanish fast. Rates are snapshots from <span className="text-nova-text">{state.snap.source}</span>
        {state.snap.league ? ` (${state.snap.league})` : ''}, updated <span className="text-nova-text">{timeAgo(state.snap.updatedAt)}</span>. Always check the
        in-game currency exchange before trading.
      </>
    ) : (
      <>Trade loops on the currency exchange that end with more than you started. Opportunities vanish fast; always check the in-game exchange before trading.</>
    )

  return (
    <div className="space-y-8">
      <PageHeader
        title="Arbitrage"
        subtitle={subtitle}
        actions={
          snap ? (
            <Badge tone="accent">
              <span className="relative mr-0.5 flex h-2 w-2" aria-hidden>
                <span className="absolute inline-flex h-full w-full rounded-full bg-nova-accent opacity-60 motion-safe:animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-nova-accent" />
              </span>
              {snap.pairs.length} pairs · next update {nextRefresh(snap.updatedAt).replace(/ \(.*\)$/, '')}
            </Badge>
          ) : undefined
        }
      />

      <Card delay={0.05}>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-[auto_auto_minmax(10rem,1fr)_minmax(10rem,1fr)_auto] lg:items-start">
          <Field label="Start with">
            <Segmented<StartKey>
              aria-label="Start currency"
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
          <Field label="Max trades">
            <Segmented<LenKey>
              aria-label="Maximum loop length"
              value={len}
              onChange={setLen}
              options={[
                { value: '3', label: '3' },
                { value: '4', label: '4' },
              ]}
            />
          </Field>
          <Field label="Spread + fee per trade" htmlFor={feeId} hint={<span className="font-nova-mono text-nova-text">{feePct.toFixed(1)}%</span>}>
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
      </Card>

      <Card as="div" className="border-nova-warn/40">
        <p className="text-sm text-nova-muted">
          <span className="font-semibold text-nova-warn">Read this first: </span>
          the exchange reports one average rate per market, mixing buys and sells, so the real buy/sell spread is hidden.
          A loop that looks like +5% here is often just that spread, and you lose it when you actually trade. The
          default 2% per trade is a rough allowance for it. Treat loops as leads: check every rate on the in-game
          exchange before you trade, and start small.
        </p>
      </Card>

      <section aria-labelledby="arb-loops" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="arb-loops" className="text-lg font-semibold tracking-tight text-nova-text">Trade loops</h2>
          {snap && (
            <p className="text-sm text-nova-muted" aria-live="polite">
              {loops.length ? `${loops.length} profitable loop${loops.length === 1 ? '' : 's'}, best first` : 'nothing profitable with these settings'}
            </p>
          )}
        </div>

        {state.status === 'loading' && <LoadingView />}

        {state.status === 'missing' && (
          <EmptyState title="No exchange data yet">
            The exchange-rate file (<code className="font-nova-mono">exchange-pairs.json</code>) has not been published yet. It is generated together
            with prices every {REFRESH_HOURS} hours; check back after the next update.
          </EmptyState>
        )}

        {state.status === 'error' && (
          <div role="alert" className="rounded-2xl border border-nova-down/40 bg-nova-down/10 p-6 text-sm text-nova-text">
            <p className="font-medium">Could not load exchange data.</p>
            <p className="mt-1 text-nova-muted">{state.message}</p>
          </div>
        )}

        {snap && (
          <LayoutGroup>
            <AnimatePresence mode="popLayout" initial>
              {loops.length > 0 ? (
                <motion.div key="grid" layout className="grid gap-4 lg:grid-cols-2">
                  <AnimatePresence mode="popLayout">
                    {loops.map((loop, i) => (
                      <LoopCard key={loop.path.join('>')} loop={loop} rank={i} />
                    ))}
                  </AnimatePresence>
                </motion.div>
              ) : (
                <motion.div key="empty" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <EmptyState title="No profitable loops right now">
                    That is normal: the market is efficient most of the time and traders close gaps quickly. Try a lower fee, a lower minimum volume,
                    another start currency or 4-trade loops. Rates refresh {nextRefresh(snap.updatedAt)}.
                  </EmptyState>
                </motion.div>
              )}
            </AnimatePresence>
          </LayoutGroup>
        )}
      </section>

      {(snap || state.status === 'loading') && (
        <Card delay={0.15} as="section">
          <CardTitle
            id="arb-gaps"
            aside={snap?.altSource && prices ? `${prices.source} vs ${snap.altSource}` : undefined}
          >
            Cross-source price gaps
          </CardTitle>
          {state.status === 'loading' ? (
            <div className="space-y-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : gaps.length ? (
            <>
              <p className="mb-4 text-sm text-nova-muted">
                The same currency valued differently by two price sources. Buy where it is cheaper; a gap usually means one source is stale, so
                confirm in-game.
              </p>
              <GapsTable gaps={gaps} primary={snap?.source ?? 'exchange'} alt={snap?.altSource ?? 'second source'} divineInExalts={prices?.divineInExalts} />
            </>
          ) : (
            <EmptyState title="No meaningful gaps">
              {snap?.altExalts
                ? 'Both sources agree closely on every currency right now.'
                : 'Only one price source is available in this snapshot, so there is nothing to compare.'}
            </EmptyState>
          )}
        </Card>
      )}
    </div>
  )
}
