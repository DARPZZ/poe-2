// Best flips cards and biggest movers list.
import { motion } from 'motion/react'
import { useState } from 'react'
import { biggestMovers, FLIP_FEE, formatPct, hourLabel, topFlips, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { Badge, EmptyState, Segmented } from '../ui'
import { Change, SectionHeading } from './bits'
import { BLOCK_SHORT, blockOfHour, dir, duration, flipAdvice, fmtPrice, untilHour } from './helpers'

const EASE = [0.22, 1, 0.36, 1] as const

/* ---------- best flips ---------- */

export function Flips({ trends, unit, now, onPick }: { trends: CurrencyTrend[]; unit: MarketUnit; now: Date; onPick: (id: string) => void }) {
  const best = topFlips(trends, 6)
  const watch = best.length
    ? []
    : trends
        .filter((t) => t.tradeable && t.flip.buyHour !== undefined && t.flip.expectedMarginPct > FLIP_FEE && t.flip.expectedMarginPct <= 0.3)
        .sort((a, b) => b.flip.expectedMarginPct - a.flip.expectedMarginPct)
        .slice(0, 3)
  const list = best.length ? best : watch
  const tentative = !best.length

  return (
    <section aria-labelledby="flips-h">
      <SectionHeading id="flips-h" aside={<span className="text-sm text-nova-muted">Your local time · margins before the ~2% spread</span>}>
        Best flips right now
      </SectionHeading>
      {tentative && (
        <p className="mb-4 text-nova-muted">
          No flip is reliable yet
          {watch.length ? ' — these show a day/night swing, but not on enough days to trust:' : '. Check back after a few more updates.'}
        </p>
      )}
      {list.length > 0 && (
        <motion.ul
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.07 } } }}
        >
          {list.map((t) => {
            const { buyHour, sellHour, buyBlock, sellBlock, confidence, expectedMarginPct, consistency } = t.flip
            const wait = buyHour !== undefined ? untilHour(now, buyHour) : undefined
            const inBuyBlock = buyBlock === blockOfHour(now.getHours())
            return (
              <motion.li
                key={t.id}
                variants={{ hidden: { opacity: 0, y: 16, scale: 0.98 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.45, ease: EASE } } }}
              >
                <motion.button
                  type="button"
                  onClick={() => onPick(t.id)}
                  whileHover={{ y: -4 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                  aria-label={`${t.name}: ${flipAdvice(t) ?? ''}, expected margin ${formatPct(expectedMarginPct)}, ${confidence} confidence${tentative ? ', not yet reliable' : ''}. Show details.`}
                  className={`group relative block h-full w-full overflow-hidden rounded-2xl border border-nova-line bg-nova-surface/70 p-5 text-left backdrop-blur-xl transition-[border-color,box-shadow] hover:border-nova-accent/60 hover:shadow-[0_18px_50px_-20px] hover:shadow-nova-accent/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nova-accent-2 ${tentative ? 'opacity-75' : ''}`}
                >
                  <span aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-nova-accent/20 opacity-0 blur-3xl transition-opacity duration-500 group-hover:opacity-100" />
                  <span className="relative flex items-start justify-between gap-3">
                    <span className="text-lg font-semibold leading-tight text-nova-text">{t.name}</span>
                    <span className="bg-gradient-to-r from-nova-gold to-amber-300 bg-clip-text font-nova-mono text-2xl font-semibold text-transparent">
                      {formatPct(expectedMarginPct)}
                    </span>
                  </span>
                  <span className="relative mt-1 block text-sm text-nova-text/90">{flipAdvice(t)}.</span>

                  <span className="relative mt-4 grid grid-cols-2 gap-2">
                    <span className="rounded-xl border border-nova-up/25 bg-nova-up/[0.07] px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-nova-up">Buy</span>
                      <span className="block font-nova-mono text-sm text-nova-text">{hourLabel(buyHour ?? 0)}</span>
                      <span className="block text-xs text-nova-muted">{buyBlock ? BLOCK_SHORT[buyBlock] : '–'}</span>
                    </span>
                    <span className="rounded-xl border border-nova-down/25 bg-nova-down/[0.07] px-3 py-2">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-nova-down">Sell</span>
                      <span className="block font-nova-mono text-sm text-nova-text">{hourLabel(sellHour ?? 0)}</span>
                      <span className="block text-xs text-nova-muted">{sellBlock ? BLOCK_SHORT[sellBlock] : '–'}</span>
                    </span>
                  </span>

                  <span className="relative mt-3 block text-xs text-nova-muted">now {fmtPrice(t.current, unit)}</span>
                  <span className="relative mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={confidence === 'high' ? 'up' : confidence === 'medium' ? 'gold' : 'neutral'}>{confidence} confidence</Badge>
                    {consistency !== undefined && (
                      <span className="text-nova-muted">
                        held {Math.round(consistency * 100)}% of {t.flip.pairedDays} days
                      </span>
                    )}
                  </span>
                  <span className="relative mt-3 flex items-center gap-2 text-sm font-medium text-nova-accent-2">
                    {inBuyBlock ? (
                      <>
                        <span className="relative flex h-2 w-2" aria-hidden>
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-nova-up opacity-75" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-nova-up" />
                        </span>
                        <span className="text-nova-up">Buy window is now</span>
                      </>
                    ) : wait !== undefined ? (
                      `Next buy window in ${duration(wait)}`
                    ) : null}
                  </span>
                </motion.button>
              </motion.li>
            )
          })}
        </motion.ul>
      )}
      {list.length === 0 && <EmptyState title="Nothing to flip yet">Patterns need a few days of updates.</EmptyState>}
    </section>
  )
}

/* ---------- movers ---------- */

export function Movers({ trends, unit, onPick }: { trends: CurrencyTrend[]; unit: MarketUnit; onPick: (id: string) => void }) {
  const [win, setWin] = useState<'24h' | '7d'>('24h')
  const movers = biggestMovers(trends, 10, win)
  const val = (t: CurrencyTrend) => (win === '24h' ? t.change24h : t.change7d) ?? 0
  const max = Math.max(0.0001, ...movers.map((t) => Math.abs(val(t))))

  return (
    <section aria-labelledby="movers-h">
      <SectionHeading
        id="movers-h"
        aside={
          <Segmented
            aria-label="Mover window"
            value={win}
            onChange={setWin}
            options={[
              { value: '24h', label: '24 hours' },
              { value: '7d', label: '7 days' },
            ]}
          />
        }
      >
        Biggest movers
      </SectionHeading>
      {movers.length === 0 ? (
        <EmptyState title="No movers yet">Not enough history for a {win === '24h' ? '24-hour' : '7-day'} comparison yet.</EmptyState>
      ) : (
        <ol className="grid gap-x-6 gap-y-1 rounded-2xl border border-nova-line bg-nova-surface/60 p-2 backdrop-blur-xl sm:grid-cols-2 sm:p-3">
          {movers.map((t, i) => {
            const v = val(t)
            const d = dir(v)
            const w = (Math.abs(v) / max) * 100
            return (
              <motion.li
                key={`${win}-${t.id}`}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.035, duration: 0.3 }}
              >
                <button
                  type="button"
                  onClick={() => onPick(t.id)}
                  className="group relative flex w-full items-center gap-3 overflow-hidden rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-nova-surface-2/70 focus-visible:outline-2 focus-visible:outline-nova-accent-2"
                >
                  <motion.span
                    aria-hidden
                    className={`absolute inset-y-1 left-1 rounded-lg ${d === 'up' ? 'bg-nova-up/12' : d === 'down' ? 'bg-nova-down/12' : 'bg-nova-surface-2'}`}
                    initial={{ width: 0 }}
                    animate={{ width: `calc(${w}% - 0.5rem)` }}
                    transition={{ duration: 0.7, delay: 0.1 + i * 0.04, ease: EASE }}
                  />
                  <span className="relative w-5 font-nova-mono text-xs text-nova-muted">{i + 1}</span>
                  <span className="relative min-w-0 flex-1 truncate text-nova-text">{t.name}</span>
                  <span className="relative hidden font-nova-mono text-xs text-nova-muted min-[400px]:inline">{fmtPrice(t.current, unit)}</span>
                  <span className="relative w-20 text-right">
                    <Change value={v} label={win} />
                  </span>
                </button>
              </motion.li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
