import type { ItemClass, ModDef } from '../lib/types'

/*
 * Explicit prefix/suffix mods for weapons: martial (maces, spears, quarterstaves, bows, crossbows,
 * claws, daggers, flails, swords, axes) and caster (wands, staves, sceptres).
 *
 * SOURCES / ACCURACY NOTE (2026-12-16, PoE 2 patch 1.0):
 *   - Tier tables (ilvl + ranges) come from rankedboost.com "Mods and Tiers" crafting pages for
 *     One/Two Hand Mace, Spear, Quarterstaff, Bow, Crossbow, Dagger, Wand (any element),
 *     Staff (any element) and Sceptre, cross-checked against each other (1H/2H values agree).
 *   - poe2db.tw tier tables are client-rendered (only Vaal enchant lists came through) and
 *     poe2wiki.net blocked automated access.
 *   - BEST KNOWLEDGE / ASSUMED (not verified on a 1.0 page):
 *       * Claw, Flail, One/Two Hand Sword and Axe are assumed to share the 1H / 2H martial tables
 *         (Claw = Dagger table). If a class is not in 1.0 the entries are simply never hit.
 *       * Crossbow "increased Reload Speed" tiers and Bow "additional Arrows" are from 0.x memory.
 *       * Hybrid mods (phys% + accuracy, spell dmg + mana, spirit + mana, accuracy/mana regen +
 *         light radius) show as two lines in game. Their patterns only match a joined line, or
 *         (for the light-radius hybrids) the unique "Light Radius" line, so a lone half-line is
 *         read as the pure mod.
 *       * Spell damage prefix is listed as "more" on the source; the game text is "increased",
 *         so the patterns accept both.
 *   - No Energy Shield or element-specific "% increased <Element> Damage" mods were listed on
 *     1.0 wands/staves (they use "Gain % of Damage as Extra <Element>" instead).
 *
 * Row format: [ilvl, min, max, min2?, max2?], listed BEST -> WORST (tier 1 first).
 */

type Row = [number, number, number] | [number, number, number, number, number]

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
  const tiers = rows.map((r, i) =>
    r.length === 5
      ? { tier: i + 1, ilvl: r[0], min: r[1], max: r[2], min2: r[3], max2: r[4] }
      : { tier: i + 1, ilvl: r[0], min: r[1], max: r[2] },
  )
  return { id, kind, group, pattern, template, itemClasses, tags, tiers, value }
}

/** Fixed-value tiers: [ilvl, value]. */
function fixed(rows: [number, number][]): Row[] {
  return rows.map(([ilvl, v]) => [ilvl, v, v] as Row)
}

const N = '(\\d+)'
const D = '(\\d+(?:\\.\\d+)?)'

// ---- Item class families -------------------------------------------------
const ONE_H_MELEE: ItemClass[] = [
  'One Hand Mace', 'Spear', 'Claw', 'Dagger', 'Flail', 'One Hand Sword', 'One Hand Axe',
]
const TWO_H_MELEE: ItemClass[] = ['Two Hand Mace', 'Quarterstaff', 'Two Hand Sword', 'Two Hand Axe']
const MELEE: ItemClass[] = [...ONE_H_MELEE, ...TWO_H_MELEE]
const RANGED: ItemClass[] = ['Bow', 'Crossbow']
const MARTIAL: ItemClass[] = [...MELEE, ...RANGED]
/** Classes using the one-handed flat-damage / elemental-attack table (bows use 1H values). */
const ONE_H_DMG: ItemClass[] = [...ONE_H_MELEE, 'Bow']
/** Classes using the two-handed flat-damage / elemental-attack table. */
const TWO_H_DMG: ItemClass[] = [...TWO_H_MELEE, 'Crossbow']
const WAND: ItemClass[] = ['Wand']
const STAFF: ItemClass[] = ['Staff']
const SCEPTRE: ItemClass[] = ['Sceptre']
const WAND_STAFF: ItemClass[] = ['Wand', 'Staff']
const CASTER: ItemClass[] = ['Wand', 'Staff', 'Sceptre']
const ALL_WEAPONS: ItemClass[] = [...MARTIAL, ...CASTER]

// ---- Shared tier tables --------------------------------------------------
const FLAT_PHYS_1H: Row[] = [
  [75, 26, 39, 44, 66], [65, 21, 31, 36, 53], [60, 16, 24, 28, 42], [54, 13, 20, 23, 35],
  [46, 10, 15, 18, 26], [33, 8, 12, 14, 21], [16, 6, 9, 11, 16], [8, 4, 6, 7, 11], [1, 1, 2, 4, 5],
]
const FLAT_PHYS_2H: Row[] = [
  [75, 34, 51, 58, 86], [65, 27, 41, 46, 69], [60, 21, 32, 36, 54], [54, 17, 27, 30, 45],
  [46, 13, 20, 23, 34], [33, 10, 16, 18, 28], [16, 7, 11, 14, 21], [8, 5, 8, 9, 14], [1, 2, 3, 5, 7],
]
const FLAT_FIRE_1H: Row[] = [
  [81, 88, 101, 133, 154], [75, 62, 85, 101, 129], [65, 47, 59, 74, 97], [60, 35, 44, 56, 71],
  [54, 25, 33, 38, 54], [46, 20, 24, 32, 37], [33, 13, 19, 21, 29], [16, 7, 11, 13, 19],
  [8, 4, 6, 7, 10], [1, 1, 2, 3, 5],
]
const FLAT_FIRE_2H: Row[] = [
  [81, 123, 143, 187, 216], [75, 93, 119, 142, 182], [65, 67, 89, 102, 137], [60, 51, 64, 77, 98],
  [54, 36, 49, 54, 74], [46, 27, 34, 41, 52], [33, 17, 25, 27, 39], [16, 10, 16, 17, 26],
  [8, 5, 9, 9, 15], [1, 2, 4, 5, 7],
]
const FLAT_COLD_1H: Row[] = [
  [81, 72, 81, 110, 123], [75, 55, 69, 83, 106], [65, 40, 53, 62, 80], [60, 31, 38, 47, 59],
  [54, 22, 29, 34, 44], [46, 17, 20, 26, 32], [33, 11, 15, 17, 24], [16, 6, 9, 10, 16],
  [8, 3, 5, 6, 9], [1, 1, 2, 3, 4],
]
const FLAT_COLD_2H: Row[] = [
  [81, 102, 114, 154, 173], [75, 77, 98, 115, 148], [65, 55, 74, 84, 111], [60, 42, 53, 64, 81],
  [54, 29, 40, 45, 61], [46, 23, 28, 35, 43], [33, 15, 22, 23, 32], [16, 9, 13, 14, 22],
  [8, 5, 8, 8, 13], [1, 2, 3, 4, 6],
]
const FLAT_LIGHT_1H: Row[] = [
  [81, 1, 12, 202, 234], [75, 1, 10, 157, 196], [65, 1, 8, 111, 152], [60, 1, 6, 85, 107],
  [54, 1, 4, 63, 82], [46, 1, 3, 55, 60], [33, 1, 2, 36, 52], [16, 1, 2, 20, 30],
  [8, 1, 1, 13, 19], [1, 1, 1, 4, 6],
]
const FLAT_LIGHT_2H: Row[] = [
  [81, 1, 18, 283, 328], [75, 1, 15, 219, 275], [65, 1, 12, 154, 212], [60, 1, 8, 117, 149],
  [54, 1, 6, 85, 112], [46, 1, 4, 73, 81], [33, 1, 4, 48, 70], [16, 1, 3, 28, 40],
  [8, 1, 2, 17, 25], [1, 1, 1, 6, 10],
]
const ACCURACY_MELEE: Row[] = [
  [76, 451, 550], [67, 347, 450], [58, 237, 346], [48, 168, 236], [36, 124, 167],
  [26, 85, 123], [18, 61, 84], [13, 33, 60], [8, 11, 32],
]
const ATTRIBUTE: Row[] = [
  [74, 31, 33], [66, 28, 30], [55, 25, 27], [44, 21, 24], [33, 17, 20], [22, 13, 16], [11, 9, 12], [1, 5, 8],
]
const ATTR_REQ: Row[] = fixed([[60, 35], [52, 30], [40, 25], [32, 20], [24, 15]])
const MAX_MANA_1H: Row[] = [
  [70, 150, 164], [65, 125, 149], [60, 105, 124], [54, 90, 104], [46, 80, 89], [38, 65, 79],
  [33, 55, 64], [25, 35, 54], [16, 25, 34], [6, 15, 24], [1, 10, 14],
]
const MANA_REGEN_1H: Row[] = [[79, 60, 69], [55, 50, 59], [42, 40, 49], [29, 30, 39], [18, 20, 29], [1, 10, 19]]
const ELEM_SPELL_LVL_WAND: Row[] = fixed([[75, 4], [48, 3], [24, 2], [2, 1]])
const ELEM_SPELL_LVL_STAFF: Row[] = fixed([[78, 5], [55, 4], [36, 3], [18, 2], [2, 1]])
const EXTRA_ELE_WAND: Row[] = [[80, 28, 30], [60, 25, 27], [46, 22, 24], [33, 19, 21], [16, 16, 18], [5, 13, 15]]
const EXTRA_ELE_STAFF: Row[] = [[80, 55, 60], [60, 49, 54], [46, 43, 48], [33, 37, 42], [16, 31, 36], [5, 26, 30]]
const AILMENT_100: Row[] = [[75, 91, 100], [60, 81, 90], [45, 71, 80], [30, 61, 70], [15, 51, 60]]

export const WEAPON_MODS: ModDef[] = [
  // =========================================================================
  // MARTIAL PREFIXES
  // =========================================================================
  mod('weapon_phys_pct', 'prefix', 'LocalPhysicalDamagePercent', `^${N}% increased Physical Damage$`,
    '#% increased Physical Damage', MARTIAL, ['attack', 'physical'],
    [[82, 170, 179], [75, 155, 169], [60, 135, 154], [46, 110, 134], [33, 85, 109], [16, 65, 84], [8, 50, 64], [1, 40, 49]], 10),
  mod('weapon_phys_pct_accuracy', 'prefix', 'LocalPhysicalDamagePercentAndAccuracy',
    `^${N}% increased Physical Damage(?:\\s*[,/]?\\s*)\\+?${N} to Accuracy Rating$`,
    '#% increased Physical Damage / +# to Accuracy Rating', MARTIAL, ['attack', 'physical', 'accuracy'],
    [[81, 75, 79, 175, 200], [70, 65, 74, 150, 174], [65, 55, 64, 124, 149], [54, 45, 54, 98, 123],
      [38, 35, 44, 73, 97], [23, 25, 34, 47, 72], [14, 20, 24, 21, 46], [8, 15, 19, 16, 20]], 8),

  mod('weapon_flat_phys_1h', 'prefix', 'LocalPhysicalDamage', `^Adds ${N} to ${N} Physical Damage$`,
    'Adds # to # Physical Damage', ONE_H_DMG, ['attack', 'physical'], FLAT_PHYS_1H, 10),
  mod('weapon_flat_phys_2h', 'prefix', 'LocalPhysicalDamage', `^Adds ${N} to ${N} Physical Damage$`,
    'Adds # to # Physical Damage', TWO_H_DMG, ['attack', 'physical'], FLAT_PHYS_2H, 10),
  mod('weapon_flat_fire_1h', 'prefix', 'LocalFireDamage', `^Adds ${N} to ${N} Fire Damage$`,
    'Adds # to # Fire Damage', ONE_H_DMG, ['attack', 'fire', 'elemental'], FLAT_FIRE_1H, 7),
  mod('weapon_flat_fire_2h', 'prefix', 'LocalFireDamage', `^Adds ${N} to ${N} Fire Damage$`,
    'Adds # to # Fire Damage', TWO_H_DMG, ['attack', 'fire', 'elemental'], FLAT_FIRE_2H, 7),
  mod('weapon_flat_cold_1h', 'prefix', 'LocalColdDamage', `^Adds ${N} to ${N} Cold Damage$`,
    'Adds # to # Cold Damage', ONE_H_DMG, ['attack', 'cold', 'elemental'], FLAT_COLD_1H, 7),
  mod('weapon_flat_cold_2h', 'prefix', 'LocalColdDamage', `^Adds ${N} to ${N} Cold Damage$`,
    'Adds # to # Cold Damage', TWO_H_DMG, ['attack', 'cold', 'elemental'], FLAT_COLD_2H, 7),
  mod('weapon_flat_lightning_1h', 'prefix', 'LocalLightningDamage', `^Adds ${N} to ${N} Lightning Damage$`,
    'Adds # to # Lightning Damage', ONE_H_DMG, ['attack', 'lightning', 'elemental'], FLAT_LIGHT_1H, 7),
  mod('weapon_flat_lightning_2h', 'prefix', 'LocalLightningDamage', `^Adds ${N} to ${N} Lightning Damage$`,
    'Adds # to # Lightning Damage', TWO_H_DMG, ['attack', 'lightning', 'elemental'], FLAT_LIGHT_2H, 7),
  // Chaos flat on weapons: only seen as a Vaal enchant on the 1.0 pages; kept for desecrated/essence
  // style rolls (best knowledge, scaled like cold).
  mod('weapon_flat_chaos_1h', 'prefix', 'LocalChaosDamage', `^Adds ${N} to ${N} Chaos Damage$`,
    'Adds # to # Chaos Damage', ONE_H_DMG, ['attack', 'chaos'],
    [[81, 60, 72, 100, 115], [75, 45, 59, 76, 99], [65, 33, 44, 56, 75], [54, 20, 32, 35, 55], [33, 10, 19, 17, 34], [16, 5, 9, 9, 16]], 6),
  mod('weapon_flat_chaos_2h', 'prefix', 'LocalChaosDamage', `^Adds ${N} to ${N} Chaos Damage$`,
    'Adds # to # Chaos Damage', TWO_H_DMG, ['attack', 'chaos'],
    [[81, 85, 100, 140, 160], [75, 63, 84, 106, 139], [65, 46, 62, 79, 105], [54, 28, 45, 49, 78], [33, 14, 27, 24, 48], [16, 7, 13, 12, 23]], 6),

  mod('weapon_ele_attack_1h', 'prefix', 'ElementalDamageWithAttacks', `^${N}% increased Elemental Damage with Attacks$`,
    '#% increased Elemental Damage with Attacks', ONE_H_DMG, ['attack', 'elemental'],
    [[81, 87, 100], [60, 73, 86], [46, 63, 72], [33, 53, 62], [16, 36, 52], [4, 19, 35]], 6),
  mod('weapon_ele_attack_2h', 'prefix', 'ElementalDamageWithAttacks', `^${N}% increased Elemental Damage with Attacks$`,
    '#% increased Elemental Damage with Attacks', TWO_H_DMG, ['attack', 'elemental'],
    [[81, 120, 139], [60, 100, 119], [46, 86, 99], [33, 72, 85], [16, 48, 71], [4, 34, 47]], 6),

  mod('weapon_accuracy_melee', 'prefix', 'LocalAccuracyRating', `^\\+${N} to Accuracy Rating$`,
    '+# to Accuracy Rating', MELEE, ['attack', 'accuracy'], ACCURACY_MELEE, 3),
  mod('weapon_accuracy_ranged', 'prefix', 'LocalAccuracyRating', `^\\+${N} to Accuracy Rating$`,
    '+# to Accuracy Rating', RANGED, ['attack', 'accuracy', 'projectile'], [[82, 551, 650], ...ACCURACY_MELEE], 4),

  // =========================================================================
  // MARTIAL SUFFIXES
  // =========================================================================
  mod('weapon_attack_speed_melee', 'suffix', 'LocalIncreasedAttackSpeed', `^${N}% increased Attack Speed$`,
    '#% increased Attack Speed', MELEE, ['attack', 'speed'],
    [[77, 26, 28], [60, 23, 25], [45, 20, 22], [37, 17, 19], [30, 14, 16], [22, 11, 13], [11, 8, 10], [1, 5, 7]], 9),
  mod('weapon_attack_speed_ranged', 'suffix', 'LocalIncreasedAttackSpeed', `^${N}% increased Attack Speed$`,
    '#% increased Attack Speed', RANGED, ['attack', 'speed'],
    [[37, 17, 19], [30, 14, 16], [22, 11, 13], [11, 8, 10], [1, 5, 7]], 9),
  mod('weapon_crit_chance', 'suffix', 'LocalCriticalStrikeChance', `^${N}% increased Critical Hit Chance$`,
    '#% increased Critical Hit Chance', MARTIAL, ['attack', 'crit'],
    [[73, 57, 66], [59, 47, 56], [44, 37, 46], [30, 27, 36], [20, 17, 26], [1, 10, 16]], 8),
  mod('weapon_crit_damage', 'suffix', 'LocalCriticalStrikeMultiplier', `^\\+${N}% to Critical Damage Bonus$`,
    '+#% to Critical Damage Bonus', MARTIAL, ['attack', 'crit'],
    [[73, 23, 25], [59, 20, 22], [44, 17, 19], [30, 14, 16], [21, 12, 13], [8, 10, 11]], 7),
  mod('weapon_melee_levels_1h', 'suffix', 'MeleeSkillLevels', `^\\+${N} to Level of all Melee Skills$`,
    '+# to Level of all Melee Skills', ONE_H_MELEE, ['skill-level', 'melee', 'attack'],
    fixed([[81, 4], [55, 3], [36, 2], [18, 1]]), 10),
  mod('weapon_melee_levels_2h', 'suffix', 'MeleeSkillLevels', `^\\+${N} to Level of all Melee Skills$`,
    '+# to Level of all Melee Skills', TWO_H_MELEE, ['skill-level', 'melee', 'attack'],
    fixed([[81, 5], [55, 4], [36, 3], [18, 2]]), 10),
  mod('weapon_projectile_levels_1h', 'suffix', 'ProjectileSkillLevels', `^\\+${N} to Level of all Projectile Skills$`,
    '+# to Level of all Projectile Skills', ['Bow', 'Spear'], ['skill-level', 'projectile', 'attack'],
    fixed([[81, 4], [55, 3], [36, 2], [18, 1]]), 10),
  mod('weapon_projectile_levels_2h', 'suffix', 'ProjectileSkillLevels', `^\\+${N} to Level of all Projectile Skills$`,
    '+# to Level of all Projectile Skills', ['Crossbow'], ['skill-level', 'projectile', 'attack'],
    fixed([[81, 5], [55, 4], [36, 3], [18, 2]]), 10),

  mod('weapon_life_leech', 'suffix', 'LifeLeechLocal', `^Leeches ${D}% of Physical Damage as Life$`,
    'Leeches #% of Physical Damage as Life', MARTIAL, ['life', 'leech', 'attack'],
    [[65, 9, 9.9], [54, 8, 8.9], [38, 7, 7.9], [21, 6, 6.9]], 5),
  mod('weapon_mana_leech', 'suffix', 'ManaLeechLocal', `^Leeches ${D}% of Physical Damage as Mana$`,
    'Leeches #% of Physical Damage as Mana', MARTIAL, ['mana', 'leech', 'attack'],
    [[65, 8, 8.9], [54, 7, 7.9], [38, 6, 6.9], [21, 5, 5.9]], 4),
  mod('weapon_life_on_hit', 'suffix', 'LifeGainPerTargetLocal', `^Grants ${N} Life per Enemy Hit$`,
    'Grants # Life per Enemy Hit', MARTIAL, ['life', 'attack'],
    fixed([[40, 5], [30, 4], [20, 3], [8, 2]]), 3),
  mod('weapon_life_on_kill', 'suffix', 'LifeGainedFromEnemyDeath', `^Gain ${N} Life per Enemy Killed$`,
    'Gain # Life per Enemy Killed', ALL_WEAPONS, ['life'],
    [[77, 69, 84], [66, 54, 68], [55, 41, 53], [44, 29, 40], [33, 19, 28], [22, 10, 18], [11, 7, 9], [1, 4, 6]], 3),
  mod('weapon_mana_on_kill', 'suffix', 'ManaGainedFromEnemyDeath', `^Gain ${N} Mana per Enemy Killed$`,
    'Gain # Mana per Enemy Killed', ALL_WEAPONS, ['mana'],
    [[78, 36, 45], [67, 28, 35], [56, 21, 27], [45, 15, 20], [34, 10, 14], [23, 6, 9], [12, 4, 5], [1, 2, 3]], 3),

  mod('weapon_stun_buildup', 'suffix', 'LocalStunDamageIncrease', `^Causes ${N}% increased Stun Buildup$`,
    'Causes #% increased Stun Buildup', MELEE, ['attack', 'utility', 'melee'],
    [[74, 71, 80], [58, 61, 70], [44, 51, 60], [30, 41, 50], [20, 31, 40], [5, 21, 30]], 2),
  mod('weapon_accuracy_light_radius', 'suffix', 'LocalAccuracyRatingAndLightRadius', `^${N}% increased Light Radius$`,
    '+# to Accuracy Rating / #% increased Light Radius', MARTIAL, ['accuracy', 'utility'],
    fixed([[30, 15], [15, 10], [8, 5]]), 1),
  mod('weapon_ailment_magnitude', 'suffix', 'LocalDamagingAilmentMagnitude',
    `^${N}% increased Magnitude of Damaging Ailments you inflict(?: with Hits)?$`,
    '#% increased Magnitude of Damaging Ailments you inflict', ['Bow', 'Crossbow', 'Spear', 'Dagger', 'Claw'], ['attack', 'utility'],
    [[70, 31, 45], [55, 20, 30]], 4),
  mod('weapon_move_penalty', 'suffix', 'MovementVelocityPenaltyWhileUsingSkills',
    `^${N}% reduced Movement Speed Penalty from using Skills while moving$`,
    '#% reduced Movement Speed Penalty from using Skills while moving', ['Bow', 'Crossbow', 'Spear'], ['speed', 'utility'],
    [[55, 10, 20]], 5),
  mod('weapon_attr_req', 'suffix', 'LocalAttributeRequirements', `^${N}% reduced Attribute Requirements$`,
    '#% reduced Attribute Requirements', ALL_WEAPONS, ['utility'], ATTR_REQ, 1),

  mod('weapon_strength', 'suffix', 'Strength', `^\\+${N} to Strength$`, '+# to Strength',
    ['One Hand Mace', 'Two Hand Mace', 'Spear', 'Crossbow', 'Flail', 'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe', 'Sceptre'],
    ['attribute'], ATTRIBUTE, 2),
  mod('weapon_dexterity', 'suffix', 'Dexterity', `^\\+${N} to Dexterity$`, '+# to Dexterity',
    ['Bow', 'Crossbow', 'Spear', 'Dagger', 'Claw', 'Quarterstaff', 'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe'],
    ['attribute'], ATTRIBUTE, 2),
  mod('weapon_intelligence', 'suffix', 'Intelligence', `^\\+${N} to Intelligence$`, '+# to Intelligence',
    ['Dagger', 'Claw', 'Quarterstaff', 'Wand', 'Staff', 'Sceptre'], ['attribute'], ATTRIBUTE, 2),

  // ---- Class-specific martial suffixes ----
  mod('bow_surpassing_arrow', 'suffix', 'BowAdditionalProjectileChance',
    `^(?:Bow Attacks have )?${N}% Surpassing chance to fire an additional (?:Arrow|Projectile)s?$`,
    '#% Surpassing chance to fire an additional Arrow', ['Bow'], ['projectile', 'attack'],
    [[82, 175, 200], [66, 125, 150], [55, 75, 100], [46, 25, 50]], 8),
  // 0.x wording, best knowledge; may not roll in 1.0.
  mod('bow_additional_arrows', 'suffix', 'AdditionalArrows', `^Bow Attacks fire (?:an|${N}) additional Arrows?$`,
    'Bow Attacks fire # additional Arrows', ['Bow'], ['projectile', 'attack'],
    fixed([[82, 2], [55, 1]]), 9),
  mod('crossbow_additional_bolts', 'suffix', 'CrossbowAdditionalBolts', `^Loads (?:an|${N}) additional bolts?$`,
    'Loads # additional bolts', ['Crossbow'], ['projectile', 'attack'],
    fixed([[82, 2], [55, 1]]), 8),
  // Reload speed tiers: best knowledge (not on the fetched 1.0 page).
  mod('crossbow_reload_speed', 'suffix', 'CrossbowReloadSpeed', `^${N}% increased Reload Speed$`,
    '#% increased Reload Speed', ['Crossbow'], ['attack', 'speed'],
    [[72, 26, 30], [55, 21, 25], [38, 16, 20], [20, 11, 15], [1, 6, 10]], 6),
  mod('crossbow_grenade_uses', 'suffix', 'GrenadeCooldownUses', `^Grenade Skills have \\+${N} Cooldown Uses?$`,
    'Grenade Skills have +# Cooldown Use', ['Crossbow'], ['utility', 'projectile'],
    fixed([[72, 2], [65, 1]]), 4),
  mod('mace_max_rage_1h', 'suffix', 'MaximumRage', `^\\+${N} to Maximum Rage$`,
    '+# to Maximum Rage', ['One Hand Mace', 'Flail', 'One Hand Axe', 'One Hand Sword'], ['utility', 'melee'],
    [[75, 9, 12], [55, 5, 8]], 3),
  mod('mace_max_rage_2h', 'suffix', 'MaximumRage', `^\\+${N} to Maximum Rage$`,
    '+# to Maximum Rage', ['Two Hand Mace', 'Two Hand Axe', 'Two Hand Sword'], ['utility', 'melee'],
    [[75, 13, 18], [55, 8, 12]], 3),
  mod('mace_aftershock', 'suffix', 'SlamAftershockChance',
    `^${N}% Surpassing chance for Slam Skills you use yourself to cause an Aftershock$`,
    '#% Surpassing chance for Slam Skills you use yourself to cause an Aftershock', ['One Hand Mace', 'Two Hand Mace'], ['melee', 'attack'],
    [[70, 21, 30], [50, 11, 20]], 5),
  mod('mace_armour_break', 'suffix', 'ArmourBreak', `^Break ${N}% increased Armour$`,
    'Break #% increased Armour', ['One Hand Mace', 'Two Hand Mace'], ['physical', 'utility'],
    [[70, 76, 100], [55, 50, 75]], 3),
  mod('mace_fissure', 'suffix', 'AdditionalFissureChance',
    `^Skills which create Fissures have (?:a )?${N}% chance to create an additional Fissure$`,
    'Skills which create Fissures have a #% chance to create an additional Fissure', ['One Hand Mace', 'Two Hand Mace'], ['melee'],
    [[55, 40, 60]], 4),
  mod('mace_warcry_empower', 'suffix', 'WarcryEmpowerAdditional', `^Warcries Empower an additional Attack$`,
    'Warcries Empower an additional Attack', ['One Hand Mace', 'Two Hand Mace'], ['melee', 'attack'],
    [[45, 1, 1]], 4),
  mod('mace_glory_on_kill', 'suffix', 'GloryOnKill', `^Generate ${N} Glory when you kill an enemy$`,
    'Generate # Glory when you kill an enemy', ['One Hand Mace', 'Two Hand Mace'], ['utility'],
    fixed([[75, 2], [45, 1]]), 2),
  mod('weapon_endurance_charge', 'suffix', 'AdditionalEnduranceCharge',
    `^${N}% chance when you gain an Endurance Charge to gain an additional Endurance Charge$`,
    '#% chance when you gain an Endurance Charge to gain an additional Endurance Charge', ['One Hand Mace', 'Two Hand Mace'], ['utility'],
    [[50, 30, 50]], 3),
  mod('weapon_frenzy_charge', 'suffix', 'AdditionalFrenzyCharge',
    `^${N}% chance when you gain a Frenzy Charge to gain an additional Frenzy Charge$`,
    '#% chance when you gain a Frenzy Charge to gain an additional Frenzy Charge', ['Bow', 'Spear'], ['utility'],
    [[50, 30, 50]], 3),
  mod('weapon_power_charge', 'suffix', 'AdditionalPowerCharge',
    `^${N}% chance when you gain a Power Charge to gain an additional Power Charge$`,
    '#% chance when you gain a Power Charge to gain an additional Power Charge', ['Quarterstaff', 'Wand', 'Staff'], ['utility'],
    [[50, 30, 50]], 3),
  mod('dagger_max_darkness', 'suffix', 'MaximumDarkness', `^\\+${N} to maximum Darkness$`,
    '+# to maximum Darkness', ['Dagger'], ['utility'], [[75, 7, 10], [50, 3, 6]], 2),

  // =========================================================================
  // CASTER PREFIXES (Wand / Staff)
  // =========================================================================
  mod('caster_max_mana_1h', 'prefix', 'IncreasedMana', `^\\+${N} to maximum Mana$`,
    '+# to maximum Mana', ['Wand', 'Sceptre'], ['mana', 'caster'], MAX_MANA_1H, 4),
  mod('caster_max_mana_2h', 'prefix', 'IncreasedMana', `^\\+${N} to maximum Mana$`,
    '+# to maximum Mana', STAFF, ['mana', 'caster'],
    [[70, 299, 328], [65, 249, 298], [60, 209, 248], [54, 179, 208], [46, 159, 178], [38, 129, 158],
      [33, 109, 128], [25, 69, 108], [16, 49, 68], [6, 29, 48], [1, 20, 28]], 4),

  mod('wand_spell_levels', 'prefix', 'SpellSkillLevels', `^\\+${N} to Level of all Spell Skills$`,
    '+# to Level of all Spell Skills', WAND, ['skill-level', 'spell', 'caster'], fixed([[60, 3], [35, 2], [5, 1]]), 10),
  mod('staff_spell_levels', 'prefix', 'SpellSkillLevels', `^\\+${N} to Level of all Spell Skills$`,
    '+# to Level of all Spell Skills', STAFF, ['skill-level', 'spell', 'caster'], fixed([[78, 4], [55, 3], [33, 2], [5, 1]]), 10),
  ...(['Fire', 'Cold', 'Lightning', 'Chaos', 'Physical'] as const).flatMap((el) => {
    const lc = el.toLowerCase()
    const tags = ['skill-level', 'spell', 'caster', lc, ...(el === 'Fire' || el === 'Cold' || el === 'Lightning' ? ['elemental'] : [])]
    return [
      mod(`wand_${lc}_spell_levels`, 'prefix', `${el}SpellSkillLevels`, `^\\+${N} to Level of all ${el} Spell Skills$`,
        `+# to Level of all ${el} Spell Skills`, WAND, tags, ELEM_SPELL_LVL_WAND, el === 'Physical' ? 8 : 9),
      mod(`staff_${lc}_spell_levels`, 'prefix', `${el}SpellSkillLevels`, `^\\+${N} to Level of all ${el} Spell Skills$`,
        `+# to Level of all ${el} Spell Skills`, STAFF, tags, ELEM_SPELL_LVL_STAFF, el === 'Physical' ? 8 : 10),
    ]
  }),
  ...(['Fire', 'Cold', 'Lightning'] as const).flatMap((el) => {
    const lc = el.toLowerCase()
    const tags = ['caster', 'spell', 'elemental', lc]
    return [
      mod(`wand_extra_${lc}`, 'prefix', `DamageGainedAsExtra${el}`, `^Gain ${N}% of Damage as Extra ${el} Damage$`,
        `Gain #% of Damage as Extra ${el} Damage`, WAND, tags, EXTRA_ELE_WAND, 7),
      mod(`staff_extra_${lc}`, 'prefix', `DamageGainedAsExtra${el}`, `^Gain ${N}% of Damage as Extra ${el} Damage$`,
        `Gain #% of Damage as Extra ${el} Damage`, STAFF, tags, EXTRA_ELE_STAFF, 7),
    ]
  }),
  mod('wand_spell_damage', 'prefix', 'SpellDamage', `^${N}% (?:increased|more) Spell Damage$`,
    '#% increased Spell Damage', WAND, ['spell', 'caster'],
    [[80, 52, 57], [70, 47, 51], [60, 42, 46], [46, 37, 41], [33, 32, 36], [16, 27, 31], [8, 24, 26], [1, 20, 23]], 8),
  mod('staff_spell_damage', 'prefix', 'SpellDamage', `^${N}% (?:increased|more) Spell Damage$`,
    '#% increased Spell Damage', STAFF, ['spell', 'caster'],
    [[80, 88, 99], [70, 77, 87], [60, 67, 76], [46, 58, 66], [33, 51, 57], [16, 44, 50], [8, 38, 43], [1, 32, 37]], 8),
  mod('wand_spell_damage_mana', 'prefix', 'SpellDamageAndMana',
    `^${N}% (?:increased|more) Spell Damage(?:\\s*[,/]?\\s*)\\+?${N} to maximum Mana$`,
    '#% increased Spell Damage / +# to maximum Mana', WAND, ['spell', 'caster', 'mana'],
    [[80, 25, 28, 42, 45], [60, 22, 24, 38, 41], [46, 19, 21, 34, 37], [38, 16, 18, 29, 33],
      [23, 13, 15, 25, 28], [11, 11, 12, 21, 24], [2, 9, 10, 17, 20]], 6),
  mod('staff_spell_damage_mana', 'prefix', 'SpellDamageAndMana',
    `^${N}% (?:increased|more) Spell Damage(?:\\s*[,/]?\\s*)\\+?${N} to maximum Mana$`,
    '#% increased Spell Damage / +# to maximum Mana', STAFF, ['spell', 'caster', 'mana'],
    [[79, 35, 40, 83, 90], [63, 31, 34, 75, 82], [48, 26, 30, 67, 74], [38, 22, 25, 57, 66],
      [23, 19, 21, 49, 56], [11, 15, 18, 41, 48], [2, 11, 14, 34, 40]], 6),

  // =========================================================================
  // CASTER SUFFIXES (Wand / Staff)
  // =========================================================================
  mod('wand_cast_speed', 'suffix', 'IncreasedCastSpeed', `^${N}% increased Cast Speed$`,
    '#% increased Cast Speed', WAND, ['caster', 'spell', 'speed'],
    [[80, 28, 30], [70, 25, 27], [60, 22, 24], [45, 19, 21], [30, 16, 18], [15, 13, 15], [1, 9, 12]], 9),
  mod('staff_cast_speed', 'suffix', 'IncreasedCastSpeed', `^${N}% increased Cast Speed$`,
    '#% increased Cast Speed', STAFF, ['caster', 'spell', 'speed'],
    [[80, 43, 48], [70, 38, 42], [60, 34, 37], [45, 29, 33], [30, 24, 28], [15, 19, 23], [1, 14, 18]], 9),
  mod('wand_spell_crit', 'suffix', 'SpellCriticalStrikeChance', `^${N}% increased Critical Hit Chance for Spells$`,
    '#% increased Critical Hit Chance for Spells', WAND, ['caster', 'spell', 'crit'],
    [[76, 60, 73], [59, 54, 59], [41, 47, 53], [28, 40, 46], [21, 34, 39], [11, 27, 33]], 7),
  mod('staff_spell_crit', 'suffix', 'SpellCriticalStrikeChance', `^${N}% increased Critical Hit Chance for Spells$`,
    '#% increased Critical Hit Chance for Spells', STAFF, ['caster', 'spell', 'crit'],
    [[76, 90, 109], [59, 80, 89], [41, 70, 79], [28, 60, 69], [21, 50, 59], [11, 40, 49]], 7),
  mod('wand_spell_crit_damage', 'suffix', 'SpellCriticalStrikeMultiplier',
    `^(?:\\+)?${N}% (?:increased|to) Critical Spell Damage Bonus$`,
    '#% increased Critical Spell Damage Bonus', WAND, ['caster', 'spell', 'crit'],
    [[73, 35, 39], [59, 30, 34], [44, 25, 29], [30, 20, 24], [21, 15, 19], [8, 10, 14]], 6),
  mod('staff_spell_crit_damage', 'suffix', 'SpellCriticalStrikeMultiplier',
    `^(?:\\+)?${N}% (?:increased|to) Critical Spell Damage Bonus$`,
    '#% increased Critical Spell Damage Bonus', STAFF, ['caster', 'spell', 'crit'],
    [[73, 53, 59], [59, 45, 51], [44, 38, 44], [30, 30, 36], [21, 23, 29], [8, 15, 21]], 6),
  mod('caster_mana_regen_1h', 'suffix', 'ManaRegeneration', `^${N}% increased Mana Regeneration Rate$`,
    '#% increased Mana Regeneration Rate', ['Wand', 'Sceptre'], ['mana', 'caster'], MANA_REGEN_1H, 4),
  mod('caster_mana_regen_2h', 'suffix', 'ManaRegeneration', `^${N}% increased Mana Regeneration Rate$`,
    '#% increased Mana Regeneration Rate', STAFF, ['mana', 'caster'],
    [[79, 90, 104], [55, 75, 89], [42, 60, 74], [29, 45, 59], [18, 30, 44], [1, 15, 29]], 4),
  mod('caster_mana_regen_light_radius', 'suffix', 'ManaRegenerationAndLightRadius', `^${N}% increased Light Radius$`,
    '#% increased Mana Regeneration Rate / #% increased Light Radius', CASTER, ['mana', 'utility'],
    fixed([[30, 15], [15, 10], [8, 5]]), 1),
  mod('caster_spell_projectiles', 'suffix', 'SpellAdditionalProjectiles',
    `^${N}% chance for Spell Skills to fire 2 additional Projectiles$`,
    '#% chance for Spell Skills to fire 2 additional Projectiles', WAND_STAFF, ['spell', 'caster', 'projectile'],
    [[78, 16, 20], [45, 10, 15]], 7),
  mod('caster_curse_magnitude', 'suffix', 'CurseMagnitude', `^${N}% increased Curse Magnitudes$`,
    '#% increased Curse Magnitudes', WAND_STAFF, ['caster', 'utility'], [[75, 19, 25], [45, 13, 18]], 4),
  mod('caster_freeze_buildup', 'suffix', 'FreezeBuildup', `^${N}% increased Freeze Buildup$`,
    '#% increased Freeze Buildup', WAND_STAFF, ['caster', 'cold', 'elemental'],
    [[75, 71, 80], [60, 61, 70], [45, 51, 60], [30, 41, 50], [15, 31, 40]], 4),
  mod('caster_flammability', 'suffix', 'FlammabilityMagnitude', `^${N}% increased Flammability Magnitude$`,
    '#% increased Flammability Magnitude', WAND_STAFF, ['caster', 'fire', 'elemental'], AILMENT_100, 4),
  mod('caster_shock_chance', 'suffix', 'ShockChance', `^${N}% increased chance to Shock$`,
    '#% increased chance to Shock', WAND_STAFF, ['caster', 'lightning', 'elemental'], AILMENT_100, 4),
  mod('caster_infusions', 'suffix', 'MaximumElementalInfusions', `^\\+${N} to maximum number of Elemental Infusions$`,
    '+# to maximum number of Elemental Infusions', WAND_STAFF, ['caster', 'elemental'], fixed([[79, 2], [65, 1]]), 5),
  mod('caster_wither_magnitude', 'suffix', 'WitheredMagnitude', `^${N}% increased Withered Magnitude$`,
    '#% increased Withered Magnitude', WAND_STAFF, ['caster', 'chaos'], [[78, 31, 37], [50, 19, 29]], 4),
  mod('caster_exposure_effect', 'suffix', 'ExposureEffect', `^${N}% increased Exposure Effect$`,
    '#% increased Exposure Effect', WAND_STAFF, ['caster', 'elemental'], [[70, 41, 55], [40, 25, 40]], 4),
  mod('caster_decay', 'suffix', 'DecayInflicted', `^${N}% increased Decay inflicted$`,
    '#% increased Decay inflicted', WAND_STAFF, ['caster', 'chaos'], [[75, 41, 57], [45, 31, 37]], 3),

  // =========================================================================
  // SCEPTRE (minion / aura) PREFIXES
  // =========================================================================
  mod('sceptre_minion_levels', 'prefix', 'MinionSkillLevels', `^\\+${N} to Level of all Minion Skills$`,
    '+# to Level of all Minion Skills', SCEPTRE, ['skill-level', 'minion'], fixed([[78, 4], [55, 3], [25, 2], [2, 1]]), 10),
  mod('sceptre_spirit_pct', 'prefix', 'LocalIncreasedSpirit', `^${N}% increased Spirit$`,
    '#% increased Spirit', SCEPTRE, ['spirit'],
    [[82, 61, 65], [75, 56, 60], [60, 51, 55], [46, 45, 50], [33, 39, 44], [16, 33, 38], [8, 27, 32], [1, 20, 26]], 9),
  mod('sceptre_spirit_mana', 'prefix', 'LocalIncreasedSpiritAndMana',
    `^${N}% increased Spirit(?:\\s*[,/]?\\s*)\\+?${N} to maximum Mana$`,
    '#% increased Spirit / +# to maximum Mana', SCEPTRE, ['spirit', 'mana'],
    [[70, 35, 38, 42, 45], [58, 31, 34, 38, 41], [48, 27, 30, 34, 37], [36, 23, 26, 29, 33],
      [26, 19, 22, 25, 28], [11, 15, 18, 21, 24], [2, 10, 14, 17, 20]], 6),
  mod('sceptre_ally_damage', 'prefix', 'AlliesInPresenceDamage', `^Allies in your Presence deal ${N}% increased Damage$`,
    'Allies in your Presence deal #% increased Damage', SCEPTRE, ['minion'],
    [[82, 105, 119], [70, 90, 104], [60, 75, 89], [46, 65, 74], [33, 55, 64], [16, 45, 54], [8, 35, 44], [1, 25, 34]], 7),
  mod('sceptre_ally_flat_phys', 'prefix', 'AlliesInPresenceAddedPhysical',
    `^Allies in your Presence deal ${N} to ${N} (?:added|additional) Attack Physical Damage$`,
    'Allies in your Presence deal # to # added Attack Physical Damage', SCEPTRE, ['minion', 'physical', 'attack'],
    [[75, 12, 19, 22, 32], [65, 10, 15, 18, 26], [60, 7, 11, 14, 20], [54, 6, 10, 12, 17], [46, 5, 7, 9, 13],
      [33, 4, 6, 8, 11], [16, 2, 4, 5, 8], [8, 2, 3, 4, 6], [1, 1, 2, 3, 4]], 5),
  mod('sceptre_ally_flat_fire', 'prefix', 'AlliesInPresenceAddedFire',
    `^Allies in your Presence deal ${N} to ${N} (?:added|additional) Attack Fire Damage$`,
    'Allies in your Presence deal # to # added Attack Fire Damage', SCEPTRE, ['minion', 'fire', 'elemental', 'attack'],
    [[75, 25, 29, 39, 45], [65, 20, 24, 31, 38], [60, 17, 19, 27, 30], [54, 14, 16, 21, 26], [46, 12, 13, 18, 20],
      [33, 9, 11, 14, 17], [16, 6, 8, 10, 13], [8, 3, 5, 6, 9], [1, 1, 2, 3, 4]], 5),
  mod('sceptre_ally_flat_cold', 'prefix', 'AlliesInPresenceAddedCold',
    `^Allies in your Presence deal ${N} to ${N} (?:added|additional) Attack Cold Damage$`,
    'Allies in your Presence deal # to # added Attack Cold Damage', SCEPTRE, ['minion', 'cold', 'elemental', 'attack'],
    [[75, 21, 24, 32, 37], [65, 16, 20, 25, 31], [60, 14, 15, 22, 24], [54, 11, 13, 18, 21], [46, 9, 10, 15, 17],
      [33, 7, 8, 12, 14], [16, 5, 6, 9, 11], [8, 3, 4, 5, 8], [1, 1, 2, 3, 4]], 5),
  mod('sceptre_ally_flat_lightning', 'prefix', 'AlliesInPresenceAddedLightning',
    `^Allies in your Presence deal ${N} to ${N} (?:added|additional) Attack Lightning Damage$`,
    'Allies in your Presence deal # to # added Attack Lightning Damage', SCEPTRE, ['minion', 'lightning', 'elemental', 'attack'],
    [[75, 1, 4, 60, 71], [65, 1, 3, 48, 59], [60, 1, 2, 41, 47], [54, 1, 2, 33, 40], [46, 1, 1, 28, 32],
      [33, 1, 1, 23, 27], [16, 1, 1, 16, 22], [8, 1, 1, 10, 15], [1, 1, 1, 5, 7]], 5),

  // =========================================================================
  // SCEPTRE SUFFIXES
  // =========================================================================
  mod('sceptre_minion_life', 'suffix', 'MinionLife', `^Minions have ${N}% increased maximum Life$`,
    'Minions have #% increased maximum Life', SCEPTRE, ['minion', 'life'],
    [[80, 46, 50], [64, 41, 45], [48, 36, 40], [32, 31, 35], [16, 26, 30], [2, 21, 25]], 6),
  mod('sceptre_ally_life_regen', 'suffix', 'AlliesInPresenceLifeRegen',
    `^Allies in your Presence Regenerate ${D} Life per second$`,
    'Allies in your Presence Regenerate # Life per second', SCEPTRE, ['minion', 'life'],
    [[75, 29.1, 33], [68, 23.1, 29], [58, 18.1, 23], [47, 13.1, 18], [35, 9.1, 13], [26, 6.1, 9], [17, 4.1, 6],
      [11, 3.1, 4], [5, 2.1, 3], [1, 1, 2]], 3),
  mod('sceptre_ally_ele_res', 'suffix', 'AlliesInPresenceElementalResist',
    `^Allies in your Presence have \\+${N}% to all Elemental Resistances$`,
    'Allies in your Presence have +#% to all Elemental Resistances', SCEPTRE, ['minion', 'elemental'],
    [[80, 17, 18], [68, 15, 16], [54, 12, 14], [40, 9, 11], [26, 6, 8], [12, 3, 5]], 4),
  mod('sceptre_ally_crit', 'suffix', 'AlliesInPresenceCritChance',
    `^Allies in your Presence have ${N}% increased Critical Hit Chance$`,
    'Allies in your Presence have #% increased Critical Hit Chance', SCEPTRE, ['minion', 'crit'],
    [[76, 35, 38], [59, 30, 34], [41, 25, 29], [28, 20, 24], [21, 15, 19], [11, 10, 14]], 5),
  mod('sceptre_ally_crit_damage', 'suffix', 'AlliesInPresenceCritDamage',
    `^Allies in your Presence have \\+${N}% to Critical Damage Bonus$`,
    'Allies in your Presence have +#% to Critical Damage Bonus', SCEPTRE, ['minion', 'crit'],
    [[73, 35, 39], [59, 30, 34], [44, 25, 29], [30, 20, 24], [21, 15, 19], [8, 10, 14]], 5),
  mod('sceptre_ally_cast_speed', 'suffix', 'AlliesInPresenceCastSpeed',
    `^Allies in your Presence have ${N}% increased Cast Speed$`,
    'Allies in your Presence have #% increased Cast Speed', SCEPTRE, ['minion', 'speed'],
    [[56, 17, 20], [36, 13, 16], [21, 9, 12], [6, 5, 8]], 6),
  mod('sceptre_ally_attack_speed', 'suffix', 'AlliesInPresenceAttackSpeed',
    `^Allies in your Presence have ${N}% increased Attack Speed$`,
    'Allies in your Presence have #% increased Attack Speed', SCEPTRE, ['minion', 'speed'],
    [[55, 14, 16], [35, 11, 13], [20, 8, 10], [5, 5, 7]], 6),
  mod('sceptre_presence_aoe', 'suffix', 'PresenceAreaOfEffect', `^${N}% increased Presence Area of Effect$`,
    '#% increased Presence Area of Effect', SCEPTRE, ['utility', 'minion'],
    [[72, 66, 80], [56, 56, 65], [40, 46, 55], [23, 36, 45]], 3),
]
