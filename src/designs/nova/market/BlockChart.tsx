// The four time-of-day blocks vs the daily average, with BUY/SELL markers. Bars grow in from the zero line.
import { motion } from 'motion/react'
import { blockLabel, formatPct, type CurrencyTrend } from '../../../lib/market'
import { BLOCK_SHORT, blockOfHour } from './helpers'

const HALF = 64 // px for the largest bar, above or below the zero line

export function BlockChart({ t, now }: { t: CurrencyTrend; now: Date }) {
  const blocks = t.timeBlocks
  const hasData = blocks.some((b) => b.samples > 0)
  const maxAbs = Math.max(0.005, ...blocks.map((b) => Math.abs(b.avgDeviation)))
  const nowBlock = blockOfHour(now.getHours())

  return (
    <div
      role="img"
      aria-label={
        hasData
          ? `Average price by time of day versus the daily average: ${blocks
              .map((b) => {
                const tag = t.flip.buyBlock === b.key ? ' (buy)' : t.flip.sellBlock === b.key ? ' (sell)' : ''
                return `${blockLabel(b.key)} ${b.samples ? formatPct(b.avgDeviation) : 'no data'}${tag}`
              })
              .join(', ')}.`
          : 'No time-of-day data yet.'
      }
      className="mt-3 grid grid-cols-4 gap-2"
    >
      {blocks.map((b, i) => {
        const isBuy = t.flip.buyBlock === b.key
        const isSell = t.flip.sellBlock === b.key && !isBuy
        const h = b.samples ? Math.max(2, (Math.abs(b.avgDeviation) / maxAbs) * HALF) : 0
        const up = b.avgDeviation >= 0
        const isNow = b.key === nowBlock
        const barCls = isBuy
          ? 'from-nova-up/90 to-nova-up/40'
          : isSell
            ? 'from-nova-down/90 to-nova-down/40'
            : 'from-nova-muted/60 to-nova-muted/20'
        return (
          <div
            key={b.key}
            aria-hidden
            className={`relative flex flex-col items-center rounded-xl px-1 pb-2 pt-1 ${isNow ? 'bg-nova-gold/[0.07] ring-1 ring-nova-gold/25' : ''}`}
          >
            <div className="relative w-full" style={{ height: HALF * 2 + 36 }}>
              <div className="absolute inset-x-1 top-1/2 h-px bg-nova-line" />
              {b.samples > 0 ? (
                <>
                  <motion.div
                    key={`${t.id}-${t.unit}-${b.key}`}
                    className={`absolute left-1/2 w-1/2 max-w-12 rounded-md ${up ? 'bg-gradient-to-t' : 'bg-gradient-to-b'} ${barCls}`}
                    style={{ height: h, x: '-50%', originY: up ? 1 : 0, ...(up ? { bottom: '50%' } : { top: '50%' }) }}
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.6, delay: 0.1 + i * 0.08, ease: [0.22, 1, 0.36, 1] }}
                  />
                  <motion.span
                    className="absolute left-1/2 -translate-x-1/2 font-nova-mono text-xs text-nova-text"
                    style={up ? { bottom: `calc(50% + ${h + 4}px)` } : { top: `calc(50% + ${h + 4}px)` }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.5 + i * 0.08 }}
                  >
                    {formatPct(b.avgDeviation)}
                  </motion.span>
                </>
              ) : (
                <span className="absolute inset-x-0 top-1/2 -translate-y-6 text-center text-xs text-nova-muted">no data</span>
              )}
            </div>
            <span className="text-sm font-medium text-nova-text">
              {BLOCK_SHORT[b.key]}
            </span>
            <span className="font-nova-mono text-[11px] text-nova-muted">
              {String(b.startHour).padStart(2, '0')}–{String(b.endHour).padStart(2, '0')}
            </span>
            <span className="mt-1 flex min-h-5 flex-wrap justify-center gap-1">
              {isBuy && <span className="rounded-full bg-nova-up/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-nova-up">BUY</span>}
              {isSell && <span className="rounded-full bg-nova-down/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-nova-down">SELL</span>}
              {isNow && <span className="rounded-full bg-nova-gold/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-nova-gold">NOW</span>}
            </span>
          </div>
        )
      })}
    </div>
  )
}
