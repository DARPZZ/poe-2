import { useMemo } from 'react'
import { useAppraisal, type Appraisal } from '../../hooks/useAppraisal'
import { projectCraftValue } from '../../lib/craft-value'
import { estimateListingPrice } from '../../lib/listing-price'
import { CraftPlanPane } from './appraise/CraftPlan'
import { ErrorLine, Intake, ScanProgress, SourcePane } from './appraise/Intake'
import { ItemPane } from './appraise/Item'
import { ShoppingPane, TargetsPane } from './appraise/Lists'
import { TradePane } from './appraise/Trade'
import { ListingPane, TryCraftingPane, VerdictPane, WarningsPane } from './appraise/Verdict'

export default function Appraise() {
  const appraisal = useAppraisal()
  return (
    <div className="flex flex-col gap-5">
      <Intake key={appraisal.hasItem ? 'replace' : 'add'} a={appraisal} />
      <ErrorLine message={appraisal.error} />
      {appraisal.scan.busy && <ScanProgress progress={appraisal.scan.progress} status={appraisal.scan.status} />}
      {appraisal.hasItem && <Workbench a={appraisal} />}
    </div>
  )
}

function Workbench({ a }: { a: Appraisal }) {
  const { analysis, prices } = a
  const listing = useMemo(() => (analysis ? estimateListingPrice(analysis, prices) : undefined), [analysis, prices])
  const projection = useMemo(() => (analysis ? a.projection ?? projectCraftValue(analysis, prices) : undefined), [a.projection, analysis, prices])

  if (!analysis) return <SourcePane a={a} />

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)_minmax(0,1.2fr)]">
      <div className="grid min-w-0 gap-4 lg:row-span-2 xl:row-span-1">
        <ItemPane analysis={analysis} />
        <SourcePane a={a} />
      </div>
      <div className="grid min-w-0 gap-4">
        <VerdictPane analysis={analysis} />
        {projection?.recommendCraft && <TryCraftingPane p={projection} steps={analysis.steps} div={prices.divineInExalts} />}
        {listing && <ListingPane estimate={listing} prices={prices} ifSoldNow={analysis.verdict === 'craft'} />}
        <WarningsPane warnings={analysis.warnings} />
        <TradePane analysis={analysis} prices={prices} />
      </div>
      <div className="grid min-w-0 gap-4 lg:col-start-2 xl:col-start-3">
        <CraftPlanPane steps={analysis.steps} prices={prices} projection={projection} />
        <ShoppingPane items={analysis.shoppingList} prices={prices} />
        <TargetsPane targets={analysis.targetMods} />
      </div>
    </div>
  )
}
