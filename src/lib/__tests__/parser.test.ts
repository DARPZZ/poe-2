import { describe, expect, it } from 'vitest'
import { matchBase, matchMod, parseItemText } from '../parser'
import type { ParsedItem, ParsedMod } from '../types'

/** Join lines the way the game puts them on the clipboard (CRLF on Windows). */
const item = (...lines: string[]) => lines.join('\r\n')
const SEP = '--------'

const texts = (mods: ParsedMod[]) => mods.map((m) => m.text)
const byText = (it: ParsedItem, text: string) =>
  [...it.explicits, ...it.implicits].find((m) => m.text === text)

// ---------------------------------------------------------------------------
// Fixtures: realistic PoE 2 Ctrl+C output
// ---------------------------------------------------------------------------

const RARE_RING = item(
  'Item Class: Rings',
  'Rarity: Rare',
  'Doom Coil',
  'Sapphire Ring',
  SEP,
  'Requires: Level 45',
  SEP,
  'Item Level: 79',
  SEP,
  '+20% to Cold Resistance (implicit)',
  SEP,
  '+72 to maximum Life',
  '+32% to Fire Resistance',
  'Adds 3 to 5 Physical Damage to Attacks',
  '+14 to Dexterity',
  SEP,
  'Corrupted',
)

const RARE_BODY = item(
  'Item Class: Body Armours',
  'Rarity: Rare',
  'Rapture Shell',
  'Full Plate',
  SEP,
  'Quality: +20% (augmented)',
  'Armour: 512 (augmented)',
  SEP,
  'Sockets: S S',
  SEP,
  'Requirements:',
  'Level: 33',
  'Str: 57',
  SEP,
  'Item Level: 81',
  SEP,
  '+12% to Fire Resistance (rune)',
  'Allies in your Presence have 10% increased Attack Speed (enchant)',
  SEP,
  '+165 to maximum Life (fractured)',
  '+30% to Lightning Resistance (desecrated)',
  '+20 to Strength',
  SEP,
  'Mirrored',
)

const ADVANCED_HELMET = item(
  'Item Class: Helmets',
  'Rarity: Rare',
  'Golem Visage',
  'Iron Crown',
  SEP,
  'Item Level: 70',
  SEP,
  '{ Prefix Modifier "Hale" (Tier: 6) — Life }',
  '+35(30-39) to maximum Life',
  '{ Suffix Modifier "of the Kraken" (Tier: 4) — Elemental, Cold, Resistance }',
  '+28(26-30)% to Cold Resistance',
  '{ Fractured Suffix Modifier "of the Fox" (Tier: 2) — Attribute }',
  '+29(28-30) to Dexterity',
)

// ---------------------------------------------------------------------------

describe('parseItemText — empty / trivial input', () => {
  it('returns an empty Unknown item for an empty string', () => {
    const p = parseItemText('')
    expect(p.rarity).toBe('Unknown')
    expect(p.itemClass).toBe('Unknown')
    expect(p.explicits).toEqual([])
    expect(p.implicits).toEqual([])
    expect(p.unparsed).toEqual([])
    expect(p.baseType).toBeUndefined()
    expect(p.corrupted).toBe(false)
    expect(p.mirrored).toBe(false)
    expect(p.unidentified).toBe(false)
  })

  it('treats whitespace and separators only as empty', () => {
    const p = parseItemText(`\n   \n${SEP}\n${SEP}\n`)
    expect(p.baseType).toBeUndefined()
    expect(p.explicits).toEqual([])
    expect(p.unparsed).toEqual([])
  })

  it('keeps the original text in rawText', () => {
    expect(parseItemText(RARE_RING).rawText).toBe(RARE_RING)
  })
})

describe('parseItemText — copied rare ring', () => {
  const p = parseItemText(RARE_RING)

  it('reads the header: class, rarity, name and base', () => {
    expect(p.itemClass).toBe('Ring')
    expect(p.rarity).toBe('Rare')
    expect(p.name).toBe('Doom Coil')
    expect(p.baseType).toBe('Sapphire Ring')
  })

  it('reads item level, level requirement and the Corrupted flag', () => {
    expect(p.itemLevel).toBe(79)
    expect(p.requirements).toEqual({ level: 45 })
    expect(p.corrupted).toBe(true)
    expect(p.mirrored).toBe(false)
  })

  it('puts "(implicit)" lines in implicits with the tag stripped and no affix id', () => {
    expect(p.implicits).toHaveLength(1)
    expect(p.implicits[0]).toMatchObject({ text: '+20% to Cold Resistance', kind: 'implicit', values: [20] })
    expect(p.implicits[0].modId).toBeUndefined()
  })

  it('matches explicit prefixes/suffixes against the ring mod pool with tiers', () => {
    expect(texts(p.explicits)).toEqual([
      '+72 to maximum Life',
      '+32% to Fire Resistance',
      'Adds 3 to 5 Physical Damage to Attacks',
      '+14 to Dexterity',
    ])
    expect(byText(p, '+72 to maximum Life')).toMatchObject({ kind: 'prefix', modId: 'life_jewel', tier: 3, values: [72] })
    expect(byText(p, '+32% to Fire Resistance')).toMatchObject({ kind: 'suffix', modId: 'res_fire', tier: 3, values: [32] })
    expect(byText(p, 'Adds 3 to 5 Physical Damage to Attacks')).toMatchObject({
      kind: 'prefix',
      modId: 'added_phys_attacks',
      tier: 6,
      values: [3, 5],
    })
    expect(byText(p, '+14 to Dexterity')).toMatchObject({ kind: 'suffix', modId: 'attr_dex', tier: 6, values: [14] })
  })

  it('leaves nothing unparsed', () => {
    expect(p.unparsed).toEqual([])
  })
})

describe('parseItemText — copied rare body armour', () => {
  const p = parseItemText(RARE_BODY)

  it('reads class, base, quality, sockets and item level', () => {
    expect(p.itemClass).toBe('Body Armour')
    expect(p.baseType).toBe('Full Plate')
    expect(p.quality).toBe(20)
    expect(p.sockets).toBe(2)
    expect(p.itemLevel).toBe(81)
  })

  it('reads a multi-line "Requirements:" block', () => {
    expect(p.requirements).toEqual({ level: 33, str: 57 })
  })

  it('does not treat property lines like "Armour: 512" as mods', () => {
    const all = [...texts(p.explicits), ...texts(p.implicits), ...p.unparsed]
    expect(all.some((t) => /^Armour:/.test(t))).toBe(false)
    expect(all.some((t) => /^Quality:/.test(t))).toBe(false)
  })

  it('places runes and enchants on the implicit side with their own kinds', () => {
    expect(p.implicits.map((m) => m.kind)).toEqual(['rune', 'enchant'])
    expect(p.implicits[0]).toMatchObject({ text: '+12% to Fire Resistance', values: [12] })
    expect(p.implicits[0].modId).toBeUndefined()
    expect(p.implicits[1].text).toBe('Allies in your Presence have 10% increased Attack Speed')
  })

  it('flags fractured and desecrated explicits and uses the body-armour life table', () => {
    expect(p.explicits).toHaveLength(3)
    expect(byText(p, '+165 to maximum Life')).toMatchObject({
      kind: 'prefix',
      modId: 'life_body_shield',
      tier: 3,
      fractured: true,
    })
    const light = byText(p, '+30% to Lightning Resistance')
    expect(light).toMatchObject({ kind: 'suffix', modId: 'res_lightning', tier: 4, desecrated: true })
    expect(light?.fractured).toBeUndefined()
    expect(byText(p, '+20 to Strength')).toMatchObject({ kind: 'suffix', modId: 'attr_str' })
  })

  it('reads the Mirrored flag', () => {
    expect(p.mirrored).toBe(true)
    expect(p.corrupted).toBe(false)
  })
})

describe('parseItemText — advanced copy (Ctrl+Alt+C)', () => {
  const p = parseItemText(ADVANCED_HELMET)

  it('strips roll ranges from mod text and values', () => {
    expect(texts(p.explicits)).toEqual(['+35 to maximum Life', '+28% to Cold Resistance', '+29 to Dexterity'])
    expect(p.explicits.map((m) => m.values)).toEqual([[35], [28], [29]])
  })

  it('takes kind and tier from the "{ ... Modifier (Tier: n) }" header', () => {
    expect(p.explicits[0]).toMatchObject({ kind: 'prefix', tier: 6, modId: 'life_hgb' })
    expect(p.explicits[1]).toMatchObject({ kind: 'suffix', tier: 4, modId: 'res_cold' })
    expect(p.explicits[2]).toMatchObject({ kind: 'suffix', tier: 2, modId: 'attr_dex', fractured: true })
  })

  it('never reports header lines as mods or unparsed', () => {
    expect(p.unparsed).toEqual([])
    expect(p.explicits.some((m) => m.text.startsWith('{'))).toBe(false)
  })

  it('treats an "{ Implicit Modifier }" header as implicit', () => {
    const q = parseItemText(
      item(
        'Item Class: Rings',
        'Rarity: Normal',
        'Ruby Ring',
        SEP,
        '{ Implicit Modifier — Elemental, Fire, Resistance }',
        '+25(20-30)% to Fire Resistance (implicit)',
      ),
    )
    expect(q.implicits).toEqual([{ text: '+25% to Fire Resistance', kind: 'implicit', values: [25] }])
    expect(q.explicits).toEqual([])
  })
})

describe('parseItemText — rarities', () => {
  it('reads a unique: name on line 1, base on line 2', () => {
    const p = parseItemText(
      item(
        'Item Class: Body Armours',
        'Rarity: Unique',
        'Bramblejack',
        'Leather Vest',
        SEP,
        'Evasion Rating: 40',
        SEP,
        'Item Level: 12',
        SEP,
        '+30 to maximum Life',
        '"The fangs of the forest are nothing to the claws of the merchant."',
      ),
    )
    expect(p.rarity).toBe('Unique')
    expect(p.name).toBe('Bramblejack')
    expect(p.baseType).toBe('Leather Vest')
    expect(p.itemClass).toBe('Body Armour')
    expect(byText(p, '+30 to maximum Life')).toMatchObject({ kind: 'prefix', modId: 'life_body_shield' })
  })

  it('finds the base inside a magic name and keeps the full name', () => {
    const p = parseItemText(
      item(
        'Item Class: Rings',
        'Rarity: Magic',
        'Hale Sapphire Ring of the Fox',
        SEP,
        'Item Level: 30',
        SEP,
        '+12% to Cold Resistance (implicit)',
        SEP,
        '+25 to maximum Life',
        '+10 to Dexterity',
      ),
    )
    expect(p.rarity).toBe('Magic')
    expect(p.name).toBe('Hale Sapphire Ring of the Fox')
    expect(p.baseType).toBe('Sapphire Ring')
    expect(p.explicits.map((m) => m.kind)).toEqual(['prefix', 'suffix'])
  })

  it('reads a normal base with no mods', () => {
    const p = parseItemText(
      item('Item Class: Amulets', 'Rarity: Normal', 'Jade Amulet', SEP, 'Item Level: 8', SEP, '+10 to Dexterity (implicit)'),
    )
    expect(p.rarity).toBe('Normal')
    expect(p.baseType).toBe('Jade Amulet')
    expect(p.name).toBeUndefined()
    expect(p.itemClass).toBe('Amulet')
    expect(p.explicits).toEqual([])
    expect(p.implicits).toHaveLength(1)
  })

  it('reads an unidentified rare (single base line) and the Unidentified flag', () => {
    const p = parseItemText(
      item(
        'Item Class: Boots',
        'Rarity: Rare',
        'Velour Shoes',
        SEP,
        'Evasion Rating: 80',
        'Energy Shield: 30',
        SEP,
        'Item Level: 65',
        SEP,
        'Unidentified',
      ),
    )
    expect(p.unidentified).toBe(true)
    expect(p.baseType).toBe('Velour Shoes')
    expect(p.name).toBeUndefined()
    expect(p.itemClass).toBe('Boots')
    expect(p.explicits).toEqual([])
    expect(p.unparsed).toEqual([])
  })

  it('falls back to name heuristics when the rarity word is unrecognised', () => {
    const exactBase = parseItemText(item('Item Class: Rings', 'Rarity: Legendary', 'Iron Ring'))
    expect(exactBase.rarity).toBe('Normal')
    expect(exactBase.baseType).toBe('Iron Ring')
    const named = parseItemText(item('Item Class: Rings', 'Rarity: Legendary', 'Doom Coil', 'Iron Ring'))
    expect(named.rarity).toBe('Rare')
    expect(named.name).toBe('Doom Coil')
    expect(named.baseType).toBe('Iron Ring')
  })

  it('derives the item class from the base when there is no Item Class line', () => {
    const p = parseItemText(item('Rarity: Rare', 'Grim Loop', 'Prismatic Ring', SEP, '+40% to Cold Resistance'))
    expect(p.itemClass).toBe('Ring')
    expect(byText(p, '+40% to Cold Resistance')).toMatchObject({ modId: 'res_cold', tier: 2 })
  })

  it('maps plural multi-word item class lines', () => {
    expect(parseItemText(item('Item Class: Two Hand Maces', 'Rarity: Normal', 'Anything')).itemClass).toBe('Two Hand Mace')
    expect(parseItemText(item('Item Class: Quarterstaves', 'Rarity: Normal', 'Anything')).itemClass).toBe('Quarterstaff')
  })
})

describe('parseItemText — description and usage text', () => {
  it('skips "Right click ..." lines on currency instead of reporting them', () => {
    const line = 'Right click this item then left click a normal item to apply it.'
    const p = parseItemText(
      item('Item Class: Stackable Currency', 'Rarity: Currency', 'Orb of Alchemy', SEP, 'Stack Size: 3/20', SEP, line),
    )
    expect(p.rarity).toBe('Currency')
    expect(p.baseType).toBe('Orb of Alchemy')
    expect(p.unparsed).not.toContain(line)
    expect(p.explicits).toEqual([])
    expect(p.implicits).toEqual([])
  })

  it('skips "Place into ..." jewel text but keeps the jewel mods', () => {
    const line = 'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.'
    const p = parseItemText(
      item(
        'Item Class: Jewels',
        'Rarity: Rare',
        'Storm Glimmer',
        'Sapphire',
        SEP,
        'Item Level: 80',
        SEP,
        '+15% to Fire Resistance',
        SEP,
        line,
      ),
    )
    expect(p.itemClass).toBe('Jewel')
    expect(texts(p.explicits)).toEqual(['+15% to Fire Resistance'])
    expect(p.unparsed).not.toContain(line)
  })

  it('skips "Can be used in a Map Device" waystone usage text', () => {
    const line = 'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
    const p = parseItemText(item('Item Class: Waystones', 'Rarity: Normal', 'Waystone (Tier 3)', SEP, line))
    expect(p.unparsed).toEqual([])
    expect(p.explicits).toEqual([])
  })
})

describe('parseItemText — waystones', () => {
  const p = parseItemText(
    item(
      'Item Class: Waystones',
      'Rarity: Magic',
      'Fecund Waystone (Tier 15) of Penetration',
      SEP,
      'Waystone Tier: 15',
      'Revives Available: 0',
      SEP,
      'Item Level: 79',
      SEP,
      'Monsters deal 25% of Damage as Extra Fire',
    ),
  )

  it('extracts the tiered base from a magic waystone name', () => {
    expect(p.itemClass).toBe('Waystone')
    expect(p.baseType).toBe('Waystone (Tier 15)')
    expect(p.name).toBe('Fecund Waystone (Tier 15) of Penetration')
    expect(p.itemLevel).toBe(79)
  })

  it('does not label waystone mods with equipment mod ids', () => {
    expect(p.explicits).toHaveLength(1)
    expect(p.explicits[0]).toMatchObject({ text: 'Monsters deal 25% of Damage as Extra Fire', kind: 'unknown', values: [25] })
    expect(p.explicits[0].modId).toBeUndefined()
    expect(texts(p.explicits)).not.toContain('Waystone Tier: 15')
  })

  it('detects the waystone tier from OCR text without a header', () => {
    const q = parseItemText('WAYST0NE (TIER 15)\nMonsters deal 25% of Damage as Extra Fire')
    expect(q.baseType).toBe('Waystone (Tier 15)')
    expect(q.itemClass).toBe('Waystone')
  })
})

describe('parseItemText — OCR text (no header)', () => {
  it('cleans noise symbols and digit confusions and infers a rare', () => {
    const p = parseItemText(
      ['@ Doom Coil »', 'Sapphire Ring', '+7O to maximum Life.', '* +32 % to Fire Resistance', '+18% to Cold Resistance'].join('\n'),
    )
    expect(p.rarity).toBe('Rare')
    expect(p.name).toBe('Doom Coil')
    expect(p.baseType).toBe('Sapphire Ring')
    expect(p.itemClass).toBe('Ring')
    expect(p.explicits.map((m) => m.modId)).toEqual(['life_jewel', 'res_fire', 'res_cold'])
    expect(p.explicits.map((m) => m.values)).toEqual([[70], [32], [18]])
  })

  it('infers a magic item from a single name line that contains a base', () => {
    const p = parseItemText('Hale Sapphire Ring of the Fox\n+25 to maximum Life')
    expect(p.rarity).toBe('Magic')
    expect(p.baseType).toBe('Sapphire Ring')
    expect(p.itemClass).toBe('Ring')
    expect(texts(p.explicits)).toEqual(['+25 to maximum Life'])
  })

  it('infers a normal item when the single name line is exactly a base', () => {
    const p = parseItemText('Iron Ring')
    expect(p.rarity).toBe('Normal')
    expect(p.baseType).toBe('Iron Ring')
    expect(p.itemClass).toBe('Ring')
  })

  it('splits OCR sections on underscore/equals rule lines', () => {
    const p = parseItemText(['Doom Coil', 'Sapphire Ring', '______', '+32% to Fire Resistance'].join('\n'))
    expect(texts(p.explicits)).toEqual(['+32% to Fire Resistance'])
    expect(p.unparsed).toEqual([])
  })

  it('resolves a mangled base name ("Sapphlre Rlng") to the full base', () => {
    expect(matchBase('Sapphlre Rlng')?.base).toBe('Sapphire Ring')
    const p = parseItemText('Doom Coil\nSapphlre Rlng\n+72 to maximum Life')
    expect(p.itemClass).toBe('Ring')
    expect(p.baseType).toBe('Sapphire Ring')
  })
})

describe('matchBase', () => {
  it('returns an exact hit for a whole base line', () => {
    expect(matchBase('Prismatic Ring')).toMatchObject({ base: 'Prismatic Ring', cls: 'Ring', kind: 'exact', score: 1, rest: '' })
  })

  it('finds a contained base and reports the remaining words', () => {
    expect(matchBase('Hale Sapphire Ring of the Fox')).toMatchObject({
      base: 'Sapphire Ring',
      cls: 'Ring',
      kind: 'contained',
      rest: 'hale of the fox',
    })
  })

  it('fuzzy-matches a single OCR typo in a multi-word base', () => {
    const hit = matchBase('Leathr Vest')
    expect(hit).toMatchObject({ base: 'Leather Vest', cls: 'Body Armour', kind: 'fuzzy' })
    expect(hit!.score).toBeLessThan(0.95)
  })

  it('reads waystone tiers, tolerating OCR 0-for-O', () => {
    expect(matchBase('Waystone (Tier 15)')).toMatchObject({ base: 'Waystone (Tier 15)', cls: 'Waystone', kind: 'exact' })
    expect(matchBase('WAYST0NE (TIER 7)')).toMatchObject({ base: 'Waystone (Tier 7)', cls: 'Waystone' })
  })

  it('rejects out-of-range waystone tiers and junk', () => {
    expect(matchBase('Waystone (Tier 17)')?.base).not.toBe('Waystone (Tier 17)')
    expect(matchBase('ab')).toBeUndefined()
    expect(matchBase('qwxzv plorb')).toBeUndefined()
  })
})

describe('matchMod', () => {
  it('prefers the item-class pool when the same text exists for several classes', () => {
    expect(matchMod('+72 to maximum Life', 'Ring')?.def.id).toBe('life_jewel')
    expect(matchMod('+72 to maximum Life', 'Body Armour')?.def.id).toBe('life_body_shield')
    expect(matchMod('+72 to maximum Life', 'Helmet')?.def.id).toBe('life_hgb')
  })

  it('captures two values and finds the tier for "Adds X to Y" mods', () => {
    expect(matchMod('Adds 11 to 18 Physical Damage to Attacks', 'Gloves')).toMatchObject({
      values: [11, 18],
      tier: 1,
    })
  })

  it('captures decimal values', () => {
    const hit = matchMod('12.5 Life Regeneration per second', 'Ring')
    expect(hit?.def.id).toBe('life_regen')
    expect(hit?.values).toEqual([12.5])
    expect(hit?.tier).toBe(5)
  })

  it('ignores advanced-copy roll ranges and tags', () => {
    expect(matchMod('+72(70-84) to maximum Life (fractured)', 'Ring')).toMatchObject({
      def: { id: 'life_jewel' },
      values: [72],
      tier: 3,
    })
  })

  it('falls back to a fuzzy template match for an OCR typo', () => {
    expect(matchMod('+72 to maximum Lifc', 'Ring')).toMatchObject({ def: { id: 'life_jewel' }, values: [72] })
  })

  it('returns undefined for waystones and for unknown text', () => {
    expect(matchMod('+72 to maximum Life', 'Waystone')).toBeUndefined()
    expect(matchMod('Monsters are Hexproof', 'Unknown')).toBeUndefined()
    expect(matchMod('', 'Ring')).toBeUndefined()
  })
})
