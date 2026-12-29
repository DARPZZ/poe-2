// Full currency table: search, sortable columns, sparklines, thin-market muting, ↑/↓ + Enter keyboard control.
// All rows render (a few hundred plain rows is fine). On mobile the detail opens inline below the selected row.
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Search, Star } from 'lucide-react'
import { CurrencyIcon } from '../CurrencyIcon'
import type { CurrencyTrend, MarketUnit } from '../../../lib/market'
import { Change, Num, Panel, Spark, Toggle } from '../ui'
import { cx, useMediaQuery } from '../styles'
import { fmtNum, trimNum, unitShort, recentValues, type FlipSort } from './helpers'
import { PlanHeader, PlanRow } from './Plans'
import type { useWatchlist } from './useWatchlist'

type SortKey = 'name' | 'price' | 'last' | '24h' | '7d'

export function CurrencyTable({
  trends,
  visible,
  planner,
  unit,
  onUnit,
  watchlist,
  query,
  onQuery,
  selectedId,
  onSelect,
  onOpen,
  inlineDetail,
}: {
  trends: CurrencyTrend[]
  visible: CurrencyTrend[]
  planner?: { now: Date; order: FlipSort }
  unit: MarketUnit
  onUnit: (unit: MarketUnit) => void
  watchlist: ReturnType<typeof useWatchlist>
  query: string
  onQuery: (value: string) => void
  selectedId?: string
  /** Move the selection (keyboard or click). */
  onSelect: (id: string) => void
  /** Enter / click: open the detail for this row. */
  onOpen: (id: string) => void
  /** Rendered in a full-width row below the selected row (mobile). */
  inlineDetail?: ReactNode
}) {
  const { ids, only, setOnly, toggle, saveFailed } = watchlist
  const available = trends.filter((t) => ids.has(t.id)).length
  const hasWeek = trends.some((t) => t.change7d !== undefined)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'price', desc: true })
  const search = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLTableSectionElement>(null)

  const rows = useMemo(() => {
    if (planner) return visible
    const val = (t: CurrencyTrend): number | string | undefined =>
      sort.key === 'name' ? t.name : sort.key === 'price' ? t.current : sort.key === 'last' ? t.changeLast?.change : sort.key === '24h' ? t.change24h : t.change7d
    return [...visible].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (x === undefined) return y === undefined ? 0 : 1
      if (y === undefined) return -1
      const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)
      return sort.desc ? -c : c
    })
  }, [visible, sort, planner])

  // "/" focuses the search box (unless typing somewhere already).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const focusRow = (id: string) => {
    const btn = body.current?.querySelector<HTMLButtonElement>(`button[data-row="${CSS.escape(id)}"]`)
    btn?.focus({ preventScroll: true })
    btn?.closest('tr')?.scrollIntoView({ block: 'nearest' })
  }

  const move = (delta: number) => {
    if (!rows.length) return
    const i = rows.findIndex((t) => t.id === selectedId)
    const next = rows[Math.max(0, Math.min(rows.length - 1, i < 0 ? 0 : i + delta))]
    onSelect(next.id)
    // Wait for the re-render so the row exists (and inline detail moved) before focusing it.
    requestAnimationFrame(() => focusRow(next.id))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if ((e.target as HTMLElement).closest('[data-inline-detail]')) return
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (e.key === 'PageDown') move(15)
    else if (e.key === 'PageUp') move(-15)
    else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      const id = rows.find((t) => t.id === selectedId)?.id ?? rows[0]?.id
      if (id) {
        onOpen(id)
      }
    } else return
    e.preventDefault()
  }

  const head = (key: SortKey, label: string, cls = '') => {
    const active = sort.key === key
    const Icon = active ? (sort.desc ? ArrowDown : ArrowUp) : ArrowUpDown
    return (
      <th scope="col" className={cls} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          type="button"
          className={cx('inline-flex items-center gap-1 hover:text-t-text', active && 'text-t-accent')}
          onClick={() => setSort({ key, desc: active ? !sort.desc : key !== 'name' })}
        >
          {label}
          <Icon size={13} aria-hidden className={active ? undefined : 'text-t-faint'} />
        </button>
      </th>
    )
  }

  // A colspan across cells hidden with display:none creates extra columns and squeezes names.
  const showLast = useMediaQuery('(min-width: 48rem)')
  const showWeek = useMediaQuery('(min-width: 40rem)') && hasWeek
  const showTrend = useMediaQuery('(min-width: 40rem) and (max-width: 63.999rem), (min-width: 80rem)')
  const cols = planner ? 1 : 3 + Number(showLast) + Number(showWeek) + Number(showTrend)

  return (
    <Panel
      dense
      className="flex flex-col"
      bodyClassName="flex flex-1 flex-col"
      title={
        <span className="flex items-center gap-2" id="all-h">
          {planner ? 'Flip planner' : 'Currency prices'}
          <span className="text-[13px] font-normal text-t-muted" aria-live="polite">
            {query || only ? `${rows.length} of ${trends.length}` : trends.length}
          </span>
        </span>
      }
      actions={
        <Toggle
          aria-label="Show prices in"
          value={unit}
          onChange={onUnit}
          options={[
            { value: 'exalt', label: 'Exalts' },
            { value: 'divine', label: 'Divines' },
          ]}
        />
      }
    >
      <div className="flex items-center gap-2 px-3 py-4 sm:px-5" onKeyDown={onKeyDown}>
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-t-rule bg-t-bg/65 px-3 text-t-muted transition-colors focus-within:border-t-accent">
          <Search size={16} aria-hidden className="shrink-0" />
          <input
            ref={search}
            id="mk-search"
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search currencies…"
            aria-label="Search currencies"
            aria-describedby="mk-keys"
            aria-keyshortcuts="/"
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-t-text placeholder:text-t-faint focus-visible:outline-none!"
          />
          <kbd aria-hidden className="hidden rounded border border-t-rule px-1.5 text-xs text-t-muted sm:block">/</kbd>
        </label>
        <button
          type="button"
          className={cx(
            'inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px] font-medium transition-colors',
            only ? 'border-t-accent/30 bg-t-accent/10 text-t-accent' : 'border-t-rule text-t-muted hover:bg-t-row hover:text-t-text',
          )}
          aria-pressed={only}
          aria-label="Show watchlist"
          title={only ? 'Show all currencies' : 'Show watchlist'}
          onClick={() => setOnly(!only)}
        >
          <Star size={15} aria-hidden fill={only ? 'currentColor' : 'none'} />
          <span className="hidden sm:inline">Watchlist</span>
          <span className="t-mono">{available}</span>
        </button>
        <span id="mk-keys" className="sr-only">Use up and down arrows to move and Enter to open details.</span>
      </div>
      {saveFailed && (
        <p role="status" className="px-4 pb-3 text-xs text-t-warn sm:px-5">
          Your browser couldn’t save the watchlist. Changes will last until you leave Market.
        </p>
      )}
      <div className="relative min-h-0 flex-1 lg:min-h-[30rem]">
        <div
          key={planner?.order ?? 'prices'}
          className="max-h-[76svh] overflow-auto rounded-b-[14px] lg:absolute lg:inset-0 lg:max-h-none"
          onKeyDown={onKeyDown}
        >
          <table className="t-table table-fixed" aria-labelledby="all-h">
            <caption className="sr-only">
              {planner ? 'Buy limits, sell targets and net profit per item in local time.' : 'Latest prices. Muted rows have limited price data or thin trading.'}
              {' '}Prices in {unit === 'exalt' ? 'Exalted' : 'Divine'} Orbs.
            </caption>
            <thead>
              {planner ? <tr><PlanHeader /></tr> : <tr>
                {head('name', 'Currency')}
                {head('price', 'Price', 'num w-[5.5rem] px-1! sm:w-[6.25rem]')}
                {head('last', 'Last', 'num hidden w-20 px-1! md:table-cell')}
                {head('24h', '24h', 'num w-[4.5rem] px-1! sm:w-20')}
                {hasWeek && head('7d', '7d', 'num hidden w-20 px-1! sm:table-cell')}
                <th scope="col" className="hidden w-[6.75rem] text-right! sm:max-lg:table-cell xl:table-cell">7d trend</th>
              </tr>}
            </thead>
            <tbody ref={body}>
              {rows.map((t) => {
                const sel = t.id === selectedId
                const watched = ids.has(t.id)
                const open = () => onOpen(t.id)
                return (
                  <Fragment key={t.id}>
                    <tr
                      onClick={open}
                      title={t.tradeable ? t.name : `${t.name} · ${t.untradeableReason}`}
                      className={cx('h-[3.25rem] cursor-pointer scroll-mt-12', sel && 'bg-t-accent/5', !t.tradeable && 'text-t-muted')}
                    >
                      <td className={cx('py-1.5! pl-1! sm:pl-3!', !planner && 'pr-1!', sel && 'shadow-[inset_3px_0_0_var(--color-t-accent)]')}>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label={`${watched ? 'Remove' : 'Add'} ${t.name} ${watched ? 'from' : 'to'} watchlist`}
                            aria-pressed={watched}
                            title={watched ? 'Remove from watchlist' : 'Add to watchlist'}
                            className={cx(
                              'grid size-8 shrink-0 place-items-center rounded-lg hover:bg-t-row hover:text-t-accent',
                              watched ? 'text-t-accent' : 'text-t-faint/80',
                            )}
                            onClick={(e) => {
                              e.stopPropagation()
                              toggle(t.id)
                            }}
                          >
                            <Star size={15} aria-hidden fill={watched ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            data-row={t.id}
                            aria-pressed={sel}
                            onClick={(e) => {
                              e.stopPropagation()
                              open()
                            }}
                            className={cx('group flex min-w-0 flex-1 items-center gap-2 text-left text-[13px] font-medium sm:gap-2.5 sm:text-sm', sel && 'text-t-accent')}
                          >
                            {planner && t.flip.plan ? (
                              <PlanRow t={t} now={planner.now} plan={t.flip.plan} />
                            ) : (
                              <>
                                <span className="hidden min-[360px]:flex"><CurrencyIcon id={t.id} size={28} /></span>
                                <span className="min-w-0">
                                  <span className="line-clamp-2 [overflow-wrap:anywhere]">{t.name}</span>
                                  {!t.tradeable && (
                                    <span className="block truncate text-xs font-normal text-t-faint">
                                      Thin market<span className="sr-only">. {t.untradeableReason}</span>
                                    </span>
                                  )}
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                      {!planner && <PriceCells t={t} unit={unit} hasWeek={hasWeek} />}
                    </tr>
                    {sel && inlineDetail && (
                      <tr>
                        <td colSpan={cols} data-inline-detail className="bg-t-bg/40 p-3! sm:p-5!">
                          {inlineDetail}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={cols} className="py-8! text-center! text-sm text-t-muted [overflow-wrap:anywhere]">
                    {planner && !trends.length ? (
                      <>No qualifying flips. At least 3 paired days and a 70% win rate after costs are required.</>
                    ) : only && !available ? (
                      <div className="mx-auto max-w-xs space-y-3">
                        <Star aria-hidden className="mx-auto text-t-accent" size={23} />
                        <p>{ids.size
                          ? 'No watched currencies match this view. Try changing the price unit.'
                          : 'Your watchlist is empty. Select a star beside a currency to save it here.'}</p>
                        <button type="button" className="font-medium text-t-accent hover:underline" onClick={() => { setOnly(false); onQuery('') }}>
                          Show all currencies
                        </button>
                      </div>
                    ) : (
                      <>No {only ? 'watched ' : ''}currency matches “{query}”.</>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Panel>
  )
}

function PriceCells({ t, unit, hasWeek }: { t: CurrencyTrend; unit: MarketUnit; hasWeek: boolean }) {
  const week = recentValues(t)
  return (
    <>
      <td className="num px-1! text-[13px] font-medium sm:text-sm">
        <Num key={unit} value={t.current} format={fmtNum} />
        <span className="ml-1 text-xs font-normal text-t-muted">{unitShort(unit)}</span>
      </td>
      <td className="num hidden px-1! md:table-cell" title={t.changeLast ? `vs ${trimNum(t.changeLast.hours, 1)}h earlier` : undefined}>
        <Change value={t.changeLast?.change} className="text-[13px]" />
      </td>
      <td className="num px-1!">
        <Change value={t.change24h} className="text-[13px]" />
      </td>
      {hasWeek && <td className="num hidden px-1! sm:table-cell"><Change value={t.change7d} className="text-[13px]" /></td>}
      <td className="hidden sm:max-lg:table-cell xl:table-cell" title={`Recent trend · ${t.trend}`}>
        <span className="sr-only">{t.trend}</span>
        {week.length >= 2 ? (
          <Spark values={week} width={72} height={24} className={cx('ml-auto block max-w-full', !t.tradeable && 'opacity-60')} />
        ) : <span className="block text-right text-t-faint">—</span>}
      </td>
    </>
  )
}
