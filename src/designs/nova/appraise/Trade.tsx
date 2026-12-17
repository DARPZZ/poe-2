// "Check the market": opens the official trade site pre-filled with this item's mods.
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { TRADE_HOME, usePriceCheck } from '../../../hooks/usePriceCheck'
import type { PriceSnapshot } from '../../../lib/prices'
import type { TradeBreadth } from '../../../lib/trade-link'
import type { Analysis } from '../../../lib/types'
import { Button, Card, CardTitle, Segmented } from '../ui'

const BREADTHS: { value: TradeBreadth; label: string; hint: string }[] = [
  { value: 'exact', label: 'Exact', hint: 'Exact: all your mods at ~90% of your rolls, same base type — closest matches, fewest listings.' },
  { value: 'similar', label: 'Similar', hint: 'Similar: your best mods at ~75% of your rolls, filler mods unticked — more listings to compare.' },
  { value: 'broad', label: 'Broad', hint: 'Broad: only your top 2–3 mods at ~60%, any base of this kind — the most listings, a rough price floor.' },
]

export function TradeBlock({ analysis, prices, delay }: { analysis: Analysis; prices: PriceSnapshot; delay: number }) {
  const { priceCheck, busy, failed } = usePriceCheck()
  const [breadth, setBreadth] = useState<TradeBreadth>('similar')
  const current = BREADTHS.find((b) => b.value === breadth) ?? BREADTHS[1]

  return (
    <Card delay={delay} className="scroll-mt-24">
      <div id="trade-check" className="scroll-mt-24" role="group" aria-labelledby="trade-h">
        <CardTitle id="trade-h">Check the market</CardTitle>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm text-nova-muted" aria-hidden>Search</span>
          <Segmented
            aria-label="Search breadth"
            value={breadth}
            options={BREADTHS.map(({ value, label }) => ({ value, label }))}
            onChange={setBreadth}
          />
        </div>
        <div className="mt-2 min-h-10" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={current.value}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="text-sm text-nova-muted"
            >
              {current.hint}
            </motion.p>
          </AnimatePresence>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4">
          <Button
            disabled={busy}
            className="min-h-11"
            onClick={() => void priceCheck(analysis.item, prices.isFallback ? undefined : prices.league, { breadth, assessments: analysis.mods })}
          >
            {busy ? (
              <>
                <motion.span aria-hidden className="size-4 rounded-full border-2 border-white/40 border-t-white" animate={{ rotate: 360 }} transition={{ duration: 0.8, repeat: Infinity, ease: 'linear' }} />
                Opening trade search…
              </>
            ) : 'Price check this item'}
          </Button>
          <a
            href={TRADE_HOME}
            target="_blank"
            rel="noopener noreferrer"
            className="text-nova-text underline decoration-nova-accent-2 decoration-2 underline-offset-4 hover:text-nova-accent-2 focus-visible:outline-2 focus-visible:outline-nova-accent-2"
          >
            Open the trade site
          </a>
        </div>

        {failed && (
          <p role="alert" className="mt-3 text-sm text-nova-down">
            Couldn't build a search for this item, so the plain trade site opened instead.
          </p>
        )}

        {analysis.tradeTips.length > 0 && (
          <ul className="mt-5 space-y-2">
            {analysis.tradeTips.map((t) => (
              <li key={t} className="flex gap-3 text-nova-text">
                <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-nova-accent-2" />
                {t}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
