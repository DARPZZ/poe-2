import { useEffect, useMemo, useState } from 'react'
import { crossSourceGaps, DEFAULT_START, findFlips, loadExchangeSnapshot, MAX_BUDGET, wholeQuantity, type ExchangeSnapshot } from '../lib/arbitrage'

export type StartKey = 'divine' | 'exalted' | 'chaos' | 'any'
export type LenKey = '3' | '4'
export const REFRESH_HOURS = 6
export const VOLUME_STEPS = [0, 10, 50, 100, 500, 1000, 5000]

/** Search a single currency or the three reference currencies plus the busiest alternatives. */
function startIds(snap: ExchangeSnapshot, start: StartKey): string[] {
  if (start !== 'any') return [`${start}-orb`]
  const volume = new Map<string, number>()
  for (const p of snap.pairs) volume.set(p.from, (volume.get(p.from) ?? 0) + (p.volume ?? 0))
  const liquid = [...volume.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  return [...new Set([...DEFAULT_START, ...liquid])].slice(0, 15)
}

export function useFlipSearch() {
  const [snapshot, setSnapshot] = useState<ExchangeSnapshot | null>()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    let active = true
    void loadExchangeSnapshot().then((data) => {
      if (active) setSnapshot(data?.pairs.length ? data : null)
    })
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  // Both sources for the comparison are in the same file. A separate price fetch can
  // be for a different league or take tens of seconds in the development server.
  const snap = snapshot ?? undefined
  const gaps = useMemo(() => crossSourceGaps(undefined, snap), [snap])
  const stale = snap && !(now - Date.parse(snap.updatedAt) < REFRESH_HOURS * 3_600_000)

  const [start, setStart] = useState<StartKey>('divine')
  const [budgets, setBudgets] = useState({ divine: '10', exalted: '100', chaos: '100', any: '10' })
  const [len, setLen] = useState<LenKey>('4')
  const [feePct, setFeePct] = useState(2)
  const [volIdx, setVolIdx] = useState(4)
  const [showSuspicious, setShowSuspicious] = useState(false)
  const minVolume = VOLUME_STEPS[volIdx]
  const budgetText = budgets[start]
  const setBudgetText = (text: string) => setBudgets((prev) => ({ ...prev, [start]: text }))
  const n = wholeQuantity(budgetText)
  const budget = n && n <= MAX_BUDGET ? n : undefined

  const result = useMemo(() => findFlips(snap, {
    budget: budget ?? 0,
    maxLength: len === '3' ? 3 : 4,
    feePerTrade: Math.round(feePct * 10) / 1000,
    minVolume,
    start: snap ? startIds(snap, start) : [],
    maxBranching: 50,
    limit: 24,
    includeSuspicious: showSuspicious,
  }), [snap, budget, len, feePct, minVolume, start, showSuspicious])

  return {
    snap, gaps, loading: snapshot === undefined, now, stale,
    start, setStart, budgetText, setBudgetText, budget, len, setLen, feePct, setFeePct,
    volIdx, setVolIdx, minVolume, showSuspicious, setShowSuspicious, ...result,
  }
}
