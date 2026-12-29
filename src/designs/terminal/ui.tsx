import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { cx } from './styles'

/** Shared section with a title row and optional controls. `bodyClassName` styles the body wrapper (optional). */
export function Panel({ title, actions, children, className, id, dense, bodyClassName }: {
  title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string; dense?: boolean
  bodyClassName?: string
}) {
  return (
    <section id={id} className={cx('t-panel', className)}>
      {(title || actions) && (
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-t-rule-soft px-4 py-3.5 sm:px-5">
          {title ? <h2 className="t-title">{title}</h2> : <span />}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx(dense ? '' : 'p-4 sm:p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

export function Button({ children, onClick, variant = 'default', size = 'md', disabled, type = 'button', className, title, ...aria }: {
  children: ReactNode; onClick?: () => void; variant?: 'default' | 'primary' | 'ghost'; size?: 'sm' | 'md'
  disabled?: boolean; type?: 'button' | 'submit'; className?: string; title?: string
  'aria-label'?: string; 'aria-pressed'?: boolean; 'aria-expanded'?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cx(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-semibold transition-colors duration-150',
        'disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'min-h-8 px-3 py-1 text-[13px]' : 'min-h-10 px-4 py-2 text-sm',
        variant === 'primary' && 'border-t-accent bg-t-accent text-[#231409] enabled:hover:border-t-accent-hi enabled:hover:bg-t-accent-hi',
        variant === 'default' && 'border-t-rule bg-t-row text-t-text enabled:hover:border-t-faint',
        variant === 'ghost' && 'border-transparent text-t-muted enabled:hover:bg-t-row enabled:hover:text-t-text',
        aria['aria-pressed'] && variant !== 'primary' && 'border-t-accent text-t-accent',
        className,
      )}
      {...aria}
    >
      {children}
    </button>
  )
}

export function Toggle<T extends string>({ value, options, onChange, 'aria-label': label }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; 'aria-label': string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full items-center gap-0.5 rounded-[10px] border border-t-rule bg-[#101318] p-[3px]">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cx(
              'inline-flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] border px-3 text-[13px] font-medium transition-colors focus-visible:z-10',
              on ? 'border-t-accent/25 bg-t-accent/15 text-t-accent' : 'border-transparent text-t-muted hover:bg-t-row hover:text-t-text',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const TAG = {
  neutral: 'bg-t-row text-t-muted',
  accent: 'bg-t-accent/10 text-t-accent',
  up: 'bg-t-up/10 text-t-up',
  down: 'bg-t-down/10 text-t-down',
  warn: 'bg-t-warn/10 text-t-warn',
  magic: 'bg-t-magic/10 text-t-magic',
  rare: 'bg-t-rare/10 text-t-rare',
  unique: 'bg-t-unique/10 text-t-unique',
}
export function Tag({ children, tone = 'neutral' }: { children: ReactNode; tone?: keyof typeof TAG }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium leading-4', TAG[tone])}>
      {children}
    </span>
  )
}

const defaultFormat = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })

/** Mono tabular number. When `flash`, a short green/red tint marks a rise/fall (amber if `flashTone="accent"`). */
export function Num({ value, format = defaultFormat, className, flash = true, flashTone }: {
  value?: number; format?: (n: number) => string; className?: string; flash?: boolean; flashTone?: 'direction' | 'accent'
}) {
  const prev = useRef(value)
  const [pulse, setPulse] = useState<{ n: number; cls: string }>({ n: 0, cls: '' })
  useEffect(() => {
    const p = prev.current
    prev.current = value
    if (!flash || p === undefined || value === undefined || p === value || !Number.isFinite(p) || !Number.isFinite(value)) return
    const cls = flashTone === 'accent' ? 't-flash' : value > p ? 't-flash-up' : 't-flash-down'
    setPulse((s) => ({ n: s.n + 1, cls }))
  }, [value, flash, flashTone])
  const ok = value !== undefined && Number.isFinite(value)
  // The key remounts the span so the animation restarts on every change.
  return (
    <span key={pulse.n} className={cx('t-mono', pulse.cls, !ok && 'text-t-faint', className)}>
      {ok ? format(value) : '—'}
    </span>
  )
}

export function Change({ value, className }: { value?: number; className?: string }) {
  if (value === undefined || !Number.isFinite(value)) return <span className={cx('t-mono text-t-faint', className)}>—</span>
  const a = Math.abs(value * 100)
  const txt = `${a >= 10 ? a.toFixed(0) : a.toFixed(1)}%`
  const dir = Number(txt.slice(0, -1)) === 0 ? 0 : Math.sign(value)
  return (
    <span className={cx('t-mono whitespace-nowrap', dir > 0 ? 'text-t-up' : dir < 0 ? 'text-t-down' : 'text-t-muted', className)}>
      <span aria-hidden className="mr-0.5 text-[0.8em]">{dir > 0 ? '▲' : dir < 0 ? '▼' : '■'}</span>
      <span className="sr-only">{dir > 0 ? 'up ' : dir < 0 ? 'down ' : 'flat '}</span>
      {txt}
    </span>
  )
}

export function Spark({ values, width = 80, height = 20, className }: { values: number[]; width?: number; height?: number; className?: string }) {
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length < 2) return <svg width={width} height={height} className={className} aria-hidden />
  const lo = Math.min(...v)
  const span = Math.max(...v) - lo || 1
  const pts = v
    .map((x, i) => `${((i / (v.length - 1)) * (width - 1) + 0.5).toFixed(1)},${(height - 1.5 - ((x - lo) / span) * (height - 3)).toFixed(1)}`)
    .join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cx('block', className)} aria-hidden>
      <polyline
        points={pts}
        fill="none"
        strokeWidth={1}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        stroke={v[v.length - 1] >= v[0] ? 'var(--color-t-up)' : 'var(--color-t-down)'}
      />
    </svg>
  )
}

export function Bar({ value, tone = 'accent', label }: { value: number; tone?: 'accent' | 'up' | 'down' | 'muted'; label?: string }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  const bg = { accent: 'bg-t-accent', up: 'bg-t-up', down: 'bg-t-down', muted: 'bg-t-muted' }[tone]
  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full bg-t-rule">
      <div className={cx('h-full transition-[width] duration-150 ease-out', bg)} style={{ width: `${v * 100}%` }} />
    </div>
  )
}

export function KV({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cx('min-w-0', className)}>
      <div className="t-label truncate">{label}</div>
      <div className="t-mono mt-1 truncate text-base font-semibold leading-6 text-t-text">{value}</div>
      {hint && <div className="truncate text-[11px] leading-4 text-t-faint">{hint}</div>}
    </div>
  )
}

export function Empty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-xl bg-t-bg/40 px-5 py-7">
      <p className="text-base font-semibold text-t-text">{title}</p>
      {children && <div className="mt-1 max-w-prose text-t-muted">{children}</div>}
    </div>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-t-muted" role="status">
      <LoaderCircle size={16} className="animate-spin text-t-accent" aria-hidden /> {label}
    </p>
  )
}

export function Field({ label, htmlFor, hint, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="t-label">{label}</label>
        {hint && <span className="text-[11px] text-t-faint">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

/* ------------------------- extra (optional) ------------------------- */

/** Keyboard key cap, e.g. <Kbd>F1</Kbd>. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cx('t-kbd', className)}>{children}</kbd>
}

/** Status dot for market data. */
export function Dot({ tone = 'muted', live, className }: { tone?: 'up' | 'down' | 'accent' | 'warn' | 'muted'; live?: boolean; className?: string }) {
  const color = { up: 'text-t-up', down: 'text-t-down', accent: 'text-t-accent', warn: 'text-t-warn', muted: 'text-t-faint' }[tone]
  return <span aria-hidden className={cx('t-dot', color, live && 't-dot-live', className)} />
}

/** Text input styled for the terminal (all native input props pass through). */
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx('t-input', className)} />
}

/** Native select with a square caret (all native select props pass through). */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="t-select-wrap">
      <select {...rest} className={cx('t-select', className)}>{children}</select>
    </span>
  )
}
