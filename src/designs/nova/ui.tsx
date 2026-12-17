// Nova shared UI building blocks. Props are the contract (see CONTRACT.md); visuals may evolve.
// Extra exports beyond the contract: GradientText, Kbd, Tooltip, Spinner, Meter, Stat, cx.
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Shared motion curves so every page moves the same way. */
export const EASE = [0.22, 1, 0.36, 1] as const
export const SPRING = { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 } as const

/** Writes the pointer position into --mx / --my so the CSS spotlight follows it, without React re-renders. */
function trackPointer(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget
  const r = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${e.clientX - r.left}px`)
  el.style.setProperty('--my', `${e.clientY - r.top}px`)
}

export function Card({ children, className, glow, delay = 0, as = 'section', lift = true, id, 'aria-labelledby': labelledBy }: {
  children: ReactNode; className?: string; glow?: boolean; delay?: number; as?: 'section' | 'div' | 'article'
  /** Lift slightly on hover (default true). Turn off for large form cards. */
  lift?: boolean; id?: string; 'aria-labelledby'?: string
}) {
  const M = motion[as]
  return (
    <M
      id={id}
      aria-labelledby={labelledBy}
      initial={{ opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      whileHover={lift ? { y: -2 } : undefined}
      transition={{ duration: 0.5, delay, ease: EASE }}
      onPointerMove={trackPointer}
      className={cx('nova-card nova-glass rounded-2xl p-5 sm:p-6', glow && 'nova-card-glow', className)}
    >
      {glow && <span aria-hidden className="nova-ring" />}
      {children}
    </M>
  )
}

export function CardTitle({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="text-base font-semibold tracking-tight text-nova-text sm:text-lg">{children}</h2>
      {aside && <div className="text-sm text-nova-muted">{aside}</div>}
    </div>
  )
}

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span role={label ? 'status' : undefined} aria-label={label} className={cx('inline-block size-4 animate-nova-spin rounded-full border-2 border-current border-r-transparent', className)} />
  )
}

export function Button({ children, onClick, variant = 'primary', size = 'md', disabled, type = 'button', className, loading, title, ...aria }: {
  children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'subtle'; size?: 'sm' | 'md'
  disabled?: boolean; type?: 'button' | 'submit'; className?: string; 'aria-label'?: string; 'aria-pressed'?: boolean
  /** Shows a spinner and disables the button. */
  loading?: boolean; title?: string; 'aria-expanded'?: boolean; 'aria-controls'?: string
}) {
  const off = disabled || loading
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={off}
      title={title}
      aria-busy={loading || undefined}
      whileHover={off ? undefined : { y: -1 }}
      whileTap={off ? undefined : { scale: 0.96 }}
      transition={SPRING}
      className={cx(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition-[background-color,color,border-color,box-shadow] duration-200 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-[0.95rem]',
        variant === 'primary' && 'nova-btn-primary',
        variant === 'ghost' && 'border border-white/10 bg-white/[0.03] text-nova-text hover:border-white/20 hover:bg-white/[0.07]',
        variant === 'subtle' && 'text-nova-muted hover:bg-white/[0.06] hover:text-nova-text',
        aria['aria-pressed'] && variant !== 'primary' && 'border-nova-accent/50 bg-nova-accent/15 text-nova-text',
        className,
      )}
      {...aria}
    >
      {loading && <Spinner className="size-3.5" />}
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </motion.button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, 'aria-label': label, size = 'md', className }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; 'aria-label': string
  size?: 'sm' | 'md'; className?: string
}) {
  const uid = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  // Arrow keys move between options, like a native radio group.
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const n = (i + step + options.length) % options.length
    onChange(options[n].value)
    refs.current[n]?.focus()
  }
  return (
    <div role="group" aria-label={label} className={cx('relative inline-flex rounded-xl border border-white/[0.07] bg-black/30 p-1 shadow-[inset_0_1px_2px_rgb(0_0_0/0.4)]', className)}>
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cx(
              'relative rounded-lg font-medium transition-colors duration-200',
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
              on ? 'text-nova-text' : 'text-nova-muted hover:text-nova-text',
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${uid}`}
                className="absolute inset-0 rounded-lg border border-white/10 bg-gradient-to-b from-white/[0.12] to-white/[0.04] shadow-[0_4px_14px_-6px_rgb(139_92_246/0.6)]"
                transition={SPRING}
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

const TONES = {
  neutral: 'bg-white/[0.06] text-nova-muted ring-white/10',
  accent: 'bg-nova-accent/15 text-nova-accent-soft ring-nova-accent/30',
  up: 'bg-nova-up/12 text-nova-up ring-nova-up/25',
  down: 'bg-nova-down/12 text-nova-down ring-nova-down/25',
  gold: 'bg-nova-gold/12 text-nova-gold ring-nova-gold/25',
  warn: 'bg-nova-warn/12 text-nova-warn ring-nova-warn/25',
}
export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: keyof typeof TONES; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
      {children}
    </span>
  )
}

export function AnimatedNumber({ value, format = (n) => String(Math.round(n)), className, duration = 0.7 }: {
  value: number; format?: (n: number) => string; className?: string; duration?: number
}) {
  const reduce = useReducedMotion()
  const mv = useMotionValue(value)
  const text = useTransform(mv, (n) => format(n))
  useEffect(() => {
    if (reduce || !Number.isFinite(value)) {
      mv.set(value)
      return
    }
    const c = animate(mv, value, { duration, ease: EASE })
    return () => c.stop()
  }, [mv, value, reduce, duration])
  return <motion.span className={cx('tabular-nums', className)}>{text}</motion.span>
}

export function Delta({ value, className, pill }: { value?: number; className?: string; /** Render as a tinted pill. */ pill?: boolean }) {
  if (value === undefined || !Number.isFinite(value)) return <span className={cx('text-nova-muted', className)}>–</span>
  const up = value > 0
  const down = value < 0
  const pct = Math.abs(value * 100)
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 font-medium tabular-nums',
        up ? 'text-nova-up' : down ? 'text-nova-down' : 'text-nova-muted',
        pill && 'rounded-full px-2 py-0.5 text-xs ring-1 ring-inset',
        pill && (up ? 'bg-nova-up/12 ring-nova-up/25' : down ? 'bg-nova-down/12 ring-nova-down/25' : 'bg-white/5 ring-white/10'),
        className,
      )}
    >
      <span aria-hidden className="text-[0.7em]">{up ? '▲' : down ? '▼' : '•'}</span>
      <span>
        <span className="sr-only">{up ? 'up ' : down ? 'down ' : ''}</span>
        {up ? '+' : down ? '−' : ''}{pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%
      </span>
    </span>
  )
}

export function Sparkline({ values, className, width = 96, height = 28, fill = true }: {
  values: number[]; className?: string; width?: number; height?: number; /** Soft gradient under the line (default true). */ fill?: boolean
}) {
  const gid = useId().replace(/:/g, '')
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length < 2) return <svg width={width} height={height} className={className} aria-hidden />
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  const span = hi - lo || 1
  const pts = v.map((x, i) => [(i / (v.length - 1)) * width, height - 3 - ((x - lo) / span) * (height - 6)] as const)
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const up = v[v.length - 1] >= v[0]
  const color = up ? 'var(--color-nova-up)' : 'var(--color-nova-down)'
  const [ex, ey] = pts[pts.length - 1]
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cx('overflow-visible', className)} aria-hidden>
      {fill && (
        <>
          <defs>
            <linearGradient id={`spk-${gid}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <motion.path
            d={`${d} L${width},${height} L0,${height} Z`}
            fill={`url(#spk-${gid})`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.35 }}
          />
        </>
      )}
      <motion.path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: EASE }}
      />
      <motion.circle cx={ex} cy={ey} r={2.25} fill={color} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.8, ...SPRING }} />
    </svg>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('nova-shimmer rounded-lg', className ?? 'h-4 w-full')} />
}

export function Stagger({ children, className, gap = 0.05, delay = 0 }: { children: ReactNode; className?: string; gap?: number; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: gap, delayChildren: delay } } }}
    >
      {children}
    </motion.div>
  )
}
export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      variants={{ hidden: { opacity: 0, y: 10, scale: 0.98 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.45, ease: EASE } } }}
    >
      {children}
    </motion.div>
  )
}

export function EmptyState({ title, children, icon }: { title: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.4, ease: EASE }}
      className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 bg-white/[0.015] px-6 py-10 text-center"
    >
      <div aria-hidden className="relative mb-4 grid size-12 place-items-center">
        <span className="absolute inset-0 rounded-full bg-gradient-to-br from-nova-accent/40 to-nova-accent-2/30 blur-lg" />
        <span className="relative grid size-12 place-items-center rounded-full border border-white/10 bg-nova-surface text-nova-accent-soft">
          {icon ?? (
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round">
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
            </svg>
          )}
        </span>
      </div>
      <p className="font-medium text-nova-text">{title}</p>
      {children && <div className="mt-2 max-w-md text-sm text-nova-muted">{children}</div>}
    </motion.div>
  )
}

export function GradientText({ children, className, tone = 'aurora' }: { children: ReactNode; className?: string; tone?: 'aurora' | 'gold' }) {
  return <span className={cx(tone === 'gold' ? 'nova-gradient-text-gold' : 'nova-gradient-text', className)}>{children}</span>
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; /** Small label above the title. */ eyebrow?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
      <div>
        {eyebrow && (
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: EASE }}
            className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-nova-accent-soft"
          >
            {eyebrow}
          </motion.p>
        )}
        <motion.h1
          initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.6, ease: EASE }}
          className="text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl"
        >
          <GradientText>{title}</GradientText>
        </motion.h1>
        {subtitle && (
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: EASE }}
            className="mt-3 max-w-2xl text-pretty text-nova-muted"
          >
            {subtitle}
          </motion.p>
        )}
      </div>
      {actions && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.15 }} className="flex flex-wrap gap-2">
          {actions}
        </motion.div>
      )}
    </header>
  )
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cx('nova-mono inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-white/15 border-b-white/25 bg-white/[0.06] px-1.5 text-[0.7rem] text-nova-muted', className)}>
      {children}
    </kbd>
  )
}

/** Hover / focus tooltip. Wrap the trigger element; the tooltip is linked with aria-describedby. */
export function Tooltip({ content, children, side = 'top', className }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom'; className?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span
      className={cx('relative inline-flex', className)}
      aria-describedby={open ? id : undefined}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && (
          <motion.span
            id={id}
            role="tooltip"
            initial={{ opacity: 0, y: side === 'top' ? 4 : -4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.15, ease: EASE }}
            className={cx(
              'nova-glass-strong pointer-events-none absolute left-1/2 z-50 w-max max-w-64 -translate-x-1/2 rounded-lg px-2.5 py-1.5 text-xs leading-snug text-nova-text shadow-xl',
              side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            )}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

/** Horizontal bar that fills to `value` (0..1). Good for confidence / probability. */
export function Meter({ value, tone = 'accent', className, label }: { value: number; tone?: 'accent' | 'up' | 'down' | 'gold'; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  const bar = {
    accent: 'from-nova-accent to-nova-accent-2',
    up: 'from-emerald-500 to-nova-up',
    down: 'from-rose-500 to-nova-down',
    gold: 'from-amber-500 to-nova-gold',
  }[tone]
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      className={cx('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]', className)}
    >
      <motion.div
        className={cx('h-full origin-left rounded-full bg-gradient-to-r', bar)}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: v }}
        transition={{ duration: 0.8, ease: EASE }}
      />
    </div>
  )
}

/** Label + big number tile. */
export function Stat({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-white/[0.06] bg-white/[0.025] p-4', className)}>
      <div className="text-xs font-medium uppercase tracking-wider text-nova-muted">{label}</div>
      <div className="nova-mono mt-1.5 text-2xl font-semibold text-nova-text">{value}</div>
      {hint && <div className="mt-1 text-xs text-nova-muted">{hint}</div>}
    </div>
  )
}
