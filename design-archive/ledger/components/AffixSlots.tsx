import type { ParsedItem } from '../lib/types'

function Row({ label, filled, open }: { label: string; filled: number; open: number }) {
  return (
    <div className="grid grid-cols-[5.5rem_auto_1fr] items-center gap-3 border-b border-rule-blue py-1.5 last:border-b-0">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="contents">
        <span className="flex gap-1" role="img" aria-label={`${filled} used, ${open} open`}>
          {Array.from({ length: filled }, (_, i) => (
            <span key={`f${i}`} className="h-3.5 w-3.5 border border-ink bg-ink" />
          ))}
          {Array.from({ length: open }, (_, i) => (
            <span key={`o${i}`} className="h-3.5 w-3.5 border border-ink bg-transparent" />
          ))}
        </span>
        <span className="font-mono text-sm tabular-nums">{open > 0 ? `${open} open` : 'full'}</span>
      </dd>
    </div>
  )
}

export function AffixSlots({ item, openPrefixes, openSuffixes }: { item: ParsedItem; openPrefixes: number; openSuffixes: number }) {
  const p = item.explicits.filter((m) => m.kind === 'prefix').length
  const s = item.explicits.filter((m) => m.kind === 'suffix').length
  return (
    <dl className="max-w-sm">
      <Row label="Prefixes" filled={p} open={Math.max(0, openPrefixes)} />
      <Row label="Suffixes" filled={s} open={Math.max(0, openSuffixes)} />
    </dl>
  )
}
