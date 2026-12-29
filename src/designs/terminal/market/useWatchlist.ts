import { useState } from 'react'

const STORAGE_KEY = 'poe2-market-watchlist'

function readWatchlist(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (Array.isArray(saved)) return new Set(saved.filter((item) => typeof item === 'string'))
  } catch {
    // Invalid saved data or a blocked storage API shouldn't stop price browsing.
  }
  return new Set()
}

export function useWatchlist() {
  const [ids, setIds] = useState(readWatchlist)
  const [only, setOnly] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)

  function toggle(id: string) {
    const next = new Set(ids)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setIds(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]))
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }

  return { ids, toggle, only, setOnly, saveFailed }
}
