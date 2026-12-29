# Terminal design

The current web design uses Inter, graphite panels, orange controls, mint gains and a dark fantasy landscape. Shared tokens and responsive styles live in `theme.css`, navigation in `Shell.tsx` and controls in `ui.tsx`. See [the original artwork and prompts](../../../design-archive/terminal-art.md).

Appraise, Market and Arbitrage share the navigation and page heading. Keep values right-aligned, preserve reduced motion and keyboard support, and show data age beside estimates. On phones, the selected chart or trade plan opens under its row. Currency illustrations are decorative and related items may use the same icon. Show names alongside amounts.

## Original design brief

The following records the previous design for reference. Its styling guidance has been superseded.

The user said the Nova design "looks like AI". Terminal replaces it with a dense, businesslike trading-terminal
look. It must NOT look AI-generated. Forge stays untouched (classic look). Nova stays in place until Terminal is
finished, then gets archived to design-archive/nova.

## Banned (these are what made Nova look like AI)
- gradients of any kind (backgrounds, text, borders, buttons), glows, coloured shadows, blur / frosted glass
- violet, purple, cyan/teal accent colours; aurora / blob / noise / grain backgrounds; dot grids
- rounded-xl/2xl/full pills on containers (max radius 2px; badges may be 2px), floating cards with drop shadows
- gradient or oversized hero headings, "eyebrow" labels, emoji, sparkle icons, marketing copy
- bouncy/spring/fade-up-on-scroll entrance animations, staggered card reveals, hover lift
- centred hero layouts; everything is left-aligned and information-first

## Look
Like a professional market terminal / trading desk tool built by someone who uses it all day.
- Background near-black `#0b0b0a`, panels `#121211`, raised rows `#181816`, rules `#2a2a27` (1px solid).
- Text `#d8d6cf` (warm off-white), muted `#8a877e`, faint `#5d5b55`.
- ONE accent: amber `#e8a33d` (active tab, focus, selected row marker, key figures). Data colours only:
  up `#4fbf6a`, down `#e0574f`. Item rarity colours where items are shown: magic `#8888ff`, rare `#d9c650`,
  unique `#c06a2b`, normal `#c8c8c8`.
- Fonts: UI `"IBM Plex Sans"` 13–14px base, numbers/codes/tables `"IBM Plex Mono"` with tabular figures.
  Headings are small uppercase labels with letter-spacing (11–12px, muted), not big titles. Page titles ≤ 18px.
- Layout: full-width, panel grid separated by 1px rules (like terminal panes), compact padding (8–12px),
  dense tables with right-aligned numbers, zebra-free rows with a hover background, sticky table headers.
- A top bar: wordmark "POE2·APPRAISER" in mono, function-key style tabs `F1 APPRAISE  F2 MARKET  F3 ARBITRAGE`
  (keys F1–F3 or 1–3 switch), a right-side status strip (league, Divine rate, data age, "LIVE"/"STALE" dot).
  A bottom status bar (like a terminal) with the price source, next update countdown, install-app button,
  "classic look" link.

## Motion (purposeful only, ≤150ms, no springs)
- Number cells flash briefly (amber/green/red background tint fading out) when their value changes.
- Tab switch: instant content swap, the active tab underline moves (no page slide).
- Progress bars, a blinking text cursor in empty inputs, a subtle ticker scrolling the top movers in the top
  bar (pauses on hover). Charts appear instantly (no draw-in).
- All motion off under prefers-reduced-motion. CSS transitions preferred; `motion` lib allowed but not needed.

## Ownership (never edit another area's files)
- shell + design system: `src/designs/terminal/theme.css`, `ui.tsx`, `Shell.tsx`, and `src/main.tsx`
- Appraise page: `src/designs/terminal/Appraise.tsx` (+ `src/designs/terminal/appraise/*`)
- Market page: `src/designs/terminal/Market.tsx` (+ `src/designs/terminal/market/*`)
- Arbitrage page: `src/designs/terminal/Arbitrage.tsx` (+ `src/designs/terminal/arbitrage/*`)
Pages default-export a component with no props and render only their content (the Shell provides bars,
fonts, background). Routes: `#/` Appraise, `#/market` (+ legacy `#market`), `#/arbitrage`.
Feature parity: each page must keep every feature of its Nova counterpart in src/designs/nova (read it), reusing
the same hooks/libs (src/hooks/*, src/lib/*) — only the presentation changes.

## ui.tsx exports (props are the contract; the shell agent may refine visuals, not props)
- `Panel({ title?: ReactNode, actions?: ReactNode, children, className?, id?, dense?: boolean })` bordered pane
  with an uppercase title row.
- `Button({ children, onClick?, variant?: 'default'|'primary'|'ghost', size?: 'sm'|'md', disabled?, type?,
  className?, title?, 'aria-label'?, 'aria-pressed'?, 'aria-expanded'? })` square, 1px border; primary = amber
  fill with black text.
- `Toggle<T extends string>({ value: T, options: { value: T; label: ReactNode }[], onChange(v: T), 'aria-label': string })`
  segmented square buttons.
- `Tag({ children, tone?: 'neutral'|'accent'|'up'|'down'|'warn'|'magic'|'rare'|'unique' })` tiny uppercase label.
- `Num({ value?: number, format?: (n: number) => string, className?, flash?: boolean })` mono tabular number;
  flashes when it changes (if flash).
- `Change({ value?: number /* fraction */, className? })` signed % with ▲/▼, green/red, '—' if undefined.
- `Spark({ values: number[], width?, height?, className? })` 1px polyline, no fill.
- `Bar({ value: number /* 0..1 */, tone?: 'accent'|'up'|'down'|'muted', label?: string })` thin meter.
- `KV({ label: ReactNode, value: ReactNode, hint?: ReactNode })` label/value pair for stat strips.
- `Table` helpers are optional; plain `<table className="t-table">` with theme.css styles is fine.
- `Empty({ title, children? })`, `Loading({ label? })` (text + blinking block cursor), `Field({ label, htmlFor?, hint?, children })`.
