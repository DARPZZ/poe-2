import { Moon } from 'lucide-react'
import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatPct, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { Toggle } from '../ui'
import { C, DAY, HOUR, dir, fmtPrice, localTime, priceDigits, trimNum } from './helpers'

const W = 440
const H = 202
const L = 55
const R = 15
const T = 12
const B = 27

type Range = '24h' | '7d' | 'all'

export function PriceChart({ t, unit }: { t: CurrencyTrend; unit: MarketUnit }) {
  const [range, setRange] = useState<Range>('7d')
  const [hover, setHover] = useState<number>()
  const areaId = useId()
  const all = t.series
  const last = all.at(-1)

  const g = useMemo(() => {
    if (!last || all.length < 2) return undefined
    const t1 = last.t.getTime()
    const cutoff = range === 'all' ? -Infinity : t1 - (range === '24h' ? 1 : 7) * DAY
    const series = all.filter((p) => p.t.getTime() >= cutoff)
    if (series.length < 2) return undefined
    const t0 = series[0].t.getTime()
    const span = t1 - t0
    if (span <= 0) return undefined
    const min = Math.min(...series.map((p) => p.price))
    const max = Math.max(...series.map((p) => p.price))
    const pad = (max - min) * 0.1 || max * 0.02
    const lo = Math.max(0, min - pad)
    const hi = max + pad
    const x = (ms: number) => L + ((ms - t0) / span) * (W - L - R)
    const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)

    // Bound each band in local time so it follows daylight saving changes.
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
      if (b > a) bands.push({ a: x(a), b: x(b) })
      start.setDate(start.getDate() + 1)
    }

    const xy = series.map((p) => [x(p.t.getTime()), y(p.price)] as const)
    const line = xy.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(2)},${b.toFixed(2)}`).join(' ')
    const change = last.price / series[0].price - 1
    const yTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4)
    const digits = Math.min(7, Math.max(priceDigits(max), Math.ceil(-Math.log10((hi - lo) / 4))))
    const xTicks = Array.from({ length: 5 }, (_, i) => {
      const ms = t0 + (span * i) / 4
      const time = new Date(ms)
      const label = span < 96 * HOUR ? localTime(time) : time.toLocaleDateString([], { day: 'numeric', month: 'short' })
      return { x: x(ms), label }
    })
    return { series, y, bands, xTicks, yTicks, digits, xy, line, change }
  }, [all, last, range])

  const index = g && hover !== undefined ? Math.min(hover, g.xy.length - 1) : undefined
  const point = index !== undefined ? g?.series[index] : undefined
  const direction = dir(g?.change)
  const color = direction === 'up' ? C.up : direction === 'down' ? C.down : C.accent

  function pick(e: PointerEvent<SVGSVGElement>) {
    if (!g) return
    const r = e.currentTarget.getBoundingClientRect()
    const vx = ((e.clientX - r.left) / r.width) * W
    let best = 0
    g.xy.forEach(([px], i) => {
      if (Math.abs(px - vx) < Math.abs(g.xy[best][0] - vx)) best = i
    })
    setHover(best)
  }

  function onKey(e: KeyboardEvent<SVGSVGElement>) {
    if (!g) return
    const n = g.series.length
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1))
    else if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? n - 2) + 1))
    else if (e.key === 'Home') setHover(0)
    else if (e.key === 'End') setHover(n - 1)
    else if (e.key === 'Escape') setHover(undefined)
    else return
    e.preventDefault()
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-t-text">
          Price history
          {g && <span className="ml-2 text-[13px]" style={{ color }}>{formatPct(g.change)}</span>}
        </p>
        <Toggle<Range>
          aria-label={`Chart range for ${t.name}`}
          value={range}
          onChange={(v) => {
            setRange(v)
            setHover(undefined)
          }}
          options={[
            { value: '24h', label: '24h' },
            { value: '7d', label: '7d' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      {g && last ? (
        <>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="mt-3 h-auto w-full touch-pan-y cursor-crosshair select-none rounded-lg"
            role="img"
            tabIndex={0}
            aria-label={`${t.name} price went from ${fmtPrice(g.series[0].price, unit)} to ${fmtPrice(last.price, unit)}, ${formatPct(g.change)} over the shown range. Use left and right arrow keys to read points.`}
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setHover(undefined)}
            onKeyDown={onKey}
            onBlur={() => setHover(undefined)}
          >
            <defs>
              <linearGradient id={areaId} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.24" />
                <stop offset="100%" stopColor={color} stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {g.bands.map((b) => (
              <rect key={b.a} x={b.a} y={T} width={b.b - b.a} height={H - T - B} fill={C.text} opacity="0.028" />
            ))}
            {g.yTicks.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={g.y(v)} y2={g.y(v)} stroke={C.rule} strokeDasharray="4 4" />
                <text x={L - 8} y={g.y(v) + 4} textAnchor="end" fontSize="11" fill={C.muted} className="t-mono">
                  {trimNum(v, g.digits)}
                </text>
              </g>
            ))}
            {g.xTicks.map((tick, i) => (
              <text key={tick.x} x={tick.x} y={H - 5} textAnchor={i === 0 ? 'start' : i === g.xTicks.length - 1 ? 'end' : 'middle'} fontSize="11" fill={C.muted}>
                {tick.label}
              </text>
            ))}
            <path d={`${g.line} V${H - B} H${L} Z`} fill={`url(#${areaId})`} />
            <path d={g.line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            <circle cx={W - R} cy={g.y(last.price)} r="6" fill={color} opacity="0.2" />
            <circle cx={W - R} cy={g.y(last.price)} r="3" fill={color} />
            {index !== undefined && (
              <g pointerEvents="none">
                <line x1={g.xy[index][0]} x2={g.xy[index][0]} y1={T} y2={H - B} stroke={C.muted} strokeWidth="1" strokeDasharray="3 3" />
                <line x1={L} x2={W - R} y1={g.xy[index][1]} y2={g.xy[index][1]} stroke={C.muted} strokeWidth="1" strokeDasharray="3 3" />
                <circle cx={g.xy[index][0]} cy={g.xy[index][1]} r="4" fill={color} stroke={C.text} strokeWidth="1.5" />
              </g>
            )}
          </svg>
          <div className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5 text-xs text-t-muted" aria-live="polite">
            {point ? (
              <>
                {point.t.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
                <span className="ml-1 font-semibold text-t-text">{fmtPrice(point.price, unit)}</span>
              </>
            ) : (
              <>
                <Moon size={13} aria-hidden /> Shading marks 18:00–06:00
                <span className="ml-auto hidden sm:inline">Hover or use ← →</span>
              </>
            )}
          </div>
        </>
      ) : (
        <p className="py-8 text-sm text-t-muted">This range needs at least two prices to draw a chart.</p>
      )}
    </div>
  )
}
