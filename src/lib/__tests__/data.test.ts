import { describe, expect, it } from 'vitest'
import { MODS } from '../../data/mods'
import { ARMOUR_MODS } from '../../data/mods-armour'
import { WEAPON_MODS } from '../../data/mods-weapons'
import { BASE_TYPES } from '../../data/bases'
import { CURRENCY, getCurrency } from '../../data/currency'
import tradeStats from '../../data/trade-stats.json'
// Source text for checks that need the code itself (vite ?raw import; typed by vite/client).
import basesSrc from '../../data/bases.ts?raw'
import advisorSrc from '../advisor.ts?raw'
import type { CurrencyDef, ItemClass, ModDef, Rarity } from '../types'

// Data-integrity checks for the static tables the parser / advisor / trade links depend on.

const ITEM_CLASSES: readonly ItemClass[] = [
  'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Quiver',
  'Amulet', 'Ring', 'Belt',
  'One Hand Mace', 'Two Hand Mace', 'Spear', 'Quarterstaff', 'Bow', 'Crossbow',
  'Wand', 'Staff', 'Sceptre', 'Claw', 'Dagger', 'One Hand Sword', 'Two Hand Sword',
  'One Hand Axe', 'Two Hand Axe', 'Flail',
  'Jewel', 'Charm', 'Flask',
  'Waystone', 'Tablet', 'Relic',
  'Unknown',
]
const RARITIES: readonly Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique', 'Currency', 'Gem', 'Unknown']
const ROLES: readonly CurrencyDef['role'][] = [
  'upgrade', 'add-mod', 'reroll', 'remove-mod', 'quality', 'socket', 'corrupt', 'special', 'identify',
]

/** Replace each '#' in a template with a distinct sample number: 10, 20, 30... */
function fillTemplate(template: string): string {
  let n = 0
  return template.replace(/#/g, () => String(++n * 10))
}

/**
 * Texts a mod's pattern is expected to match, built from its template:
 * - '#' -> sample numbers,
 * - '<Element>' placeholder -> each element (ele_spell_damage_focus),
 * - hybrid "A / B" templates: the joined line, or either half on its own (the light-radius
 *   hybrids intentionally match only the "Light Radius" line, see the note in mods-weapons.ts).
 */
function templateSamples(template: string): string[] {
  const expanded = template.includes('<Element>')
    ? ['Fire', 'Cold', 'Lightning', 'Chaos'].map((e) => template.replace('<Element>', e))
    : [template]
  return expanded.flatMap((t) => [t, ...(t.includes(' / ') ? t.split(' / ') : [])])
}

/** First template sample the pattern matches: the filled text and how many '#' it had. */
function matchOwnTemplate(m: ModDef): { text: string; hashes: number; match: RegExpExecArray } | undefined {
  const re = new RegExp(m.pattern, 'i')
  for (const sample of templateSamples(m.template)) {
    const text = fillTemplate(sample)
    const match = re.exec(text)
    if (match) return { text, hashes: (sample.match(/#/g) ?? []).length, match }
  }
  return undefined
}

/** Known mismatches between a pattern and its template (each reported as a BUG below). */
const PATTERN_TEMPLATE_BUGS = new Set<string>([])

function duplicates<T>(xs: T[]): T[] {
  const seen = new Set<T>()
  const dup = new Set<T>()
  for (const x of xs) (seen.has(x) ? dup : seen).add(x)
  return [...dup]
}

// ---------------------------------------------------------------------------
// Mods
// ---------------------------------------------------------------------------
describe('mod database', () => {
  it('is the union of armour and weapon mods and is non-empty', () => {
    expect(MODS.length).toBe(ARMOUR_MODS.length + WEAPON_MODS.length)
    expect(MODS.length).toBeGreaterThan(50)
  })

  it('has unique ids', () => {
    expect(duplicates(MODS.map((m) => m.id))).toEqual([])
  })

  it('ids are non-empty snake_case', () => {
    const bad = MODS.filter((m) => !/^[a-z0-9]+(_[a-z0-9]+)*$/.test(m.id)).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('kind is prefix or suffix', () => {
    const bad = MODS.filter((m) => m.kind !== 'prefix' && m.kind !== 'suffix').map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('group is non-empty', () => {
    expect(MODS.filter((m) => !m.group.trim()).map((m) => m.id)).toEqual([])
  })

  it('a group never mixes prefix and suffix', () => {
    const kinds = new Map<string, Set<string>>()
    for (const m of MODS) (kinds.get(m.group) ?? kinds.set(m.group, new Set()).get(m.group)!).add(m.kind)
    const mixed = [...kinds].filter(([, k]) => k.size > 1).map(([g]) => g)
    expect(mixed).toEqual([])
  })

  it('template is non-empty; a template without # has fixed (min = max) tiers', () => {
    // e.g. mace_warcry_empower "Warcries Empower an additional Attack" has no number by design.
    const bad = MODS.filter((m) => !m.template.trim() ||
      (!m.template.includes('#') && m.tiers.some((t) => t.min !== t.max))).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('every pattern compiles as a case-insensitive RegExp', () => {
    const bad: string[] = []
    for (const m of MODS) {
      try {
        new RegExp(m.pattern, 'i')
      } catch {
        bad.push(m.id)
      }
    }
    expect(bad).toEqual([])
  })

  it('every pattern matches its own template with numbers filled in', () => {
    const bad = MODS.filter((m) => !PATTERN_TEMPLATE_BUGS.has(m.id) && !matchOwnTemplate(m))
      .map((m) => `${m.id}: /${m.pattern}/ vs "${fillTemplate(m.template)}"`)
    expect(bad).toEqual([])
  })

  it('mace_fissure pattern matches its template', () => {
    const m = MODS.find((d) => d.id === 'mace_fissure')!
    expect(matchOwnTemplate(m)).toBeDefined()
    expect(new RegExp(m.pattern, 'i').test('Skills which create Fissures have 20% chance to create an additional Fissure')).toBe(true)
  })

  it('pattern captures as many numbers as the matched template text has #', () => {
    // The parser reads values from capture groups; min/max apply to the first, min2/max2 to the second.
    const bad = MODS.filter((m) => {
      const hit = matchOwnTemplate(m)
      if (!hit) return false // covered by the test above
      const captured = hit.match.slice(1).filter((g) => g !== undefined && /^\d+(\.\d+)?$/.test(g)).length
      return captured !== hit.hashes
    }).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('itemClasses is non-empty, unique and all valid ItemClass values', () => {
    const bad = MODS.filter((m) =>
      m.itemClasses.length === 0 ||
      m.itemClasses.some((c) => !ITEM_CLASSES.includes(c) || c === 'Unknown') ||
      duplicates(m.itemClasses).length > 0,
    ).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('value is a number within 0..10', () => {
    const bad = MODS.filter((m) => !Number.isFinite(m.value) || m.value < 0 || m.value > 10).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('tags is a list of non-empty strings', () => {
    const bad = MODS.filter((m) => !Array.isArray(m.tags) || m.tags.some((t) => !t.trim())).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('has at least one tier, numbered 1..n best-first', () => {
    const bad = MODS.filter((m) => m.tiers.length === 0 || m.tiers.some((t, i) => t.tier !== i + 1)).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('tier ranges have min <= max (and min2 <= max2), all finite', () => {
    const bad: string[] = []
    for (const m of MODS) {
      for (const t of m.tiers) {
        const nums = [t.min, t.max, t.min2, t.max2].filter((x) => x !== undefined) as number[]
        if (nums.some((x) => !Number.isFinite(x))) bad.push(`${m.id} T${t.tier}: non-finite`)
        if (t.min > t.max) bad.push(`${m.id} T${t.tier}: min ${t.min} > max ${t.max}`)
        if ((t.min2 === undefined) !== (t.max2 === undefined)) bad.push(`${m.id} T${t.tier}: min2/max2 half set`)
        if (t.min2 !== undefined && t.max2 !== undefined && t.min2 > t.max2)
          bad.push(`${m.id} T${t.tier}: min2 ${t.min2} > max2 ${t.max2}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('mods whose pattern reads two numbers have min2/max2 on every tier', () => {
    // Light-radius hybrids have two # in the template but only read the Light Radius line,
    // so they carry a single range; they are excluded by using the matched half.
    const bad = MODS.filter((m) => (matchOwnTemplate(m)?.hashes ?? 0) >= 2)
      .filter((m) => m.tiers.some((t) => t.min2 === undefined || t.max2 === undefined))
      .map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('ilvl requirements are integers in 1..100', () => {
    const bad = MODS.flatMap((m) => m.tiers
      .filter((t) => !Number.isInteger(t.ilvl) || t.ilvl < 1 || t.ilvl > 100)
      .map((t) => `${m.id} T${t.tier}: ilvl ${t.ilvl}`))
    expect(bad).toEqual([])
  })

  it('ilvl does not increase as tiers get worse', () => {
    const bad = MODS.filter((m) => m.tiers.some((t, i) => i > 0 && t.ilvl > m.tiers[i - 1].ilvl)).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('rolls do not get better as tiers get worse (first value)', () => {
    // Tier 1 = best, so the range should not rise going down the list.
    // Mods where lower is better (e.g. reduced costs/requirements) would need an exception here.
    const bad = MODS.filter((m) => m.tiers.some((t, i) => i > 0 && t.max > m.tiers[i - 1].max)).map((m) => m.id)
    expect(bad).toEqual([])
  })

  it('mods sharing a template do not overlap on an item class', () => {
    // Several defs may share a template (one per item-class family), but they must not overlap on a class,
    // otherwise the parser's per-class lookup is ambiguous.
    const bad: string[] = []
    const byText = new Map<string, typeof MODS>()
    for (const m of MODS) (byText.get(m.template.toLowerCase()) ?? byText.set(m.template.toLowerCase(), []).get(m.template.toLowerCase())!).push(m)
    for (const [text, defs] of byText) {
      for (let i = 0; i < defs.length; i++) {
        for (let j = i + 1; j < defs.length; j++) {
          const shared = defs[i].itemClasses.filter((c) => defs[j].itemClasses.includes(c))
          if (shared.length && defs[i].kind === defs[j].kind) bad.push(`"${text}": ${defs[i].id} & ${defs[j].id} on ${shared.join('/')}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Bases
// ---------------------------------------------------------------------------
describe('base types', () => {
  const entries = Object.entries(BASE_TYPES)

  it('has a reasonable number of bases', () => {
    expect(entries.length).toBeGreaterThan(300)
  })

  it('every base has a valid, known itemClass', () => {
    const bad = entries.filter(([, b]) => !ITEM_CLASSES.includes(b.itemClass) || b.itemClass === 'Unknown').map(([n]) => n)
    expect(bad).toEqual([])
  })

  it('names are trimmed and non-empty', () => {
    const bad = entries.map(([n]) => n).filter((n) => !n || n !== n.trim() || /\s{2,}/.test(n))
    expect(bad).toEqual([])
  })

  it('levels, when present, are integers in 1..100', () => {
    const bad = entries.filter(([, b]) => b.level !== undefined && (!Number.isInteger(b.level) || b.level < 1 || b.level > 100))
      .map(([n, b]) => `${n}: ${b.level}`)
    expect(bad).toEqual([])
  })

  it('defences, when present, are a non-empty subset of armour/evasion/energy_shield', () => {
    const ok = new Set(['armour', 'evasion', 'energy_shield'])
    const bad = entries.filter(([, b]) => b.defences !== undefined && (b.defences.length === 0 || b.defences.some((d) => !ok.has(d))))
      .map(([n]) => n)
    expect(bad).toEqual([])
  })

  it('no base name is listed twice in the source (BASE_TYPES is a map, so a duplicate would silently overwrite)', () => {
    const src = basesSrc
    const names: string[] = []
    const re = /add\(b,\s*'([^']+)',\s*'((?:[^'\\]|\\.)*)'/g
    for (const m of src.matchAll(re)) {
      for (const part of m[2].replace(/\\'/g, "'").split(',')) {
        const name = part.split(':')[0].trim()
        if (name) names.push(`${name}`)
      }
    }
    expect(names.length).toBeGreaterThan(300)
    expect(duplicates(names)).toEqual([])
  })

  it('covers every armour, weapon and jewellery class that mods can roll on', () => {
    const modClasses = new Set(MODS.flatMap((m) => m.itemClasses))
    const baseClasses = new Set(entries.map(([, b]) => b.itemClass))
    // Weapon classes that mods-weapons.ts covers "in case they exist in 1.0" but that have no base
    // types yet (see the ASSUMED note there). classifyBase still maps their nouns (claw, dagger, ...).
    const NO_BASES_YET = ['Claw', 'Dagger', 'Flail', 'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe']
    const missing = [...modClasses].filter((c) => !baseClasses.has(c) && !NO_BASES_YET.includes(c))
    expect(missing).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Currency
// ---------------------------------------------------------------------------
describe('currency', () => {
  it('has unique ids', () => {
    expect(duplicates(CURRENCY.map((c) => c.id))).toEqual([])
  })

  it('has unique names', () => {
    expect(duplicates(CURRENCY.map((c) => c.name))).toEqual([])
  })

  it('ids are kebab-case', () => {
    const bad = CURRENCY.filter((c) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)).map((c) => c.id)
    expect(bad).toEqual([])
  })

  it('name and effect are non-empty', () => {
    const bad = CURRENCY.filter((c) => !c.name.trim() || !c.effect.trim()).map((c) => c.id)
    expect(bad).toEqual([])
  })

  it('approxExalts is a positive finite number', () => {
    const bad = CURRENCY.filter((c) => !Number.isFinite(c.approxExalts) || c.approxExalts <= 0).map((c) => `${c.id}: ${c.approxExalts}`)
    expect(bad).toEqual([])
  })

  it('exalted-orb is the unit (~1 ex)', () => {
    const ex = getCurrency('exalted-orb')
    expect(ex).toBeDefined()
    expect(ex!.approxExalts).toBeCloseTo(1, 5)
  })

  it('role is in the allowed set', () => {
    const bad = CURRENCY.filter((c) => !ROLES.includes(c.role)).map((c) => `${c.id}: ${c.role}`)
    expect(bad).toEqual([])
  })

  it('appliesTo is a non-empty list of valid, unique rarities', () => {
    const bad = CURRENCY.filter((c) =>
      c.appliesTo.length === 0 || c.appliesTo.some((r) => !RARITIES.includes(r)) || duplicates(c.appliesTo).length > 0,
    ).map((c) => c.id)
    expect(bad).toEqual([])
  })

  it('getCurrency finds every entry by id and returns undefined for unknown ids', () => {
    for (const c of CURRENCY) expect(getCurrency(c.id)).toBe(c)
    expect(getCurrency('definitely-not-a-currency')).toBeUndefined()
  })

  it('every currency id used in advisor.ts exists in CURRENCY', () => {
    const src = advisorSrc
    // Quoted kebab-case literals in the advisor are currency ids, verdicts or mod tags.
    const literals = new Set([...src.matchAll(/['"]([a-z0-9]+(?:-[a-z0-9]+)+)['"]/g)].map((m) => m[1]))
    const notCurrency = new Set<string>([
      'sell-as-is', // Verdict
      'energy-shield', // archetype tag needle in detectArchetype (mods themselves are tagged 'es')
      ...MODS.flatMap((m) => m.tags), // mod tags such as 'energy-shield'
    ])
    const ids = [...literals].filter((s) => !notCurrency.has(s))
    expect(ids.length).toBeGreaterThan(20) // sanity: the extraction found the plan's currencies
    const missing = ids.filter((id) => !getCurrency(id))
    expect(missing).toEqual([])
  })

  it('the core crafting orbs are present', () => {
    const core = [
      'orb-of-transmutation', 'orb-of-augmentation', 'regal-orb', 'exalted-orb', 'chaos-orb',
      'orb-of-alchemy', 'orb-of-annulment', 'divine-orb', 'vaal-orb', 'scroll-of-wisdom',
    ]
    expect(core.filter((id) => !getCurrency(id))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Trade stats
// ---------------------------------------------------------------------------
describe('trade-stats.json', () => {
  const stats = tradeStats as unknown as { id: unknown; text: unknown; type: unknown }[]
  // Set found in the data (2026-12-16): desecrated, enchant, explicit, fractured, implicit, rune.
  // Matches KEEP in scripts/update-trade-stats.mjs.
  const KNOWN_TYPES = ['desecrated', 'enchant', 'explicit', 'fractured', 'implicit', 'rune']

  it('is a non-empty array of {id, text, type} strings', () => {
    expect(Array.isArray(stats)).toBe(true)
    expect(stats.length).toBeGreaterThan(1000)
    const bad = stats.filter((s) =>
      typeof s.id !== 'string' || !s.id || typeof s.text !== 'string' || !s.text || typeof s.type !== 'string',
    )
    expect(bad).toEqual([])
  })

  it('types are all from the known set', () => {
    const found = [...new Set(stats.map((s) => s.type as string))].sort()
    console.info('trade-stats types:', found.join(', '))
    expect(found.filter((t) => !KNOWN_TYPES.includes(t))).toEqual([])
    // Every known type is actually represented.
    expect(KNOWN_TYPES.filter((t) => !found.includes(t))).toEqual([])
  })

  it('each id is prefixed with its type', () => {
    const bad = stats.filter((s) => !(s.id as string).startsWith(`${s.type as string}.`)).map((s) => s.id)
    expect(bad).toEqual([])
  })

  it('(id, text) pairs are unique', () => {
    expect(duplicates(stats.map((s) => `${s.id as string}\u0000${s.text as string}`))).toEqual([])
  })

  it('ids are unique except for upstream wording variants of the same stat', () => {
    // The official /api/trade2/data/stats lists some ids twice with different wording
    // (e.g. "Area contains # additional Abysses" / "Map contains # additional Abysses").
    // That is upstream data, not a bug here; only require that repeats keep the same type.
    const byId = new Map<string, Set<string>>()
    for (const s of stats) (byId.get(s.id as string) ?? byId.set(s.id as string, new Set()).get(s.id as string)!).add(s.type as string)
    const repeated = stats.length - byId.size
    console.info(`trade-stats: ${stats.length} rows, ${byId.size} unique ids, ${repeated} repeated ids (wording variants)`)
    expect([...byId].filter(([, types]) => types.size > 1).map(([id]) => id)).toEqual([])
    expect(repeated).toBeLessThan(stats.length * 0.05)
  })
})
