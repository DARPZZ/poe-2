// Price-over-time chart: line draws in, gradient area fill, shaded night bands, hover/keyboard crosshair.
import { motion } from 'motion/react'
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatPct, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { Segmented } from '../ui'
import { C, DAY, HOUR, dir, fmtNum, fmtPrice, unitShort } from './helpers'

const W = 560
const H = 220
const L = 52
const R = 10
const T = 14
const B = 26

export function PriceChart({ t, unit }: { t: CurrencyTrend; unit: MarketUnit }) {
  const [range, setRange] = useState<'7d' | 'all'>('7d')
  const [hover, setHover] = useState<number>()
  const svgRef = useRef<SVGSVGElement>(null)
  const uid = useId().replace(/:/g, '')

  const all = t.series
  const last = all.at(-1)

  const g = useMemo(() => {
    if (!last || all.length < 2) return undefined
    const cutoff = range === '7d' ? last.t.getTime() - 7 * DAY : -Infinity
    const pts = all.filter((p) => p.t.getTime() >= cutoff)
    const series = pts.length >= 2 ? pts : all
    const t0 = series[0].t.getTime()
    const t1 = last.t.getTime()
    const span = Math.max(HOUR, t1 - t0)
    const lo0 = Math.min(...series.map((p) => p.price))
    const hi0 = Math.max(...series.map((p) => p.price))
    const pad = (hi0 - lo0) * 0.12 || hi0 * 0.02 || 1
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
    const xy = series.map((p) => [x(p.t.getTime()), y(p.price)] as const)
    const line = xy.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join(' ')
    const area = `${line} L${xy[xy.length - 1][0].toFixed(1)},${H - B} L${xy[0][0].toFixed(1)},${H - B} Z`
    const change = last.price / series[0].price - 1
    return { series, x, y, bands, ticks, step, yTicks, xy, line, area, change, t1 }
  }, [all, last, range])

  if (!g || !last) {
    return (
      <p className="py-10 text-center text-sm text-nova-muted">
        Only {all.length} price so far — the chart appears after the next update.
      </p>
    )
  }

  const d = dir(g.change)
  const color = d === 'up' ? C.up : d === 'down' ? C.down : C.gold
  const hi = hover !== undefined ? Math.min(hover, g.series.length - 1) : undefined
  const hp = hi !== undefined ? g.series[hi] : undefined

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current?.getBoundingClientRect()
    if (!r || !r.width) return
    const vx = ((e.clientX - r.left) / r.width) * W
    let best = 0
    let bestD = Infinity
    g.xy.forEach(([px], i) => {
      const dd = Math.abs(px - vx)
      if (dd < bestD) {
        bestD = dd
        best = i
      }
    })
    setHover(best)
  }
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const n = g.series.length
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1))
    else if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? n - 2) + 1))
    else if (e.key === 'Home') setHover(0)
    else if (e.key === 'End') setHover(n - 1)
    else if (e.key === 'Escape') setHover(undefined)
    else return
    e.preventDefault()
  }

  const tipW = 150
  const tipX = hp ? Math.min(W - R - tipW, Math.max(L, g.xy[hi!][0] - tipW / 2)) : 0
  const tipY = hp && g.xy[hi!][1] < T + 60 ? H - B - 50 : T

  return (
    <div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-xs text-nova-muted">
          <span className="font-nova-mono">{formatPct(g.change)}</span> over the range · hover or use ← → keys
        </p>
        <Segmented
          aria-label={`Chart range for ${t.name}`}
          value={range}
          onChange={(v) => {
            setRange(v)
            setHover(undefined)
          }}
          options={[
            { value: '7d', label: '7 days' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="mt-3 h-auto w-full touch-pan-y select-none rounded-xl focus-visible:outline-2 focus-visible:outline-nova-accent-2"
        role="img"
        tabIndex={0}
        aria-label={`${t.name} price went from ${fmtPrice(g.series[0].price, unit)} to ${fmtPrice(last.price, unit)}, ${formatPct(g.change)} over the shown range.`}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setHover(undefined)}
        onKeyDown={onKey}
        onBlur={() => setHover(undefined)}
      >
        <defs>
          <linearGradient id={`area-${uid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {g.bands.map((b, i) => (
          <rect key={i} x={g.x(b.a)} y={T} width={Math.max(0, g.x(b.b) - g.x(b.a))} height={H - T - B} fill={C.accent} opacity="0.07" />
        ))}
        {g.yTicks.map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={g.y(v)} y2={g.y(v)} stroke={C.line} strokeDasharray="2 5" />
            <text x={L - 8} y={g.y(v) + 4} textAnchor="end" fontSize="11" fill={C.muted} className="font-nova-mono">
              {fmtNum(v)}
            </text>
          </g>
        ))}
        {g.ticks.map((ms, i) =>
          i % g.step === 0 ? (
            <text key={ms} x={g.x(ms)} y={H - 8} textAnchor="middle" fontSize="11" fill={C.muted}>
              {new Date(ms).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
            </text>
          ) : null,
        )}
        <motion.path
          key={`a-${range}-${t.id}-${unit}`}
          d={g.area}
          fill={`url(#area-${uid})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.3 }}
        />
        <motion.path
          key={`l-${range}-${t.id}-${unit}`}
          d={g.line}
          fill="none"
          stroke={color}
          strokeWidth="2.25"
          strokeLinejoin="round"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
        />
        <motion.circle
          key={`e-${range}-${t.id}-${unit}`}
          cx={g.x(g.t1)}
          cy={g.y(last.price)}
          r="4.5"
          fill={C.text}
          stroke={color}
          strokeWidth="2.5"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 0.9, type: 'spring', stiffness: 400, damping: 18 }}
        />
        {hp && (
          <g pointerEvents="none">
            <line x1={g.xy[hi!][0]} x2={g.xy[hi!][0]} y1={T} y2={H - B} stroke={C.text} strokeOpacity="0.35" strokeDasharray="3 3" />
            <circle cx={g.xy[hi!][0]} cy={g.xy[hi!][1]} r="5" fill={color} stroke={C.text} strokeWidth="2" />
            <g transform={`translate(${tipX},${tipY})`}>
              <rect width={tipW} height="42" rx="8" fill={C.surface2} stroke={C.line} opacity="0.96" />
              <text x="10" y="17" fontSize="11" fill={C.muted}>
                {hp.t.toLocaleString([], { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })}
              </text>
              <text x="10" y="34" fontSize="13" fontWeight="600" fill={C.text} className="font-nova-mono">
                {fmtNum(hp.price)} {unitShort(unit)}
              </text>
            </g>
          </g>
        )}
      </svg>
      <p className="sr-only" aria-live="polite">
        {hp ? `${hp.t.toLocaleString()}: ${fmtPrice(hp.price, unit)}` : ''}
      </p>
      <p className="mt-2 flex items-center gap-2 text-xs text-nova-muted">
        <span aria-hidden className="inline-block h-3 w-4 rounded-sm bg-nova-accent/20 ring-1 ring-nova-line" /> shaded = night (18:00–06:00 your time)
      </p>
    </div>
  )
}
