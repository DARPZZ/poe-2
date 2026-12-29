import { StrictMode, lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { registerServiceWorker } from './pwa'

/*
 * Designs sharing this entry:
 *  - Terminal (default): src/designs/terminal, hash routes #/ · #/market · #/arbitrage.
 *  - Forge (classic): src/designs/forge, unchanged, picked with ?design=forge (remembered).
 *  - Nova (previous look, to be archived): only with an explicit ?design=nova, never remembered.
 * ?design=terminal switches back. Each design (and each page) is its own lazy chunk, so another design's
 * code and CSS are never loaded.
 */
type Design = 'terminal' | 'nova' | 'forge'
const DESIGN_KEY = 'poe2-design'

function resolveDesign(): Design {
  try {
    const q = new URLSearchParams(window.location.search).get('design')
    if (q === 'nova') return 'nova'
    if (q === 'forge' || q === 'terminal') {
      localStorage.setItem(DESIGN_KEY, q)
      return q
    }
    // A saved 'nova' (old default) now means Terminal.
    return localStorage.getItem(DESIGN_KEY) === 'forge' ? 'forge' : 'terminal'
  } catch {
    return 'terminal'
  }
}

/** URL that switches design (full reload so only one design's CSS is ever on the page). */
function designHref(d: Design): string {
  return `${window.location.pathname}?design=${d}${window.location.hash}`
}

type Route = 'appraise' | 'market' | 'arbitrage'

/** `#/market` and the legacy `#market` both open Market; `#/arbitrage` Arbitrage; anything else Appraise. */
function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '').replace(/\/+$/, '').split(/[?/]/)[0]
  return h === 'market' ? 'market' : h === 'arbitrage' ? 'arbitrage' : 'appraise'
}

function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(routeFromHash)
  useEffect(() => {
    const onHash = () => {
      setRoute((prev) => {
        const next = routeFromHash()
        if (next !== prev) window.scrollTo({ top: 0 })
        return next
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return route
}

/* ----------------------------- Terminal ----------------------------- */

const TerminalShell = lazy(() => import('./designs/terminal/Shell'))
const TerminalPages = {
  appraise: lazy(() => import('./designs/terminal/Appraise')),
  market: lazy(() => import('./designs/terminal/Market')),
  arbitrage: lazy(() => import('./designs/terminal/Arbitrage')),
} satisfies Record<Route, unknown>

function TerminalRoot() {
  const route = useHashRoute()
  const Page = TerminalPages[route]
  return (
    <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#0e1014' }} />}>
      <TerminalShell route={route} classicHref={designHref('forge')}>
        <Page />
      </TerminalShell>
    </Suspense>
  )
}

/* --------------------- Nova (explicit ?design=nova) ------------------ */

const NovaShell = lazy(() => import('./designs/nova/Shell'))
const NovaPages = {
  appraise: lazy(() => import('./designs/nova/Appraise')),
  market: lazy(() => import('./designs/nova/Market')),
  arbitrage: lazy(() => import('./designs/nova/Arbitrage')),
} satisfies Record<Route, unknown>

function NovaRoot() {
  const route = useHashRoute()
  const Page = NovaPages[route]
  return (
    <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#07070c' }} />}>
      <NovaShell route={route} classicHref={designHref('forge')}>
        <Page />
      </NovaShell>
    </Suspense>
  )
}

/* ------------------------------- Forge ------------------------------ */

const ForgeApp = lazy(() => import('./designs/forge/App'))
const ForgeMarket = lazy(() => import('./designs/forge/Market'))

function ForgeRoot() {
  const route = useHashRoute()
  const market = route === 'market'
  return (
    <>
      <nav
        aria-label="Pages"
        className="fixed bottom-4 right-4 z-50 flex overflow-hidden rounded-sm border border-iron bg-graphite/95 shadow-lg shadow-black/50 backdrop-blur"
        style={{ fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif" }}
      >
        <TabLink href="#" active={!market} label="Appraise" />
        <TabLink href="#market" active={market} label="Market" />
        <a
          href={designHref('terminal')}
          className="border-l border-iron px-4 py-2 text-sm font-bold uppercase tracking-wider text-quench transition-colors hover:bg-slag hover:text-ash focus-visible:outline-2 focus-visible:outline-heat"
        >
          New look
        </a>
      </nav>
      <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#18171b' }} />}>
        {market ? <ForgeMarket /> : <ForgeApp />}
      </Suspense>
    </>
  )
}

function TabLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      className={
        'px-4 py-2 text-sm font-bold uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-heat ' +
        (active ? 'bg-heat text-graphite' : 'text-steel hover:bg-slag hover:text-ash')
      }
    >
      {label}
    </a>
  )
}

const design = resolveDesign()
void registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>{design === 'forge' ? <ForgeRoot /> : design === 'nova' ? <NovaRoot /> : <TerminalRoot />}</StrictMode>,
)
