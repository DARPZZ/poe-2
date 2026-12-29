import type { Analysis, ModAssessment, Rarity } from '../../../lib/types'
import { Panel, Tag } from '../ui'
import { cx } from '../styles'

const RARITY_COLOR: Partial<Record<Rarity, string>> = {
  Normal: 'var(--color-t-normal)',
  Magic: 'var(--color-t-magic)',
  Rare: 'var(--color-t-rare)',
  Unique: 'var(--color-t-unique)',
}

const RATING: Record<ModAssessment['rating'], string> = {
  great: 'text-t-accent',
  good: 'text-t-up',
  ok: 'text-t-text',
  filler: 'text-t-faint',
  unknown: 'text-t-faint',
}

export function ItemPane({ analysis }: { analysis: Analysis }) {
  const { item } = analysis
  const unassessed = item.implicits.filter((mod) => !analysis.mods.some((m) => m.mod.kind === 'implicit' && m.mod.text === mod.text))
  const color = RARITY_COLOR[item.rarity] ?? 'var(--color-t-text)'
  const title = item.name ?? item.baseType ?? 'Unnamed item'
  const subtitle = item.name ? item.baseType : undefined
  const props: [string, string | number][] = []
  if (item.itemClass !== 'Unknown') props.push(['Class', item.itemClass])
  if (item.rarity !== 'Unknown') props.push(['Rarity', item.rarity])
  if (item.itemLevel) props.push(['Item level', item.itemLevel])
  if (item.quality) props.push(['Quality', `+${item.quality}%`])
  if (item.sockets) props.push(['Sockets', item.sockets])

  return (
    <Panel dense>
      <article aria-labelledby="item-name">
        <header className="border-b border-t-rule p-5">
          <h2 id="item-name" className="break-words text-[21px] font-semibold tracking-tight" style={{ color }}>{title}</h2>
          {subtitle && <p className="mt-1 text-[14px] text-t-muted">{subtitle}</p>}
          {props.length > 0 && (
            <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
              {props.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-t-muted">{k}</dt>
                  <dd className="mt-0.5 text-sm font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </header>
        {unassessed.length > 0 && (
          <ul className="border-b border-t-rule px-5 py-3" aria-label="Implicit modifiers">
            {unassessed.map((m, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-2 text-sm text-t-magic">
                {m.text} <span className="text-xs text-t-muted">Implicit</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4">
          <h3 className="text-[15px] font-semibold">Modifiers</h3>
          <span className="text-xs text-t-muted">Tier 1 is strongest</span>
        </div>
        {analysis.mods.length === 0 ? (
          <p className="px-5 py-4 text-sm text-t-muted">No modifiers were assessed.</p>
        ) : (
          <ul className="divide-y divide-t-rule-soft px-5" aria-label="Assessed modifiers">
            {analysis.mods.map((m, i) => <ModLine key={i} m={m} />)}
          </ul>
        )}
      </article>
    </Panel>
  )
}

function ModLine({ m }: { m: ModAssessment }) {
  const kind = m.mod.kind === 'unknown' ? 'Unknown slot' : m.mod.kind
  const roll = m.rollQuality !== undefined ? Math.max(0, Math.min(100, m.rollQuality)) : undefined
  return (
    <li className="space-y-1.5 py-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {m.mod.tier && <Tag tone={m.mod.tier === 1 ? 'accent' : 'neutral'}>T{m.mod.tier}</Tag>}
        <span className="capitalize text-t-muted">{kind}</span>
        {m.mod.fractured && <Tag tone="warn">Fractured</Tag>}
        {m.mod.desecrated && <Tag tone="down">Desecrated</Tag>}
        <span className={cx('ml-auto font-medium capitalize', RATING[m.rating])}>{m.rating}</span>
      </div>
      <p className="text-sm font-medium text-t-magic">{m.mod.text}</p>
      <p className="text-[13px] leading-relaxed text-t-muted">{m.comment}</p>
      {roll !== undefined && (
        <div className="flex items-center gap-3 text-xs text-t-muted">
          <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-t-rule">
            <span className={cx('block h-full rounded-full bg-current', RATING[m.rating])} style={{ width: `${roll}%` }} />
          </span>
          <span className="t-mono">{Math.round(roll)}% roll</span>
        </div>
      )}
    </li>
  )
}
