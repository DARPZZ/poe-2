import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseItemText } from '../parser'
import { analyzeItem } from '../advisor'
import {
  DEFAULT_LEAGUE,
  buildTradeQuery,
  buildTradeUrl,
  buildTradeUrlLegacy,
  matchTradeStat,
  type TradeBreadth,
  type TradeLinkOptions,
} from '../trade-link'
import tradeStats from '../../data/trade-stats.json'
import type { ModAssessment, ParsedItem, ParsedMod } from '../types'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const HELMET = `Item Class: Helmets
Rarity: Rare
Doom Crown
Gladiatorial Helm
--------
Armour: 250
Evasion Rating: 220
--------
Requires: Level 75, 60 Str, 60 Dex
--------
Item Level: 81
--------
+92 to maximum Life
+38% to Fire Resistance
+31% to Cold Resistance
+12 to Dexterity
14% increased Rarity of Items found
+64 to Accuracy Rating`

const BOW = `Item Class: Bows
Rarity: Rare
Storm Thirst
Warmonger Bow
--------
Physical Damage: 80-140
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 77, 174 Dex
--------
Item Level: 82
--------
164% increased Physical Damage
Adds 22 to 38 Physical Damage
+3 to Level of all Projectile Skills
14% increased Attack Speed
+9 to Strength
Gain 6 Life per Enemy Killed`

const UNIQUE_RING = `Item Class: Rings
Rarity: Unique
Blackheart
Iron Ring
--------
Requires: Level 8
--------
Item Level: 70
--------
Adds 1 to 4 Physical Damage to Attacks (implicit)
--------
Adds 2 to 6 Physical Damage to Attacks
+8% to Chaos Resistance
+34 to maximum Life
5% chance to inflict Bleeding on Hit
--------
Corrupted`

const UNIQUE_RING_CLEAN = UNIQUE_RING.replace(/\n--------\nCorrupted$/, '')

const NORMAL_BASE = `Item Class: Body Armours
Rarity: Normal
Expert Plate
--------
Armour: 500
--------
Item Level: 82`

const MAGIC_RING = `Item Class: Rings
Rarity: Magic
Sapphire Ring of the Tiger
--------
Item Level: 79
--------
+20% to Cold Resistance (implicit)
--------
+15 to Strength
+41 to maximum Life`

/** Low-ilvl rare with a "reduced" mod (flipped to a negative "increased" roll on trade). */
const LOW_RING = `Item Class: Rings
Rarity: Rare
Grim Loop
Iron Ring
--------
Item Level: 40
--------
Adds 1 to 4 Physical Damage to Attacks (implicit)
--------
+30 to maximum Life
+20% to Fire Resistance
10% reduced Attribute Requirements`

const HELMET_STAT_IDS = {
  life: 'explicit.stat_3299347043',
  fire: 'explicit.stat_3372524247',
  cold: 'explicit.stat_4220027924',
  dex: 'explicit.stat_3261801346',
  rarity: 'explicit.stat_3917489142',
  accuracy: 'explicit.stat_803737631',
}
const BOW_STAT_IDS = {
  physPct: 'explicit.stat_1509134228',
  addsPhys: 'explicit.stat_1940865751',
  projLevels: 'explicit.stat_1202301673',
  attackSpeedLocal: 'explicit.stat_210067635',
  str: 'explicit.stat_4080418644',
  lifeOnKill: 'explicit.stat_3695891184',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface StatFilter { id: string; value?: { min: number }; disabled?: boolean }
interface StatGroup { type: 'and' | 'count'; value?: { min: number }; filters: StatFilter[] }
interface Query {
  status: { option: string }
  name?: string
  type?: string
  stats: StatGroup[]
  filters: {
    type_filters: { filters: Record<string, { option?: string; min?: number } | undefined> }
    misc_filters?: { filters: Record<string, { option?: string; min?: number } | undefined> }
  }
}
interface Body { query: Query; sort: { price: string } }

const STATS = tradeStats as { id: string; text: string; type: string }[]
const STAT_BY_ID = new Map(STATS.map((s) => [s.id, s]))

const BREADTHS: TradeBreadth[] = ['exact', 'similar', 'broad']

function load(text: string): { item: ParsedItem; assessments: ModAssessment[] } {
  const item = parseItemText(text)
  return { item, assessments: analyzeItem(item).mods }
}

function query(text: string, opts: TradeLinkOptions = {}, withAssessments = true): Body {
  const { item, assessments } = load(text)
  return buildTradeQuery(item, withAssessments ? { assessments, ...opts } : opts) as Body
}

function allFilters(q: Body): StatFilter[] {
  return q.query.stats.flatMap((g) => g.filters)
}
function activeFilters(q: Body): StatFilter[] {
  return allFilters(q).filter((f) => !f.disabled)
}
function disabledFilters(q: Body): StatFilter[] {
  return allFilters(q).filter((f) => f.disabled)
}
function filterById(q: Body, id: string): StatFilter | undefined {
  return allFilters(q).find((f) => f.id === id)
}
function minOf(q: Body, id: string): number | undefined {
  return filterById(q, id)?.value?.min
}

function mod(text: string, kind: ParsedMod['kind'] = 'prefix', extra: Partial<ParsedMod> = {}): ParsedMod {
  return { text, kind, values: (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number), ...extra }
}

/** A minimal ParsedItem for cases the item-text fixtures don't reach. */
function makeItem(over: Partial<ParsedItem>): ParsedItem {
  return {
    rarity: 'Rare',
    name: 'Test Name',
    baseType: 'Gold Ring',
    itemClass: 'Ring',
    itemLevel: 80,
    corrupted: false,
    mirrored: false,
    unidentified: false,
    requirements: {},
    implicits: [],
    explicits: [],
    rawText: '',
    unparsed: [],
    ...over,
  }
}

/** The rolled value the trade site counts for a mod: the single number, or the average of "X to Y". */
function rolledValue(m: ParsedMod): number {
  const nums = (m.text.replace(/\((?:\s*-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?\s*)\)/g, '').match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
  return / to \d/.test(m.text) && nums.length >= 2 ? (nums[0] + nums[1]) / 2 : nums[0]
}

function base64UrlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

const TRADE_PREFIX = 'https://www.pathofexile.com/trade2/search/poe2/'

const FIXTURES: Record<string, string> = {
  helmet: HELMET,
  bow: BOW,
  unique: UNIQUE_RING,
  normal: NORMAL_BASE,
  magic: MAGIC_RING,
  lowRing: LOW_RING,
}

// ---------------------------------------------------------------------------
// Fixture sanity: the parser reads the items the way these tests assume
// ---------------------------------------------------------------------------

describe('fixtures', () => {
  it('parse as expected', () => {
    const h = parseItemText(HELMET)
    expect(h).toMatchObject({ rarity: 'Rare', itemClass: 'Helmet', baseType: 'Gladiatorial Helm', itemLevel: 81 })
    expect(h.explicits).toHaveLength(6)
    const b = parseItemText(BOW)
    expect(b).toMatchObject({ rarity: 'Rare', itemClass: 'Bow', baseType: 'Warmonger Bow', itemLevel: 82 })
    expect(b.explicits).toHaveLength(6)
    const u = parseItemText(UNIQUE_RING)
    expect(u).toMatchObject({ rarity: 'Unique', itemClass: 'Ring', name: 'Blackheart', baseType: 'Iron Ring', corrupted: true })
    expect(parseItemText(UNIQUE_RING_CLEAN).corrupted).toBe(false)
    expect(parseItemText(NORMAL_BASE)).toMatchObject({ rarity: 'Normal', baseType: 'Expert Plate', itemLevel: 82 })
    expect(parseItemText(MAGIC_RING)).toMatchObject({ rarity: 'Magic', baseType: 'Sapphire Ring', itemLevel: 79 })
    expect(parseItemText(LOW_RING)).toMatchObject({ rarity: 'Rare', itemClass: 'Ring', itemLevel: 40 })
  })
})

// ---------------------------------------------------------------------------
// matchTradeStat
// ---------------------------------------------------------------------------

describe('matchTradeStat', () => {
  it('matches a flat explicit stat and keeps the rolled value', () => {
    expect(matchTradeStat(mod('+92 to maximum Life'))).toEqual({ id: 'explicit.stat_3299347043', value: 92 })
  })

  it('matches percentage resistances', () => {
    expect(matchTradeStat(mod('+38% to Fire Resistance', 'suffix'))).toEqual({ id: 'explicit.stat_3372524247', value: 38 })
  })

  it('uses the average of "Adds X to Y"', () => {
    expect(matchTradeStat(mod('Adds 22 to 38 Physical Damage'))).toEqual({ id: 'explicit.stat_1940865751', value: 30 })
  })

  it('ignores roll-range annotations like "+82(80-89)"', () => {
    expect(matchTradeStat(mod('+82(80-89) to maximum Life'))).toEqual({ id: 'explicit.stat_3299347043', value: 82 })
  })

  it('ignores copy-paste tags like "(crafted)"', () => {
    expect(matchTradeStat(mod('+92 to maximum Life (crafted)'))).toEqual({ id: 'explicit.stat_3299347043', value: 92 })
  })

  it('is case and whitespace insensitive', () => {
    expect(matchTradeStat(mod('Gain 6 Life per Enemy Killed', 'suffix'))?.id).toBe('explicit.stat_3695891184')
    expect(matchTradeStat(mod('+92   to   MAXIMUM life'))?.id).toBe('explicit.stat_3299347043')
  })

  it('flips "reduced" to the "increased" stat with a negative value', () => {
    expect(matchTradeStat(mod('10% reduced Attribute Requirements', 'suffix'))).toEqual({
      id: 'explicit.stat_3639275092',
      value: -10,
    })
  })

  it('uses the implicit stat type for implicits', () => {
    expect(matchTradeStat(mod('+20% to Cold Resistance', 'implicit'))).toEqual({ id: 'implicit.stat_4220027924', value: 20 })
  })

  it('falls back to the explicit stat when no implicit stat has that text', () => {
    expect(STATS.some((s) => s.type === 'implicit' && /^#% increased Physical Damage/.test(s.text))).toBe(false)
    expect(matchTradeStat(mod('164% increased Physical Damage', 'implicit'))).toEqual({ id: 'explicit.stat_1509134228', value: 164 })
  })

  it('uses fractured / desecrated / rune stat types', () => {
    expect(matchTradeStat(mod('+92 to maximum Life', 'prefix', { fractured: true }))?.id).toBe('fractured.stat_3299347043')
    expect(matchTradeStat(mod('+92 to maximum Life', 'prefix', { desecrated: true }))?.id).toBe('desecrated.stat_3299347043')
    expect(matchTradeStat(mod('+15 to Strength', 'rune'))?.id).toBe('rune.stat_4080418644')
  })

  it('prefers the global variant when no item class is known', () => {
    expect(matchTradeStat(mod('+64 to Accuracy Rating'))?.id).toBe('explicit.stat_803737631')
    expect(matchTradeStat(mod('+50 to maximum Energy Shield'))?.id).toBe('explicit.stat_3489782002')
  })

  it('returns undefined for text with no trade stat', () => {
    expect(matchTradeStat(mod('Totally made up modifier of Nonsense 42'))).toBeUndefined()
    expect(matchTradeStat(mod(''))).toBeUndefined()
  })

  it('every id it returns for the fixtures exists in trade-stats.json', () => {
    for (const text of Object.values(FIXTURES)) {
      const item = parseItemText(text)
      for (const m of [...item.implicits, ...item.explicits]) {
        const hit = matchTradeStat(m)
        if (hit) expect(STAT_BY_ID.has(hit.id), `${m.text} -> ${hit.id}`).toBe(true)
      }
    }
  })

  // Multi-line trade stats share a first line with the plain rarity stat; the single-line one must win.
  it('matches plain item rarity to the single-line rarity stat, not the multi-line unique one', () => {
    expect(matchTradeStat(mod('14% increased Rarity of Items found', 'suffix'))).toEqual({
      id: 'explicit.stat_3917489142',
      value: 14,
    })
  })
})

// ---------------------------------------------------------------------------
// buildTradeQuery: invariants across every fixture and breadth
// ---------------------------------------------------------------------------

describe('buildTradeQuery invariants', () => {
  for (const [label, text] of Object.entries(FIXTURES)) {
    for (const breadth of BREADTHS) {
      describe(`${label} / ${breadth}`, () => {
        const q = query(text, { breadth })

        it('has online status and sorts by price ascending', () => {
          expect(q.query.status).toEqual({ option: 'online' })
          expect(q.sort).toEqual({ price: 'asc' })
        })

        it('only uses stat ids that exist in trade-stats.json', () => {
          for (const f of allFilters(q)) expect(STAT_BY_ID.has(f.id), f.id).toBe(true)
        })

        it('starts with an "and" group; count groups have 1 <= min <= filter count', () => {
          expect(q.query.stats[0].type).toBe('and')
          for (const g of q.query.stats) {
            expect(['and', 'count']).toContain(g.type)
            if (g.type === 'count') {
              expect(g.value?.min).toBeGreaterThanOrEqual(1)
              expect(g.value!.min).toBeLessThanOrEqual(g.filters.filter((f) => !f.disabled).length)
            }
          }
        })

        it('never asks for more than the item rolled', () => {
          const item = parseItemText(text)
          for (const m of [...item.implicits, ...item.explicits]) {
            const hit = matchTradeStat(m)
            if (!hit || hit.value === undefined) continue
            for (const f of allFilters(q)) {
              if (f.id !== hit.id || !f.value) continue
              if (hit.value < 0) continue
              expect(f.value.min, `${m.text}`).toBeLessThanOrEqual(rolledValue(m))
            }
          }
          for (const f of allFilters(q)) if (f.value) expect(f.value.min).toBeGreaterThan(0)
        })

        it('keeps ilvl under type_filters, never under misc_filters', () => {
          expect(q.query.filters.misc_filters?.filters.ilvl).toBeUndefined()
        })

        it('lists no stat id twice', () => {
          const ids = allFilters(q).map((f) => f.id)
          expect(new Set(ids).size).toBe(ids.length)
        })
      })
    }
  }
})

// ---------------------------------------------------------------------------
// buildTradeQuery: rare helmet
// ---------------------------------------------------------------------------

describe('buildTradeQuery: rare helmet', () => {
  it('exact: exact base type, ilvl min, every matched mod required at ~90%', () => {
    const q = query(HELMET, { breadth: 'exact' })
    expect(q.query.type).toBe('Gladiatorial Helm')
    expect(q.query.name).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category).toBeUndefined()
    expect(q.query.filters.type_filters.filters.rarity).toEqual({ option: 'rare' })
    expect(q.query.filters.type_filters.filters.ilvl).toEqual({ min: 81 })
    expect(disabledFilters(q)).toHaveLength(0)
    expect(minOf(q, HELMET_STAT_IDS.life)).toBe(82) // floor(92 * 0.9)
    expect(minOf(q, HELMET_STAT_IDS.fire)).toBe(34)
    expect(minOf(q, HELMET_STAT_IDS.cold)).toBe(27)
    expect(minOf(q, HELMET_STAT_IDS.dex)).toBe(10)
    expect(minOf(q, HELMET_STAT_IDS.accuracy)).toBe(57)
    for (const id of [HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire, HELMET_STAT_IDS.cold, HELMET_STAT_IDS.dex, HELMET_STAT_IDS.accuracy]) {
      expect(filterById(q, id), id).toBeDefined()
    }
    // Rarity uses only the single-line stat (not the multi-line unique-only ones), required.
    const rarity = allFilters(q).filter((f) => /increased Rarity of Items found/.test(STAT_BY_ID.get(f.id)!.text))
    expect(rarity.map((f) => f.id)).toEqual([HELMET_STAT_IDS.rarity])
    expect(rarity.every((f) => f.value?.min === 12 && !f.disabled)).toBe(true)
  })

  it('similar: category search, no base type, no ilvl, valuable mods active and filler unticked', () => {
    const q = query(HELMET, { breadth: 'similar' })
    expect(q.query.type).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category).toEqual({ option: 'armour.helmet' })
    expect(q.query.filters.type_filters.filters.ilvl).toBeUndefined()

    const active = activeFilters(q).map((f) => f.id)
    const disabled = disabledFilters(q).map((f) => f.id)
    expect(active).toEqual(expect.arrayContaining([HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire, HELMET_STAT_IDS.cold]))
    // Dexterity and accuracy are rated filler by the advisor: present but unticked.
    expect(disabled).toEqual(expect.arrayContaining([HELMET_STAT_IDS.dex, HELMET_STAT_IDS.accuracy]))
    expect(active).not.toContain(HELMET_STAT_IDS.dex)
    expect(active).not.toContain(HELMET_STAT_IDS.accuracy)
    expect(minOf(q, HELMET_STAT_IDS.life)).toBe(69) // floor(92 * 0.75)
    expect(minOf(q, HELMET_STAT_IDS.dex)).toBe(9)
  })

  it('similar: more than three valuable mods become an "all but one" count group', () => {
    const { item, assessments } = load(HELMET)
    const valuable = assessments.filter((a) => a.rating === 'good' || a.rating === 'great' || (a.def?.value ?? -1) >= 6)
    expect(valuable.length).toBeGreaterThan(3)
    const q = buildTradeQuery(item, { assessments }) as Body
    const count = q.query.stats.find((g) => g.type === 'count')
    expect(count).toBeDefined()
    expect(count!.value?.min).toBe(valuable.length - 1)
    expect(count!.filters.every((f) => !f.disabled)).toBe(true)
  })

  it('broad: category search, only the top three mods active, 2 of 3 required at ~60%', () => {
    const q = query(HELMET, { breadth: 'broad' })
    expect(q.query.type).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category).toEqual({ option: 'armour.helmet' })
    expect(q.query.filters.type_filters.filters.ilvl).toBeUndefined()
    const count = q.query.stats.find((g) => g.type === 'count')!
    expect(count.value).toEqual({ min: 2 })
    expect(count.filters.map((f) => f.id)).toEqual([HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire, HELMET_STAT_IDS.cold])
    expect(activeFilters(q)).toHaveLength(3)
    expect(minOf(q, HELMET_STAT_IDS.life)).toBe(55) // floor(92 * 0.6)
    expect(disabledFilters(q).map((f) => f.id)).toEqual(expect.arrayContaining([HELMET_STAT_IDS.dex, HELMET_STAT_IDS.accuracy]))
  })

  it('mins shrink exact > similar > broad for every mod', () => {
    const [e, s, b] = BREADTHS.map((breadth) => query(HELMET, { breadth }))
    for (const id of [HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire, HELMET_STAT_IDS.cold, HELMET_STAT_IDS.accuracy]) {
      const [me, ms, mb] = [minOf(e, id)!, minOf(s, id)!, minOf(b, id)!]
      expect(me, id).toBeGreaterThan(ms)
      expect(ms, id).toBeGreaterThan(mb)
    }
    for (const id of [HELMET_STAT_IDS.dex]) {
      expect(minOf(e, id)!).toBeGreaterThanOrEqual(minOf(s, id)!)
      expect(minOf(s, id)!).toBeGreaterThanOrEqual(minOf(b, id)!)
    }
  })

  it('mins are floor(value × factor) for the breadth factors 0.9 / 0.75 / 0.6', () => {
    const factors: Record<TradeBreadth, number> = { exact: 0.9, similar: 0.75, broad: 0.6 }
    for (const breadth of BREADTHS) {
      const q = query(HELMET, { breadth })
      for (const [id, v] of [[HELMET_STAT_IDS.life, 92], [HELMET_STAT_IDS.fire, 38], [HELMET_STAT_IDS.accuracy, 64]] as const) {
        expect(minOf(q, id), `${breadth} ${id}`).toBe(Math.floor(v * factors[breadth]))
      }
    }
  })

  it('without assessments, similar still requires the first two mods (not "any rare helmet")', () => {
    const q = query(HELMET, { breadth: 'similar' }, false)
    const active = activeFilters(q).map((f) => f.id)
    expect(active).toEqual([HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire])
    expect(disabledFilters(q).length).toBeGreaterThan(0)
  })

  it('lists filters in item order', () => {
    const q = query(HELMET, { breadth: 'exact' })
    const ids = q.query.stats[0].filters.map((f) => f.id)
    expect(ids).toEqual(Object.values(HELMET_STAT_IDS))
  })

  it('uses local stats for armour-type mods on armour, global otherwise', () => {
    const es = mod('+50 to maximum Energy Shield')
    const helmet = makeItem({ itemClass: 'Helmet', baseType: 'Gladiatorial Helm', explicits: [es] })
    const ring = makeItem({ itemClass: 'Ring', explicits: [es] })
    const qh = buildTradeQuery(helmet, { breadth: 'exact' }) as Body
    const qr = buildTradeQuery(ring, { breadth: 'exact' }) as Body
    expect(allFilters(qh).map((f) => f.id)).toEqual(['explicit.stat_4052037485']) // "(Local)"
    expect(allFilters(qr).map((f) => f.id)).toEqual(['explicit.stat_3489782002'])
    // Accuracy on a helmet is global.
    const qa = query(HELMET, { breadth: 'exact' })
    expect(filterById(qa, 'explicit.stat_691932474')).toBeUndefined()
  })

  // Unticked filters list only ids[0]; it must be the plain single-line rarity stat.
  it('lists the plain rarity stat when rarity is an unticked filter', () => {
    const q = query(HELMET, { breadth: 'broad' })
    const rarity = allFilters(q).filter((f) => /increased Rarity of Items found/.test(STAT_BY_ID.get(f.id)!.text))
    expect(rarity.map((f) => f.id)).toEqual([HELMET_STAT_IDS.rarity])
  })
})

// ---------------------------------------------------------------------------
// buildTradeQuery: rare bow
// ---------------------------------------------------------------------------

describe('buildTradeQuery: rare bow', () => {
  it('maps every mod, using local stats on a weapon', () => {
    const q = query(BOW, { breadth: 'exact' })
    expect(allFilters(q).map((f) => f.id)).toEqual(Object.values(BOW_STAT_IDS))
    expect(STAT_BY_ID.get(BOW_STAT_IDS.attackSpeedLocal)!.text).toMatch(/\(Local\)$/)
  })

  it('exact: base type + ilvl, adds X to Y filtered on the average', () => {
    const q = query(BOW, { breadth: 'exact' })
    expect(q.query.type).toBe('Warmonger Bow')
    expect(q.query.filters.type_filters.filters.ilvl).toEqual({ min: 82 })
    expect(minOf(q, BOW_STAT_IDS.addsPhys)).toBe(27) // avg 30 * 0.9
    expect(minOf(q, BOW_STAT_IDS.addsPhys)!).toBeLessThanOrEqual(30)
    expect(minOf(q, BOW_STAT_IDS.physPct)).toBe(147)
    expect(minOf(q, BOW_STAT_IDS.projLevels)).toBe(2)
    expect(minOf(q, BOW_STAT_IDS.attackSpeedLocal)).toBe(12)
  })

  it('similar: weapon.bow category; damage mods active, str and life-on-kill unticked', () => {
    const q = query(BOW)
    expect(q.query.type).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category).toEqual({ option: 'weapon.bow' })
    const active = activeFilters(q).map((f) => f.id)
    expect(active.sort()).toEqual([BOW_STAT_IDS.physPct, BOW_STAT_IDS.addsPhys, BOW_STAT_IDS.projLevels, BOW_STAT_IDS.attackSpeedLocal].sort())
    expect(disabledFilters(q).map((f) => f.id).sort()).toEqual([BOW_STAT_IDS.str, BOW_STAT_IDS.lifeOnKill].sort())
    expect(minOf(q, BOW_STAT_IDS.addsPhys)).toBe(22) // floor(30 * 0.75)
    const count = q.query.stats.find((g) => g.type === 'count')!
    expect(count.value).toEqual({ min: 3 })
  })

  it('broad: the three most valuable damage mods, 2 of 3', () => {
    const q = query(BOW, { breadth: 'broad' })
    const count = q.query.stats.find((g) => g.type === 'count')!
    expect(count.value).toEqual({ min: 2 })
    expect(count.filters).toHaveLength(3)
    for (const f of count.filters) {
      expect([BOW_STAT_IDS.physPct, BOW_STAT_IDS.addsPhys, BOW_STAT_IDS.projLevels, BOW_STAT_IDS.attackSpeedLocal]).toContain(f.id)
    }
    expect(minOf(q, BOW_STAT_IDS.addsPhys)).toBe(18) // floor(30 * 0.6)
  })

  it('small rolls still get a min of at least 1', () => {
    const q = query(BOW, { breadth: 'broad' })
    expect(minOf(q, BOW_STAT_IDS.projLevels)).toBe(1) // floor(3 * 0.6) = 1
    const q2 = query(BOW, { breadth: 'broad', strictness: 0.1 })
    expect(minOf(q2, BOW_STAT_IDS.projLevels)).toBe(1) // floor(0.3) -> clamped to 1
  })
})

// ---------------------------------------------------------------------------
// buildTradeQuery: unique / normal / magic / negative rolls
// ---------------------------------------------------------------------------

describe('buildTradeQuery: unique', () => {
  for (const breadth of BREADTHS) {
    it(`${breadth}: searched by name + base type, no category, no ilvl, corrupted=true`, () => {
      const q = query(UNIQUE_RING, { breadth })
      expect(q.query.name).toBe('Blackheart')
      expect(q.query.type).toBe('Iron Ring')
      expect(q.query.filters.type_filters.filters.rarity).toEqual({ option: 'unique' })
      expect(q.query.filters.type_filters.filters.category).toBeUndefined()
      expect(q.query.filters.type_filters.filters.ilvl).toBeUndefined()
      expect(q.query.filters.misc_filters?.filters.corrupted).toEqual({ option: 'true' })
    })
  }

  it('an uncorrupted unique searches corrupted=false', () => {
    const q = query(UNIQUE_RING_CLEAN)
    expect(q.query.filters.misc_filters?.filters.corrupted).toEqual({ option: 'false' })
  })

  it('includes the implicit and the unknown mod (unticked in similar)', () => {
    const q = query(UNIQUE_RING)
    expect(filterById(q, 'implicit.stat_3032590688')).toBeDefined()
    const bleed = allFilters(q).find((f) => /Bleeding/.test(STAT_BY_ID.get(f.id)!.text))
    expect(bleed?.disabled).toBe(true)
  })

  it('does not include enchants on non-uniques but does on uniques', () => {
    const ench = mod('+15 to Strength', 'enchant')
    const rare = makeItem({ implicits: [ench] })
    const unique = makeItem({ rarity: 'Unique', name: 'Some Unique', implicits: [ench] })
    expect(allFilters(buildTradeQuery(rare, { breadth: 'exact' }) as Body)).toHaveLength(0)
    expect(allFilters(buildTradeQuery(unique, { breadth: 'exact' }) as Body).map((f) => f.id)).toEqual(['enchant.stat_4080418644'])
  })
})

describe('buildTradeQuery: Normal / Magic bases', () => {
  for (const breadth of BREADTHS) {
    it(`${breadth}: Normal base keeps base type + ilvl and has no category`, () => {
      const q = query(NORMAL_BASE, { breadth })
      expect(q.query.type).toBe('Expert Plate')
      expect(q.query.name).toBeUndefined()
      expect(q.query.filters.type_filters.filters).toEqual({ rarity: { option: 'normal' }, ilvl: { min: 82 } })
      expect(allFilters(q)).toHaveLength(0)
      expect(q.query.filters.misc_filters).toBeUndefined()
    })

    it(`${breadth}: Magic item keeps base type + ilvl and has no category`, () => {
      const q = query(MAGIC_RING, { breadth })
      expect(q.query.type).toBe('Sapphire Ring')
      expect(q.query.name).toBeUndefined()
      expect(q.query.filters.type_filters.filters).toEqual({ rarity: { option: 'magic' }, ilvl: { min: 79 } })
      expect(allFilters(q).length).toBeGreaterThan(0)
    })
  }

  it('magic item: stats include its implicit and explicits', () => {
    const q = query(MAGIC_RING, { breadth: 'exact' })
    expect(allFilters(q).map((f) => f.id).sort()).toEqual(
      ['implicit.stat_4220027924', 'explicit.stat_4080418644', 'explicit.stat_3299347043'].sort(),
    )
  })
})

describe('buildTradeQuery: low-ilvl rare with a negative roll', () => {
  it('exact does not add an ilvl min below 75', () => {
    const q = query(LOW_RING, { breadth: 'exact' })
    expect(q.query.type).toBe('Iron Ring')
    expect(q.query.filters.type_filters.filters.ilvl).toBeUndefined()
  })

  it('uses accessory.ring in similar/broad', () => {
    for (const breadth of ['similar', 'broad'] as const) {
      expect(query(LOW_RING, { breadth }).query.filters.type_filters.filters.category).toEqual({ option: 'accessory.ring' })
    }
  })

  it('a "reduced" roll becomes the "increased" stat with no min, in every breadth', () => {
    for (const breadth of BREADTHS) {
      const q = query(LOW_RING, { breadth })
      const f = filterById(q, 'explicit.stat_3639275092')
      expect(f, breadth).toBeDefined()
      expect(f!.value, breadth).toBeUndefined()
    }
  })

  it('negative rolls have no min even at strictness 1', () => {
    const item = makeItem({ explicits: [mod('25% reduced Attribute Requirements', 'suffix')] })
    const q = buildTradeQuery(item, { breadth: 'exact', strictness: 1 }) as Body
    expect(allFilters(q)).toEqual([{ id: 'explicit.stat_3639275092' }])
  })
})

describe('buildTradeQuery: fractional rolls', () => {
  it('sub-1 values keep one decimal and stay at or below the roll', () => {
    const item = makeItem({
      itemClass: 'Bow',
      baseType: 'Warmonger Bow',
      explicits: [mod('+0.5% to Critical Hit Chance', 'suffix')],
    })
    const q = buildTradeQuery(item, { breadth: 'exact' }) as Body
    const f = allFilters(q)
    expect(f).toHaveLength(1)
    expect(f[0].value?.min).toBe(0.4) // floor(0.45 * 10) / 10
  })
})

// ---------------------------------------------------------------------------
// buildTradeQuery: options
// ---------------------------------------------------------------------------

describe('buildTradeQuery options', () => {
  it('default breadth equals "similar"', () => {
    for (const text of Object.values(FIXTURES)) {
      expect(query(text)).toEqual(query(text, { breadth: 'similar' }))
    }
    const { item } = load(HELMET)
    expect(buildTradeQuery(item)).toEqual(buildTradeQuery(item, { breadth: 'similar' }))
  })

  it('is deterministic', () => {
    for (const text of Object.values(FIXTURES)) {
      for (const breadth of BREADTHS) {
        const a = JSON.stringify(query(text, { breadth }))
        const b = JSON.stringify(query(text, { breadth }))
        expect(a).toBe(b)
      }
    }
  })

  it('does not mutate the item or the assessments', () => {
    const { item, assessments } = load(BOW)
    const before = JSON.stringify(item)
    const beforeA = assessments.map((a) => a.rating).join()
    buildTradeQuery(item, { breadth: 'broad', assessments, maxMods: 2 })
    expect(JSON.stringify(item)).toBe(before)
    expect(assessments.map((a) => a.rating).join()).toBe(beforeA)
  })

  it('strictness overrides the breadth factor', () => {
    expect(minOf(query(HELMET, { breadth: 'exact', strictness: 0.5 }), HELMET_STAT_IDS.life)).toBe(46)
    expect(minOf(query(HELMET, { breadth: 'broad', strictness: 1 }), HELMET_STAT_IDS.life)).toBe(92)
    expect(minOf(query(BOW, { breadth: 'similar', strictness: 1 }), BOW_STAT_IDS.addsPhys)).toBe(30)
  })

  it('strictness above 1 is clamped: never above the roll', () => {
    const q = query(HELMET, { breadth: 'exact', strictness: 3 })
    expect(minOf(q, HELMET_STAT_IDS.life)).toBe(92)
    expect(minOf(q, HELMET_STAT_IDS.fire)).toBe(38)
  })

  it('strictness does not change which mods are active', () => {
    const a = query(HELMET, { breadth: 'similar' })
    const b = query(HELMET, { breadth: 'similar', strictness: 0.95 })
    expect(activeFilters(a).map((f) => f.id)).toEqual(activeFilters(b).map((f) => f.id))
  })

  it('maxMods limits the mods and keeps the most valuable, in item order', () => {
    const q = query(HELMET, { breadth: 'exact', maxMods: 3 })
    expect(allFilters(q).map((f) => f.id)).toEqual([HELMET_STAT_IDS.life, HELMET_STAT_IDS.fire, HELMET_STAT_IDS.cold])

    const q1 = query(HELMET, { breadth: 'similar', maxMods: 1 })
    expect(allFilters(q1).map((f) => f.id)).toEqual([HELMET_STAT_IDS.life])

    const qb = query(BOW, { breadth: 'similar', maxMods: 4 })
    const ids = allFilters(qb).map((f) => f.id)
    expect(ids).toHaveLength(4)
    expect(ids).not.toContain(BOW_STAT_IDS.str)
    expect(ids).not.toContain(BOW_STAT_IDS.lifeOnKill)
  })

  it('default maxMods is 6 mods', () => {
    const item = makeItem({
      explicits: [
        mod('+92 to maximum Life'),
        mod('+38% to Fire Resistance', 'suffix'),
        mod('+31% to Cold Resistance', 'suffix'),
        mod('+20% to Lightning Resistance', 'suffix'),
        mod('+12 to Dexterity', 'suffix'),
        mod('+15 to Strength', 'suffix'),
        mod('+64 to Accuracy Rating'),
        mod('+13% to Chaos Resistance', 'suffix'),
      ],
    })
    const q = buildTradeQuery(item, { breadth: 'exact' }) as Body
    expect(allFilters(q)).toHaveLength(6)
    const big = buildTradeQuery(item, { breadth: 'exact', maxMods: 20 }) as Body
    expect(allFilters(big)).toHaveLength(8)
  })
})

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

describe('buildTradeUrlLegacy', () => {
  it('uses the poe2 trade search path with the encoded default league', () => {
    const { item } = load(HELMET)
    const url = buildTradeUrlLegacy(item)
    expect(url.startsWith(`${TRADE_PREFIX}${encodeURIComponent(DEFAULT_LEAGUE)}?q=`)).toBe(true)
    expect(DEFAULT_LEAGUE).toContain(' ')
    expect(url).not.toContain(' ')
  })

  it('?q= decodes back to the same JSON as buildTradeQuery', () => {
    for (const text of Object.values(FIXTURES)) {
      for (const breadth of BREADTHS) {
        const { item, assessments } = load(text)
        const opts = { breadth, assessments }
        const url = buildTradeUrlLegacy(item, 'Standard', opts)
        const q = new URL(url).searchParams.get('q')!
        expect(JSON.parse(q)).toEqual(buildTradeQuery(item, opts))
        expect(JSON.parse(decodeURIComponent(url.split('?q=')[1]))).toEqual(buildTradeQuery(item, opts))
      }
    }
  })

  it('encodes custom league names', () => {
    const { item } = load(MAGIC_RING)
    const url = buildTradeUrlLegacy(item, 'HC SSF/Test League')
    expect(url.startsWith(`${TRADE_PREFIX}HC%20SSF%2FTest%20League?q=`)).toBe(true)
  })
})

describe('buildTradeUrl', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('CompressionStream / DecompressionStream exist in this Node runtime', () => {
    expect(typeof CompressionStream).toBe('function')
    expect(typeof DecompressionStream).toBe('function')
  })

  it('returns the gzip search-id form under the encoded league', async () => {
    const { item, assessments } = load(BOW)
    const url = await buildTradeUrl(item, undefined, { assessments })
    const prefix = `${TRADE_PREFIX}${encodeURIComponent(DEFAULT_LEAGUE)}/`
    expect(url.startsWith(prefix)).toBe(true)
    const id = url.slice(prefix.length)
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/) // base64url, no padding
    expect(url).not.toContain('?q=')
  })

  it('the search id decodes (base64url -> gunzip) back to the query JSON', async () => {
    for (const text of Object.values(FIXTURES)) {
      for (const breadth of BREADTHS) {
        const { item, assessments } = load(text)
        const opts = { breadth, assessments }
        const league = 'Conquerors of Wraeclast'
        const url = await buildTradeUrl(item, league, opts)
        const id = url.slice(`${TRADE_PREFIX}${encodeURIComponent(league)}/`.length)
        const bytes = base64UrlDecode(id)
        expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]) // gzip magic
        const json = JSON.parse(await gunzip(bytes))
        expect(json).toEqual((buildTradeQuery(item, opts) as Body).query)
      }
    }
  })

  it('is deterministic', async () => {
    const { item, assessments } = load(HELMET)
    expect(await buildTradeUrl(item, 'Standard', { assessments })).toBe(await buildTradeUrl(item, 'Standard', { assessments }))
  })

  it('falls back to the ?q= form when CompressionStream is unavailable', async () => {
    const { item, assessments } = load(HELMET)
    vi.stubGlobal('CompressionStream', undefined)
    const url = await buildTradeUrl(item, 'Standard', { assessments, breadth: 'broad' })
    expect(url).toBe(buildTradeUrlLegacy(item, 'Standard', { assessments, breadth: 'broad' }))
  })

  it('falls back to the ?q= form when compression throws', async () => {
    const { item } = load(MAGIC_RING)
    vi.stubGlobal('CompressionStream', class {
      constructor() {
        throw new Error('nope')
      }
    })
    const url = await buildTradeUrl(item, 'Standard')
    expect(url).toBe(buildTradeUrlLegacy(item, 'Standard'))
  })
})
