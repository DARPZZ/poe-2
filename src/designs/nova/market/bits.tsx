// Small shared pieces for the Nova Market page.
import { useEffect, useState, type ReactNode } from 'react'
import { formatPct, type CurrencyTrend } from '../../../lib/market'
import { dir } from './helpers'

const DIR_CLS = { up: 'text-nova-up', down: 'text-nova-down', flat: 'text-nova-muted' } as const

/** ▲/▼ percentage chip with an accessible label (arrow + sign, so colour is never the only cue). */
export function Change({ value, label, big, className = '' }: { value: number | undefined; label?: string; big?: boolean; className?: string }) {
  if (value === undefined || !Number.isFinite(value)) {
    return (
      <span className={`text-nova-muted ${className}`} aria-label={`${label ?? ''} change unknown`.trim()}>
        –
      </span>
    )
  }
  const d = dir(value)
  const arrow = d === 'up' ? '▲' : d === 'down' ? '▼' : '▬'
  return (
    <span
      className={`${DIR_CLS[d]} inline-flex items-baseline gap-1 font-nova-mono tabular-nums ${big ? 'text-xl font-semibold' : 'text-sm font-medium'} ${className}`}
      aria-label={`${d === 'flat' ? 'flat' : d} ${formatPct(Math.abs(value))}${label ? ` over ${label}` : ''}`}
    >
      <span aria-hidden className="text-[0.7em]">{arrow}</span>
      <span aria-hidden>{formatPct(value)}</span>
    </span>
  )
}

export function TrendTag({ trend }: { trend: CurrencyTrend['trend'] }) {
  const d = trend === 'rising' ? 'up' : trend === 'falling' ? 'down' : 'flat'
  const bg = d === 'up' ? 'bg-nova-up/12' : d === 'down' ? 'bg-nova-down/12' : 'bg-nova-surface-2'
  return (
    <span className={`${DIR_CLS[d]} ${bg} inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium capitalize`}>
      <span aria-hidden>{d === 'up' ? '↗' : d === 'down' ? '↘' : '→'}</span>
      {trend}
    </span>
  )
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setMatch(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return match
}

export function SectionHeading({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <h2 id={id} className="text-xl font-semibold tracking-tight text-nova-text sm:text-2xl">
        {children}
      </h2>
      {aside}
    </div>
  )
}
