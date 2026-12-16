import type { Analysis } from '../lib/types'
import type { PriceSnapshot } from '../lib/prices'
import { usePriceCheck } from '../hooks/usePriceCheck'
import { AffixSlots } from './AffixSlots'
import { CraftPlan } from './CraftPlan'
import { ModList } from './ModList'
import { ScoreGauge, VerdictStamp } from './ScoreGauge'
import { SectionTitle } from './SectionTitle'

const TRADE_URL = 'https://www.pathofexile.com/trade2/search/poe2'

export function Results({ analysis, prices }: { analysis: Analysis; prices: PriceSnapshot }) {
  const a = analysis
  const check = usePriceCheck()
  const hasAffixes = a.item.rarity === 'Rare' || a.item.rarity === 'Magic' || a.item.rarity === 'Normal'
  const title = a.item.name ?? a.item.baseType ?? 'Unnamed item'
  return (
    <article aria-labelledby="appraisal-title" className="sheet sheet-margin space-y-10 p-4 sm:p-6 sm:pr-7" aria-live="polite">
      <header>
        <p className="text-sm text-ink-soft">Appraisal of</p>
        <h2 id="appraisal-title" className="text-3xl font-medium tracking-[-0.01em] sm:text-4xl">{title}</h2>
        {a.item.name && a.item.baseType && <p className="mt-1 italic text-ink-soft">{a.item.baseType}</p>}

        <div className="mt-6 flex flex-wrap items-start justify-between gap-x-8 gap-y-6 border-y border-ink/70 py-5">
          <ScoreGauge score={a.score} />
          <VerdictStamp verdict={a.verdict} />
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            {a.archetype && <p className="text-lg font-semibold">{a.archetype}</p>}
            {a.summary && <p className="max-w-[62ch]">{a.summary}</p>}
          </div>
          {hasAffixes && (
            <div>
              <h3 className="mb-1 text-base">Affix slots</h3>
              <AffixSlots item={a.item} openPrefixes={a.openPrefixes} openSuffixes={a.openSuffixes} />
            </div>
          )}
        </div>
      </header>

      {a.warnings.length > 0 && (
        <section aria-labelledby="warn-title" className="border-2 border-oxblood/70 px-4 py-3">
          <h2 id="warn-title" className="mb-1 text-lg text-oxblood">Before you craft</h2>
          <ul className="list-disc space-y-1 pl-5 marker:text-oxblood">
            {a.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </section>
      )}

      <CraftPlan steps={a.steps} prices={prices} />
      <ModList mods={a.mods} />

      <div className="grid gap-10 xl:grid-cols-2 xl:gap-8">
        {a.targetMods.length > 0 && (
          <section aria-labelledby="aim-title">
            <SectionTitle id="aim-title">Mods to aim for</SectionTitle>
            <ol className="space-y-3">
              {a.targetMods.map((t, i) => (
                <li key={t.def.id + i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2">
                  <span className="font-mono text-sm text-ink-soft" title={t.def.kind === 'prefix' ? 'Prefix' : 'Suffix'}>
                    <span aria-hidden="true">{t.def.kind === 'prefix' ? 'P' : 'S'}</span>
                    <span className="sr-only">{t.def.kind === 'prefix' ? 'Prefix' : 'Suffix'}</span>
                  </span>
                  <div>
                    <p>{t.def.template}</p>
                    <p className="text-sm text-ink-soft">{t.reason}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section aria-labelledby="trade-title">
          <SectionTitle id="trade-title">Pricing it</SectionTitle>
          {a.tradeTips.length > 0 ? (
            <ul className="mb-4 list-disc space-y-1.5 pl-5 marker:text-ink-soft">
              {a.tradeTips.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          ) : (
            <p className="mb-4 text-ink-soft">Search for items with the same base and similar mod values to see what they list for.</p>
          )}
          <div className="flex flex-wrap items-start gap-3">
            <button type="button" className="btn" disabled={check.busy}
              onClick={() => void check.priceCheck(a.item, prices.isFallback ? undefined : prices.league)}>
              {check.busy ? 'Building search…' : 'Price check this item'}
              <span className="sr-only"> (opens the trade site in a new tab)</span>
            </button>
            <a href={TRADE_URL} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">
              Open the trade site
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
          {check.failed && <p className="mt-2 text-sm text-oxblood">Couldn't build the search; opened the plain trade site instead.</p>}
        </section>
      </div>
    </article>
  )
}

export function EmptyResults() {
  return (
    <div className="sheet sheet-margin p-4 sm:p-6 sm:pl-16">
      <h2 className="text-2xl font-medium">No item on the desk yet</h2>
      <div className="ruled mt-4 min-h-56 max-w-[60ch] text-ink-soft">
        <p>Upload a picture of your item and this page fills in:</p>
        <p>a score and a stamped verdict,</p>
        <p>a priced crafting plan with a running total,</p>
        <p>and a line-by-line grade for every modifier.</p>
      </div>
    </div>
  )
}
