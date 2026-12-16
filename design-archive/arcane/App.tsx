import './styles.css'
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useAppraisal, type Analysis, type PriceSnapshot } from '../../hooks/useAppraisal'
import { usePriceCheck, TRADE_HOME } from '../../hooks/usePriceCheck'
import { formatExalts, priceAgeHours } from '../../lib/prices'
import { getCurrency } from '../../data/currency'
import type { CraftStep, ModAssessment, Rarity, Verdict } from '../../lib/types'

// Sora is loaded with a <link>: a CSS @import would land after Tailwind's rules and be ignored.
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Sora:wght@300;400;500;600;700&display=swap'
if (typeof document !== 'undefined' && !document.querySelector(`link[href="${FONT_HREF}"]`)) {
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = FONT_HREF
  document.head.appendChild(link)
}

const RUNES = 'ᚠ ᚢ ᚦ ᚨ ᚱ ᚲ ᚷ ᚹ ᚺ ᚾ ᛁ ᛃ ᛇ ᛈ ᛉ ᛊ ᛏ ᛒ ᛖ ᛗ ᛚ ᛜ ᛞ ᛟ '

const RARITY_COLOUR: Partial<Record<Rarity, string>> = {
  Normal: '#c8c8c8',
  Magic: '#8888ff',
  Rare: '#ffff77',
  Unique: '#af6025',
}

const VERDICT: Record<Verdict, { label: string; colour: string; sides: number }> = {
  vendor: { label: 'Vendor it', colour: '#b9b3e3', sides: 3 },
  'sell-as-is': { label: 'Sell as is', colour: '#3ee8cf', sides: 4 },
  craft: { label: 'Worth crafting', colour: '#f06ae0', sides: 5 },
  premium: { label: 'Premium item', colour: '#ffe27a', sides: 6 },
}

const RATING_COLOUR: Record<ModAssessment['rating'], string> = {
  great: '#ffe27a',
  good: '#3ee8cf',
  ok: '#9fa8ff',
  filler: '#8f88b8',
  unknown: '#8f88b8',
}

const RISK_COLOUR: Record<CraftStep['risk'], string> = {
  none: '#3ee8cf',
  low: '#9be8a8',
  medium: '#ffd479',
  high: '#ff8fa8',
}

export default function App() {
  const a = useAppraisal()
  const hasItem = Boolean(a.imageUrl)

  return (
    <div className="arc-root">
      <div className="arc-aurora" aria-hidden="true" />
      <div className="arc-stars" aria-hidden="true" />

      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 pt-6 sm:px-8">
        <div className="flex items-center gap-3">
          <SigilMark />
          <span className="text-lg font-semibold tracking-tight">Exile Appraiser</span>
        </div>
        <PriceChip prices={a.prices} loading={a.pricesLoading} />
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        {hasItem ? (
          <div className="mt-8 grid gap-8 lg:grid-cols-[340px_1fr] lg:items-start">
            <aside className="flex flex-col items-center gap-5 lg:sticky lg:top-6">
              <Portal a={a} compact />
              {a.error && <ErrorNote>{a.error}</ErrorNote>}
              <button
                type="button"
                onClick={a.reset}
                className="arc-focus rounded-full border border-[rgba(190,180,255,0.35)] px-5 py-2.5 text-sm font-medium text-star transition hover:border-tealglow hover:text-tealglow"
              >
                Scan another item
              </button>
              {!a.scan.busy && <FixText a={a} />}
            </aside>
            <section aria-live="polite" aria-label="Appraisal">
              {a.analysis ? (
                <Results analysis={a.analysis} prices={a.prices} />
              ) : a.scan.busy ? (
                <p className="arc-glass rounded-3xl p-8 text-haze">
                  Reading the tooltip. The first scan downloads the text reader, so it can take a little longer.
                </p>
              ) : null}
            </section>
          </div>
        ) : (
          <section className="mx-auto mt-10 flex max-w-2xl flex-col items-center text-center sm:mt-14">
            <h1 className="text-balance text-4xl font-light leading-[1.1] tracking-tight sm:text-6xl">
              Show the portal your&nbsp;item
            </h1>
            <p className="mt-4 max-w-md text-base text-haze sm:text-lg">
              Drop a screenshot of a Path of Exile 2 item. You get a score, a verdict and a crafting path.
            </p>
            <div className="mt-10 w-full">
              <Portal a={a} />
            </div>
            {a.error && <div className="mt-6"><ErrorNote>{a.error}</ErrorNote></div>}
            <p className="mt-8 max-w-sm text-sm text-haze">
              Tip: a tight crop of just the item tooltip reads best.
            </p>
          </section>
        )}
      </main>

      <footer className="border-t border-[rgba(190,180,255,0.15)] px-5 py-6 text-center text-xs text-haze sm:px-8">
        Fan-made, not affiliated with Grinding Gear Games. Runs in your browser — images never leave your device.
      </footer>
    </div>
  )
}

type A = ReturnType<typeof useAppraisal>

/* ---------- Upload portal ---------- */

function Portal({ a, compact = false }: { a: A; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const inputId = useId()
  const { busy, progress, status } = a.scan
  const pct = Math.round(progress * 100)

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(false)
    const f = e.dataTransfer.files?.[0]
    if (f) void a.submitImage(f)
  }

  const size = compact ? 'w-[min(78vw,300px)]' : 'w-[min(82vw,400px)]'
  const C = 2 * Math.PI * 46

  return (
    <div className="flex flex-col items-center">
      <div
        className={`arc-portal ${size} grid place-items-center`}
        data-idle={!busy && !a.imageUrl}
        data-drag={drag}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
      >
        {/* rune rings */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <path id={`${inputId}-ring`} d="M50,50 m-44,0 a44,44 0 1,1 88,0 a44,44 0 1,1 -88,0" />
            <linearGradient id={`${inputId}-grad`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3ee8cf" />
              <stop offset="1" stopColor="#f06ae0" />
            </linearGradient>
          </defs>
          <g className={busy ? 'arc-spin-fast' : 'arc-spin'}>
            <text fontSize="4.4" fill="rgba(200,190,255,0.55)" letterSpacing="1.4">
              <textPath href={`#${inputId}-ring`}>{RUNES.repeat(2)}</textPath>
            </text>
          </g>
          <g className="arc-spin-rev">
            <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(190,180,255,0.25)" strokeWidth="0.3" strokeDasharray="0.6 2.2" />
          </g>
          <circle cx="50" cy="50" r="46" fill="none" stroke="rgba(190,180,255,0.18)" strokeWidth="0.8" />
          {busy && (
            <circle
              cx="50" cy="50" r="46" fill="none" stroke={`url(#${inputId}-grad)`} strokeWidth="1.6"
              strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - progress)}
              transform="rotate(-90 50 50)" style={{ transition: 'stroke-dashoffset 400ms ease', filter: 'drop-shadow(0 0 2px #3ee8cf)' }}
            />
          )}
        </svg>

        <div className="relative z-10 flex aspect-square w-[72%] flex-col items-center justify-center overflow-hidden rounded-full">
          {a.imageUrl ? (
            <>
              <img
                src={a.imageUrl}
                alt="Your item screenshot"
                className={`h-full w-full object-contain p-3 transition ${busy ? 'opacity-40 blur-[1px]' : ''}`}
              />
              {busy && (
                <div className="absolute inset-0 grid place-items-center bg-[rgba(15,11,42,0.55)] text-center" role="status">
                  <div>
                    <div className="text-4xl font-light tabular-nums arc-glow-text text-tealglow">{pct}%</div>
                    <div className="mt-1 px-6 text-sm text-star">{status || 'Scanning'}</div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-4 px-6 text-center">
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="arc-focus rounded-full bg-gradient-to-r from-tealglow to-[#8ff0e0] px-6 py-3 text-sm font-semibold text-night shadow-[0_0_30px_-4px_rgba(62,232,207,0.8)] transition hover:brightness-110"
              >
                Choose a screenshot
              </button>
              <p className="text-sm leading-relaxed text-haze">
                or drop it here, or press <span className="whitespace-nowrap"><kbd className="rounded border border-[rgba(190,180,255,0.4)] px-1.5 py-0.5 text-xs text-star">Ctrl</kbd>
                {' + '}
                <kbd className="rounded border border-[rgba(190,180,255,0.4)] px-1.5 py-0.5 text-xs text-star">V</kbd></span> to paste a screenshot
              </p>
            </div>
          )}
        </div>
        <label htmlFor={inputId} className="sr-only">Upload an item screenshot</label>
        <input
          id={inputId}
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void a.submitImage(f)
            e.target.value = ''
          }}
        />
      </div>
      {busy && (
        <div className="sr-only" aria-live="polite">{status} {pct}%</div>
      )}
    </div>
  )
}

function FixText({ a }: { a: A }) {
  const id = useId()
  if (!a.scannedText) return null
  return (
    <details className="arc-glass group w-full rounded-2xl">
      <summary className="arc-focus cursor-pointer list-none rounded-2xl px-5 py-3 text-sm font-medium text-haze hover:text-star">
        <span className="mr-2 inline-block transition group-open:rotate-90" aria-hidden="true">›</span>
        Fix misread text
      </summary>
      <div className="px-5 pb-5">
        <label htmlFor={id} className="mb-2 block text-xs text-haze">
          Correct any lines the scanner got wrong, then re-check.
        </label>
        <textarea
          id={id}
          value={a.scannedText}
          onChange={(e) => a.setScannedText(e.target.value)}
          rows={10}
          spellCheck={false}
          className="arc-focus w-full resize-y rounded-xl border border-[rgba(190,180,255,0.25)] bg-[rgba(10,7,30,0.6)] p-3 text-xs leading-relaxed text-star"
        />
        <button
          type="button"
          onClick={a.reanalyse}
          className="arc-focus mt-3 rounded-full bg-veil px-5 py-2 text-sm font-medium text-star ring-1 ring-[rgba(62,232,207,0.5)] transition hover:bg-[#35277a]"
        >
          Re-check
        </button>
      </div>
    </details>
  )
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="max-w-md rounded-2xl border border-[rgba(255,143,168,0.5)] bg-[rgba(70,15,40,0.7)] px-4 py-3 text-sm text-[#ffd3dd]">
      {children}
    </p>
  )
}

/* ---------- Price chip ---------- */

function PriceChip({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  let text: string
  if (loading) text = 'Fetching prices'
  else if (prices.isFallback) text = 'Prices are estimates, not live'
  else {
    const h = priceAgeHours(prices)
    const age = h === undefined ? '' : h < 1 ? ', updated under 1h ago' : `, updated ${Math.round(h)}h ago`
    text = `Prices from ${prices.source}${age}`
  }
  const live = !loading && !prices.isFallback
  return (
    <span className="arc-glass inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-star">
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full"
        style={{ background: live ? '#3ee8cf' : '#ffd479', boxShadow: `0 0 8px ${live ? '#3ee8cf' : '#ffd479'}` }}
      />
      {text}
    </span>
  )
}

/* ---------- Results ---------- */

function Results({ analysis: an, prices }: { analysis: Analysis; prices: PriceSnapshot }) {
  const { item } = an
  const nameColour = RARITY_COLOUR[item.rarity] ?? '#f1efff'
  const v = VERDICT[an.verdict]
  const pc = usePriceCheck()
  const costOf = (s: CraftStep) => (s.currency ? prices.exalts[s.currency] : undefined)
  const total = an.steps.reduce((sum, s) => sum + (costOf(s) ?? 0), 0)

  return (
    <div className="arc-reveal flex flex-col gap-6">
      {/* Headline card: name + orb + sigil */}
      <article className="arc-glass arc-glass-hi rounded-[2rem] p-6 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm text-haze">
              {item.rarity} {item.itemClass !== 'Unknown' ? item.itemClass.toLowerCase() : 'item'}
              {item.itemLevel ? `, item level ${item.itemLevel}` : ''}
            </p>
            <h2 className="mt-1 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl" style={{ color: nameColour, textShadow: `0 0 22px ${nameColour}55` }}>
              {item.name ?? item.baseType ?? 'Unnamed item'}
            </h2>
            {item.name && item.baseType && (
              <p className="mt-1 text-lg font-medium" style={{ color: nameColour }}>{item.baseType}</p>
            )}
            {(item.corrupted || item.mirrored) && (
              <p className="mt-2 text-sm text-[#ff8fa8]">{[item.corrupted && 'Corrupted', item.mirrored && 'Mirrored'].filter(Boolean).join(', ')}</p>
            )}
          </div>
          <ScoreOrb score={an.score} />
        </div>

        <div className="mt-6 flex flex-col gap-4 border-t border-[rgba(190,180,255,0.15)] pt-6 sm:flex-row sm:items-start">
          <VerdictSigil sides={v.sides} colour={v.colour} label={v.label} />
          <div className="min-w-0">
            <p className="text-lg font-semibold" style={{ color: v.colour }}>{v.label}</p>
            {an.archetype && <p className="text-sm text-haze">Fits: {an.archetype}</p>}
            <p className="mt-2 max-w-prose leading-relaxed text-star">{an.summary}</p>
          </div>
        </div>
      </article>

      {/* Mods */}
      <article className="arc-glass rounded-3xl p-6 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-xl font-semibold tracking-tight">Modifiers</h3>
          <div className="flex gap-2 text-xs">
            <SlotPill n={an.openPrefixes} label="prefix" />
            <SlotPill n={an.openSuffixes} label="suffix" />
          </div>
        </div>
        {item.implicits.length > 0 && (
          <ul className="mt-4 space-y-1 border-b border-[rgba(190,180,255,0.12)] pb-3 text-sm text-[#c9d4ff]">
            {item.implicits.map((m, i) => <li key={i}>{m.text}</li>)}
          </ul>
        )}
        {an.mods.length === 0 ? (
          <p className="mt-4 text-haze">No explicit modifiers were read from this item.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[rgba(190,180,255,0.1)]">
            {an.mods.map((m, i) => <ModRow key={i} m={m} />)}
          </ul>
        )}
      </article>

      {/* Crafting constellation */}
      {an.steps.length > 0 && (
        <article className="arc-glass rounded-3xl p-6 sm:p-7">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="text-xl font-semibold tracking-tight">Crafting path</h3>
            <p className="text-sm text-haze">
              Total about <span className="font-semibold text-tealglow">{formatExalts(total, prices.divineInExalts)}</span>
            </p>
          </div>
          <ol className="relative mt-6">
            {an.steps.map((s, i) => {
              const cur = s.currency ? getCurrency(s.currency) : undefined
              const cost = costOf(s)
              const last = i === an.steps.length - 1
              return (
                <li key={i} className="relative grid grid-cols-[2.25rem_1fr] gap-4 pb-7 last:pb-0">
                  {!last && <span aria-hidden="true" className="arc-thread absolute left-[1.06rem] top-9 bottom-0 w-px" />}
                  <span className="arc-node relative grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-tealglow to-magenta text-sm font-semibold text-night">
                    {i + 1}
                  </span>
                  <div className="min-w-0 pt-1">
                    <p className="font-semibold">{s.title}</p>
                    <p className="mt-1 max-w-prose text-sm leading-relaxed text-haze">{s.why}</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      {cur && <Chip>{cur.name}{cost !== undefined ? `, ${formatExalts(cost, prices.divineInExalts)}` : ''}</Chip>}
                      <Chip colour={RISK_COLOUR[s.risk]}>{s.risk === 'none' ? 'No risk' : `${cap(s.risk)} risk`}</Chip>
                      {s.successChance !== undefined && <Chip>{Math.round(s.successChance * 100)}% chance</Chip>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </article>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {an.targetMods.length > 0 && (
          <article className="arc-glass rounded-3xl p-6">
            <h3 className="text-lg font-semibold tracking-tight">Mods to aim for</h3>
            <ul className="mt-3 space-y-3">
              {an.targetMods.map((t, i) => (
                <li key={i} className="text-sm">
                  <span className="mr-2 rounded-md bg-[rgba(62,232,207,0.12)] px-1.5 py-0.5 text-xs font-semibold text-tealglow">
                    {t.def.kind === 'prefix' ? 'P' : 'S'}
                  </span>
                  <span className="font-medium">{t.def.template}</span>
                  <p className="mt-0.5 text-haze">{t.reason}</p>
                </li>
              ))}
            </ul>
          </article>
        )}

        <article className="arc-glass rounded-3xl p-6">
          <h3 className="text-lg font-semibold tracking-tight">Selling it</h3>
          {an.tradeTips.length > 0 && (
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-star marker:text-magenta">
              {an.tradeTips.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pc.busy}
              onClick={() => void pc.priceCheck(item, prices.isFallback ? undefined : prices.league)}
              className="arc-focus rounded-full bg-gradient-to-r from-magenta to-[#ff9ff0] px-5 py-2.5 text-sm font-semibold text-night shadow-[0_0_26px_-6px_rgba(240,106,224,0.9)] transition hover:brightness-110 disabled:opacity-60"
            >
              {pc.busy ? 'Opening trade site…' : 'Price check this item'}
            </button>
            <a href={TRADE_HOME} target="_blank" rel="noreferrer" className="arc-focus rounded text-sm text-tealglow underline underline-offset-4">
              Open the trade site
            </a>
          </div>
          {pc.failed && (
            <p className="mt-3 text-sm text-[#ffd3dd]">Couldn't build a search for this item, so the trade site opened without filters.</p>
          )}
        </article>
      </div>

      {an.warnings.length > 0 && (
        <article className="rounded-3xl border border-[rgba(255,212,121,0.4)] bg-[rgba(60,40,20,0.65)] p-6 backdrop-blur-md">
          <h3 className="text-lg font-semibold text-[#ffd479]">Before you spend anything</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#fff1d6]">
            {an.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </article>
      )}
    </div>
  )
}

function ModRow({ m }: { m: ModAssessment }) {
  const kind = m.mod.kind
  const tag = kind === 'prefix' ? 'P' : kind === 'suffix' ? 'S' : '?'
  const colour = RATING_COLOUR[m.rating]
  return (
    <li className="grid grid-cols-[1.75rem_1fr_auto] items-start gap-3 py-3">
      <span
        className="mt-0.5 grid h-6 w-6 place-items-center rounded-md border border-[rgba(190,180,255,0.3)] text-xs font-semibold text-haze"
        title={kind === 'prefix' ? 'Prefix' : kind === 'suffix' ? 'Suffix' : 'Unknown slot'}
      >
        <span aria-hidden="true">{tag}</span>
        <span className="sr-only">{kind === 'prefix' ? 'Prefix' : kind === 'suffix' ? 'Suffix' : 'Unknown slot'}</span>
      </span>
      <div className="min-w-0">
        <p className="text-star">
          {m.mod.text}
          {m.mod.fractured && <span className="ml-2 text-xs text-[#d8c38f]">fractured</span>}
          {m.mod.desecrated && <span className="ml-2 text-xs text-[#ff9fb6]">desecrated</span>}
        </p>
        {m.comment && <p className="mt-0.5 text-sm text-haze">{m.comment}</p>}
      </div>
      <div className="flex items-center gap-2 pt-1 text-xs" style={{ color: colour }}>
        <span className="arc-gem" aria-hidden="true" />
        <span className="font-semibold">{m.mod.tier ? `T${m.mod.tier}` : '—'}</span>
        <span className="hidden text-haze sm:inline">{m.rating}</span>
        <span className="sr-only">{m.mod.tier ? `tier ${m.mod.tier}` : 'tier unknown'}, rated {m.rating}</span>
      </div>
    </li>
  )
}

function ScoreOrb({ score }: { score: number }) {
  const s = Math.max(0, Math.min(100, Math.round(score)))
  const r = 42
  const C = 2 * Math.PI * r
  const gid = useId()
  return (
    <div className="relative h-36 w-36 shrink-0 self-center" role="img" aria-label={`Score ${s} out of 100`}>
      <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
        <defs>
          <radialGradient id={`${gid}-core`} cx="50%" cy="40%" r="60%">
            <stop offset="0" stopColor="rgba(62,232,207,0.45)" />
            <stop offset="0.6" stopColor="rgba(240,106,224,0.18)" />
            <stop offset="1" stopColor="rgba(15,11,42,0)" />
          </radialGradient>
          <linearGradient id={`${gid}-arc`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3ee8cf" />
            <stop offset="1" stopColor="#f06ae0" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="36" fill={`url(#${gid}-core)`} />
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(190,180,255,0.18)" strokeWidth="4" />
        <circle
          cx="50" cy="50" r={r} fill="none" stroke={`url(#${gid}-arc)`} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={C} strokeDashoffset={C * (1 - s / 100)} transform="rotate(-90 50 50)"
          style={{ filter: 'drop-shadow(0 0 3px rgba(62,232,207,0.8))' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="text-4xl font-light leading-none tabular-nums arc-glow-text">{s}</div>
          <div className="mt-1 text-xs text-haze">of 100</div>
        </div>
      </div>
    </div>
  )
}

function VerdictSigil({ sides, colour, label }: { sides: number; colour: string; label: string }) {
  const pts = Array.from({ length: sides }, (_, i) => {
    const ang = (Math.PI * 2 * i) / sides - Math.PI / 2
    return `${50 + 40 * Math.cos(ang)},${50 + 40 * Math.sin(ang)}`
  }).join(' ')
  return (
    <svg viewBox="0 0 100 100" className="h-16 w-16 shrink-0" role="img" aria-label={`Verdict: ${label}`} style={{ filter: `drop-shadow(0 0 8px ${colour})` }}>
      <circle cx="50" cy="50" r="46" fill="none" stroke={colour} strokeOpacity="0.4" strokeWidth="1.5" />
      <polygon points={pts} fill={`${colour}22`} stroke={colour} strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="50" cy="50" r="7" fill={colour} />
    </svg>
  )
}

function SigilMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden="true" style={{ filter: 'drop-shadow(0 0 6px #3ee8cf)' }}>
      <circle cx="16" cy="16" r="13" fill="none" stroke="#3ee8cf" strokeWidth="1.5" />
      <path d="M16 5 L25 21 L7 21 Z" fill="none" stroke="#f06ae0" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="16" cy="16" r="2.5" fill="#f1efff" />
    </svg>
  )
}

function SlotPill({ n, label }: { n: number; label: string }) {
  return (
    <span className="rounded-full border border-[rgba(62,232,207,0.4)] px-3 py-1 text-tealglow">
      {n} open {label}{n === 1 ? '' : 'es'}
    </span>
  )
}

function Chip({ children, colour }: { children: ReactNode; colour?: string }) {
  return (
    <span
      className="rounded-full border px-2.5 py-0.5"
      style={{ color: colour ?? '#e2defd', borderColor: colour ? `${colour}66` : 'rgba(190,180,255,0.3)' }}
    >
      {children}
    </span>
  )
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
