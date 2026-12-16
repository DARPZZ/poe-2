import type { ItemClass, ModDef } from '../lib/types'
import { ARMOUR_MODS } from './mods-armour'
import { WEAPON_MODS } from './mods-weapons'

/** All known explicit mods. Same mod text may appear once per item-class family. */
export const MODS: ModDef[] = [...ARMOUR_MODS, ...WEAPON_MODS]

export function modsForClass(itemClass: ItemClass): ModDef[] {
  return MODS.filter((m) => m.itemClasses.includes(itemClass))
}
