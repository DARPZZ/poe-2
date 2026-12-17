// Detail panel for one currency: price, changes, chart, time-of-day bars, stats.
import { formatPct, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { AnimatedNumber, Badge } from '../ui'
import { BlockChart } from './BlockChart'
import { Change, TrendTag } from './bits'
import { FIRM_DAYS, ago, fmtNum, patternSentence, trimNum, unitShort } from './helpers'
import { PriceChart } from './PriceChart'

export function DetailBody({ t, unit, now, headingId }: { t: CurrencyTrend; unit: MarketUnit; now: Date; headingId: string }) {
  const lowData = t.dataDays < FIRM_DAYS
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={headingId} className="text-2xl font-semibold tracking-tight text-nova-text">
          {t.name}
        </h2>
        <TrendTag trend={t.trend} />
      </div>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-2">
        <span className="font-nova-mono text-4xl font-semibold text-nova-gold">
          {t.current !== undefined ? <AnimatedNumber value={t.current} format={fmtNum} /> : '–'}
          <span className="ml-1.5 text-lg text-nova-muted">{unitShort(unit)}</span>
        </span>
        <span className="text-sm text-nova-muted">
          24h <Change value={t.change24h} label="24h" />
        </span>
        <span className="text-sm text-nova-muted">
          7d <Change value={t.change7d} label="7d" />
        </span>
      </p>
      <p className="mt-1.5 text-xs text-nova-muted">
        {t.changeLast ? (
          <>
            Since last update ({trimNum(t.changeLast.hours, 0)}h earlier): <Change value={t.changeLast.change} label="last update" /> ·{' '}
          </>
        ) : null}
        priced {ago(t.ageHours)}
      </p>
      {!t.tradeable && (
        <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3 py-2 text-sm text-amber-200" role="note">
          <Badge tone="warn">Not flippable</Badge>
          <span>{t.untradeableReason}</span>
        </p>
      )}

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">Price over time</h3>
      <PriceChart t={t} unit={unit} />

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-[0.16em] text-nova-muted">Time of day (vs. daily average)</h3>
      <BlockChart t={t} now={now} />
      <p className="mt-3 leading-relaxed text-nova-text">{patternSentence(t)}</p>
      {lowData && (
        <p className="mt-2 text-sm text-nova-muted" role="note">
          Only {trimNum(t.dataDays, 1)} day{t.dataDays === 1 ? '' : 's'} of data ({t.points} update{t.points === 1 ? '' : 's'}) — patterns firm up after ~
          {FIRM_DAYS} days (12 updates).
        </p>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-nova-line pt-4 text-sm sm:grid-cols-4">
        <Stat label="7d low" value={t.min7d !== undefined ? `${fmtNum(t.min7d)} ${unitShort(unit)}` : '–'} />
        <Stat label="7d high" value={t.max7d !== undefined ? `${fmtNum(t.max7d)} ${unitShort(unit)}` : '–'} />
        <Stat label="Typical move" value={t.volatility !== undefined ? `±${formatPct(t.volatility).replace(/^[+-]/, '')}` : '–'} />
        <Stat label="Updates" value={`${t.points} · ${trimNum(t.dataDays, 1)}d`} />
      </dl>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-nova-surface-2/50 px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wider text-nova-muted">{label}</dt>
      <dd className="font-nova-mono text-nova-text">{value}</dd>
    </div>
  )
}
