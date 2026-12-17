// One arbitrage loop: diagram, profit, calculator, liquidity hint and copyable step-by-step instructions.
import { AnimatePresence, motion } from 'motion/react'
import { useId, useState } from 'react'
import { AnimatedNumber, Badge, Button } from '../ui'
import { currencyName, describeLoop, type ArbLoop } from '../../../lib/arbitrage'
import { PathDiagram, formatRate } from './PathDiagram'

function fmtAmount(n: number): string {
  if (!Number.isFinite(n)) return '?'
  const a = Math.abs(n)
  return n.toLocaleString(undefined, { maximumFractionDigits: a >= 1000 ? 0 : a >= 10 ? 2 : 4 })
}

export function LoopCard({ loop, rank }: { loop: ArbLoop; rank: number }) {
  const start = loop.legs[0]?.from ?? loop.path[0]
  const startName = currencyName(start)
  const defaultAmount = loop.startAmountHint && loop.startAmountHint > 0 ? Math.round(loop.startAmountHint * 100) / 100 : 10
  const [amountText, setAmountText] = useState(String(defaultAmount))
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(rank === 0)
  const inputId = useId()
  const stepsId = useId()

  const parsed = Number(amountText.replace(',', '.'))
  const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  const end = amount * loop.net
  const gain = end - amount
  const steps = describeLoop(loop, amount || defaultAmount)
  const names = loop.legs.map((l) => currencyName(l.from)).concat(currencyName(loop.legs[loop.legs.length - 1]?.to ?? start))
  const label = `Trade loop: ${names.join(' to ')}, profit ${(loop.profitPct * 100).toFixed(2)} percent after fees`
  const bottleneck = loop.bottleneckVolume
  const thin = bottleneck !== undefined && amount > 0 && amount > bottleneck * 0.1

  async function copy() {
    const text = [`${names.join(' → ')} (+${(loop.profitPct * 100).toFixed(2)}% after fees)`, ...steps.map((s, i) => `${i + 1}. ${s}`)].join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard blocked: nothing useful to do */
    }
  }

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
      whileHover={{ y: -3 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28, delay: Math.min(rank, 8) * 0.05 }}
      aria-label={label}
      className={`group relative overflow-hidden rounded-2xl border bg-nova-surface/70 p-5 backdrop-blur-xl transition-shadow hover:shadow-[0_12px_40px_-12px] ${
        loop.suspicious ? 'border-amber-400/40 hover:shadow-amber-400/25' : 'border-nova-line hover:shadow-nova-accent/40'
      }`}
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-nova-accent/10 blur-3xl transition-opacity group-hover:opacity-100 md:opacity-60" />

      <header className="relative mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-nova-surface-2 font-nova-mono text-xs text-nova-muted">#{rank + 1}</span>
          <Badge tone="neutral">{loop.legs.length} trades</Badge>
          {loop.suspicious && (
            <Badge tone="warn">
              <span aria-hidden>⚠</span> Suspicious
            </Badge>
          )}
        </div>
        <div className="text-right">
          <div className="font-nova-mono text-2xl font-semibold text-nova-up">
            +<AnimatedNumber value={loop.profitPct * 100} format={(n) => n.toFixed(2)} />%
          </div>
          <div className="text-xs text-nova-muted">after fees · gross ×{formatRate(loop.gross)}</div>
        </div>
      </header>

      <PathDiagram legs={loop.legs} name={currencyName} label={label} />

      {loop.suspicious && (
        <p className="relative mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          One of these rates looks off (thin volume or an outlier). It may be a stale listing or a price-fix trap; check every step in-game before committing.
        </p>
      )}

      <div className="relative mt-4 grid gap-3 rounded-xl bg-nova-surface-2/60 p-3 sm:grid-cols-[auto_1fr] sm:items-center">
        <label htmlFor={inputId} className="flex items-center gap-2 text-sm text-nova-muted">
          With
          <input
            id={inputId}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="w-20 rounded-lg border border-nova-line bg-nova-bg/60 px-2 py-1 text-right font-nova-mono text-nova-text outline-none focus-visible:border-nova-accent-2 focus-visible:ring-2 focus-visible:ring-nova-accent-2/30"
          />
          <span className="text-nova-text">{startName}</span>
        </label>
        <p className="text-sm text-nova-muted sm:text-right" aria-live="polite">
          you end with{' '}
          <AnimatedNumber value={end} format={fmtAmount} className="font-nova-mono font-semibold text-nova-gold" /> {startName}
          {amount > 0 && (
            <>
              {' '}
              (<AnimatedNumber value={gain} format={(n) => `${n >= 0 ? '+' : ''}${fmtAmount(n)}`} className={`font-nova-mono ${gain >= 0 ? 'text-nova-up' : 'text-nova-down'}`} />)
            </>
          )}
        </p>
      </div>

      <p className={`relative mt-2 text-xs ${thin ? 'text-amber-300' : 'text-nova-muted'}`}>
        {bottleneck !== undefined
          ? <>Liquidity: the thinnest step traded about <span className="font-nova-mono">{fmtAmount(bottleneck)}</span> {startName}-equivalent in the source window.{thin ? ' Your amount is large compared to that; expect worse rates as you fill.' : ' Small amounts should fill near these rates.'}</>
          : 'Liquidity unknown for at least one step; start small.'}
      </p>

      <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="subtle" size="sm" onClick={() => setOpen((o) => !o)} aria-pressed={open}>
          <span aria-hidden className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
          <span>{open ? 'Hide steps' : 'Show steps'}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={copy} aria-label="Copy step-by-step instructions">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={copied ? 'y' : 'n'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}>
              {copied ? '✓ Copied' : 'Copy steps'}
            </motion.span>
          </AnimatePresence>
        </Button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.ol
            id={stepsId}
            key="steps"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="relative mt-3 space-y-2 overflow-hidden text-sm"
          >
            {steps.map((s, i) => (
              <li key={i} className="flex gap-3 rounded-lg px-1">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-nova-accent/15 font-nova-mono text-[11px] text-nova-accent">{i + 1}</span>
                <span className="text-nova-text/90">{s}</span>
              </li>
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </motion.article>
  )
}
