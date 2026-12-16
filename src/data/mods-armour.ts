import type { ItemClass, ModDef } from '../lib/types'

/*
 * Explicit prefix/suffix mods for armour (Body Armour, Helmet, Gloves, Boots, Shield, Focus),
 * jewellery (Amulet, Ring, Belt) and Quiver.
 *
 * SOURCES / ACCURACY NOTE (2026-12-16):
 *   poe2db.tw item-class pages (Rings, Amulets, Belts, Body_Armours_str, ...) were fetched, but the
 *   "Modifiers Calc" tier tables are rendered client-side and did not come through; only the
 *   Vaal-corruption enchant lists were readable. poe2wiki.net blocked automated access.
 *   All tier tables below are therefore BEST KNOWLEDGE of PoE 2 (0.x -> 1.0) affix tiers and
 *   should be treated as approximate: mod texts / prefix-suffix placement are reliable, while
 *   exact ilvl breakpoints and the top-tier ranges may be off by a tier or a few points.
 *
 * Row format for the tier helper: [ilvl, min, max, min2?, max2?], listed WORST -> BEST;
 * the helper reverses them so tier 1 = best, as ModDef expects.
 */

type Row = [number, number, number] | [number, number, number, number, number]

function tiers(rows: Row[]): ModDef['tiers'] {
  return rows
    .slice()
    .reverse()
    .map((r, i) =>
      r.length === 5
        ? { tier: i + 1, ilvl: r[0], min: r[1], max: r[2], min2: r[3], max2: r[4] }
        : { tier: i + 1, ilvl: r[0], min: r[1], max: r[2] },
    )
}

function mod(
  id: string,
  kind: 'prefix' | 'suffix',
  group: string,
  pattern: string,
  template: string,
  itemClasses: ItemClass[],
  tags: string[],
  rows: Row[],
  value: number,
): ModDef {
  return { id, kind, group, pattern, template, itemClasses, tags, tiers: tiers(rows), value }
}

// ---- Item class families -------------------------------------------------
const BODY: ItemClass[] = ['Body Armour']
const BODY_SHIELD: ItemClass[] = ['Body Armour', 'Shield']
const HGB: ItemClass[] = ['Helmet', 'Gloves', 'Boots']
const ARMOUR_ALL: ItemClass[] = ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield']
const ES_ITEMS: ItemClass[] = ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus']
const JEWEL: ItemClass[] = ['Ring', 'Amulet']
const ALL: ItemClass[] = [
  'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Quiver', 'Amulet', 'Ring', 'Belt',
]

// Number capture helpers (regex source fragments).
const N = '(\\d+)'
const D = '(\\d+(?:\\.\\d+)?)' // decimals, e.g. "12.5 Life Regeneration per second"

// ---- Shared tier tables --------------------------------------------------
const RES_ROWS: Row[] = [
  [1, 6, 10], [12, 11, 15], [24, 16, 20], [36, 21, 25], [48, 26, 30], [60, 31, 35], [71, 36, 40], [82, 41, 45],
]
const CHAOS_RES_ROWS: Row[] = [
  [16, 4, 7], [30, 8, 11], [44, 12, 15], [56, 16, 19], [68, 20, 23], [81, 24, 27],
]
const ATTR_ROWS: Row[] = [
  [1, 5, 8], [11, 9, 12], [22, 13, 16], [33, 17, 20], [44, 21, 24], [55, 25, 27], [66, 28, 30], [74, 31, 33],
]
const LOCAL_DEF_PCT_ROWS: Row[] = [
  [2, 15, 26], [10, 27, 42], [17, 43, 55], [26, 56, 67], [35, 68, 79], [46, 80, 91], [60, 92, 100], [75, 101, 110],
]
const LOCAL_HYBRID_PCT_ROWS: Row[] = [
  [2, 15, 26], [10, 27, 42], [17, 43, 55], [26, 56, 67], [35, 68, 79], [46, 80, 91], [60, 92, 100], [75, 101, 110],
]
const MANA_ROWS: Row[] = [
  [1, 10, 14], [6, 15, 24], [16, 25, 34], [25, 35, 44], [33, 45, 54], [42, 55, 64], [51, 65, 79], [60, 80, 89],
  [65, 90, 99], [70, 100, 114], [79, 115, 124],
]

export const ARMOUR_MODS: ModDef[] = [
  // ======================= LIFE =======================
  mod('life_body_shield', 'prefix', 'IncreasedLife', `^\\+${N} to maximum Life$`, '+# to maximum Life',
    BODY_SHIELD, ['life', 'defence'],
    [[1, 10, 19], [6, 20, 29], [16, 30, 39], [24, 40, 59], [33, 60, 69], [38, 70, 84], [46, 85, 99], [54, 100, 119],
      [60, 120, 149], [65, 150, 174], [70, 175, 189], [80, 190, 214]], 9),
  mod('life_hgb', 'prefix', 'IncreasedLife', `^\\+${N} to maximum Life$`, '+# to maximum Life',
    HGB, ['life', 'defence'],
    [[1, 10, 19], [6, 20, 29], [16, 30, 39], [24, 40, 59], [33, 60, 69], [38, 70, 84], [46, 85, 99], [54, 100, 119],
      [65, 120, 149]], 9),
  mod('life_belt', 'prefix', 'IncreasedLife', `^\\+${N} to maximum Life$`, '+# to maximum Life',
    ['Belt'], ['life', 'defence'],
    [[1, 10, 19], [6, 20, 29], [16, 30, 39], [24, 40, 59], [33, 60, 69], [38, 70, 84], [46, 85, 99], [54, 100, 119],
      [60, 120, 149], [68, 150, 174]], 9),
  mod('life_jewel', 'prefix', 'IncreasedLife', `^\\+${N} to maximum Life$`, '+# to maximum Life',
    JEWEL, ['life', 'defence'],
    [[1, 10, 19], [6, 20, 29], [16, 30, 39], [24, 40, 59], [33, 60, 69], [38, 70, 84], [46, 85, 99], [54, 100, 119]], 8),

  // ======================= MANA =======================
  mod('mana_jewel_focus', 'prefix', 'IncreasedMana', `^\\+${N} to maximum Mana$`, '+# to maximum Mana',
    ['Ring', 'Amulet', 'Focus'], ['mana', 'caster'], MANA_ROWS, 6),
  mod('mana_armour', 'prefix', 'IncreasedMana', `^\\+${N} to maximum Mana$`, '+# to maximum Mana',
    ['Body Armour', 'Helmet', 'Gloves', 'Boots'], ['mana', 'caster'], MANA_ROWS.slice(0, 9), 5),

  // ======================= ENERGY SHIELD =======================
  mod('es_flat_body_shield', 'prefix', 'LocalEnergyShield', `^\\+${N} to maximum Energy Shield$`,
    '+# to maximum Energy Shield', ['Body Armour', 'Shield', 'Focus'], ['es', 'defence'],
    [[1, 10, 17], [11, 18, 26], [16, 27, 35], [25, 36, 45], [33, 46, 55], [46, 56, 66], [54, 67, 78], [60, 79, 91],
      [65, 92, 105], [75, 106, 120]], 8),
  mod('es_flat_hgb', 'prefix', 'LocalEnergyShield', `^\\+${N} to maximum Energy Shield$`,
    '+# to maximum Energy Shield', HGB, ['es', 'defence'],
    [[1, 8, 13], [11, 14, 19], [16, 20, 26], [25, 27, 33], [33, 34, 40], [46, 41, 48], [54, 49, 56], [65, 57, 64]], 7),
  mod('es_flat_global', 'prefix', 'EnergyShield', `^\\+${N} to maximum Energy Shield$`,
    '+# to maximum Energy Shield', ['Amulet', 'Ring', 'Belt'], ['es', 'defence'],
    [[1, 8, 12], [11, 13, 17], [16, 18, 23], [25, 24, 30], [33, 31, 38], [46, 39, 46], [54, 47, 55], [65, 56, 65]], 6),
  mod('es_pct_local', 'prefix', 'LocalEnergyShieldPercent', `^${N}% increased Energy Shield$`,
    '#% increased Energy Shield', ES_ITEMS, ['es', 'defence'], LOCAL_DEF_PCT_ROWS, 8),
  mod('es_pct_global', 'prefix', 'GlobalEnergyShieldPercent', `^${N}% increased maximum Energy Shield$`,
    '#% increased maximum Energy Shield', ['Amulet', 'Belt'], ['es', 'defence'],
    [[16, 4, 7], [30, 8, 11], [42, 12, 15], [56, 16, 19], [70, 20, 23], [81, 24, 27]], 7),
  mod('es_recharge', 'suffix', 'EnergyShieldDelay', `^${N}% faster start of Energy Shield Recharge$`,
    '#% faster start of Energy Shield Recharge', ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Focus', 'Amulet'],
    ['es', 'defence'], [[16, 13, 18], [30, 19, 24], [46, 25, 30], [60, 31, 36], [75, 37, 42]], 5),

  // ======================= ARMOUR / EVASION =======================
  mod('armour_flat_body_shield', 'prefix', 'LocalPhysicalDamageReductionRating', `^\\+${N} to Armour$`,
    '+# to Armour', BODY_SHIELD, ['armour', 'defence'],
    [[1, 12, 22], [11, 23, 41], [16, 42, 62], [25, 63, 87], [33, 88, 114], [46, 115, 145], [54, 146, 180],
      [60, 181, 219], [65, 220, 264], [75, 265, 310]], 6),
  mod('armour_flat_hgb', 'prefix', 'LocalPhysicalDamageReductionRating', `^\\+${N} to Armour$`,
    '+# to Armour', HGB, ['armour', 'defence'],
    [[1, 8, 15], [11, 16, 28], [16, 29, 42], [25, 43, 58], [33, 59, 76], [46, 77, 96], [54, 97, 120], [65, 121, 145]], 5),
  mod('armour_flat_belt', 'prefix', 'PhysicalDamageReductionRating', `^\\+${N} to Armour$`,
    '+# to Armour', ['Belt'], ['armour', 'defence'],
    [[1, 12, 20], [11, 21, 40], [22, 41, 65], [33, 66, 100], [46, 101, 140], [60, 141, 185], [75, 186, 240]], 4),
  mod('armour_pct', 'prefix', 'LocalPhysicalDamageReductionRatingPercent', `^${N}% increased Armour$`,
    '#% increased Armour', ARMOUR_ALL, ['armour', 'defence'], LOCAL_DEF_PCT_ROWS, 7),
  mod('evasion_flat_body_shield', 'prefix', 'LocalEvasionRating', `^\\+${N} to Evasion Rating$`,
    '+# to Evasion Rating', BODY_SHIELD, ['evasion', 'defence'],
    [[1, 10, 18], [11, 19, 36], [16, 37, 56], [25, 57, 80], [33, 81, 106], [46, 107, 135], [54, 136, 168],
      [60, 169, 204], [65, 205, 245], [75, 246, 290]], 6),
  mod('evasion_flat_hgb', 'prefix', 'LocalEvasionRating', `^\\+${N} to Evasion Rating$`,
    '+# to Evasion Rating', HGB, ['evasion', 'defence'],
    [[1, 6, 12], [11, 13, 24], [16, 25, 38], [25, 39, 53], [33, 54, 70], [46, 71, 89], [54, 90, 111], [65, 112, 135]], 5),
  mod('evasion_flat_ring', 'prefix', 'EvasionRating', `^\\+${N} to Evasion Rating$`,
    '+# to Evasion Rating', ['Ring'], ['evasion', 'defence'],
    [[1, 10, 20], [11, 21, 40], [22, 41, 65], [33, 66, 100], [46, 101, 140], [60, 141, 185], [75, 186, 240]], 4),
  mod('evasion_pct', 'prefix', 'LocalEvasionRatingPercent', `^${N}% increased Evasion Rating$`,
    '#% increased Evasion Rating', ARMOUR_ALL, ['evasion', 'defence'], LOCAL_DEF_PCT_ROWS, 7),
  mod('hybrid_armour_evasion_pct', 'prefix', 'LocalArmourAndEvasion', `^${N}% increased Armour and Evasion$`,
    '#% increased Armour and Evasion', ARMOUR_ALL, ['armour', 'evasion', 'defence'], LOCAL_HYBRID_PCT_ROWS, 7),
  mod('hybrid_armour_es_pct', 'prefix', 'LocalArmourAndEnergyShield', `^${N}% increased Armour and Energy Shield$`,
    '#% increased Armour and Energy Shield', ARMOUR_ALL, ['armour', 'es', 'defence'], LOCAL_HYBRID_PCT_ROWS, 7),
  mod('hybrid_evasion_es_pct', 'prefix', 'LocalEvasionAndEnergyShield', `^${N}% increased Evasion and Energy Shield$`,
    '#% increased Evasion and Energy Shield', ARMOUR_ALL, ['evasion', 'es', 'defence'], LOCAL_HYBRID_PCT_ROWS, 7),
  mod('hybrid_all_def_pct', 'prefix', 'LocalAllDefences', `^${N}% increased Armour, Evasion and Energy Shield$`,
    '#% increased Armour, Evasion and Energy Shield', ARMOUR_ALL, ['armour', 'evasion', 'es', 'defence'],
    LOCAL_HYBRID_PCT_ROWS, 6),
  mod('block_pct_shield', 'prefix', 'LocalBlockChance', `^${N}% increased Block chance$`,
    '#% increased Block chance', ['Shield'], ['defence'],
    [[1, 15, 19], [16, 20, 24], [33, 25, 29], [46, 30, 34], [60, 35, 39], [75, 40, 45]], 6),

  // ======================= SPIRIT =======================
  mod('spirit_amulet', 'prefix', 'Spirit', `^\\+${N} to Spirit$`, '+# to Spirit',
    ['Amulet'], ['spirit'],
    [[16, 10, 14], [25, 15, 19], [38, 20, 24], [52, 25, 29], [69, 30, 33]], 9),
  mod('spirit_body', 'prefix', 'Spirit', `^\\+${N} to Spirit$`, '+# to Spirit',
    BODY, ['spirit'],
    [[16, 10, 14], [30, 15, 20], [46, 21, 26], [60, 27, 32], [75, 33, 38]], 8),

  // ======================= RESISTANCES =======================
  mod('res_fire', 'suffix', 'FireResistance', `^\\+${N}% to Fire Resistance$`, '+#% to Fire Resistance',
    ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Amulet', 'Ring', 'Belt'],
    ['resistance', 'elemental', 'fire', 'defence'], RES_ROWS, 8),
  mod('res_cold', 'suffix', 'ColdResistance', `^\\+${N}% to Cold Resistance$`, '+#% to Cold Resistance',
    ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Amulet', 'Ring', 'Belt'],
    ['resistance', 'elemental', 'cold', 'defence'], RES_ROWS, 8),
  mod('res_lightning', 'suffix', 'LightningResistance', `^\\+${N}% to Lightning Resistance$`,
    '+#% to Lightning Resistance',
    ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Amulet', 'Ring', 'Belt'],
    ['resistance', 'elemental', 'lightning', 'defence'], RES_ROWS, 8),
  mod('res_chaos', 'suffix', 'ChaosResistance', `^\\+${N}% to Chaos Resistance$`, '+#% to Chaos Resistance',
    ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus', 'Amulet', 'Ring', 'Belt'],
    ['resistance', 'chaos', 'defence'], CHAOS_RES_ROWS, 7),
  mod('res_all_ele', 'suffix', 'AllResistances', `^\\+${N}% to all Elemental Resistances$`,
    '+#% to all Elemental Resistances', JEWEL, ['resistance', 'elemental', 'defence'],
    [[12, 3, 5], [24, 6, 8], [36, 9, 11], [48, 12, 14], [60, 15, 16], [75, 17, 18]], 8),
  mod('res_max_fire_shield', 'suffix', 'MaximumFireResist', `^\\+${N}% to Maximum Fire Resistance$`,
    '+#% to Maximum Fire Resistance', ['Shield'], ['resistance', 'elemental', 'fire', 'defence'],
    [[50, 1, 1], [70, 2, 2], [81, 3, 3]], 7),
  mod('res_max_cold_shield', 'suffix', 'MaximumColdResist', `^\\+${N}% to Maximum Cold Resistance$`,
    '+#% to Maximum Cold Resistance', ['Shield'], ['resistance', 'elemental', 'cold', 'defence'],
    [[50, 1, 1], [70, 2, 2], [81, 3, 3]], 7),
  mod('res_max_lightning_shield', 'suffix', 'MaximumLightningResist', `^\\+${N}% to Maximum Lightning Resistance$`,
    '+#% to Maximum Lightning Resistance', ['Shield'], ['resistance', 'elemental', 'lightning', 'defence'],
    [[50, 1, 1], [70, 2, 2], [81, 3, 3]], 7),

  // ======================= ATTRIBUTES =======================
  mod('attr_str', 'suffix', 'Strength', `^\\+${N} to Strength$`, '+# to Strength',
    ALL, ['attribute'], ATTR_ROWS, 5),
  mod('attr_dex', 'suffix', 'Dexterity', `^\\+${N} to Dexterity$`, '+# to Dexterity',
    ALL, ['attribute'], ATTR_ROWS, 5),
  mod('attr_int', 'suffix', 'Intelligence', `^\\+${N} to Intelligence$`, '+# to Intelligence',
    ALL, ['attribute'], ATTR_ROWS, 5),
  mod('attr_all', 'suffix', 'AllAttributes', `^\\+${N} to all Attributes$`, '+# to all Attributes',
    ['Amulet', 'Ring'], ['attribute'],
    [[1, 2, 4], [11, 5, 7], [22, 8, 10], [33, 11, 13], [44, 14, 16], [60, 17, 20]], 6),
  mod('attr_req_reduced', 'suffix', 'ReducedLocalAttributeRequirements', `^${N}% reduced Attribute Requirements$`,
    '#% reduced Attribute Requirements', ['Body Armour', 'Helmet', 'Gloves', 'Boots', 'Shield', 'Focus'],
    ['attribute', 'utility'], [[1, 10, 14], [24, 15, 19], [42, 20, 24], [60, 25, 29], [75, 30, 35]], 2),

  // ======================= SPEED =======================
  mod('movement_speed_boots', 'prefix', 'MovementVelocity', `^${N}% increased Movement Speed$`,
    '#% increased Movement Speed', ['Boots'], ['speed'],
    [[1, 10, 10], [16, 15, 15], [33, 20, 20], [46, 25, 25], [65, 30, 30], [82, 35, 35]], 10),
  mod('attack_speed_gloves_quiver', 'suffix', 'IncreasedAttackSpeed', `^${N}% increased Attack Speed$`,
    '#% increased Attack Speed', ['Gloves', 'Quiver'], ['attack', 'speed'],
    [[1, 5, 7], [22, 8, 10], [37, 11, 13], [55, 14, 16], [77, 17, 19]], 8),
  mod('attack_speed_ring', 'suffix', 'IncreasedAttackSpeed', `^${N}% increased Attack Speed$`,
    '#% increased Attack Speed', ['Ring', 'Amulet'], ['attack', 'speed'],
    [[1, 3, 4], [22, 5, 6], [45, 7, 8], [70, 9, 10]], 7),
  mod('cast_speed', 'suffix', 'IncreasedCastSpeed', `^${N}% increased Cast Speed$`,
    '#% increased Cast Speed', ['Ring', 'Amulet', 'Focus'], ['caster', 'speed'],
    [[15, 9, 12], [30, 13, 16], [45, 17, 20], [60, 21, 24], [75, 25, 28]], 8),
  mod('projectile_speed_quiver', 'suffix', 'ProjectileSpeed', `^${N}% increased Projectile Speed$`,
    '#% increased Projectile Speed', ['Quiver'], ['attack', 'speed'],
    [[1, 10, 17], [14, 18, 25], [27, 26, 33], [41, 34, 41], [55, 42, 46], [75, 47, 52]], 3),

  // ======================= CRIT =======================
  mod('crit_chance_amulet', 'suffix', 'CriticalStrikeChanceIncrease', `^${N}% increased Critical Hit Chance$`,
    '#% increased Critical Hit Chance', ['Amulet', 'Helmet'], ['crit'],
    [[5, 10, 14], [20, 15, 19], [30, 20, 24], [44, 25, 29], [59, 30, 34], [73, 35, 38]], 7),
  mod('crit_chance_spells', 'suffix', 'SpellCriticalStrikeChanceIncrease',
    `^${N}% increased Critical Hit Chance for Spells$`, '#% increased Critical Hit Chance for Spells',
    ['Focus'], ['crit', 'caster', 'spell'],
    [[11, 27, 33], [21, 34, 39], [28, 40, 46], [41, 47, 53], [59, 54, 59], [76, 60, 66]], 7),
  mod('crit_chance_attacks', 'suffix', 'AttackCriticalStrikeChance',
    `^${N}% increased Critical Hit Chance for Attacks$`, '#% increased Critical Hit Chance for Attacks',
    ['Quiver'], ['crit', 'attack'],
    [[11, 10, 14], [21, 15, 19], [28, 20, 24], [41, 25, 29], [59, 30, 34], [76, 35, 38]], 7),
  mod('crit_damage', 'suffix', 'CriticalStrikeMultiplier', `^${N}% increased Critical Damage Bonus$`,
    '#% increased Critical Damage Bonus', ['Gloves', 'Amulet'], ['crit'],
    [[8, 10, 14], [21, 15, 19], [31, 20, 24], [45, 25, 29], [59, 30, 34], [74, 35, 39]], 7),
  mod('crit_damage_attacks', 'suffix', 'AttackCriticalStrikeMultiplier',
    `^${N}% increased Critical Damage Bonus for Attack Damage$`, '#% increased Critical Damage Bonus for Attack Damage',
    ['Quiver'], ['crit', 'attack'],
    [[8, 10, 14], [21, 15, 19], [31, 20, 24], [45, 25, 29], [59, 30, 34], [74, 35, 39]], 7),

  // ======================= ADDED DAMAGE TO ATTACKS =======================
  mod('added_phys_attacks', 'prefix', 'PhysicalDamage', `^Adds ${N} to ${N} Physical Damage to Attacks$`,
    'Adds # to # Physical Damage to Attacks', ['Ring', 'Gloves', 'Quiver'], ['attack', 'physical'],
    [[1, 1, 1, 2, 3], [8, 2, 3, 4, 5], [16, 3, 4, 6, 7], [33, 4, 6, 7, 10], [46, 6, 9, 10, 15], [60, 8, 12, 14, 21],
      [75, 11, 15, 18, 26]], 7),
  mod('added_fire_attacks', 'prefix', 'FireDamage', `^Adds ${N} to ${N} Fire Damage to Attacks$`,
    'Adds # to # Fire Damage to Attacks', ['Ring', 'Gloves', 'Quiver'], ['attack', 'elemental', 'fire'],
    [[1, 1, 2, 3, 4], [8, 3, 4, 5, 7], [16, 5, 7, 8, 11], [33, 8, 11, 13, 18], [46, 12, 16, 19, 27],
      [60, 17, 22, 25, 35], [75, 21, 28, 32, 46]], 6),
  mod('added_cold_attacks', 'prefix', 'ColdDamage', `^Adds ${N} to ${N} Cold Damage to Attacks$`,
    'Adds # to # Cold Damage to Attacks', ['Ring', 'Gloves', 'Quiver'], ['attack', 'elemental', 'cold'],
    [[1, 1, 2, 3, 4], [8, 2, 4, 5, 6], [16, 4, 6, 7, 10], [33, 7, 10, 11, 16], [46, 10, 14, 17, 24],
      [60, 14, 19, 22, 31], [75, 18, 25, 28, 41]], 6),
  mod('added_lightning_attacks', 'prefix', 'LightningDamage', `^Adds ${N} to ${N} Lightning Damage to Attacks$`,
    'Adds # to # Lightning Damage to Attacks', ['Ring', 'Gloves', 'Quiver'], ['attack', 'elemental', 'lightning'],
    [[1, 1, 1, 4, 6], [8, 1, 2, 8, 10], [16, 1, 2, 13, 16], [33, 1, 3, 21, 28], [46, 1, 4, 32, 43],
      [60, 1, 5, 44, 58], [75, 1, 6, 58, 76]], 6),
  mod('ele_damage_attacks', 'prefix', 'ElementalDamageWithAttacks', `^${N}% increased Elemental Damage with Attacks$`,
    '#% increased Elemental Damage with Attacks', ['Ring', 'Amulet', 'Quiver'], ['attack', 'elemental'],
    [[4, 5, 10], [15, 11, 20], [30, 21, 30], [60, 31, 36], [81, 37, 42]], 5),
  mod('phys_damage_quiver', 'prefix', 'PhysicalDamagePercent', `^${N}% increased Physical Damage$`,
    '#% increased Physical Damage', ['Quiver', 'Amulet'], ['attack', 'physical'],
    [[4, 10, 14], [15, 15, 19], [30, 20, 24], [60, 25, 29], [81, 30, 34]], 5),

  // ======================= CASTER =======================
  mod('spell_damage_focus', 'prefix', 'SpellDamage', `^${N}% increased Spell Damage$`,
    '#% increased Spell Damage', ['Focus'], ['caster', 'spell'],
    [[1, 25, 34], [8, 35, 44], [16, 45, 54], [33, 55, 64], [46, 65, 74], [60, 75, 89], [75, 90, 104]], 8),
  mod('spell_damage_amulet', 'prefix', 'SpellDamage', `^${N}% increased Spell Damage$`,
    '#% increased Spell Damage', ['Amulet'], ['caster', 'spell'],
    [[1, 3, 7], [15, 8, 12], [30, 13, 17], [46, 18, 22], [60, 23, 26], [75, 27, 30]], 6),
  mod('ele_spell_damage_focus', 'prefix', 'ElementalSpellDamage',
    `^${N}% increased (?:Fire|Cold|Lightning|Chaos) Damage$`, '#% increased <Element> Damage',
    ['Focus'], ['caster', 'spell', 'elemental'],
    [[1, 25, 34], [8, 35, 44], [16, 45, 54], [33, 55, 64], [46, 65, 74], [60, 75, 89], [75, 90, 104]], 6),

  // ======================= SKILL LEVELS =======================
  mod('lvl_all_spell_amulet', 'suffix', 'GlobalSpellGemsLevel', `^\\+${N} to Level of all Spell Skills$`,
    '+# to Level of all Spell Skills', ['Amulet'], ['skill-level', 'caster', 'spell'],
    [[5, 1, 1], [41, 2, 2], [75, 3, 3]], 10),
  mod('lvl_all_spell_focus', 'suffix', 'GlobalSpellGemsLevel', `^\\+${N} to Level of all Spell Skills$`,
    '+# to Level of all Spell Skills', ['Focus'], ['skill-level', 'caster', 'spell'],
    [[5, 1, 1], [55, 2, 2]], 9),
  mod('lvl_all_minion_amulet', 'suffix', 'GlobalMinionSpellSkillGemLevel', `^\\+${N} to Level of all Minion Skills$`,
    '+# to Level of all Minion Skills', ['Amulet'], ['skill-level', 'minion'],
    [[5, 1, 1], [41, 2, 2], [75, 3, 3]], 9),
  mod('lvl_all_minion_helmet', 'suffix', 'GlobalMinionSpellSkillGemLevel', `^\\+${N} to Level of all Minion Skills$`,
    '+# to Level of all Minion Skills', ['Helmet', 'Focus'], ['skill-level', 'minion'],
    [[5, 1, 1], [55, 2, 2]], 9),
  mod('lvl_all_melee_amulet', 'suffix', 'GlobalMeleeSkillGemLevel', `^\\+${N} to Level of all Melee Skills$`,
    '+# to Level of all Melee Skills', ['Amulet'], ['skill-level', 'attack'],
    [[5, 1, 1], [41, 2, 2], [75, 3, 3]], 9),
  mod('lvl_all_melee_gloves', 'suffix', 'GlobalMeleeSkillGemLevel', `^\\+${N} to Level of all Melee Skills$`,
    '+# to Level of all Melee Skills', ['Gloves'], ['skill-level', 'attack'],
    [[5, 1, 1], [55, 2, 2]], 9),
  mod('lvl_all_projectile_amulet', 'suffix', 'GlobalProjectileSkillGemLevel',
    `^\\+${N} to Level of all Projectile Skills$`, '+# to Level of all Projectile Skills',
    ['Amulet', 'Quiver'], ['skill-level', 'attack'],
    [[5, 1, 1], [41, 2, 2], [75, 3, 3]], 9),

  // ======================= REGEN / RECOVERY =======================
  mod('life_regen', 'suffix', 'LifeRegeneration', `^${D} Life Regeneration per second$`,
    '# Life Regeneration per second', ['Body Armour', 'Helmet', 'Boots', 'Shield', 'Amulet', 'Ring', 'Belt'],
    ['life', 'regen'],
    [[1, 1, 2], [8, 2.1, 4], [16, 4.1, 6], [25, 6.1, 9], [36, 9.1, 13], [46, 13.1, 18], [58, 18.1, 24],
      [68, 24.1, 30], [75, 30.1, 36]], 6),
  mod('mana_regen', 'suffix', 'ManaRegeneration', `^${N}% increased Mana Regeneration Rate$`,
    '#% increased Mana Regeneration Rate', ['Ring', 'Amulet', 'Focus', 'Helmet'], ['mana', 'regen', 'caster'],
    [[1, 10, 19], [18, 20, 29], [29, 30, 39], [42, 40, 49], [55, 50, 59], [79, 60, 69]], 6),
  mod('life_on_kill', 'suffix', 'LifeGainedFromEnemyDeath', `^Gain ${N} Life per Enemy Killed$`,
    'Gain # Life per Enemy Killed', ['Ring', 'Gloves', 'Quiver', 'Amulet'], ['life', 'regen'],
    [[1, 3, 5], [11, 6, 9], [22, 10, 15], [36, 16, 24], [53, 25, 36], [66, 37, 52], [77, 53, 72]], 4),
  mod('mana_on_kill', 'suffix', 'ManaGainedFromEnemyDeath', `^Gain ${N} Mana per Enemy Killed$`,
    'Gain # Mana per Enemy Killed', ['Ring', 'Gloves', 'Quiver', 'Amulet', 'Focus'], ['mana', 'regen'],
    [[1, 2, 3], [11, 4, 5], [22, 6, 8], [36, 9, 12], [53, 13, 17], [66, 18, 23], [77, 24, 30]], 4),
  mod('life_leech', 'suffix', 'LifeLeech', `^Leech ${D}% of Physical Attack Damage as Life$`,
    'Leech #% of Physical Attack Damage as Life', ['Ring', 'Gloves', 'Amulet', 'Quiver'], ['life', 'leech', 'attack'],
    [[21, 5, 6.9], [38, 7, 8.9], [58, 9, 10.9], [75, 11, 12.9]], 6),
  mod('mana_leech', 'suffix', 'ManaLeech', `^Leech ${D}% of Physical Attack Damage as Mana$`,
    'Leech #% of Physical Attack Damage as Mana', ['Ring', 'Gloves', 'Amulet', 'Quiver'], ['mana', 'leech', 'attack'],
    [[21, 4, 5.9], [38, 6, 7.9], [58, 8, 9.9]], 4),
  mod('life_recoup', 'suffix', 'LifeRecoup', `^${N}% of Damage taken Recouped as Life$`,
    '#% of Damage taken Recouped as Life', ['Body Armour', 'Belt', 'Amulet'], ['life', 'regen', 'defence'],
    [[16, 4, 6], [33, 7, 9], [52, 10, 12], [72, 13, 15]], 5),

  // ======================= THRESHOLDS / UTILITY DEFENCE =======================
  mod('stun_threshold', 'suffix', 'StunThreshold', `^\\+${N} to Stun Threshold$`, '+# to Stun Threshold',
    ['Body Armour', 'Boots', 'Belt', 'Shield'], ['defence', 'utility'],
    [[1, 6, 11], [8, 12, 29], [15, 30, 48], [22, 49, 72], [33, 73, 97], [44, 98, 124], [55, 125, 163],
      [66, 164, 206], [75, 207, 247]], 3),
  mod('ailment_threshold', 'suffix', 'AilmentThreshold', `^\\+${N} to (?:Elemental )?Ailment Threshold$`,
    '+# to Ailment Threshold', ['Body Armour', 'Boots', 'Belt', 'Shield'], ['defence', 'utility', 'elemental'],
    [[1, 6, 11], [8, 12, 29], [15, 30, 48], [22, 49, 72], [33, 73, 97], [44, 98, 124], [55, 125, 163],
      [66, 164, 206], [75, 207, 247]], 3),
  mod('thorns', 'prefix', 'Thorns', `^${N} to ${N} Physical Thorns damage$`, '# to # Physical Thorns damage',
    ['Body Armour', 'Shield', 'Belt', 'Helmet'], ['physical', 'utility'],
    [[1, 1, 3, 4, 5], [11, 4, 6, 7, 10], [22, 7, 10, 11, 16], [36, 11, 16, 17, 26], [50, 17, 25, 26, 38],
      [66, 26, 37, 38, 56], [77, 38, 52, 53, 78]], 2),
  mod('accuracy', 'prefix', 'IncreasedAccuracy', `^\\+${N} to Accuracy Rating$`, '+# to Accuracy Rating',
    ['Ring', 'Amulet', 'Gloves', 'Helmet', 'Quiver'], ['attack', 'utility'],
    [[1, 11, 32], [11, 33, 60], [18, 61, 84], [26, 85, 123], [36, 124, 167], [45, 168, 236], [54, 237, 346],
      [63, 347, 450], [75, 451, 550]], 5),
  mod('light_radius', 'suffix', 'LightRadius', `^${N}% increased Light Radius$`, '#% increased Light Radius',
    ['Helmet', 'Ring', 'Amulet', 'Focus'], ['utility'],
    [[8, 5, 10], [15, 11, 15], [30, 16, 20]], 1),

  // ======================= RARITY =======================
  mod('rarity', 'suffix', 'ItemFoundRarityIncrease', `^${N}% increased Rarity of Items found$`,
    '#% increased Rarity of Items found', ['Ring', 'Amulet', 'Helmet', 'Gloves', 'Boots'], ['rarity', 'utility'],
    [[3, 6, 10], [24, 11, 14], [39, 15, 18], [54, 19, 22], [72, 23, 26]], 6),

  // ======================= BELT / FLASK & CHARM =======================
  mod('flask_charges_gained', 'suffix', 'FlaskChargesGained', `^${N}% increased Flask Charges gained$`,
    '#% increased Flask Charges gained', ['Belt'], ['utility'],
    [[8, 5, 10], [22, 11, 15], [36, 16, 20], [50, 21, 25], [64, 26, 30], [78, 31, 35]], 4),
  mod('charm_charges_gained', 'suffix', 'CharmChargesGained', `^${N}% increased Charm Charges gained$`,
    '#% increased Charm Charges gained', ['Belt'], ['utility'],
    [[8, 5, 10], [22, 11, 15], [36, 16, 20], [50, 21, 25], [64, 26, 30], [78, 31, 35]], 3),
  mod('charm_duration', 'suffix', 'CharmDuration', `^${N}% increased Charm Effect Duration$`,
    '#% increased Charm Effect Duration', ['Belt'], ['utility'],
    [[8, 5, 10], [22, 11, 15], [36, 16, 20], [50, 21, 25], [64, 26, 30]], 3),
  mod('flask_life_recovery', 'prefix', 'FlaskLifeRecovery', `^${N}% increased Life Recovery from Flasks$`,
    '#% increased Life Recovery from Flasks', ['Belt'], ['life', 'utility'],
    [[1, 10, 15], [15, 16, 25], [30, 26, 35], [45, 36, 45], [60, 46, 55], [75, 56, 65]], 4),
  mod('flask_mana_recovery', 'prefix', 'FlaskManaRecovery', `^${N}% increased Mana Recovery from Flasks$`,
    '#% increased Mana Recovery from Flasks', ['Belt'], ['mana', 'utility'],
    [[1, 10, 15], [15, 16, 25], [30, 26, 35], [45, 36, 45], [60, 46, 55], [75, 56, 65]], 3),
]
