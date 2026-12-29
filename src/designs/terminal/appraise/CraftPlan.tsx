// Each step includes the cost and projected value of stopping at that point.
import { getCurrency } from '../../../data/currency'
import type { CraftProjection, StepValue } from '../../../lib/craft-value'
import { formatExalts, type PriceSnapshot } from '../../../lib/prices'
import type { CraftStep } from '../../../lib/types'
import { CurrencyIcon } from '../CurrencyIcon'
import { Num, Panel, Tag } from '../ui'
import { cx } from '../styles'
import { PL, Row } from './shared'

const RISK: Record<CraftStep['risk'], { label: string; tone: 'neutral' | 'warn' | 'down' }> = {
  none: { label: 'No risk', tone: 'neutral' },
  low: { label: 'Low risk', tone: 'neutral' },
  medium: { label: 'Medium risk', tone: 'warn' },
  high: { label: 'High risk', tone: 'down' },
}

const BRANCH: Partial<Record<NonNullable<CraftStep['branch']>, { label: string; tone: 'neutral' | 'accent' | 'down' }>> = {
  alternative: { label: 'Alternative', tone: 'accent' },
  optional: { label: 'Optional', tone: 'neutral' },
  avoid: { label: 'Avoid', tone: 'down' },
}

const NEUTRAL_KIND: Partial<Record<NonNullable<StepValue['kind']>, string>> = {
  helper: 'Paired with next step',
  finishing: 'Finishing',
}

export function CraftPlanPane({ steps, prices, projection }: { steps: CraftStep[]; prices: PriceSnapshot; projection?: CraftProjection }) {
  const costs = steps.map((s) => (s.currency ? prices.exalts[s.currency] : undefined))
  const stop = projection?.recommendStopIndex ?? -1
  const costToStop = projection?.steps[stop]?.cumulativeCostExalts
  const div = prices.divineInExalts
  const fmt = (n: number) => formatExalts(n, div)

  return (
    <Panel
      id="plan-pane"
      title={<span id="plan-h">Crafting plan</span>}
      actions={costToStop !== undefined && <span className="t-label">Cost to step {stop + 1} <Num value={costToStop} format={fmt} className="ml-1 text-[12px] text-t-accent" /></span>}
      dense
    >
      <div id="plan" tabIndex={-1} className="scroll-mt-32 outline-none" />
      {steps.length === 0 ? (
        <p className="p-5 text-t-muted">Nothing to craft. This item is done as it is.</p>
      ) : (
        <>
          {projection && <Potential p={projection} steps={steps} div={div} />}
          <ol className="divide-y divide-t-rule" aria-labelledby="plan-h">
            {steps.map((s, i) => <StepRow key={i} s={s} i={i} cost={costs[i]} projection={projection} div={div} />)}
          </ol>
          <div className="space-y-0.5 border-t border-t-rule px-5 py-4 text-[13px] text-t-muted">
            {projection && <p>Values simulated from {projection.samples} random outcomes per step using estimated prices. Real results vary.</p>}
            {prices.isFallback && <p>Costs use built-in estimates.</p>}
          </div>
        </>
      )}
    </Panel>
  )
}

function StepRow({ s, i, cost, projection, div }: { s: CraftStep; i: number; cost?: number; projection?: CraftProjection; div: number | undefined }) {
  const name = s.currency ? getCurrency(s.currency)?.name ?? s.currency : undefined
  const value = s.branch === 'avoid' ? undefined : projection?.steps[i]
  const isBest = projection !== undefined && projection.bestStopIndex === i
  // finishing touches never get a verdict; an omen follows the step it is used with
  const muted = projection !== undefined && i > projection.bestStopIndex && value?.kind !== 'finishing' && (value?.expectedProfitExalts ?? 0) < 0
  const branch = s.branch ? BRANCH[s.branch] : undefined
  const risk = RISK[s.risk]
  const fmt = (n: number) => formatExalts(n, div)
  const neutral = value?.kind ? NEUTRAL_KIND[value.kind] : undefined
  const expected = neutral ? undefined : value?.expectedSellExalts

  return (
    <li className={cx('space-y-2.5 px-5 py-4', isBest && 'bg-t-accent/5')}>
      <div className="flex items-start gap-2.5">
        <span className={cx('t-mono grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium', isBest ? 'bg-t-accent/15 text-t-accent' : 'bg-t-row text-t-muted')}>
          {i + 1}
        </span>
        <h3 className={cx('pt-0.5 text-sm font-semibold', muted && 'text-t-muted', s.branch === 'avoid' && 'line-through decoration-t-down/60')}>
          {s.title}
        </h3>
      </div>
      {(name || cost !== undefined) && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-t-row px-3 py-2 text-[13px]">
          <span className="flex items-center gap-2">
            {s.currency && <CurrencyIcon id={s.currency} size={22} />}{name}
          </span>
          <span className="t-mono whitespace-nowrap text-t-muted">{cost !== undefined ? fmt(cost) : '—'}</span>
        </div>
      )}
      <p className="text-[13px] leading-relaxed text-t-muted">{s.why}</p>
      <div className="flex flex-wrap gap-1.5">
        {isBest && <Tag tone="accent">Best stop</Tag>}
        {branch && <Tag tone={branch.tone}>{branch.label}</Tag>}
        <Tag tone={risk.tone}>{risk.label}</Tag>
        {neutral && <Tag>{neutral}</Tag>}
        {muted && <Tag tone="down">Loses value</Tag>}
        {s.successChance !== undefined && <Tag>{Math.round(s.successChance * 100)}% chance</Tag>}
      </div>
      {expected !== undefined && (
        <dl>
          <Row label="Sell after this step"><span className={isBest ? 'text-t-accent' : 'text-t-text'}>~{fmt(expected)}</span></Row>
          {value?.worstCaseExalts !== undefined && value?.bestCaseExalts !== undefined && value.worstCaseExalts !== value.bestCaseExalts && (
            <Row label="Range"><span className="text-[13px]">{fmt(value.worstCaseExalts)} – {fmt(value.bestCaseExalts)}</span></Row>
          )}
          <Row label="Profit vs selling now"><PL n={value?.expectedProfitExalts} div={div} /></Row>
        </dl>
      )}
      {value?.note && <p className="text-[13px] text-t-muted">{value.note}</p>}
    </li>
  )
}

function Potential({ p, steps, div }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined }) {
  const best = p.bestStopIndex >= 0 ? p.steps[p.bestStopIndex] : undefined
  const bestTitle = p.bestStopIndex >= 0 ? steps[p.bestStopIndex]?.title : undefined
  const fmt = (n: number) => formatExalts(n, div)
  return (
    <div className="border-b border-t-rule px-5 py-4" role="group" aria-labelledby="potential-h">
      <p id="potential-h" className="mb-1 text-sm font-semibold">Potential</p>
      <dl>
        <Row label="Sell now"><span className="t-mono text-t-text">{fmt(p.sellNowExalts)}</span></Row>
        {best && best.expectedSellExalts !== undefined ? (
          <>
            <Row label={`Best stop · step ${p.bestStopIndex + 1}`}>
              <span className="t-mono text-t-accent">~<Num value={best.expectedSellExalts} format={fmt} /></span>
            </Row>
            {best.bestCaseExalts !== undefined && <Row label="Best case"><span className="t-mono text-t-text">{fmt(best.bestCaseExalts)}</span></Row>}
            {best.expectedProfitExalts !== undefined && <Row label="Profit vs selling now"><PL n={best.expectedProfitExalts} div={div} /></Row>}
          </>
        ) : (
          <Row label="Best average return"><span className="text-t-up">Sell now</span></Row>
        )}
      </dl>
      {bestTitle && <p className="mt-2 text-[13px] text-t-muted">Stop after <span className="text-t-text">{bestTitle}</span></p>}
      {p.summary && <p className="mt-2 text-[13px] text-t-muted">{p.summary}</p>}
    </div>
  )
}
