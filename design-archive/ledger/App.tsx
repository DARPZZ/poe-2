import './index.css'
import { useAppraisal } from './hooks/useAppraisal'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import { InputPanel } from './components/InputPanel'
import { EmptyResults, Results } from './components/Results'
import { CurrencyReference } from './components/CurrencyReference'
import { ItemSpecimen } from './components/ItemTooltip'

/** The Trader's Ledger design. */
export default function App() {
  const app = useAppraisal()
  const { analysis, prices } = app

  return (
    <div className="flex min-h-svh flex-col">
      <a href="#results" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:bg-paper focus:px-3 focus:py-2">
        Skip to results
      </a>
      <Header prices={prices} pricesLoading={app.pricesLoading} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6">
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
          <div className="space-y-8">
            <InputPanel app={app} />
            {analysis && <ItemSpecimen key={analysis.item.rawText} item={analysis.item} />}
          </div>
          <div id="results" className="scroll-mt-4">
            {analysis ? <Results key={analysis.item.rawText} analysis={analysis} prices={prices} /> : <EmptyResults />}
          </div>
        </div>
        <CurrencyReference prices={prices} />
      </main>
      <Footer />
    </div>
  )
}
