import { ArrowRight, ArrowRightLeft, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { biggestMovers, FLIP_FEE, formatPct, hourLabel, topFlips, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { CurrencyIcon } from '../CurrencyIcon'
import { Change, Panel, Tag, Toggle } from '../ui'
import { cx } from '../styles'
import { BLOCK_SHORT, blockOfHour, dir, duration, flipAdvice, fmtPrice, untilHour } from './helpers'

interface ListProps {
  trends: CurrencyTrend[]
  unit: MarketUnit
  onPick: (trend: CurrencyTrend) => void
}

export function Flips({ trends, unit, now, onPick }: ListProps & { now: Date }) {
  const best = topFlips(trends, trends.length)
  const tentative = !best.length
  const list = tentative
    ? trends
        .filter((t) => t.tradeable && t.flip.buyHour !== undefined && t.flip.expectedMarginPct > FLIP_FEE && t.flip.expectedMarginPct <= 0.3)
        .sort((a, b) => b.flip.expectedMarginPct - a.flip.expectedMarginPct)
        .slice(0, 3)
    : best.slice(0, 6)

  return (
    <Panel
      id="mk-flips"
      dense
      title={<span id="flips-h" className="flex items-center gap-2"><ArrowRightLeft size={17} aria-hidden className="text-t-accent" />Flip windows</span>}
      actions={<span className="text-[13px] text-t-muted">{best.length} of {trends.length} meet the filters</span>}
    >
      <div className="px-4 py-3 text-[13px] leading-relaxed text-t-muted sm:px-5">
        {tentative
          ? list.length
            ? 'These price swings have low confidence. More days of data are needed to confirm a pattern.'
            : 'No consistent trading windows yet. Check back after a few more updates.'
          : 'Buy and sell times reflect past prices. Margins are shown before the spread.'}
      </div>
      {list.length > 0 && (
        <ul aria-labelledby="flips-h">
          {list.map((t) => {
            const { buyHour, sellHour, buyBlock, sellBlock, confidence, expectedMarginPct, consistency, pairedDays } = t.flip
            const wait = buyHour !== undefined ? untilHour(now, buyHour) : undefined
            const inBuyBlock = buyBlock === blockOfHour(now.getHours())
            return (
              <li key={t.id} className="border-t border-t-rule-soft">
                <button
                  type="button"
                  onClick={() => onPick(t)}
                  aria-label={`${t.name}. ${flipAdvice(t) ?? ''}. Gross margin ${formatPct(expectedMarginPct)}, ${confidence} confidence. Show details.`}
                  className="block w-full space-y-2 px-4 py-4 text-left text-[13px] transition-colors hover:bg-t-row sm:px-5"
                >
                  <span className="flex items-center gap-2">
                    <CurrencyIcon id={t.id} size={26} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.name}</span>
                    <span className="t-mono text-t-muted">{fmtPrice(t.current, unit)}</span>
                    <span className={cx('t-mono ml-1 font-semibold', tentative ? 'text-t-warn' : 'text-t-up')}>{formatPct(expectedMarginPct)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>Buy {hourLabel(buyHour ?? 0)} <span className="text-t-muted">{buyBlock && BLOCK_SHORT[buyBlock]}</span></span>
                    <ArrowRight size={14} aria-hidden className="text-t-faint" />
                    <span>Sell {hourLabel(sellHour ?? 0)} <span className="text-t-muted">{sellBlock && BLOCK_SHORT[sellBlock]}</span></span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-t-muted">
                    <Tag tone={confidence === 'high' ? 'up' : confidence === 'medium' ? 'accent' : 'neutral'}>{confidence} confidence</Tag>
                    {consistency !== undefined && <span>Held {Math.round(consistency * 100)}% of {pairedDays} days</span>}
                    <span className="sm:ml-auto">
                      {inBuyBlock ? <span className="text-t-accent">In buy window</span> : wait !== undefined && `Next buy in ${duration(wait)}`}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

export function Movers({ trends, unit, onPick }: ListProps) {
  const [win, setWin] = useState<'24h' | '7d'>('24h')
  const movers = biggestMovers(trends, 10, win)
  const val = (t: CurrencyTrend) => (win === '24h' ? t.change24h : t.change7d) ?? 0
  const max = Math.max(0.0001, ...movers.map((t) => Math.abs(val(t))))

  return (
    <Panel
      id="mk-movers"
      dense
      title={<span id="movers-h" className="flex items-center gap-2"><TrendingUp size={18} aria-hidden className="text-t-accent" />Biggest movers</span>}
      actions={
        <Toggle
          aria-label="Mover window"
          value={win}
          onChange={setWin}
          options={[
            { value: '24h', label: '24h' },
            { value: '7d', label: '7d' },
          ]}
        />
      }
    >
      {movers.length === 0 ? (
        <p className="p-5 text-sm text-t-muted">More history is needed for a {win === '24h' ? '24-hour' : '7-day'} comparison.</p>
      ) : (
        <ol className="divide-y divide-t-rule-soft" aria-labelledby="movers-h">
          {movers.map((t, i) => {
            const v = val(t)
            const d = dir(v)
            return (
              <li key={t.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-3 text-left text-[13px] transition-colors hover:bg-t-row sm:gap-3 sm:px-5 sm:text-sm"
                  onClick={() => onPick(t)}
                  title={t.name}
                >
                  <span className="t-mono hidden w-4 text-t-faint sm:block">{i + 1}</span>
                  <CurrencyIcon id={t.id} size={26} />
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                  <span className="t-mono text-t-muted">{fmtPrice(t.current, unit)}</span>
                  <span className="relative w-[4.75rem] text-right sm:w-24">
                    <span className="absolute inset-y-0 right-0 hidden w-full rounded sm:block" aria-hidden>
                      <span
                        className={cx('absolute inset-y-0 right-0 rounded', d === 'up' ? 'bg-t-up/10' : d === 'down' ? 'bg-t-down/10' : 'bg-t-row')}
                        style={{ width: `${(Math.abs(v) / max) * 100}%` }}
                      />
                    </span>
                    <Change value={v} className="relative font-medium" />
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}
