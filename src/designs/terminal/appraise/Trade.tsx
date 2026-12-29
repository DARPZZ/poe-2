// "Trade check": opens the official trade site pre-filled with this item's mods.
import { ArrowUpRight } from 'lucide-react'
import { useState } from 'react'
import { TRADE_HOME, usePriceCheck } from '../../../hooks/usePriceCheck'
import type { PriceSnapshot } from '../../../lib/prices'
import type { TradeBreadth } from '../../../lib/trade-link'
import type { Analysis } from '../../../lib/types'
import { Button, Panel, Toggle } from '../ui'

const BREADTHS: { value: TradeBreadth; label: string; hint: string }[] = [
  { value: 'exact', label: 'Exact', hint: 'All your mods at ~90% of your rolls, same base type. Closest matches, fewest listings.' },
  { value: 'similar', label: 'Similar', hint: 'Your best mods at ~75% of your rolls, filler mods unticked. More listings to compare.' },
  { value: 'broad', label: 'Broad', hint: 'Only your top 2–3 mods at ~60%, any base of this kind. Most listings, a rough price floor.' },
]

export function TradePane({ analysis, prices }: { analysis: Analysis; prices: PriceSnapshot }) {
  const { priceCheck, busy, failed } = usePriceCheck()
  const [breadth, setBreadth] = useState<TradeBreadth>('similar')
  const current = BREADTHS.find((b) => b.value === breadth) ?? BREADTHS[1]

  return (
    <Panel id="trade-check" className="scroll-mt-32" title={<span id="trade-h">Trade check</span>}>
      <div role="group" aria-labelledby="trade-h">
        <Toggle aria-label="Search breadth" value={breadth} options={BREADTHS.map(({ value, label }) => ({ value, label }))} onChange={setBreadth} />
        <p className="mt-3 text-[13px] leading-relaxed text-t-muted" aria-live="polite">{current.hint}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void priceCheck(analysis.item, prices.isFallback ? undefined : prices.league, { breadth, assessments: analysis.mods })}
          >
            {busy ? 'Opening search…' : 'Search trade'} <ArrowUpRight size={16} aria-hidden />
          </Button>
          <a href={TRADE_HOME} target="_blank" rel="noopener noreferrer" className="text-[13px] text-t-accent underline decoration-t-accent/50 underline-offset-2 hover:decoration-t-accent">
            Trade home
          </a>
        </div>
        {failed && (
          <p role="alert" className="mt-2 text-[13px] text-t-down">
            Couldn't build a search for this item, so the plain trade site opened instead.
          </p>
        )}
        {analysis.tradeTips.length > 0 && (
          <ul className="mt-4 space-y-2 border-t border-t-rule pt-4 text-[13px] text-t-text">
            {analysis.tradeTips.map((t) => (
              <li key={t} className="flex gap-2"><span aria-hidden className="t-mono text-t-faint">•</span>{t}</li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  )
}
