// Nova Market page: divine rate, update clock, best day/night flips, movers, full table and detail panel.
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  analyzeCurrency,
  analyzeMarket,
  FLIP_FEE,
  formatPct,
  loadPriceHistory,
  topFlips,
  type CurrencyTrend,
  type MarketUnit,
  type PriceHistory,
} from '../../lib/market'
import { AnimatedNumber, Card, EmptyState, PageHeader, Segmented, Skeleton } from './ui'
import { Change, useMediaQuery } from './market/bits'
import { DetailBody } from './market/Detail'
import { FIRM_DAYS, HOUR, ago, duration, localTime, nextUpdate, trimNum } from './market/helpers'
import { Flips, Movers } from './market/Sections'
import { CurrencyTable } from './market/Table'

type Status = 'loading' | 'ready' | 'missing'
const EASE = [0.22, 1, 0.36, 1] as const

export default function Market() {
  const [history, setHistory] = useState<PriceHistory>()
  const [status, setStatus] = useState<Status>('loading')
  const [unit, setUnit] = useState<MarketUnit>('exalt')
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState<string>()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const desktop = useMediaQuery('(min-width: 1024px)')

  useEffect(() => {
    let live = true
    loadPriceHistory().then((h) => {
      if (!live) return
      setHistory(h)
      setStatus(h && h.points.length ? 'ready' : 'missing')
    })
    const tick = window.setInterval(() => setNow(new Date()), 30_000)
    return () => {
      live = false
      window.clearInterval(tick)
    }
  }, [])

  // Re-run the analysis at most every 10 minutes; the clock above ticks more often.
  const analysisSlot = Math.floor(now.getTime() / (10 * 60_000))
  const trends = useMemo(
    () => analyzeMarket(history, { unit, now: new Date(analysisSlot * 10 * 60_000) }),
    [history, unit, analysisSlot],
  )
  const divine = useMemo(() => (history ? analyzeCurrency(history, 'divine-orb', { unit: 'exalt' }) : undefined), [history])
  const flipCount = useMemo(() => topFlips(trends, 999).length, [trends])

  const selectedTrend =
    trends.find((t) => t.id === selected) ??
    trends.find((t) => t.id === 'divine-orb') ??
    trends.find((t) => t.id === 'chaos-orb') ??
    trends[0]
  const dataDays = divine?.dataDays ?? Math.max(0, ...trends.map((t) => t.dataDays))
  const updates = history?.points.length ?? 0
  const lastPoint = history?.points.at(-1)
  const updatedAt = history?.updatedAt ? new Date(history.updatedAt) : lastPoint ? new Date(lastPoint.t) : undefined
  const next = nextUpdate(now)

  const closeDrawer = useCallback(() => setDrawerOpen(false), [])
  const pick = (id: string) => {
    setSelected(id)
    if (!desktop) setDrawerOpen(true)
  }

  return (
    <div className="space-y-10">
      <PageHeader
        title="Currency market"
        subtitle={
          <>
            What is rising, what is falling, and which hours are cheapest to buy and priciest to sell
            {history?.league ? <> · <span className="text-nova-text">{history.league}</span></> : null}.
          </>
        }
        actions={
          <Segmented
            aria-label="Show prices in"
            value={unit}
            onChange={setUnit}
            options={[
              { value: 'exalt', label: 'Exalts' },
              { value: 'divine', label: 'Divines' },
            ]}
          />
        }
      />

      <Kpis divine={divine} updatedAt={updatedAt} now={now} next={next} tracked={trends.length} flips={flipCount} ready={status === 'ready'} />

      {status === 'loading' && (
        <div className="space-y-4" role="status" aria-label="Loading price history">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
          <Skeleton className="h-72" />
        </div>
      )}

      {status === 'missing' && (
        <div role="status">
          <EmptyState title="No price history yet">
            The site records currency prices every 6 hours. Once a few updates are in, this page shows what is rising or falling and which
            times of day are cheapest to buy and priciest to sell. Next update at <strong className="text-nova-text">{localTime(next)}</strong>{' '}
            (in {duration(next.getTime() - now.getTime())}).
          </EmptyState>
        </div>
      )}

      {status === 'ready' && (
        <>
          {dataDays < FIRM_DAYS && (
            <motion.p
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-amber-400/30 bg-amber-400/[0.05] px-4 py-3 text-sm text-nova-muted"
              role="note"
            >
              <strong className="text-amber-300">Early data:</strong> only {trimNum(dataDays, 1)} day{dataDays === 1 ? '' : 's'} of data ({updates} update
              {updates === 1 ? '' : 's'}). Day/night patterns firm up after ~{FIRM_DAYS} days (12 updates), so treat flip tips as guesses until then.
            </motion.p>
          )}

          <Flips trends={trends} unit={unit} now={now} onPick={pick} />
          <Movers trends={trends} unit={unit} onPick={pick} />

          <section aria-label="All currency" className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
            <CurrencyTable trends={trends} unit={unit} selectedId={selectedTrend?.id} onPick={pick} />
            {desktop && selectedTrend && (
              <div className="lg:sticky lg:top-24">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.section
                    key={selectedTrend.id}
                    aria-labelledby="detail-h"
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.35, ease: EASE }}
                    className="rounded-2xl border border-nova-line bg-nova-surface/70 p-5 shadow-[0_30px_80px_-40px] shadow-nova-accent/40 backdrop-blur-xl"
                  >
                    <DetailBody t={selectedTrend} unit={unit} now={now} headingId="detail-h" />
                  </motion.section>
                </AnimatePresence>
              </div>
            )}
          </section>

          {!desktop && (
            <Drawer open={drawerOpen && !!selectedTrend} onClose={closeDrawer} labelledBy="detail-drawer-h">
              {selectedTrend && <DetailBody t={selectedTrend} unit={unit} now={now} headingId="detail-drawer-h" />}
            </Drawer>
          )}
        </>
      )}

      <p className="text-center text-sm text-nova-muted">
        Prices from poe.ninja, sampled every 6 hours. Patterns are averages, not promises — the trade spread eats about{' '}
        {formatPct(FLIP_FEE, 0).replace('+', '')} of every flip.
      </p>
    </div>
  )
}

/* ---------- KPI tiles ---------- */

function Kpis({
  divine,
  updatedAt,
  now,
  next,
  tracked,
  flips,
  ready,
}: {
  divine?: CurrencyTrend
  updatedAt?: Date
  now: Date
  next: Date
  tracked: number
  flips: number
  ready: boolean
}) {
  const untilNext = next.getTime() - now.getTime()
  const progress = 1 - Math.min(1, Math.max(0, untilNext / (6 * HOUR)))
  return (
    <section aria-label="Market summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Card as="div" glow delay={0} className="relative overflow-hidden sm:col-span-2 xl:col-span-1">
        <span aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-nova-gold/20 blur-3xl" />
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">1 Divine Orb =</p>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-nova-mono text-4xl font-semibold text-nova-gold sm:text-5xl">
            {divine?.current !== undefined ? (
              <AnimatedNumber value={divine.current} format={(n) => trimNum(n, divine.current! >= 100 ? 0 : 1)} />
            ) : (
              '–'
            )}
          </span>
          <span className="text-lg text-nova-text">Exalted</span>
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-nova-muted">
          <span>
            24h <Change value={divine?.change24h} label="24h" />
          </span>
          {divine?.changeLast && (
            <span>
              last update ({trimNum(divine.changeLast.hours, 0)}h) <Change value={divine.changeLast.change} label="last update" />
            </span>
          )}
        </p>
      </Card>

      <Card as="div" delay={0.06}>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">Last update</p>
        <p className="mt-2 font-nova-mono text-3xl font-semibold text-nova-text">{updatedAt ? localTime(updatedAt) : '–'}</p>
        <p className="mt-2 text-sm text-nova-muted">{updatedAt ? ago((now.getTime() - updatedAt.getTime()) / HOUR) : 'no data yet'}</p>
      </Card>

      <Card as="div" delay={0.12}>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">Next update</p>
        <p className="mt-2 font-nova-mono text-3xl font-semibold text-nova-text">{localTime(next)}</p>
        <p className="mt-2 text-sm text-nova-muted">in {duration(untilNext)} · every 6 hours</p>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-nova-surface-2"
          role="progressbar"
          aria-label="Time until next price update"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-nova-accent to-nova-accent-2"
            initial={{ width: 0 }}
            animate={{ width: `${progress * 100}%` }}
            transition={{ duration: 1, ease: EASE }}
          />
        </div>
      </Card>

      <Card as="div" delay={0.18}>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">Reliable flips</p>
        <p className="mt-2 font-nova-mono text-3xl font-semibold text-nova-text">
          {ready ? <AnimatedNumber value={flips} /> : '–'}
        </p>
        <p className="mt-2 text-sm text-nova-muted">{ready ? <>of <AnimatedNumber value={tracked} /> currencies tracked</> : 'loading…'}</p>
      </Card>
    </section>
  )
}

/* ---------- mobile drawer ---------- */

function Drawer({ open, onClose, labelledBy, children }: { open: boolean; onClose: () => void; labelledBy: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const prevFocus = document.activeElement as HTMLElement | null
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeBtn.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0]
        const last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
      prevFocus?.focus?.()
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            aria-hidden
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-3xl border-t border-nova-line bg-nova-surface px-4 pb-8 pt-3 shadow-2xl sm:px-6"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 40 }}
          >
            <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-center justify-between bg-nova-surface/95 px-4 pb-2 pt-1 backdrop-blur sm:-mx-6 sm:px-6">
              <span aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-nova-line" />
              <button
                ref={closeBtn}
                type="button"
                onClick={onClose}
                aria-label="Close details"
                className="absolute right-3 top-0 rounded-full p-2 text-nova-muted transition-colors hover:bg-nova-surface-2 hover:text-nova-text focus-visible:outline-2 focus-visible:outline-nova-accent-2"
              >
                <span aria-hidden>✕</span>
              </button>
            </div>
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
