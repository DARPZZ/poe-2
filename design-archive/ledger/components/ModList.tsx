import type { ModAssessment } from '../lib/types'
import { SectionTitle } from './SectionTitle'

export const RATING_META: Record<ModAssessment['rating'], { label: string; tone: string }> = {
  great: { label: 'Great', tone: 'text-oxblood font-semibold' },
  good: { label: 'Good', tone: 'text-verdigris font-semibold' },
  ok: { label: 'Okay', tone: 'text-ink' },
  filler: { label: 'Filler', tone: 'text-ink-soft' },
  unknown: { label: 'Unknown', tone: 'text-ink-soft italic' },
}

function slot(a: ModAssessment): { short: string; long: string } {
  switch (a.mod.kind) {
    case 'prefix': return { short: 'P', long: 'Prefix' }
    case 'suffix': return { short: 'S', long: 'Suffix' }
    case 'implicit': return { short: 'Imp', long: 'Implicit' }
    case 'enchant': return { short: 'Enc', long: 'Enchant' }
    case 'rune': return { short: 'Rune', long: 'Rune' }
    default: return { short: '?', long: 'Unknown slot' }
  }
}

export function ModList({ mods }: { mods: ModAssessment[] }) {
  if (mods.length === 0) return null
  return (
    <section aria-labelledby="mods-title">
      <SectionTitle id="mods-title">Modifier ledger</SectionTitle>
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Each modifier with its slot, tier, grade and comment</caption>
        <thead>
          <tr className="text-sm text-ink-soft">
            <th scope="col" className="w-10 pb-1 font-normal"><abbr title="Prefix or suffix" className="no-underline">P/S</abbr></th>
            <th scope="col" className="w-12 pb-1 font-normal">Tier</th>
            <th scope="col" className="pb-1 font-normal">Modifier</th>
            <th scope="col" className="w-16 pb-1 text-right font-normal">Grade</th>
          </tr>
        </thead>
        <tbody>
          {mods.map((a, i) => {
            const r = RATING_META[a.rating]
            const sl = slot(a)
            return (
              <tr key={i} className="border-t border-rule-blue align-top">
                <td className="py-2.5 pr-2 font-mono text-sm">
                  <abbr title={sl.long} className="no-underline">{sl.short}</abbr>
                </td>
                <td className="py-2.5 pr-2 font-mono text-sm tabular-nums">
                  {a.mod.tier !== undefined ? `T${a.mod.tier}` : <span className="text-ink-soft" aria-label="unknown">—</span>}
                </td>
                <th scope="row" className="py-2.5 pr-3 font-normal">
                  <span className={a.mod.desecrated ? 'italic' : undefined}>{a.mod.text}</span>
                  {a.mod.fractured && <span className="ml-1.5 text-sm italic text-ink-soft">(fractured)</span>}
                  {a.comment && <span className="mt-0.5 block text-sm text-ink-soft">{a.comment}</span>}
                  {a.rollQuality !== undefined && (
                    <span className="mt-1.5 flex items-center gap-2">
                      <span className="relative block h-[3px] w-28 bg-rule" aria-hidden="true">
                        <span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${Math.round(a.rollQuality)}%` }} />
                      </span>
                      <span className="font-mono text-xs text-ink-soft tabular-nums">roll {Math.round(a.rollQuality)}% of range</span>
                    </span>
                  )}
                </th>
                <td className={`py-2.5 text-right text-sm ${r.tone}`}>{r.label}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
