// Price sources for the build-time snapshot (public/prices.json).
// Plain ESM, Node 20+ (global fetch), no dependencies.
// Primary: poe.ninja exchange overview. Fallback: poe2scout.
// All values are normalised to Exalted Orbs.

import { setTimeout as sleep } from 'node:timers/promises'

const UA = 'poe2-craft-advisor/0.1 (fan-made, static site)'
const NINJA = 'https://poe.ninja/poe2/api/economy'
const SCOUT = 'https://api.poe2scout.com/poe2'
/** poe.ninja exchange overview types we care about (Ritual = Omens, Breach = Catalysts). */
const NINJA_TYPES = ['Currency', 'Ritual', 'Essences', 'Runes', 'SoulCores', 'Abyss', 'Breach']
/** poe2scout categories that map to the above. */
const SCOUT_CATEGORIES = new Set(['currency', 'ritual', 'essences', 'runes', 'abyss', 'breach'])
const DELAY_MS = 1500

/**
 * @typedef {object} PriceSnapshot
 * @property {string} source
 * @property {string} updatedAt ISO timestamp
 * @property {string} league
 * @property {Record<string, number>} exalts normalised id -> value in Exalted Orbs
 * @property {number} divineInExalts
 * @property {boolean} isFallback
 * @property {Record<string, number>} [extra] display name -> value in Exalted Orbs
 */

/**
 * Normalise a display name to the site's currency id convention.
 * "Artificer's Orb" -> "artificers-orb".
 * @param {string} name
 */
export function toId(name) {
  return name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * GET JSON with UA, 15 s timeout and a single 429 Retry-After retry.
 * @param {string} url
 */
async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (res.ok) return res.json()
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 30, 120)
      console.warn(`429 from ${url}; retrying in ${wait}s`)
      await sleep(wait * 1000)
      continue
    }
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
}

/** @param {number} v */
const round = (v) => Number(v.toPrecision(5))

/**
 * Build a snapshot object from a name -> exalts map.
 * @param {string} source @param {string} league @param {number} divine
 * @param {Map<string, number>} byName
 * @returns {PriceSnapshot}
 */
function buildSnapshot(source, league, divine, byName) {
  /** @type {Record<string, number>} */ const exalts = {}
  /** @type {Record<string, number>} */ const extra = {}
  for (const [name, v] of [...byName].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!(v > 0) || !Number.isFinite(v)) continue
    extra[name] = round(v)
    const id = toId(name)
    if (!(id in exalts)) exalts[id] = round(v)
  }
  // Synthetic "any type" ids used by the site: median of the matching items.
  for (const [id, re] of /** @type {const} */ ([
    ['perfect-essence', /^Perfect Essence of /],
    ['preserved-bone', /^Preserved (Jawbone|Rib|Collarbone)$/],
  ])) {
    const vals = Object.entries(extra).filter(([n]) => re.test(n)).map(([, v]) => v).sort((a, b) => a - b)
    if (vals.length && !(id in exalts)) exalts[id] = vals[Math.floor(vals.length / 2)]
  }
  exalts['exalted-orb'] = 1
  exalts['divine-orb'] = round(divine)
  if (Object.keys(exalts).length < 10) throw new Error(`${source}: only ${Object.keys(exalts).length} prices`)
  return {
    source,
    updatedAt: new Date().toISOString(),
    league,
    exalts,
    divineInExalts: round(divine),
    isFallback: false,
    extra,
  }
}

/** @param {string} [league] @returns {Promise<PriceSnapshot>} */
async function fromPoeNinja(league) {
  if (!league) {
    const leagues = await getJson(`${NINJA}/leagues`)
    league = leagues?.[0]?.name ?? leagues?.[0]?.id
    if (!league) throw new Error('poe.ninja: no leagues')
    await sleep(DELAY_MS)
  }
  /** @type {Map<string, number>} */ const byName = new Map()
  let divine = 0
  for (const [i, type] of NINJA_TYPES.entries()) {
    if (i) await sleep(DELAY_MS)
    let data
    try {
      data = await getJson(`${NINJA}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`)
    } catch (e) {
      console.warn(`poe.ninja ${type}: ${e.message}`)
      continue
    }
    const rate = Number(data?.core?.rates?.exalted)
    if (!(rate > 0) || !data.lines?.length) {
      console.warn(`poe.ninja ${type}: empty`)
      continue
    }
    if (data.core.primary === 'divine' && !divine) divine = rate
    const names = new Map([...(data.items ?? []), ...(data.core.items ?? [])].map((it) => [it.id, it.name]))
    for (const line of data.lines) {
      const name = names.get(line.id)
      const v = Number(line.primaryValue) * rate
      if (name && v > 0 && !byName.has(name)) byName.set(name, v)
    }
  }
  if (!divine) divine = byName.get('Divine Orb') ?? 0
  if (!(divine > 0) || byName.size === 0) throw new Error('poe.ninja: empty result')
  return buildSnapshot('poe.ninja', league, divine, byName)
}

/** @param {string} [league] @returns {Promise<PriceSnapshot>} */
async function fromPoe2Scout(league) {
  const leagues = await getJson(`${SCOUT}/Leagues`)
  const entry = league ? leagues.find((l) => l.Value === league) : (leagues.find((l) => l.IsCurrent) ?? leagues[0])
  if (!entry) throw new Error(`poe2scout: league ${league} not found`)
  await sleep(DELAY_MS)
  const items = await getJson(`${SCOUT}/Leagues/${encodeURIComponent(entry.Value)}/Items`)
  /** @type {Map<string, number>} */ const byName = new Map()
  for (const it of items ?? []) {
    if (!SCOUT_CATEGORIES.has(it.CategoryApiId)) continue
    const name = it.Text ?? it.Name
    const v = Number(it.CurrentPrice)
    if (name && v > 0 && !byName.has(name)) byName.set(name, v)
  }
  const divine = Number(entry.DivinePrice) || byName.get('Divine Orb') || 0
  if (!(divine > 0) || byName.size === 0) throw new Error('poe2scout: empty result')
  return buildSnapshot('poe2scout', entry.Value, divine, byName)
}

/**
 * Fetch a live price snapshot: poe.ninja first, poe2scout as fallback.
 * @param {{ league?: string }} [opts]
 * @returns {Promise<PriceSnapshot>}
 */
export async function fetchSnapshot({ league } = {}) {
  try {
    return await fromPoeNinja(league)
  } catch (e) {
    console.warn(`poe.ninja failed (${e.message}); trying poe2scout`)
  }
  return fromPoe2Scout(league)
}
