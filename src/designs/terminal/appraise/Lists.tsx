// Crafting supplies and recommended affixes.
import { getCurrency } from '../../../data/currency'
import { formatExalts, type PriceSnapshot } from '../../../lib/prices'
import type { Analysis, ShoppingItem } from '../../../lib/types'
import { CurrencyIcon } from '../CurrencyIcon'
import { Num, Panel, Tag } from '../ui'

export function ShoppingPane({ items, prices }: { items: ShoppingItem[]; prices: PriceSnapshot }) {
  if (items.length === 0) return null
  const costOf = (it: ShoppingItem) => {
    const each = prices.exalts[it.currency]
    return each === undefined ? undefined : each * it.count
  }
  const total = items.filter((it) => !it.optional).reduce((sum, it) => sum + (costOf(it) ?? 0), 0)
  const optionalTotal = items.filter((it) => it.optional).reduce((sum, it) => sum + (costOf(it) ?? 0), 0)
  const fmt = (n: number) => formatExalts(n, prices.divineInExalts)
  return (
    <Panel title="Shopping list" actions={<span className="text-[13px] text-t-muted">Required <Num value={total} format={fmt} className="ml-1 font-medium text-t-accent" /></span>} dense>
      <ul className="divide-y divide-t-rule-soft px-5">
        {items.map((it) => {
          const each = prices.exalts[it.currency]
          const cost = costOf(it)
          return (
            <li key={it.currency} className="flex items-start gap-3 py-4">
              <CurrencyIcon id={it.currency} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <h3 className="text-sm font-medium">{it.count} × {getCurrency(it.currency)?.name ?? it.currency}</h3>
                  <span className="t-mono text-sm">{cost !== undefined ? fmt(cost) : '—'}</span>
                </div>
                <p className="mt-1 text-[13px] text-t-muted">{it.why}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-t-muted">
                  {it.optional && <Tag>Optional</Tag>}
                  {each !== undefined && it.count > 1 && <span>{fmt(each)} each</span>}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {optionalTotal > 0 && (
        <p className="flex justify-between gap-2 border-t border-t-rule px-5 py-3 text-sm text-t-muted">
          Optional supplies <span className="t-mono">+{fmt(optionalTotal)}</span>
        </p>
      )}
    </Panel>
  )
}

export function TargetsPane({ targets }: { targets: Analysis['targetMods'] }) {
  if (targets.length === 0) return null
  return (
    <Panel title="Modifiers to aim for" dense>
      <ul className="divide-y divide-t-rule-soft px-5">
        {targets.map((t) => (
          <li key={t.def.id} className="space-y-1 py-4">
            <p className="text-xs capitalize text-t-muted">{t.def.kind}</p>
            <p className="text-sm font-medium text-t-magic">{t.def.template}</p>
            <p className="text-[13px] text-t-muted">{t.reason}</p>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
