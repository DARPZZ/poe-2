import { useId } from 'react'
import type { Verdict } from '../lib/types'

export const VERDICT_META: Record<Verdict, { stamp: string; label: string; tone: string; hint: string }> = {
  vendor: { stamp: 'Vendor', label: 'Vendor it', tone: 'text-ink-soft', hint: 'Not worth currency or a trade listing.' },
  'sell-as-is': { stamp: 'Sell as-is', label: 'Sell as is', tone: 'text-ink', hint: 'Worth more to a buyer than to your crafting budget.' },
  craft: { stamp: 'Craft', label: 'Craft on it', tone: 'text-verdigris', hint: 'A good base with room to improve.' },
  premium: { stamp: 'Premium', label: 'Premium', tone: 'text-oxblood', hint: 'High-end item. Price-check before touching it.' },
}

/** Ledger-style score: a set figure over a fine scale bar with quarter ticks. */
export function ScoreGauge({ score }: { score: number }) {
  const s = Math.max(0, Math.min(100, Math.round(score)))
  const labelId = useId()
  return (
    <div className="min-w-0 flex-1">
      <p id={labelId} className="text-sm text-ink-soft">Appraised score</p>
      <p className="font-mono text-6xl font-medium leading-none tracking-tight tabular-nums">
        {s}
        <span className="ml-1 text-xl font-normal text-ink-soft">/100</span>
      </p>
      <div
        role="meter"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={s}
        className="relative mt-3 h-[3px] max-w-xs bg-rule"
      >
        <div className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${s}%` }} />
        {[25, 50, 75].map((t) => (
          <span key={t} aria-hidden="true" className="absolute -top-1 h-[11px] w-px bg-ink-soft" style={{ left: `${t}%` }} />
        ))}
      </div>
      <div aria-hidden="true" className="relative mt-1 h-4 max-w-xs font-mono text-[0.7rem] text-ink-soft">
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: `${t}%` }}>{t}</span>
        ))}
      </div>
    </div>
  )
}

export function VerdictStamp({ verdict }: { verdict: Verdict }) {
  const m = VERDICT_META[verdict]
  return (
    <div className="shrink-0 text-center">
      <p className={`stamp ${m.tone}`}>
        <span className="sr-only">Verdict: </span>
        {m.stamp}
      </p>
      <p className="mt-3 max-w-[22ch] text-sm text-ink-soft">{m.hint}</p>
    </div>
  )
}
