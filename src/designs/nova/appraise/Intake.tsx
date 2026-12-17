// Getting an item in: drop hero, file picker, scan progress, text correction, errors, price status.
import { AnimatePresence, motion } from 'motion/react'
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { Appraisal } from '../../../hooks/useAppraisal'
import { priceAgeHours, type PriceSnapshot } from '../../../lib/prices'
import { Button, Card, Skeleton } from '../ui'
import { EASE, Kbd, cx } from './shared'

/* ---------- Drag and drop ---------- */

export function useDropTarget(onFile: (f: Blob) => void) {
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

/** Visually a button, really a label for a hidden file input (keyboard accessible via the input). */
export function FilePicker({ onFile, children, variant = 'ghost', className }: {
  onFile: (f: Blob) => void; children: ReactNode; variant?: 'ghost' | 'primary'; className?: string
}) {
  const id = useId()
  return (
    <>
      <input
        id={id}
        type="file"
        accept="image/*"
        className="peer sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
      <label
        htmlFor={id}
        className={cx(
          'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 font-medium transition-[background-color,transform,color] active:scale-[0.97] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-nova-accent-2',
          variant === 'primary'
            ? 'bg-gradient-to-r from-nova-accent to-nova-accent-2 text-white shadow-lg shadow-nova-accent/25 hover:-translate-y-px'
            : 'border border-nova-line text-nova-text hover:bg-nova-surface-2',
          className,
        )}
      >
        <svg viewBox="0 0 24 24" className="size-4" aria-hidden fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="9" cy="10" r="1.8" />
          <path d="M21 16l-5-5-9 9" />
        </svg>
        {children}
      </label>
    </>
  )
}

/** A frame with a slowly rotating conic-gradient border that glows while a file is dragged over it. */
export function GradientFrame({ hot, children, className, innerClassName }: {
  hot: boolean; children: ReactNode; className?: string; innerClassName?: string
}) {
  return (
    <motion.div
      animate={{ scale: hot ? 1.015 : 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={cx(
        'relative isolate overflow-hidden rounded-3xl p-[1.5px] transition-shadow duration-300',
        hot ? 'shadow-[0_0_80px_-10px] shadow-nova-accent-2/60' : 'shadow-[0_0_60px_-30px] shadow-nova-accent/50',
        className,
      )}
    >
      <motion.div
        aria-hidden
        className={cx('absolute -inset-[60%] -z-10 transition-opacity duration-300', hot ? 'opacity-100' : 'opacity-70')}
        style={{ background: 'conic-gradient(from 0deg, var(--color-nova-accent), var(--color-nova-accent-2), var(--color-nova-gold), var(--color-nova-accent), transparent 70%, var(--color-nova-accent))' }}
        animate={{ rotate: 360 }}
        transition={{ duration: hot ? 3 : 9, repeat: Infinity, ease: 'linear' }}
      />
      <div className={cx('relative h-full rounded-[calc(1.5rem-1.5px)] bg-nova-bg/92 backdrop-blur-xl', innerClassName)}>{children}</div>
    </motion.div>
  )
}

/* ---------- Empty state: the hero drop zone ---------- */

export function DropHero({ a }: { a: Appraisal }) {
  const { hot, handlers } = useDropTarget(a.submitImage)
  return (
    <section aria-labelledby="drop-title" className="flex flex-col gap-4">
      <div {...handlers} data-hot={hot}>
        <GradientFrame hot={hot} innerClassName="px-5 py-14 sm:px-10 sm:py-20">
          {/* drifting aurora blobs */}
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
            <motion.div
              className="absolute -left-20 -top-24 size-72 rounded-full bg-nova-accent/25 blur-3xl"
              animate={{ x: [0, 40, 0], y: [0, 20, 0] }}
              transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
            />
            <motion.div
              className="absolute -bottom-28 -right-16 size-80 rounded-full bg-nova-accent-2/20 blur-3xl"
              animate={{ x: [0, -30, 0], y: [0, -24, 0] }}
              transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
            />
          </div>

          <div className="relative mx-auto flex max-w-2xl flex-col items-center text-center">
            <motion.div
              aria-hidden
              animate={hot ? { y: -6, scale: 1.1 } : { y: [0, -6, 0], scale: 1 }}
              transition={hot ? { type: 'spring', stiffness: 300, damping: 18 } : { duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
              className="mb-6 grid size-16 place-items-center rounded-2xl border border-nova-line bg-nova-surface-2/80 shadow-lg shadow-nova-accent/20"
            >
              <svg viewBox="0 0 24 24" className="size-8 text-nova-accent-2" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 15V4m0 0l-4 4m4-4l4 4" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
            </motion.div>

            <h1 id="drop-title" className="text-4xl font-semibold tracking-tight text-nova-text sm:text-6xl">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={hot ? 'hot' : 'idle'}
                  initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }}
                  transition={{ duration: 0.25 }}
                  className="block bg-gradient-to-r from-nova-text via-nova-accent-2 to-nova-accent bg-clip-text text-transparent"
                >
                  {hot ? 'Let it go' : 'Appraise your loot'}
                </motion.span>
              </AnimatePresence>
            </h1>

            <p className="mt-5 max-w-lg text-base leading-relaxed text-nova-muted sm:text-lg">
              Hover an item in game and press <Kbd>Ctrl</Kbd> + <Kbd>C</Kbd>, then come back here and press{' '}
              <Kbd>Ctrl</Kbd> + <Kbd>V</Kbd>. We score it and tell you whether to sell, craft or vendor it.
            </p>

            <div className="mt-8 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row">
              {a.autoRead ? (
                <p className="inline-flex items-center gap-2 rounded-xl border border-nova-up/40 bg-nova-up/10 px-4 py-2.5 text-sm font-medium text-nova-up">
                  <span className="relative flex size-2">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-nova-up opacity-60" />
                    <span className="relative inline-flex size-2 rounded-full bg-nova-up" />
                  </span>
                  Auto-read is on: copy an item in game, then just switch back here.
                </p>
              ) : (
                a.canAutoRead && (
                  <Button onClick={() => void a.enableAutoRead()} className="min-h-11 w-full sm:w-auto">
                    Read copied items automatically
                  </Button>
                )
              )}
              <FilePicker onFile={a.submitImage} className="w-full sm:w-auto">Choose a screenshot</FilePicker>
            </div>
            <p className="mt-4 text-sm text-nova-muted">No copied text? Drop or paste a screenshot anywhere on this page.</p>
          </div>
        </GradientFrame>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ['Copied text', 'Exact and instant. Best results.'],
          ['Screenshots', 'Crop tightly to just the tooltip.'],
          ['Private', 'Runs in your browser. Images never leave your device.'],
        ].map(([t, d], i) => (
          <motion.div
            key={t}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 + i * 0.07, duration: 0.4, ease: EASE }}
            className="rounded-2xl border border-nova-line bg-nova-surface/50 px-4 py-3"
          >
            <p className="text-sm font-medium text-nova-text">{t}</p>
            <p className="text-sm text-nova-muted">{d}</p>
          </motion.div>
        ))}
      </div>

      <ErrorBanner message={a.error} />
    </section>
  )
}

/* ---------- Workbench sidebar: preview + actions ---------- */

export function SourcePanel({ a }: { a: Appraisal }) {
  const { hot, handlers } = useDropTarget(a.submitImage)
  return (
    <div className="flex flex-col gap-4">
      <div {...handlers} data-hot={hot}>
        <GradientFrame hot={hot} className="rounded-2xl" innerClassName="rounded-[calc(1rem-1.5px)] p-3">
          <AnimatePresence mode="wait" initial={false}>
            {a.imageUrl ? (
              <motion.img
                key={a.imageUrl}
                src={a.imageUrl}
                alt="Your item screenshot"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="mx-auto max-h-72 w-full rounded-xl object-contain"
              />
            ) : (
              <motion.div key="text" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3 px-2 py-5">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-nova-accent/15 text-nova-accent">
                  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M4 6h16M4 12h10M4 18h13" /></svg>
                </span>
                <p className="text-sm font-medium text-nova-text">Item text pasted from the game</p>
              </motion.div>
            )}
          </AnimatePresence>
        </GradientFrame>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={a.reset} variant="ghost" className="min-h-11 flex-1">Scan another item</Button>
        <FilePicker onFile={a.submitImage}>Use an image</FilePicker>
      </div>
      <p className="text-sm text-nova-muted">
        Copy another item in game and press <Kbd>Ctrl</Kbd>+<Kbd>V</Kbd> to swap it, or drop an image here.
      </p>
      {!a.scan.busy && (a.scannedText || a.analysis) && <FixText a={a} />}
    </div>
  )
}

/* ---------- OCR progress + skeleton ---------- */

export function ScanProgress({ progress, status }: { progress: number; status: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100)
  return (
    <div className="flex flex-col gap-5" aria-label="Scanning">
      <Card glow>
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-nova-muted">Reading your screenshot</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-nova-text" aria-live="polite">{status || 'Working'}…</p>
          </div>
          <p aria-hidden className="bg-gradient-to-r from-nova-accent to-nova-accent-2 bg-clip-text font-nova-mono text-4xl font-semibold tabular-nums text-transparent">
            {pct}%
          </p>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${pct}% – ${status}`}
          aria-label="Reading your screenshot"
          className="relative mt-4 h-2.5 overflow-hidden rounded-full bg-nova-surface-2"
        >
          <motion.div
            className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-nova-accent to-nova-accent-2"
            initial={{ width: '3%' }}
            animate={{ width: `${Math.max(3, pct)}%` }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
          >
            <motion.span
              aria-hidden
              className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent"
              animate={{ x: ['-100%', '300%'] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
            />
          </motion.div>
        </div>
        <p className="mt-3 text-sm text-nova-muted">The first scan downloads the text reader (about 10 MB). Later scans are quick.</p>
      </Card>

      {/* Placeholder of the result layout */}
      <div aria-hidden className="grid gap-5 md:grid-cols-[1fr_auto]">
        <div className="flex flex-col gap-3 rounded-2xl border border-nova-line bg-nova-surface/40 p-5">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="mt-2 h-7 w-28 rounded-full" />
        </div>
        <Skeleton className="mx-auto size-36 rounded-full" />
      </div>
      <div aria-hidden className="flex flex-col gap-3 rounded-2xl border border-nova-line bg-nova-surface/40 p-5">
        {[90, 75, 82, 60].map((w) => (
          <div key={w} style={{ width: `${w}%` }}><Skeleton className="h-5" /></div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Correct the scanned text ---------- */

export function FixText({ a }: { a: Appraisal }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const panelId = `${id}-panel`
  return (
    <div className="overflow-hidden rounded-2xl border border-nova-line bg-nova-surface/60">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left font-medium text-nova-text hover:bg-nova-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-nova-accent-2"
      >
        Fix misread text
        <motion.span aria-hidden animate={{ rotate: open ? 45 : 0 }} className="text-xl leading-none text-nova-accent-2">+</motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <div className="flex flex-col gap-3 border-t border-nova-line p-4">
              <label htmlFor={id} className="text-sm text-nova-muted">
                The scanner can misread letters and numbers. Correct the text below, then re-check.
              </label>
              <textarea
                id={id}
                value={a.scannedText}
                onChange={(e) => a.setScannedText(e.target.value)}
                rows={10}
                spellCheck={false}
                className="w-full resize-y rounded-xl border border-nova-line bg-nova-bg/70 p-3 font-nova-mono text-sm leading-relaxed text-nova-text outline-none focus:border-nova-accent-2 focus:ring-2 focus:ring-nova-accent-2/30"
              />
              <Button onClick={a.reanalyse}>Re-check</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/* ---------- Errors ---------- */

export function ErrorBanner({ message }: { message?: string }) {
  return (
    <AnimatePresence>
      {message && (
        <motion.p
          role="alert"
          initial={{ opacity: 0, y: -6, height: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto', x: [0, -6, 6, -3, 3, 0] }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.4 }}
          className="overflow-hidden rounded-2xl border border-nova-down/40 bg-nova-down/10 px-4 py-3 text-nova-text"
        >
          <strong className="font-semibold text-nova-down">Couldn't read that. </strong>
          {message}
        </motion.p>
      )}
    </AnimatePresence>
  )
}

/* ---------- Price source + age ---------- */

export function PriceStatus({ prices, loading }: { prices: PriceSnapshot; loading: boolean }) {
  const age = priceAgeHours(prices)
  let detail: string
  if (loading) detail = 'loading prices'
  else if (prices.isFallback) detail = 'estimates, not live'
  else if (age === undefined) detail = 'age unknown'
  else detail = age < 1 ? 'updated under 1h ago' : `updated ${Math.round(age)}h ago`
  const live = !loading && !prices.isFallback
  return (
    <p
      className="inline-flex max-w-full flex-wrap items-center gap-x-2 rounded-full border border-nova-line bg-nova-surface/70 px-3.5 py-1.5 text-sm backdrop-blur"
      aria-live="polite"
    >
      <span className="relative flex size-2" aria-hidden>
        {live && <span className="absolute inline-flex size-full animate-ping rounded-full bg-nova-up opacity-50" />}
        <span className={cx('relative inline-flex size-2 rounded-full', live ? 'bg-nova-up' : loading ? 'animate-pulse bg-nova-accent-2' : 'bg-nova-muted')} />
      </span>
      <span className="text-nova-text">Prices: {prices.source}</span>
      <span className="text-nova-muted">({detail})</span>
    </p>
  )
}
