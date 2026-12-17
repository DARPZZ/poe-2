#!/usr/bin/env node
// Currency-exchange pair rates -> public/exchange-pairs.json (contract: src/lib/exchange-types.ts).
// Plain ESM, Node 20+, no dependencies. Feeds the arbitrage finder (loops like Divine -> Chaos -> Annul -> Divine).
//
//   node scripts/exchange-pairs.mjs ["League Name"]   (or env POE2_LEAGUE)
//
// update-prices.mjs calls updateExchangePairs() after every price fetch (every 6 hours in CI).
//
// Primary source: poe2scout SnapshotPairs (one request). It republishes GGG's official currency-exchange
// market data: for every traded pair (A|B) of the last hourly snapshot, the amount of A and of B that changed
// hands ("VolumeTraded"). VolumeTraded(B) / VolumeTraded(A) is the realised average rate of that hour, so
//   A -> B: rate = volB / volA, volume = volA      B -> A: rate = volA / volB, volume = volB
// These two directions are reciprocal (one blended rate per pair, NOT independent bid/ask order-book sides).
// Cross pairs (Vaal|Gemcutter's, Chaos|Annulment, ...) are real markets, so loops over 3+ currencies are
// meaningful; a 2-currency round trip is always exactly 1.
//
// Fallback: poe.ninja exchange details (pairs of each item vs Divine/Exalted/Chaos only, daily rate).
// altExalts: Exalted Orb values from the *other* source (poe.ninja prices when pairs come from poe2scout).

import { readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { toId } from './price-sources.mjs'

export const PAIRS_FILE = fileURLToPath(new URL('../public/exchange-pairs.json', import.meta.url))
const PRICES_FILE = fileURLToPath(new URL('../public/prices.json', import.meta.url))

const UA = 'poe2-craft-advisor/0.1 (fan-made, static site)'
const SCOUT = 'https://api.poe2scout.com/poe2'
const NINJA = 'https://poe.ninja/poe2/api/economy'

/** Minimum pair turnover (in Exalted Orbs, both sides of the hour) for poe2scout pairs. */
export const MIN_PAIR_VALUE_EX = 100
/** Minimum units traded on EACH side: integer volumes like 1 vs 40 give a meaningless rate. */
export const MIN_SIDE_UNITS = 3
/** poe.ninja fallback: how many Currency items (by volume) to fetch details for. */
const NINJA_MAX_ITEMS = 40
const NINJA_CONCURRENCY = 2
const NINJA_DELAY_MS = 400

/**
 * @typedef {{ from: string, to: string, rate: number, volume?: number }} ExchangePair
 * @typedef {{ version: 1, source: string, league?: string, updatedAt: string, pairs: ExchangePair[],
 *   altExalts?: Record<string, number>, altSource?: string }} ExchangeSnapshot
 */

/** Round to 6 significant digits. @param {number} v */
const round6 = (v) => Number(v.toPrecision(6))
/** @param {unknown} v */
const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
/** @param {number} v */
const pos = (v) => Number.isFinite(v) && v > 0

/**
 * Pairs from a poe2scout SnapshotPairs response. Pure.
 * Each record becomes two directed pairs (A->B and B->A); records with a zero/NaN side, below
 * `minValueEx` turnover or below `minUnits` on either side, or mapping both sides to the same id, are dropped.
 * @param {any[]} raw
 * @param {{ minValueEx?: number, minUnits?: number }} [opts]
 * @returns {ExchangePair[]}
 */
export function scoutPairs(raw, { minValueEx = MIN_PAIR_VALUE_EX, minUnits = MIN_SIDE_UNITS } = {}) {
  /** @type {Map<string, ExchangePair>} */ const out = new Map()
  for (const p of Array.isArray(raw) ? raw : []) {
    const a = p?.CurrencyOne, b = p?.CurrencyTwo
    const nameA = a?.Text ?? a?.Name, nameB = b?.Text ?? b?.Name
    if (!nameA || !nameB) continue
    const idA = toId(nameA), idB = toId(nameB)
    if (!idA || !idB || idA === idB) continue
    const volA = num(p?.CurrencyOneData?.VolumeTraded), volB = num(p?.CurrencyTwoData?.VolumeTraded)
    if (!pos(volA) || !pos(volB) || volA < minUnits || volB < minUnits) continue
    const value = num(p?.Volume)
    if (Number.isFinite(value) && value < minValueEx) continue
    for (const [from, to, vFrom, vTo] of [[idA, idB, volA, volB], [idB, idA, volB, volA]]) {
      const key = `${from}|${to}`
      // Duplicate records for one pair: keep the busier one.
      if (out.has(key) && (out.get(key)?.volume ?? 0) >= vFrom) continue
      out.set(key, { from, to, rate: round6(/** @type {number} */ (vTo) / /** @type {number} */ (vFrom)), volume: Math.round(/** @type {number} */ (vFrom)) })
    }
  }
  return [...out.values()]
}

/**
 * Pairs from poe.ninja exchange `details` responses (one per item). Pure.
 * A details pair `{ id, rate, volumePrimaryValue }` of item X means 1 X = `rate` of core currency `id`,
 * with `volumePrimaryValue` traded (in the primary currency, Divine). Emitted as X->core (rate) and
 * core->X (1/rate). Volume is converted to units of `from` via core.rates / the item's own value.
 * The same pair met twice (e.g. in chaos's and in divine's details) is kept once.
 * @param {any[]} details
 * @returns {ExchangePair[]}
 */
export function ninjaPairs(details) {
  /** @type {Map<string, ExchangePair>} */ const out = new Map()
  for (const d of Array.isArray(details) ? details : []) {
    const itemName = d?.item?.name
    if (!itemName) continue
    const item = toId(itemName)
    const coreItems = new Map((d?.core?.items ?? []).map((/** @type {any} */ c) => [c.id, c.name]))
    const primary = d?.core?.primary
    const coreRates = { ...(d?.core?.rates ?? {}), ...(primary ? { [primary]: 1 } : {}) }
    /** Units of a core currency per 1 primary. @param {string} id */
    const perPrimary = (id) => num(coreRates[id])
    // The item's own value in primary currency, from its pair vs the primary if present.
    const vsPrimary = (d?.pairs ?? []).find((/** @type {any} */ x) => x?.id === primary)
    for (const p of d?.pairs ?? []) {
      const coreName = coreItems.get(p?.id)
      const rate = num(p?.rate)
      if (!coreName || !pos(rate)) continue
      const core = toId(coreName)
      if (core === item) continue
      const volPrimary = num(p?.volumePrimaryValue)
      // item value in primary = rate (item->core) / perPrimary(core)
      const itemInPrimary = vsPrimary && pos(num(vsPrimary.rate)) ? num(vsPrimary.rate) : rate / perPrimary(p.id)
      const volItem = pos(volPrimary) && pos(itemInPrimary) ? volPrimary / itemInPrimary : NaN
      const volCore = pos(volPrimary) && pos(perPrimary(p.id)) ? volPrimary * perPrimary(p.id) : NaN
      for (const [from, to, r, v] of [[item, core, rate, volItem], [core, item, 1 / rate, volCore]]) {
        const key = `${from}|${to}`
        if (out.has(key)) continue
        /** @type {ExchangePair} */ const pair = { from: String(from), to: String(to), rate: round6(Number(r)) }
        if (pos(Number(v))) pair.volume = Math.round(Number(v))
        out.set(key, pair)
      }
    }
  }
  return [...out.values()]
}

/**
 * Assemble the snapshot written to public/exchange-pairs.json. Pure.
 * Drops zero/NaN/self pairs, sorts pairs (from, to), and keeps only altExalts entries for ids that occur
 * in a pair (rounded to 5 significant digits).
 * @param {{ source: string, league?: string, pairs: ExchangePair[], altExalts?: Record<string, number>,
 *   altSource?: string, updatedAt?: string }} input
 * @returns {ExchangeSnapshot}
 */
export function buildSnapshot({ source, league, pairs, altExalts, altSource, updatedAt }) {
  const clean = (pairs ?? [])
    .filter((p) => p && p.from && p.to && p.from !== p.to && pos(p.rate))
    .map((p) => (pos(Number(p.volume)) ? { from: p.from, to: p.to, rate: p.rate, volume: p.volume } : { from: p.from, to: p.to, rate: p.rate }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0))
  /** @type {ExchangeSnapshot} */
  const snap = { version: 1, source, ...(league ? { league } : {}), updatedAt: updatedAt ?? new Date().toISOString(), pairs: clean }
  if (altExalts && altSource && altSource !== source) {
    const ids = new Set(clean.flatMap((p) => [p.from, p.to]))
    /** @type {Record<string, number>} */ const alt = {}
    for (const id of [...ids].sort()) {
      const v = num(altExalts[id])
      if (pos(v)) alt[id] = Number(v.toPrecision(5))
    }
    if (Object.keys(alt).length) {
      snap.altExalts = alt
      snap.altSource = altSource
    }
  }
  return snap
}

/**
 * Compact but diffable JSON: one pair per line.
 * @param {ExchangeSnapshot} snap
 */
export function serializeSnapshot(snap) {
  const { pairs, altExalts, ...head } = snap
  const lines = [JSON.stringify(head).slice(0, -1) + ',']
  lines.push('"pairs":[')
  lines.push(pairs.map((p) => JSON.stringify(p)).join(',\n'))
  lines.push(altExalts ? '],' : ']')
  if (altExalts) lines.push(`"altExalts":${JSON.stringify(altExalts)}`)
  lines.push('}')
  return lines.join('\n') + '\n'
}

/**
 * GET JSON with UA, timeout and up to 2 retries (429 honours Retry-After, capped).
 * @param {string} url @param {number} [timeoutMs]
 */
async function getJson(url, timeoutMs = 30_000) {
  let lastErr
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
      if (res.ok) return await res.json()
      lastErr = new Error(`HTTP ${res.status} for ${url}`)
      if (res.status === 429) {
        await sleep(Math.min(Number(res.headers.get('retry-after')) || 20, 60) * 1000)
        continue
      }
      if (res.status < 500) throw lastErr
    } catch (e) {
      lastErr = e
      if (/HTTP 4\d\d/.test(String(/** @type {Error} */ (e).message)) && !/HTTP 429/.test(String(/** @type {Error} */ (e).message))) throw e
    }
    await sleep(2000 * (attempt + 1))
  }
  throw lastErr
}

/** @param {string} [league] */
async function scoutLeague(league) {
  const leagues = await getJson(`${SCOUT}/Leagues`)
  const entry = league ? leagues.find((/** @type {any} */ l) => l.Value === league) : (leagues.find((/** @type {any} */ l) => l.IsCurrent) ?? leagues[0])
  if (!entry) throw new Error(`poe2scout: league ${league} not found`)
  return entry.Value
}

/** @param {string} [league] */
async function fromScout(league) {
  const name = await scoutLeague(league)
  const raw = await getJson(`${SCOUT}/Leagues/${encodeURIComponent(name)}/SnapshotPairs`, 60_000)
  const pairs = scoutPairs(raw)
  if (pairs.length < 20) throw new Error(`poe2scout: only ${pairs.length} pairs`)
  return { source: 'poe2scout exchange (GGG hourly)', league: name, pairs }
}

/** @param {string} [league] */
async function fromNinja(league) {
  if (!league) {
    const leagues = await getJson(`${NINJA}/leagues`)
    league = leagues?.[0]?.name ?? leagues?.[0]?.id
    if (!league) throw new Error('poe.ninja: no leagues')
  }
  const L = encodeURIComponent(/** @type {string} */ (league))
  const overview = await getJson(`${NINJA}/exchange/current/overview?league=${L}&type=Currency`)
  const detailsIds = new Map([...(overview?.items ?? []), ...(overview?.core?.items ?? [])].map((it) => [it.id, it.detailsId]))
  const lines = [...(overview?.lines ?? [])].sort((a, b) => num(b.volumePrimaryValue) - num(a.volumePrimaryValue)).slice(0, NINJA_MAX_ITEMS)
  const queue = lines.map((l) => detailsIds.get(l.id)).filter(Boolean)
  /** @type {any[]} */ const details = []
  await Promise.all(Array.from({ length: NINJA_CONCURRENCY }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        details.push(await getJson(`${NINJA}/exchange/current/details?league=${L}&type=Currency&id=${encodeURIComponent(id)}`))
      } catch (e) {
        console.warn(`poe.ninja details ${id}: ${/** @type {Error} */ (e).message}`)
      }
      await sleep(NINJA_DELAY_MS)
    }
  }))
  const pairs = ninjaPairs(details)
  if (pairs.length < 20) throw new Error(`poe.ninja: only ${pairs.length} pairs`)
  return { source: 'poe.ninja exchange (daily, vs Divine/Exalted/Chaos)', league, pairs }
}

/** poe2scout Items CurrentPrice (Exalted Orbs) by id. @param {string} league */
async function scoutExalts(league) {
  const items = await getJson(`${SCOUT}/Leagues/${encodeURIComponent(await scoutLeague(league))}/Items`, 60_000)
  /** @type {Record<string, number>} */ const out = {}
  for (const it of items ?? []) {
    const name = it.Text ?? it.Name
    const v = num(it.CurrentPrice)
    if (name && pos(v) && !(toId(name) in out)) out[toId(name)] = v
  }
  return out
}

/**
 * Fetch pair rates (poe2scout first, poe.ninja fallback) and attach altExalts from the other source.
 * @param {{ league?: string, prices?: { source?: string, exalts?: Record<string, number> } }} [opts]
 *   `prices`: an already fetched PriceSnapshot (public/prices.json) used for altExalts when its source differs.
 * @returns {Promise<ExchangeSnapshot>}
 */
export async function fetchExchangeSnapshot({ league, prices } = {}) {
  let base
  try {
    base = await fromScout(league)
  } catch (e) {
    console.warn(`exchange pairs: poe2scout failed (${/** @type {Error} */ (e).message}); trying poe.ninja`)
    base = await fromNinja(league)
  }
  const fromScoutSrc = base.source.startsWith('poe2scout')
  /** @type {Record<string, number> | undefined} */ let altExalts
  /** @type {string | undefined} */ let altSource
  const pricesSrc = String(prices?.source ?? '')
  if (prices?.exalts && pricesSrc && (fromScoutSrc ? !pricesSrc.startsWith('poe2scout') : !pricesSrc.startsWith('poe.ninja'))) {
    altExalts = prices.exalts
    altSource = pricesSrc
  } else if (!fromScoutSrc) {
    try {
      altExalts = await scoutExalts(/** @type {string} */ (base.league))
      altSource = 'poe2scout'
    } catch (e) {
      console.warn(`exchange pairs: no alt prices (${/** @type {Error} */ (e).message})`)
    }
  }
  return buildSnapshot({ ...base, altExalts, altSource })
}

/**
 * Fetch and write public/exchange-pairs.json atomically. Throws on failure (old file untouched).
 * @param {{ league?: string, prices?: { source?: string, exalts?: Record<string, number> }, file?: string }} [opts]
 */
export async function updateExchangePairs({ league, prices, file = PAIRS_FILE } = {}) {
  const snap = await fetchExchangeSnapshot({ league, prices })
  await writeFile(file + '.tmp', serializeSnapshot(snap))
  await rename(file + '.tmp', file)
  return snap
}

async function main() {
  const league = process.argv[2] || process.env.POE2_LEAGUE || undefined
  /** @type {any} */ let prices
  try {
    prices = JSON.parse(await readFile(PRICES_FILE, 'utf8'))
  } catch {
    prices = undefined
  }
  const snap = await updateExchangePairs({ league: league ?? prices?.league, prices })
  const ids = new Set(snap.pairs.flatMap((p) => [p.from, p.to]))
  console.log(`exchange-pairs.json: ${snap.pairs.length} pairs over ${ids.size} currencies from ${snap.source}, league "${snap.league}"` +
    (snap.altExalts ? `; ${Object.keys(snap.altExalts).length} alt prices from ${snap.altSource}` : ''))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.warn(`WARNING: exchange pairs not updated: ${e.message}`)
  })
}
