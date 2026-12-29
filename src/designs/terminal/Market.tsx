import { CalendarDays, Clock3, Info, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { analyzeMarket, FLIP_FEE, loadPriceHistory, type CurrencyTrend, type MarketUnit, type PriceHistory } from '../../lib/market'
import { CurrencyIcon } from './CurrencyIcon'
import { Change, Empty, Loading, Num, Panel, Spark, Toggle } from './ui'
import { cx, useMediaQuery } from './styles'
import { DetailBody } from './market/Detail'
import { FIRM_DAYS, HOUR, ago, duration, fmtNum, localTime, nextUpdate, recentValues, sortedPlans, trimNum, unitShort, type FlipSort } from './market/helpers'
import { Movers } from './market/Sections'
import { CurrencyTable } from './market/Table'
import { useWatchlist } from './market/useWatchlist'

export default function Market() {
  const [history, setHistory] = useState<PriceHistory | null>()
  const [unit, setUnit] = useState<MarketUnit>('exalt')
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState<string>()
  const [openId, setOpenId] = useState<string>()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'prices' | 'plans'>('prices')
  const [order, setOrder] = useState<FlipSort>('net')
  const planner = view === 'plans'
  const watchlist = useWatchlist()
  const desktop = useMediaQuery('(min-width: 1024px)')
  const detailRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let live = true
    const refresh = async () => {
      const h = await loadPriceHistory()
      if (live) setHistory((previous) => h?.points.length ? h : previous ?? null)
    }
    void refresh()
    // Keep an open planner current through the next data release, even if a request fails.
    const poll = window.setInterval(refresh, 30 * 60_000)
    const tick = window.setInterval(() => setNow(new Date()), 30_000)
    return () => {
      live = false
      window.clearInterval(poll)
      window.clearInterval(tick)
    }
  }, [])

  // Re-run the analysis at most every 10 minutes, even as the countdown changes.
  const analysisSlot = Math.floor(now.getTime() / (10 * 60_000))
  const trends = useMemo(
    () => analyzeMarket(history ?? undefined, { unit, now: new Date(analysisSlot * 10 * 60_000) }),
    [history, unit, analysisSlot],
  )
  const hour = now.getHours()
  const plans = useMemo(() => sortedPlans(trends, order, hour), [trends, order, hour])
  const table = planner ? plans : trends
  const q = query.trim().toLowerCase()
  const { only, ids } = watchlist
  const visible = useMemo(
    () => table.filter((t) => (!only || ids.has(t.id)) && (t.id.includes(q) || t.name.toLowerCase().includes(q))),
    [table, only, ids, q],
  )
  const next = nextUpdate(now)
  if (history === undefined) return <Panel><Loading label="Loading price history" /></Panel>
  if (!history || !trends.length) {
    return (
      <Empty title="No price history available">
        The next update is scheduled for {localTime(next)} local time. Price trends appear once we have several observations.
      </Empty>
    )
  }

  const coreId = unit === 'exalt' ? 'divine-orb' : 'exalted-orb'
  const selectedTrend = planner
    ? visible.find((t) => t.id === selected) ?? visible[0]
    : trends.find((t) => t.id === selected) ?? trends.find((t) => t.id === coreId) ?? trends[0]
  const dataDays = Math.max(...trends.map((t) => t.dataDays))
  const updatedAt = new Date(history.updatedAt ?? history.points[history.points.length - 1].t)
  const age = Math.max(0, (now.getTime() - updatedAt.getTime()) / HOUR)
  const points = history.points.length

  function reveal(id: string) {
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLButtonElement>(`button[data-row="${CSS.escape(id)}"]`)
      row?.closest('tr')?.scrollIntoView({ block: desktop ? 'nearest' : 'start' })
      row?.focus({ preventScroll: true })
      if (desktop) detailRef.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  function open(id: string) {
    setSelected(id)
    if (desktop) {
      detailRef.current?.focus({ preventScroll: true })
    } else {
      setOpenId(openId === id ? undefined : id)
      if (openId !== id) reveal(id)
    }
  }

  // A shortcut to a currency outside the current search should also reveal its row.
  function pick(t: CurrencyTrend) {
    if (!t.flip.plan) setView('prices')
    if (!t.id.includes(q) && !t.name.toLowerCase().includes(q)) setQuery('')
    if (!watchlist.ids.has(t.id)) watchlist.setOnly(false)
    setSelected(t.id)
    if (!desktop) setOpenId(t.id)
    reveal(t.id)
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Quotes trends={trends} unit={unit} coreId={coreId} selectedId={selectedTrend?.id} onPick={pick} />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 text-[13px] text-t-muted">
        <span className={cx('flex items-center gap-1.5', age > 7 && 'text-t-warn')} title={updatedAt.toLocaleString()}>
          <Clock3 size={15} aria-hidden /> Updated {ago(age)} at {localTime(updatedAt)}
        </span>
        <span className="flex items-center gap-1.5" title={`Scheduled for ${localTime(next)} local time`}>
          <RefreshCw size={14} aria-hidden /> Next update in {duration(next.getTime() - now.getTime())}
        </span>
        <span className="flex items-center gap-1.5 lg:ml-auto">
          <CalendarDays size={15} aria-hidden /> {points} {points === 1 ? 'sample' : 'samples'} over {trimNum(dataDays, 1)} {dataDays === 1 ? 'day' : 'days'}
        </span>
        {history.league && <span className="lg:hidden">{history.league}</span>}
      </div>

      {dataDays < FIRM_DAYS && (
        <p role="note" className="flex items-start gap-2 rounded-xl border border-t-warn/20 bg-t-warn/5 px-4 py-3 text-sm text-t-muted">
          <Info size={16} aria-hidden className="mt-0.5 shrink-0 text-t-warn" />
          Time-of-day patterns are preliminary. We need at least {FIRM_DAYS} days of prices to judge consistency.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Toggle
          aria-label="Market view"
          value={view}
          options={[{ value: 'prices', label: 'Prices' }, { value: 'plans', label: `Flip planner (${plans.length})` }]}
          onChange={(v) => {
            setView(v)
            setSelected(v === 'plans' ? undefined : selectedTrend?.id)
            setOpenId(undefined)
          }}
        />
        {planner && <>
          <Toggle
            aria-label="Sort flips by"
            value={order}
            options={[{ value: 'net', label: 'Net %' }, { value: 'next', label: 'Next buy' }, { value: 'cost', label: 'Lowest cost' }]}
            onChange={(v) => {
              setOrder(v)
              setSelected(undefined)
              setOpenId(undefined)
            }}
          />
          <span className="text-[13px] text-t-muted sm:ml-auto">
            Local time · {unitShort(unit)} per item · after {FLIP_FEE * 100}% estimated spread
          </span>
        </>}
      </div>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(400px,1fr)]">
        <CurrencyTable
          trends={table}
          visible={visible}
          planner={planner ? { now, order } : undefined}
          unit={unit}
          onUnit={setUnit}
          watchlist={watchlist}
          query={query}
          onQuery={setQuery}
          selectedId={selectedTrend?.id}
          onSelect={setSelected}
          onOpen={open}
          inlineDetail={
            !desktop && selectedTrend && openId === selectedTrend.id ? (
              <DetailBody t={selectedTrend} unit={unit} now={now} headingId="detail-inline-h" />
            ) : undefined
          }
        />
        {desktop && (
          <section
            ref={detailRef}
            tabIndex={-1}
            aria-labelledby="detail-h"
            className="t-panel p-5 focus-visible:border-t-accent"
          >
            {selectedTrend
              ? <DetailBody t={selectedTrend} unit={unit} now={now} headingId="detail-h" />
              : <h3 id="detail-h" className="text-sm text-t-muted">Select an item to inspect its price history.</h3>}
          </section>
        )}
      </div>

      <Movers trends={trends} unit={unit} onPick={pick} />

      <p className="text-center text-xs leading-relaxed text-t-faint">
        Hourly history from poe2scout, refreshed every 6 hours with poe.ninja as a fallback. All times are local. Estimated spread {FLIP_FEE * 100}%.
      </p>
    </div>
  )
}

/** Common currencies act as shortcuts into the table and chart. Each sparkline covers 24 hours. */
function Quotes({ trends, unit, coreId, selectedId, onPick }: {
  trends: CurrencyTrend[]; unit: MarketUnit; coreId: string; selectedId?: string; onPick: (t: CurrencyTrend) => void
}) {
  const ids = [coreId, 'chaos-orb', 'orb-of-annulment', 'vaal-orb']
  const picks = ids.map((id) => trends.find((t) => t.id === id)).filter((t) => t !== undefined)
  if (!picks.length) return null
  return (
    <section aria-label="Currency prices and 24-hour changes" className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-t-rule bg-t-rule lg:grid-cols-4">
      {picks.map((t) => {
        const values = recentValues(t, 1)
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onPick(t)}
            aria-pressed={t.id === selectedId}
            title={`View ${t.name} · 24h change · last update ${ago(t.ageHours)}`}
            className="group flex min-w-0 items-center justify-between gap-2 bg-t-panel p-3 text-left transition-colors hover:bg-t-row focus-visible:outline-offset-[-2px]! sm:px-5 sm:py-4"
          >
            <span className="min-w-0 space-y-1.5">
              <span className="flex items-center gap-2 text-[13px] font-medium text-t-muted group-hover:text-t-text group-aria-pressed:text-t-accent sm:text-sm">
                <CurrencyIcon id={t.id} size={24} />
                <span className="truncate">{t.name}</span>
              </span>
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-t-text sm:text-xl">
                  <Num value={t.current} format={fmtNum} /> <span className="text-sm font-normal text-t-muted">{unitShort(unit)}</span>
                </span>
                <span className="whitespace-nowrap text-xs">
                  <Change value={t.change24h} className="font-medium" />
                  <span className="ml-1 hidden text-t-faint sm:inline">24h</span>
                </span>
              </span>
            </span>
            {values.length > 1 && <Spark values={values} width={66} height={30} className="hidden shrink-0 sm:block lg:max-xl:hidden" />}
          </button>
        )
      })}
    </section>
  )
}
