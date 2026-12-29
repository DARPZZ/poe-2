// One whole-item trade plan with its source rates, volume and copyable instructions.
import { AnimatePresence, motion } from 'motion/react'
import { useId, useState } from 'react'
import { useTradePlan } from '../../../hooks/useTradePlan'
import { Badge, Button } from '../ui'
import { currencyName, formatRoi, MAX_VOLUME_SHARE, type Flip } from '../../../lib/arbitrage'
import { PathDiagram } from './PathDiagram'

function percent(fraction: number) {
  return fraction > 0 && fraction < 0.0001 ? '<0.01%' : fraction.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 2 })
}

export function LoopCard({ loop, rank, budget }: { loop: Flip; rank: number; budget: number }) {
  const { plan, error, steps, offers, toggleOffers, editOffer, copy, copied, failed } = useTradePlan(loop, budget)
  const startName = currencyName(loop.path[0])
  const [open, setOpen] = useState(rank === 0)
  const stepsId = useId()
  const route = loop.path.map(currencyName).join(' → ')
  const label = plan ? `${route}, estimated gain of ${plan.profit} ${startName} (${formatRoi(plan.roi)} ROI)` : route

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
        <div className="flex flex-wrap items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-nova-surface-2 font-nova-mono text-xs text-nova-muted">#{rank + 1}</span>
          <Badge tone="neutral">{loop.legs.length} trades</Badge>
          {loop.suspicious && (
            <Badge tone="warn">
              <span aria-hidden>⚠</span> Suspicious
            </Badge>
          )}
        </div>
        {plan && (
          <div className="min-w-0 sm:text-right" aria-live="polite">
            <div className={`text-xl font-semibold ${plan.profit > 0 ? 'text-nova-up' : plan.profit < 0 ? 'text-nova-down' : 'text-nova-warn'}`}>
              <span className="font-nova-mono">{plan.profit > 0 ? '+' : ''}{plan.profit.toLocaleString()}</span> {startName}
            </div>
            <div className="text-xs text-nova-muted">{offers ? 'Offer check' : 'Estimated profit'} · {formatRoi(plan.roi)} ROI</div>
          </div>
        )}
      </header>

      <div className="relative mb-4 rounded-xl bg-nova-surface-2/60 p-3 text-sm text-nova-muted">
        {plan ? (
          <>Trade <span className="font-nova-mono font-semibold text-nova-text">{plan.start.toLocaleString()}</span> {startName}
            {' → '}<span className="font-nova-mono font-semibold text-nova-gold">{plan.end.toLocaleString()}</span> {startName}</>
        ) : <span className="text-nova-warn">{open ? 'Check the trade amounts below.' : error}</span>}
      </div>

      <p className="mb-2 text-xs text-nova-muted">{offers ? 'Historical averages for reference' : `Average rates before the ${percent(loop.feePerTrade)} spread allowance per trade`}</p>
      <PathDiagram legs={loop.legs} name={currencyName} label={route} />

      {loop.suspicious && (
        <p className="relative mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
          The quoted rates imply an unusually large return. Check for outdated or distorted prices.
        </p>
      )}

      <p className="relative mt-3 text-xs text-nova-muted">
        {plan?.maxVolumeShare !== undefined && <>The largest trade by volume share uses {percent(plan.maxVolumeShare)} of reported volume. </>}
        {plan?.maxVolumeShare !== undefined && plan.maxVolumeShare > MAX_VOLUME_SHARE && <span className="text-nova-warn">Above the search limit. </span>}
        {plan?.unknownVolume && <span className="text-nova-warn">Volume is unknown for at least one trade.</span>}
      </p>

      <div className="relative mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="subtle" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={open && plan ? stepsId : undefined}>
          <span aria-hidden className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>
          <span>{open ? 'Hide steps' : 'Show steps'}</span>
        </Button>
        <Button variant="ghost" size="sm" aria-pressed={!!offers} onClick={() => { toggleOffers(); setOpen(true) }}>
          {offers ? 'Reset to estimate' : 'Check offers'}
        </Button>
        <Button variant="ghost" size="sm" disabled={!plan} onClick={copy} aria-label="Copy step-by-step instructions">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={copied ? 'y' : 'n'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}>
              {copied ? '✓ Copied' : 'Copy steps'}
            </motion.span>
          </AnimatePresence>
        </Button>
      </div>

      {failed && <p role="alert" className="mt-2 text-sm text-nova-warn">Clipboard unavailable. Select the trade details to copy them.</p>}
      {open && offers && (
        <div className="relative mt-3 text-sm text-nova-muted">
          <p>Enter the total amounts offered in game. No extra spread is deducted.</p>
          {loop.legs.map((leg, index) => (
            <div key={leg.from} className="mt-3 grid grid-cols-2 gap-3">
              {(['give', 'get'] as const).map((field) => {
                const name = currencyName(field === 'give' ? leg.from : leg.to)
                return (
                  <label key={field} className="flex min-w-0 flex-col gap-1">
                    <span className="grow">{field === 'give' ? 'Give' : 'Get'} {name}</span>
                    <input
                      aria-label={`Trade ${index + 1} ${field} ${name}`}
                      className="h-8 w-full rounded-lg border border-nova-line bg-nova-bg px-2 font-nova-mono text-nova-text"
                      inputMode="numeric"
                      value={offers[index][field]}
                      onChange={(e) => editOffer(index, field, e.target.value)}
                    />
                  </label>
                )
              })}
            </div>
          ))}
          {error && <p role="alert" className="mt-2 text-nova-warn">{error}</p>}
        </div>
      )}
      <AnimatePresence initial={false}>
        {open && plan && (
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
                {i < plan.trades.length && (
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-nova-accent/15 font-nova-mono text-[11px] text-nova-accent">{i + 1}</span>
                )}
                <span className="text-nova-text/90">{s}</span>
              </li>
            ))}
          </motion.ol>
        )}
      </AnimatePresence>
    </motion.article>
  )
}
