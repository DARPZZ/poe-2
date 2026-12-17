// Small helpers shared by the Nova Appraise page.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatExalts } from '../../../lib/prices'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export const EASE = [0.22, 1, 0.36, 1] as const

/** Signed price with a real minus sign, e.g. "+40 ex" / "−12 ex". */
export function signedExalts(n: number, div: number | undefined) {
  if (Math.abs(n) < 0.005) return '±0 ex'
  return `${n > 0 ? '+' : '−'}${formatExalts(Math.abs(n), div)}`
}

export function ProfitTag({ n, div, suffix = true }: { n: number; div: number | undefined; suffix?: boolean }) {
  const gain = n >= 0.005
  const loss = n <= -0.005
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 whitespace-nowrap">
      <span className={cx('font-nova-mono font-semibold tabular-nums', gain ? 'text-nova-up' : loss ? 'text-nova-down' : 'text-nova-muted')}>
        {signedExalts(n, div)}
      </span>
      {suffix && <span className="text-sm text-nova-muted">{gain ? 'gain' : loss ? 'loss' : 'no change'} vs selling now</span>}
    </span>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-md border border-nova-line bg-nova-surface-2 px-1.5 py-0.5 font-nova-mono text-[0.85em] text-nova-text shadow-[inset_0_-2px_0_rgb(0_0_0/0.35)]">
      {children}
    </kbd>
  )
}

/** Small uppercase label above a value. */
export function Label({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return <p id={id} className={cx('text-xs font-medium uppercase tracking-[0.14em] text-nova-muted', className)}>{children}</p>
}

/** Copy-to-clipboard button with an animated check-mark confirmation. */
export function CopyButton({ text, label = 'Copy', doneLabel = 'Copied', srDone }: { text: string; label?: string; doneLabel?: string; srDone: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard blocked: the text is visible and selectable, so fail quietly.
    }
  }

  return (
    <>
      <motion.button
        type="button"
        onClick={() => void copy()}
        whileTap={{ scale: 0.95 }}
        animate={copied ? { boxShadow: ['0 0 0 0 rgb(52 211 153 / 0.55)', '0 0 0 10px rgb(52 211 153 / 0)'] } : { boxShadow: '0 0 0 0 rgb(52 211 153 / 0)' }}
        transition={{ duration: 0.6 }}
        className={cx(
          'relative inline-flex min-h-11 min-w-28 items-center justify-center gap-2 overflow-hidden rounded-xl px-4 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nova-accent-2',
          copied ? 'bg-nova-up/20 text-nova-up' : 'bg-gradient-to-r from-nova-accent to-nova-accent-2 text-white shadow-lg shadow-nova-accent/25',
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {copied ? (
            <motion.span key="done" className="inline-flex items-center gap-1.5" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.2 }}>
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                <motion.path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"
                  initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35, ease: 'easeOut' }} />
              </svg>
              {doneLabel}
            </motion.span>
          ) : (
            <motion.span key="idle" className="inline-flex items-center gap-1.5" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.2 }}>
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden fill="none" stroke="currentColor" strokeWidth={2}>
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path d="M5 15V6a2 2 0 0 1 2-2h9" />
              </svg>
              {label}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
      <span aria-live="polite" className="sr-only">{copied ? srDone : ''}</span>
    </>
  )
}

/** Scroll smoothly to an element by id without touching the hash (the hash is the router). */
export function scrollToId(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  el.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  const target = el.hasAttribute('tabindex') ? el : el.querySelector<HTMLElement>('button, a, [tabindex]')
  target?.focus({ preventScroll: true })
}
