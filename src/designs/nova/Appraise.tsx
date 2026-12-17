// Nova Appraise page: paste / drop an item, get a score, verdict, price and crafting plan.
// All behaviour lives in useAppraisal; this file and ./appraise/* are presentation only.
import { AnimatePresence, motion } from 'motion/react'
import { useAppraisal, type Appraisal } from '../../hooks/useAppraisal'
import { DropHero, ErrorBanner, PriceStatus, ScanProgress, SourcePanel } from './appraise/Intake'
import { Results } from './appraise/Results'
import { EASE } from './appraise/shared'

export default function Appraise() {
  const a = useAppraisal()
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-end">
        <PriceStatus prices={a.prices} loading={a.pricesLoading} />
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {a.hasItem ? (
          <motion.div key="bench" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.35, ease: EASE }}>
            <Workbench a={a} />
          </motion.div>
        ) : (
          <motion.div key="hero" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.35, ease: EASE }}>
            <DropHero a={a} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Workbench({ a }: { a: Appraisal }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr] lg:gap-8">
      <aside aria-label="Your item" className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
        <SourcePanel a={a} />
      </aside>

      <div className="flex min-w-0 flex-col gap-5">
        <ErrorBanner message={a.error} />
        {a.scan.busy && <ScanProgress progress={a.scan.progress} status={a.scan.status} />}
        {a.analysis && (
          // Re-mount on a new item so the reveal animations replay.
          <Results key={a.analysis.item.rawText} analysis={a.analysis} prices={a.prices} projection={a.projection} />
        )}
      </div>
    </div>
  )
}
