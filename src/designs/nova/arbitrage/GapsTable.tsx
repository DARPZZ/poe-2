// Cross-source price gaps: the same currency priced differently by two sources; buy where it is cheaper.
import { motion } from 'motion/react'
import { Badge } from '../ui'
import { formatExalts } from '../../../lib/prices'
import type { crossSourceGaps } from '../../../lib/arbitrage'

export type Gap = ReturnType<typeof crossSourceGaps>[number]

export function GapsTable({ gaps, primary, alt, divineInExalts }: { gaps: Gap[]; primary: string; alt: string; divineInExalts?: number }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[34rem] border-separate border-spacing-y-1 text-sm">
        <caption className="sr-only">Currencies priced differently by {primary} and {alt}, largest gap first</caption>
        <thead>
          <tr className="text-left text-xs uppercase tracking-wider text-nova-muted">
            <th scope="col" className="px-3 py-2 font-medium">Currency</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{primary}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{alt}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Gap</th>
            <th scope="col" className="px-3 py-2 font-medium">Buy at</th>
          </tr>
        </thead>
        <tbody>
          {gaps.map((g, i) => {
            const primaryCheaper = g.buyAt === 'primary'
            return (
              <motion.tr
                key={g.id}
                layout
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.03, duration: 0.3 }}
                className="bg-nova-surface-2/50 transition-colors hover:bg-nova-surface-2"
              >
                <th scope="row" className="rounded-l-xl px-3 py-2.5 text-left font-medium text-nova-text">{g.name}</th>
                <td className={`px-3 py-2.5 text-right font-nova-mono ${primaryCheaper ? 'text-nova-up' : 'text-nova-muted'}`}>{formatExalts(g.primaryExalts, divineInExalts)}</td>
                <td className={`px-3 py-2.5 text-right font-nova-mono ${!primaryCheaper ? 'text-nova-up' : 'text-nova-muted'}`}>{formatExalts(g.altExalts, divineInExalts)}</td>
                <td className="px-3 py-2.5 text-right">
                  <Badge tone={g.gapPct >= 0.15 ? 'warn' : 'gold'}>{(g.gapPct * 100).toFixed(1)}%</Badge>
                </td>
                <td className="rounded-r-xl px-3 py-2.5 text-nova-text">{g.buyAt === 'primary' ? primary : alt}</td>
              </motion.tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
