import { Moon, Sun, Sunrise, Sunset } from 'lucide-react'
import { formatPct, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { CurrencyIcon } from '../CurrencyIcon'
import { Change, Num, Tag } from '../ui'
import { cx } from '../styles'
import { BLOCK_SHORT, FIRM_DAYS, ago, blockOfHour, fmtNum, patternSentence, planAmount, trimNum, unitShort } from './helpers'
import { PriceChart } from './PriceChart'
import { PlanDetails } from './Plans'

export function DetailBody({ t, unit, now, headingId }: { t: CurrencyTrend; unit: MarketUnit; now: Date; headingId: string }) {
  const symbol = unitShort(unit)
  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-3">
          <CurrencyIcon id={t.id} size={44} />
          <div className="min-w-0 flex-1">
            <h3 id={headingId} className="text-lg font-semibold leading-snug tracking-tight text-t-text">{t.name}</h3>
            <p className="mt-0.5 text-xs text-t-muted">Priced {ago(t.ageHours)}</p>
          </div>
          <Tag tone={t.trend === 'rising' ? 'up' : t.trend === 'falling' ? 'down' : 'neutral'}>
            <span className="capitalize">{t.trend}</span>
          </Tag>
        </div>

        <div className="mt-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-[28px] font-semibold leading-none tracking-tight text-t-text">
            <Num key={`${t.id}-${unit}`} value={t.current} format={t.flip.plan ? planAmount : fmtNum} />
            <span className="ml-1.5 text-base font-normal text-t-muted">{symbol}</span>
          </span>
          <span className="text-[13px] text-t-muted">24h <Change value={t.change24h} /></span>
          <span className="text-[13px] text-t-muted">7d <Change value={t.change7d} /></span>
          {t.changeLast && (
            <span className="text-[13px] text-t-muted">
              Last {trimNum(t.changeLast.hours, 1)}h <Change value={t.changeLast.change} />
            </span>
          )}
        </div>
        {!t.tradeable && (
          <p className="mt-3 rounded-lg bg-t-warn/10 px-3 py-2 text-[13px] text-t-warn" role="note">{t.untradeableReason}</p>
        )}
      </div>

      {t.flip.plan && <PlanDetails t={t} plan={t.flip.plan} now={now} />}
      <PriceChart key={`${t.id}-${unit}`} t={t} unit={unit} />

      <dl className="grid grid-cols-2 gap-3 border-y border-t-rule-soft py-4 sm:grid-cols-4">
        {[
          ['7d low', t.min7d !== undefined ? `${fmtNum(t.min7d)} ${symbol}` : '—'],
          ['7d high', t.max7d !== undefined ? `${fmtNum(t.max7d)} ${symbol}` : '—'],
          ['Typical move', t.volatility !== undefined ? `±${formatPct(t.volatility).replace(/^[+-]/, '')}` : '—'],
          ['Samples', t.points.toLocaleString()],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-t-muted">{label}</dt>
            <dd className="t-mono mt-1 text-[13px] font-medium text-t-text">{value}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-1">
          <h4 className="text-sm font-semibold">Time of day</h4>
          <span className="text-xs text-t-muted">vs. daily average · local time</span>
        </div>
        <TimeOfDay t={t} now={now} />
        <p className="mt-3 text-[13px] leading-relaxed text-t-muted">{patternSentence(t)}</p>
        {t.dataDays < FIRM_DAYS && (
          <p className="mt-1 text-xs text-t-warn" role="note">
            Only {trimNum(t.dataDays, 1)} {t.dataDays === 1 ? 'day' : 'days'} of observations. Patterns require at least {FIRM_DAYS} days.
          </p>
        )}
      </div>
    </div>
  )
}

const BLOCK_ICONS = { night: Moon, morning: Sunrise, afternoon: Sun, evening: Sunset }

/** Four time blocks with diverging bars on a shared scale around the daily average. */
function TimeOfDay({ t, now }: { t: CurrencyTrend; now: Date }) {
  const maxAbs = Math.max(0.005, ...t.timeBlocks.map((b) => Math.abs(b.avgDeviation)))
  const nowBlock = blockOfHour(now.getHours())
  return (
    <ul className="space-y-1.5 text-[13px]">
      {t.timeBlocks.map((b) => {
        const Icon = BLOCK_ICONS[b.key]
        const isBuy = t.flip.buyBlock === b.key
        const isSell = t.flip.sellBlock === b.key && !isBuy
        const isNow = b.key === nowBlock
        const w = Math.abs(b.avgDeviation) / maxAbs * 50
        const pos = b.avgDeviation >= 0
        return (
          <li key={b.key} className="grid grid-cols-[7rem_1fr_3.5rem_2.75rem] items-center gap-1.5 sm:gap-2">
            <div className="flex items-center gap-2">
              <Icon size={15} aria-hidden className={isNow ? 'text-t-accent' : 'text-t-faint'} />
              <div>
                <span className={cx('flex items-center gap-1.5 font-medium', isNow && 'text-t-accent')}>
                  {BLOCK_SHORT[b.key]}
                  {isNow && <span className="size-1.5 rounded-full bg-t-accent" title="Now"><span className="sr-only">Now</span></span>}
                </span>
                <span className="block text-xs text-t-faint">
                  {String(b.startHour).padStart(2, '0')}–{String(b.endHour).padStart(2, '0')} · {b.samples} {b.samples === 1 ? 'point' : 'points'}
                </span>
              </div>
            </div>
            <div aria-hidden className="relative h-1.5 rounded-full bg-t-row">
              <div className="absolute -inset-y-1 left-1/2 w-px bg-t-muted/50" />
              {b.samples > 0 && (
                <div
                  className={cx('absolute inset-y-0 rounded-full', pos ? 'left-1/2 bg-t-up' : 'right-1/2 bg-t-down')}
                  style={{ width: `${w}%` }}
                />
              )}
            </div>
            <span className={cx('t-mono text-right', !b.samples || !b.avgDeviation ? 'text-t-faint' : pos ? 'text-t-up' : 'text-t-down')}>
              {b.samples ? formatPct(b.avgDeviation) : '—'}
            </span>
            <span className="text-right">
              {isBuy && <Tag tone="up">{t.flip.worthIt ? 'Buy' : 'Low'}</Tag>}
              {isSell && <Tag tone="down">{t.flip.worthIt ? 'Sell' : 'High'}</Tag>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
