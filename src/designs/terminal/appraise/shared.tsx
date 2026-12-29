// Small helpers shared by the Terminal Appraise page.
import { Check, Copy, ImageUp } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { formatExalts } from '../../../lib/prices'
import { Button } from '../ui'
import { cx } from '../styles'

/** Signed price with a real minus sign, e.g. "+40 ex" / "−12 ex". */
function signedExalts(n: number, div: number | undefined) {
  if (Math.abs(n) < 0.005) return '±0 ex'
  return `${n > 0 ? '+' : '−'}${formatExalts(Math.abs(n), div)}`
}

const plTone = (n: number | undefined) =>
  n === undefined ? 'text-t-faint' : n >= 0.005 ? 'text-t-up' : n <= -0.005 ? 'text-t-down' : 'text-t-muted'

/** Profit / loss figure, green or red, with a screen-reader word. */
export function PL({ n, div, className }: { n: number | undefined; div: number | undefined; className?: string }) {
  if (n === undefined || !Number.isFinite(n)) return <span className={cx('t-mono text-t-faint', className)}>—</span>
  const word = n >= 0.005 ? 'gain' : n <= -0.005 ? 'loss' : 'no change'
  return (
    <span className={cx('t-mono whitespace-nowrap', plTone(n), className)}>
      {signedExalts(n, div)}
      <span className="sr-only"> {word} versus selling now</span>
    </span>
  )
}

/** One label / value row inside a key-value strip. */
export function Row({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-3 border-b border-t-rule-soft py-2 last:border-b-0', className)}>
      <dt className="text-[13px] text-t-muted">{label}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  )
}

/** Copy-to-clipboard button; the label switches to COPIED briefly. */
export function CopyButton({ text, label = 'Copy', srDone }: { text: string; label?: string; srDone: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard blocked: the text is visible and selectable, so fail quietly.
    }
  }
  return (
    <>
      <Button variant={copied ? 'default' : 'primary'} onClick={() => void copy()} className={cx('min-w-24', copied && 'text-t-up')}>
        {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
        {copied ? 'Copied' : label}
      </Button>
      <span aria-live="polite" className="sr-only">{copied ? srDone : ''}</span>
    </>
  )
}

export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-t-accent underline decoration-t-accent/50 underline-offset-2 hover:decoration-t-accent">
      {children}
    </button>
  )
}

export function FilePicker({ onFile }: { onFile: (f: Blob) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onFile(f)
          e.target.value = ''
        }}
      />
      <Button onClick={() => input.current?.click()}><ImageUp size={17} aria-hidden /> Upload image</Button>
    </>
  )
}
