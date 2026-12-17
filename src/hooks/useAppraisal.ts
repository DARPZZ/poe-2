// All app behaviour in one hook, so designs are presentation only.
// Input is either item text copied in game (hover + Ctrl+C, then Ctrl+V here), or a
// picture of an item: file picker, drag and drop, or Ctrl+V of an image.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { recognizeImage } from '../lib/ocr'
import { parseItemText } from '../lib/parser'
import { analyzeItem, applyPriceAwareness } from '../lib/advisor'
import { divineRate, estimateListingPrice } from '../lib/listing-price'
import { projectCraftValue, type CraftProjection } from '../lib/craft-value'
import type { Analysis, ParsedItem } from '../lib/types'
import { fallbackPrices, formatExalts, loadPrices, type PriceSnapshot } from '../lib/prices'

export interface ScanState {
  busy: boolean
  /** 0..1 */
  progress: number
  status: string
}

const IDLE: ScanState = { busy: false, progress: 0, status: '' }

export function useAppraisal() {
  const [imageUrl, setImageUrl] = useState<string>()
  /** True once an item (image or pasted text) has been handed in. */
  const [hasItem, setHasItem] = useState(false)
  const [scan, setScan] = useState<ScanState>(IDLE)
  /** Text the scanner read; the user may correct misreads and call reanalyse(). */
  const [scannedText, setScannedText] = useState('')
  /** The advisor's plan before prices are known; `analysis` below is it adjusted to current prices. */
  const [rawAnalysis, setAnalysis] = useState<Analysis>()
  const [error, setError] = useState<string>()
  const [prices, setPrices] = useState<PriceSnapshot>(fallbackPrices)
  const [pricesLoading, setPricesLoading] = useState(true)
  const run = useRef(0)

  // Drop / demote plan steps that cost more than the item is worth. Recomputed when live prices arrive.
  const priced = useMemo(() => {
    if (!rawAnalysis) return undefined
    try {
      const value = estimateListingPrice(rawAnalysis, prices)?.centreExalts
      return applyPriceAwareness(rawAnalysis, prices, value)
    } catch (e) {
      console.error(e)
      return rawAnalysis
    }
  }, [rawAnalysis, prices])

  // Simulate the crafting plan once; designs read it from here instead of re-running it.
  const projection = useMemo(() => {
    if (!priced) return undefined
    try {
      return projectCraftValue(priced, prices)
    } catch (e) {
      console.error(e)
      return undefined
    }
  }, [priced, prices])

  // When the simulation says crafting is worth trying, say so in the verdict.
  const analysis = useMemo(
    () => (priced ? applyCraftProjection(priced, projection, prices) : undefined),
    [priced, projection, prices],
  )

  useEffect(() => {
    let alive = true
    loadPrices()
      .then((p) => { if (alive) setPrices(p) })
      .finally(() => { if (alive) setPricesLoading(false) })
    return () => { alive = false }
  }, [])

  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl) }, [imageUrl])

  const analyse = useCallback((text: string) => {
    try {
      setAnalysis(analyzeItem(parseItemText(text)))
      setError(undefined)
    } catch (e) {
      console.error(e)
      setAnalysis(undefined)
      setError("Couldn't make sense of that item. Try a sharper, tighter screenshot of the tooltip.")
    }
  }, [])

  /** Hand in an image (File or Blob). Non-images are rejected with a friendly error. */
  const submitImage = useCallback(async (blob: Blob) => {
    if (!blob.type.startsWith('image/')) {
      setError('That file is not an image. Upload a PNG or JPG screenshot of the item.')
      return
    }
    const id = ++run.current
    setHasItem(true)
    setImageUrl(URL.createObjectURL(blob))
    setAnalysis(undefined)
    setError(undefined)
    setScannedText('')
    setScan({ busy: true, progress: 0, status: 'Preparing' })
    try {
      const text = await recognizeImage(blob, (progress, status) => {
        if (id === run.current) setScan({ busy: true, progress, status })
      })
      if (id !== run.current) return
      setScan(IDLE)
      setScannedText(text)
      if (text.trim()) analyse(text)
      else setError('No text found in that picture. Crop closer to the item tooltip and try again.')
    } catch (e) {
      console.error(e)
      if (id !== run.current) return
      setScan(IDLE)
      setError('Reading the picture failed. The first scan downloads ~10 MB of language data, so check your connection and try again.')
    }
  }, [analyse])

  /** Hand in item text copied in game (Ctrl+C over an item). Exact, instant, no OCR. */
  const submitText = useCallback((text: string) => {
    run.current++
    setHasItem(true)
    setImageUrl(undefined)
    setScan(IDLE)
    setScannedText(text)
    analyse(text)
  }, [analyse])

  // Ctrl+V anywhere: an image is scanned; copied item text is analysed directly.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.items ?? [])
        .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
        ?.getAsFile()
      if (file) {
        e.preventDefault()
        void submitImage(file)
        return
      }
      // Leave text pastes into form fields (e.g. the correction box) alone.
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, [contenteditable="true"]')) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (looksLikeItemText(text)) {
        e.preventDefault()
        submitText(text.replace(/\r\n?/g, '\n'))
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [submitImage, submitText])

  // Auto-read: once the browser allows clipboard reading, an item copied in game
  // shows up as soon as the user switches back to this tab. No keys pressed here.
  const lastClip = useRef('')
  const [autoRead, setAutoRead] = useState(false)
  const checkClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text !== lastClip.current && looksLikeItemText(text)) {
        lastClip.current = text
        submitText(text.replace(/\r\n?/g, '\n'))
      }
      return true
    } catch {
      return false
    }
  }, [submitText])

  useEffect(() => {
    let alive = true
    // Only read without asking if permission was already given; never prompt on load.
    navigator.permissions
      ?.query({ name: 'clipboard-read' as PermissionName })
      .then((st) => {
        if (!alive) return
        setAutoRead(st.state === 'granted')
        st.onchange = () => setAutoRead(st.state === 'granted')
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!autoRead) return
    const onFocus = () => { if (document.visibilityState === 'visible') void checkClipboard() }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    onFocus()
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [autoRead, checkClipboard])

  /** Button handler: asks the browser for clipboard access (one-time prompt) and reads now. */
  const enableAutoRead = useCallback(async () => {
    const ok = await checkClipboard()
    setAutoRead(ok)
    if (!ok) setError('Your browser blocked clipboard access. You can still press Ctrl+V here after copying.')
    return ok
  }, [checkClipboard])

  /** Readable from the browser at all (Chrome/Edge yes; some browsers only allow Ctrl+V). */
  const canAutoRead = typeof navigator !== 'undefined' && !!navigator.clipboard?.readText

  const reset = useCallback(() => {
    run.current++
    setHasItem(false)
    setImageUrl(undefined)
    setScan(IDLE)
    setScannedText('')
    setAnalysis(undefined)
    setError(undefined)
  }, [])

  return {
    hasItem,
    imageUrl,
    scan,
    scannedText,
    setScannedText,
    /** Re-run the analysis on the (corrected) scanned text. */
    reanalyse: () => analyse(scannedText),
    analysis,
    /** Monte-Carlo projection of the crafting plan for `analysis` (undefined when nothing to project). */
    projection,
    error,
    prices,
    pricesLoading,
    submitImage,
    submitText,
    autoRead,
    canAutoRead,
    enableAutoRead,
    reset,
  }
}

/**
 * Upgrade a 'sell-as-is' / 'premium' verdict to 'craft' when the projection recommends crafting, and
 * add a one-line reason to the summary. A 'craft' verdict the simulation expects to lose money keeps its
 * verdict but gets a caution. Vendor items, uniques, corrupted and mirrored items are left alone.
 */
export function applyCraftProjection(analysis: Analysis, projection: CraftProjection | undefined, prices: PriceSnapshot): Analysis {
  if (!projection) return analysis
  const { item } = analysis
  if (item.rarity === 'Unique' || item.corrupted || item.mirrored) return analysis
  const fmt = (n: number) => formatExalts(n, divineRate(prices))
  const stop = projection.recommendStopIndex ?? -1
  const target = stop >= 0 ? projection.steps[stop] : undefined

  if (projection.recommendCraft && target?.expectedSellExalts !== undefined && (analysis.verdict === 'sell-as-is' || analysis.verdict === 'premium')) {
    const profit = projection.expectedProfitExalts ?? 0
    const gain = profit >= 0 ? `expected +${fmt(profit)} after costs` : `about ${fmt(-profit)} expected loss, but big upside`
    const best = target.bestCaseExalts !== undefined && target.bestCaseExalts > target.expectedSellExalts
      ? `, up to ${fmt(target.bestCaseExalts)} on a good roll`
      : ''
    return {
      ...analysis,
      verdict: 'craft',
      summary: `${analysis.summary} Crafting could take it to ~${fmt(target.expectedSellExalts)} (${gain}${best}).`,
    }
  }

  const loss = projection.expectedProfitExalts
  if (analysis.verdict === 'craft' && !projection.recommendCraft && loss !== undefined && loss < 0 && projection.sellNowExalts > 0) {
    return {
      ...analysis,
      summary: `${analysis.summary} Careful: at current prices the simulated crafts lose about ${fmt(-loss)} on average.`,
    }
  }
  return analysis
}

/** PoE 2's Ctrl+C item text starts with "Item Class:" and has a "Rarity:" line. */
export function looksLikeItemText(text: string): boolean {
  return /^\s*(Item Class|Rarity):/im.test(text) && text.includes('--------')
}

export type Appraisal = ReturnType<typeof useAppraisal>
export type { Analysis, ParsedItem, PriceSnapshot }
