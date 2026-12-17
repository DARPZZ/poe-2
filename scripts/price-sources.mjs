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
/** Currency-like (non-unique) poe2scout categories; the snapshot's `exalts` ids all come from these / NINJA_TYPES. */
export const SCOUT_CURRENCY_CATEGORIES = SCOUT_CATEGORIES
/** poe.ninja stash item overview types that hold unique items (see https://poe.ninja/docs/api). */
const NINJA_UNIQUE_TYPES = [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels',
  'UniqueSanctumRelics',
  'UniqueTablets',
]
/** poe2scout categories whose named (Name != null) entries are uniques. "map" = unique tablets. */
const SCOUT_UNIQUE_CATEGORIES = new Set(['accessory', 'armour', 'weapon', 'flask', 'jewel', 'sanctum', 'map'])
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
 * @property {Record<string, number>} [uniques] exact unique item name -> typical value in Exalted Orbs
 * @property {Record<string, { ilvl: number, exalts: number }[]>} [bases] plain (normal) base name -> price points by
 *   item level, ascending. Not fetched: as of 2026-12 neither poe.ninja (PoE 2 stash overview has no BaseType
 *   type; the exchange overview returns an empty list for it) nor poe2scout (Items/Categories lists only unique and
 *   currency categories) publishes PoE 2 base type prices. The site reads the field if a future source fills it.
 */

/**
 * @typedef {object} UniqueCandidate
 * @property {number} exalts value in Exalted Orbs
 * @property {string} [baseType]
 * @property {boolean} [corrupted]
 * @property {string} [variant]
 * @property {number} [listings] number of listings backing the price (poe.ninja only)
 */

/**
 * Reduce the price lines for one unique name to a single "typical" value.
 * Several lines can share a name: Runemastered bases, corrupted copies, roll variants, or the
 * same name on different bases. A user pasting a normal drop most likely has the plain version, so:
 *  1. prefer lines that are not corrupted, not on a "Runemastered" base and carry no variant tag;
 *  2. among those, take the line with the most listings (the commonly traded version);
 *     ties (and poe2scout, which has no listing counts) take the lowest price — a conservative
 *     list price rather than a rare premium roll.
 * If every line is "special", the same rule is applied to all lines.
 * @param {UniqueCandidate[]} lines
 * @returns {number | undefined}
 */
function typicalUniqueValue(lines) {
  const valid = lines.filter((l) => l.exalts > 0 && Number.isFinite(l.exalts))
  if (!valid.length) return undefined
  const plain = valid.filter((l) => !l.corrupted && !l.variant && !/^Runemastered /.test(l.baseType ?? ''))
  const pool = plain.length ? plain : valid
  pool.sort((a, b) => (b.listings ?? 0) - (a.listings ?? 0) || a.exalts - b.exalts)
  return pool[0].exalts
}

/**
 * @param {Map<string, UniqueCandidate[]>} byName
 * @returns {Record<string, number>}
 */
function reduceUniques(byName) {
  /** @type {Record<string, number>} */ const out = {}
  for (const [name, lines] of [...byName].sort((a, b) => a[0].localeCompare(b[0]))) {
    const v = typicalUniqueValue(lines)
    if (v !== undefined) out[name] = round(v)
  }
  return out
}

/**
 * @param {Map<string, UniqueCandidate[]>} byName @param {string} name @param {UniqueCandidate} c
 */
function addCandidate(byName, name, c) {
  const list = byName.get(name)
  if (list) list.push(c)
  else byName.set(name, [c])
}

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
  const snap = buildSnapshot('poe2scout', entry.Value, divine, byName)
  const uniques = scoutUniques(items)
  if (Object.keys(uniques).length) snap.uniques = uniques
  return snap
}

/**
 * Unique prices from a poe2scout Items list (CurrentPrice is already in Exalted Orbs).
 * @param {any[]} items
 * @returns {Record<string, number>}
 */
function scoutUniques(items) {
  /** @type {Map<string, UniqueCandidate[]>} */ const byName = new Map()
  for (const it of items ?? []) {
    if (!SCOUT_UNIQUE_CATEGORIES.has(it.CategoryApiId) || !it.Name) continue
    addCandidate(byName, it.Name, { exalts: Number(it.CurrentPrice), baseType: it.Type })
  }
  return reduceUniques(byName)
}

/**
 * Unique item prices from poe.ninja's stash item overview, in Exalted Orbs.
 * primaryValue is in the league's primary currency (Divine); core.rates.exalted converts it,
 * exactly like the exchange overview.
 * @param {string} league
 * @returns {Promise<Record<string, number>>}
 */
async function ninjaUniques(league) {
  /** @type {Map<string, UniqueCandidate[]>} */ const byName = new Map()
  for (const type of NINJA_UNIQUE_TYPES) {
    await sleep(DELAY_MS)
    let data
    try {
      data = await getJson(`${NINJA}/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${type}`)
    } catch (e) {
      console.warn(`poe.ninja ${type}: ${e.message}`)
      continue
    }
    const rate = Number(data?.core?.rates?.exalted)
    if (!(rate > 0) || !data.lines?.length) {
      console.warn(`poe.ninja ${type}: empty`)
      continue
    }
    for (const line of data.lines) {
      if (!line?.name) continue
      addCandidate(byName, line.name, {
        exalts: Number(line.primaryValue) * rate,
        baseType: line.baseType,
        corrupted: !!line.corrupted,
        variant: line.variant || undefined,
        listings: Number(line.listingCount) || 0,
      })
    }
  }
  return reduceUniques(byName)
}

/**
 * poe2scout uniques only (used when poe.ninja currency worked but its unique endpoints did not).
 * @param {string} league
 */
async function scoutUniquesFor(league) {
  const leagues = await getJson(`${SCOUT}/Leagues`)
  const entry = leagues.find((l) => l.Value === league)
  if (!entry) throw new Error(`poe2scout: league ${league} not found`)
  await sleep(DELAY_MS)
  return scoutUniques(await getJson(`${SCOUT}/Leagues/${encodeURIComponent(entry.Value)}/Items`))
}

/**
 * Fetch a live price snapshot: poe.ninja first, poe2scout as fallback.
 * Unique prices are optional: any failure there leaves `uniques` out and keeps the currency snapshot.
 * @param {{ league?: string }} [opts]
 * @returns {Promise<PriceSnapshot>}
 */
export async function fetchSnapshot({ league } = {}) {
  let snap
  try {
    snap = await fromPoeNinja(league)
  } catch (e) {
    console.warn(`poe.ninja failed (${e.message}); trying poe2scout`)
    return fromPoe2Scout(league)
  }
  try {
    let uniques = await ninjaUniques(snap.league)
    if (!Object.keys(uniques).length) {
      console.warn('poe.ninja uniques: empty; trying poe2scout')
      await sleep(DELAY_MS)
      uniques = await scoutUniquesFor(snap.league)
    }
    if (Object.keys(uniques).length) snap.uniques = uniques
  } catch (e) {
    console.warn(`unique prices unavailable: ${e.message}`)
  }
  return snap
}
