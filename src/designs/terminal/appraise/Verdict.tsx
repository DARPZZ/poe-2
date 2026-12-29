// Middle column: verdict + score, crafting projection, listing price, warnings.
import type { CraftProjection } from '../../../lib/craft-value'
import type { ListingConfidence, ListingEstimate } from '../../../lib/listing-price'
import { formatExalts, type PriceSnapshot } from '../../../lib/prices'
import type { Analysis, CraftStep, Verdict } from '../../../lib/types'
import { CurrencyIcon } from '../CurrencyIcon'
import { Bar, Num, Panel, Tag } from '../ui'
import { cx } from '../styles'
import { CopyButton, LinkButton, PL, Row } from './shared'

/** Scroll to an element by id without touching the hash (the hash is the router). */
function scrollToId(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  el.scrollIntoView({ behavior: 'auto', block: 'start' })
  const target = el.hasAttribute('tabindex') ? el : el.querySelector<HTMLElement>('button, a, [tabindex]')
  target?.focus({ preventScroll: true })
}

const VERDICT: Record<Verdict, { label: string; text: string; hint: string }> = {
  vendor: { label: 'Vendor', text: 'text-t-muted', hint: 'Not worth your time to sell or craft.' },
  'sell-as-is': { label: 'Sell as is', text: 'text-t-up', hint: 'Worth listing now, no crafting needed.' },
  craft: { label: 'Craft', text: 'text-t-accent', hint: 'Has a solid base. A few steps could raise its value.' },
  premium: { label: 'Premium', text: 'text-t-rare', hint: 'A standout item. Price it carefully.' },
}

/* ---------- Verdict + score ---------- */

export function VerdictPane({ analysis }: { analysis: Analysis }) {
  const v = VERDICT[analysis.verdict]
  const s = Math.round(Math.min(100, Math.max(0, analysis.score)))
  const { item } = analysis
  const flags = [item.corrupted && 'Corrupted', item.mirrored && 'Mirrored', item.unidentified && 'Unidentified'].filter(Boolean) as string[]
  return (
    <Panel title="Verdict" actions={<span className="flex flex-wrap gap-1">{analysis.archetype && <Tag tone="accent">{analysis.archetype}</Tag>}{flags.map((f) => <Tag key={f} tone="warn">{f}</Tag>)}</span>}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className={cx('text-[25px] font-semibold tracking-tight', v.text)}>{v.label}</p>
        <p className="t-mono text-lg font-semibold text-t-text">
          <span className="sr-only">Score </span>
          <Num value={s} format={(n) => String(Math.round(n))} /><span className="text-sm font-normal text-t-muted"> / 100</span>
        </p>
      </div>
      <div className="mt-2">
        <Bar value={s / 100} tone={s >= 60 ? 'accent' : s >= 35 ? 'muted' : 'down'} label={`Score ${s} out of 100`} />
      </div>
      <p className="mt-4 text-sm leading-relaxed text-t-text">{analysis.summary}</p>
      <p className="mt-1 text-[13px] text-t-muted">{v.hint}</p>
      <dl className="mt-4 flex flex-wrap justify-between gap-x-4 border-t border-t-rule pt-1 [&>div]:border-0">
        <Row label="Open prefixes"><span className={cx('t-mono', analysis.openPrefixes > 0 ? 'text-t-accent' : 'text-t-text')}>{analysis.openPrefixes}</span></Row>
        <Row label="Open suffixes"><span className={cx('t-mono', analysis.openSuffixes > 0 ? 'text-t-accent' : 'text-t-text')}>{analysis.openSuffixes}</span></Row>
      </dl>
    </Panel>
  )
}

/* ---------- Try crafting ---------- */

export function TryCraftingPane({ p, steps, div }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined }) {
  const stop = p.recommendStopIndex ?? -1
  const target = stop >= 0 ? p.steps[stop] : undefined
  if (!target || target.expectedSellExalts === undefined) return null
  const first = p.firstStepIndex !== undefined && p.firstStepIndex >= 0 ? steps[p.firstStepIndex] : undefined
  const profit = p.expectedProfitExalts
  const gamble = profit !== undefined && profit < 0
  const fmt = (n: number) => formatExalts(n, div)
  const showBest = target.bestCaseExalts !== undefined && target.bestCaseExalts > target.expectedSellExalts

  return (
    <Panel title="Try crafting" actions={<Tag tone={gamble ? 'warn' : 'up'}>{gamble ? 'High variance' : 'Pays on average'}</Tag>}>
      <dl>
        <Row label="Worth now"><Num value={p.sellNowExalts} format={fmt} className="text-t-text" /></Row>
        <Row label={`Expected after step ${stop + 1}`}>
          <span className="t-mono text-[15px] text-t-accent">~<Num value={target.expectedSellExalts} format={fmt} /></span>
        </Row>
        {showBest && <Row label="Good roll"><span className="t-mono text-t-up">{fmt(target.bestCaseExalts!)}</span></Row>}
        <Row label="Currency spent"><span className="t-mono text-t-text">{fmt(target.cumulativeCostExalts)}</span></Row>
        {profit !== undefined && <Row label="Profit vs selling now"><PL n={profit} div={div} /></Row>}
      </dl>
      {first && (
        <p className="mt-2 border-t border-t-rule pt-2 text-t-text">
          <span className="t-label mr-2 text-t-accent">Start with</span>
          {first.title}
          {first.why && <span className="text-t-muted"> — {first.why}</span>}
        </p>
      )}
      <p className="mt-2 text-[13px]">
        <LinkButton onClick={() => scrollToId('plan')}>View the full crafting plan</LinkButton>
      </p>
    </Panel>
  )
}

/* ---------- Listing price ---------- */

const CONFIDENCE: Record<ListingConfidence, { label: string; tone: 'up' | 'warn' | 'neutral' }> = {
  market: { label: 'Market price', tone: 'up' },
  estimate: { label: 'Estimate', tone: 'warn' },
  rough: { label: 'Low confidence', tone: 'neutral' },
}

export function ListingPane({ estimate, prices, ifSoldNow }: { estimate: ListingEstimate; prices: PriceSnapshot; ifSoldNow: boolean }) {
  // Respect the estimator's chosen currency: only allow divine formatting when it says to list in divines.
  const div = estimate.listIn === 'divine-orb' ? prices.divineInExalts : undefined
  const fmt = (n: number) => formatExalts(n, div)
  const conf = CONFIDENCE[estimate.confidence]
  const span = estimate.highExalts - estimate.lowExalts
  const pos = span > 0 ? Math.min(1, Math.max(0, (estimate.suggestExalts - estimate.lowExalts) / span)) : undefined

  return (
    <Panel title={ifSoldNow ? 'Current value' : 'Listing price'} actions={<Tag tone={conf.tone}>{conf.label}</Tag>}>
      <div className="mb-1 flex items-center gap-2.5">
        <CurrencyIcon id={estimate.listIn} size={32} />
        <Num value={estimate.suggestExalts} format={fmt} className="text-[25px] font-semibold tracking-tight text-t-accent" />
      </div>
      <dl>
        <Row label="Range"><span className="t-mono text-t-text">{fmt(estimate.lowExalts)} – {fmt(estimate.highExalts)}</span></Row>
      </dl>
      {pos !== undefined && (
        <div aria-hidden className="relative mt-1 h-1 rounded-full bg-t-rule">
          <span className="absolute top-1/2 h-2.5 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-t-accent" style={{ left: `${pos * 100}%` }} />
        </div>
      )}
      <p className="mt-4 text-sm leading-relaxed text-t-text">{estimate.basis}</p>
      {estimate.notes.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[13px] text-t-muted">
          {estimate.notes.map((n) => (
            <li key={n} className="flex gap-2"><span aria-hidden className="t-mono text-t-faint">-</span>{n}</li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex flex-wrap items-stretch gap-2">
        <code className="t-mono inline-flex min-w-0 flex-1 basis-36 items-center break-all rounded-lg border border-t-rule bg-t-bg px-3 py-2 text-[13px] text-t-text">{estimate.note}</code>
        <CopyButton text={estimate.note} label="Copy note" srDone="Price note copied to clipboard" />
      </div>
      <p className="mt-1 text-[13px] text-t-muted">Use it as the item's price note in a public stash tab.</p>
      {estimate.confidence !== 'market' && (
        <p className="mt-2 text-[13px] text-t-text">
          <LinkButton onClick={() => scrollToId('trade-check')}>Compare similar listings</LinkButton> before setting your price.
        </p>
      )}
    </Panel>
  )
}

/* ---------- Warnings ---------- */

export function WarningsPane({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <Panel title={<span className="text-t-warn">Warnings</span>}>
      <ul className="space-y-1">
        {warnings.map((w) => (
          <li key={w} className="flex gap-2 text-t-text"><span aria-hidden className="t-mono text-t-warn">!</span>{w}</li>
        ))}
      </ul>
    </Panel>
  )
}
