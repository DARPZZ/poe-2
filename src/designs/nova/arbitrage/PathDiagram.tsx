// Animated loop diagram: currency nodes joined by arrows that draw in one after another, rate on each arrow.
import { motion } from 'motion/react'
import { Fragment } from 'react'

export interface DiagramLeg {
  from: string
  to: string
  rate: number
}

export function formatRate(r: number): string {
  if (!Number.isFinite(r)) return '?'
  const a = Math.abs(r)
  const digits = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 5
  const s = r.toFixed(digits)
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s
}

function initials(name: string): string {
  const words = name.replace(/['’]s\b/g, '').split(/\s+/).filter((w) => w && !/^(of|the|orb)$/i.test(w))
  const pick = words.length ? words : name.split(/\s+/)
  return pick.slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')
}

const NODE_TONES = [
  'from-nova-gold/30 to-nova-gold/5 text-nova-gold ring-nova-gold/40',
  'from-nova-accent/30 to-nova-accent/5 text-nova-accent ring-nova-accent/40',
  'from-nova-accent-2/30 to-nova-accent-2/5 text-nova-accent-2 ring-nova-accent-2/40',
  'from-nova-up/30 to-nova-up/5 text-nova-up ring-nova-up/40',
]

function Node({ name, tone, delay, start }: { name: string; tone: number; delay: number; start?: boolean }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 22, delay }}
      className="flex w-16 shrink-0 flex-col items-center gap-1.5 sm:w-20"
    >
      <div
        className={`relative grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br font-nova-mono text-sm font-semibold ring-1 sm:h-12 sm:w-12 ${NODE_TONES[tone % NODE_TONES.length]}`}
        aria-hidden
      >
        {initials(name)}
        {start && <span className="absolute -inset-1 rounded-full ring-1 ring-nova-gold/30 motion-safe:animate-ping [animation-duration:2.4s]" />}
      </div>
      <span className="line-clamp-2 text-center text-[11px] leading-tight text-nova-muted sm:text-xs">{name}</span>
    </motion.div>
  )
}

function Arrow({ rate, delay, fromName, toName }: { rate: number; delay: number; fromName: string; toName: string }) {
  return (
    <div className="flex min-w-14 flex-1 flex-col items-center pt-1.5 sm:min-w-20" aria-hidden>
      <motion.span
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: delay + 0.25, duration: 0.3 }}
        className="mb-0.5 whitespace-nowrap font-nova-mono text-[11px] text-nova-text/90 sm:text-xs"
        title={`1 ${fromName} → ${formatRate(rate)} ${toName}`}
      >
        ×{formatRate(rate)}
      </motion.span>
      <svg viewBox="0 0 100 12" preserveAspectRatio="none" className="h-3 w-full overflow-visible">
        <defs>
          <linearGradient id="nova-arb-arrow" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="var(--color-nova-accent)" />
            <stop offset="100%" stopColor="var(--color-nova-accent-2)" />
          </linearGradient>
        </defs>
        <motion.path
          d="M2 6 L94 6"
          fill="none"
          stroke="url(#nova-arb-arrow)"
          strokeWidth={2}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ delay, duration: 0.45, ease: 'easeOut' }}
        />
        <motion.path
          d="M88 1 L97 6 L88 11"
          fill="none"
          stroke="var(--color-nova-accent-2)"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: delay + 0.4, duration: 0.2 }}
        />
      </svg>
    </div>
  )
}

/** `legs` drive the diagram; the closing node (back to the start) is drawn from the last leg's `to`. */
export function PathDiagram({ legs, name, label }: { legs: DiagramLeg[]; name: (id: string) => string; label: string }) {
  if (!legs.length) return null
  const nodes = [legs[0].from, ...legs.map((l) => l.to)]
  const step = 0.32
  return (
    <figure className="m-0" aria-label={label}>
      <div className="flex items-start overflow-x-auto pb-1 [scrollbar-width:thin]">
        {nodes.map((id, i) => (
          <Fragment key={`${id}-${i}`}>
            {i > 0 && <Arrow rate={legs[i - 1].rate} delay={0.1 + (i - 1) * step} fromName={name(legs[i - 1].from)} toName={name(id)} />}
            <Node name={name(id)} tone={i === nodes.length - 1 && id === nodes[0] ? 0 : i} delay={0.05 + i * step} start={i === 0} />
          </Fragment>
        ))}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  )
}
