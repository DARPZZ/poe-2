import './styles.css'
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useAppraisal, type Appraisal } from '../../hooks/useAppraisal'
import { TRADE_HOME, usePriceCheck } from '../../hooks/usePriceCheck'
import type { TradeBreadth } from '../../lib/trade-link'
import { formatExalts, priceAgeHours, type PriceSnapshot } from '../../lib/prices'
import { getCurrency } from '../../data/currency'
import { estimateListingPrice, type ListingConfidence, type ListingEstimate } from '../../lib/listing-price'
import { projectCraftValue, type CraftProjection, type StepValue } from '../../lib/craft-value'
import type { Analysis, CraftStep, ModAssessment, Rarity, ShoppingItem, Verdict } from '../../lib/types'

// Fonts load via <link>: a CSS @import placed after Tailwind's expanded rules would be ignored.
const FONTS = 'https://fonts.googleapis.com/css2?family=Anton&family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@500;600;700&display=swap'
if (typeof document !== 'undefined' && !document.querySelector(`link[href="${FONTS}"]`)) {
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = FONTS
  document.head.appendChild(link)
}

const RARITY_COLOR: Partial<Record<Rarity, string>> = {
  Normal: '#c8c8c8',
  Magic: '#8888ff',
  Rare: '#ffff77',
  Unique: '#af6025',
}

const VERDICT: Record<Verdict, { label: string; slab: string; hint: string }> = {
  vendor: { label: 'Vendor it', slab: 'bg-iron text-ash', hint: 'Not worth your time to sell or craft.' },
  'sell-as-is': { label: 'Sell as is', slab: 'bg-quench text-graphite', hint: 'Worth listing now, no crafting needed.' },
  craft: { label: 'Craft it', slab: 'bg-molten text-graphite', hint: 'Has a solid base. A few steps could raise its value.' },
  premium: { label: 'Premium', slab: 'bg-heat text-graphite', hint: 'A standout item. Price it carefully.' },
}

const RISK: Record<CraftStep['risk'], string> = {
  none: 'No risk',
  low: 'Low risk',
  medium: 'Medium risk',
  high: 'High risk',
}

const RATING_CHIP: Record<ModAssessment['rating'], string> = {
  great: 'bg-heat text-graphite',
  good: 'bg-molten text-graphite',
  ok: 'bg-iron text-ash',
  filler: 'bg-slag text-steel border border-iron',
  unknown: 'bg-slag text-steel border border-dashed border-iron',
}

export default function App() {
  const a = useAppraisal()
  const hasItem = a.hasItem

  return (
    <div className="forge-root flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
        <p className="font-display text-2xl leading-none tracking-wide text-ash">
          Forge<span className="text-molten">.</span>
          <span className="ml-2 font-cond text-base font-semibold tracking-normal text-steel">PoE 2 item appraiser</span>
        </p>
        <PriceChip prices={a.prices} loading={a.pricesLoading} />
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-8">
        {hasItem ? <Workbench a={a} /> : <Crucible a={a} />}
      </main>

      <footer className="border-t border-iron px-4 py-5 text-center text-sm text-steel sm:px-8">
        Fan-made, not affiliated with Grinding Gear Games. Runs in your browser — images never leave your device.
      </footer>
    </div>
  )
}

/* ---------- Price status ---------- */

function PriceChip({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  const age = priceAgeHours(prices)
  let detail: string
  if (loading) detail = 'loading prices'
  else if (prices.isFallback) detail = 'estimates, not live'
  else if (age === undefined) detail = 'age unknown'
  else detail = age < 1 ? 'updated under 1h ago' : `updated ${Math.round(age)}h ago`
  const live = !loading && !prices.isFallback
  return (
    <p
      className="steel inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-sm px-3 py-1.5 font-cond text-sm font-semibold text-ash"
      aria-live="polite"
    >
      <span
        aria-hidden
        className={`size-2 rounded-full ${live ? 'bg-heat shadow-[0_0_8px_2px_rgb(255_160_40/0.7)]' : 'bg-steel'}`}
      />
      <span>Prices: {prices.source}</span>
      <span className="text-steel">({detail})</span>
    </p>
  )
}

/* ---------- Upload ---------- */

function useDropTarget(onFile: (f: Blob) => void) {
  const [hot, setHot] = useState(false)
  const depth = useRef(0)
  return {
    hot,
    handlers: {
      onDragEnter: (e: DragEvent) => { e.preventDefault(); depth.current++; setHot(true) },
      onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
      onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setHot(false) },
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        depth.current = 0
        setHot(false)
        const f = e.dataTransfer.files?.[0]
        if (f) onFile(f)
      },
    },
  }
}

function FilePicker({ onFile, label, className }: { onFile: (f: Blob) => void; label: string; className: string }) {
  const id = useId()
  return (
    <>
      <input
        id={id}
        type="file"
        accept="image/*"
        className="peer sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
      <label
        htmlFor={id}
        className={`cursor-pointer peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-heat ${className}`}
      >
        {label}
      </label>
    </>
  )
}

const EMBERS = [
  { left: '8%', delay: '0s', drift: '14px' },
  { left: '19%', delay: '2.1s', drift: '-10px' },
  { left: '33%', delay: '3.7s', drift: '18px' },
  { left: '47%', delay: '1.2s', drift: '-6px' },
  { left: '58%', delay: '4.4s', drift: '12px' },
  { left: '71%', delay: '0.6s', drift: '-16px' },
  { left: '84%', delay: '2.9s', drift: '8px' },
  { left: '93%', delay: '1.8s', drift: '-12px' },
]

function Crucible({ a }: { a: Appraisal }) {
  const onFile = a.submitImage
  const error = a.error
  const { hot, handlers } = useDropTarget(onFile)
  return (
    <section aria-labelledby="drop-title" className="flex min-h-[calc(100dvh-11rem)] flex-col">
      <div
        {...handlers}
        data-hot={hot}
        className="crucible flex flex-1 flex-col items-center justify-center overflow-hidden rounded-sm px-5 py-14 text-center"
      >
        {EMBERS.map((e) => (
          <span
            key={e.left}
            aria-hidden
            className="ember"
            style={{ left: e.left, animationDelay: e.delay, ['--drift' as string]: e.drift }}
          />
        ))}
        <h1
          id="drop-title"
          className="crucible-word heat-text font-display text-[clamp(3.5rem,14vw,10rem)] leading-[0.88] tracking-tight uppercase"
        >
          {hot ? 'Let it go' : <>Drop your<br />loot</>}
        </h1>
        <p className="mt-6 max-w-md text-lg text-ash">
          Hover an item in game and press <Kbd>Ctrl</Kbd> + <Kbd>C</Kbd>, then come back here and press{' '}
          <Kbd>Ctrl</Kbd> + <Kbd>V</Kbd>. We score it and tell you whether to sell, craft or vendor it.
        </p>
        <div className="mt-8 flex flex-col items-center gap-3">
          {a.autoRead ? (
            <p className="rounded-sm border border-molten/60 px-5 py-3 font-cond text-lg font-semibold text-heat">
              Auto-read is on: copy an item in game, then just switch back here.
            </p>
          ) : (
            a.canAutoRead && (
              <button
                type="button"
                onClick={() => void a.enableAutoRead()}
                className="rounded-sm bg-gradient-to-b from-heat to-molten px-7 py-3.5 font-cond text-xl font-bold text-graphite shadow-[0_0_24px_rgb(255_138_31/0.35)] hover:from-whitehot hover:to-heat"
              >
                Read copied items automatically
              </button>
            )
          )}
          <FilePicker
            onFile={onFile}
            label="Choose a screenshot"
            className="rounded-sm border border-iron px-5 py-2.5 font-cond text-lg font-semibold text-steel hover:border-molten hover:text-ash"
          />
          <p className="text-base text-ash">
            No copied text? Drop or paste a screenshot instead.
          </p>
        </div>
        <p className="mt-8 max-w-sm text-sm text-steel">
          Copied text is exact and instant. Screenshots work best as a tight crop of just the tooltip.
        </p>
      </div>
      {error && <ErrorPlate message={error} />}
    </section>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-steel/60 bg-slag px-1.5 py-0.5 font-cond font-semibold">{children}</kbd>
  )
}

function ErrorPlate({ message }: { message: string }) {
  return (
    <p role="alert" className="mt-4 border-l-4 border-ember bg-[#2a1712] px-4 py-3 text-ash">
      <strong className="font-cond text-lg font-bold text-molten">Couldn't read that. </strong>
      {message}
    </p>
  )
}

/* ---------- Workbench: preview, scan, results ---------- */

function Workbench({ a }: { a: Appraisal }) {
  const { hot, handlers } = useDropTarget(a.submitImage)
  return (
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr] lg:gap-8">
      <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
        <div {...handlers} data-hot={hot} className="crucible rounded-sm p-3">
          {a.imageUrl ? (
            <img
              src={a.imageUrl}
              alt="Your item screenshot"
              className="mx-auto max-h-72 w-full rounded-[2px] object-contain"
            />
          ) : (
            <p className="px-2 py-6 text-center font-cond text-lg font-semibold text-ash">Item text pasted from the game</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={a.reset}
            className="steel flex-1 rounded-sm px-4 py-2.5 font-cond text-lg font-bold text-ash hover:text-heat"
          >
            Scan another item
          </button>
          <FilePicker
            onFile={a.submitImage}
            label="Use an image"
            className="rounded-sm border border-iron px-4 py-2.5 font-cond text-lg font-semibold text-steel hover:border-molten hover:text-ash"
          />
        </div>
        <p className="text-sm text-steel">Copy another item in game and press Ctrl+V to swap it, or drop an image here.</p>
        {!a.scan.busy && (a.scannedText || a.analysis) && <FixText a={a} />}
      </aside>

      <div className="min-w-0">
        {a.scan.busy && <ScanProgress progress={a.scan.progress} status={a.scan.status} />}
        {a.error && <ErrorPlate message={a.error} />}
        {a.analysis && <Results analysis={a.analysis} prices={a.prices} projection={a.projection} />}
      </div>
    </div>
  )
}

function ScanProgress({ progress, status }: { progress: number; status: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100)
  return (
    <section aria-label="Scanning" className="py-6">
      <div className="flex items-end justify-between gap-4">
        <h2 className="font-display text-4xl uppercase leading-none text-ash sm:text-5xl">Heating up</h2>
        <p className="heat-text font-display text-5xl leading-none tabular-nums sm:text-6xl" aria-hidden>
          {pct}%
        </p>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}% – ${status}`}
        aria-label="Reading your screenshot"
        className="mt-4 h-5 overflow-hidden rounded-sm border border-iron bg-[#0f0e11]"
      >
        <div className="heatbar h-full" style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      <p className="mt-3 font-cond text-lg font-semibold text-steel" aria-live="polite">
        {status || 'Working'}…
      </p>
      <p className="mt-1 text-sm text-steel">The first scan downloads the text reader (about 10 MB). Later scans are quick.</p>
    </section>
  )
}

function FixText({ a }: { a: Appraisal }) {
  const id = useId()
  return (
    <details className="group rounded-sm border border-iron bg-slag">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-cond text-lg font-semibold text-ash marker:hidden">
        Fix misread text
        <span aria-hidden className="text-molten transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="flex flex-col gap-3 border-t border-iron p-4">
        <label htmlFor={id} className="text-sm text-steel">
          The scanner can misread letters and numbers. Correct the text below, then re-check.
        </label>
        <textarea
          id={id}
          value={a.scannedText}
          onChange={(e) => a.setScannedText(e.target.value)}
          rows={10}
          spellCheck={false}
          className="w-full resize-y rounded-sm border border-iron bg-[#0f0e11] p-3 font-cond text-base leading-snug text-ash focus:border-molten"
        />
        <button
          type="button"
          onClick={a.reanalyse}
          className="rounded-sm bg-molten px-4 py-2 font-cond text-lg font-bold text-graphite hover:bg-heat"
        >
          Re-check
        </button>
      </div>
    </details>
  )
}

/* ---------- Results ---------- */

function Results({ analysis, prices, projection: given }: { analysis: Analysis; prices: PriceSnapshot; projection?: CraftProjection }) {
  const { item } = analysis
  const v = VERDICT[analysis.verdict]
  const nameColor = RARITY_COLOR[item.rarity] ?? '#ece6dc'
  const title = item.name ?? item.baseType ?? 'Unnamed item'
  const subtitle = item.name ? item.baseType : undefined
  const meta = [item.rarity !== 'Unknown' ? item.rarity : undefined, item.itemClass !== 'Unknown' ? item.itemClass : undefined, item.itemLevel ? `item level ${item.itemLevel}` : undefined].filter(Boolean)
  const listing = useMemo(() => estimateListingPrice(analysis, prices), [analysis, prices])
  // The hook already simulates the plan; only re-run it when used without one.
  const projection = useMemo(() => given ?? projectCraftValue(analysis, prices), [given, analysis, prices])

  return (
    <article className="flex flex-col gap-10" aria-labelledby="item-name">
      {/* Readout */}
      <section className="grid items-end gap-6 md:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <h2 id="item-name" className="font-display text-4xl leading-[0.95] break-words sm:text-6xl" style={{ color: nameColor }}>
            {title}
          </h2>
          {subtitle && <p className="mt-1 font-cond text-2xl font-semibold" style={{ color: nameColor }}>{subtitle}</p>}
          {meta.length > 0 && <p className="mt-2 text-steel">{meta.join(', ')}</p>}
          <div className="mt-5 flex flex-wrap items-stretch gap-3">
            <p className={`${v.slab} px-5 py-2 font-display text-3xl uppercase leading-none tracking-wide shadow-[inset_0_-4px_0_rgb(0_0_0/0.25),0_3px_0_#0c0b0e]`}>
              {v.label}
            </p>
            {analysis.archetype && (
              <p className="flex items-center border border-iron px-3 font-cond text-lg font-semibold text-ash">
                {analysis.archetype}
              </p>
            )}
          </div>
        </div>
        <ScoreReadout score={analysis.score} />
      </section>

      <section className="steel rounded-sm p-5">
        <p className="text-lg leading-relaxed text-ash">{analysis.summary}</p>
        <p className="mt-2 text-sm text-steel">{v.hint}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <SlotGauge label="Open prefixes" n={analysis.openPrefixes} />
          <SlotGauge label="Open suffixes" n={analysis.openSuffixes} />
        </div>
      </section>

      {projection?.recommendCraft && <TryCrafting p={projection} steps={analysis.steps} div={prices.divineInExalts} />}

      {listing && <ListingPrice estimate={listing} prices={prices} ifSoldNow={analysis.verdict === 'craft'} />}

      {analysis.warnings.length > 0 && (
        <section aria-labelledby="warn-h" className="border-l-4 border-ember bg-[#2a1712] px-5 py-4">
          <h3 id="warn-h" className="font-cond text-xl font-bold text-molten">Watch out</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-ash">
            {analysis.warnings.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </section>
      )}

      {analysis.shoppingList.length > 0 && <ShoppingList items={analysis.shoppingList} prices={prices} />}

      <div className="grid gap-10 xl:grid-cols-2 xl:gap-8">
        <ModTable analysis={analysis} />
        <CraftPlan steps={analysis.steps} prices={prices} projection={projection} />
      </div>

      {analysis.targetMods.length > 0 && (
        <section aria-labelledby="aim-h">
          <SectionHead id="aim-h">Mods to aim for</SectionHead>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {analysis.targetMods.map((t) => (
              <li key={t.def.id} className="border-l-4 border-molten bg-slag px-4 py-3">
                <p className="font-cond text-lg font-semibold text-whitehot">
                  {t.def.template}
                  <span className="ml-2 text-sm font-medium text-steel">{t.def.kind}</span>
                </p>
                <p className="mt-0.5 text-sm text-steel">{t.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <TradeBlock analysis={analysis} prices={prices} />
    </article>
  )
}

function SectionHead({ id, children, aside }: { id: string; children: string; aside?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 border-b-2 border-iron pb-2">
      <h3 id={id} className="font-display text-3xl uppercase leading-none text-ash">{children}</h3>
      {aside}
    </div>
  )
}

function heatColor(score: number) {
  if (score >= 80) return '#fff4d6'
  if (score >= 60) return '#ffc23d'
  if (score >= 35) return '#ff8a1f'
  return '#a4a2ab'
}

function ScoreReadout({ score }: { score: number }) {
  const s = Math.round(Math.min(100, Math.max(0, score)))
  return (
    <div className="flex flex-col items-start md:items-end" role="group" aria-label={`Score ${s} out of 100`}>
      <p className="font-cond text-base font-semibold text-steel" aria-hidden>Item heat</p>
      <p aria-hidden className="readout-glow font-display text-[7rem] leading-[0.85] tabular-nums sm:text-[9rem]" style={{ color: heatColor(s) }}>
        {s}
        <span className="align-top font-cond text-3xl font-bold text-steel">/100</span>
      </p>
      <div aria-hidden className="mt-3 h-2.5 w-48 overflow-hidden rounded-sm bg-[#0f0e11] ring-1 ring-iron">
        <div
          className="h-full bg-gradient-to-r from-[#5a1a08] via-ember to-heat"
          style={{ width: `${s}%`, boxShadow: '0 0 10px rgb(255 138 31 / 0.6)' }}
        />
      </div>
    </div>
  )
}

function SlotGauge({ label, n }: { label: string; n: number }) {
  return (
    <p className="flex items-center gap-2 border border-iron bg-[#1b1a1e] px-3 py-1.5 font-cond text-base font-semibold">
      <span className="text-steel">{label}</span>
      <span className={`text-xl ${n > 0 ? 'text-heat' : 'text-ash'}`}>{n}</span>
    </p>
  )
}

function ModTable({ analysis }: { analysis: Analysis }) {
  const implicits = analysis.item.implicits
  return (
    <section aria-labelledby="mods-h">
      <SectionHead id="mods-h" aside={<span className="font-cond text-sm text-steel">P prefix, S suffix, T1 best tier</span>}>
        Mods
      </SectionHead>
      {implicits.length > 0 && (
        <ul className="mt-3 space-y-1 border-b border-iron pb-3">
          {implicits.map((m, i) => (
            <li key={i} className="font-cond text-base text-steel">
              <span className="mr-2 inline-block w-8 text-center text-xs font-bold text-steel">Impl</span>
              {m.text}
            </li>
          ))}
        </ul>
      )}
      {analysis.mods.length === 0 ? (
        <p className="mt-3 text-steel">No explicit mods were read from this item.</p>
      ) : (
        <ul className="mt-1 divide-y divide-iron/70">
          {analysis.mods.map((m, i) => <ModRow key={i} m={m} />)}
        </ul>
      )}
    </section>
  )
}

function ModRow({ m }: { m: ModAssessment }) {
  const kind = m.mod.kind === 'prefix' ? 'P' : m.mod.kind === 'suffix' ? 'S' : m.mod.kind === 'implicit' ? 'I' : '?'
  const kindName = m.mod.kind === 'unknown' ? 'unknown slot' : m.mod.kind
  return (
    <li className="grid grid-cols-[2rem_3rem_1fr] items-start gap-x-2 py-2.5">
      <span
        title={kindName}
        className={`mt-0.5 grid h-6 place-items-center rounded-sm font-display text-sm ${kind === 'P' ? 'bg-[#3a2a1d] text-molten' : kind === 'S' ? 'bg-[#1d2c35] text-quench' : 'bg-slag text-steel'}`}
      >
        <span aria-hidden>{kind}</span>
        <span className="sr-only">{kindName}</span>
      </span>
      <span className={`mt-0.5 grid h-6 place-items-center rounded-sm font-cond text-sm font-bold ${RATING_CHIP[m.rating]}`}>
        {m.mod.tier ? `T${m.mod.tier}` : '—'}
        <span className="sr-only">, rated {m.rating}</span>
      </span>
      <div className="min-w-0">
        <p className="font-cond text-lg font-semibold leading-tight text-ash">
          {m.mod.text}
          {m.mod.fractured && <span className="ml-2 text-sm text-heat">fractured</span>}
          {m.mod.desecrated && <span className="ml-2 text-sm text-quench">desecrated</span>}
        </p>
        <p className="text-sm text-steel">
          {m.comment}
          {m.rollQuality !== undefined && <> Roll {Math.round(m.rollQuality)}% of its range.</>}
        </p>
      </div>
    </li>
  )
}

const CONFIDENCE: Record<ListingConfidence, { label: string; chip: string }> = {
  market: { label: 'Market price', chip: 'bg-quench text-graphite' },
  estimate: { label: 'Estimate', chip: 'bg-[#4a3220] text-heat border border-molten/50' },
  rough: { label: 'Rough guess', chip: 'bg-slag text-ash border border-dashed border-steel' },
}

function ListingPrice({ estimate, prices, ifSoldNow }: { estimate: ListingEstimate; prices: PriceSnapshot; ifSoldNow: boolean }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Respect the estimator's chosen currency: only allow divine formatting when it says to list in divines.
  const div = estimate.listIn === 'divine-orb' ? prices.divineInExalts : undefined
  const fmt = (n: number) => formatExalts(n, div)
  const conf = CONFIDENCE[estimate.confidence]

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(estimate.note)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard blocked: the note is visible and selectable, so fail quietly.
    }
  }

  return (
    <section aria-labelledby="list-h" className="ingot rounded-sm p-5 pl-6 sm:p-6 sm:pl-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="list-h" className="font-display text-2xl uppercase leading-none text-ash sm:text-3xl">
          {ifSoldNow ? 'If you sell it now' : 'List it for'}
        </h3>
        <span className={`rounded-sm px-2.5 py-1 font-cond text-sm font-bold uppercase tracking-wide ${conf.chip}`}>
          {conf.label}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="heat-text readout-glow font-display text-6xl leading-[0.9] tabular-nums sm:text-7xl">
          {fmt(estimate.suggestExalts)}
        </p>
        <p className="pb-1 font-cond text-lg font-semibold text-steel">
          Range <span className="text-ash tabular-nums">{fmt(estimate.lowExalts)} – {fmt(estimate.highExalts)}</span>
        </p>
      </div>

      <p className="mt-4 leading-relaxed text-ash">{estimate.basis}</p>
      {estimate.notes.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {estimate.notes.map((n) => (
            <li key={n} className="flex gap-3 text-sm text-ash/90">
              <span aria-hidden className="mt-2 h-1.5 w-3 shrink-0 bg-molten" />
              {n}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex flex-wrap items-stretch gap-2">
        <code className="min-w-0 flex-1 basis-56 break-all rounded-sm border border-iron bg-[#0f0e11] px-3 py-2.5 font-mono text-base text-whitehot">
          {estimate.note}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded-sm bg-gradient-to-b from-heat to-molten px-5 py-2.5 font-cond text-lg font-bold text-graphite hover:from-whitehot hover:to-heat"
        >
          {copied ? 'Copied' : 'Copy note'}
        </button>
        <span aria-live="polite" className="sr-only">{copied ? 'Price note copied to clipboard' : ''}</span>
      </div>
      <p className="mt-2 text-sm text-steel">Use it as the item's price note in a public stash tab.</p>

      {estimate.confidence !== 'market' && (
        <p className="mt-3 text-sm text-ash">
          This is not a live market price.{' '}
          <a href="#trade-check" className="underline decoration-molten decoration-2 underline-offset-4 hover:text-heat">
            Price check it on trade
          </a>{' '}
          before you list it.
        </p>
      )}
    </section>
  )
}

function ShoppingList({ items, prices }: { items: ShoppingItem[]; prices: PriceSnapshot }) {
  const costOf = (it: ShoppingItem) => {
    const each = prices.exalts[it.currency]
    return each === undefined ? undefined : each * it.count
  }
  const total = items.filter((it) => !it.optional).reduce((sum, it) => sum + (costOf(it) ?? 0), 0)
  return (
    <section aria-labelledby="shop-h" className="steel rounded-sm p-5 sm:p-6">
      <SectionHead
        id="shop-h"
        aside={
          <p className="text-right font-cond text-base text-steel">
            About <span className="text-xl font-bold text-heat">{formatExalts(total, prices.divineInExalts)}</span>
          </p>
        }
      >
        Bring these items
      </SectionHead>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {items.map((it) => {
          const name = getCurrency(it.currency)?.name ?? it.currency
          const cost = costOf(it)
          return (
            <li key={it.currency} className={`border-l-4 bg-slag px-4 py-3 ${it.optional ? 'border-iron' : 'border-heat'}`}>
              <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-cond text-lg font-semibold text-whitehot">
                <span>
                  <span className="text-heat">{it.count}×</span> {name}
                  {it.optional && <span className="ml-2 text-sm font-medium text-steel">optional</span>}
                </span>
                {cost !== undefined && <span className="text-base text-ash">{formatExalts(cost, prices.divineInExalts)}</span>}
              </p>
              <p className="mt-0.5 text-sm text-steel">{it.why}</p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Signed price with a real minus sign, e.g. "+40 ex" / "−12 ex". */
function signedExalts(n: number, div: number | undefined) {
  if (Math.abs(n) < 0.005) return '±0 ex'
  return `${n > 0 ? '+' : '−'}${formatExalts(Math.abs(n), div)}`
}

function ProfitTag({ n, div }: { n: number; div: number | undefined }) {
  const gain = n >= 0.005
  const loss = n <= -0.005
  return (
    <span className={`whitespace-nowrap font-bold tabular-nums ${gain ? 'text-heat' : loss ? 'text-ember' : 'text-steel'}`}>
      {signedExalts(n, div)}
      <span className="ml-1 font-semibold text-steel">{gain ? 'gain' : loss ? 'loss' : 'no change'} vs selling now</span>
    </span>
  )
}

function Potential({ p, steps, div }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined }) {
  const best = p.bestStopIndex >= 0 ? p.steps[p.bestStopIndex] : undefined
  const bestTitle = p.bestStopIndex >= 0 ? steps[p.bestStopIndex]?.title : undefined
  return (
    <div className="ingot mt-4 rounded-sm p-4 pl-5 sm:pl-6" role="group" aria-labelledby="potential-h">
      <p id="potential-h" className="font-cond text-sm font-bold uppercase tracking-wide text-steel">Potential</p>
      <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-3 font-cond">
        <div>
          <p className="text-sm font-semibold text-steel">Sell now</p>
          <p className="text-2xl font-bold tabular-nums text-ash">{formatExalts(p.sellNowExalts, div)}</p>
        </div>
        <span aria-hidden className="pb-1 text-2xl text-molten">→</span>
        {best && best.expectedSellExalts !== undefined ? (
          <div className="min-w-0">
            <p className="text-sm font-semibold text-steel">
              Best stop: after step {p.bestStopIndex + 1}
              {bestTitle && <span className="text-ash/80"> ({bestTitle})</span>}
            </p>
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="heat-text font-display text-4xl leading-none tabular-nums">~{formatExalts(best.expectedSellExalts, div)}</span>
              {best.bestCaseExalts !== undefined && (
                <span className="text-base font-semibold text-steel">
                  best case <span className="tabular-nums text-ash">{formatExalts(best.bestCaseExalts, div)}</span>
                </span>
              )}
            </p>
          </div>
        ) : (
          <div>
            <p className="text-sm font-semibold text-steel">Best move</p>
            <p className="text-2xl font-bold text-heat">Sell it now. Crafting is not expected to pay off.</p>
          </div>
        )}
      </div>
      {best?.expectedProfitExalts !== undefined && (
        <p className="mt-2 font-cond text-base"><ProfitTag n={best.expectedProfitExalts} div={div} /></p>
      )}
      {p.summary && <p className="mt-2 text-sm leading-relaxed text-ash">{p.summary}</p>}
    </div>
  )
}

/** Prominent call to action when the simulation says crafting is worth trying. */
function TryCrafting({ p, steps, div }: { p: CraftProjection; steps: CraftStep[]; div: number | undefined }) {
  const stop = p.recommendStopIndex ?? -1
  const target = stop >= 0 ? p.steps[stop] : undefined
  if (!target || target.expectedSellExalts === undefined) return null
  const first = p.firstStepIndex !== undefined && p.firstStepIndex >= 0 ? steps[p.firstStepIndex] : undefined
  const profit = p.expectedProfitExalts
  const gamble = profit !== undefined && profit < 0
  return (
    <section aria-labelledby="try-craft-h" className="ingot rounded-sm border-l-4 border-molten p-5 pl-6 sm:p-6 sm:pl-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id="try-craft-h" className="heat-text font-display text-4xl uppercase leading-none tracking-wide sm:text-5xl">Try crafting</h3>
        <p className="font-cond text-base font-semibold text-steel">
          {gamble ? 'A gamble with a big upside' : 'Worth more after crafting, on average'}
        </p>
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3 font-cond">
        <div>
          <p className="text-sm font-semibold text-steel">Worth now</p>
          <p className="text-2xl font-bold tabular-nums text-ash">{formatExalts(p.sellNowExalts, div)}</p>
        </div>
        <span aria-hidden className="pb-1 text-2xl text-molten">→</span>
        <div>
          <p className="text-sm font-semibold text-steel">Expected after step {stop + 1}</p>
          <p className="heat-text readout-glow font-display text-5xl leading-none tabular-nums">~{formatExalts(target.expectedSellExalts, div)}</p>
        </div>
        {target.bestCaseExalts !== undefined && target.bestCaseExalts > target.expectedSellExalts && (
          <div>
            <p className="text-sm font-semibold text-steel">Good roll</p>
            <p className="text-2xl font-bold tabular-nums text-heat">{formatExalts(target.bestCaseExalts, div)}</p>
          </div>
        )}
      </div>
      {profit !== undefined && (
        <p className="mt-3 font-cond text-base">
          <ProfitTag n={profit} div={div} />
          <span className="ml-2 text-steel">after {formatExalts(target.cumulativeCostExalts, div)} of currency</span>
        </p>
      )}
      {first && (
        <p className="mt-3 text-ash">
          <span className="font-cond font-bold uppercase tracking-wide text-molten">Start with:</span>{' '}
          {first.title}
          {first.why && <span className="text-steel"> — {first.why}</span>}
        </p>
      )}
      <p className="mt-2 text-sm text-steel">See the crafting plan below for every step and when to stop.</p>
    </section>
  )
}

const NEUTRAL_KIND: Partial<Record<NonNullable<StepValue['kind']>, string>> = {
  helper: 'Paired with next step',
  finishing: 'Finishing touch',
}

function StopHere({ v, div, isBest }: { v: StepValue; div: number | undefined; isBest: boolean }) {
  const neutral = v.kind ? NEUTRAL_KIND[v.kind] : undefined
  if (neutral) {
    return (
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm text-steel">
        <span className="border border-iron px-2 py-0.5 font-cond text-xs font-bold uppercase tracking-wide">{neutral}</span>
        {v.note && <span>{v.note}</span>}
      </p>
    )
  }
  if (v.expectedSellExalts === undefined) return v.note ? <p className="mt-2 text-sm text-steel">{v.note}</p> : null
  const hasRange = v.worstCaseExalts !== undefined && v.bestCaseExalts !== undefined
  return (
    <div className={`mt-3 border-l-2 pl-3 ${isBest ? 'border-heat' : 'border-iron'}`}>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-cond text-base font-semibold">
        <span className="text-steel">
          If you stop here:{' '}
          <span className="font-bold tabular-nums text-whitehot">~{formatExalts(v.expectedSellExalts, div)}</span>
          {hasRange && (
            <span className="ml-1 tabular-nums text-steel">
              ({formatExalts(v.worstCaseExalts ?? 0, div)}–{formatExalts(v.bestCaseExalts ?? 0, div)})
            </span>
          )}
        </span>
        {v.expectedProfitExalts !== undefined && <ProfitTag n={v.expectedProfitExalts} div={div} />}
      </p>
      {v.note && <p className="mt-0.5 text-sm text-steel">{v.note}</p>}
    </div>
  )
}

const BRANCH_LABEL: Partial<Record<NonNullable<CraftStep['branch']>, string>> = {
  alternative: 'Alternative',
  optional: 'Optional',
}

function CraftPlan({ steps, prices, projection }: { steps: CraftStep[]; prices: PriceSnapshot; projection?: CraftProjection }) {
  const costs = steps.map((s) => (s.currency ? prices.exalts[s.currency] : undefined))
  const total = costs.reduce<number>((sum, c) => sum + (c ?? 0), 0)
  const div = prices.divineInExalts
  return (
    <section aria-labelledby="plan-h">
      <SectionHead
        id="plan-h"
        aside={
          steps.length > 0 && (
            <p className="text-right font-cond text-base text-steel">
              Total <span className="text-xl font-bold text-heat">{formatExalts(total, prices.divineInExalts)}</span>
            </p>
          )
        }
      >
        Crafting plan
      </SectionHead>
      {steps.length === 0 ? (
        <p className="mt-3 text-steel">Nothing to craft. This item is done as it is.</p>
      ) : (
        <>
        {projection && <Potential p={projection} steps={steps} div={div} />}
        <ol className="mt-4 space-y-3">
          {steps.map((s, i) => {
            const name = s.currency ? getCurrency(s.currency)?.name ?? s.currency : undefined
            const cost = costs[i]
            const value = s.branch === 'avoid' ? undefined : projection?.steps[i]
            const isBest = projection !== undefined && projection.bestStopIndex === i
            // finishing touches never get a verdict; an omen follows the step it is used with
            const muted = projection !== undefined && i > projection.bestStopIndex && value?.kind !== 'finishing' && value?.worthIt === false
            const branch = s.branch ? BRANCH_LABEL[s.branch] : undefined
            return (
              <li
                key={i}
                className={`hammered relative rounded-sm p-4 pl-14 ${isBest ? 'ring-2 ring-heat/70' : ''} ${muted ? 'opacity-60' : ''}`}
              >
                {(isBest || branch) && (
                  <p className="mb-1.5 flex flex-wrap gap-2 font-cond text-xs font-bold uppercase tracking-wide">
                    {isBest && <span className="bg-heat px-2 py-0.5 text-graphite">Best place to stop</span>}
                    {branch && <span className="border border-iron px-2 py-0.5 text-steel">{branch}</span>}
                  </p>
                )}
                <span aria-hidden className="absolute left-3 top-3 font-display text-3xl leading-none text-transparent [-webkit-text-stroke:1.5px_#ff8a1f] opacity-80">
                  {i + 1}
                </span>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <h4 className="font-cond text-xl font-bold leading-tight text-whitehot">
                    <span className="sr-only">Step {i + 1}: </span>{s.title}
                  </h4>
                  {name && (
                    <p className="font-cond text-base font-semibold text-heat">
                      {name}
                      {cost !== undefined && <span className="ml-2 text-ash">{formatExalts(cost, prices.divineInExalts)}</span>}
                    </p>
                  )}
                </div>
                <p className="mt-1 text-sm leading-relaxed text-ash/90">{s.why}</p>
                <p className="mt-2 flex flex-wrap gap-2 font-cond text-sm font-semibold">
                  <span className={`px-2 py-0.5 ${s.risk === 'high' ? 'bg-ember text-graphite' : s.risk === 'medium' ? 'bg-[#4a3220] text-heat' : 'bg-slag text-steel'}`}>
                    {RISK[s.risk]}
                  </span>
                  {s.successChance !== undefined && (
                    <span className="bg-slag px-2 py-0.5 text-ash">{Math.round(s.successChance * 100)}% chance it works</span>
                  )}
                  {muted && <span className="bg-slag px-2 py-0.5 text-steel">Expected to lose value</span>}
                </p>
                {value && <StopHere v={value} div={div} isBest={isBest} />}
              </li>
            )
          })}
        </ol>
        </>
      )}
      {steps.length > 0 && projection && (
        <p className="mt-3 text-sm text-steel">
          Prices are simulated from {projection.samples} random outcomes per step using estimated prices — real results vary.
        </p>
      )}
      {steps.length > 0 && prices.isFallback && (
        <p className="mt-3 text-sm text-steel">Costs use built-in estimates, not live market prices.</p>
      )}
    </section>
  )
}

const BREADTHS: { id: TradeBreadth; label: string; hint: string }[] = [
  { id: 'exact', label: 'Exact', hint: 'Exact: all your mods at ~90% of your rolls, same base type — closest matches, fewest listings.' },
  { id: 'similar', label: 'Similar', hint: 'Similar: your best mods at ~75% of your rolls, filler mods unticked — more listings to compare.' },
  { id: 'broad', label: 'Broad', hint: 'Broad: only your top 2–3 mods at ~60%, any base of this kind — the most listings, a rough price floor.' },
]

function TradeBlock({ analysis, prices }: { analysis: Analysis; prices: PriceSnapshot }) {
  const { priceCheck, busy, failed } = usePriceCheck()
  const [breadth, setBreadth] = useState<TradeBreadth>('similar')
  const hintId = useId()
  const current = BREADTHS.find((b) => b.id === breadth) ?? BREADTHS[1]

  return (
    <section id="trade-check" aria-labelledby="trade-h" className="steel scroll-mt-6 rounded-sm p-5 sm:p-6">
      <SectionHead id="trade-h">Check the market</SectionHead>
      <div className="mt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="font-cond text-base font-semibold text-steel" aria-hidden>Search:</span>
          <div role="group" aria-label="Search breadth" aria-describedby={hintId} className="inline-flex rounded-sm bg-[#0f0e11] p-1 ring-1 ring-iron">
            {BREADTHS.map((b) => {
              const on = b.id === breadth
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setBreadth(b.id)}
                  className={`min-h-11 rounded-sm px-4 font-cond text-base font-bold ${on ? 'bg-heat text-graphite' : 'text-ash hover:bg-slag hover:text-heat'}`}
                >
                  {b.label}
                </button>
              )
            })}
          </div>
        </div>
        <p id={hintId} className="mt-2 text-sm text-steel">{current.hint}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => void priceCheck(analysis.item, prices.isFallback ? undefined : prices.league, { breadth, assessments: analysis.mods })}
          className="rounded-sm bg-gradient-to-b from-heat to-molten px-6 py-3 font-cond text-xl font-bold text-graphite hover:from-whitehot hover:to-heat disabled:opacity-60"
        >
          {busy ? 'Opening trade search…' : 'Price check this item'}
        </button>
        <a href={TRADE_HOME} target="_blank" rel="noopener noreferrer" className="text-ash underline decoration-molten decoration-2 underline-offset-4 hover:text-heat">
          Open the trade site
        </a>
      </div>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-molten">
          Couldn't build a search for this item, so the plain trade site opened instead.
        </p>
      )}
      {analysis.tradeTips.length > 0 && (
        <ul className="mt-5 space-y-2">
          {analysis.tradeTips.map((t) => (
            <li key={t} className="flex gap-3 text-ash">
              <span aria-hidden className="mt-2 h-1.5 w-3 shrink-0 bg-molten" />
              {t}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
