// Appraisal results: item card, score, verdict, crafting callout, listing price, shopping list, mods.
import { motion } from 'motion/react'
import { useId, useMemo } from 'react'
import { getCurrency } from '../../../data/currency'
import { projectCraftValue, type CraftProjection } from '../../../lib/craft-value'
import { estimateListingPrice, type ListingConfidence, type ListingEstimate } from '../../../lib/listing-price'
import { formatExalts, type PriceSnapshot } from '../../../lib/prices'
import type { Analysis, CraftStep, ModAssessment, Rarity, ShoppingItem, Verdict } from '../../../lib/types'
import { AnimatedNumber, Badge, Card, CardTitle } from '../ui'
import { CraftPlan } from './CraftPlan'
import { TradeBlock } from './Trade'
import { CopyButton, EASE, Label, ProfitTag, cx, scrollToId } from './shared'

const RARITY_COLOR: Partial<Record<Rarity, string>> = {
  Normal: '#d4d4dc',
  Magic: '#8f8fff',
  Rare: '#ffef7a',
  Unique: '#e08a4a',
}

const VERDICT: Record<Verdict, { label: string; className: string; hint: string }> = {
  vendor: { label: 'Vendor it', className: 'bg-nova-surface-2 text-nova-muted ring-nova-line', hint: 'Not worth your time to sell or craft.' },
  'sell-as-is': { label: 'Sell as is', className: 'bg-nova-accent-2/15 text-nova-accent-2 ring-nova-accent-2/40', hint: 'Worth listing now, no crafting needed.' },
  craft: { label: 'Craft it', className: 'bg-nova-accent/20 text-[#c4b5fd] ring-nova-accent/50', hint: 'Has a solid base. A few steps could raise its value.' },
  premium: { label: 'Premium', className: 'bg-nova-gold/15 text-nova-gold ring-nova-gold/50', hint: 'A standout item. Price it carefully.' },
}

export function Results({ analysis, prices, projection: given }: { analysis: Analysis; prices: PriceSnapshot; projection?: CraftProjection }) {
  const listing = useMemo(() => estimateListingPrice(analysis, prices), [analysis, prices])
  // The hook already simulates the plan; only re-run it when used without one.
  const projection = useMemo(() => given ?? projectCraftValue(analysis, prices), [given, analysis, prices])
  const v = VERDICT[analysis.verdict]
  let d = 0
  const next = () => (d += 0.06)

  return (
    <article className="flex flex-col gap-5" aria-labelledby="item-name">
      <ItemHeader analysis={analysis} />

      <Card delay={next()}>
        <p className="text-lg leading-relaxed text-nova-text">{analysis.summary}</p>
        <p className="mt-2 text-sm text-nova-muted">{v.hint}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <SlotGauge label="Open prefixes" n={analysis.openPrefixes} />
          <SlotGauge label="Open suffixes" n={analysis.openSuffixes} />
        </div>
      </Card>

      {projection?.recommendCraft && <TryCrafting p={projection} steps={analysis.steps} div={prices.divineInExalts} delay={next()} />}

      {listing && <ListingPrice estimate={listing} prices={prices} ifSoldNow={analysis.verdict === 'craft'} delay={next()} />}

      {analysis.warnings.length > 0 && (
        <Card delay={next()} className="border-amber-400/30 bg-amber-400/[0.06]">
          <div role="group" aria-labelledby="warn-h">
            <h2 id="warn-h" className="flex items-center gap-2 text-lg font-semibold text-amber-300">
              <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3l9.5 17h-19L12 3z" /><path d="M12 10v4M12 17.5v.01" />
              </svg>
              Watch out
            </h2>
            <ul className="mt-2 space-y-1.5 text-nova-text">
              {analysis.warnings.map((w) => (
                <li key={w} className="flex gap-3"><span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-amber-300" />{w}</li>
              ))}
            </ul>
          </div>
        </Card>
      )}

      {analysis.shoppingList.length > 0 && <ShoppingList items={analysis.shoppingList} prices={prices} delay={next()} />}

      <div className="grid gap-5 xl:grid-cols-2">
        <ModList analysis={analysis} delay={next()} />
        <CraftPlan steps={analysis.steps} prices={prices} projection={projection} delay={next()} />
      </div>

      {analysis.targetMods.length > 0 && (
        <Card delay={next()}>
          <CardTitle id="aim-h">Mods to aim for</CardTitle>
          <ul className="grid gap-3 sm:grid-cols-2" aria-labelledby="aim-h">
            {analysis.targetMods.map((t, i) => (
              <motion.li
                key={t.def.id}
                initial={{ opacity: 0, y: 8 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.04, duration: 0.35 }}
                className="rounded-xl border border-nova-line bg-nova-surface-2/50 px-4 py-3"
              >
                <p className="font-medium text-nova-text">
                  {t.def.template}
                  <span className="ml-2"><Badge tone={t.def.kind === 'prefix' ? 'accent' : 'neutral'}>{t.def.kind}</Badge></span>
                </p>
                <p className="mt-1 text-sm text-nova-muted">{t.reason}</p>
              </motion.li>
            ))}
          </ul>
        </Card>
      )}

      <TradeBlock analysis={analysis} prices={prices} delay={next()} />
    </article>
  )
}

/* ---------- Header: name, verdict, score ring ---------- */

function ItemHeader({ analysis }: { analysis: Analysis }) {
  const { item } = analysis
  const v = VERDICT[analysis.verdict]
  const nameColor = RARITY_COLOR[item.rarity] ?? '#eeeef6'
  const title = item.name ?? item.baseType ?? 'Unnamed item'
  const subtitle = item.name ? item.baseType : undefined
  const meta = [
    item.rarity !== 'Unknown' ? item.rarity : undefined,
    item.itemClass !== 'Unknown' ? item.itemClass : undefined,
    item.itemLevel ? `item level ${item.itemLevel}` : undefined,
  ].filter(Boolean)
  const flags = [item.corrupted && 'Corrupted', item.mirrored && 'Mirrored', item.unidentified && 'Unidentified'].filter(Boolean) as string[]

  return (
    <Card glow className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${nameColor}, transparent)` }} />
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full opacity-20 blur-3xl" style={{ background: nameColor }} />
      <div className="relative grid items-center gap-6 md:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <h1 id="item-name" className="text-3xl font-semibold leading-tight tracking-tight break-words sm:text-5xl" style={{ color: nameColor, textShadow: `0 0 32px ${nameColor}40` }}>
            {title}
          </h1>
          {subtitle && <p className="mt-1 text-xl font-medium" style={{ color: nameColor }}>{subtitle}</p>}
          {meta.length > 0 && <p className="mt-2 text-nova-muted">{meta.join(' · ')}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <motion.p
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: [0.6, 1.12, 1], opacity: 1 }}
              transition={{ delay: 0.35, duration: 0.5, times: [0, 0.6, 1], ease: EASE }}
              className={cx('rounded-full px-4 py-1.5 text-lg font-semibold tracking-tight ring-1', v.className)}
            >
              {v.label}
            </motion.p>
            {analysis.archetype && <Badge tone="accent">{analysis.archetype}</Badge>}
            {flags.map((f) => <Badge key={f} tone="warn">{f}</Badge>)}
          </div>
        </div>
        <ScoreRing score={analysis.score} />
      </div>
    </Card>
  )
}

function scoreTone(s: number): [string, string] {
  if (s >= 80) return ['var(--color-nova-gold)', '#fff4d6']
  if (s >= 60) return ['var(--color-nova-accent)', 'var(--color-nova-gold)']
  if (s >= 35) return ['var(--color-nova-accent)', 'var(--color-nova-accent-2)']
  return ['#4b4b66', 'var(--color-nova-muted)']
}

function ScoreRing({ score }: { score: number }) {
  const s = Math.round(Math.min(100, Math.max(0, score)))
  const gid = useId().replace(/:/g, '')
  const [from, to] = scoreTone(s)
  const R = 54
  return (
    <div className="mx-auto flex flex-col items-center md:mx-0" role="img" aria-label={`Score ${s} out of 100`}>
      <div className="relative size-36 sm:size-40">
        <svg viewBox="0 0 128 128" className="size-full -rotate-90">
          <defs>
            <linearGradient id={`score-${gid}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={from} />
              <stop offset="100%" stopColor={to} />
            </linearGradient>
          </defs>
          <circle cx="64" cy="64" r={R} fill="none" strokeWidth="10" className="stroke-nova-surface-2" />
          <motion.circle
            cx="64" cy="64" r={R} fill="none" strokeWidth="10" strokeLinecap="round"
            stroke={`url(#score-${gid})`}
            style={{ filter: `drop-shadow(0 0 6px ${s >= 60 ? 'rgb(245 196 81 / 0.45)' : 'rgb(139 92 246 / 0.45)'})` }}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: Math.max(0.005, s / 100) }}
            transition={{ duration: 1.1, delay: 0.15, ease: EASE }}
          />
        </svg>
        <div aria-hidden className="absolute inset-0 grid place-items-center text-center">
          <div>
            <AnimatedNumber value={s} className="block font-nova-mono text-4xl font-semibold text-nova-text sm:text-5xl" />
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-nova-muted">score</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function SlotGauge({ label, n }: { label: string; n: number }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-nova-line bg-nova-surface-2/60 px-3 py-1 text-sm">
      <span className="text-nova-muted">{label}</span>
      <span className={cx('font-nova-mono font-semibold', n > 0 ? 'text-nova-accent-2' : 'text-nova-text')}>{n}</span>
    </p>
  )
}

/* ---------- Try crafting callout ---------- */

function TryCrafting({ p, steps, div, delay }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined; delay: number }) {
  const stop = p.recommendStopIndex ?? -1
  const target = stop >= 0 ? p.steps[stop] : undefined
  if (!target || target.expectedSellExalts === undefined) return null
  const first = p.firstStepIndex !== undefined && p.firstStepIndex >= 0 ? steps[p.firstStepIndex] : undefined
  const profit = p.expectedProfitExalts
  const gamble = profit !== undefined && profit < 0
  const fmt = (n: number) => formatExalts(n, div)
  const showBest = target.bestCaseExalts !== undefined && target.bestCaseExalts > target.expectedSellExalts

  return (
    <Card glow delay={delay} className="relative overflow-hidden border-nova-accent/40">
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{ background: 'radial-gradient(60% 80% at 0% 0%, rgb(139 92 246 / 0.35), transparent 60%), radial-gradient(50% 70% at 100% 100%, rgb(34 211 238 / 0.25), transparent 60%)' }}
        animate={{ opacity: [0.3, 0.5, 0.3] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="relative" role="group" aria-labelledby="try-craft-h">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="try-craft-h" className="bg-gradient-to-r from-[#c4b5fd] to-nova-accent-2 bg-clip-text text-3xl font-semibold tracking-tight text-transparent sm:text-4xl">
            Try crafting
          </h2>
          <Badge tone={gamble ? 'warn' : 'up'}>{gamble ? 'A gamble with a big upside' : 'Worth more after crafting, on average'}</Badge>
        </div>

        <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-end gap-3 sm:flex sm:flex-wrap sm:gap-x-6">
          <div>
            <Label>Worth now</Label>
            <p className="mt-1 font-nova-mono text-2xl font-semibold text-nova-text">{fmt(p.sellNowExalts)}</p>
          </div>
          <motion.span
            aria-hidden
            className="pb-1 text-2xl text-nova-accent-2"
            animate={{ x: [0, 5, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
          >→</motion.span>
          <div>
            <Label>Expected after step {stop + 1}</Label>
            <p className="mt-1 font-nova-mono text-4xl font-semibold text-nova-gold [text-shadow:0_0_24px_rgb(245_196_81/0.35)]">
              ~<AnimatedNumber value={target.expectedSellExalts} format={fmt} />
            </p>
          </div>
          {showBest && (
            <div className="col-span-3 sm:col-span-1">
              <Label>Good roll</Label>
              <p className="mt-1 font-nova-mono text-2xl font-semibold text-nova-up">{fmt(target.bestCaseExalts!)}</p>
            </div>
          )}
        </div>

        {profit !== undefined && (
          <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
            <ProfitTag n={profit} div={div} />
            <span className="text-sm text-nova-muted">after {fmt(target.cumulativeCostExalts)} of currency</span>
          </p>
        )}
        {first && (
          <p className="mt-4 rounded-xl border border-nova-line bg-nova-bg/40 px-4 py-3 text-nova-text">
            <span className="mr-1 text-xs font-semibold uppercase tracking-[0.14em] text-nova-accent-2">Start with</span>{' '}
            {first.title}
            {first.why && <span className="text-nova-muted"> — {first.why}</span>}
          </p>
        )}
        <button
          type="button"
          onClick={() => scrollToId('plan')}
          className="mt-3 text-sm text-nova-muted underline decoration-nova-accent/60 underline-offset-4 hover:text-nova-text focus-visible:outline-2 focus-visible:outline-nova-accent-2"
        >
          See the crafting plan for every step and when to stop
        </button>
      </div>
    </Card>
  )
}

/* ---------- Listing price ---------- */

const CONFIDENCE: Record<ListingConfidence, { label: string; tone: 'up' | 'gold' | 'neutral' }> = {
  market: { label: 'Market price', tone: 'up' },
  estimate: { label: 'Estimate', tone: 'gold' },
  rough: { label: 'Rough guess', tone: 'neutral' },
}

function ListingPrice({ estimate, prices, ifSoldNow, delay }: { estimate: ListingEstimate; prices: PriceSnapshot; ifSoldNow: boolean; delay: number }) {
  // Respect the estimator's chosen currency: only allow divine formatting when it says to list in divines.
  const div = estimate.listIn === 'divine-orb' ? prices.divineInExalts : undefined
  const fmt = (n: number) => formatExalts(n, div)
  const conf = CONFIDENCE[estimate.confidence]

  return (
    <Card delay={delay} className="relative overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -left-16 top-0 h-full w-1/2 bg-gradient-to-r from-nova-gold/10 to-transparent" />
      <div className="relative" role="group" aria-labelledby="list-h">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="list-h" className="text-lg font-semibold tracking-tight text-nova-text">{ifSoldNow ? 'If you sell it now' : 'List it for'}</h2>
          <Badge tone={conf.tone}>{conf.label}</Badge>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
          <AnimatedNumber
            value={estimate.suggestExalts}
            format={fmt}
            className="font-nova-mono text-5xl font-semibold leading-none text-nova-gold [text-shadow:0_0_32px_rgb(245_196_81/0.35)] sm:text-6xl"
          />
          <p className="pb-1 text-nova-muted">
            Range <span className="font-nova-mono text-nova-text">{fmt(estimate.lowExalts)} – {fmt(estimate.highExalts)}</span>
          </p>
        </div>

        {/* range bar */}
        <RangeBar low={estimate.lowExalts} high={estimate.highExalts} at={estimate.suggestExalts} />

        <p className="mt-4 leading-relaxed text-nova-text">{estimate.basis}</p>
        {estimate.notes.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {estimate.notes.map((n) => (
              <li key={n} className="flex gap-3 text-sm text-nova-text/85">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-nova-gold" />
                {n}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex flex-wrap items-stretch gap-2">
          <code className="min-w-0 flex-1 basis-56 break-all rounded-xl border border-nova-line bg-nova-bg/70 px-3 py-2.5 font-nova-mono text-base text-nova-text">
            {estimate.note}
          </code>
          <CopyButton text={estimate.note} label="Copy note" srDone="Price note copied to clipboard" />
        </div>
        <p className="mt-2 text-sm text-nova-muted">Use it as the item's price note in a public stash tab.</p>

        {estimate.confidence !== 'market' && (
          <p className="mt-3 text-sm text-nova-text">
            This is not a live market price.{' '}
            <button
              type="button"
              onClick={() => scrollToId('trade-check')}
              className="underline decoration-nova-accent-2 decoration-2 underline-offset-4 hover:text-nova-accent-2 focus-visible:outline-2 focus-visible:outline-nova-accent-2"
            >
              Price check it on trade
            </button>{' '}
            before you list it.
          </p>
        )}
      </div>
    </Card>
  )
}

function RangeBar({ low, high, at }: { low: number; high: number; at: number }) {
  const span = high - low
  if (!(span > 0)) return null
  const pos = Math.min(1, Math.max(0, (at - low) / span))
  return (
    <div aria-hidden className="relative mt-4 h-1.5 rounded-full bg-nova-surface-2">
      <motion.div
        className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-nova-accent/60 via-nova-gold/70 to-nova-gold"
        initial={{ width: 0 }}
        animate={{ width: '100%' }}
        transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
      />
      <motion.span
        className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-nova-bg bg-nova-gold shadow-[0_0_12px_rgb(245_196_81/0.7)]"
        initial={{ left: '0%', opacity: 0 }}
        animate={{ left: `${pos * 100}%`, opacity: 1 }}
        transition={{ duration: 0.9, ease: EASE, delay: 0.4 }}
      />
    </div>
  )
}

/* ---------- Shopping list ---------- */

function ShoppingList({ items, prices, delay }: { items: ShoppingItem[]; prices: PriceSnapshot; delay: number }) {
  const costOf = (it: ShoppingItem) => {
    const each = prices.exalts[it.currency]
    return each === undefined ? undefined : each * it.count
  }
  const total = items.filter((it) => !it.optional).reduce((sum, it) => sum + (costOf(it) ?? 0), 0)
  const fmt = (n: number) => formatExalts(n, prices.divineInExalts)
  return (
    <Card delay={delay}>
      <CardTitle
        id="shop-h"
        aside={<span>About <AnimatedNumber value={total} format={fmt} className="font-nova-mono text-base font-semibold text-nova-gold" /></span>}
      >
        Bring these items
      </CardTitle>
      <ul className="grid gap-3 sm:grid-cols-2" aria-labelledby="shop-h">
        {items.map((it, i) => {
          const name = getCurrency(it.currency)?.name ?? it.currency
          const cost = costOf(it)
          return (
            <motion.li
              key={it.currency}
              initial={{ opacity: 0, scale: 0.97 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.04, duration: 0.3 }}
              className={cx(
                'rounded-xl border px-4 py-3',
                it.optional ? 'border-dashed border-nova-line bg-transparent' : 'border-nova-line bg-nova-surface-2/50',
              )}
            >
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium text-nova-text">
                  <span className="font-nova-mono text-nova-accent-2">{it.count}×</span> {name}
                  {it.optional && <span className="ml-2"><Badge>optional</Badge></span>}
                </span>
                {cost !== undefined && <span className="font-nova-mono text-sm text-nova-gold">{fmt(cost)}</span>}
              </p>
              <p className="mt-1 text-sm text-nova-muted">{it.why}</p>
            </motion.li>
          )
        })}
      </ul>
    </Card>
  )
}

/* ---------- Mods ---------- */

const RATING: Record<ModAssessment['rating'], { tone: string; bar: string }> = {
  great: { tone: 'bg-nova-gold/20 text-nova-gold ring-nova-gold/40', bar: 'from-nova-gold/70 to-nova-gold' },
  good: { tone: 'bg-nova-accent/20 text-[#c4b5fd] ring-nova-accent/40', bar: 'from-nova-accent/70 to-nova-accent-2' },
  ok: { tone: 'bg-nova-surface-2 text-nova-text ring-nova-line', bar: 'from-nova-muted/50 to-nova-muted' },
  filler: { tone: 'bg-transparent text-nova-muted ring-nova-line', bar: 'from-nova-line to-nova-muted/60' },
  unknown: { tone: 'bg-transparent text-nova-muted ring-nova-line/60', bar: 'from-nova-line to-nova-muted/60' },
}

function ModList({ analysis, delay }: { analysis: Analysis; delay: number }) {
  const implicits = analysis.item.implicits
  return (
    <Card delay={delay}>
      <CardTitle id="mods-h" aside="P prefix · S suffix · T1 best tier">Mods</CardTitle>
      {implicits.length > 0 && (
        <ul className="mb-2 space-y-1 border-b border-nova-line pb-3">
          {implicits.map((m, i) => (
            <li key={i} className="flex items-baseline gap-2 text-sm text-nova-muted">
              <span className="w-9 shrink-0 text-center text-[0.65rem] font-semibold uppercase tracking-wider">Impl</span>
              {m.text}
            </li>
          ))}
        </ul>
      )}
      {analysis.mods.length === 0 ? (
        <p className="text-nova-muted">No explicit mods were read from this item.</p>
      ) : (
        <ul className="divide-y divide-nova-line/70" aria-labelledby="mods-h">
          {analysis.mods.map((m, i) => <ModRow key={i} m={m} i={i} />)}
        </ul>
      )}
    </Card>
  )
}

function ModRow({ m, i }: { m: ModAssessment; i: number }) {
  const kind = m.mod.kind === 'prefix' ? 'P' : m.mod.kind === 'suffix' ? 'S' : m.mod.kind === 'implicit' ? 'I' : '?'
  const kindName = m.mod.kind === 'unknown' ? 'unknown slot' : m.mod.kind
  const r = RATING[m.rating]
  return (
    <motion.li
      initial={{ opacity: 0, x: -8 }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true }}
      transition={{ delay: Math.min(i, 10) * 0.04, duration: 0.3 }}
      className="grid grid-cols-[1.75rem_2.75rem_1fr] items-start gap-x-2 py-3"
    >
      <span
        title={kindName}
        className={cx(
          'mt-0.5 grid h-6 place-items-center rounded-md text-xs font-bold',
          kind === 'P' ? 'bg-nova-accent/20 text-[#c4b5fd]' : kind === 'S' ? 'bg-nova-accent-2/15 text-nova-accent-2' : 'bg-nova-surface-2 text-nova-muted',
        )}
      >
        <span aria-hidden>{kind}</span>
        <span className="sr-only">{kindName}</span>
      </span>
      <span className={cx('mt-0.5 grid h-6 place-items-center rounded-md font-nova-mono text-xs font-semibold ring-1', r.tone)}>
        {m.mod.tier ? `T${m.mod.tier}` : '—'}
        <span className="sr-only">, rated {m.rating}</span>
      </span>
      <div className="min-w-0">
        <p className="font-medium leading-snug text-nova-text">
          {m.mod.text}
          {m.mod.fractured && <span className="ml-2"><Badge tone="gold">fractured</Badge></span>}
          {m.mod.desecrated && <span className="ml-2"><Badge tone="accent">desecrated</Badge></span>}
        </p>
        <p className="mt-0.5 text-sm text-nova-muted">
          {m.comment}
          {m.rollQuality !== undefined && <> Roll {Math.round(m.rollQuality)}% of its range.</>}
        </p>
        {m.rollQuality !== undefined && (
          <div aria-hidden className="mt-2 h-1 w-full max-w-48 overflow-hidden rounded-full bg-nova-surface-2">
            <motion.div
              className={cx('h-full rounded-full bg-gradient-to-r', r.bar)}
              initial={{ width: 0 }}
              whileInView={{ width: `${Math.max(2, Math.min(100, m.rollQuality))}%` }}
              viewport={{ once: true }}
              transition={{ duration: 0.7, ease: EASE, delay: 0.1 + Math.min(i, 10) * 0.04 }}
            />
          </div>
        )}
      </div>
    </motion.li>
  )
}
