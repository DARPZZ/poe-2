import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './designs/forge/App'
import Market from './designs/forge/Market'

type Route = 'appraise' | 'market'

function routeFromHash(): Route {
  return typeof window !== 'undefined' && window.location.hash.replace(/^#\/?/, '') === 'market' ? 'market' : 'appraise'
}

/** Tiny hash router: `#market` shows the Market page, anything else the appraiser. */
function Root() {
  const [route, setRoute] = useState<Route>(routeFromHash)

  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash())
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  return (
    <>
      <nav
        aria-label="Pages"
        className="fixed bottom-4 right-4 z-50 flex overflow-hidden rounded-sm border border-iron bg-graphite/95 shadow-lg shadow-black/50 backdrop-blur"
        style={{ fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif" }}
      >
        <TabLink href="#" active={route === 'appraise'} label="Appraise" />
        <TabLink href="#market" active={route === 'market'} label="Market" />
      </nav>
      {route === 'market' ? <Market /> : <App />}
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
