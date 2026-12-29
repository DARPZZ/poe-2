import { TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { biggestMovers, type CurrencyTrend, type MarketUnit } from '../../../lib/market'
import { CurrencyIcon } from '../CurrencyIcon'
import { Change, Panel, Toggle } from '../ui'
import { cx } from '../styles'
import { dir, fmtPrice } from './helpers'

interface ListProps {
  trends: CurrencyTrend[]
  unit: MarketUnit
  onPick: (trend: CurrencyTrend) => void
}


export function Movers({ trends, unit, onPick }: ListProps) {
  const [win, setWin] = useState<'24h' | '7d'>('24h')
  const movers = biggestMovers(trends, 10, win)
  const val = (t: CurrencyTrend) => (win === '24h' ? t.change24h : t.change7d) ?? 0
  const max = Math.max(0.0001, ...movers.map((t) => Math.abs(val(t))))

  return (
    <Panel
      id="mk-movers"
      dense
      title={<span id="movers-h" className="flex items-center gap-2"><TrendingUp size={18} aria-hidden className="text-t-accent" />Biggest movers</span>}
      actions={
        <Toggle
          aria-label="Mover window"
          value={win}
          onChange={setWin}
          options={[
            { value: '24h', label: '24h' },
            { value: '7d', label: '7d' },
          ]}
        />
      }
    >
      {movers.length === 0 ? (
        <p className="p-5 text-sm text-t-muted">More history is needed for a {win === '24h' ? '24-hour' : '7-day'} comparison.</p>
      ) : (
        <ol className="grid grid-cols-1 gap-x-6 lg:grid-cols-2" aria-labelledby="movers-h">
          {movers.map((t, i) => {
            const v = val(t)
            const d = dir(v)
            return (
              <li key={t.id} className="border-t border-t-rule-soft">
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-3 text-left text-[13px] transition-colors hover:bg-t-row sm:gap-3 sm:px-5 sm:text-sm"
                  onClick={() => onPick(t)}
                  title={t.name}
                >
                  <span className="t-mono hidden w-4 text-t-faint sm:block">{i + 1}</span>
                  <CurrencyIcon id={t.id} size={26} />
                  <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                  <span className="t-mono text-t-muted">{fmtPrice(t.current, unit)}</span>
                  <span className="relative w-[4.75rem] text-right sm:w-24">
                    <span className="absolute inset-y-0 right-0 hidden w-full rounded sm:block" aria-hidden>
                      <span
                        className={cx('absolute inset-y-0 right-0 rounded', d === 'up' ? 'bg-t-up/10' : d === 'down' ? 'bg-t-down/10' : 'bg-t-row')}
                        style={{ width: `${(Math.abs(v) / max) * 100}%` }}
                      />
                    </span>
                    <Change value={v} className="relative font-medium" />
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}
