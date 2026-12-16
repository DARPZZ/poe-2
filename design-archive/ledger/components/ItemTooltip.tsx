import type { ParsedItem, ParsedMod, Rarity } from '../lib/types'

const RARITY_COLOR: Record<Rarity, string> = {
  Normal: '#c8c8c8',
  Magic: '#8888ff',
  Rare: '#ffff77',
  Unique: '#af6025',
  Currency: '#aa9e82',
  Gem: '#1ba29b',
  Unknown: '#c8c8c8',
}

/** Header frame tint per rarity, mirroring the in-game tooltip header plates. */
const HEADER_BG: Record<Rarity, string> = {
  Normal: 'linear-gradient(180deg,#3a3a3a,#232323)',
  Magic: 'linear-gradient(180deg,#26264a,#17172c)',
  Rare: 'linear-gradient(180deg,#4a3f1c,#2a2410)',
  Unique: 'linear-gradient(180deg,#4a2a12,#2a170a)',
  Currency: 'linear-gradient(180deg,#38332a,#211e18)',
  Gem: 'linear-gradient(180deg,#123a38,#0a2120)',
  Unknown: 'linear-gradient(180deg,#333,#1e1e1e)',
}

export function rarityColor(r: Rarity) {
  return RARITY_COLOR[r]
}

function ModLine({ mod }: { mod: ParsedMod }) {
  const isAffix = mod.kind === 'prefix' || mod.kind === 'suffix'
  const color = mod.fractured ? 'var(--color-fractured)' : mod.desecrated ? 'var(--color-desecrated)' : 'var(--color-mod)'
  return (
    <li className="flex items-start justify-center gap-2 py-0.5">
      {isAffix && (
        <span
          className="mt-[3px] inline-flex shrink-0 items-center gap-1 text-[0.68rem] leading-none"
          title={`${mod.kind === 'prefix' ? 'Prefix' : 'Suffix'}${mod.tier ? `, tier ${mod.tier}` : ''}`}
        >
          <span
            className={`grid h-4 w-4 place-items-center rounded-[2px] border font-semibold ${
              mod.kind === 'prefix' ? 'border-[#6a7fb0] text-[#a9bce8]' : 'border-[#7aa07a] text-[#b5d6a8]'
            }`}
          >
            {mod.kind === 'prefix' ? 'P' : 'S'}
          </span>
          {mod.tier !== undefined && (
            <span
              className={`rounded-[2px] px-1 py-[3px] font-semibold tabular-nums ${
                mod.tier === 1 ? 'bg-[#d8b277] text-[#17130f]' : mod.tier <= 3 ? 'bg-[#b48a4e]/40 text-[#e3d8c3]' : 'bg-white/10 text-[#b5ab99]'
              }`}
            >
              T{mod.tier}
            </span>
          )}
        </span>
      )}
      <span style={{ color }} className={mod.desecrated ? 'italic' : undefined}>
        {mod.text}
        {mod.fractured && <span className="sr-only"> (fractured)</span>}
        {mod.desecrated && <span className="sr-only"> (desecrated)</span>}
      </span>
    </li>
  )
}

export function ItemTooltip({ item }: { item: ParsedItem }) {
  const color = RARITY_COLOR[item.rarity]
  const req = item.requirements
  const reqParts = [
    req.level && `Level ${req.level}`,
    req.str && `${req.str} Str`,
    req.dex && `${req.dex} Dex`,
    req.int && `${req.int} Int`,
  ].filter(Boolean) as string[]
  const props: [string, string][] = []
  if (item.itemClass !== 'Unknown') props.push(['Class', item.itemClass])
  if (item.quality) props.push(['Quality', `+${item.quality}%`])
  if (item.sockets) props.push(['Sockets', String(item.sockets)])
  if (item.itemLevel) props.push(['Item Level', String(item.itemLevel)])

  const hasFractured = item.explicits.some((m) => m.fractured)

  return (
    <article
      aria-label={`${item.rarity} item ${item.name ?? item.baseType ?? ''}`}
      className="mx-auto w-full text-center font-serif text-[0.95rem] leading-snug"
      style={{
        background: '#0b0908',
        border: `1px solid ${color}55`,
        outline: hasFractured ? '1px solid #a2916255' : undefined,
        outlineOffset: 3,
      }}
    >
      <header
        className="relative px-8 py-2"
        style={{ background: HEADER_BG[item.rarity], color, borderBottom: `1px solid ${color}66` }}
      >
        <Wing side="left" color={color} />
        <Wing side="right" color={color} />
        {item.name && <p className="text-lg [font-variant:small-caps]">{item.name}</p>}
        <p className={item.name ? 'text-base [font-variant:small-caps]' : 'text-lg [font-variant:small-caps]'}>
          {item.baseType ?? (item.name ? '' : 'Unknown item')}
        </p>
      </header>

      <div className="px-4 py-3" style={{ color: '#9a9a9a' }}>
        {props.length > 0 && (
          <dl className="space-y-0.5">
            {props.map(([k, v]) => (
              <div key={k}>
                <dt className="inline">{k}: </dt>
                <dd className="inline text-[#e6e6e6]">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {reqParts.length > 0 && (
          <>
            <div className="tt-sep" style={{ color }} />
            <p>Requires <span className="text-[#e6e6e6]">{reqParts.join(', ')}</span></p>
          </>
        )}
        {item.implicits.length > 0 && (
          <>
            <div className="tt-sep" style={{ color }} />
            <ul aria-label="Implicit modifiers">
              {item.implicits.map((m, i) => <ModLine key={i} mod={m} />)}
            </ul>
          </>
        )}
        {(item.explicits.length > 0 || item.unidentified) && <div className="tt-sep" style={{ color }} />}
        {item.unidentified && <p className="text-corrupt">Unidentified</p>}
        {item.explicits.length > 0 && (
          <ul aria-label="Explicit modifiers">
            {item.explicits.map((m, i) => <ModLine key={i} mod={m} />)}
          </ul>
        )}
        {(item.corrupted || item.mirrored) && (
          <>
            <div className="tt-sep" style={{ color }} />
            {item.corrupted && <p className="font-semibold text-corrupt">Corrupted</p>}
            {item.mirrored && <p className="text-[#8be3f5]">Mirrored</p>}
          </>
        )}
        {item.explicits.length === 0 && item.implicits.length === 0 && !item.unidentified && (
          <p className="pt-1 text-sm italic">No modifiers recognised.</p>
        )}
      </div>
    </article>
  )
}

function Wing({ side, color }: { side: 'left' | 'right'; color: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 40"
      className={`absolute top-1/2 h-8 w-4 -translate-y-1/2 ${side === 'left' ? 'left-2' : 'right-2 -scale-x-100'}`}
    >
      <path d="M18 4 C8 8 4 14 2 20 C4 26 8 32 18 36" fill="none" stroke={color} strokeOpacity="0.55" strokeWidth="1.3" />
      <path d="M18 12 L12 20 L18 28" fill="none" stroke={color} strokeOpacity="0.4" strokeWidth="1" />
    </svg>
  )
}

/** The game tooltip mounted on the ledger page like a pasted-in specimen. */
export function ItemSpecimen({ item }: { item: ParsedItem }) {
  const caption = [item.itemClass !== 'Unknown' ? item.itemClass : undefined, item.itemLevel ? `item level ${item.itemLevel}` : undefined]
    .filter(Boolean)
    .join(', ')
  return (
    <figure className="mx-auto w-full max-w-md">
      <div className="specimen">
        <span aria-hidden="true" className="specimen-corner left-0 top-0" />
        <span aria-hidden="true" className="specimen-corner right-0 top-0 -scale-x-100" />
        <span aria-hidden="true" className="specimen-corner bottom-0 left-0 -scale-y-100" />
        <span aria-hidden="true" className="specimen-corner bottom-0 right-0 -scale-100" />
        <ItemTooltip item={item} />
      </div>
      <figcaption className="mt-3 text-center text-sm italic text-ink-soft">
        Specimen as read{caption ? `: ${caption}` : ''}
      </figcaption>
    </figure>
  )
}
