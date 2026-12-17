// Crafting plan as an animated vertical timeline, with projected value after each step.
import { motion } from 'motion/react'
import { getCurrency } from '../../../data/currency'
import type { CraftProjection, StepValue } from '../../../lib/craft-value'
import { formatExalts, type PriceSnapshot } from '../../../lib/prices'
import type { CraftStep } from '../../../lib/types'
import { AnimatedNumber, Badge, Card, CardTitle } from '../ui'
import { EASE, Label, ProfitTag, cx } from './shared'

const RISK: Record<CraftStep['risk'], { label: string; tone: 'neutral' | 'gold' | 'warn' | 'down' }> = {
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
  finishing: 'Finishing touch',
}

export function CraftPlan({ steps, prices, projection, delay }: { steps: CraftStep[]; prices: PriceSnapshot; projection?: CraftProjection; delay: number }) {
  const costs = steps.map((s) => (s.currency ? prices.exalts[s.currency] : undefined))
  const total = costs.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const div = prices.divineInExalts
  const fmt = (n: number) => formatExalts(n, div)

  return (
    <Card delay={delay}>
      <div id="plan" className="scroll-mt-24" tabIndex={-1} />
      <CardTitle
        id="plan-h"
        aside={steps.length > 0 && <span>Total <AnimatedNumber value={total} format={fmt} className="font-nova-mono text-base font-semibold text-nova-gold" /></span>}
      >
        Crafting plan
      </CardTitle>

      {steps.length === 0 ? (
        <p className="text-nova-muted">Nothing to craft. This item is done as it is.</p>
      ) : (
        <>
          {projection && <Potential p={projection} steps={steps} div={div} />}
          <ol className="relative mt-5" aria-labelledby="plan-h">
            {/* the timeline spine draws itself downward */}
            <motion.span
              aria-hidden
              className="absolute bottom-4 left-[0.9375rem] top-4 w-px origin-top bg-gradient-to-b from-nova-accent via-nova-accent-2/60 to-transparent"
              initial={{ scaleY: 0 }}
              whileInView={{ scaleY: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.9, ease: EASE }}
            />
            {steps.map((s, i) => (
              <Step
                key={i}
                s={s}
                i={i}
                cost={costs[i]}
                projection={projection}
                div={div}
              />
            ))}
          </ol>
        </>
      )}

      {steps.length > 0 && projection && (
        <p className="mt-3 text-sm text-nova-muted">
          Prices are simulated from {projection.samples} random outcomes per step using estimated prices — real results vary.
        </p>
      )}
      {steps.length > 0 && prices.isFallback && (
        <p className="mt-2 text-sm text-nova-muted">Costs use built-in estimates, not live market prices.</p>
      )}
    </Card>
  )
}

function Step({ s, i, cost, projection, div }: { s: CraftStep; i: number; cost?: number; projection?: CraftProjection; div: number | undefined }) {
  const name = s.currency ? getCurrency(s.currency)?.name ?? s.currency : undefined
  const value = s.branch === 'avoid' ? undefined : projection?.steps[i]
  const isBest = projection !== undefined && projection.bestStopIndex === i
  // finishing touches never get a verdict; an omen follows the step it is used with
  const muted = projection !== undefined && i > projection.bestStopIndex && value?.kind !== 'finishing' && value?.worthIt === false
  const branch = s.branch ? BRANCH[s.branch] : undefined
  const offMain = s.branch !== undefined && s.branch !== 'main'
  const risk = RISK[s.risk]

  return (
    <motion.li
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4, ease: EASE, delay: Math.min(i, 6) * 0.05 }}
      className={cx('relative pb-4 pl-11 last:pb-0', muted && 'opacity-60')}
    >
      {/* node */}
      <motion.span
        aria-hidden
        initial={{ scale: 0 }}
        whileInView={{ scale: 1 }}
        viewport={{ once: true }}
        transition={{ type: 'spring', stiffness: 420, damping: 20, delay: 0.1 + Math.min(i, 6) * 0.05 }}
        className={cx(
          'absolute left-0 top-3 grid size-8 place-items-center rounded-full font-nova-mono text-sm font-semibold ring-4 ring-nova-surface',
          isBest
            ? 'bg-gradient-to-br from-nova-gold to-amber-500 text-nova-bg shadow-[0_0_16px_rgb(245_196_81/0.6)]'
            : s.branch === 'avoid'
              ? 'bg-nova-down/20 text-nova-down'
              : offMain
                ? 'border border-dashed border-nova-line bg-nova-surface-2 text-nova-muted'
                : 'bg-gradient-to-br from-nova-accent to-nova-accent-2 text-white',
        )}
      >
        {i + 1}
      </motion.span>

      <div
        className={cx(
          'rounded-xl border p-4 transition-colors',
          isBest ? 'border-nova-gold/50 bg-nova-gold/[0.06] shadow-[0_0_30px_-12px_rgb(245_196_81/0.6)]' : 'border-nova-line bg-nova-surface-2/40 hover:border-nova-accent/40',
          s.branch === 'avoid' && 'border-nova-down/30 bg-nova-down/[0.04]',
          offMain && s.branch !== 'avoid' && 'border-dashed',
        )}
      >
        {(isBest || branch) && (
          <p className="mb-2 flex flex-wrap gap-2">
            {isBest && <Badge tone="gold">★ Best place to stop</Badge>}
            {branch && <Badge tone={branch.tone}>{branch.label}</Badge>}
          </p>
        )}
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <h3 className="font-semibold leading-snug text-nova-text">
            <span className="sr-only">Step {i + 1}: </span>{s.title}
          </h3>
          {name && (
            <p className="text-sm font-medium text-nova-accent-2">
              {name}
              {cost !== undefined && <span className="ml-2 font-nova-mono text-nova-gold">{formatExalts(cost, div)}</span>}
            </p>
          )}
        </div>
        <p className="mt-1 text-sm leading-relaxed text-nova-text/80">{s.why}</p>
        <p className="mt-2.5 flex flex-wrap gap-2">
          <Badge tone={risk.tone}>{risk.label}</Badge>
          {s.successChance !== undefined && <Badge>{Math.round(s.successChance * 100)}% chance it works</Badge>}
          {muted && <Badge tone="down">Expected to lose value</Badge>}
        </p>
        {value && <StopHere v={value} div={div} isBest={isBest} />}
      </div>
    </motion.li>
  )
}

function StopHere({ v, div, isBest }: { v: StepValue; div: number | undefined; isBest: boolean }) {
  const neutral = v.kind ? NEUTRAL_KIND[v.kind] : undefined
  if (neutral) {
    return (
      <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-nova-muted">
        <Badge>{neutral}</Badge>
        {v.note && <span>{v.note}</span>}
      </p>
    )
  }
  if (v.expectedSellExalts === undefined) return v.note ? <p className="mt-3 text-sm text-nova-muted">{v.note}</p> : null
  const hasRange = v.worstCaseExalts !== undefined && v.bestCaseExalts !== undefined
  const fmt = (n: number) => formatExalts(n, div)
  return (
    <div className={cx('mt-3 rounded-lg border-l-2 bg-nova-bg/40 py-2 pl-3 pr-2', isBest ? 'border-nova-gold' : 'border-nova-line')}>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="text-nova-muted">
          If you stop here:{' '}
          <span className="font-nova-mono font-semibold text-nova-text">~{fmt(v.expectedSellExalts)}</span>
          {hasRange && (
            <span className="ml-1 font-nova-mono text-nova-muted">({fmt(v.worstCaseExalts ?? 0)}–{fmt(v.bestCaseExalts ?? 0)})</span>
          )}
        </span>
        {v.expectedProfitExalts !== undefined && <ProfitTag n={v.expectedProfitExalts} div={div} />}
      </p>
      {v.note && <p className="mt-0.5 text-sm text-nova-muted">{v.note}</p>}
    </div>
  )
}

function Potential({ p, steps, div }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined }) {
  const best = p.bestStopIndex >= 0 ? p.steps[p.bestStopIndex] : undefined
  const bestTitle = p.bestStopIndex >= 0 ? steps[p.bestStopIndex]?.title : undefined
  const fmt = (n: number) => formatExalts(n, div)
  return (
    <div className="rounded-xl border border-nova-line bg-gradient-to-br from-nova-accent/10 via-transparent to-nova-accent-2/10 p-4" role="group" aria-labelledby="potential-h">
      <Label id="potential-h">Potential</Label>
      <div className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-3">
        <div>
          <p className="text-sm text-nova-muted">Sell now</p>
          <p className="font-nova-mono text-xl font-semibold text-nova-text">{fmt(p.sellNowExalts)}</p>
        </div>
        <span aria-hidden className="pb-0.5 text-xl text-nova-accent-2">→</span>
        {best && best.expectedSellExalts !== undefined ? (
          <div className="min-w-0">
            <p className="text-sm text-nova-muted">
              Best stop: after step {p.bestStopIndex + 1}
              {bestTitle && <span className="text-nova-text/70"> ({bestTitle})</span>}
            </p>
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-nova-mono text-3xl font-semibold text-nova-gold">~<AnimatedNumber value={best.expectedSellExalts} format={fmt} /></span>
              {best.bestCaseExalts !== undefined && (
                <span className="text-sm text-nova-muted">best case <span className="font-nova-mono text-nova-text">{fmt(best.bestCaseExalts)}</span></span>
              )}
            </p>
          </div>
        ) : (
          <div>
            <p className="text-sm text-nova-muted">Best move</p>
            <p className="text-lg font-semibold text-nova-accent-2">Sell it now. Crafting is not expected to pay off.</p>
          </div>
        )}
      </div>
      {best?.expectedProfitExalts !== undefined && <p className="mt-2"><ProfitTag n={best.expectedProfitExalts} div={div} /></p>}
      {p.summary && <p className="mt-2 text-sm leading-relaxed text-nova-text/85">{p.summary}</p>}
    </div>
  )
}
