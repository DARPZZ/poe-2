// Searchable, sortable currency table with sparklines and layout animations on sort/filter.
import { LayoutGroup, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { CurrencyTrend, MarketUnit } from '../../../lib/market'
import { Sparkline } from '../ui'
import { Change, SectionHeading, TrendTag } from './bits'
import { DAY, fmtNum, trimNum, unitShort } from './helpers'

type SortKey = 'name' | 'price' | 'last' | '24h' | '7d'
const PAGE = 40

export function CurrencyTable({
  trends,
  unit,
  selectedId,
  onPick,
}: {
  trends: CurrencyTrend[]
  unit: MarketUnit
  selectedId?: string
  onPick: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'price', desc: true })
  const [limit, setLimit] = useState(PAGE)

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

  const shown = rows.slice(0, limit)

  const head = (key: SortKey, label: string, cls = '') => {
    const active = sort.key === key
    return (
      <th scope="col" className={`px-3 py-3 font-medium ${cls}`} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          type="button"
          className={`inline-flex items-center gap-1 rounded-md text-xs uppercase tracking-wider transition-colors hover:text-nova-text focus-visible:outline-2 focus-visible:outline-nova-accent-2 ${active ? 'text-nova-text' : ''}`}
          onClick={() => setSort({ key, desc: active ? !sort.desc : key !== 'name' })}
        >
          {label}
          <motion.span
            aria-hidden
            className={active ? 'text-nova-accent-2' : 'opacity-30'}
            animate={{ rotate: active && !sort.desc ? 180 : 0 }}
            transition={{ duration: 0.2 }}
          >
            {active ? '▼' : '↕'}
          </motion.span>
        </button>
      </th>
    )
  }

  return (
    <div>
      <SectionHeading
        id="all-h"
        aside={
          <span className="font-nova-mono text-sm text-nova-muted" aria-live="polite">
            {rows.length} of {trends.length}
          </span>
        }
      >
        All currency
      </SectionHeading>
      <label className="relative mb-4 block">
        <span className="sr-only">Search currency</span>
        <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-nova-muted">
          ⌕
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(PAGE)
          }}
          placeholder="Search: chaos, omen, essence…"
          className="w-full rounded-xl border border-nova-line bg-nova-surface/70 py-2.5 pl-9 pr-3 text-nova-text backdrop-blur-xl transition-[border-color,box-shadow] placeholder:text-nova-muted/70 focus:border-nova-accent-2/70 focus:shadow-[0_0_0_4px] focus:shadow-nova-accent-2/15 focus:outline-none"
        />
      </label>
      <div className="overflow-x-auto rounded-2xl border border-nova-line bg-nova-surface/60 backdrop-blur-xl">
        <table className="w-full border-collapse text-left text-sm" aria-labelledby="all-h">
          <caption className="sr-only">
            Currency prices in {unit === 'exalt' ? 'Exalted' : 'Divine'} Orbs. Pick a currency for details. Muted rows are too thinly traded to flip.
          </caption>
          <thead className="border-b border-nova-line text-nova-muted">
            <tr>
              {head('name', 'Currency')}
              {head('price', 'Price', 'text-right')}
              {head('last', 'Last upd.', 'hidden md:table-cell')}
              {head('24h', '24h')}
              {head('7d', '7d', 'hidden sm:table-cell')}
              <th scope="col" className="hidden px-3 py-3 text-xs font-medium uppercase tracking-wider xl:table-cell">
                Trend
              </th>
              <th scope="col" className="hidden px-3 py-3 text-xs font-medium uppercase tracking-wider md:table-cell">
                7 days
              </th>
            </tr>
          </thead>
          <LayoutGroup>
            <tbody>
              {shown.map((t, i) => {
                const sel = t.id === selectedId
                const week = sparkValues(t)
                return (
                  <motion.tr
                    key={t.id}
                    layout="position"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ layout: { type: 'spring', stiffness: 500, damping: 45 }, opacity: { duration: 0.25, delay: Math.min(i, 20) * 0.012 } }}
                    onClick={() => onPick(t.id)}
                    title={t.tradeable ? undefined : `Not flippable: ${t.untradeableReason ?? ''}`}
                    className={`cursor-pointer border-b border-nova-line/50 transition-colors last:border-0 ${sel ? 'bg-nova-accent/12' : 'hover:bg-nova-surface-2/60'} ${t.tradeable ? '' : 'text-nova-muted opacity-60'}`}
                  >
                    <td className="relative max-w-[14rem] px-3 py-2.5">
                      {sel && <motion.span layoutId="mk-row-sel" aria-hidden className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-gradient-to-b from-nova-accent to-nova-accent-2" />}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onPick(t.id)
                        }}
                        aria-pressed={sel}
                        className={`block max-w-full truncate rounded text-left transition-colors hover:text-nova-accent-2 focus-visible:outline-2 focus-visible:outline-nova-accent-2 ${t.tradeable ? 'text-nova-text' : ''}`}
                      >
                        {t.name}
                        {!t.tradeable && (
                          <span className="ml-1.5 text-[10px] uppercase tracking-wider text-amber-300/80">
                            <span aria-hidden>· </span>thin<span className="sr-only">: not flippable. {t.untradeableReason}</span>
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-nova-mono">
                      <span className={t.tradeable ? 'text-nova-text' : ''}>{fmtNum(t.current)}</span>
                      <span className="ml-1 text-xs text-nova-muted">{unitShort(unit)}</span>
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell" title={t.changeLast ? `vs ${trimNum(t.changeLast.hours, 0)}h earlier` : undefined}>
                      <Change value={t.changeLast?.change} label="last update" />
                    </td>
                    <td className="px-3 py-2.5">
                      <Change value={t.change24h} label="24h" />
                    </td>
                    <td className="hidden px-3 py-2.5 sm:table-cell">
                      <Change value={t.change7d} label="7d" />
                    </td>
                    <td className="hidden px-3 py-2.5 xl:table-cell">
                      <TrendTag trend={t.trend} />
                    </td>
                    <td className="hidden px-3 py-2.5 md:table-cell">
                      {week.length >= 2 ? <Sparkline values={week} width={88} height={24} /> : <span className="text-nova-muted">–</span>}
                    </td>
                  </motion.tr>
                )
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-nova-muted">
                    No currency matches “{query}”.
                  </td>
                </tr>
              )}
            </tbody>
          </LayoutGroup>
        </table>
      </div>
      {rows.length > shown.length && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setLimit((l) => l + PAGE * 2)}
            className="rounded-xl border border-nova-line px-4 py-2 text-sm text-nova-text transition-colors hover:bg-nova-surface-2 focus-visible:outline-2 focus-visible:outline-nova-accent-2"
          >
            Show more ({rows.length - shown.length} left)
          </button>
        </div>
      )}
    </div>
  )
}

function sparkValues(t: CurrencyTrend): number[] {
  const last = t.series.at(-1)
  if (!last) return []
  const from = last.t.getTime() - 7 * DAY
  return t.series.filter((p) => p.t.getTime() >= from).map((p) => p.price)
}
