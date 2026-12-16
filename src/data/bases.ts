import type { ItemClass } from '../lib/types'

/**
 * Path of Exile 2 (1.0) base types, sourced from poe2db.tw listings.
 * Defences: 'armour' | 'evasion' | 'energy_shield'.
 */
export interface BaseInfo {
  itemClass: ItemClass
  level?: number
  defences?: string[]
}

type Def = 'armour' | 'evasion' | 'energy_shield'
const AR: Def[] = ['armour']
const EV: Def[] = ['evasion']
const ES: Def[] = ['energy_shield']
const AR_EV: Def[] = ['armour', 'evasion']
const AR_ES: Def[] = ['armour', 'energy_shield']
const EV_ES: Def[] = ['evasion', 'energy_shield']
const HYB: Def[] = ['armour', 'evasion', 'energy_shield']

/** "Name:level" compact list -> entries. Level 0 / missing = no requirement listed. */
function add(
  out: Record<string, BaseInfo>,
  itemClass: ItemClass,
  list: string,
  defences?: Def[],
): void {
  for (const raw of list.split(',')) {
    const part = raw.trim()
    if (!part) continue
    const [name, lvl] = part.split(':')
    const level = lvl ? Number(lvl) : undefined
    const info: BaseInfo = { itemClass }
    if (level) info.level = level
    if (defences) info.defences = [...defences]
    out[name.trim()] = info
  }
}

function build(): Record<string, BaseInfo> {
  const b: Record<string, BaseInfo> = {}

  // ---- Body Armours ----
  add(b, 'Body Armour', 'Rusted Cuirass,Fur Plate:4,Iron Cuirass:11,Raider Plate:16,Maraketh Cuirass:20,Steel Plate:27,Full Plate:33,Vaal Cuirass:37,Juggernaut Plate:45,Chieftain Cuirass:50,Colosseum Plate:54,Champion Cuirass:58,Glorious Plate:61,Conqueror Plate:67,Abyssal Cuirass:73', AR)
  add(b, 'Body Armour', 'Leather Vest,Quilted Vest:4,Pathfinder Coat:11,Shrouded Vest:16,Rhoahide Coat:22,Studded Vest:26,Scout\'s Vest:33,Serpentscale Coat:36,Corsair Vest:45,Smuggler Coat:51,Strider Vest:54,Hardleather Coat:58,Exquisite Vest:61,Belted Coat:67,Adorned Coat:73', EV)
  add(b, 'Body Armour', 'Tattered Robe,Feathered Robe:5,Hexer\'s Robe:11,Bone Raiment:16,Silk Robe:22,Keth Raiment:28,Votive Raiment:33,Altar Robe:40,Elementalist Robe:45,Mystic Raiment:49,Imperial Robe:54,Scholar\'s Raiment:58,Havoc Raiment:61,Arcane Raiment:67,Enlightened Robe:73', ES)
  add(b, 'Body Armour', 'Chain Mail,Rogue Armour:11,Vagabond Armour:16,Cloaked Mail:26,Explorer Armour:33,Scale Mail:37,Knight Armour:45,Ancestral Mail:50,Lamellar Mail:54,Gladiator Armour:58,Heroic Armour:61,Tournament Mail:67,Overclad Armour:73', AR_EV)
  add(b, 'Body Armour', 'Pilgrim Vestments,Pelt Mantle:10,Mail Vestments:16,Shaman Mantle:28,Ironclad Vestments:33,Sacrificial Mantle:36,Cleric Vestments:45,Tideseer Mantle:51,Gilded Vestments:54,Venerated Mantle:57,Revered Vestments:61,Corvus Mantle:67,Zenith Vestments:73', AR_ES)
  add(b, 'Body Armour', 'Hermit Garb,Waxed Jacket:11,Marabout Garb:16,Wayfarer Jacket:28,Anchorite Garb:33,Scalper\'s Jacket:39,Scoundrel Jacket:45,Ascetic Garb:51,Clandestine Jacket:54,Monastic Garb:58,Reckoner Jacket:61,Umbral Garb:67,Assassin Garb:73', EV_ES)
  add(b, 'Body Armour', 'Golden Mantle:20', HYB)
  add(b, 'Body Armour', 'Grasping Mail')

  // ---- Helmets ----
  add(b, 'Helmet', 'Rusted Greathelm,Soldier Greathelm:12,Wrapped Greathelm:16,Spired Greathelm:27,Elite Greathelm:33,Warrior Greathelm:36,Commander Greathelm:45,Corroded Greathelm:45,Mercenary Greathelm:48,Homeguard Greathelm:51,Fierce Greathelm:51,Sentinel Greathelm:54,Elegant Greathelm:54,Goliath Greathelm:58,Noble Greathelm:59,Guardian Greathelm:61,Warmonger Greathelm:65,Masked Greathelm:70,Paragon Greathelm:75,Imperial Greathelm:80', AR)
  add(b, 'Helmet', 'Shabby Hood,Felt Cap:10,Lace Hood:16,Swathed Cap:26,Hunter Hood:33,Viper Cap:38,Corsair Cap:45,Rotted Hood:45,Wool Cap:48,Leatherbound Hood:50,Narrow Hood:51,Velvet Cap:54,Wrapped Cap:54,Covert Hood:57,Deerstalker Hood:59,Plumed Cap:61,Woven Cap:65,Desert Cap:70,Trapper Hood:75,Freebooter Cap:80', EV)
  add(b, 'Helmet', 'Twig Circlet,Wicker Tiara:10,Beaded Circlet:16,Chain Tiara:26,Feathered Tiara:33,Gold Circlet:40,Vermeil Circlet:45,Druidic Circlet:45,Avian Tiara:48,Jade Tiara:50,Desert Circlet:51,Noble Circlet:54,Sandsworn Tiara:54,Twilight Tiara:59,Jungle Tiara:59,Magus Tiara:61,Skycrown Tiara:65,Sorcerous Tiara:70,Kamasan Tiara:75,Ancestral Tiara:80', ES)
  add(b, 'Helmet', 'Brimmed Helm:5,Guarded Helm:11,Visored Helm:16,Cowled Helm:26,Shielded Helm:33,Closed Helm:45,Domed Helm:45,Engraved Helm:48,Soldier Helm:51,Decorated Helm:54,Cabalist Helm:54,Cassis Helm:59,Gallant Helm:61,Ancient Visor:65,Warded Helm:65,Cryptic Helm:70,Champion Helm:75,Gladiatorial Helm:80', AR_EV)
  add(b, 'Helmet', 'Iron Crown:5,Horned Crown:10,Cultist Crown:16,Martyr Crown:28,Heavy Crown:33,Mailed Crown:45,Spiritbone Crown:45,Forest Crown:48,Zealot Crown:51,Lavish Crown:54,Hallowed Crown:54,Inquisitor Crown:59,Archon Crown:61,Tenebrous Crown:65,Druidic Crown:65,Saintly Crown:70,Divine Crown:75,Cryptic Crown:80', AR_ES)
  add(b, 'Helmet', 'Hewn Mask:5,Face Mask:10,Hooded Mask:16,Veiled Mask:28,Tribal Mask:33,Oak Mask:45,Solid Mask:45,Bandit Mask:48,Skulking Mask:51,Shaded Mask:54,Pariah Mask:54,Avian Mask:59,Death Mask:61,Brigand Mask:65,Faridun Mask:70,Soaring Mask:75,Grinning Mask:80', EV_ES)
  add(b, 'Helmet', 'Grand Visage:65', HYB)

  // ---- Gloves ----
  add(b, 'Gloves', 'Stocky Mitts,Riveted Mitts:11,Tempered Mitts:16,Bolstered Mitts:27,Moulded Mitts:33,Detailed Mitts:45,Plated Mitts:45,Elegant Mitts:51,Titan Mitts:54,Ancient Mitts:54,Feathered Mitts:59,Destroyer Mitts:61,Knightly Mitts:65,Ornate Mitts:70,Vaal Mitts:75,Massive Mitts:80', AR)
  add(b, 'Gloves', 'Suede Bracers,Firm Bracers:11,Bound Bracers:16,Sectioned Bracers:28,Spined Bracers:33,Fine Bracers:45,Hunting Bracers:45,Swift Bracers:51,Hardened Bracers:54,Refined Bracers:54,Spiked Bracers:59,Engraved Bracers:61,Stalking Bracers:65,Grand Bracers:70,Barbed Bracers:75,Polished Bracers:80', EV)
  add(b, 'Gloves', 'Torn Gloves,Sombre Gloves:12,Stitched Gloves:16,Jewelled Gloves:26,Intricate Gloves:33,Pauascale Gloves:45,Ominous Gloves:45,Embellished Gloves:51,Embroidered Gloves:54,Baroque Gloves:54,Gold Gloves:59,Adorned Gloves:61,Grim Gloves:65,Opulent Gloves:70,Vaal Gloves:75,Sirenscale Gloves:80', ES)
  add(b, 'Gloves', 'Ringmail Gauntlets:6,Layered Gauntlets:16,Doubled Gauntlets:33,Plate Gauntlets:45,Ironmail Gauntlets:45,Captain Gauntlets:51,Burnished Gauntlets:54,Zealot Gauntlets:59,Ornate Gauntlets:61,Steelmail Gauntlets:65,Commander Gauntlets:70,Ancient Gauntlets:70,Cultist Gauntlets:75,Blacksteel Gauntlets:80', AR_EV)
  add(b, 'Gloves', 'Rope Cuffs:5,Aged Cuffs:16,Goldcast Cuffs:33,Kalguuran Cuffs:45,Braided Cuffs:45,Heirloom Cuffs:51,Righteous Cuffs:54,Ornate Cuffs:59,Signet Cuffs:61,Bound Cuffs:65,Tethering Bands:65,Ancient Cuffs:70,Gleaming Cuffs:75,Adherent Cuffs:80', AR_ES)
  add(b, 'Gloves', 'Gauze Wraps:4,Linen Wraps:16,Spiral Wraps:33,Buckled Wraps:45,Bandage Wraps:45,Cambric Wraps:51,Furtive Wraps:54,Adorned Wraps:59,Utility Wraps:61,War Wraps:65,Elegant Wraps:70,Vaal Wraps:75,Secured Wraps:80', EV_ES)
  add(b, 'Gloves', 'Grand Manchettes:65', HYB)
  add(b, 'Gloves', 'Golden Bracers:12')

  // ---- Boots ----
  add(b, 'Boots', 'Rough Greaves,Iron Greaves:11,Bronze Greaves:16,Trimmed Greaves:27,Stone Greaves:33,Reefsteel Greaves:45,Plated Greaves:45,Lionheart Greaves:51,Monument Greaves:54,Elegant Greaves:54,Carved Greaves:59,Totemic Greaves:61,Bulwark Greaves:65,Ornate Greaves:70,Vaal Greaves:75,Tasalian Greaves:80,Golden Greaves', AR)
  add(b, 'Boots', 'Rawhide Boots,Laced Boots:11,Embossed Boots:16,Studded Boots:28,Lizardscale Boots:33,Flared Boots:45,Bound Boots:45,Sleek Boots:51,Leatherplate Boots:54,Serpentscale Boots:59,Embroidered Boots:61,Cinched Boots:65,Cavalry Boots:70,Dragonscale Boots:75,Drakeskin Boots:80,Featherweight Boots', EV)
  add(b, 'Boots', 'Straw Sandals,Wrapped Sandals:11,Lattice Sandals:16,Silk Slippers:27,Feathered Sandals:33,Flax Sandals:45,Laced Sandals:45,Bangled Sandals:51,Studded Sandals:54,Elegant Slippers:54,Dunerunner Sandals:59,Elaborate Sandals:61,Bound Sandals:65,Luxurious Slippers:70,Sandsworn Sandals:75,Sekhema Sandals:80', ES)
  add(b, 'Boots', 'Mail Sabatons:6,Braced Sabatons:16,Stacked Sabatons:33,Covered Sabatons:45,Soldiering Sabatons:45,Goldwork Sabatons:51,Flexile Sabatons:54,Bastion Sabatons:59,Bold Sabatons:61,Veteran Sabatons:65,Noble Sabatons:70,Fortress Sabatons:75,Blacksteel Sabatons:80', AR_EV)
  add(b, 'Boots', 'Padded Leggings:5,Secured Leggings:16,Pelt Leggings:33,Weaver Leggings:45,Adherent Leggings:45,Bound Leggings:51,Gilt Leggings:54,Shamanistic Leggings:59,Pious Leggings:61,Ancient Leggings:65,Faithful Leggings:65,Apostle Leggings:70,Warlock Leggings:75,Cryptic Leggings:80', AR_ES)
  add(b, 'Boots', 'Frayed Shoes:5,Threaded Shoes:16,Hunting Shoes:33,Steelpoint Shoes:45,Wayfarer Shoes:45,Silverbuckled Shoes:51,Velour Shoes:54,Treerunner Shoes:59,Bladed Shoes:61,Wanderer Shoes:65,Charmed Shoes:70,Quickslip Shoes:75,Daggerfoot Shoes:80', EV_ES)
  add(b, 'Boots', 'Grand Cuisses:65', HYB)

  // ---- Shields / Bucklers / Foci / Quivers ----
  add(b, 'Shield', 'Leather Buckler,Wooden Buckler:5,Plated Buckler:11,Iron Buckler:16,Ridged Buckler:22,Spiked Buckler:26,Ringed Buckler:33,Edged Buckler:39,Laminate Buckler:45,Oak Buckler:45,Painted Buckler:48,Pearl Buckler:50,Coiled Buckler:51,Ornate Buckler:54,Spikeward Buckler:54,Array Buckler:59,Jingling Buckler:59,Aegis Buckler:61,Bladeguard Buckler:61,Gutspike Buckler:70,Ancient Buckler:75,Desert Buckler:80', EV)
  add(b, 'Shield', 'Splintered Tower Shield,Painted Tower Shield,Braced Tower Shield,Barricade Tower Shield,Effigial Tower Shield:21,Rampart Tower Shield,Heraldric Tower Shield,Stone Tower Shield,Crucible Tower Shield,Ancestor Tower Shield', AR)
  add(b, 'Shield', 'Hardwood Targe,Pelage Targe,Studded Targe,Crescent Targe,Chiseled Targe,Feathered Targe,Stratified Targe,Carved Targe,Polished Targe,Stone Targe', AR_EV)
  add(b, 'Shield', 'Blazon Crest Shield,Sigil Crest Shield,Emblem Crest Shield,Jingling Crest Shield,Sectarian Crest Shield,Omen Crest Shield,Wayward Crest Shield,Seer Crest Shield', AR_ES)
  add(b, 'Focus', 'Twig Focus,Woven Focus:6,Antler Focus:10,Engraved Focus:16,Tonal Focus:22,Crystal Focus:26,Voodoo Focus:33,Plumed Focus:36,Runed Focus:45,Wreath Focus:45,Staghorn Focus:48,Whorl Focus:51,Jingling Focus:51,Attuned Focus:54,Arrayed Focus:54,Radiant Focus:57,Cultist Focus:59,Oracular Focus:61,Hallowed Focus:61,Druidic Focus:65,Leyline Focus:70,Sacred Focus:75,Tasalian Focus:80', ES)
  add(b, 'Quiver', 'Broadhead Quiver,Fire Quiver:8,Sacral Quiver:16,Two-Point Quiver:24,Blunt Quiver:33,Toxic Quiver:39,Serrated Quiver:44,Primed Quiver:51,Penetrating Quiver:54,Volant Quiver:58,Visceral Quiver:61')

  // ---- Weapons ----
  add(b, 'Bow', 'Crude Bow,Shortbow:5,Warden Bow:11,Recurve Bow:16,Composite Bow:22,Dualstring Bow:28,Cultist Bow:33,Zealot Bow:39,Artillery Bow:45,Snakewood Shortbow:45,Protector Bow:48,Tribal Bow:50,Rider Bow:51,Double Limb Bow:54,Twin Bow:54,Greatbow:58,Adherent Bow:59,Heavy Bow:61,Militant Bow:62,Ironwood Shortbow:67,Heartwood Shortbow:67,Cavalry Bow:72,Warbow:75,Chieftain Bow:76,Guardian Bow:77,Warmonger Bow:77,Gemini Bow:78,Obliterator Bow:78,Fanatic Bow:79')
  add(b, 'Crossbow', 'Makeshift Crossbow,Tense Crossbow:5,Sturdy Crossbow:10,Varnished Crossbow:16,Dyad Crossbow:20,Alloy Crossbow:26,Bombard Crossbow:33,Construct Crossbow:38,Blackfire Crossbow:45,Taut Crossbow:45,Robust Crossbow:48,Piercing Crossbow:50,Painted Crossbow:51,Cumbrous Crossbow:54,Twin Crossbow:54,Dedalian Crossbow:57,Cannonade Crossbow:59,Esoteric Crossbow:61,Bleak Crossbow:62,Stout Crossbow:67,Flexed Crossbow:67,Engraved Crossbow:70,Intricate Crossbow:73,Desolate Crossbow:75,Infernal Crossbow:77,Gemini Crossbow:78,Elegant Crossbow:78,Siege Crossbow:79,Extravagant Crossbow:79,Trarthan Cannon:65,Conscripted Instrument:65')
  add(b, 'Wand', 'Withered Wand,Bone Wand:2,Attuned Wand:2,Siphoning Wand:11,Volatile Wand:16,Galvanic Wand:25,Acrid Wand:33,Offering Wand:38,Frigid Wand:45,Searing Wand:45,Torture Wand:49,Critical Wand:54,Primordial Wand:57,Dueling Wand:61,Twisted Wand:65,Runic Fork:65')
  add(b, 'Staff', 'Ashen Staff,Gelid Staff:2,Voltaic Staff:2,Druidic Staff:11,Pyrophyte Staff:16,Chiming Staff:25,Rending Staff:33,Reaping Staff:38,Icicle Staff:45,Roaring Staff:49,Paralysing Staff:54,Sanctified Staff:58,Dark Staff:61,Ravenous Staff:65,Perching Staff:65,Rotwood Oar:65,Reflecting Staff:70,Permafrost Staff:75')
  add(b, 'Sceptre', 'Rattling Sceptre,Stoic Sceptre:6,Lupine Sceptre:12,Omen Sceptre:16,Ochre Sceptre:21,Shrine Sceptre:26,Devouring Sceptre:33,Clasped Sceptre:36,Devotional Sceptre:45,Wrath Sceptre:49,Aromatic Sceptre:54,Chronal Sceptre:58,Hallowed Sceptre:61')
  add(b, 'Quarterstaff', 'Wrapped Quarterstaff,Long Quarterstaff:4,Gothic Quarterstaff:11,Crackling Quarterstaff:16,Crescent Quarterstaff:20,Steelpoint Quarterstaff:28,Slicing Quarterstaff:33,Barrier Quarterstaff:37,Hefty Quarterstaff:45,Reaching Quarterstaff:45,Barbarous Quarterstaff:48,Smooth Quarterstaff:49,Arcing Quarterstaff:51,Anima Quarterstaff:54,Waxing Quarterstaff:54,Graceful Quarterstaff:58,Bladed Quarterstaff:59,Aeonic Quarterstaff:61,Guardian Quarterstaff:62,Warding Quarterstaff:65,Sinister Quarterstaff:67,Lunar Quarterstaff:72,Skullcrusher Quarterstaff:75,Pious Quarterstaff:76,Striking Quarterstaff:77,Razor Quarterstaff:77,Bolting Quarterstaff:78,Dreaming Quarterstaff:78,Aegis Quarterstaff:79')
  add(b, 'Spear', 'Hardwood Spear,Ironhead Spear:5,Hunting Spear:10,Winged Spear:16,War Spear:21,Forked Spear:26,Barbed Spear:33,Broad Spear:40,Crossblade Spear:45,Steelhead Spear:45,Coursing Spear:48,Seaglass Spear:51,Swift Spear:51,Branched Spear:54,Bladed Spear:54,Striking Spear:58,Jagged Spear:59,Helix Spear:61,Massive Spear:62,Orichalcum Spear:67,Soaring Spear:70,Pronged Spear:72,Guardian Spear:75,Temple Spear:76,Stalking Spear:77,Spiked Spear:77,Flying Spear:78,Akoyan Spear:78,Grand Spear:79')
  add(b, 'One Hand Mace', 'Wooden Club,Smithing Hammer:4,Slim Mace:10,Spiked Club:16,Warpick:22,Plated Mace:26,Brigand Mace:33,Construct Hammer:36,Morning Star:45,Calescent Hammer:45,Kalguuran Forgehammer:47,Flared Mace:48,Jade Club:49,Battle Pick:51,Lumen Mace:54,Marching Mace:54,Execratus Hammer:57,Bandit Mace:59,Torment Club:61,Structured Hammer:62,Flanged Mace:67,Crown Mace:72,Molten Hammer:77,Marauding Mace:77,Strife Pick:78,Akoyan Club:78,Fortified Hammer:79')
  add(b, 'Two Hand Mace', 'Felled Greatclub,Oak Greathammer:4,Forge Maul:11,Studded Greatclub:16,Cultist Greathammer:22,Temple Maul:28,Leaden Greathammer:33,Crumbling Maul:38,Pointed Maul:45,Snakewood Greathammer:45,Blacksmith Maul:48,Totemic Greatclub:50,Zealot Greathammer:51,Greatmace:54,Solemn Maul:54,Precise Greathammer:58,Heavy Greathammer:59,Giant Maul:61,Disintegrating Maul:62,Anvil Maul:67,Aberrant Sledge:70,Sacred Maul:72,Ironwood Greathammer:77,Massive Greathammer:77,Fanatic Greathammer:78,Tawhoan Greatclub:78,Ruination Maul:79')

  // ---- Jewellery ----
  add(b, 'Ring', 'Iron Ring,Lazuli Ring,Ring,Ruby Ring:8,Sapphire Ring:12,Golden Hoop:12,Topaz Ring:16,Amethyst Ring:20,Emerald Ring:26,Pearl Ring:32,Prismatic Ring:35,Two-Stone Ring:35,Gold Ring:40,Abyssal Signet:40,Vitalic Ring:40,Mnemonic Ring:40,Kinetic Ring:40,Grasping Ring:40,Breach Ring:40,Refined Breach Ring:40,Unset Ring:44,Oneiric Ring:47,Biostatic Ring:52,Dusk Ring,Gloam Ring,Penumbra Ring,Tenebrous Ring')
  add(b, 'Amulet', 'Crimson Amulet,Azure Amulet,Amber Amulet:8,Jade Amulet:8,Lapis Amulet:8,Pearlescent Amulet:8,Lunar Amulet:14,Bloodstone Amulet:18,Stellar Amulet:25,Solar Amulet:30,Gold Amulet:35,Corona Amulet:40,Lament Amulet:42,Portent Amulet:42,Absent Amulet:50,Veridical Chain:52,Scarlet Pendant:60,Dusk Amulet,Gloam Amulet,Penumbra Amulet,Tenebrous Amulet,Twisted Amulet,Distorted Amulet')
  add(b, 'Belt', 'Rawhide Belt,Linen Belt,Golden Obi:12,Wide Belt:14,Long Belt:20,Plate Belt:25,Ornate Belt:31,Invoking Belt:32,Sinew Belt:32,Forking Belt:32,Mail Belt:40,Double Belt:44,Heavy Belt:50,Stalking Belt:50,Utility Belt:54,Loaded Belt:60,Fine Belt:61')

  // ---- Charms / Jewels / Flasks ----
  add(b, 'Charm', 'Ruby Charm:5,Sapphire Charm:5,Topaz Charm:5,Stone Charm:8,Silver Charm:10,Thawing Charm:12,Staunching Charm:18,Antidote Charm:24,Dousing Charm:32,Grounding Charm:32,Amethyst Charm:40,Cleansing Charm:40,Golden Charm:50')
  add(b, 'Jewel', 'Ruby,Emerald,Sapphire,Diamond,Time-Lost Ruby,Time-Lost Emerald,Time-Lost Sapphire,Time-Lost Diamond,Timeless Jewel')
  const sizes = ['Lesser', 'Medium', 'Greater', 'Grand', 'Giant', 'Colossal', 'Gargantuan', 'Transcendent', 'Ultimate']
  for (const s of sizes) {
    b[`${s} Life Flask`] = { itemClass: 'Flask' }
    b[`${s} Mana Flask`] = { itemClass: 'Flask' }
  }

  // ---- Endgame / Sanctum ----
  // Waystone base names carry their tier: "Waystone (Tier 15)".
  for (let t = 1; t <= 16; t++) b[`Waystone (Tier ${t})`] = { itemClass: 'Waystone' }
  add(b, 'Tablet', 'Precursor Tablet,Breach Precursor Tablet,Expedition Precursor Tablet,Delirium Precursor Tablet,Ritual Precursor Tablet,Overseer Precursor Tablet')
  add(b, 'Relic', 'Urn Relic,Amphora Relic,Vase Relic,Seal Relic,Coffer Relic,Tapestry Relic,Incense Relic')

  return b
}

export const BASE_TYPES: Record<string, { itemClass: ItemClass; level?: number; defences?: string[] }> = build()

const LOOKUP = new Map<string, ItemClass>(
  Object.entries(BASE_TYPES).map(([k, v]) => [k.toLowerCase(), v.itemClass]),
)

/** Prefix words that don't change the base (tiers, quality, rarity, rune variants). */
const NOISE_PREFIXES = new Set([
  'advanced', 'expert', 'superior', 'exceptional', 'runeforged', 'runemastered',
  'synthesised', 'corrupted', 'normal', 'magic', 'rare', 'unique', 'fractured', 'mirrored',
])

/** Last-word (noun) -> class. Base names in PoE end with the item noun. */
const NOUN: Record<string, ItemClass> = {
  // weapons
  bow: 'Bow', shortbow: 'Bow', greatbow: 'Bow', warbow: 'Bow', longbow: 'Bow',
  crossbow: 'Crossbow', cannon: 'Crossbow', instrument: 'Crossbow',
  quarterstaff: 'Quarterstaff',
  staff: 'Staff', oar: 'Staff',
  wand: 'Wand', fork: 'Wand',
  sceptre: 'Sceptre', scepter: 'Sceptre',
  spear: 'Spear',
  club: 'One Hand Mace', hammer: 'One Hand Mace', mace: 'One Hand Mace', star: 'One Hand Mace',
  pick: 'One Hand Mace', warpick: 'One Hand Mace', forgehammer: 'One Hand Mace',
  greatclub: 'Two Hand Mace', greathammer: 'Two Hand Mace', maul: 'Two Hand Mace',
  greatmace: 'Two Hand Mace', sledge: 'Two Hand Mace',
  claw: 'Claw', dagger: 'Dagger', flail: 'Flail',
  sword: 'One Hand Sword', greatsword: 'Two Hand Sword',
  axe: 'One Hand Axe', hatchet: 'One Hand Axe', greataxe: 'Two Hand Axe',
  // off-hands
  shield: 'Shield', buckler: 'Shield', targe: 'Shield',
  focus: 'Focus', quiver: 'Quiver',
  // jewellery
  ring: 'Ring', hoop: 'Ring', signet: 'Ring',
  amulet: 'Amulet', pendant: 'Amulet', talisman: 'Amulet', chain: 'Amulet',
  belt: 'Belt', sash: 'Belt', obi: 'Belt', vise: 'Belt', stygian: 'Belt',
  // gloves
  gloves: 'Gloves', gauntlets: 'Gloves', mitts: 'Gloves', bracers: 'Gloves', wraps: 'Gloves',
  cuffs: 'Gloves', bands: 'Gloves', manchettes: 'Gloves',
  // boots
  boots: 'Boots', greaves: 'Boots', shoes: 'Boots', sandals: 'Boots', slippers: 'Boots',
  sabatons: 'Boots', leggings: 'Boots', cuisses: 'Boots',
  // helmets
  helm: 'Helmet', helmet: 'Helmet', greathelm: 'Helmet', hood: 'Helmet', mask: 'Helmet',
  circlet: 'Helmet', crown: 'Helmet', cap: 'Helmet', tiara: 'Helmet', visor: 'Helmet',
  visage: 'Helmet', burgonet: 'Helmet', bascinet: 'Helmet', coif: 'Helmet',
  // body armour
  armour: 'Body Armour', armor: 'Body Armour', plate: 'Body Armour', robe: 'Body Armour',
  vest: 'Body Armour', coat: 'Body Armour', garb: 'Body Armour', mail: 'Body Armour',
  jacket: 'Body Armour', raiment: 'Body Armour', vestments: 'Body Armour', cuirass: 'Body Armour',
  brigandine: 'Body Armour', hauberk: 'Body Armour', tunic: 'Body Armour', mantle: 'Body Armour',
  regalia: 'Body Armour', doublet: 'Body Armour', chainmail: 'Body Armour',
  // misc
  flask: 'Flask', charm: 'Charm', jewel: 'Jewel',
  waystone: 'Waystone', tablet: 'Tablet', relic: 'Relic',
  ruby: 'Jewel', emerald: 'Jewel', sapphire: 'Jewel', diamond: 'Jewel',
}

/** Substring heuristics for OCR text where word boundaries are mangled. Order matters. */
const SUBSTRINGS: [string, ItemClass][] = [
  ['waystone', 'Waystone'], ['tablet', 'Tablet'], ['relic', 'Relic'],
  ['flask', 'Flask'], ['charm', 'Charm'], ['jewel', 'Jewel'], ['quiver', 'Quiver'],
  ['crossbow', 'Crossbow'], ['quarterstaff', 'Quarterstaff'], ['sceptre', 'Sceptre'],
  ['focus', 'Focus'], ['buckler', 'Shield'], ['targe', 'Shield'],
  ['greathelm', 'Helmet'], ['helm', 'Helmet'], ['circlet', 'Helmet'], ['tiara', 'Helmet'],
  ['crown', 'Helmet'], ['mask', 'Helmet'], ['hood', 'Helmet'],
  ['shield', 'Shield'],
  ['gloves', 'Gloves'], ['gauntlet', 'Gloves'], ['mitts', 'Gloves'], ['bracers', 'Gloves'],
  ['wraps', 'Gloves'], ['cuffs', 'Gloves'],
  ['boots', 'Boots'], ['greaves', 'Boots'], ['shoes', 'Boots'], ['sandals', 'Boots'],
  ['slippers', 'Boots'], ['sabatons', 'Boots'], ['leggings', 'Boots'],
  ['amulet', 'Amulet'], ['talisman', 'Amulet'], ['pendant', 'Amulet'],
  ['belt', 'Belt'], ['sash', 'Belt'], ['stygian', 'Belt'],
  ['ring', 'Ring'],
  ['wand', 'Wand'], ['staff', 'Staff'], ['spear', 'Spear'], ['bow', 'Bow'],
  ['greatclub', 'Two Hand Mace'], ['greathammer', 'Two Hand Mace'], ['maul', 'Two Hand Mace'],
  ['mace', 'One Hand Mace'], ['hammer', 'One Hand Mace'], ['club', 'One Hand Mace'],
  ['dagger', 'Dagger'], ['claw', 'Claw'], ['flail', 'Flail'],
  ['vestments', 'Body Armour'], ['raiment', 'Body Armour'], ['cuirass', 'Body Armour'],
  ['brigandine', 'Body Armour'], ['hauberk', 'Body Armour'], ['mantle', 'Body Armour'],
  ['armour', 'Body Armour'], ['plate', 'Body Armour'], ['robe', 'Body Armour'],
  ['vest', 'Body Armour'], ['coat', 'Body Armour'], ['garb', 'Body Armour'],
  ['mail', 'Body Armour'], ['jacket', 'Body Armour'], ['tunic', 'Body Armour'],
]

/** Collapse whitespace, drop junk characters, trim non-letters at the ends. */
function normalize(s: string): string {
  return s
    .replace(/[‘’`´]/g, "'")
    .replace(/[^A-Za-z0-9' \-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
}

function stripNoise(s: string): string {
  let words = s.split(' ')
  // strip "Superior"/"Expert"/... leading words (possibly several)
  while (words.length > 1 && NOISE_PREFIXES.has(words[0].toLowerCase())) words = words.slice(1)
  return words.join(' ')
}

/** Guess the item class from a base type name like "Expert Hunting Bow". */
export function classifyBase(baseType: string): ItemClass {
  if (!baseType) return 'Unknown'
  const norm = normalize(baseType)
  if (!norm) return 'Unknown'

  // 1. exact match
  const exact = LOOKUP.get(norm.toLowerCase())
  if (exact) return exact

  // 2. strip tier/quality/rarity prefixes and magic suffix ("... of the Whale")
  let stripped = stripNoise(norm).replace(/\s+of\s+(the\s+)?\S.*$/i, '')
  stripped = stripNoise(stripped)
  const hit = LOOKUP.get(stripped.toLowerCase())
  if (hit) return hit

  // 2b. magic items carry an affix name in front: try progressively shorter tails
  const words = stripped.split(' ')
  for (let i = 1; i < words.length; i++) {
    const tail = stripNoise(words.slice(i).join(' ')).toLowerCase()
    const t = LOOKUP.get(tail)
    if (t) return t
  }

  // 3. noun heuristics: scan words right-to-left
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i].toLowerCase().replace(/[^a-z]/g, '')
    const c = NOUN[w]
    if (c) {
      // "Two Hand Sword"/"Two Hand Axe" style hints
      if ((c === 'One Hand Sword' || c === 'One Hand Axe' || c === 'One Hand Mace') && /\b(two[- ]hand(ed)?|great)\b/i.test(stripped)) {
        return c.replace('One', 'Two') as ItemClass
      }
      return c
    }
  }

  // 4. substring fallback (OCR may glue words together)
  const lower = stripped.toLowerCase().replace(/[^a-z]/g, '')
  for (const [needle, cls] of SUBSTRINGS) {
    if (lower.includes(needle)) return cls
  }
  return 'Unknown'
}

/** In-game "Item Class:" header values (plural) -> ItemClass. */
const ITEM_CLASS_LINES: Record<string, ItemClass> = {
  'body armours': 'Body Armour', 'body armour': 'Body Armour',
  helmets: 'Helmet', helmet: 'Helmet',
  gloves: 'Gloves', boots: 'Boots',
  shields: 'Shield', shield: 'Shield', bucklers: 'Shield', buckler: 'Shield',
  foci: 'Focus', focus: 'Focus', quivers: 'Quiver', quiver: 'Quiver',
  amulets: 'Amulet', amulet: 'Amulet', talismans: 'Amulet',
  rings: 'Ring', ring: 'Ring', belts: 'Belt', belt: 'Belt',
  'one hand maces': 'One Hand Mace', 'one hand mace': 'One Hand Mace',
  'two hand maces': 'Two Hand Mace', 'two hand mace': 'Two Hand Mace',
  spears: 'Spear', spear: 'Spear',
  quarterstaves: 'Quarterstaff', quarterstaffs: 'Quarterstaff', quarterstaff: 'Quarterstaff', warstaves: 'Quarterstaff',
  bows: 'Bow', bow: 'Bow', crossbows: 'Crossbow', crossbow: 'Crossbow',
  wands: 'Wand', wand: 'Wand', staves: 'Staff', staffs: 'Staff', staff: 'Staff',
  sceptres: 'Sceptre', sceptre: 'Sceptre',
  claws: 'Claw', claw: 'Claw', daggers: 'Dagger', dagger: 'Dagger',
  'one hand swords': 'One Hand Sword', 'one hand sword': 'One Hand Sword',
  'two hand swords': 'Two Hand Sword', 'two hand sword': 'Two Hand Sword',
  'one hand axes': 'One Hand Axe', 'one hand axe': 'One Hand Axe',
  'two hand axes': 'Two Hand Axe', 'two hand axe': 'Two Hand Axe',
  flails: 'Flail', flail: 'Flail',
  jewels: 'Jewel', jewel: 'Jewel', 'abyss jewels': 'Jewel',
  charms: 'Charm', charm: 'Charm',
  'life flasks': 'Flask', 'mana flasks': 'Flask', flasks: 'Flask', flask: 'Flask',
  waystones: 'Waystone', waystone: 'Waystone', maps: 'Waystone',
  tablet: 'Tablet', tablets: 'Tablet', 'precursor tablet': 'Tablet', 'precursor tablets': 'Tablet',
  relics: 'Relic', relic: 'Relic',
}

/** Map "Item Class: Two Hand Maces" (or just "Two Hand Maces") to an ItemClass. */
export function classFromItemClassLine(line: string): ItemClass | undefined {
  if (!line) return undefined
  let s = line.replace(/^\s*item\s*class\s*[:;]?\s*/i, '')
  s = normalize(s).toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ')
  if (!s) return undefined
  const direct = ITEM_CLASS_LINES[s]
  if (direct) return direct
  // tolerate OCR glue like "twohandmaces"
  const squashed = s.replace(/\s/g, '')
  for (const [k, v] of Object.entries(ITEM_CLASS_LINES)) {
    if (k.replace(/\s/g, '') === squashed) return v
  }
  return undefined
}
