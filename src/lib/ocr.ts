// In-browser OCR for Path of Exile 2 item tooltip screenshots / photos.
// Uses tesseract.js (no API keys; language data is fetched from its default CDN).
import { createWorker, PSM, type Worker } from 'tesseract.js'

type ProgressFn = (p: number, status: string) => void

/* ------------------------------------------------------------------ */
/* Preprocessing                                                       */
/* ------------------------------------------------------------------ */

const TARGET_MAX_WIDTH = 1800
const MAX_SCALE = 3

/**
 * Loads the image, upscales small images, converts to a "max channel" luminance
 * (so coloured text on dark background becomes bright), inverts dark backgrounds
 * so the text ends up dark-on-white, and contrast-stretches.
 */
export async function preprocessImage(image: Blob, binarize = false): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(image)
  const srcW = bitmap.width
  const srcH = bitmap.height

  let scale = 1
  if (srcW < TARGET_MAX_WIDTH) scale = Math.min(MAX_SCALE, TARGET_MAX_WIDTH / srcW)
  else if (srcW > TARGET_MAX_WIDTH * 1.5) scale = (TARGET_MAX_WIDTH * 1.5) / srcW // shrink huge photos
  const w = Math.max(1, Math.round(srcW * scale))
  const h = Math.max(1, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    bitmap.close?.()
    throw new Error('Canvas 2D context unavailable')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()

  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  const n = w * h
  const lum = new Uint8ClampedArray(n)
  const hist = new Uint32Array(256)

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = d[p], g = d[p + 1], b = d[p + 2]
    const v = r > g ? (r > b ? r : b) : g > b ? g : b
    lum[i] = v
    hist[v]++
  }

  // Median luminance -> dark background detection.
  const median = percentile(hist, n, 0.5)
  const invert = median < 128
  if (invert) {
    for (let i = 0; i < n; i++) lum[i] = 255 - lum[i]
    hist.reverse()
  }

  // Contrast stretch between the 1st and 99th percentiles.
  const lo = percentile(hist, n, 0.01)
  const hi = percentile(hist, n, 0.99)
  const range = Math.max(1, hi - lo)
  const lut = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) lut[v] = ((v - lo) * 255) / range
  for (let i = 0; i < n; i++) lum[i] = lut[lum[i]]

  let threshold = -1
  if (binarize) {
    const h2 = new Uint32Array(256)
    for (let i = 0; i < n; i++) h2[lum[i]]++
    threshold = otsu(h2, n)
  }

  for (let i = 0, p = 0; i < n; i++, p += 4) {
    let v = lum[i]
    if (threshold >= 0) v = v > threshold ? 255 : 0
    d[p] = d[p + 1] = d[p + 2] = v
    d[p + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = total * q
  let acc = 0
  for (let v = 0; v < 256; v++) {
    acc += hist[v]
    if (acc >= target) return v
  }
  return 255
}

function otsu(hist: Uint32Array, total: number): number {
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0, wB = 0, best = 0, threshold = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > best) {
      best = between
      threshold = t
    }
  }
  return threshold
}

/* ------------------------------------------------------------------ */
/* Tesseract worker (lazy, cached)                                     */
/* ------------------------------------------------------------------ */

let workerPromise: Promise<Worker> | null = null
let currentProgress: ProgressFn | undefined

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (!currentProgress) return
          const status = m.status.startsWith('recognizing') ? 'recognizing text' : m.status
          currentProgress(typeof m.progress === 'number' ? m.progress : 0, status)
        },
      })
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
      })
      return worker
    })()
    workerPromise.catch(() => {
      workerPromise = null
    })
  }
  return workerPromise
}

// Serialize recognitions so progress callbacks don't get mixed up.
let queue: Promise<unknown> = Promise.resolve()

export async function recognizeImage(image: Blob, onProgress?: ProgressFn): Promise<string> {
  const run = async (): Promise<string> => {
    currentProgress = onProgress
    try {
      onProgress?.(0, 'preprocessing')
      const canvas = await preprocessImage(image)
      onProgress?.(0, 'loading')
      const worker = await getWorker()
      onProgress?.(0, 'recognizing text')
      const { data } = await worker.recognize(canvas)
      onProgress?.(1, 'done')
      return cleanOcrText(data.text ?? '')
    } finally {
      currentProgress = undefined
    }
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

export async function terminateOcr(): Promise<void> {
  const p = workerPromise
  workerPromise = null
  if (!p) return
  try {
    const worker = await p
    await worker.terminate()
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Post-processing                                                     */
/* ------------------------------------------------------------------ */

/**
 * Common OCR word misreads in PoE item text. Each entry: [wrong, right].
 * Matching is whole-word and case-sensitive on the first letter is preserved
 * for capitalised variants automatically. Extend freely.
 */
export const WORD_FIXES: Array<[string, string]> = [
  ['Lite', 'Life'],
  ['Llfe', 'Life'],
  ['Iife', 'life'],
  ['Resistanee', 'Resistance'],
  ['Resistanc', 'Resistance'],
  ['Resistances', 'Resistances'],
  ['Damaqe', 'Damage'],
  ['Darnage', 'Damage'],
  ['Damaga', 'Damage'],
  ['maximurn', 'maximum'],
  ['rnaximum', 'maximum'],
  ['maxirnum', 'maximum'],
  ['rnaxirnum', 'maximum'],
  ['Enerqy', 'Energy'],
  ['Enargy', 'Energy'],
  ['Rarlty', 'Rarity'],
  ['Rarily', 'Rarity'],
  ['Ouality', 'Quality'],
  ['Qualily', 'Quality'],
  ['Requlres', 'Requires'],
  ['Requires:', 'Requires:'],
  ['Arrnour', 'Armour'],
  ['Armor', 'Armour'],
  ['Evaslon', 'Evasion'],
  ['Corrupled', 'Corrupted'],
  ['Cornupted', 'Corrupted'],
  ['Fraclured', 'Fractured'],
  ['Spirlt', 'Spirit'],
  ['Mana', 'Mana'],
  ['Strenqth', 'Strength'],
  ['Inteliigence', 'Intelligence'],
  ['Intelllgence', 'Intelligence'],
  ['Dexterlty', 'Dexterity'],
  ['Attrlbutes', 'Attributes'],
  ['Lightnlng', 'Lightning'],
  ['Physlcal', 'Physical'],
  ['Elemental', 'Elemental'],
  ['Critlcal', 'Critical'],
  ['Increasad', 'increased'],
  ['lncreased', 'increased'],
  ['Increased', 'increased'],
  ['reduoed', 'reduced'],
  ['Movernent', 'Movement'],
  ['Accuraey', 'Accuracy'],
  ['Unidentifled', 'Unidentified'],
  ['ltem', 'Item'],
  ['Ilem', 'Item'],
]

const WORD_FIX_RULES: Array<[RegExp, string]> = WORD_FIXES.filter(([a, b]) => a !== b).map(([wrong, right]) => [
  new RegExp(`\\b${escapeRegExp(wrong)}\\b`, 'g'),
  right,
])

// "Increased" at start of a mod line is fine capitalised; restore capital at line start.
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const SEPARATOR_RE = /^[\s\-_—–=~.·•:'"`*<>]{3,}$/

function isGarbage(line: string): boolean {
  const alnum = (line.match(/[A-Za-z0-9]/g) || []).length
  if (alnum === 0) return true
  if (line.length <= 2 && !/^\d+$/.test(line)) return true
  // Mostly symbols
  return alnum / line.replace(/\s/g, '').length < 0.5
}

function fixNumbers(line: string): string {
  let s = line
  // Unicode dashes / quotes
  s = s.replace(/[—–−]/g, '-').replace(/[‘’`]/g, "'").replace(/[“”]/g, '"')
  // O/o used as zero inside numbers: 1O -> 10, O.5 -> 0.5
  for (let i = 0; i < 2; i++) {
    s = s.replace(/(\d)[Oo](?=[\d%.,)]|\b)/g, '$10')
    s = s.replace(/(^|[\s+\-(])[Oo](?=[.,]?\d)/g, '$10')
    // l / I / | used as one next to digits
    s = s.replace(/(\d)[lI|](?=[\d%.,)]|\s|$)/g, '$11')
    s = s.replace(/(^|[\s+\-(])[lI|](?=\d)/g, '$11')
  }
  // S used as 5 inside numbers (e.g. 1S%)
  s = s.replace(/(\d)S(?=[\d%])/g, '$15')
  // "+ 12" -> "+12", "- 12" at start -> "-12"
  s = s.replace(/(^|\s|\()\+\s+(?=\d)/g, '$1+')
  // "12 %" -> "12%"
  s = s.replace(/(\d)\s+%/g, '$1%')
  // "10 - 20" ranges -> "10-20"
  s = s.replace(/(\d)\s*-\s*(\d)/g, '$1-$2')
  // "12 .5" / "12. 5" -> "12.5"
  s = s.replace(/(\d)\s*\.\s+(\d)|(\d)\s+\.(\d)/g, (_m, a, b, c, d) => (a ? `${a}.${b}` : `${c}.${d}`))
  // Colon spacing: "Quality : +20%" -> "Quality: +20%"
  s = s.replace(/\s+:/g, ':')
  return s
}

function fixWords(line: string): string {
  let s = line
  for (const [re, right] of WORD_FIX_RULES) s = s.replace(re, right)
  // Capitalise first letter of the line (mods start capitalised in copied text)
  s = s.replace(/^([a-z])/, (c) => c.toUpperCase())
  return s
}

export function cleanOcrText(raw: string): string {
  const out: string[] = []
  for (const rawLine of raw.replace(/\r\n?/g, '\n').split('\n')) {
    // Collapse whitespace runs, strip leading/trailing stray punctuation/noise
    let line = rawLine.replace(/[\t ]/g, ' ').replace(/ {2,}/g, ' ').trim()
    if (!line) continue
    if (SEPARATOR_RE.test(line)) {
      if (out.length && out[out.length - 1] !== '--------') out.push('--------')
      continue
    }
    line = line.replace(/^[|\\/_~'"`.,;:*»«©®™°¢]+\s*/, '').replace(/\s*[|\\/_~'"`,;*»«©®™°¢]+$/, '').trim()
    if (!line || isGarbage(line)) continue
    line = fixWords(fixNumbers(line))
    out.push(line)
  }
  while (out[out.length - 1] === '--------') out.pop()
  return out.join('\n')
}
