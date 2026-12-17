import './styles.css'
import './market.css'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  analyzeCurrency,
  analyzeMarket,
  biggestMovers,
  blockLabel,
  FLIP_FEE,
  formatPct,
  hourLabel,
  loadPriceHistory,
  topFlips,
  type CurrencyTrend,
  type MarketUnit,
  type PriceHistory,
  type SeriesPoint,
  type TimeBlockKey,
} from '../../lib/market'

/* ---------- constants & small helpers ---------- */

const HOUR = 3_600_000
const DAY = 24 * HOUR
const UP = '#5fd38a'
const DOWN = '#ff6b5a'
const FLAT = '#a4a2ab'
/** Days of data before day/night patterns are worth trusting (4 updates a day). */
const FIRM_DAYS = 3

/** Prices are refreshed every 6 h, at :07 past 03, 09, 15 and 21 UTC. */
function nextUpdate(now: Date): Date {
  for (let d = 0; d < 2; d++) {
    for (const h of [3, 9, 15, 21]) {
      const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + d, h, 7))
      if (t.getTime() > now.getTime()) return t
    }
  }
  return new Date(now.getTime() + 6 * HOUR)
}

function localTime(t: Date): string {
  return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000))
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h < 48) return m && h < 10 ? `${h}h ${m}m` : `${h}h`
  return `${Math.round(h / 24)}d`
}

function ago(hours: number | undefined): string {
  if (hours === undefined) return 'never'
  return hours < 1 / 60 ? 'just now' : `${duration(hours * HOUR)} ago`
}

function trimNum(n: number, digits: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: digits })
}

function fmtPrice(n: number | undefined, unit: MarketUnit): string {
  if (n === undefined || !Number.isFinite(n)) return '–'
  const a = Math.abs(n)
  const digits = a === 0 ? 0 : a < 0.01 ? 4 : a < 0.1 ? 3 : a < 10 ? 2 : a < 100 ? 1 : 0
  return `${trimNum(n, digits)} ${unit === 'exalt' ? 'ex' : 'div'}`
}

function dir(x: number | undefined): 'up' | 'down' | 'flat' {
  if (x === undefined || !Number.isFinite(x) || Math.abs(x) < 0.001) return 'flat'
  return x > 0 ? 'up' : 'down'
}

const BLOCK_WORD: Record<TimeBlockKey, string> = {
  night: 'at night',
  morning: 'in the morning',
  afternoon: 'in the afternoon',
  evening: 'in the evening',
}

const BLOCK_SHORT: Record<TimeBlockKey, string> = {
  night: 'Night',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
}

function blockOfHour(h: number): TimeBlockKey {
  return (['night', 'morning', 'afternoon', 'evening'] as const)[Math.min(3, Math.floor(h / 6))]
}

/** Milliseconds from `now` until the next local `hour`:00. */
function untilHour(now: Date, hour: number): number {
  const t = new Date(now)
  t.setHours(hour, 0, 0, 0)
  if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1)
  return t.getTime() - now.getTime()
}

function flipAdvice(t: CurrencyTrend): string | undefined {
  const { buyBlock, sellBlock } = t.flip
  if (!buyBlock || !sellBlock) return undefined
  if (buyBlock === sellBlock) return `Buy and sell ${BLOCK_WORD[buyBlock]}, a few hours apart`
  return `Buy ${BLOCK_WORD[buyBlock]}, sell ${BLOCK_WORD[sellBlock]}`
}

/* ---------- page ---------- */

type Status = 'loading' | 'ready' | 'missing'

export default function Market() {
  const [history, setHistory] = useState<PriceHistory>()
  const [status, setStatus] = useState<Status>('loading')
  const [unit, setUnit] = useState<MarketUnit>('exalt')
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState<string>()

  useEffect(() => {
    let live = true
    loadPriceHistory().then((h) => {
      if (!live) return
      setHistory(h)
      setStatus(h && h.points.length ? 'ready' : 'missing')
    })
    const tick = window.setInterval(() => setNow(new Date()), 60_000)
    return () => {
      live = false
      window.clearInterval(tick)
    }
  }, [])

  // Re-run the analysis at most every 10 minutes; the clock above still ticks every minute.
  const analysisSlot = Math.floor(now.getTime() / (10 * 60_000))
  const trends = useMemo(
    () => analyzeMarket(history, { unit, now: new Date(analysisSlot * 10 * 60_000) }),
    [history, unit, analysisSlot],
  )
  const divine = useMemo(
    () => (history ? analyzeCurrency(history, 'divine-orb', { unit: 'exalt' }) : undefined),
    [history],
  )

  const selectedTrend =
    trends.find((t) => t.id === selected) ??
    trends.find((t) => t.id === 'divine-orb') ??
    trends.find((t) => t.id === 'chaos-orb') ??
    trends[0]
  const dataDays = divine?.dataDays ?? Math.max(0, ...trends.map((t) => t.dataDays))
  const updates = history?.points.length ?? 0
  const lastPoint = history?.points.at(-1)
  const updatedAt = history?.updatedAt ? new Date(history.updatedAt) : lastPoint ? new Date(lastPoint.t) : undefined
  const next = nextUpdate(now)

  return (
    <div className="forge-root flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
        <p className="font-display text-2xl leading-none tracking-wide text-ash">
          Forge<span className="text-molten">.</span>
          <span className="ml-2 font-cond text-base font-semibold tracking-normal text-steel">Currency market</span>
        </p>
        <div className="mk-seg" role="group" aria-label="Show prices in">
          <button type="button" aria-pressed={unit === 'exalt'} onClick={() => setUnit('exalt')}>Exalts</button>
          <button type="button" aria-pressed={unit === 'divine'} onClick={() => setUnit('divine')}>Divines</button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 pb-24 pt-6 sm:px-8">
        <Hero divine={divine} updatedAt={updatedAt} now={now} next={next} league={history?.league} />

        {status === 'loading' && <p className="text-steel" role="status">Loading price history…</p>}

        {status === 'missing' && (
          <section className="steel mk-card p-6" role="status">
            <h2 className="font-display text-3xl uppercase leading-none text-ash">No price history yet</h2>
            <p className="mt-3 max-w-2xl text-steel">
              The site records currency prices every 6 hours. Once a few updates are in, this page shows what is rising or
              falling and which times of day are cheapest to buy and priciest to sell. Next update at{' '}
              <strong className="text-ash">{localTime(next)}</strong> (in {duration(next.getTime() - now.getTime())}).
            </p>
          </section>
        )}

        {status === 'ready' && (
          <>
            {dataDays < FIRM_DAYS && (
              <p className="mk-card border-dashed bg-slag/60 px-4 py-3 text-sm text-steel" role="note">
                <strong className="text-heat">Early data:</strong> only {trimNum(dataDays, 1)} day{dataDays === 1 ? '' : 's'} of
                data ({updates} update{updates === 1 ? '' : 's'}). Day/night patterns firm up after ~{FIRM_DAYS} days (12
                updates), so treat flip tips as guesses until then.
              </p>
            )}

            <Flips trends={trends} unit={unit} now={now} onPick={setSelected} />
            <Movers trends={trends} unit={unit} onPick={setSelected} />

            <section aria-label="All currency" className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
              <div className="order-2 lg:order-1">
                <CurrencyTable trends={trends} unit={unit} selectedId={selectedTrend?.id} onPick={setSelected} />
              </div>
              <div className="order-1 lg:sticky lg:top-4 lg:order-2">
                {selectedTrend && <Detail t={selectedTrend} unit={unit} now={now} />}
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-iron px-4 py-5 text-center text-sm text-steel sm:px-8">
        Prices from poe.ninja, sampled every 6 hours. Patterns are averages, not promises — the trade spread eats about{' '}
        {formatPct(FLIP_FEE, 0).replace('+', '')} of every flip.
      </footer>
    </div>
  )
}

/* ---------- hero: divine rate + update clock ---------- */

function Hero({ divine, updatedAt, now, next, league }: { divine?: CurrencyTrend; updatedAt?: Date; now: Date; next: Date; league?: string }) {
  return (
    <section aria-label="Divine Orb rate" className="steel mk-card grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-end sm:p-6">
      <div>
        <p className="font-cond text-sm font-bold uppercase tracking-widest text-steel">1 Divine Orb ={league ? ` · ${league}` : ''}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="heat-text font-display text-6xl leading-none tabular-nums sm:text-7xl">
            {divine?.current ? trimNum(divine.current, divine.current >= 100 ? 0 : 1) : '–'}
          </span>
          <span className="font-display text-2xl uppercase text-ash">Exalted</span>
          {divine && <Change value={divine.change24h} label="24h" big />}
        </p>
        {divine?.changeLast && (
          <p className="mt-2 text-sm text-steel">
            Since last update ({trimNum(divine.changeLast.hours, 0)}h earlier): <Change value={divine.changeLast.change} />
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:text-right">
        <dt className="text-steel">Last update</dt>
        <dd className="text-ash tabular-nums">{updatedAt ? `${localTime(updatedAt)} · ${ago((now.getTime() - updatedAt.getTime()) / HOUR)}` : '–'}</dd>
        <dt className="text-steel">Next update</dt>
        <dd className="text-ash tabular-nums">
          {localTime(next)} · in {duration(next.getTime() - now.getTime())}
        </dd>
        <dt className="text-steel">Schedule</dt>
        <dd className="text-ash">every 6 hours</dd>
      </dl>
    </section>
  )
}

/* ---------- change chip ---------- */

function Change({ value, label, big }: { value: number | undefined; label?: string; big?: boolean }) {
  if (value === undefined || !Number.isFinite(value)) {
    return <span className="mk-flat" aria-label={`${label ?? ''} change unknown`}>–</span>
  }
  const d = dir(value)
  const arrow = d === 'up' ? '▲' : d === 'down' ? '▼' : '▬'
  return (
    <span
      className={`mk-${d} inline-flex items-baseline gap-1 tabular-nums ${big ? 'font-cond text-2xl font-bold' : 'font-semibold'}`}
      aria-label={`${d} ${formatPct(Math.abs(value))}${label ? ` over ${label}` : ''}`}
    >
      <span aria-hidden className={big ? 'text-base' : 'text-[0.7em]'}>{arrow}</span>
      <span aria-hidden>{formatPct(value)}</span>
      {label && big && <span aria-hidden className="text-[0.75em] font-semibold text-steel">{label}</span>}
    </span>
  )
}

function TrendTag({ trend }: { trend: CurrencyTrend['trend'] }) {
  const d = trend === 'rising' ? 'up' : trend === 'falling' ? 'down' : 'flat'
  return (
    <span className={`mk-${d} font-cond text-sm font-bold uppercase tracking-wide`}>
      <span aria-hidden>{d === 'up' ? '↗ ' : d === 'down' ? '↘ ' : '→ '}</span>
      {trend}
    </span>
  )
}

function SectionTitle({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <h2 id={id} className="font-display text-3xl uppercase leading-none text-ash">{children}</h2>
      {aside}
    </div>
  )
}

/* ---------- best flips ---------- */

function Flips({ trends, unit, now, onPick }: { trends: CurrencyTrend[]; unit: MarketUnit; now: Date; onPick: (id: string) => void }) {
  const best = topFlips(trends, 6)
  const watch = best.length
    ? []
    : trends
        .filter((t) => t.tradeable && t.flip.buyHour !== undefined && t.flip.expectedMarginPct > FLIP_FEE && t.flip.expectedMarginPct <= 0.3)
        .sort((a, b) => b.flip.expectedMarginPct - a.flip.expectedMarginPct)
        .slice(0, 3)
  const list = best.length ? best : watch

  return (
    <section aria-labelledby="flips-h">
      <SectionTitle id="flips-h" aside={<span className="text-sm text-steel">Your local time · margins before the ~2% spread</span>}>
        Best flips right now
      </SectionTitle>
      {!best.length && (
        <p className="mb-3 text-steel">
          No flip is reliable yet
          {watch.length ? ' — these show a day/night swing, but not on enough days to trust:' : '. Check back after a few more updates.'}
        </p>
      )}
      {list.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((t) => {
            const { buyHour, sellHour, confidence, expectedMarginPct, consistency } = t.flip
            const wait = buyHour !== undefined ? untilHour(now, buyHour) : undefined
            const inBuyBlock = t.flip.buyBlock === blockOfHour(now.getHours())
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onPick(t.id)}
                  className={`steel mk-card block h-full w-full p-4 text-left transition-colors hover:border-molten focus-visible:outline-2 focus-visible:outline-heat ${best.length ? '' : 'opacity-80'}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-cond text-xl font-bold leading-tight text-ash">{t.name}</span>
                    <span className="heat-text font-display text-3xl leading-none tabular-nums" aria-label={`expected margin ${formatPct(expectedMarginPct)}`}>
                      {formatPct(expectedMarginPct)}
                    </span>
                  </span>
                  <span className="mt-1 block text-ash">{flipAdvice(t)}.</span>
                  <span className="mt-1 block text-sm text-steel tabular-nums">
                    ≈ buy around <strong className="mk-up">{hourLabel(buyHour ?? 0)}</strong>, sell around{' '}
                    <strong className="mk-down">{hourLabel(sellHour ?? 0)}</strong> · now {fmtPrice(t.current, unit)}
                  </span>
                  <span className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-sm px-2 py-0.5 font-bold uppercase tracking-wide ${confidence === 'high' ? 'bg-heat text-graphite' : confidence === 'medium' ? 'bg-molten text-graphite' : 'bg-iron text-ash'}`}>
                      {confidence} confidence
                    </span>
                    {consistency !== undefined && (
                      <span className="text-steel">held on {Math.round(consistency * 100)}% of {t.flip.pairedDays} days</span>
                    )}
                    <span className="ml-auto font-semibold text-heat">
                      {inBuyBlock ? 'Buy window is now' : wait !== undefined ? `Next buy window in ${duration(wait)}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/* ---------- movers ---------- */

function Movers({ trends, unit, onPick }: { trends: CurrencyTrend[]; unit: MarketUnit; onPick: (id: string) => void }) {
  const [win, setWin] = useState<'24h' | '7d'>('24h')
  const movers = biggestMovers(trends, 10, win)
  return (
    <section aria-labelledby="movers-h">
      <SectionTitle
        id="movers-h"
        aside={
          <div className="mk-seg" role="group" aria-label="Mover window">
            <button type="button" aria-pressed={win === '24h'} onClick={() => setWin('24h')}>24 hours</button>
            <button type="button" aria-pressed={win === '7d'} onClick={() => setWin('7d')}>7 days</button>
          </div>
        }
      >
        Biggest movers
      </SectionTitle>
      {movers.length === 0 ? (
        <p className="text-steel">Not enough history for a {win === '24h' ? '24-hour' : '7-day'} comparison yet.</p>
      ) : (
        <ol className="grid gap-x-6 sm:grid-cols-2">
          {movers.map((t) => {
            const v = win === '24h' ? t.change24h : t.change7d
            return (
              <li key={t.id} className="border-b border-iron/70">
                <button
                  type="button"
                  onClick={() => onPick(t.id)}
                  className="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-slag focus-visible:outline-2 focus-visible:outline-heat"
                >
                  <span className="min-w-0 flex-1 truncate text-ash">{t.name}</span>
                  <span className="text-sm text-steel tabular-nums">{fmtPrice(t.current, unit)}</span>
                  <span className="w-20 text-right"><Change value={v} label={win} /></span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

/* ---------- table ---------- */

type SortKey = 'name' | 'price' | 'last' | '24h' | '7d'

function CurrencyTable({ trends, unit, selectedId, onPick }: { trends: CurrencyTrend[]; unit: MarketUnit; selectedId?: string; onPick: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'price', desc: true })

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const val = (t: CurrencyTrend): number | string | undefined =>
      sort.key === 'name' ? t.name : sort.key === 'price' ? t.current : sort.key === 'last' ? t.changeLast?.change : sort.key === '24h' ? t.change24h : t.change7d
    return trends
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.id.includes(q))
      .sort((a, b) => {
        const x = val(a)
        const y = val(b)
        if (x === undefined) return y === undefined ? 0 : 1
        if (y === undefined) return -1
        const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)
        return sort.desc ? -c : c
      })
  }, [trends, query, sort])

  const head = (key: SortKey, label: string, cls = '') => {
    const active = sort.key === key
    return (
      <th className={cls} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          type="button"
          className="uppercase hover:text-ash focus-visible:outline-2 focus-visible:outline-heat"
          onClick={() => setSort({ key, desc: active ? !sort.desc : key !== 'name' })}
        >
          {label}
          <span aria-hidden className={active ? 'text-heat' : 'opacity-30'}>{active ? (sort.desc ? ' ▼' : ' ▲') : ' ↕'}</span>
        </button>
      </th>
    )
  }

  return (
    <div>
      <SectionTitle id="all-h" aside={<span className="text-sm text-steel">{rows.length} of {trends.length}</span>}>
        All currency
      </SectionTitle>
      <label className="mb-3 block">
        <span className="sr-only">Search currency</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search: chaos, omen, essence…"
          className="w-full rounded-sm border border-iron bg-slag px-3 py-2 text-ash placeholder:text-steel/70 focus:border-heat focus:outline-none"
        />
      </label>
      <div className="mk-card mk-scroll">
        <table className="mk-table" aria-labelledby="all-h">
          <caption className="sr-only">Currency prices in {unit === 'exalt' ? 'Exalted' : 'Divine'} Orbs. Pick a currency for details.</caption>
          <thead>
            <tr>
              {head('name', 'Currency')}
              {head('price', 'Price')}
              {head('last', 'Last upd.', 'mk-hide-sm')}
              {head('24h', '24h')}
              {head('7d', '7d', 'mk-hide-sm')}
              <th className="mk-hide-sm">Trend</th>
              <th className="mk-hide-sm">7 days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} data-selected={t.id === selectedId} onClick={() => onPick(t.id)}>
                <td className="max-w-[14rem]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onPick(t.id)
                    }}
                    aria-pressed={t.id === selectedId}
                    className="block max-w-full truncate text-left text-ash hover:text-heat focus-visible:outline-2 focus-visible:outline-heat"
                  >
                    {t.name}
                  </button>
                </td>
                <td className="text-ash">{fmtPrice(t.current, unit)}</td>
                <td className="mk-hide-sm" title={t.changeLast ? `vs ${trimNum(t.changeLast.hours, 0)}h earlier` : undefined}>
                  <Change value={t.changeLast?.change} label="last update" />
                </td>
                <td><Change value={t.change24h} label="24h" /></td>
                <td className="mk-hide-sm"><Change value={t.change7d} label="7d" /></td>
                <td className="mk-hide-sm"><TrendTag trend={t.trend} /></td>
                <td className="mk-hide-sm"><Sparkline series={t.series} /></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-steel">No currency matches “{query}”.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Sparkline({ series }: { series: SeriesPoint[] }) {
  const last = series.at(-1)
  if (!last || series.length < 2) return <span className="text-steel">–</span>
  const from = last.t.getTime() - 7 * DAY
  const pts = series.filter((p) => p.t.getTime() >= from)
  if (pts.length < 2) return <span className="text-steel">–</span>
  const W = 88
  const H = 24
  const t0 = pts[0].t.getTime()
  const span = Math.max(1, last.t.getTime() - t0)
  const lo = Math.min(...pts.map((p) => p.price))
  const hi = Math.max(...pts.map((p) => p.price))
  const range = hi - lo || 1
  const d = pts.map((p) => `${(((p.t.getTime() - t0) / span) * W).toFixed(1)},${(H - 2 - ((p.price - lo) / range) * (H - 4)).toFixed(1)}`).join(' ')
  const change = last.price / pts[0].price - 1
  const c = dir(change) === 'up' ? UP : dir(change) === 'down' ? DOWN : FLAT
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden className="inline-block align-middle">
      <polyline points={d} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

/* ---------- detail panel ---------- */

function Detail({ t, unit, now }: { t: CurrencyTrend; unit: MarketUnit; now: Date }) {
  const ref = useRef<HTMLElement>(null)
  const lastId = useRef(t.id)
  useEffect(() => {
    if (lastId.current === t.id) return
    lastId.current = t.id
    // On narrow screens the panel sits above the table: bring it into view when the pick changes.
    if (window.matchMedia('(max-width: 1023px)').matches) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [t.id])

  const lowData = t.dataDays < FIRM_DAYS
  return (
    <section ref={ref} aria-labelledby="detail-h" className="steel mk-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="detail-h" className="font-display text-3xl uppercase leading-none text-ash">{t.name}</h2>
        <TrendTag trend={t.trend} />
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="heat-text font-display text-4xl leading-none tabular-nums">{fmtPrice(t.current, unit)}</span>
        <span className="text-sm text-steel">24h <Change value={t.change24h} label="24h" /></span>
        <span className="text-sm text-steel">7d <Change value={t.change7d} label="7d" /></span>
      </p>
      <p className="mt-1 text-xs text-steel">
        {t.changeLast ? (
          <>Since last update ({trimNum(t.changeLast.hours, 0)}h earlier): <Change value={t.changeLast.change} /> · </>
        ) : null}
        priced {ago(t.ageHours)}
      </p>

      <h3 className="mt-5 font-cond text-sm font-bold uppercase tracking-widest text-steel">Price over time</h3>
      <PriceChart t={t} unit={unit} />
      <p className="mt-1 flex items-center gap-2 text-xs text-steel">
        <span aria-hidden className="inline-block h-3 w-4 rounded-sm bg-[#0b0a0e] ring-1 ring-iron" /> shaded = night (18:00–06:00 your time)
      </p>

      <h3 className="mt-5 font-cond text-sm font-bold uppercase tracking-widest text-steel">Time of day (vs. daily average)</h3>
      <BlockChart t={t} now={now} />
      <p className="mt-3 text-ash">{patternSentence(t)}</p>
      {lowData && (
        <p className="mt-2 text-sm text-steel" role="note">
          Only {trimNum(t.dataDays, 1)} day{t.dataDays === 1 ? '' : 's'} of data ({t.points} update{t.points === 1 ? '' : 's'}) — patterns
          firm up after ~{FIRM_DAYS} days (12 updates).
        </p>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-iron pt-3 text-sm sm:grid-cols-4">
        <Stat label="7d low" value={fmtPrice(t.min7d, unit)} />
        <Stat label="7d high" value={fmtPrice(t.max7d, unit)} />
        <Stat label="Typical move" value={t.volatility !== undefined ? `±${formatPct(t.volatility).replace(/^[+-]/, '')}` : '–'} />
        <Stat label="Updates" value={`${t.points} · ${trimNum(t.dataDays, 1)}d`} />
      </dl>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-steel">{label}</dt>
      <dd className="text-ash tabular-nums">{value}</dd>
    </div>
  )
}

function patternSentence(t: CurrencyTrend): string {
  const { buyHour, sellHour, buyBlock, sellBlock, confidence, worthIt } = t.flip
  if (buyHour === undefined || sellHour === undefined || !buyBlock || !sellBlock || buyHour === sellHour) {
    return `Not enough history yet to see when ${t.name} is cheap or pricey — each price needs about half a day of data on both sides.`
  }
  const swing = formatPct(t.daySwing).replace('+', '')
  let s = `${t.name} is usually cheapest ${BLOCK_WORD[buyBlock]} (around ${hourLabel(buyHour)}) and priciest ${BLOCK_WORD[sellBlock]} (around ${hourLabel(sellHour)}), ≈${swing} swing.`
  if (worthIt) s += ` ${flipAdvice(t)}.`
  else if (t.daySwing <= FLIP_FEE) s += ` That is smaller than the ~2% trading spread, so timing alone won't pay.`
  else if (confidence === 'low') s += ` ${flipAdvice(t)} looks promising, but the pattern hasn't held on enough days to trust yet.`
  return s
}

/* ---------- charts ---------- */

function PriceChart({ t, unit }: { t: CurrencyTrend; unit: MarketUnit }) {
  const [range, setRange] = useState<'7d' | 'all'>('7d')
  const all = t.series
  const last = all.at(-1)
  if (!last || all.length < 2) {
    return <p className="py-8 text-center text-sm text-steel">Only {all.length} price so far — the chart appears after the next update.</p>
  }
  const cutoff = range === '7d' ? last.t.getTime() - 7 * DAY : -Infinity
  const pts = all.filter((p) => p.t.getTime() >= cutoff)
  const series = pts.length >= 2 ? pts : all

  const W = 560
  const H = 200
  const L = 52
  const R = 8
  const T = 10
  const B = 24
  const t0 = series[0].t.getTime()
  const t1 = last.t.getTime()
  const span = Math.max(HOUR, t1 - t0)
  const lo0 = Math.min(...series.map((p) => p.price))
  const hi0 = Math.max(...series.map((p) => p.price))
  const pad = (hi0 - lo0) * 0.1 || hi0 * 0.02 || 1
  const lo = lo0 - pad
  const hi = hi0 + pad
  const x = (ms: number) => L + ((ms - t0) / span) * (W - L - R)
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)

  // Night bands: local 18:00 → 06:00.
  const bands: { a: number; b: number }[] = []
  const start = new Date(t0)
  start.setDate(start.getDate() - 1)
  start.setHours(18, 0, 0, 0)
  while (start.getTime() < t1) {
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    end.setHours(6, 0, 0, 0)
    const a = Math.max(t0, start.getTime())
    const b = Math.min(t1, end.getTime())
    if (b > a) bands.push({ a, b })
    start.setDate(start.getDate() + 1)
    start.setHours(18, 0, 0, 0)
  }

  // Day ticks at local midnights, thinned to ~7 labels.
  const ticks: number[] = []
  const mid = new Date(t0)
  mid.setHours(0, 0, 0, 0)
  mid.setDate(mid.getDate() + 1)
  while (mid.getTime() <= t1) {
    ticks.push(mid.getTime())
    mid.setDate(mid.getDate() + 1)
  }
  const step = Math.max(1, Math.ceil(ticks.length / 7))

  const yTicks = hi0 > lo0 ? [lo0, (lo0 + hi0) / 2, hi0] : [lo0]
  const line = series.map((p) => `${x(p.t.getTime()).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ')
  const change = last.price / series[0].price - 1
  const color = dir(change) === 'up' ? UP : dir(change) === 'down' ? DOWN : '#ffc23d'

  return (
    <div>
      <div className="mt-1 flex justify-end">
        <div className="mk-seg" role="group" aria-label="Chart range">
          <button type="button" aria-pressed={range === '7d'} onClick={() => setRange('7d')}>7 days</button>
          <button type="button" aria-pressed={range === 'all'} onClick={() => setRange('all')}>All</button>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mk-chart mt-2 h-auto w-full"
        role="img"
        aria-label={`${t.name} price went from ${fmtPrice(series[0].price, unit)} to ${fmtPrice(last.price, unit)}, ${formatPct(change)} over the shown range.`}
      >
        {bands.map((b, i) => (
          <rect key={i} x={x(b.a)} y={T} width={Math.max(0, x(b.b) - x(b.a))} height={H - T - B} fill="#0b0a0e" opacity="0.75" />
        ))}
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#34313a" strokeDasharray="2 4" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end">{fmtPrice(v, unit).replace(/ (ex|div)$/, '')}</text>
          </g>
        ))}
        {ticks.map((ms, i) =>
          i % step === 0 ? (
            <text key={ms} x={x(ms)} y={H - 6} textAnchor="middle">
              {new Date(ms).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
            </text>
          ) : null,
        )}
        <polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {series.length <= 60 && series.map((p) => <circle key={p.t.getTime()} cx={x(p.t.getTime())} cy={y(p.price)} r="2" fill={color} />)}
        <circle cx={x(t1)} cy={y(last.price)} r="4" fill="#fff4d6" stroke={color} strokeWidth="2" />
      </svg>
    </div>
  )
}

function BlockChart({ t, now }: { t: CurrencyTrend; now: Date }) {
  const blocks = t.timeBlocks
  const hasData = blocks.some((b) => b.samples > 0)
  const maxAbs = Math.max(0.005, ...blocks.map((b) => Math.abs(b.avgDeviation)))
  const nowBlock = blockOfHour(now.getHours())
  const W = 560
  const H = 160
  const mid = 70
  const half = 48
  const colW = W / 4

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mk-chart mt-2 h-auto w-full"
      role="img"
      aria-label={
        hasData
          ? `Average price by time of day versus the daily average: ${blocks.map((b) => `${blockLabel(b.key)} ${b.samples ? formatPct(b.avgDeviation) : 'no data'}`).join(', ')}.`
          : 'No time-of-day data yet.'
      }
    >
      <line x1="0" x2={W} y1={mid} y2={mid} stroke="#34313a" />
      {blocks.map((b, i) => {
        const isBuy = t.flip.buyBlock === b.key
        const isSell = t.flip.sellBlock === b.key && !isBuy
        const h = b.samples ? (Math.abs(b.avgDeviation) / maxAbs) * half : 0
        const up = b.avgDeviation >= 0
        const fill = isBuy ? UP : isSell ? DOWN : '#56525e'
        const cx = i * colW + colW / 2
        const bw = colW * 0.5
        return (
          <g key={b.key}>
            {b.key === nowBlock && <rect x={i * colW + 4} y="2" width={colW - 8} height={H - 4} fill="#ffc23d" opacity="0.07" rx="2" />}
            {b.samples > 0 ? (
              <rect x={cx - bw / 2} y={up ? mid - h : mid} width={bw} height={Math.max(1, h)} fill={fill} rx="1" />
            ) : (
              <text x={cx} y={mid - 6} textAnchor="middle">no data</text>
            )}
            {b.samples > 0 && (
              <text x={cx} y={up ? mid - h - 5 : mid + h + 13} textAnchor="middle" style={{ fill: '#ece6dc' }}>
                {formatPct(b.avgDeviation)}
              </text>
            )}
            <text x={cx} y={H - 24} textAnchor="middle" style={{ fill: '#ece6dc', fontWeight: 700 }}>
              {BLOCK_SHORT[b.key]}
              {b.key === nowBlock ? ' · now' : ''}
            </text>
            <text x={cx} y={H - 8} textAnchor="middle">
              {String(b.startHour).padStart(2, '0')}–{String(b.endHour).padStart(2, '0')}
              {isBuy ? ' · BUY' : isSell ? ' · SELL' : ''}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
