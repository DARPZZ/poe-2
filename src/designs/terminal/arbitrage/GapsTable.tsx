// Reference prices from two sources, expressed in Exalted Orbs.
import { Tag } from '../ui'
import { formatExalts } from '../../../lib/prices'
import type { CrossSourceGap } from '../../../lib/arbitrage'
import { CurrencyIcon } from '../CurrencyIcon'

export function GapsTable({ gaps, primary, alt }: { gaps: CrossSourceGap[]; primary: string; alt: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="t-table min-w-[36rem]">
        <caption className="sr-only">Currencies priced differently by {primary} and {alt}, largest gap first</caption>
        <thead>
          <tr>
            <th scope="col" className="left-0 z-[2] border-r border-t-rule">Currency</th>
            <th scope="col" className="num">{primary}</th>
            <th scope="col" className="num">{alt}</th>
            <th scope="col" className="num">Gap</th>
            <th scope="col">Lower estimate</th>
          </tr>
        </thead>
        <tbody>
          {gaps.map((g) => {
            const primaryCheaper = g.buyAt === 'primary'
            return (
              <tr key={g.id} className="group">
                <td className="sticky left-0 z-[1] border-r border-t-rule bg-t-panel group-hover:bg-t-row">
                  <span className="mr-2 align-middle"><CurrencyIcon id={g.id} size={24} /></span>
                  <span className="text-t-text">{g.name}</span>
                </td>
                <td className={`num ${primaryCheaper ? 'text-t-text' : 'text-t-muted'}`}>{formatExalts(g.primaryExalts)}</td>
                <td className={`num ${!primaryCheaper ? 'text-t-text' : 'text-t-muted'}`}>{formatExalts(g.altExalts)}</td>
                <td className="num">
                  <Tag tone={g.gapPct >= 0.15 ? 'warn' : 'neutral'}>{(g.gapPct * 100).toFixed(1)}%</Tag>
                </td>
                <td className="text-t-text">{primaryCheaper ? primary : alt}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
