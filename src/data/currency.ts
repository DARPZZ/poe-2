import type { CurrencyDef } from '../lib/types'

/*
 * PoE 2 crafting currency reference, targeting patch 1.0 (released 2026-12-11,
 * "Conquerors of Wraeclast" league). Researched 2026-12-16.
 *
 * What I could verify for 1.0:
 *  - The core orb set is unchanged: Transmutation/Augmentation/Regal/Exalted/Chaos (each with
 *    Greater and Perfect tiers that set a minimum modifier level), Alchemy, Annulment, Divine,
 *    Vaal, Fracturing, Chance, Artificer's, Hinekora's Lock and Mirror are all still listed on poe2db.
 *  - Fracturing Orb now needs a Rare with at least 4 *Fracturable* modifiers, and Desecrated
 *    modifiers cannot be fractured.
 *  - The item quality hard cap is now 50% (was 40%). This counts quality on the item itself.
 *  - Essence of the Breach now applies +20% maximum Quality as a Fractured modifier.
 *  - Chilling/Blazing/Crackling/Void Fluxes now convert only one random resistance modifier.
 *  - Omen of Sinistral/Dextral Crystallisation descriptions now say they also work with Alloys.
 *  - Abyss desecration (Gnawed/Preserved/Ancient bones and the Necromancy/Light/Abyssal Echoes
 *    Omens) is still in the game. Abyssal (Amanamu) Omens are now a chance drop, no longer guaranteed.
 *  - Omens of Chaotic Rarity/Quantity/Monsters/Effectiveness (waystone omens) can no longer be obtained.
 *  - Corruption: Bleed-chance outcomes were removed from Mace corruption and Desecration pools.
 *    Fixed a bug where Vaal-corrupting an item could reroll unscalable stat values.
 *  - The Reforging Bench was renamed the Forgemaster's Bench. The 1.0 league adds Forgemark and
 *    Bloodmark "fractured reforging": marked mods are replaced with random Fractured mods.
 *    Material names (Crimson Iron, Bloodvials, etc.) come from pre-launch guides and are NOT confirmed.
 *  - Soul Core of Vizoma was added. Several Rune values changed, and Vision Runes can no longer be obtained.
 *
 * Prices: approxExalts are ROUGH guides only. I could not reach a 1.0 league poe.ninja snapshot.
 * Values come from late-0.x league ratios, which varied wildly (1 Divine was about 65-700 Exalted
 * depending on league and week). Always check poe.ninja / poe2scout in-game.
 *
 * Sources:
 *  - https://www.poe-vault.com/poe2/news/path-of-exile-2-1-0-patch-notes-the-biggest-changes
 *  - https://www.poe-vault.com/poe2/guides/1-0-launch-overview
 *  - https://poe2db.tw/us/Stackable_Currency
 *  - https://poe2db.tw/us/Omen
 *  - https://maxroll.gg/poe2/resources/reforging-bench-guide
 *  - https://conquestcapped.com/guides/path-of-exile-2/fractured-reforging/ (pre-launch, unconfirmed)
 *  - https://timesaver.gg/blog/poe2-divine-orb-price-guide (0.x price ratios)
 */

export const CURRENCY_PATCH_NOTES: string[] = [
  'Fracturing Orb now needs a Rare with at least 4 fracturable modifiers. Desecrated mods can never be fractured.',
  'Item quality hard cap raised to 50% (from 40%) for quality on the item itself.',
  'Essence of the Breach now adds +20% maximum Quality as a Fractured modifier.',
  'Elemental/Void Fluxes now convert only one random resistance modifier each.',
  'New league crafting: Forgemark/Bloodmark fractured reforging replaces marked mods with random Fractured mods.',
  'The Reforging Bench is now called the Forgemaster\'s Bench.',
  'Abyssal (Amanamu) Omens now only have a chance to drop. Chaotic waystone Omens can no longer be obtained.',
  'Bleed-chance outcomes removed from Mace corruption and Desecration pools. Corrupting no longer rerolls unscalable stats.',
  'Many reworked Uniques can be updated to 1.0 values with a Divine Orb.',
]

export const CURRENCY: CurrencyDef[] = [
  // ---- Identify ----
  {
    id: 'scroll-of-wisdom', name: 'Scroll of Wisdom',
    effect: 'Identifies an item.',
    appliesTo: ['Magic', 'Rare', 'Unique'], approxExalts: 0.01, role: 'identify',
    notes: 'Almost free. Some crafts start from unidentified bases (e.g. the reforge bench returns unid items).',
  },

  // ---- Normal -> Magic ----
  {
    id: 'orb-of-transmutation', name: 'Orb of Transmutation',
    effect: 'Upgrades a Normal item to Magic with one modifier.',
    appliesTo: ['Normal'], approxExalts: 0.02, role: 'upgrade',
    notes: 'First step of most crafts on a clean high-ilvl base.',
  },
  {
    id: 'greater-orb-of-transmutation', name: 'Greater Orb of Transmutation',
    effect: 'Upgrades a Normal item to Magic with one modifier of a higher minimum modifier level.',
    appliesTo: ['Normal'], approxExalts: 0.5, role: 'upgrade',
    notes: 'Cuts out low tiers. Only worth it on ilvl 75+ bases.',
  },
  {
    id: 'perfect-orb-of-transmutation', name: 'Perfect Orb of Transmutation',
    effect: 'Upgrades a Normal item to Magic with one modifier from the top tiers only.',
    appliesTo: ['Normal'], approxExalts: 5, role: 'upgrade',
    notes: 'High minimum modifier level (poe2db lists 70). Use on ilvl 81+ bases.',
  },
  {
    id: 'orb-of-augmentation', name: 'Orb of Augmentation',
    effect: 'Adds a random modifier to a Magic item with one modifier.',
    appliesTo: ['Magic'], approxExalts: 0.03, role: 'add-mod',
    notes: 'Use after Transmutation to fill the second affix before Regal.',
  },
  {
    id: 'greater-orb-of-augmentation', name: 'Greater Orb of Augmentation',
    effect: 'Adds a random modifier of a higher minimum modifier level to a Magic item.',
    appliesTo: ['Magic'], approxExalts: 0.5, role: 'add-mod',
  },
  {
    id: 'perfect-orb-of-augmentation', name: 'Perfect Orb of Augmentation',
    effect: 'Adds a top-tier random modifier to a Magic item.',
    appliesTo: ['Magic'], approxExalts: 5, role: 'add-mod',
  },

  // ---- Magic -> Rare ----
  {
    id: 'regal-orb', name: 'Regal Orb',
    effect: 'Upgrades a Magic item to Rare, adding one modifier.',
    appliesTo: ['Magic'], approxExalts: 0.5, role: 'upgrade',
    notes: 'Pair with Omen of Sinistral/Dextral Coronation to pick prefix or suffix.',
  },
  {
    id: 'greater-regal-orb', name: 'Greater Regal Orb',
    effect: 'Upgrades a Magic item to Rare, adding a modifier of a higher minimum level.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
  },
  {
    id: 'perfect-regal-orb', name: 'Perfect Regal Orb',
    effect: 'Upgrades a Magic item to Rare, adding a high-tier modifier.',
    appliesTo: ['Magic'], approxExalts: 15, role: 'upgrade',
  },
  {
    id: 'orb-of-alchemy', name: 'Orb of Alchemy',
    effect: 'Upgrades a Normal or Magic item to Rare with four random modifiers.',
    appliesTo: ['Normal', 'Magic'], approxExalts: 0.3, role: 'upgrade',
    notes: 'Cheap way to get a rare to Exalt/Chaos. Omen of Sinistral/Dextral Alchemy gives maximum prefixes/suffixes.',
  },

  // ---- Rare: add / reroll ----
  {
    id: 'exalted-orb', name: 'Exalted Orb',
    effect: 'Adds a random modifier to a Rare item.',
    appliesTo: ['Rare'], approxExalts: 1, role: 'add-mod',
    notes: 'The price baseline. Pair with Omen of Sinistral/Dextral Exaltation to force prefix/suffix.',
  },
  {
    id: 'greater-exalted-orb', name: 'Greater Exalted Orb',
    effect: 'Adds a random modifier with a raised minimum modifier level (35 per poe2db) to a Rare item.',
    appliesTo: ['Rare'], approxExalts: 5, role: 'add-mod',
    notes: 'Worth it for the last open slot on a good item. Works with the same Omens as Exalted Orb.',
  },
  {
    id: 'perfect-exalted-orb', name: 'Perfect Exalted Orb',
    effect: 'Adds a random high-level modifier (min modifier level 50 per poe2db) to a Rare item.',
    appliesTo: ['Rare'], approxExalts: 60, role: 'add-mod',
    notes: 'Best used with a directional Omen on an item worth several Divines.',
  },
  {
    id: 'chaos-orb', name: 'Chaos Orb',
    effect: 'Removes a random modifier from a Rare item and adds a new random one.',
    appliesTo: ['Rare'], approxExalts: 8, role: 'reroll',
    notes: 'A single-mod swap, not a full reroll in PoE 2. Omen of Whittling targets the lowest-level mod. Erasure Omens target prefix/suffix.',
  },
  {
    id: 'greater-chaos-orb', name: 'Greater Chaos Orb',
    effect: 'Chaos Orb whose added modifier has a raised minimum modifier level.',
    appliesTo: ['Rare'], approxExalts: 15, role: 'reroll',
  },
  {
    id: 'perfect-chaos-orb', name: 'Perfect Chaos Orb',
    effect: 'Chaos Orb whose added modifier has a high minimum modifier level.',
    appliesTo: ['Rare'], approxExalts: 50, role: 'reroll',
  },

  // ---- Remove / lock / values ----
  {
    id: 'orb-of-annulment', name: 'Orb of Annulment',
    effect: 'Removes a random modifier from an item.',
    appliesTo: ['Magic', 'Rare'], approxExalts: 15, role: 'remove-mod',
    notes: 'Pair with Omen of Sinistral/Dextral Annulment to limit it to prefixes or suffixes. Omen of Light removes only Desecrated mods.',
  },
  {
    id: 'fracturing-orb', name: 'Fracturing Orb',
    effect: 'Fractures (permanently locks) one random modifier on a Rare item.',
    appliesTo: ['Rare'], approxExalts: 40, role: 'special',
    notes: '1.0: needs at least 4 fracturable modifiers, and Desecrated mods cannot be fractured. Best on 4-mod items where most mods are good.',
  },
  {
    id: 'divine-orb', name: 'Divine Orb',
    effect: 'Rerolls the numeric values of an item\'s modifiers within their tiers.',
    appliesTo: ['Magic', 'Rare', 'Unique'], approxExalts: 150, role: 'special',
    notes: 'Use as a finisher on mods that rolled low. In 1.0 it also updates many reworked Uniques. Omen of the Blessed affects implicits only.',
  },
  {
    id: 'vaal-orb', name: 'Vaal Orb',
    effect: 'Corrupts an item with an unpredictable outcome.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 1, role: 'corrupt',
    notes: 'Outcomes: no change, a corruption implicit/enchant, adding or changing a socket, or rerolling the item (can brick it). Corrupted items cannot be modified further. Omen of Corruption guarantees a change. 1.0 removed bleed-chance outcomes on Maces.',
  },
  {
    id: 'orb-of-chance', name: 'Orb of Chance',
    effect: 'Turns a Normal item into a Unique or destroys it.',
    appliesTo: ['Normal'], approxExalts: 0.5, role: 'special',
    notes: 'Use only on bases of a valuable unique. Omen of Chance prevents destruction.',
  },
  {
    id: 'hinekoras-lock', name: "Hinekora's Lock",
    effect: 'Lets you preview the result of the next currency used on the item.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 2000, role: 'special',
    notes: 'Very rare. Removed when the item is modified. Only for mirror-tier crafts. Price is a guess.',
  },
  {
    id: 'mirror-of-kalandra', name: 'Mirror of Kalandra',
    effect: 'Creates a mirrored copy of an item. Neither copy can be modified.',
    appliesTo: ['Magic', 'Rare', 'Unique'], approxExalts: 50000, role: 'special',
    notes: 'Price is a guess and very volatile. Only for near-perfect items, usually through a mirror service.',
  },

  // ---- Sockets ----
  {
    id: 'artificers-orb', name: "Artificer's Orb",
    effect: 'Adds a rune/augment socket to a martial weapon, wand, staff or armour piece.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 2, role: 'socket',
    notes: 'Socket before corrupting. Socketables can be overwritten by socketing another. Artificer\'s Shards combine into orbs.',
  },

  // ---- Quality ----
  {
    id: 'blacksmiths-whetstone', name: "Blacksmith's Whetstone",
    effect: 'Adds quality to a martial weapon.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 0.05, role: 'quality',
    notes: 'Quality boosts physical damage. The 1.0 hard cap is 50% for quality on the item itself.',
  },
  {
    id: 'armourers-scrap', name: "Armourer's Scrap",
    effect: 'Adds quality to an armour item.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 0.03, role: 'quality',
    notes: 'Quality boosts base defences. Always apply before selling.',
  },
  {
    id: 'arcanists-etcher', name: "Arcanist's Etcher",
    effect: 'Adds quality to a wand, staff or sceptre.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 0.2, role: 'quality',
  },
  {
    id: 'glassblowers-bauble', name: "Glassblower's Bauble",
    effect: 'Adds quality to a flask.',
    appliesTo: ['Normal', 'Magic', 'Rare'], approxExalts: 0.1, role: 'quality',
  },

  // ---- Omens (used from inventory, they modify the next matching currency) ----
  {
    id: 'omen-of-sinistral-exaltation', name: 'Omen of Sinistral Exaltation',
    effect: 'Your next Exalted Orb adds only a prefix.',
    appliesTo: ['Rare'], approxExalts: 10, role: 'add-mod',
    notes: 'Works with Greater/Perfect Exalted Orbs. Use when suffixes are full or the prefix pool is better.',
  },
  {
    id: 'omen-of-dextral-exaltation', name: 'Omen of Dextral Exaltation',
    effect: 'Your next Exalted Orb adds only a suffix.',
    appliesTo: ['Rare'], approxExalts: 10, role: 'add-mod',
    notes: 'Works with Greater/Perfect Exalted Orbs. Common for fishing resist/attack-speed/crit suffixes.',
  },
  {
    id: 'omen-of-greater-exaltation', name: 'Omen of Greater Exaltation',
    effect: 'Your next Exalted Orb adds two random modifiers.',
    appliesTo: ['Rare'], approxExalts: 20, role: 'add-mod',
    notes: 'Needs two open slots. Fills an item fast. Cheap way to fill a low-value item; on a valuable item it doubles the filler risk.',
  },
  {
    id: 'omen-of-whittling', name: 'Omen of Whittling',
    effect: 'Your next Chaos Orb removes the lowest modifier-level modifier.',
    appliesTo: ['Rare'], approxExalts: 30, role: 'reroll',
    notes: 'Best way to replace a filler mod while keeping the good ones. Hover the item to preview the target.',
  },
  {
    id: 'omen-of-sinistral-erasure', name: 'Omen of Sinistral Erasure',
    effect: 'Your next Chaos Orb removes only a prefix.',
    appliesTo: ['Rare'], approxExalts: 5, role: 'reroll',
  },
  {
    id: 'omen-of-dextral-erasure', name: 'Omen of Dextral Erasure',
    effect: 'Your next Chaos Orb removes only a suffix.',
    appliesTo: ['Rare'], approxExalts: 5, role: 'reroll',
  },
  {
    id: 'omen-of-sinistral-annulment', name: 'Omen of Sinistral Annulment',
    effect: 'Your next Orb of Annulment removes only a prefix.',
    appliesTo: ['Magic', 'Rare'], approxExalts: 10, role: 'remove-mod',
    notes: 'Use when there is exactly one bad prefix. Follow with Sinistral Exaltation.',
  },
  {
    id: 'omen-of-dextral-annulment', name: 'Omen of Dextral Annulment',
    effect: 'Your next Orb of Annulment removes only a suffix.',
    appliesTo: ['Magic', 'Rare'], approxExalts: 10, role: 'remove-mod',
    notes: 'Use when there is exactly one bad suffix. Follow with Dextral Exaltation.',
  },
  {
    id: 'omen-of-sinistral-coronation', name: 'Omen of Sinistral Coronation',
    effect: 'Your next Regal Orb adds only a prefix.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
  },
  {
    id: 'omen-of-dextral-coronation', name: 'Omen of Dextral Coronation',
    effect: 'Your next Regal Orb adds only a suffix.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
  },
  {
    id: 'omen-of-corruption', name: 'Omen of Corruption',
    effect: 'Your next Vaal Orb always changes the item.',
    appliesTo: ['Normal', 'Magic', 'Rare', 'Unique'], approxExalts: 30, role: 'corrupt',
    notes: 'Removes the "no change" outcome. It does not remove the brick risk.',
  },

  // ---- Essences ----
  // One entry per essence type. The id is the normal-tier item ("Essence of X"), so the price
  // updater maps it by name automatically. Lesser/Greater tiers ("lesser-essence-of-x",
  // "greater-essence-of-x") exist in the price feed too; they only change the guaranteed tier.
  // Lesser/normal/Greater: Magic -> Rare with the guaranteed mod. Perfect: see 'perfect-essence'.
  // The exact mod per item class is from 0.x data (poe2db) and was not re-verified for 1.0.
  {
    id: 'essence-of-the-body', name: 'Essence of the Body',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +# to maximum Life.',
    appliesTo: ['Magic'], approxExalts: 3, role: 'upgrade',
    notes: 'Armour, belts and jewellery. Lesser/normal/Greater set the Life tier; Greater on ilvl 75+ bases. The go-to start for life gear.',
  },
  {
    id: 'essence-of-the-mind', name: 'Essence of the Mind',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +# to maximum Mana.',
    appliesTo: ['Magic'], approxExalts: 0.5, role: 'upgrade',
    notes: 'Jewellery, helmets/gloves/boots and caster off-hands. Cheap. Useful for caster/ES items.',
  },
  {
    id: 'essence-of-enhancement', name: 'Essence of Enhancement',
    effect: 'Upgrades a Magic item to Rare with a guaranteed % increased Armour/Evasion/Energy Shield (matching the base).',
    appliesTo: ['Magic'], approxExalts: 1.5, role: 'upgrade',
    notes: 'Armour pieces only. The defence type follows the base (e.g. Evasion/ES on a hybrid base).',
  },
  {
    id: 'essence-of-abrasion', name: 'Essence of Abrasion',
    effect: 'Upgrades a Magic item to Rare with guaranteed added Physical Damage.',
    appliesTo: ['Magic'], approxExalts: 10, role: 'upgrade',
    notes: 'Martial weapons (local "Adds # to # Physical Damage"); also rings/gloves/quivers per 0.x data. The standard start for physical weapons.',
  },
  {
    id: 'essence-of-flames', name: 'Essence of Flames',
    effect: 'Upgrades a Magic item to Rare with guaranteed added Fire Damage.',
    appliesTo: ['Magic'], approxExalts: 1, role: 'upgrade',
    notes: 'Weapons, rings, gloves and quivers. For Fire Resistance use Essence of Insulation.',
  },
  {
    id: 'essence-of-ice', name: 'Essence of Ice',
    effect: 'Upgrades a Magic item to Rare with guaranteed added Cold Damage.',
    appliesTo: ['Magic'], approxExalts: 1, role: 'upgrade',
    notes: 'Weapons, rings, gloves and quivers. For Cold Resistance use Essence of Thawing.',
  },
  {
    id: 'essence-of-electricity', name: 'Essence of Electricity',
    effect: 'Upgrades a Magic item to Rare with guaranteed added Lightning Damage.',
    appliesTo: ['Magic'], approxExalts: 1, role: 'upgrade',
    notes: 'Weapons, rings, gloves and quivers. For Lightning Resistance use Essence of Grounding.',
  },
  {
    id: 'essence-of-insulation', name: 'Essence of Insulation',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +#% to Fire Resistance.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
    notes: 'Armour, belts and jewellery.',
  },
  {
    id: 'essence-of-thawing', name: 'Essence of Thawing',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +#% to Cold Resistance.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
    notes: 'Armour, belts and jewellery.',
  },
  {
    id: 'essence-of-grounding', name: 'Essence of Grounding',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +#% to Lightning Resistance.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
    notes: 'Armour, belts and jewellery.',
  },
  {
    id: 'essence-of-ruin', name: 'Essence of Ruin',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +#% to Chaos Resistance.',
    appliesTo: ['Magic'], approxExalts: 3, role: 'upgrade',
    notes: 'Armour, belts and jewellery.',
  },
  {
    id: 'essence-of-haste', name: 'Essence of Haste',
    effect: 'Upgrades a Magic item to Rare with guaranteed % increased Attack Speed.',
    appliesTo: ['Magic'], approxExalts: 5, role: 'upgrade',
    notes: 'Martial weapons, gloves and quivers.',
  },
  {
    id: 'essence-of-alacrity', name: 'Essence of Alacrity',
    effect: 'Upgrades a Magic item to Rare with guaranteed % increased Cast Speed.',
    appliesTo: ['Magic'], approxExalts: 1, role: 'upgrade',
    notes: 'Caster weapons, foci and jewellery. Class list not re-verified for 1.0.',
  },
  {
    id: 'essence-of-sorcery', name: 'Essence of Sorcery',
    effect: 'Upgrades a Magic item to Rare with guaranteed % increased Spell Damage.',
    appliesTo: ['Magic'], approxExalts: 1.5, role: 'upgrade',
    notes: 'Wands, staves and foci. Some sources list a different caster mod on some classes; check the in-game tooltip.',
  },
  {
    id: 'essence-of-seeking', name: 'Essence of Seeking',
    effect: 'Upgrades a Magic item to Rare with guaranteed % increased Critical Hit Chance.',
    appliesTo: ['Magic'], approxExalts: 1.5, role: 'upgrade',
    notes: 'Weapons, helmets and jewellery (spell crit on caster weapons).',
  },
  {
    id: 'essence-of-battle', name: 'Essence of Battle',
    effect: 'Upgrades a Magic item to Rare with a guaranteed +# to Accuracy Rating.',
    appliesTo: ['Magic'], approxExalts: 0.7, role: 'upgrade',
    notes: 'Weapons, gloves, helmets, quivers and jewellery. Mod assumed from 0.x data (accuracy); not re-verified for 1.0.',
  },
  {
    id: 'essence-of-the-infinite', name: 'Essence of the Infinite',
    effect: 'Upgrades a Magic item to Rare with a guaranteed Attribute modifier.',
    appliesTo: ['Magic'], approxExalts: 2, role: 'upgrade',
    notes: 'Strength/Dexterity/Intelligence (or all Attributes on jewellery). Exact per-class roll not re-verified for 1.0.',
  },
  {
    id: 'essence-of-command', name: 'Essence of Command',
    effect: 'Upgrades a Magic item to Rare with a guaranteed "Allies in your Presence" (minion) modifier.',
    appliesTo: ['Magic'], approxExalts: 3, role: 'upgrade',
    notes: 'Sceptres. Assumed to be Allies in your Presence deal increased Damage; not re-verified for 1.0.',
  },
  {
    id: 'essence-of-opulence', name: 'Essence of Opulence',
    effect: 'Upgrades a Magic item to Rare with guaranteed % increased Rarity of Items found.',
    appliesTo: ['Magic'], approxExalts: 10, role: 'upgrade',
    notes: 'Helmets, gloves, boots and jewellery. Magic-find gear only.',
  },
  // Special (corrupted/league) essences: rarer, their mods are unusual. Effects are approximate.
  {
    id: 'essence-of-the-abyss', name: 'Essence of the Abyss',
    effect: 'Special essence: adds an Abyssal mark modifier tied to Desecration.',
    appliesTo: ['Rare'], approxExalts: 6, role: 'special',
    notes: 'Effect wording not re-verified for 1.0. Not used by the advisor.',
  },
  {
    id: 'essence-of-delirium', name: 'Essence of Delirium',
    effect: 'Special essence: removes a modifier from a Rare and adds a unique Delirium essence modifier.',
    appliesTo: ['Rare'], approxExalts: 6, role: 'reroll',
    notes: 'Corrupted-essence family (Delirium/Horror/Hysteria/Insanity). Exact mods per class not verified. Not used by the advisor.',
  },
  {
    id: 'essence-of-horror', name: 'Essence of Horror',
    effect: 'Special essence: removes a modifier from a Rare and adds a unique Horror essence modifier.',
    appliesTo: ['Rare'], approxExalts: 50, role: 'reroll',
    notes: 'Exact mods per class not verified. Not used by the advisor.',
  },
  {
    id: 'essence-of-hysteria', name: 'Essence of Hysteria',
    effect: 'Special essence: removes a modifier from a Rare and adds a unique Hysteria essence modifier.',
    appliesTo: ['Rare'], approxExalts: 190, role: 'reroll',
    notes: 'Exact mods per class not verified. Not used by the advisor.',
  },
  {
    id: 'essence-of-insanity', name: 'Essence of Insanity',
    effect: 'Special essence: removes a modifier from a Rare and adds a unique Insanity essence modifier.',
    appliesTo: ['Rare'], approxExalts: 12, role: 'reroll',
    notes: 'Exact mods per class not verified. Not used by the advisor.',
  },
  {
    id: 'perfect-essence', name: 'Perfect Essence (any type)',
    effect: 'Removes a random modifier from a Rare item and adds the essence\'s guaranteed high-tier modifier.',
    appliesTo: ['Rare'], approxExalts: 40, role: 'reroll',
    notes: 'Pair with Omen of Sinistral/Dextral Crystallisation to control which side is removed. Those Omens also work with Alloys in 1.0.',
  },
  {
    id: 'essence-of-the-breach', name: 'Essence of the Breach',
    effect: 'Applies +20% maximum Quality as a Fractured modifier (1.0 change).',
    appliesTo: ['Magic', 'Rare'], approxExalts: 50, role: 'quality',
    notes: '1.0 made this a Fractured mod. Combine with the new 50% quality cap for high-defence/damage bases. Exact rarity restrictions were not confirmed.',
  },

  // ---- Desecration (Abyss) ----
  {
    id: 'preserved-bone', name: 'Preserved Jawbone / Rib / Collarbone',
    effect: 'Desecrates a Rare item, adding an unrevealed Abyssal modifier that you reveal by choosing from options.',
    appliesTo: ['Rare'], approxExalts: 3, role: 'add-mod',
    notes: 'Jawbone: weapons/quivers. Rib: armour. Collarbone: jewellery. Gnawed bones are for ilvl 64 or lower; Ancient bones raise the minimum mod level. Omens: Sinistral/Dextral Necromancy (prefix/suffix), Abyssal Echoes (one reroll of the reveal options). Desecrated mods cannot be fractured in 1.0.',
  },
  {
    id: 'omen-of-light', name: 'Omen of Light',
    effect: 'Your next Orb of Annulment removes only a Desecrated modifier.',
    appliesTo: ['Rare'], approxExalts: 20, role: 'remove-mod',
  },

  // ---- 1.0 league: fractured reforging ----
  {
    id: 'forgemark-reforge', name: 'Forgemark / Bloodmark Reforging (1.0 league)',
    effect: 'Marks unwanted modifiers so the Forgemaster\'s Bench replaces them with random Fractured modifiers.',
    appliesTo: ['Rare'], approxExalts: 10, role: 'special',
    notes: 'Conquerors of Wraeclast league mechanic. Pre-launch guides say one reforge per item, Bloodmarks hit suffixes only, and items that already have a Fractured mod cannot be marked. Material names and prices are UNCONFIRMED for live 1.0.',
  },
]

export function getCurrency(id: string): CurrencyDef | undefined {
  return CURRENCY.find((c) => c.id === id)
}
