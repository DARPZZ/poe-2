import {
  ArrowRight, BookOpen, Check, ChevronDown, CircleAlert, ClipboardPaste, FileText,
  ScanText, ShieldCheck, X, Zap,
} from 'lucide-react'
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { looksLikeItemText, type Appraisal } from '../../../hooks/useAppraisal'
import { priceAgeHours, type PriceSnapshot } from '../../../lib/prices'
import { Button, Kbd, Panel } from '../ui'
import { cx } from '../styles'
import { Ember } from './Ember'
import { FilePicker } from './shared'

const EXAMPLE = `Item Class: Rings
Rarity: Rare
Doom Coil
Sapphire Ring
--------
Requires: Level 45
--------
Item Level: 79
--------
+20% to Cold Resistance (implicit)
--------
+72 to maximum Life
+32% to Fire Resistance
Adds 3 to 5 Physical Damage to Attacks
+14 to Dexterity`

function useDropTarget(onFile: (f: Blob) => void) {
  const [hot, setHot] = useState(false)
  const depth = useRef(0)
  return {
    hot,
    handlers: {
      onDragEnter: (e: DragEvent) => { e.preventDefault(); depth.current++; setHot(true) },
      onDragOver: (e: DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' },
      onDragLeave: () => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setHot(false) },
      onDrop: (e: DragEvent) => {
        e.preventDefault()
        depth.current = 0
        setHot(false)
        const f = e.dataTransfer.files?.[0]
        if (f) onFile(f)
      },
    },
  }
}

/** Keep the shortcut active everywhere, even when clipboard access is blocked. */
export function Intake({ a }: { a: Appraisal }) {
  const { hot, handlers } = useDropTarget(a.submitImage)
  const [manual, setManual] = useState(false)
  const [draft, setDraft] = useState('')
  const [hint, setHint] = useState('')
  const id = useId()

  function submit(text: string) {
    if (!looksLikeItemText(text)) {
      setHint('Copy the full item description, including the rarity and dividers.')
      return
    }
    setManual(false)
    setDraft('')
    a.submitText(text.replace(/\r\n?/g, '\n'))
  }

  async function paste() {
    try {
      if (navigator.clipboard.read) {
        const items = await navigator.clipboard.read()
        for (const item of items) {
          const image = item.types.find((type) => type.startsWith('image/'))
          if (image) {
            void a.submitImage(await item.getType(image))
            return
          }
          if (item.types.includes('text/plain')) {
            const text = await (await item.getType('text/plain')).text()
            if (looksLikeItemText(text)) return submit(text)
          }
        }
      } else {
        const text = await navigator.clipboard.readText()
        if (looksLikeItemText(text)) return submit(text)
      }
      setHint('No item found on your clipboard. Paste the copied item text below.')
    } catch {
      setHint('Clipboard access is unavailable. Paste your item below.')
    }
    setManual(true)
  }

  const actions = (
    <div className="flex flex-wrap items-center justify-center gap-2.5">
      <Button variant="primary" onClick={() => void paste()}><ClipboardPaste size={17} aria-hidden /> Paste item</Button>
      <FilePicker onFile={a.submitImage} />
    </div>
  )

  const editor = (
    <form
      className="flex w-full flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        submit(draft)
      }}
    >
      <label className="text-base font-semibold" htmlFor={id}>Item text</label>
      {hint && <p role="status" className="text-sm text-t-muted">{hint}</p>}
      <textarea
        id={id}
        autoFocus
        className="t-textarea min-h-44"
        value={draft}
        rows={8}
        placeholder="Paste the item description from the game…"
        onChange={(e) => {
          setDraft(e.target.value)
          setHint('')
        }}
        spellCheck={false}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!draft.trim()}>Appraise item</Button>
        <Button onClick={() => setManual(false)}>Cancel</Button>
      </div>
    </form>
  )

  if (a.hasItem) {
    return (
      <section
        {...handlers}
        aria-label="Replace item"
        className={cx('rounded-[14px] border bg-t-panel p-4', hot ? 'border-t-accent' : 'border-t-rule')}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="font-medium">{hot ? 'Release to scan' : 'Paste or drop another item'}</p>
            <PriceStatus prices={a.prices} loading={a.pricesLoading} />
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {!manual && actions}
            <AutoRead a={a} />
            <Button variant="ghost" onClick={a.reset}><X size={15} aria-hidden /> Clear</Button>
          </div>
        </div>
        {manual && <div className="mt-4 border-t border-t-rule pt-4">{editor}</div>}
      </section>
    )
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(340px,1fr)]">
      <section
        {...handlers}
        aria-label="Add an item"
        className="t-panel flex flex-col p-4 sm:p-5"
      >
        <div
          data-hot={hot}
          className={cx(
            'flex min-h-[310px] flex-1 flex-col items-center justify-center rounded-xl border border-dashed px-3 py-6 transition-colors sm:min-h-[342px] sm:px-7',
            hot ? 'border-t-accent bg-t-accent/10' : 'border-t-muted/40 bg-t-bg/40',
          )}
        >
          {manual ? editor : (
            <>
              <Ember />
              <h2 className="mt-2 text-center text-[21px] font-semibold tracking-tight text-t-text sm:text-2xl">
                {hot ? 'Release to scan' : 'Drop a screenshot here'}
              </h2>
              <p className="mt-2 mb-6 text-center text-sm text-t-muted">
                Or press <span className="whitespace-nowrap"><Kbd>Ctrl</Kbd> + <Kbd>V</Kbd></span> to paste an item.
              </p>
              {actions}
              <button
                type="button"
                onClick={() => submit(EXAMPLE)}
                className="mt-4 inline-flex items-center gap-1.5 rounded px-2 py-1 text-[13px] font-medium text-t-accent transition-colors hover:text-t-accent-hi"
              >
                Try an example <ArrowRight size={15} aria-hidden />
              </button>
            </>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 text-[13px] text-t-muted">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck aria-hidden size={16} className="shrink-0 text-t-faint" />
            Screenshots stay in your browser
          </span>
          {!manual && (
            <button type="button" className="inline-flex items-center gap-1.5 rounded transition-colors hover:text-t-text" onClick={() => { setHint(''); setManual(true) }}>
              <FileText size={15} aria-hidden /> Enter text manually
            </button>
          )}
        </div>
      </section>

      <aside className="t-panel flex flex-col p-5 sm:p-6">
        <h2 className="flex items-center gap-2.5 text-[17px] font-semibold tracking-tight">
          <BookOpen size={19} className="text-t-accent" aria-hidden /> Quick guide
        </h2>
        <ol className="my-6 flex flex-1 flex-col justify-center">
          <GuideStep index={1} title="Copy your item">
            Hover over an item in game and press <span className="whitespace-nowrap"><Kbd>Ctrl</Kbd> + <Kbd>C</Kbd></span>.
          </GuideStep>
          <GuideStep index={2} title="Bring it here">
            Paste the text anywhere on this page or upload a screenshot cropped to the tooltip.
          </GuideStep>
          <GuideStep index={3} title="Review your appraisal">
            Check modifier tiers, compare prices and see which crafts could add value.
          </GuideStep>
        </ol>
        {a.canAutoRead && (
          <div className="flex items-center justify-between gap-3 border-t border-t-rule pt-5">
            <div className="min-w-0">
              <h3 className="flex items-center gap-1.5 text-sm font-medium"><Zap aria-hidden className="text-t-accent" size={15} /> Auto-read</h3>
              <p className="mt-1 text-[13px] text-t-muted">Read copied items when you return to this tab.</p>
            </div>
            <AutoRead a={a} compact />
          </div>
        )}
      </aside>
    </div>
  )
}

function GuideStep({ index, title, children }: { index: number; title: string; children: ReactNode }) {
  return (
    <li className="relative flex gap-3.5 pb-5 last:pb-0">
      {index < 3 && <span aria-hidden className="absolute top-8 bottom-0 left-4 w-px bg-t-rule" />}
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-t-accent/20 bg-t-accent/10 text-sm font-semibold text-t-accent">{index}</span>
      <div className="pt-1">
        <h3 className="text-[15px] font-semibold text-t-text">{title}</h3>
        <p className="mt-1 text-[13.5px] leading-relaxed text-t-muted">{children}</p>
      </div>
    </li>
  )
}

function AutoRead({ a, compact = false }: { a: Appraisal; compact?: boolean }) {
  if (a.autoRead) return (
    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-t-up">
      <Check size={16} aria-hidden /> {compact ? 'On' : 'Auto-read on'}
    </span>
  )
  if (!a.canAutoRead) return null
  return (
    <Button size="sm" onClick={() => void a.enableAutoRead()} aria-label="Enable auto-read">
      {compact ? 'Enable' : 'Enable auto-read'}
    </Button>
  )
}

function PriceStatus({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  const age = priceAgeHours(prices)
  const stale = prices.isFallback || age === undefined || age > 7
  const detail = prices.isFallback ? 'Built-in estimates' : age === undefined ? 'Unknown age'
    : age < 1 ? 'Updated within the hour' : age < 48 ? `Updated ${Math.round(age)}h ago` : `Updated ${Math.round(age / 24)}d ago`
  return (
    <p className="text-[13px] text-t-muted" aria-live="polite">
      {loading ? 'Loading prices…' : <>{prices.source} · <span className={stale ? 'text-t-warn' : ''}>{detail}</span></>}
    </p>
  )
}

export function ScanProgress({ progress, status }: { progress: number; status: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100)
  return (
    <Panel title="Reading screenshot" actions={<span className="t-mono text-t-accent">{pct}%</span>}>
      <p className="text-t-text" aria-live="polite">{status || 'Working'}</p>
      <progress aria-label="Reading your screenshot" max={100} value={pct} className="mt-2 h-2 w-full accent-t-accent" />
      <p className="mt-2 text-[13px] text-t-muted">The first scan downloads about 10 MB of language data.</p>
    </Panel>
  )
}

export function SourcePane({ a }: { a: Appraisal }) {
  const { hot, handlers } = useDropTarget(a.submitImage)
  return (
    <Panel title="Item source" actions={<span className="text-[13px] text-t-muted">{a.imageUrl ? 'Screenshot' : 'Copied text'}</span>} dense>
      <div {...handlers} className={cx('px-5 py-4', hot && 'bg-t-accent/10')}>
        {a.imageUrl ? (
          <img src={a.imageUrl} alt="Your item screenshot" className="mx-auto max-h-56 w-full rounded-lg object-contain" />
        ) : (
          <p className="text-[13px] text-t-muted">Drop a screenshot or paste another item to replace this one.</p>
        )}
      </div>
      {!a.scan.busy && (a.scannedText || a.analysis) && <FixText a={a} />}
    </Panel>
  )
}

function FixText({ a }: { a: Appraisal }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  return (
    <div className="border-t border-t-rule">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm text-t-muted hover:text-t-text"
      >
        <ScanText size={16} aria-hidden /> Review item text
        <ChevronDown size={16} className={cx('ml-auto transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-5 pb-5">
          <label htmlFor={id} className="text-[13px] text-t-muted">Correct any inaccurate lines before checking again.</label>
          <textarea
            id={id}
            value={a.scannedText}
            onChange={(e) => a.setScannedText(e.target.value)}
            rows={12}
            spellCheck={false}
            className="t-textarea"
          />
          <Button variant="primary" onClick={a.reanalyse}>Re-check</Button>
        </div>
      )}
    </div>
  )
}

export function ErrorLine({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p role="alert" className="flex items-start gap-2 rounded-xl border border-t-down/40 bg-t-down/5 px-4 py-3 text-t-text">
      <CircleAlert aria-hidden className="mt-0.5 shrink-0 text-t-down" size={17} /> {message}
    </p>
  )
}
