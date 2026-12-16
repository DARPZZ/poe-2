import type { ItemClass, ModDef, ModKind, ParsedItem, ParsedMod, Rarity } from './types'
import { MODS, modsForClass } from '../data/mods'
import * as bases from '../data/bases'

/*
 * Item text parser.
 * Handles (a) PoE 2 copied item text (Ctrl+C / Ctrl+Alt+C) and (b) noisy OCR output of a tooltip.
 * Runes and enchants are placed in `implicits` (they do not take affix slots) with kind 'rune'/'enchant'.
 */

// ---------------------------------------------------------------------------
// Base / item-class helpers (tolerant of bases.ts being a stub or fully filled)
// ---------------------------------------------------------------------------

const basesAny = bases as unknown as Record<string, unknown>

const ITEM_CLASS_LINE_MAP: [RegExp, ItemClass][] = [
  [/body armou?rs?/i, 'Body Armour'],
  [/helmets?/i, 'Helmet'],
  [/gloves/i, 'Gloves'],
  [/boots/i, 'Boots'],
  [/shields?|bucklers?/i, 'Shield'],
  [/foci|focus/i, 'Focus'],
  [/quivers?/i, 'Quiver'],
  [/amulets?/i, 'Amulet'],
  [/rings?/i, 'Ring'],
  [/belts?/i, 'Belt'],
  [/two hand maces?/i, 'Two Hand Mace'],
  [/one hand maces?|^maces?$/i, 'One Hand Mace'],
  [/spears?/i, 'Spear'],
  [/quarterstaff|quarterstaves|warstaff|warstaves/i, 'Quarterstaff'],
  [/crossbows?/i, 'Crossbow'],
  [/bows?/i, 'Bow'],
  [/wands?/i, 'Wand'],
  [/sceptres?/i, 'Sceptre'],
  [/staff|staves/i, 'Staff'],
  [/claws?/i, 'Claw'],
  [/daggers?/i, 'Dagger'],
  [/two hand swords?/i, 'Two Hand Sword'],
  [/one hand swords?|^swords?$/i, 'One Hand Sword'],
  [/two hand axes?/i, 'Two Hand Axe'],
  [/one hand axes?|^axes?$/i, 'One Hand Axe'],
  [/flails?/i, 'Flail'],
  [/jewels?/i, 'Jewel'],
  [/charms?/i, 'Charm'],
  [/flasks?/i, 'Flask'],
]

function classFromLine(line: string): ItemClass | undefined {
  const fn = basesAny.classFromItemClassLine
  if (typeof fn === 'function') {
    try {
      const r = (fn as (l: string) => ItemClass | undefined)(line)
      if (r && r !== 'Unknown') return r
    } catch {
      /* fall through */
    }
  }
  const v = line.replace(/^item class:\s*/i, '').trim()
  for (const [re, cls] of ITEM_CLASS_LINE_MAP) if (re.test(v)) return cls
  return undefined
}

function classify(base: string | undefined): ItemClass {
  if (!base) return 'Unknown'
  try {
    return bases.classifyBase(base) ?? 'Unknown'
  } catch {
    return 'Unknown'
  }
}

let baseNamesCache: string[] | undefined
/** Known base names, longest first (empty if bases.ts exports none). */
function baseNames(): string[] {
  if (baseNamesCache) return baseNamesCache
  const out = new Set<string>()
  const raw = basesAny.BASE_TYPES
  const add = (v: unknown) => {
    if (typeof v === 'string') out.add(v)
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      const n = o.name ?? o.baseType ?? o.base
      if (typeof n === 'string') out.add(n)
    }
  }
  if (Array.isArray(raw)) raw.forEach(add)
  else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (Array.isArray(v)) v.forEach(add) // e.g. { Ring: ['Prismatic Ring', ...] }
      else {
        out.add(k) // e.g. { 'Prismatic Ring': {...} }
        add(v)
      }
    }
  }
  const list = [...out].filter((s) => s.length > 2).sort((a, b) => b.length - a.length)
  if (list.length) baseNamesCache = list
  return list
}

/** Normalised form used for base matching: lower case, letters/digits/spaces only. */
function normBase(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

interface BaseEntry {
  base: string
  norm: string
  squashed: string
  words: number
}

let baseEntriesCache: BaseEntry[] | undefined
let baseExactCache: Map<string, string> | undefined
function baseEntries(): BaseEntry[] {
  if (baseEntriesCache) return baseEntriesCache
  const list = baseNames().map((b) => {
    const norm = normBase(b)
    return { base: b, norm, squashed: norm.replace(/ /g, ''), words: norm.split(' ').length }
  })
  if (list.length) {
    baseEntriesCache = list
    baseExactCache = new Map(list.map((e) => [e.norm, e.base]))
  }
  return list
}

export interface BaseHit {
  base: string
  cls: ItemClass
  /** exact: the whole line is the base; contained: base words appear verbatim; fuzzy: edit-distance match. */
  kind: 'exact' | 'contained' | 'fuzzy'
  /** 0..1 confidence. */
  score: number
  /** Words of the line that are not part of the base (magic affix names, a merged rare name...). */
  rest: string
}

/** OCR often reads the waystone base slightly wrong; the tier number is what matters. */
function waystoneIn(line: string): BaseHit | undefined {
  const m = line.match(/w\s*a\s*y\s*[s5]\s*t\s*[o0]\s*n\s*e[^\d]{0,12}?(\d{1,2})/i)
  if (!m) return undefined
  const tier = parseInt(m[1], 10)
  if (tier < 1 || tier > 16) return undefined
  const base = `Waystone (Tier ${tier})`
  const rest = normBase(line.replace(m[0], ' ').replace(/[()]/g, ' '))
  return { base, cls: 'Waystone', kind: rest ? 'contained' : 'exact', score: rest ? 0.95 : 1, rest }
}

/**
 * Find a base type in a header line. Tries, in order: exact match, the longest base contained
 * word-for-word (magic names like "Hale Sapphire Ring of the Fox"), then a normalised
 * Levenshtein match over word windows (OCR typos like "Sapphlre Rlng", glued words).
 */
export function matchBase(line: string): BaseHit | undefined {
  const n = normBase(line)
  if (n.length < 3) return undefined
  const way = waystoneIn(line)
  if (way) return way
  const entries = baseEntries()
  if (!entries.length) return undefined

  const exact = baseExactCache?.get(n)
  if (exact) return { base: exact, cls: classify(exact), kind: 'exact', score: 1, rest: '' }

  const padded = ` ${n} `
  for (const e of entries) {
    // entries are longest first, so the first contained base is the most specific one
    const i = padded.indexOf(` ${e.norm} `)
    if (i >= 0) {
      const rest = (padded.slice(0, i) + ' ' + padded.slice(i + e.norm.length + 2)).replace(/\s+/g, ' ').trim()
      return { base: e.base, cls: classify(e.base), kind: 'contained', score: 0.95, rest }
    }
  }

  // Fuzzy: compare word windows (squashed, so glued/split words still line up).
  const words = n.split(' ')
  // Rank by matched characters (base length minus edits) so a candidate covering more of the line
  // wins: "Sapphlre Rlng" -> "Sapphire Ring" (12-2=10) beats the Jewel "Sapphire" (8-1=7).
  let best: { e: BaseEntry; sim: number; d: number; gain: number; from: number; to: number } | undefined
  for (const e of entries) {
    if (e.squashed.length < 5) continue // too short to fuzz safely ("Ruby", "Ring")
    for (let len = Math.max(1, e.words - 1); len <= Math.min(words.length, e.words + 1); len++) {
      for (let s = 0; s + len <= words.length; s++) {
        const win = words.slice(s, s + len).join('')
        if (Math.abs(win.length - e.squashed.length) > 3) continue
        const d = levenshtein(win, e.squashed)
        const maxD = Math.max(1, Math.floor(e.squashed.length * 0.2))
        if (d > maxD) continue
        const sim = 1 - d / Math.max(win.length, e.squashed.length)
        if (sim < 0.8) continue
        const gain = e.squashed.length - d
        if (!best || gain > best.gain || (gain === best.gain && (d < best.d || (d === best.d && sim > best.sim)))) {
          best = { e, sim, d, gain, from: s, to: s + len }
        }
      }
    }
  }
  if (best) {
    const rest = [...words.slice(0, best.from), ...words.slice(best.to)].join(' ')
    return { base: best.e.base, cls: classify(best.e.base), kind: 'fuzzy', score: best.sim * 0.9, rest }
  }
  return undefined
}

/** Find a base type inside a (possibly magic or OCR-mangled) name line. */
function findBaseIn(line: string): { base: string; cls: ItemClass; exact: boolean } | undefined {
  const hit = matchBase(line)
  if (hit) return { base: hit.base, cls: hit.cls, exact: hit.kind === 'exact' }
  // Fallback: contiguous word ranges, longest first, via classifyBase.
  const words = line.split(/\s+/).filter(Boolean)
  for (let len = words.length; len >= 1; len--) {
    for (let s = 0; s + len <= words.length; s++) {
      const cand = words.slice(s, s + len).join(' ')
      if (/^(of|the)$/i.test(cand)) continue
      const cls = classify(cand)
      if (cls !== 'Unknown') {
        // Strip a trailing "of the X" suffix name and leading magic prefix words when possible.
        return { base: cand, cls, exact: len === words.length }
      }
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Line normalization
// ---------------------------------------------------------------------------

function normalizeLine(line: string): string {
  return line
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Extra cleanup for OCR lines: stray symbols at the ends, common digit confusions. */
function cleanOcrLine(line: string): string {
  let s = normalizeLine(line)
  s = s.replace(/^[^A-Za-z0-9+\-({"']+/, '').replace(/[^A-Za-z0-9%)"'.]+$/, '')
  // O/o/l/I next to digits are almost always 0/1
  s = s.replace(/(?<=\d)[oO]|[oO](?=\d)/g, '0').replace(/(?<=\d)[lI|]|(?<=[+\s])[lI|](?=\d)/g, '1')
  s = s.replace(/(?<=\d)[B](?![A-Za-z])/g, '8').replace(/(?<=\d)[S](?![A-Za-z])/g, '5')
  s = s.replace(/(\d)\s*%/g, '$1%').replace(/\+\s+(\d)/g, '+$1')
  return s.trim()
}

const TAG_RE = /\s*\((implicit|rune|enchant|enchanted|fractured|desecrated|crafted|augmented|unmet|veiled|corrupted)\)\s*/gi

interface Tags {
  implicit?: boolean
  rune?: boolean
  enchant?: boolean
  fractured?: boolean
  desecrated?: boolean
  corrupted?: boolean
}

function stripTags(line: string): { text: string; tags: Tags } {
  const tags: Tags = {}
  const text = line
    .replace(TAG_RE, (_m, t: string) => {
      const k = t.toLowerCase()
      if (k === 'implicit') tags.implicit = true
      else if (k === 'rune') tags.rune = true
      else if (k === 'enchant' || k === 'enchanted') tags.enchant = true
      else if (k === 'fractured') tags.fractured = true
      else if (k === 'desecrated') tags.desecrated = true
      else if (k === 'corrupted') tags.corrupted = true
      return ' '
    })
    .replace(/\s+/g, ' ')
    .trim()
  return { text, tags }
}

/** Remove advanced-mode roll ranges: "+72(70-79) to" -> "+72 to". */
function stripRanges(line: string): string {
  return line.replace(/(\d)\s*\(\s*-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?\s*\)/g, '$1')
}

function extractNumbers(line: string): number[] {
  const out: number[] = []
  const re = /(^|[^\d.])(-?)(\d+(?:\.\d+)?)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) {
    const neg = m[2] === '-' && /(^|[\s(])$/.test(m[1])
    out.push((neg ? -1 : 1) * parseFloat(m[3]))
  }
  return out
}

// ---------------------------------------------------------------------------
// Mod matching
// ---------------------------------------------------------------------------

const regexCache = new Map<string, { anchored: RegExp; loose: RegExp } | null>()
function regexesFor(def: ModDef) {
  let r = regexCache.get(def.pattern)
  if (r === undefined) {
    try {
      const src = def.pattern.replace(/^\^/, '').replace(/\$$/, '')
      r = { anchored: new RegExp(`^(?:${src})$`, 'i'), loose: new RegExp(def.pattern, 'i') }
    } catch {
      r = null
    }
    regexCache.set(def.pattern, r)
  }
  return r
}

function templateKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[+-]?#/g, '#')
    .replace(/[^a-z#%]+/g, '')
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  const prev = new Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

function tierFor(def: ModDef, values: number[]): number | undefined {
  if (!values.length || !def.tiers?.length) return undefined
  const within = (v: number, a: number, b: number) => v >= Math.min(a, b) && v <= Math.max(a, b)
  const [v0, v1] = values
  for (const t of def.tiers) {
    if (!within(v0, t.min, t.max)) continue
    if (v1 !== undefined && t.min2 !== undefined && t.max2 !== undefined && !within(v1, t.min2, t.max2)) continue
    return t.tier
  }
  // "Adds X to Y": compare sum against tier sums
  if (v1 !== undefined && def.tiers.some((t) => t.min2 !== undefined)) {
    const sum = v0 + v1
    for (const t of def.tiers) {
      if (t.min2 === undefined || t.max2 === undefined) continue
      if (within(sum, t.min + t.min2, t.max + t.max2)) return t.tier
    }
  }
  // Only first value constrained in data but v0 in no tier: try average for two-number lines
  if (v1 !== undefined) {
    const avg = (v0 + v1) / 2
    for (const t of def.tiers) {
      const lo = t.min2 !== undefined ? (t.min + t.min2) / 2 : t.min
      const hi = t.max2 !== undefined ? (t.max + t.max2) / 2 : t.max
      if (within(avg, lo, hi)) return t.tier
    }
  }
  return undefined
}

function capturedValues(m: RegExpMatchArray): number[] {
  const vals: number[] = []
  for (let i = 1; i < m.length; i++) {
    const g = m[i]
    if (g !== undefined && /^[+-]?\d+(?:\.\d+)?$/.test(g.trim())) vals.push(parseFloat(g))
  }
  return vals
}

/** Match one mod line against the mod database. */
export function matchMod(
  line: string,
  itemClass: ItemClass,
): { def: ModDef; tier?: number; values: number[] } | undefined {
  const text = stripRanges(stripTags(normalizeLine(line)).text)
  if (!text) return undefined
  // Map-device / sanctum items have their own mod pools; equipment mods would only mislabel them.
  if (NO_MOD_DB.has(itemClass)) return undefined
  const classMods = itemClass && itemClass !== 'Unknown' ? modsForClass(itemClass) : []
  const pools = classMods.length ? [classMods, MODS] : [MODS]

  for (const pool of pools) {
    let best: { def: ModDef; m: RegExpMatchArray; score: number } | undefined
    for (const def of pool) {
      const r = regexesFor(def)
      if (!r) continue
      let m = text.match(r.anchored)
      let score = 2
      if (!m) {
        m = text.match(r.loose)
        if (!m) continue
        score = m[0].length / text.length
      }
      if (!best || score > best.score) best = { def, m, score }
      if (score === 2) break
    }
    if (best && best.score >= 0.6) {
      let values = capturedValues(best.m)
      if (!values.length) values = extractNumbers(text)
      return { def: best.def, tier: tierFor(best.def, values), values }
    }
  }

  // Fuzzy fallback for OCR typos: compare number-agnostic templates.
  const key = templateKey(text)
  if (key.length < 6) return undefined
  for (const pool of pools) {
    let best: { def: ModDef; d: number } | undefined
    for (const def of pool) {
      const tk = templateKey(def.template)
      const d = levenshtein(key, tk)
      if (!best || d < best.d) best = { def, d }
    }
    if (best && best.d <= Math.max(1, Math.floor(templateKey(best.def.template).length * 0.12))) {
      const values = extractNumbers(text)
      return { def: best.def, tier: tierFor(best.def, values), values }
    }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Item parsing
// ---------------------------------------------------------------------------

const SEPARATOR = /^-{4,}$/
const RARITIES: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique', 'Currency', 'Gem']

/** Classes whose mods are not in the (equipment) mod database. */
const NO_MOD_DB = new Set<ItemClass>(['Waystone', 'Tablet', 'Relic'])

/** Usage / description text that is neither a mod nor a property. */
const DESCRIPTION_RE =
  /^(right[- ]click|left[- ]click|shift[- ]click|ctrl[- ]click|place (?:in|into|this)|can (?:only )?be (?:used|placed|socketed|anointed)|can only be|travel to|this item can|this is a support gem|use this|used when|lasts \d|consumes \d|currently has \d|recovers \d|cannot be (?:traded|modified)|note:|~(?:price|b\/o)|unidentified items|items? (?:dropped|found) in|socket (?:into|this)|combine|bring this|opens? a portal|grants? access|stack size)/i

function isDescriptionLine(line: string): boolean {
  return DESCRIPTION_RE.test(line)
}

function looksLikeMod(line: string): boolean {
  if (!/\d/.test(line)) return /^(cannot|has no|you|your|grants|gain|regenerate|allies|enemies)\b/i.test(line) && line.length < 90
  return /%|\bto\b|increased|reduced|adds|more|less|gain|grants|chance|per second|regenerate|leech|level of|maximum|damage|taken|life|mana|resist|attribute|skill|armour|evasion|energy shield/i.test(line)
}

/** Property lines like "Armour: 123", "Spirit: 100", "Attacks per Second: 1.20". */
function isPropertyLine(line: string): boolean {
  return /^[A-Za-z][A-Za-z' ]{1,40}:\s*\S/.test(line) && !/^(adds|grants)\b/i.test(line)
}

interface AdvHeader {
  kind?: ModKind
  tier?: number
  fractured?: boolean
  desecrated?: boolean
}

function parseAdvancedHeader(line: string): AdvHeader | undefined {
  const m = line.match(/^\{(.*)\}$/)
  if (!m) return undefined
  const s = m[1]
  const h: AdvHeader = {}
  if (/implicit/i.test(s)) h.kind = 'implicit'
  else if (/prefix/i.test(s)) h.kind = 'prefix'
  else if (/suffix/i.test(s)) h.kind = 'suffix'
  else if (/rune|socket/i.test(s)) h.kind = 'rune'
  else if (/enchant/i.test(s)) h.kind = 'enchant'
  const t = s.match(/\((?:tier|rank)\s*:?\s*(\d+)\)/i)
  if (t) h.tier = parseInt(t[1], 10)
  if (/fractured/i.test(s)) h.fractured = true
  if (/desecrated/i.test(s)) h.desecrated = true
  return h
}

function emptyItem(text: string): ParsedItem {
  return {
    rarity: 'Unknown',
    itemClass: 'Unknown',
    corrupted: false,
    mirrored: false,
    unidentified: false,
    requirements: {},
    implicits: [],
    explicits: [],
    rawText: text,
    unparsed: [],
  }
}

/** Handles non-mod metadata lines. Returns true if consumed. */
function parseMetaLine(line: string, item: ParsedItem, state: { inReq: boolean }): boolean {
  let m: RegExpMatchArray | null
  if (/^item class\s*:/i.test(line)) {
    const c = classFromLine(line)
    if (c) item.itemClass = c
    return true
  }
  if ((m = line.match(/^rarity\s*:\s*(\w+)/i))) {
    const r = RARITIES.find((x) => x.toLowerCase() === m![1].toLowerCase())
    item.rarity = r ?? 'Unknown'
    return true
  }
  if ((m = line.match(/^item ?level\s*:?\s*(\d+)/i))) {
    item.itemLevel = parseInt(m[1], 10)
    return true
  }
  if ((m = line.match(/^quality(?:\s*\([^)]*\))?\s*:\s*\+?(\d+)/i))) {
    item.quality = parseInt(m[1], 10)
    return true
  }
  if ((m = line.match(/^sockets?\s*:\s*(.*)$/i))) {
    const n = (m[1].match(/[SRGBWA]\b/gi) ?? []).length
    item.sockets = n || (m[1].match(/\d+/) ? parseInt(m[1].match(/\d+/)![0], 10) : undefined)
    return true
  }
  if (/^requirements\s*:?$/i.test(line)) {
    state.inReq = true
    return true
  }
  if ((m = line.match(/^requires\s*:?\s*(.*)$/i))) {
    const body = m[1]
    const lv = body.match(/level\s*:?\s*(\d+)/i)
    if (lv) item.requirements.level = parseInt(lv[1], 10)
    for (const [k, re] of [
      ['str', /(\d+)\s*(?:\(\w+\)\s*)?str/i],
      ['dex', /(\d+)\s*(?:\(\w+\)\s*)?dex/i],
      ['int', /(\d+)\s*(?:\(\w+\)\s*)?int/i],
    ] as const) {
      const x = body.match(re)
      if (x) item.requirements[k] = parseInt(x[1], 10)
    }
    return true
  }
  if (state.inReq || /^(level|str|dex|int|strength|dexterity|intelligence)\s*:\s*\d+/i.test(line)) {
    const x = line.match(/^(level|str|dex|int|strength|dexterity|intelligence)\s*:\s*(\d+)/i)
    if (x) {
      const key = x[1].toLowerCase().slice(0, 3)
      const v = parseInt(x[2], 10)
      if (key === 'lev') item.requirements.level = v
      else if (key === 'str') item.requirements.str = v
      else if (key === 'dex') item.requirements.dex = v
      else if (key === 'int') item.requirements.int = v
      return true
    }
  }
  if (/^corrupted$/i.test(line)) {
    item.corrupted = true
    return true
  }
  if (/^mirrored$/i.test(line)) {
    item.mirrored = true
    return true
  }
  if (/^unidentified$/i.test(line)) {
    item.unidentified = true
    return true
  }
  if (/^(fractured item|split|unmodifiable|sanctified)$/i.test(line)) return true
  return false
}

function buildMod(rawLine: string, item: ParsedItem, adv?: AdvHeader): { mod: ParsedMod; implicitSide: boolean } | undefined {
  const { text, tags } = stripTags(rawLine)
  const clean = stripRanges(text)
  const hit = matchMod(clean, item.itemClass)
  if (!hit && !looksLikeMod(clean)) return undefined
  let kind: ModKind
  if (tags.implicit || adv?.kind === 'implicit') kind = 'implicit'
  else if (tags.rune || adv?.kind === 'rune') kind = 'rune'
  else if (tags.enchant || adv?.kind === 'enchant') kind = 'enchant'
  else if (adv?.kind === 'prefix' || adv?.kind === 'suffix') kind = adv.kind
  else kind = hit ? hit.def.kind : 'unknown'
  const mod: ParsedMod = {
    text: clean,
    kind,
    values: hit?.values.length ? hit.values : extractNumbers(clean),
  }
  if (hit && (kind === 'prefix' || kind === 'suffix' || kind === 'unknown')) {
    mod.modId = hit.def.id
    if (hit.tier !== undefined) mod.tier = hit.tier
  }
  if (adv?.tier !== undefined && kind !== 'implicit') mod.tier = adv.tier
  if (tags.fractured || adv?.fractured) mod.fractured = true
  if (tags.desecrated || adv?.desecrated) mod.desecrated = true
  if (tags.corrupted) mod.corrupted = true
  return { mod, implicitSide: kind === 'implicit' || kind === 'rune' || kind === 'enchant' }
}

/** Last-resort magic base guess: drop " of the X" suffix name and a one-word prefix name. */
function guessMagicBase(name: string): string {
  const noSuffix = name.replace(/\s+of\s+.*$/i, '').trim()
  const words = noSuffix.split(' ')
  // Assume a one-word prefix name when 3+ words remain.
  if (words.length >= 3) return words.slice(1).join(' ')
  return noSuffix || name
}

function isNameLine(line: string): boolean {
  return (
    line.length >= 3 &&
    line.length <= 60 &&
    !/\d/.test(line) &&
    !/:/.test(line) &&
    !/^\{/.test(line) &&
    !/^(corrupted|mirrored|unidentified|requirements|requires)\b/i.test(line) &&
    /[A-Za-z]{3,}/.test(line)
  )
}

function applyNameLines(item: ParsedItem, names: string[], fromHeader: boolean): void {
  if (!names.length) return
  const [l0, l1] = names
  const r = item.rarity
  if (r === 'Rare' || r === 'Unique') {
    if (l1) {
      item.name = l0
      item.baseType = l1
    } else {
      item.baseType = l0 // unidentified
    }
  } else if (r === 'Magic') {
    const f = findBaseIn(l0)
    item.name = l0
    item.baseType = f?.base ?? guessMagicBase(l0)
  } else if (r === 'Normal' || r === 'Currency' || r === 'Gem') {
    item.baseType = l0
  } else {
    // Unknown rarity (OCR): heuristics
    if (l1 !== undefined) {
      const f1 = findBaseIn(l1)
      const f0 = findBaseIn(l0)
      if (f1 || !f0) {
        item.rarity = 'Rare'
        item.name = l0
        // Use the canonical base name for exact and OCR-mangled (fuzzy) matches alike.
        item.baseType = f1?.base ?? l1
      } else {
        item.baseType = f0.base
        item.name = l0
        item.rarity = f0.exact ? 'Normal' : 'Magic'
      }
    } else {
      const f0 = findBaseIn(l0)
      if (f0) {
        item.baseType = f0.base
        if (!f0.exact) {
          item.name = l0
          item.rarity = 'Magic'
        } else item.rarity = 'Normal'
      } else {
        item.baseType = l0
      }
    }
  }
  if (!fromHeader || item.itemClass === 'Unknown') {
    if (item.itemClass === 'Unknown') {
      const c = classify(item.baseType)
      if (c !== 'Unknown') item.itemClass = c
      else {
        const f = item.baseType ? findBaseIn(item.baseType) : undefined
        if (f) item.itemClass = f.cls
      }
    }
  }
}

export function parseItemText(text: string): ParsedItem {
  const item = emptyItem(text)
  const rawLines = (text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const isCopied = rawLines.some((l) => /^\s*(item class|rarity)\s*:/i.test(l))
  const lines = rawLines.map((l) => (isCopied ? normalizeLine(l) : cleanOcrLine(l)))

  // Group into sections (OCR text usually has no separators → one big section).
  const sections: string[][] = [[]]
  for (const l of lines) {
    if (!l) continue
    if (SEPARATOR.test(l) || (!isCopied && /^[-_=~.\s]{4,}$/.test(l))) {
      if (sections[sections.length - 1].length) sections.push([])
      continue
    }
    sections[sections.length - 1].push(l)
  }
  if (!sections[sections.length - 1].length) sections.pop()
  if (!sections.length) return item

  const state = { inReq: false }

  // --- Header / name lines ---
  const first = sections[0]
  let startIdx = 0
  const names: string[] = []
  // Consume leading meta lines (Item Class / Rarity) then up to 2 name lines.
  while (startIdx < first.length && /^(item class|rarity)\s*:/i.test(first[startIdx])) {
    parseMetaLine(first[startIdx], item, state)
    startIdx++
  }
  if (isCopied) {
    while (startIdx < first.length && names.length < 2) names.push(first[startIdx++])
  } else {
    // Waystone lines carry a tier number, which isNameLine() rejects; accept them explicitly.
    const isHeaderLine = (l: string) => (isNameLine(l) || !!waystoneIn(l)) && !matchMod(l, 'Unknown')
    while (startIdx < first.length && names.length < 2 && isHeaderLine(first[startIdx])) {
      names.push(first[startIdx++])
    }
  }
  applyNameLines(item, names, item.itemClass !== 'Unknown')
  if (item.itemClass === 'Unknown' && item.baseType) item.itemClass = classify(item.baseType)
  const remainingFirst = first.slice(startIdx)
  const bodySections = remainingFirst.length ? [remainingFirst, ...sections.slice(1)] : sections.slice(1)

  // --- Body ---
  for (const sec of bodySections) {
    state.inReq = false
    let adv: AdvHeader | undefined
    for (const line of sec) {
      const header = parseAdvancedHeader(line)
      if (header) {
        adv = header
        continue
      }
      if (parseMetaLine(line, item, state)) continue
      state.inReq = false
      // Property lines (Armour: 123, Spirit: 100...) — skip, but don't confuse with mods.
      if (isPropertyLine(line) && !matchMod(line, item.itemClass)) continue
      // Usage/flavour text ("Right click to...", "Place into...") is neither a mod nor a property.
      if (isDescriptionLine(line) && !matchMod(line, item.itemClass)) continue
      const built = buildMod(line, item, adv)
      if (built) {
        ;(built.implicitSide ? item.implicits : item.explicits).push(built.mod)
      } else {
        item.unparsed.push(line)
      }
    }
  }

  // Rarity fallback for OCR without header
  if (item.rarity === 'Unknown') {
    if (item.explicits.length > 6) item.rarity = 'Unique'
    else if (item.explicits.length > 2 && item.name) item.rarity = 'Rare'
  }
  if (item.itemClass === 'Unknown' && item.baseType) {
    const f = findBaseIn(item.baseType)
    if (f) item.itemClass = f.cls
    else {
      // keyword fallback on the base name itself ("Prismatic Ring" -> Ring)
      const words = item.baseType.split(' ')
      const c = classFromLine(words[words.length - 1])
      if (c) item.itemClass = c
    }
  }
  return item
}
