import { Fragment, useState } from 'react'
import { ArrowDownWideNarrow, ArrowRight, ChevronDown, ChevronRight, Route, TriangleAlert } from 'lucide-react'
import { useTradePlan } from '../../../hooks/useTradePlan'
import type { Flip } from '../../../lib/arbitrage'
import { CurrencyIcon } from '../CurrencyIcon'
import { Tag } from '../ui'
import { cx, useMediaQuery } from '../styles'
import { LoopDetail } from './LoopDetail'
import { fmtAmount, fmtPct, fmtShare, routeNames, routeText, shortCode } from './format'

const loopKey = (loop: Flip) => loop.path.join('>')
const pageSize = 8

type Sort = 'profit' | 'roi' | 'stake' | 'trades' | 'volume'
const metric: Record<Sort, (loop: Flip) => number> = {
  profit: (l) => -l.plan.profit,
  roi: (l) => -l.plan.roi,
  stake: (l) => l.plan.start,
  trades: (l) => l.legs.length,
  volume: (l) => l.plan.unknownVolume ? Infinity : l.plan.maxVolumeShare ?? Infinity,
}

function Path({ loop }: { loop: Flip }) {
  return (
    <span className="min-w-0">
      <span className="flip-path">
        {loop.path.map((id, i) => (
          <Fragment key={i}>
            {i > 0 && <ChevronRight className="text-t-faint" size={13} />}
            <CurrencyIcon id={id} size={30} />
          </Fragment>
        ))}
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-t-muted">
        <span className="w-full leading-relaxed [overflow-wrap:anywhere]">{routeText(loop.path)}</span>
        <span className="flip-mobile-stake">{loop.legs.length} trades · {fmtAmount(loop.plan.start)} → {fmtAmount(loop.plan.end)}</span>
        {loop.suspicious && <span className="inline-flex items-center gap-1 text-t-warn"><TriangleAlert size={12}/> Outlier</span>}
        {loop.plan.unknownVolume && <span className="text-t-warn">· Volume unknown</span>}
      </span>
    </span>
  )
}

export function LoopsTable({ loops, budget, mixed }: { loops: Flip[]; budget: number; mixed: boolean }) {
  const desktop = useMediaQuery('(min-width: 1024px)')
  const [sort, setSort] = useState<Sort>(mixed ? 'roi' : 'profit')
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<string | null>()
  const sorted = [...loops].sort((a, b) => metric[sort](a) - metric[sort](b))
  const visible = expanded ? sorted : sorted.slice(0, pageSize)
  const active = selected === null && !desktop ? undefined : visible.find((l) => loopKey(l) === selected) ?? visible[0]
  // Keep the active offer draft when the plan moves between the sidebar and inline view.
  const trade = useTradePlan(active ?? visible[0], budget)

  function detail(loop: Flip) {
    return <LoopDetail key={loopKey(loop)} loop={loop} budget={budget} trade={trade} />
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.52fr)_minmax(380px,1fr)]">
      <section className="t-panel overflow-hidden" aria-label="Estimated trade routes">
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5">
          <h2 className="t-title inline-flex items-center gap-2">
            <Route className="text-t-accent max-sm:hidden" size={19} />Trade routes
            <span className="sr-only"> shown</span><Tag>{loops.length}</Tag>
          </h2>
          <label className="flip-sort">
            <ArrowDownWideNarrow size={15}/>
            <select aria-label="Sort displayed routes" value={sort} onChange={(e) => {
              setSort(e.target.value as Sort)
              setSelected(undefined)
            }}>
              {!mixed && <option value="profit">Highest profit</option>}
              <option value="roi">Highest ROI</option>
              <option value="trades">Fewest trades</option>
              <option value="volume">Lowest share</option>
              {!mixed && <option value="stake">Lowest stake</option>}
            </select>
            <ChevronDown size={14} />
          </label>
        </header>
        <div className="flip-grid flip-columns" aria-hidden>
          <span>Route</span><span className="flip-stake">Stake → Return</span>
          <span className="flip-volume" title="Largest share of reported volume used in a single step">Volume used</span>
          <span>Profit</span><span />
        </div>
        <ul>
          {visible.map((loop) => {
            const key = loopKey(loop)
            const chosen = loop === active
            const { plan } = loop
            const name = routeNames(loop.path)
            const code = shortCode(loop.path[0])
            return (
              <li key={key}>
                <button
                  type="button" className={cx('flip-grid flip-choice', chosen && 'is-active')}
                  title={name}
                  aria-label={`${name}, ${plan.start} to ${plan.end}, estimated gain ${plan.profit} ${code}, ${fmtPct(plan.roi)} ROI`}
                  aria-pressed={desktop ? chosen : undefined}
                  aria-expanded={desktop ? undefined : chosen}
                  aria-controls={chosen ? 'trade-plan' : undefined}
                  onClick={() => setSelected(chosen && !desktop ? null : key)}
                >
                  <Path loop={loop} />
                  <span className="flip-stake">
                    {fmtAmount(plan.start)}<ArrowRight size={14} className="text-t-faint" />{fmtAmount(plan.end)}
                  </span>
                  <span className="flip-volume">
                    {plan.unknownVolume ? '—' : fmtShare(plan.maxVolumeShare)}
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <span className="font-semibold text-t-up">+{fmtAmount(plan.profit)} {code}</span>
                    <span className="text-[13px] text-t-muted">{fmtPct(plan.roi)}</span>
                  </span>
                  <ChevronRight size={17} className={cx('text-t-faint', chosen && 'text-t-accent max-lg:rotate-90')} />
                </button>
                {!desktop && chosen && detail(loop)}
              </li>
            )
          })}
        </ul>
        {loops.length > pageSize && (
          <button type="button" aria-expanded={expanded} className="flex w-full items-center justify-center gap-2 border-t border-t-rule py-3.5 text-[13px] font-medium text-t-muted hover:bg-t-row hover:text-t-text"
            onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer routes' : `Show all ${loops.length} routes`} <ChevronDown size={16} className={expanded ? 'rotate-180' : ''} />
          </button>
        )}
      </section>
      {desktop && active && detail(active)}
    </div>
  )
}
