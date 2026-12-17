# Nova design: shared contract

Nova is the new, modern, animated design. Forge (src/designs/forge) stays live and untouched until Nova is
finished; then main.tsx switches the default to Nova and Forge is archived (copied) to design-archive/forge.

## Ownership (one agent per area, never edit another area's files)
- shell / design system: `src/designs/nova/theme.css`, `src/designs/nova/ui.tsx`, `src/designs/nova/Shell.tsx`,
  `src/main.tsx`
- Appraise page: `src/designs/nova/Appraise.tsx` (+ `src/designs/nova/appraise/*` if split)
- Market page: `src/designs/nova/Market.tsx` (+ `src/designs/nova/market/*`)
- Arbitrage page: `src/designs/nova/Arbitrage.tsx` (+ `src/designs/nova/arbitrage/*`)
- PWA: `index.html`, `public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`, `src/pwa.ts`

## Pages
Each page file default-exports a component with no required props: `export default function Appraise() {}`.
Pages render only their content: the Shell provides background, top navigation, page transitions, the
install button and the footer. Pages must not set page-level backgrounds or fonts.

Routes (hash): `#/` Appraise, `#/market` Market, `#/arbitrage` Arbitrage. `#market` (old link) = Market.

## Look
Original design, not a copy of any game or site: deep ink background (#07070c-ish), soft aurora gradients
(violet → cyan → amber accent), frosted glass cards, generous spacing, rounded-2xl, crisp modern sans
("Inter Tight"/"Inter" for UI, "JetBrains Mono" for numbers, loaded by the Shell). Colour tokens in theme.css
as Tailwind v4 `@theme` vars, prefixed `nova-`: `--color-nova-bg`, `-surface`, `-surface-2`, `-line`,
`-text`, `-muted`, `-accent` (violet), `-accent-2` (cyan), `-gold` (prices / divine), `-up` (green),
`-down` (red). Use the Tailwind classes these generate (`bg-nova-surface`, `text-nova-muted`, ...).

## Animation
Library: `motion` (already installed): `import { motion, AnimatePresence } from 'motion/react'`.
Always respect reduced motion (the Shell wraps the app in `<MotionConfig reducedMotion="user">`).
Use the shared building blocks in `ui.tsx` so the motion language is consistent.

## ui.tsx exports (props are the contract; the shell agent may improve visuals but not change props)
- `Card({ children, className?, glow?: boolean, delay?: number, as?: 'section'|'div'|'article' })`
  glass card that fades/slides in (stagger with `delay` in seconds).
- `CardTitle({ children, aside?: ReactNode, id?: string })`
- `Button({ children, onClick?, variant?: 'primary'|'ghost'|'subtle', size?: 'sm'|'md', disabled?, type?, className?, 'aria-label'? , 'aria-pressed'? })`
- `Segmented<T extends string>({ value: T, options: { value: T; label: ReactNode }[], onChange(v: T), 'aria-label': string })`
  pill toggle with an animated sliding indicator.
- `Badge({ children, tone?: 'neutral'|'accent'|'up'|'down'|'gold'|'warn' })`
- `AnimatedNumber({ value: number, format?: (n: number) => string, className? })` tweens between values.
- `Delta({ value?: number /* fraction */, className? })` ▲/▼ coloured % change, '–' when undefined.
- `Sparkline({ values: number[], className?, width?, height? })` SVG with a draw-in animation.
- `Skeleton({ className? })` shimmering placeholder.
- `Stagger({ children, className? })` container whose direct `StaggerItem` children animate in one by one;
  `StaggerItem({ children, className? })`.
- `EmptyState({ title, children? })`
- `PageHeader({ title, subtitle?, actions? })` big title for the top of each page.
