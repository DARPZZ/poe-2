// Pure pixel analysis for tooltip screenshots / photos.
// Everything here works on plain RGBA arrays (no DOM), so it can be unit-tested in node.

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type ColourRarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Gem' | 'Currency'

export interface RarityGuess {
  rarity: ColourRarity
  /** 0..1 share of the deciding votes. */
  confidence: number
  /** Number of text pixels that were sampled. */
  samples: number
  votes: Record<ColourRarity, number>
}

type Pixels = ArrayLike<number>

/* ------------------------------------------------------------------ */
/* Colour helpers                                                      */
/* ------------------------------------------------------------------ */

/** RGB 0..255 -> HSV with h in degrees [0,360), s and v in 0..1. */
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, max === 0 ? 0 : d / max, max / 255]
}

/**
 * Classifies one (white-balanced) text pixel into the PoE 2 rarity colour it most likely shows.
 *   Normal   #c8c8c8 white/grey      Magic  #8888ff blue (h 240, s .47)
 *   Rare     #ffff77 yellow (h 60)   Unique #af6025 orange-brown (h 26, s .79)
 *   Gem      #1ba29b teal (h 177)    Currency #aa9e82 pale gold (h 42, s .24)
 * Returns undefined for ambiguous / dark pixels.
 */
export function classifyPixelColour(r: number, g: number, b: number): ColourRarity | undefined {
  const [h, s, v] = rgbToHsv(r, g, b)
  if (v < 0.25) return undefined
  if (s < 0.13) return 'Normal'
  if (h >= 195 && h <= 290 && s >= 0.18) return 'Magic'
  if (h >= 150 && h < 195 && s >= 0.3) return 'Gem'
  if (h >= 47 && h <= 80 && s >= 0.3) return 'Rare'
  if (h >= 4 && h <= 36 && s >= 0.45) return 'Unique'
  if (h >= 20 && h <= 62 && s < 0.38) return 'Currency'
  return undefined
}

const EMPTY_VOTES = (): Record<ColourRarity, number> => ({ Normal: 0, Magic: 0, Rare: 0, Unique: 0, Gem: 0, Currency: 0 })

function clampRect(rect: Rect | undefined, width: number, height: number): Rect {
  if (!rect) return { x: 0, y: 0, w: width, h: height }
  const x = Math.max(0, Math.min(width - 1, Math.floor(rect.x)))
  const y = Math.max(0, Math.min(height - 1, Math.floor(rect.y)))
  const w = Math.max(1, Math.min(width - x, Math.ceil(rect.w)))
  const h = Math.max(1, Math.min(height - y, Math.ceil(rect.h)))
  return { x, y, w, h }
}

/**
 * White-balance gains from the (supposedly neutral, near-black) tooltip background.
 * Clamped so a tinted panel cannot flip colours completely.
 */
export function whiteBalanceGains(data: Pixels, width: number, height: number, rect?: Rect): [number, number, number] {
  const R = clampRect(rect, width, height)
  let sr = 0, sg = 0, sb = 0, n = 0
  const step = Math.max(1, Math.floor(Math.sqrt((R.w * R.h) / 40000)))
  for (let y = R.y; y < R.y + R.h; y += step) {
    for (let x = R.x; x < R.x + R.w; x += step) {
      const p = (y * width + x) * 4
      const r = data[p], g = data[p + 1], b = data[p + 2]
      const v = Math.max(r, g, b)
      if (v < 12 || v > 90) continue
      sr += r
      sg += g
      sb += b
      n++
    }
  }
  if (n < 50) return [1, 1, 1]
  const mean = (sr + sg + sb) / 3
  const clamp = (x: number) => Math.max(0.8, Math.min(1.25, x))
  return [clamp(mean / Math.max(1, sr)), clamp(mean / Math.max(1, sg)), clamp(mean / Math.max(1, sb))]
}

/**
 * Samples the brightest (text) pixels inside `rect` and votes on their rarity colour.
 * Returns undefined when there are too few text pixels or the votes are not convincing.
 */
export function classifyTextColour(
  data: Pixels,
  width: number,
  height: number,
  rect?: Rect,
  gains: [number, number, number] = [1, 1, 1],
): RarityGuess | undefined {
  const R = clampRect(rect, width, height)
  const hist = new Uint32Array(256)
  let total = 0
  for (let y = R.y; y < R.y + R.h; y++) {
    for (let x = R.x; x < R.x + R.w; x++) {
      const p = (y * width + x) * 4
      hist[Math.max(data[p], data[p + 1], data[p + 2])]++
      total++
    }
  }
  if (!total) return undefined
  // Text = clearly brighter than the background: above the 80th percentile and well above the median.
  const median = percentile(hist, total, 0.5)
  const p80 = percentile(hist, total, 0.8)
  const p99 = percentile(hist, total, 0.995)
  const threshold = Math.max(70, p80, median + (p99 - median) * 0.45)

  const votes = EMPTY_VOTES()
  let samples = 0
  for (let y = R.y; y < R.y + R.h; y++) {
    for (let x = R.x; x < R.x + R.w; x++) {
      const p = (y * width + x) * 4
      const r0 = data[p], g0 = data[p + 1], b0 = data[p + 2]
      if (Math.max(r0, g0, b0) < threshold) continue
      samples++
      // Clipped glare pixels carry no hue information.
      if (r0 > 248 && g0 > 248 && b0 > 248) continue
      const r = Math.min(255, r0 * gains[0])
      const g = Math.min(255, g0 * gains[1])
      const b = Math.min(255, b0 * gains[2])
      const c = classifyPixelColour(r, g, b)
      if (c) votes[c] += Math.max(r, g, b) / 255
    }
  }
  return decideVotes(votes, samples)
}

/** Pure vote decision; exported for tests. */
export function decideVotes(votes: Record<ColourRarity, number>, samples: number): RarityGuess | undefined {
  if (samples < 12) return undefined
  const all = Object.values(votes).reduce((a, b) => a + b, 0)
  if (all <= 0 || all < samples * 0.2) return undefined
  const coloured = all - votes.Normal
  let best: ColourRarity = 'Magic'
  for (const k of ['Magic', 'Rare', 'Unique', 'Gem', 'Currency'] as ColourRarity[]) if (votes[k] > votes[best]) best = k
  const bestShare = coloured > 0 ? votes[best] / coloured : 0
  // A coloured class wins when it clearly dominates the coloured pixels and is a real share of
  // all pixels (glare / blown highlights make yellow and blue text partly read as white).
  if (coloured / all >= 0.3 && bestShare >= 0.7) {
    // Currency (pale gold) vs. Normal (white) are close: require a larger coloured share.
    if (best !== 'Currency' || coloured / all >= 0.5) {
      return { rarity: best, confidence: Math.min(1, bestShare * Math.min(1, (coloured / all) * 1.6)), samples, votes }
    }
  }
  if (votes.Normal / all >= 0.65) return { rarity: 'Normal', confidence: votes.Normal / all, samples, votes }
  return undefined
}

/* ------------------------------------------------------------------ */
/* Tooltip detection                                                   */
/* ------------------------------------------------------------------ */

export interface TooltipDetection {
  rect: Rect
  /** 0..1 */
  confidence: number
  /** True when the whole image already is (almost) only the tooltip. */
  wholeImage: boolean
}

/**
 * Finds the tooltip panel (a large, near-black, low-saturation rectangle containing bright text)
 * in an RGBA image. Intended for a downscaled copy (≈ 400–700 px wide). Returns undefined when
 * nothing convincing is found — the caller should then OCR the whole image.
 */
export function detectTooltipRect(data: Pixels, width: number, height: number): TooltipDetection | undefined {
  if (width < 16 || height < 16) return undefined
  const n = width * height
  const hist = new Uint32Array(256)
  for (let i = 0, p = 0; i < n; i++, p += 4) hist[Math.max(data[p], data[p + 1], data[p + 2])]++
  // Adaptive "dark" level: photos lift blacks to grey.
  const darkT = Math.max(42, Math.min(85, percentile(hist, n, 0.15) + 28))

  const cell = Math.max(3, Math.round(Math.min(width, height) / 70))
  const gw = Math.floor(width / cell)
  const gh = Math.floor(height / cell)
  if (gw < 4 || gh < 4) return undefined
  const panel = new Uint8Array(gw * gh)
  const bright = new Float32Array(gw * gh)
  for (let cy = 0; cy < gh; cy++) {
    for (let cx = 0; cx < gw; cx++) {
      let dark = 0, lit = 0
      for (let y = cy * cell; y < (cy + 1) * cell; y++) {
        for (let x = cx * cell; x < (cx + 1) * cell; x++) {
          const p = (y * width + x) * 4
          const r = data[p], g = data[p + 1], b = data[p + 2]
          const mx = Math.max(r, g, b)
          const mn = Math.min(r, g, b)
          if (mx < darkT && mx - mn < 28) dark++
          else if (mx > darkT + 60) lit++
        }
      }
      const area = cell * cell
      panel[cy * gw + cx] = dark / area >= 0.45 ? 1 : 0
      bright[cy * gw + cx] = lit / area
    }
  }
  // Closing: fill cells covered by text when most neighbours are panel.
  const closed = panel.slice()
  for (let cy = 1; cy < gh - 1; cy++) {
    for (let cx = 1; cx < gw - 1; cx++) {
      if (panel[cy * gw + cx]) continue
      let nb = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) nb += panel[(cy + dy) * gw + cx + dx]
      // Text rows: panel above and below.
      const vert = panel[(cy - 1) * gw + cx] + panel[(cy + 1) * gw + cx]
      if (nb >= 5 || (vert === 2 && nb >= 4)) closed[cy * gw + cx] = 1
    }
  }

  const best = largestRectangle(closed, gw, gh)
  if (!best || best.w < 4 || best.h < 4) return undefined

  // Score: size, text content inside, shape.
  let litSum = 0, panelSum = 0
  for (let cy = best.y; cy < best.y + best.h; cy++) {
    for (let cx = best.x; cx < best.x + best.w; cx++) {
      litSum += bright[cy * gw + cx]
      panelSum += panel[cy * gw + cx]
    }
  }
  const cells = best.w * best.h
  const litFrac = litSum / cells
  const coverage = cells / (gw * gh)
  const aspect = best.h / best.w
  let rect: Rect = { x: best.x * cell, y: best.y * cell, w: best.w * cell, h: best.h * cell }

  if (coverage >= 0.8) {
    return { rect: { x: 0, y: 0, w: width, h: height }, confidence: 0.9, wholeImage: true }
  }
  let confidence = 0.4
  if (litFrac >= 0.015 && litFrac <= 0.4) confidence += 0.25
  else confidence -= 0.3
  if (aspect >= 0.35 && aspect <= 5) confidence += 0.15
  else confidence -= 0.2
  if (coverage >= 0.04) confidence += 0.15
  else if (coverage < 0.015) confidence -= 0.3
  if (panelSum / cells > 0.6) confidence += 0.05
  confidence = Math.max(0, Math.min(1, confidence))

  // Grow: header bar sits on top of the dark body and may be tinted / decorated.
  const headerMax = Math.round(Math.min(rect.y, rect.w * 0.22))
  let top = rect.y
  for (let k = 0; k < headerMax; k++) {
    const y = rect.y - k - 1
    let dark = 0
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const p = (y * width + x) * 4
      if (Math.max(data[p], data[p + 1], data[p + 2]) < darkT + 50) dark++
    }
    if (dark / rect.w < 0.3) break
    top = y
  }
  const pad = cell
  const x0 = Math.max(0, rect.x - pad)
  const y0 = Math.max(0, top - pad)
  const x1 = Math.min(width, rect.x + rect.w + pad)
  const y1 = Math.min(height, rect.y + rect.h + pad)
  rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  if (rect.w * rect.h >= n * 0.85) return { rect: { x: 0, y: 0, w: width, h: height }, confidence, wholeImage: true }
  return { rect, confidence, wholeImage: false }
}

/** Largest all-ones axis-aligned rectangle in a binary grid (histogram / stack method). */
export function largestRectangle(grid: ArrayLike<number>, gw: number, gh: number): Rect | undefined {
  const heights = new Int32Array(gw)
  let best: Rect | undefined
  let bestArea = 0
  const stack: number[] = []
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) heights[x] = grid[y * gw + x] ? heights[x] + 1 : 0
    stack.length = 0
    for (let x = 0; x <= gw; x++) {
      const hgt = x === gw ? 0 : heights[x]
      while (stack.length && heights[stack[stack.length - 1]] >= hgt) {
        const top = stack.pop()!
        const hh = heights[top]
        const left = stack.length ? stack[stack.length - 1] + 1 : 0
        const area = hh * (x - left)
        if (area > bestArea) {
          bestArea = area
          best = { x: left, y: y - hh + 1, w: x - left, h: hh }
        }
      }
      stack.push(x)
    }
  }
  return best
}

/* ------------------------------------------------------------------ */
/* Greyscale for OCR                                                   */
/* ------------------------------------------------------------------ */

/**
 * RGBA -> 8-bit luminance suitable for tesseract: "max channel" (so coloured text on a dark
 * background becomes bright), inverted to dark-on-white when the background is dark, contrast
 * stretched between the 1st and 99th percentiles, optionally Otsu-binarized.
 */
export function toOcrLuminance(data: Pixels, n: number, binarize = false): Uint8ClampedArray {
  const lum = new Uint8ClampedArray(n)
  const hist = new Uint32Array(256)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = data[p], g = data[p + 1], b = data[p + 2]
    const v = r > g ? (r > b ? r : b) : g > b ? g : b
    lum[i] = v
    hist[v]++
  }
  const median = percentile(hist, n, 0.5)
  if (median < 128) {
    for (let i = 0; i < n; i++) lum[i] = 255 - lum[i]
    hist.reverse()
  }
  const lo = percentile(hist, n, 0.01)
  const hi = percentile(hist, n, 0.99)
  const range = Math.max(1, hi - lo)
  const lut = new Uint8ClampedArray(256)
  for (let v = 0; v < 256; v++) lut[v] = ((v - lo) * 255) / range
  for (let i = 0; i < n; i++) lum[i] = lut[lum[i]]
  if (binarize) {
    const h2 = new Uint32Array(256)
    for (let i = 0; i < n; i++) h2[lum[i]]++
    const t = otsu(h2, n)
    for (let i = 0; i < n; i++) lum[i] = lum[i] > t ? 255 : 0
  }
  return lum
}

export function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = total * q
  let acc = 0
  for (let v = 0; v < 256; v++) {
    acc += hist[v]
    if (acc >= target) return v
  }
  return 255
}

export function otsu(hist: Uint32Array, total: number): number {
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
/* Line layout                                                         */
/* ------------------------------------------------------------------ */

export interface LineBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * Tooltip text is centre-aligned. When we could not crop, keep only the lines whose centre is
 * close to the dominant common centre (drops UI text from the rest of a full-screen shot).
 * Returns the indexes of lines to keep.
 */
export function centreAlignedLines(boxes: LineBox[], imageWidth: number): number[] {
  if (boxes.length < 4) return boxes.map((_, i) => i)
  const centres = boxes.map((b) => (b.x0 + b.x1) / 2)
  const tol = Math.max(8, imageWidth * 0.03)
  let bestC = centres[0]
  let bestN = -1
  for (const c of centres) {
    let k = 0
    for (const d of centres) if (Math.abs(d - c) <= tol) k++
    if (k > bestN) {
      bestN = k
      bestC = c
    }
  }
  // Not a clear cluster: keep everything.
  if (bestN < Math.max(3, boxes.length * 0.4)) return boxes.map((_, i) => i)
  // Refine the centre and keep lines whose own extent is roughly symmetric about it.
  const members = centres.filter((c) => Math.abs(c - bestC) <= tol)
  const centre = members.reduce((a, b) => a + b, 0) / members.length
  const keep: number[] = []
  boxes.forEach((b, i) => {
    const w = b.x1 - b.x0
    if (Math.abs((b.x0 + b.x1) / 2 - centre) <= Math.max(tol, w * 0.12)) keep.push(i)
  })
  return keep
}
