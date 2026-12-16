// All app behaviour in one hook, so designs are presentation only.
// Input is a picture of an item: file picker, drag and drop, or Ctrl+V of an image.
import { useCallback, useEffect, useRef, useState } from 'react'
import { recognizeImage } from '../lib/ocr'
import { parseItemText } from '../lib/parser'
import { analyzeItem } from '../lib/advisor'
import type { Analysis, ParsedItem } from '../lib/types'
import { fallbackPrices, loadPrices, type PriceSnapshot } from '../lib/prices'

export interface ScanState {
  busy: boolean
  /** 0..1 */
  progress: number
  status: string
}

const IDLE: ScanState = { busy: false, progress: 0, status: '' }

export function useAppraisal() {
  const [imageUrl, setImageUrl] = useState<string>()
  const [scan, setScan] = useState<ScanState>(IDLE)
  /** Text the scanner read; the user may correct misreads and call reanalyse(). */
  const [scannedText, setScannedText] = useState('')
  const [analysis, setAnalysis] = useState<Analysis>()
  const [error, setError] = useState<string>()
  const [prices, setPrices] = useState<PriceSnapshot>(fallbackPrices)
  const [pricesLoading, setPricesLoading] = useState(true)
  const run = useRef(0)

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

  // Ctrl+V anywhere: if the clipboard holds an image, scan it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.items ?? [])
        .find((i) => i.kind === 'file' && i.type.startsWith('image/'))
        ?.getAsFile()
      if (file) {
        e.preventDefault()
        void submitImage(file)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [submitImage])

  const reset = useCallback(() => {
    run.current++
    setImageUrl(undefined)
    setScan(IDLE)
    setScannedText('')
    setAnalysis(undefined)
    setError(undefined)
  }, [])

  return {
    imageUrl,
    scan,
    scannedText,
    setScannedText,
    /** Re-run the analysis on the (corrected) scanned text. */
    reanalyse: () => analyse(scannedText),
    analysis,
    error,
    prices,
    pricesLoading,
    submitImage,
    reset,
  }
}

export type Appraisal = ReturnType<typeof useAppraisal>
export type { Analysis, ParsedItem, PriceSnapshot }
