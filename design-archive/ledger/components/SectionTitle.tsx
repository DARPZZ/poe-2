import type { ReactNode } from 'react'

/** Ledger section heading: serif title on a ruled line, optional figure or note on the right. */
export function SectionTitle({ children, id, aside }: { children: ReactNode; id?: string; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-ink/70 pb-1.5">
      <h2 id={id} className="text-xl">{children}</h2>
      {aside}
    </div>
  )
}
