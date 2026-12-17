#!/usr/bin/env node
// Rolling currency price history -> public/price-history.json (contract: src/lib/price-history-types.ts).
// Plain ESM, Node 20+, no dependencies.
//
//   node scripts/price-history.mjs              merge new poe2scout hourly points (fallback: append prices.json)
//   node scripts/price-history.mjs --backfill   rebuild from poe2scout's hourly item history
//
// update-prices.mjs calls updateHistory() after every price fetch (every 6 hours in CI). The history is
// hourly and poe2scout-only; the poe.ninja snapshot is appended only when poe2scout is unreachable.

import { readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { toId, SCOUT_CURRENCY_CATEGORIES } from './price-sources.mjs'

export const HISTORY_FILE = fileURLToPath(new URL('../public/price-history.json', import.meta.url))
const PRICES_FILE = fileURLToPath(new URL('../public/prices.json', import.meta.url))

/** Keep in sync with PRICE_HISTORY_RETENTION_DAYS in src/lib/price-history-types.ts. */
export const RETENTION_DAYS = 21
/** A new point is skipped when the newest one is younger than this (CI samples every 6 hours). */
export const MIN_POINT_INTERVAL_MS = 5 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * @typedef {{ version: 1, league?: string, updatedAt?: string, ids: string[], points: PricePoint[] }} PriceHistory
 * @typedef {{ t: string, d: number, v: (number | null)[] }} PricePoint
 * @typedef {import('./price-sources.mjs').PriceSnapshot} PriceSnapshot
 */

/** Round to 4 significant digits. @param {number} v */
export const round4 = (v) => Number(v.toPrecision(4))

/** @returns {PriceHistory} */
export const emptyHistory = (league) => (league ? { version: 1, league, ids: [], points: [] } : { version: 1, ids: [], points: [] })

/** @param {unknown} h @returns {h is PriceHistory} */
function isHistory(h) {
  return !!h && typeof h === 'object' && /** @type {any} */ (h).version === 1 && Array.isArray(/** @type {any} */ (h).ids) && Array.isArray(/** @type {any} */ (h).points)
}

/**
 * Currency-like ids of a snapshot: everything in `exalts` except anything named like a unique item.
 * (exalts only holds exchange items today, but guard against uniques ever being merged in.)
 * @param {PriceSnapshot} snap
 */
export function trackedIds(snap) {
  const uniques = new Set(Object.keys(snap.uniques ?? {}).flatMap((n) => [n, toId(n)]))
  return Object.keys(snap.exalts ?? {}).filter((id) => !uniques.has(id))
}

/**
 * Drop points older than RETENTION_DAYS before `now`, and ids that no remaining point prices.
 * @param {PriceHistory} history @param {Date | number | string} [now]
 * @returns {PriceHistory}
 */
export function trimHistory(history, now = Date.now()) {
  const cutoff = new Date(now).getTime() - RETENTION_DAYS * DAY_MS
  const points = history.points.filter((p) => Date.parse(p.t) >= cutoff).sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
  const keep = history.ids.map((_, i) => points.some((p) => p.v[i] != null))
  const out = {
    ...history,
    ids: history.ids.filter((_, i) => keep[i]),
    points: points.map((p) => ({ t: p.t, d: p.d, v: p.v.filter((_, i) => keep[i]) })),
  }
  if (out.points.length) out.updatedAt = out.points[out.points.length - 1].t
  else delete out.updatedAt
  return out
}

/**
 * Add one point from a price snapshot. Pure: returns a new history (or the trimmed input when skipped).
 * - league change -> history restarts;
 * - newest point younger than MIN_POINT_INTERVAL_MS -> no new point;
 * - ids not seen before are appended to `ids`, with null in all older points.
 * @param {PriceHistory | null | undefined} history
 * @param {PriceSnapshot} snapshot
 * @param {Date | number | string} [now]
 * @param {{ minIntervalMs?: number }} [opts]
 * @returns {PriceHistory}
 */
export function appendSnapshot(history, snapshot, now = Date.now(), { minIntervalMs = MIN_POINT_INTERVAL_MS } = {}) {
  const time = new Date(now)
  let h = isHistory(history) ? history : emptyHistory()
  if (snapshot.league && h.league && h.league !== snapshot.league) h = emptyHistory()
  h = trimHistory(h, time)
  const d = Number(snapshot.divineInExalts)
  if (!(d > 0)) return h
  const last = h.points[h.points.length - 1]
  if (last && time.getTime() - Date.parse(last.t) < minIntervalMs) return h

  const ids = [...h.ids]
  const known = new Set(ids)
  for (const id of trackedIds(snapshot).sort()) if (!known.has(id)) ids.push(id)
  const pad = (v) => [...v, ...Array(ids.length - v.length).fill(null)]
  const v = ids.map((id) => {
    const x = Number(snapshot.exalts[id])
    return x > 0 && Number.isFinite(x) ? round4(x) : null
  })
  const t = time.toISOString()
  return {
    version: 1,
    ...(snapshot.league || h.league ? { league: snapshot.league || h.league } : {}),
    updatedAt: t,
    ids,
    points: [...h.points.map((p) => ({ ...p, v: pad(p.v) })), { t, d: round4(d), v }],
  }
}

/** @param {string} [file] @returns {Promise<PriceHistory>} */
export async function readHistory(file = HISTORY_FILE) {
  try {
    const h = JSON.parse(await readFile(file, 'utf8'))
    return isHistory(h) ? h : emptyHistory()
  } catch {
    return emptyHistory()
  }
}

/** One point per line keeps the file compact and git diffs readable. @param {PriceHistory} h */
export function serializeHistory(h) {
  const { points, ...head } = h
  const top = JSON.stringify(head).slice(0, -1)
  return `${top},"points":[\n${points.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`
}

/** @param {PriceHistory} h @param {string} [file] */
export async function writeHistory(h, file = HISTORY_FILE) {
  await writeFile(file + '.tmp', serializeHistory(h))
  await rename(file + '.tmp', file)
}

// ---------------------------------------------------------------------------------------------
// poe2scout hourly history. GET /Leagues/{league}/Items/{ItemId}/History?logCount=N returns hourly
// { Price (exalts), Time, Quantity } newest first (poe.ninja only offers daily history per item).
// The history file is fed from poe2scout only, so the series stays on one source; the prices.json
// (poe.ninja) snapshot is appended only as a fallback when poe2scout is unreachable.

const UA = 'poe2-craft-advisor/0.1 (fan-made, static site)'
const SCOUT = 'https://api.poe2scout.com/poe2'
const HOUR_MS = 60 * 60 * 1000
/** Hours fetched per item on a regular update (runs are 6 h apart; the rest is slack). */
export const UPDATE_LOOKBACK_HOURS = 12

/** @param {number | string | Date} t */
const toHour = (t) => Math.round(new Date(t).getTime() / HOUR_MS) * HOUR_MS

/**
 * @typedef {{ t: number | string, d: number, exalts: Record<string, number> }} HourlyRow
 * @typedef {{ league: string, rows: HourlyRow[] }} HourlyBatch
 */

/**
 * Merge hourly rows into a history. Pure.
 * Only rows whose hour is after the history's newest point are added (so re-fetched overlap is
 * ignored); rows are deduped by hour (last wins) and added in time order. Gaps are kept as gaps.
 * A different league restarts the history.
 * @param {PriceHistory | null | undefined} history @param {HourlyBatch} batch @param {Date | number | string} [now]
 * @returns {PriceHistory}
 */
export function mergeHourly(history, batch, now = Date.now()) {
  let h = isHistory(history) ? history : emptyHistory()
  if (batch.league && h.league && h.league !== batch.league) h = emptyHistory()
  const nowMs = new Date(now).getTime()
  h = trimHistory(h, nowMs)
  const last = h.points[h.points.length - 1]
  const after = last ? toHour(last.t) : -Infinity
  const cutoff = nowMs - RETENTION_DAYS * DAY_MS
  /** @type {Map<number, HourlyRow>} */ const byHour = new Map()
  for (const row of batch.rows ?? []) {
    const hour = toHour(row.t)
    if (!(hour > after) || hour < cutoff || hour > nowMs + HOUR_MS || !(Number(row.d) > 0)) continue
    byHour.set(hour, row)
  }
  for (const [hour, row] of [...byHour].sort((a, b) => a[0] - b[0])) {
    h = appendSnapshot(
      h,
      { league: batch.league || h.league, divineInExalts: row.d, exalts: { ...row.exalts, 'exalted-orb': 1, 'divine-orb': row.d } },
      hour,
      { minIntervalMs: 0 },
    )
  }
  if (batch.league && !h.league) h = { ...h, league: batch.league }
  return h
}

async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
    if (res.ok) return res.json()
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(Math.min(Number(res.headers.get('retry-after')) || 5 * (attempt + 1), 60) * 1000)
      continue
    }
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
}

/**
 * Fetch the last `hours` of poe2scout hourly prices for the currency ids in `onlyIds` (all currency
 * categories when omitted). Divine Orb is fetched first; hours newer than its newest entry are
 * dropped, so a sample poe2scout publishes mid-fetch does not become a half-empty point.
 * Throws when the league, item list or Divine history is unavailable, or most items fail.
 * @param {{ league?: string, onlyIds?: Set<string>, hours?: number, concurrency?: number, delayMs?: number, log?: (s: string) => void }} [opts]
 * @returns {Promise<HourlyBatch>}
 */
export async function fetchScoutHourly({ league, onlyIds, hours = UPDATE_LOOKBACK_HOURS, concurrency = 2, delayMs = 250, log = () => {} } = {}) {
  const leagues = await getJson(`${SCOUT}/Leagues`)
  const entry = league ? leagues.find((l) => l.Value === league) : (leagues.find((l) => l.IsCurrent) ?? leagues[0])
  if (!entry) throw new Error(`poe2scout: league ${league} not found`)
  const L = encodeURIComponent(entry.Value)
  await sleep(delayMs)
  const items = await getJson(`${SCOUT}/Leagues/${L}/Items`)
  /** @type {Map<string, number>} id -> ItemId */ const itemIds = new Map()
  for (const it of items ?? []) {
    if (!SCOUT_CURRENCY_CATEGORIES.has(it.CategoryApiId)) continue
    const id = toId(it.Text ?? it.Name ?? '')
    if (!id || id === 'exalted-orb' || itemIds.has(id)) continue
    if (onlyIds && id !== 'divine-orb' && !onlyIds.has(id)) continue
    itemIds.set(id, it.ItemId)
  }
  if (!itemIds.has('divine-orb')) throw new Error('poe2scout: no Divine Orb item')
  const logCount = Math.max(1, Math.ceil(hours)) + 1
  /** @param {number} itemId */
  const history = async (itemId) =>
    (await getJson(`${SCOUT}/Leagues/${L}/Items/${itemId}/History?logCount=${logCount}`))?.PriceHistory ?? []

  /** @type {Map<number, Record<string, number>>} hour -> id -> exalts */ const byHour = new Map()
  const add = (id, list) => {
    for (const p of list) {
      const v = Number(p.Price)
      const t = Date.parse(p.Time)
      if (!(v > 0) || !Number.isFinite(v) || !Number.isFinite(t)) continue
      const hour = toHour(t)
      if (!byHour.has(hour)) byHour.set(hour, {})
      byHour.get(hour)[id] = v
    }
  }
  await sleep(delayMs)
  add('divine-orb', await history(itemIds.get('divine-orb')))
  const maxHour = Math.max(...byHour.keys())
  if (!Number.isFinite(maxHour)) throw new Error('poe2scout: empty Divine Orb history')

  const queue = [...itemIds].filter(([id]) => id !== 'divine-orb')
  let failed = 0
  let done = 0
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [id, itemId] = next
      await sleep(delayMs)
      try {
        add(id, await history(itemId))
      } catch (e) {
        failed++
        log(`  ${id}: ${e.message}`)
      }
      if (++done % 100 === 0) log(`  ${done}/${itemIds.size - 1} items`)
    }
  }
  const total = queue.length
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker))
  if (total && failed > total / 2) throw new Error(`poe2scout: ${failed}/${total} item histories failed`)

  const rows = [...byHour]
    .filter(([hour, prices]) => hour <= maxHour && prices['divine-orb'] > 0)
    .map(([hour, exalts]) => ({ t: hour, d: exalts['divine-orb'], exalts }))
  return { league: entry.Value, rows }
}

/**
 * Rebuild a history from scratch from poe2scout (retention window, hourly).
 * @param {{ league?: string, onlyIds?: Set<string>, now?: number, log?: (s: string) => void }} [opts]
 */
export async function backfillFromPoe2Scout({ league, onlyIds, now = Date.now(), log } = {}) {
  const batch = await fetchScoutHourly({ league, onlyIds, hours: RETENTION_DAYS * 24 + 24, log })
  return mergeHourly(emptyHistory(batch.league), batch, now)
}

/**
 * Regular update (update-prices.mjs, every 6 h): merge the poe2scout hours since the newest point;
 * if poe2scout fails, fall back to appending the snapshot (at most one point per 5 h).
 * Tracks ids in the snapshot's exalts plus ids already in the history, when poe2scout has them.
 * Never throws for network problems; the caller still wraps it.
 * @param {PriceSnapshot} snapshot
 * @param {{ file?: string, now?: number, log?: (s: string) => void }} [opts]
 */
export async function updateHistory(snapshot, { file = HISTORY_FILE, now = Date.now(), log = console.log } = {}) {
  const before = await readHistory(file)
  const sameLeague = !before.league || !snapshot.league || before.league === snapshot.league
  const last = sameLeague ? before.points[before.points.length - 1] : undefined
  const sinceHours = last ? (now - Date.parse(last.t)) / HOUR_MS : RETENTION_DAYS * 24
  const hours = Math.min(RETENTION_DAYS * 24, Math.max(UPDATE_LOOKBACK_HOURS, Math.ceil(sinceHours) + 2))
  const onlyIds = new Set([...trackedIds(snapshot), ...(sameLeague ? before.ids : [])])
  let history
  let mode = 'poe2scout'
  try {
    const batch = await fetchScoutHourly({ league: snapshot.league, onlyIds, hours })
    history = mergeHourly(before, batch, now)
  } catch (e) {
    log(`price-history: poe2scout unavailable (${e.message}); falling back to the price snapshot`)
    mode = 'snapshot'
    history = appendSnapshot(before, snapshot, now)
  }
  await writeHistory(history, file)
  const added = history.points.length - (sameLeague ? trimHistory(before, now).points.length : 0)
  return { history, mode, added }
}

async function cli() {
  const args = process.argv.slice(2)
  const prices = JSON.parse(await readFile(PRICES_FILE, 'utf8'))
  if (args.includes('--backfill')) {
    const league = args.find((a) => !a.startsWith('--')) || prices.league
    console.log(`Backfilling "${league}" from poe2scout hourly history...`)
    const h = await backfillFromPoe2Scout({ league, onlyIds: new Set(trackedIds(prices)), log: console.log })
    await writeHistory(h)
    console.log(`Wrote ${h.points.length} points x ${h.ids.length} ids (${h.points[0]?.t} .. ${h.updatedAt})`)
    return
  }
  const { history: h, mode, added } = await updateHistory(prices)
  console.log(`price-history (${mode}): +${added} points, ${h.points.length} points x ${h.ids.length} ids`)
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  cli().catch((e) => {
    console.warn(`WARNING: price-history: ${e.message}`)
  })
}
