import './styles.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAppraisal, type Analysis, type PriceSnapshot } from '../../hooks/useAppraisal'
import { usePriceCheck, TRADE_HOME } from '../../hooks/usePriceCheck'
import { formatExalts, priceAgeHours } from '../../lib/prices'
import { getCurrency } from '../../data/currency'
import type { CraftStep, ModAssessment, Rarity, Verdict } from '../../lib/types'

const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap'

function useFont() {
  useEffect(() => {
    if (document.querySelector(`link[href="${FONT_HREF}"]`)) return
    const l = document.createElement('link')
    l.rel = 'stylesheet'
    l.href = FONT_HREF
    document.head.appendChild(l)
  }, [])
}

export default function App() {
  useFont()
  const a = useAppraisal()
  const hasImage = !!a.imageUrl

  useEffect(() => {
    document.title = 'Item scanner for Path of Exile 2'
  }, [])

  return (
    <div className="min-h-dvh bg-bg font-sans text-ink">
      <header className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-5 pt-6 pb-2">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-accent text-accent-ink shadow-sheet">
            <ScanIcon className="size-5" />
          </span>
          <span className="text-[15px] font-extrabold tracking-tight">Item scanner</span>
        </div>
        <PriceChip prices={a.prices} loading={a.pricesLoading} />
      </header>

      <main className="mx-auto max-w-2xl px-5 pb-10">
        {!hasImage && <Upload onFile={a.submitImage} error={a.error} />}

        {hasImage && (
          <div className="mt-6 space-y-4">
            <ScanCard
              imageUrl={a.imageUrl!}
              busy={a.scan.busy}
              progress={a.scan.progress}
              status={a.scan.status}
              onReset={a.reset}
              onFile={a.submitImage}
            />

            {a.error && <ErrorNote>{a.error}</ErrorNote>}

            {!a.scan.busy && (a.scannedText || a.analysis) && (
              <FixText text={a.scannedText} onChange={a.setScannedText} onRecheck={a.reanalyse} />
            )}

            {a.analysis && <Results key={a.analysis.item.rawText} analysis={a.analysis} prices={a.prices} />}
          </div>
        )}
      </main>

      <footer className="mx-auto max-w-2xl px-5 pb-10 text-center text-[13px] leading-relaxed text-muted">
        Fan-made, not affiliated with Grinding Gear Games.
        <br className="sm:hidden" /> Runs in your browser — images never leave your device.
      </footer>
    </div>
  )
}

/* ---------- Price status ---------- */

function PriceChip({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  let label: string
  let live = false
  if (loading) label = 'Loading prices'
  else if (prices.isFallback) label = 'Price estimates, not live'
  else {
    const h = priceAgeHours(prices)
    const age = h === undefined ? '' : h < 1 ? ', updated just now' : `, updated ${Math.round(h)}h ago`
    label = `${prices.source}${age}`
    live = true
  }
  return (
    <span
      className="inline-flex min-w-0 items-center gap-2 rounded-full border border-line bg-sheet px-3 py-1.5 text-[12.5px] font-semibold text-muted"
      title={prices.league ? `League: ${prices.league}` : undefined}
    >
      <span
        aria-hidden
        className={`size-2 shrink-0 rounded-full ${loading ? 'bg-muted animate-pulse' : live ? 'bg-good' : 'bg-warn'}`}
      />
      <span className="truncate">{label}</span>
    </span>
  )
}

/* ---------- Upload ---------- */

function Upload({ onFile, error }: { onFile: (b: Blob) => void; error?: string }) {
  const pick = useRef<HTMLInputElement>(null)
  const cam = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const take = (files: FileList | null) => {
    const f = files?.[0]
    if (f) onFile(f)
  }

  return (
    <section aria-labelledby="up-title" className="mt-8 sm:mt-14">
      <h1 id="up-title" className="text-center text-[28px] leading-tight font-extrabold tracking-tight text-balance sm:text-[34px]">
        Scan an item, get a verdict
      </h1>
      <p className="mx-auto mt-3 max-w-md text-center text-[15.5px] leading-relaxed text-muted text-pretty">
        Upload a screenshot or photo of the item tooltip. You'll see what it's worth keeping, what to craft next and what it costs.
      </p>

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
        className={`mt-8 rounded-[28px] border-2 border-dashed bg-sheet p-8 text-center shadow-sheet transition-colors sm:p-12 ${
          over ? 'border-accent bg-accent-soft' : 'border-line'
        }`}
      >
        <div aria-hidden className="mx-auto grid size-20 place-items-center rounded-[24px] bg-accent-soft text-accent">
          <CameraIcon className="size-9" />
        </div>
        <p className="mt-5 text-[17px] font-bold">{over ? 'Drop to scan' : 'Drop your item picture here'}</p>
        <p className="mt-1 text-[14px] text-muted">
          or press <Kbd>Ctrl</Kbd> + <Kbd>V</Kbd> to paste a screenshot
        </p>

        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => pick.current?.click()}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-bold text-accent-ink transition hover:brightness-110 active:scale-[0.98] sm:w-auto"
          >
            <UploadIcon className="size-5" /> Choose image
          </button>
          <button
            type="button"
            onClick={() => cam.current?.click()}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line bg-sheet px-6 text-[15px] font-bold transition hover:bg-sunk sm:hidden"
          >
            <CameraIcon className="size-5" /> Take a photo
          </button>
        </div>
        <input ref={pick} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose an item image" onChange={(e) => { take(e.target.files); e.target.value = '' }} />
        <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a photo of the item" onChange={(e) => { take(e.target.files); e.target.value = '' }} />
      </div>

      {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}

      <div className="mt-6 flex items-start gap-3 rounded-2xl bg-sunk px-4 py-3.5 text-[14px] leading-relaxed text-muted">
        <CropIcon className="mt-0.5 size-5 shrink-0 text-accent" />
        <p>
          <span className="font-bold text-ink">Best results:</span> crop tightly around the item tooltip, from the name down to the last mod. Hold Alt in game for full mod details.
        </p>
      </div>
    </section>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-line bg-sunk px-1.5 py-0.5 font-sans text-[12px] font-bold text-ink">{children}</kbd>
  )
}

/* ---------- Scan ---------- */

function ScanCard(props: {
  imageUrl: string
  busy: boolean
  progress: number
  status: string
  onReset: () => void
  onFile: (b: Blob) => void
}) {
  const pct = Math.round(props.progress * 100)
  return (
    <section aria-label="Your item picture" className="rounded-[28px] bg-sheet p-5 shadow-sheet sm:p-6">
      <div className="flex justify-center px-2 pt-2">
        <div className="finder max-w-full">
          <span className="finder-b" aria-hidden />
          <div className="relative overflow-hidden rounded-2xl bg-sunk">
            <img
              src={props.imageUrl}
              alt="The item picture you uploaded"
              className={`block max-h-[360px] w-auto max-w-full object-contain transition ${props.busy ? 'opacity-80' : ''}`}
            />
            {props.busy && <div className="beam" aria-hidden />}
          </div>
        </div>
      </div>

      <div className="mt-5" aria-live="polite">
        {props.busy ? (
          <>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="font-bold">{props.status || 'Reading the item'}…</span>
              <span className="num font-bold text-accent">{pct}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Scan progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="mt-2 h-2 overflow-hidden rounded-full bg-sunk"
            >
              <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(4, pct)}%` }} />
            </div>
            <p className="mt-2 text-[13px] text-muted">The first scan downloads the text reader, so it can take a little longer.</p>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[14px] font-semibold text-muted">Scan finished</span>
            <button
              type="button"
              onClick={props.onReset}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-sheet px-5 text-[14px] font-bold transition hover:bg-sunk"
            >
              <CameraIcon className="size-4" /> Scan another item
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl bg-bad-soft px-4 py-3.5 text-[14.5px] font-semibold leading-relaxed text-bad">
      <AlertIcon className="mt-0.5 size-5 shrink-0" />
      <p>{children}</p>
    </div>
  )
}

function FixText({ text, onChange, onRecheck }: { text: string; onChange: (s: string) => void; onRecheck: () => void }) {
  return (
    <details className="group rounded-[22px] bg-sheet shadow-sheet">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-[22px] px-5 py-4 text-[14.5px] font-bold">
        <span className="flex items-center gap-2.5">
          <PencilIcon className="size-4 text-accent" /> Fix misread text
        </span>
        <ChevronIcon className="chev size-4 text-muted transition-transform" />
      </summary>
      <div className="px-5 pb-5">
        <label htmlFor="scanned" className="text-[13.5px] text-muted">
          This is what the scanner read. Correct any wrong numbers or words, then check again.
        </label>
        <textarea
          id="scanned"
          value={text}
          onChange={(e) => onChange(e.target.value)}
          rows={9}
          spellCheck={false}
          className="mt-2 block w-full resize-y rounded-2xl border border-line bg-sunk p-3.5 font-sans text-[13.5px] leading-relaxed text-ink"
        />
        <button
          type="button"
          onClick={onRecheck}
          className="mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-bold text-accent-ink transition hover:brightness-110"
        >
          Re-check
        </button>
      </div>
    </details>
  )
}

/* ---------- Results ---------- */

const RARITY_VAR: Partial<Record<Rarity, string>> = {
  Normal: 'var(--r-normal)',
  Magic: 'var(--r-magic)',
  Rare: 'var(--r-rare)',
  Unique: 'var(--r-unique)',
}

const VERDICT: Record<Verdict, { label: string; cls: string; ring: string }> = {
  vendor: { label: 'Vendor it', cls: 'bg-sunk text-muted', ring: 'var(--muted)' },
  'sell-as-is': { label: 'Sell as is', cls: 'bg-good-soft text-good', ring: 'var(--good)' },
  craft: { label: 'Worth crafting', cls: 'bg-accent-soft text-accent', ring: 'var(--accent)' },
  premium: { label: 'Premium item', cls: 'bg-violet-soft text-violet', ring: 'var(--violet)' },
}

function Results({ analysis: x, prices }: { analysis: Analysis; prices: PriceSnapshot }) {
  const item = x.item
  const v = VERDICT[x.verdict]
  const tone = RARITY_VAR[item.rarity] ?? 'var(--ink)'
  const title = item.name ?? item.baseType ?? 'Unnamed item'
  const sub = item.name && item.baseType ? item.baseType : undefined
  const pc = usePriceCheck()

  const costed = x.steps.filter((s) => s.currency)
  const total = costed.reduce((sum, s) => sum + (prices.exalts[s.currency!] ?? 0), 0)

  const affixes = x.mods.filter((m) => m.mod.kind === 'prefix' || m.mod.kind === 'suffix' || m.mod.kind === 'unknown')
  const other = x.mods.filter((m) => !affixes.includes(m))

  const meta = [
    item.rarity !== 'Unknown' ? item.rarity : undefined,
    item.itemClass !== 'Unknown' ? item.itemClass : undefined,
    item.itemLevel ? `Item level ${item.itemLevel}` : undefined,
  ].filter(Boolean) as string[]

  return (
    <div className="space-y-4">
      {/* Verdict sheet */}
      <section aria-labelledby="item-name" className="rise overflow-hidden rounded-[28px] bg-sheet shadow-sheet">
        <div className="h-1.5" style={{ background: tone }} aria-hidden />
        <div className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-7">
          <ScoreRing score={x.score} color={v.ring} />
          <div className="min-w-0 flex-1">
            <span className={`inline-flex items-center rounded-full px-3 py-1 text-[13px] font-extrabold ${v.cls}`}>{v.label}</span>
            <h2 id="item-name" className="mt-3 text-[24px] leading-tight font-extrabold tracking-tight text-balance" style={{ color: tone }}>
              {title}
            </h2>
            {sub && <p className="mt-0.5 text-[15px] font-semibold">{sub}</p>}
            {meta.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {meta.map((m) => (
                  <li key={m} className="rounded-full bg-sunk px-2.5 py-0.5 text-[12.5px] font-semibold text-muted">{m}</li>
                ))}
                {item.corrupted && <li className="rounded-full bg-bad-soft px-2.5 py-0.5 text-[12.5px] font-bold text-bad">Corrupted</li>}
              </ul>
            )}
          </div>
        </div>
        <div className="border-t border-line px-6 py-5 sm:px-7">
          <p className="max-w-[62ch] text-[15.5px] leading-relaxed text-pretty">{x.summary}</p>
          {x.archetype && (
            <p className="mt-3 text-[14px] text-muted">
              Best fit: <span className="font-bold text-ink">{x.archetype}</span>
            </p>
          )}
        </div>
        <div className="grid grid-cols-2 border-t border-line">
          <Slot label="Open prefixes" n={x.openPrefixes} />
          <Slot label="Open suffixes" n={x.openSuffixes} divider />
        </div>
      </section>

      {/* Warnings */}
      {x.warnings.length > 0 && (
        <section aria-label="Warnings" className="rise rounded-[22px] bg-warn-soft px-5 py-4" style={{ animationDelay: '60ms' }}>
          <ul className="space-y-2">
            {x.warnings.map((w, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[14.5px] font-semibold leading-relaxed text-warn">
                <AlertIcon className="mt-0.5 size-[18px] shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Mods */}
      <Sheet title="Modifiers" delay={120}>
        {other.length > 0 && <ModList mods={other} />}
        {affixes.length > 0 ? (
          <ModList mods={affixes} />
        ) : (
          <p className="px-6 pb-5 text-[14.5px] text-muted">No prefixes or suffixes were read from this item.</p>
        )}
      </Sheet>

      {/* Plan */}
      {x.steps.length > 0 && (
        <Sheet
          title="Crafting plan"
          delay={180}
          aside={
            costed.length > 0 ? (
              <span className="num text-[14px] text-muted">
                Total <span className="font-extrabold text-ink">{formatExalts(total, prices.divineInExalts)}</span>
              </span>
            ) : undefined
          }
        >
          <ol className="px-6 pb-6">
            {x.steps.map((s, i) => (
              <Step key={i} n={i + 1} last={i === x.steps.length - 1} step={s} prices={prices} />
            ))}
          </ol>
        </Sheet>
      )}

      {/* Targets */}
      {x.targetMods.length > 0 && (
        <Sheet title="Mods to aim for" delay={240}>
          <ul className="divide-y divide-line px-6 pb-2">
            {x.targetMods.map((t) => (
              <li key={t.def.id} className="flex items-start gap-3 py-3.5">
                <KindBadge kind={t.def.kind} />
                <div className="min-w-0">
                  <p className="text-[15px] font-bold">{t.def.template}</p>
                  <p className="mt-0.5 text-[14px] leading-relaxed text-muted">{t.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {/* Trade */}
      <Sheet title="Price it on the trade site" delay={300}>
        <div className="px-6 pb-6">
          {x.tradeTips.length > 0 && (
            <ul className="mb-5 space-y-2">
              {x.tradeTips.map((t, i) => (
                <li key={i} className="flex items-start gap-2.5 text-[14.5px] leading-relaxed">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              disabled={pc.busy}
              onClick={() => void pc.priceCheck(item, prices.isFallback ? undefined : prices.league)}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-bold text-accent-ink transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
            >
              <SearchIcon className="size-5" /> {pc.busy ? 'Opening trade search…' : 'Price check this item'}
            </button>
            <a
              href={TRADE_HOME}
              target="_blank"
              rel="noopener noreferrer"
              className="text-center text-[14px] font-bold text-accent underline decoration-2 underline-offset-4 sm:ml-2"
            >
              Open the trade site
            </a>
          </div>
          {pc.failed && (
            <p role="status" className="mt-3 text-[13.5px] font-semibold text-bad">
              Couldn't build a search for this item, so the plain trade site opened instead.
            </p>
          )}
        </div>
      </Sheet>
    </div>
  )
}

function Slot({ label, n, divider }: { label: string; n: number; divider?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-2 px-6 py-4 sm:px-7 ${divider ? 'border-l border-line' : ''}`}>
      <span className="text-[13.5px] font-semibold text-muted">{label}</span>
      <span className="flex items-center gap-2">
        <span aria-hidden className="flex gap-1">
          {Array.from({ length: 3 }, (_, i) => (
            <span key={i} className={`h-2.5 w-4 rounded-full ${i < n ? 'bg-accent' : 'bg-sunk'}`} />
          ))}
        </span>
        <span className="num text-[17px] font-extrabold">{n}</span>
      </span>
    </div>
  )
}

function Sheet({ title, aside, delay = 0, children }: { title: string; aside?: ReactNode; delay?: number; children: ReactNode }) {
  const id = `h-${title.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className="rise rounded-[28px] bg-sheet shadow-sheet" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-6 pt-5 pb-3">
        <h3 id={id} className="text-[17px] font-extrabold tracking-tight">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

function ScoreRing({ score, color }: { score: number; color: string }) {
  const s = Math.max(0, Math.min(100, Math.round(score)))
  const r = 52
  const c = 2 * Math.PI * r
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(s))
    return () => cancelAnimationFrame(id)
  }, [s])
  return (
    <div className="relative size-[132px] shrink-0 self-center" role="img" aria-label={`Score ${s} out of 100`}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--sunk)" strokeWidth="10" />
        <circle
          className="ring-fill"
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - shown / 100)}
        />
      </svg>
      <div aria-hidden className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="num text-[38px] leading-none font-extrabold tracking-tight">{s}</div>
          <div className="mt-1 text-[12px] font-semibold text-muted">of 100</div>
        </div>
      </div>
    </div>
  )
}

const RATING: Record<ModAssessment['rating'], { label: string; cls: string }> = {
  great: { label: 'Great', cls: 'text-good' },
  good: { label: 'Good', cls: 'text-accent' },
  ok: { label: 'OK', cls: 'text-muted' },
  filler: { label: 'Filler', cls: 'text-muted' },
  unknown: { label: 'Unrecognised', cls: 'text-muted' },
}

function ModList({ mods }: { mods: ModAssessment[] }) {
  return (
    <ul className="divide-y divide-line border-t border-line">
      {mods.map((m, i) => (
        <li key={i} className="flex items-start gap-3 px-6 py-3.5">
          <KindBadge kind={m.mod.kind} />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold leading-snug">
              {m.mod.text}
              {m.mod.fractured && <span className="ml-2 text-[12px] font-bold text-muted">fractured</span>}
              {m.mod.desecrated && <span className="ml-2 text-[12px] font-bold text-violet">desecrated</span>}
            </p>
            {m.comment && <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted">{m.comment}</p>}
            {m.rollQuality !== undefined && (
              <div className="mt-2 flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-sunk" aria-hidden>
                  <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(m.rollQuality)}%` }} />
                </div>
                <span className="num text-[12px] font-semibold text-muted">Roll {Math.round(m.rollQuality)}%</span>
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {m.mod.tier !== undefined && <TierBadge tier={m.mod.tier} />}
            <span className={`text-[12px] font-bold ${RATING[m.rating].cls}`}>{RATING[m.rating].label}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

function KindBadge({ kind }: { kind: string }) {
  const map: Record<string, [string, string]> = {
    prefix: ['P', 'Prefix'],
    suffix: ['S', 'Suffix'],
    implicit: ['I', 'Implicit'],
    enchant: ['E', 'Enchant'],
    rune: ['R', 'Rune'],
    unknown: ['?', 'Unknown type'],
  }
  const [short, long] = map[kind] ?? map.unknown
  const affix = kind === 'prefix' || kind === 'suffix'
  return (
    <span
      title={long}
      className={`grid size-7 shrink-0 place-items-center rounded-lg text-[12.5px] font-extrabold ${
        affix ? 'bg-accent-soft text-accent' : 'bg-sunk text-muted'
      }`}
    >
      <span aria-hidden>{short}</span>
      <span className="sr-only">{long}</span>
    </span>
  )
}

function TierBadge({ tier }: { tier: number }) {
  const cls = tier === 1 ? 'bg-accent text-accent-ink' : tier <= 3 ? 'bg-accent-soft text-accent' : 'bg-sunk text-muted'
  return <span className={`num rounded-full px-2 py-0.5 text-[12px] font-extrabold ${cls}`}>Tier {tier}</span>
}

const RISK: Record<CraftStep['risk'], { label: string; cls: string }> = {
  none: { label: 'No risk', cls: 'bg-good-soft text-good' },
  low: { label: 'Low risk', cls: 'bg-good-soft text-good' },
  medium: { label: 'Medium risk', cls: 'bg-warn-soft text-warn' },
  high: { label: 'High risk', cls: 'bg-bad-soft text-bad' },
}

function Step({ n, last, step, prices }: { n: number; last: boolean; step: CraftStep; prices: PriceSnapshot }) {
  const cur = step.currency ? getCurrency(step.currency) : undefined
  const cost = step.currency ? prices.exalts[step.currency] : undefined
  const estimated = step.currency && prices.estimatedIds?.includes(step.currency)
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span aria-hidden className="absolute top-9 bottom-1 left-[15px] w-0.5 rounded bg-line" />}
      <span className="num relative z-10 grid size-8 shrink-0 place-items-center rounded-full border-2 border-accent bg-sheet text-[13.5px] font-extrabold text-accent">
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[15.5px] font-bold leading-snug">{step.title}</p>
        <p className="mt-1 text-[14px] leading-relaxed text-muted text-pretty">{step.why}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {step.currency && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sheet py-1 pr-3 pl-1 text-[13px] font-bold">
              <span aria-hidden className="grid size-5 place-items-center rounded-full bg-accent-soft text-accent">
                <CoinIcon className="size-3" />
              </span>
              {cur?.name ?? step.currency}
              {cost !== undefined && (
                <span className="num font-semibold text-muted">
                  {formatExalts(cost, prices.divineInExalts)}
                  {estimated ? ' (est.)' : ''}
                </span>
              )}
            </span>
          )}
          <span className={`rounded-full px-2.5 py-1 text-[12.5px] font-bold ${RISK[step.risk].cls}`}>{RISK[step.risk].label}</span>
          {step.successChance !== undefined && (
            <span className="num rounded-full bg-sunk px-2.5 py-1 text-[12.5px] font-bold text-muted">
              {Math.round(step.successChance * 100)}% chance
            </span>
          )}
        </div>
      </div>
    </li>
  )
}

/* ---------- Icons ---------- */

type IP = { className?: string }
const svg = (d: ReactNode) => ({ className }: IP) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    {d}
  </svg>
)
const ScanIcon = svg(<><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M4 12h16" /></>)
const CameraIcon = svg(<><path d="M14.5 4h-5L8 6H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3.5" /></>)
const UploadIcon = svg(<><path d="M12 15V4M7 9l5-5 5 5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>)
const CropIcon = svg(<><path d="M6 2v14a2 2 0 0 0 2 2h14" /><path d="M18 22V8a2 2 0 0 0-2-2H2" /></>)
const AlertIcon = svg(<><circle cx="12" cy="12" r="9" /><path d="M12 8v4.5M12 16h.01" /></>)
const PencilIcon = svg(<><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17z" /></>)
const ChevronIcon = svg(<path d="m6 9 6 6 6-6" />)
const SearchIcon = svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>)
const CoinIcon = svg(<><circle cx="12" cy="12" r="8" /><path d="M12 8v8" /></>)
