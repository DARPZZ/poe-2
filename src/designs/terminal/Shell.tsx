import './theme.css'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, ChartNoAxesCombined, ChevronDown, CircleHelp, Download, Layers3, ScanSearch, X } from 'lucide-react'
import { useInstallPrompt, useUpdateReady } from '../../pwa'
import { formatExalts, loadPrices, priceAgeHours, type PriceSnapshot } from '../../lib/prices'
import { analyzeMarket, biggestMovers, loadPriceHistory, type CurrencyTrend } from '../../lib/market'
import { ago, duration, nextUpdate } from './market/helpers'
import { Change, Dot, Kbd, Loading } from './ui'
import { CurrencyIcon } from './CurrencyIcon'

export type TerminalRoute = 'appraise' | 'market' | 'arbitrage'

const TABS = [
  { route: 'appraise', href: '#/', label: 'Appraise', fkey: 'F1', key: '1', icon: ScanSearch,
    title: 'Item Appraisal', description: 'Check an item’s value, inspect its modifiers, and plan your next craft.' },
  { route: 'market', href: '#/market', label: 'Market', fkey: 'F2', key: '2', icon: ChartNoAxesCombined,
    title: 'Currency Market', description: 'Track prices and use the flip planner to compare when to buy and sell.' },
  { route: 'arbitrage', href: '#/arbitrage', label: 'Arbitrage', fkey: 'F3', key: '3', icon: ArrowLeftRight,
    title: 'Currency Arbitrage', description: 'Compare profitable routes and check each trade against in-game offers.' },
]

function usePrices(): PriceSnapshot | undefined {
  const [snap, setSnap] = useState<PriceSnapshot>()
  useEffect(() => {
    let live = true
    void loadPrices().then((s) => live && setSnap(s))
    return () => {
      live = false
    }
  }, [])
  return snap
}

function useMovers(visible: boolean): CurrencyTrend[] | undefined {
  const [movers, setMovers] = useState<CurrencyTrend[]>()
  useEffect(() => {
    if (!visible || movers) return
    let live = true
    loadPriceHistory()
      .then((h) => live && setMovers(biggestMovers(analyzeMarket(h, { unit: 'exalt' }), 14, '24h')))
      .catch(() => live && setMovers([]))
    return () => {
      live = false
    }
  }, [visible, movers])
  return movers
}

/** F1–F3 always switch pages; 1–3 do when focus is not in a text field. */
function useTabHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const fk = TABS.find((t) => t.fkey === e.key)
      if (fk) {
        e.preventDefault()
        window.location.hash = fk.href.slice(1)
        return
      }
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      const tab = TABS.find((t) => t.key === e.key)
      if (tab) window.location.hash = tab.href.slice(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

function Wordmark() {
  return (
    <a href="#/" aria-label="PoE 2 Appraiser, home" className="flex h-[56px] shrink-0 items-center gap-2.5 text-[19px] font-bold tracking-[-.045em]">
      <img width="35" height="38" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
      <span>PoE2 <span className="font-medium text-t-muted">Appraiser</span></span>
    </a>
  )
}

function HeaderTools({ snap, now }: { snap?: PriceSnapshot; now: Date }) {
  const [menu, setMenu] = useState<'league' | 'help'>()
  const wrap = useRef<HTMLDivElement>(null)
  const movers = useMovers(menu === 'league')
  const age = snap ? priceAgeHours(snap) : undefined
  const fresh = age !== undefined && age < 7 && !snap?.isFallback
  const next = nextUpdate(now)

  useEffect(() => {
    if (!menu) return
    const click = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setMenu(undefined) }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        wrap.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus()
        setMenu(undefined)
      }
    }
    const close = () => setMenu(undefined)
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', escape)
    window.addEventListener('hashchange', close)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('hashchange', close)
    }
  }, [menu])

  return (
    <div className="relative ml-auto flex items-center gap-2 sm:gap-4" ref={wrap}>
      <button
        type="button" aria-expanded={menu === 'league'} aria-label="League and market data"
        className="flex h-9 items-center gap-2 rounded-lg border border-t-rule bg-t-panel px-2.5 text-[13px] font-medium transition-colors hover:bg-t-row"
        onClick={() => setMenu(menu === 'league' ? undefined : 'league')}
      >
        <Layers3 size={16} className="text-t-accent" />
        <span className="hidden max-w-[190px] truncate lg:block">{snap?.league ?? 'League data'}</span>
        <ChevronDown size={14} className="text-t-muted" />
      </button>
      <button
        type="button" aria-label="Help and keyboard shortcuts" aria-expanded={menu === 'help'}
        className="grid size-9 place-items-center rounded-lg text-t-muted hover:bg-t-row hover:text-white"
        onClick={() => setMenu(menu === 'help' ? undefined : 'help')}
      >
        <CircleHelp size={20} />
      </button>
      {menu && (
        <div className="t-pop top-full right-0 mt-2 max-h-[72dvh] w-[min(340px,90vw)] overflow-y-auto p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="t-title">{menu === 'help' ? 'Quick guide' : snap?.league ?? 'Market data'}</h2>
            <button type="button" aria-label="Close" onClick={() => setMenu(undefined)} className="text-t-muted hover:text-t-text"><X size={18}/></button>
          </div>
          {menu === 'help' ? (
            <div className="space-y-3">
              {TABS.map((t) => (
                <a className="flex items-center gap-2 hover:text-t-accent" key={t.href} href={t.href} onClick={() => setMenu(undefined)}>
                  <t.icon size={16} className="text-t-muted"/>{t.label}
                  <span className="ml-auto"><Kbd>{t.fkey}</Kbd> or <Kbd>{t.key}</Kbd></span>
                </a>
              ))}
              <p className="border-t border-t-rule pt-3 text-t-muted">Use the number shortcuts outside text fields. On Appraise, paste an item with Ctrl+V. On Market, press / to search.</p>
              <p className="text-t-muted">Prices are estimates from recent trades. Check rates and stock in game before trading.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 font-medium">
                <CurrencyIcon id="divine-orb" size={23} />1 Divine = {snap?.divineInExalts?.toLocaleString() ?? '—'} Exalted
              </div>
              <div className="mt-3 flex items-center gap-2 text-t-muted">
                <Dot tone={fresh ? 'up' : 'warn'} live={fresh} />
                {snap?.source} · {snap?.isFallback ? 'Offline estimates' : age === undefined ? 'Loading' : `Updated ${ago(age)}`}
              </div>
              <p className="mt-1 text-t-muted">Next scheduled update in {duration(next.getTime() - now.getTime())}</p>
              <h3 className="mt-4 mb-2 border-t border-t-rule pt-4 font-semibold">Biggest moves in 24h</h3>
              {!movers ? <Loading label="Loading market" /> : movers.length === 0 ? <p>No recent moves available.</p> :
                movers.map((t) => (
                  <a key={t.id} href="#/market" onClick={() => setMenu(undefined)} className="flex items-center gap-2 py-2 hover:text-t-accent">
                    <span className="mr-auto truncate">{t.name}</span>
                    {t.current !== undefined && <span className="shrink-0 text-t-muted">{formatExalts(t.current, snap?.divineInExalts)}</span>}
                    <Change value={t.change24h} />
                  </a>
                ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function InstallButton() {
  const { canInstall, install, installed, isIOS } = useInstallPrompt()
  const [hint, setHint] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!hint) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !wrap.current?.contains(e.target as Node)) setHint(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [hint])

  if (installed || (!canInstall && !isIOS)) return null
  const ios = isIOS && !canInstall

  return (
    <div ref={wrap} className="relative flex h-full">
      <button
        type="button"
        onClick={() => (canInstall ? void install() : setHint((h) => !h))}
        aria-expanded={ios ? hint : undefined}
        aria-controls={ios ? 't-ios-hint' : undefined}
        className="flex items-center gap-1.5 text-t-accent hover:text-t-accent-hi"
      >
        <Download size={15} /> Install app
      </button>
      {hint && (
        <div id="t-ios-hint" role="dialog" aria-label="Install on iPhone or iPad" className="t-pop bottom-full right-0 mb-2 w-60 p-4 text-t-text">
          <p className="t-label">Add to Home Screen</p>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-t-muted">
            <li>Tap <strong className="font-medium text-t-text">Share</strong> in Safari</li>
            <li>Choose <strong className="font-medium text-t-text">Add to Home Screen</strong></li>
          </ol>
        </div>
      )}
    </div>
  )
}

function UpdateNotice() {
  const { ready, reload } = useUpdateReady()
  const [dismissed, setDismissed] = useState(false)
  if (!ready || dismissed) return null
  return (
    <div role="status" className="t-pop fixed! right-4 bottom-4 flex items-center gap-4 p-4">
      Update available
      <button type="button" onClick={reload} className="font-medium text-t-accent">Reload</button>
      <button type="button" onClick={() => setDismissed(true)} className="text-t-muted">Later</button>
    </div>
  )
}

export default function Shell({ route, children, classicHref }: {
  route: TerminalRoute
  children: ReactNode
  classicHref?: string
}) {
  useTabHotkeys()
  const snap = usePrices()
  const [now, setNow] = useState(() => new Date())
  const tab = TABS.find((t) => t.route === route)!

  useEffect(() => {
    document.documentElement.dataset.design = 'terminal'
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => {
      delete document.documentElement.dataset.design
      window.clearInterval(id)
    }
  }, [])

  return (
    <div className="t-root">
      <a href="#t-main" onClick={(e) => {
        e.preventDefault()
        document.getElementById('t-main')?.focus()
      }} className="sr-only z-[70] bg-t-panel px-4 py-2 focus:not-sr-only focus:fixed">Skip to content</a>
      <header className="t-nav">
        <div className="t-wrap t-nav-inner">
          <Wordmark />
          <nav aria-label="Pages" className="t-tabs">
            {TABS.map((t) => (
              <a key={t.route} href={t.href} aria-current={t.route === route ? 'page' : undefined}
                aria-keyshortcuts={`${t.fkey} ${t.key}`} className="t-tab">
                <t.icon size={18} />{t.label}
              </a>
            ))}
          </nav>
          <HeaderTools snap={snap} now={now} />
        </div>
      </header>
      <main id="t-main" tabIndex={-1} aria-label={tab.label} className="min-w-0 flex-1">
        <div className="t-hero">
          <div className="t-wrap py-7">
            <h1>{tab.title}</h1>
            <p>{tab.description}</p>
          </div>
        </div>
        <div className="t-wrap relative pb-12">
          <Suspense fallback={<Loading label="Loading page" />}>{children}</Suspense>
        </div>
      </main>
      <footer className="t-wrap t-safe-bottom flex flex-wrap items-center justify-between gap-4 border-t border-t-rule-soft pt-5 text-xs text-t-faint">
        <span>Fan-made tool. Unaffiliated with Grinding Gear Games.</span>
        <div className="flex items-center gap-4">
          <InstallButton />
          <a href={classicHref ?? `${location.pathname}?design=forge${location.hash}`} className="hover:text-t-text">Classic look</a>
        </div>
      </footer>
      <UpdateNotice />
    </div>
  )
}
