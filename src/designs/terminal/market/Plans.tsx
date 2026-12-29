import { FLIP_FEE, formatPct, hourLabel, type CurrencyTrend, type FlipPlan } from '../../../lib/market'
import { CurrencyIcon } from '../CurrencyIcon'
import { cx } from '../styles'
import { Change, Tag } from '../ui'
import { nextHours, planAmount as amount, unitShort } from './helpers'

const columns = 'sm:grid sm:grid-cols-[minmax(0,1fr)_6.75rem_6.75rem_5.5rem] sm:items-center'

export function PlanHeader() {
  return (
    <th scope="col" className="hidden sm:table-cell">
      <span className={cx(columns, 'text-right')}>
        <span className="text-left">Item · last quote</span>
        <span>Buy limit</span><span>Sell target</span><span>Net / item</span>
      </span>
    </th>
  )
}

interface Props {
  t: CurrencyTrend
  plan: FlipPlan
  now: Date
}

export function PlanRow({ t, plan, now }: Props) {
  const stale = (t.ageHours ?? 0) > 7
  const { buy, sell, active } = nextHours(plan, now, stale)
  return (
    <span className={cx(columns, 't-mono grid min-w-0 flex-1 grid-cols-2 items-center gap-y-2 py-1.5 text-[13px] text-t-text')}>
      <span className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1">
        <CurrencyIcon id={t.id} size={28} />
        <span className="min-w-0">
          <span className="block leading-snug [overflow-wrap:anywhere] group-aria-pressed:text-t-accent">{t.name}</span>
          <span className="mt-1 block text-xs font-normal text-t-muted">
            {amount(t.current!)} {unitShort(t.unit)} · <span className="whitespace-nowrap">{plan.wins}/{plan.pairs.length} wins</span>
            {stale && <span className="text-t-warn"> · Stale</span>}
          </span>
        </span>
        <span className="ml-auto shrink-0 text-right text-t-up sm:hidden">
          <span className="sr-only">Estimated net profit per item </span>+{amount(plan.netProfit)} {unitShort(t.unit)}
          <span className="block text-xs">{formatPct(plan.netReturn, 1)}</span>
        </span>
      </span>
      {[
        ['Buy limit', amount(plan.buyLimit), buy],
        ['Sell target', amount(plan.sellTarget), sell],
      ].map(([label, price, time], i) => (
        <span key={label} className={i === 0 ? 'sm:text-right' : 'text-right'}>
          <span className="text-xs font-normal text-t-muted sm:sr-only">{label} </span>{price}
          <span className={cx('mt-0.5 block whitespace-nowrap text-xs', i === 0 && active ? 'text-t-accent' : 'font-normal text-t-muted')}>{time}</span>
        </span>
      ))}
      <span className="hidden text-right text-t-up sm:block">
        <span className="sr-only">Estimated net profit per item </span>+{amount(plan.netProfit)}
        <span className="mt-0.5 block text-xs">{formatPct(plan.netReturn, 1)}</span>
      </span>
    </span>
  )
}

export function PlanDetails({ t, plan, now }: Props) {
  const unit = unitShort(t.unit)
  const stale = (t.ageHours ?? 0) > 7
  const { buy, sell } = nextHours(plan, now, stale)
  return (
    <section className="space-y-3 border-y border-t-rule-soft py-4 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">Flip plan</h4>
        <span className="t-mono font-semibold text-t-up">
          +{amount(plan.netProfit)} {unit} per item ({formatPct(plan.netReturn, 1)})
        </span>
      </div>
      <dl className="t-mono grid grid-cols-2 divide-x divide-t-rule rounded-lg bg-t-bg/60 py-3">
        {[
          ['Buy at most', amount(plan.buyLimit), buy],
          ['Sell target', amount(plan.sellTarget), sell],
        ].map(([label, price, time]) => (
          <div className="px-3" key={label}>
            <dt className="text-xs text-t-muted">{label}</dt>
            <dd className="mt-1 text-base font-semibold">{price} {unit}</dd>
            <dd className="mt-0.5 text-xs text-t-accent">{time}</dd>
          </div>
        ))}
      </dl>
      <p className={stale ? 'text-t-warn' : 'text-t-muted'}>
        {stale ? 'Stale history. Refresh prices before using these targets.'
          : t.current! > plan.buyLimit ? 'Last quote above the buy limit. Wait for a lower offer.'
            : 'Last quote at or below the buy limit. Check current offers in game.'}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{plan.wins} of {plan.pairs.length} past pairs beat the {FLIP_FEE * 100}% spread</span>
        <Tag tone={t.flip.confidence === 'high' ? 'up' : 'neutral'}>{t.flip.confidence} confidence</Tag>
      </div>
      <details className="text-t-muted" open>
        <summary className="cursor-pointer font-medium hover:text-t-text">Recent outcomes and calculation</summary>
        <table className="t-mono mt-2 w-full text-right text-xs leading-6 [&_th]:static! [&_th]:bg-transparent! [&_th:not(:first-child)]:text-right! [&_:is(td,th)]:p-0!">
          <caption className="sr-only">Recent price pairs in {unit}, local time</caption>
          <thead>
            <tr>
              <th className="text-left font-normal">Bought</th>
              <th className="font-normal">{hourLabel(plan.buyHour)}</th>
              <th className="font-normal">{hourLabel(plan.sellHour)}{plan.sellHour < plan.buyHour && ' +1d'}</th>
              <th className="font-normal">Net</th>
            </tr>
          </thead>
          <tbody>
            {plan.pairs.slice(-5).reverse().map((p) => (
              <tr key={p.day} className="border-t border-t-rule-soft text-t-text">
                <td className="text-left text-t-muted">{new Date(p.day + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
                <td>{amount(p.buy)}</td>
                <td>{amount(p.sell)}</td>
                <td><Change value={p.netReturn} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs leading-relaxed">
          The buy limit adjusts the 24h median for the cheaper time block. The sell target uses the smaller of the typical block gain and the median move between those hours. The same quotes were used to pick the hours and count wins.
        </p>
      </details>
      <p className="text-xs leading-relaxed text-t-muted">
        Local time. These estimates use past quotes and assume both trades fill. Check prices and volume in game.
      </p>
    </section>
  )
}
