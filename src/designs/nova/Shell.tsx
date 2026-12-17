// Nova app frame: fonts, aurora background, glass navigation, page transitions, PWA install/update UI, footer.
import './theme.css'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { useInstallPrompt, useUpdateReady } from '../../pwa'
import { EASE, Kbd, SPRING, Skeleton, cx } from './ui'

// Fonts load via <link>: a CSS @import placed after Tailwind's expanded rules would be ignored.
const FONTS = 'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap'
if (typeof document !== 'undefined' && !document.querySelector(`link[href="${FONTS}"]`)) {
  for (const origin of ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']) {
    const pre = document.createElement('link')
    pre.rel = 'preconnect'
    pre.href = origin
    if (origin.includes('gstatic')) pre.crossOrigin = ''
    document.head.appendChild(pre)
  }
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = FONTS
  document.head.appendChild(link)
}

export type NovaRoute = 'appraise' | 'market' | 'arbitrage'

const TABS: { route: NovaRoute; href: string; label: string; key: string; icon: ReactNode }[] = [
  {
    route: 'appraise', href: '#/', label: 'Appraise', key: '1',
    icon: <path d="M12 3l2.4 5.6L20 11l-5.6 2.4L12 19l-2.4-5.6L4 11l5.6-2.4z" />,
  },
  {
    route: 'market', href: '#/market', label: 'Market', key: '2',
    icon: <path d="M4 19V5M4 19h16M8 15l3.5-4 3 2.5L20 7" />,
  },
  {
    route: 'arbitrage', href: '#/arbitrage', label: 'Arbitrage', key: '3',
    icon: <path d="M7 7h11l-3-3M17 17H6l3 3" />,
  },
]

function Icon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cx('size-4', className)} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

function Aurora() {
  return (
    <div aria-hidden className="nova-aurora">
      <div className="nova-blob nova-blob-a" />
      <div className="nova-blob nova-blob-b" />
      <div className="nova-blob nova-blob-c" />
      <div className="nova-grid" />
      <div className="nova-vignette" />
      <div className="nova-grain" />
    </div>
  )
}

function Logo() {
  return (
    <a href="#/" className="group flex items-center gap-2.5 rounded-lg" aria-label="PoE 2 Appraiser, home">
      <span className="relative grid size-8 place-items-center">
        <span className="absolute inset-0 rounded-[10px] bg-gradient-to-br from-nova-accent via-indigo-500 to-nova-accent-2 opacity-90 transition-transform duration-500 group-hover:rotate-[24deg]" />
        <span className="absolute inset-[1.5px] rounded-[9px] bg-nova-bg/80" />
        <svg viewBox="0 0 24 24" className="relative size-4" aria-hidden>
          <defs>
            <linearGradient id="nova-logo" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0" stopColor="#c4b5fd" />
              <stop offset="1" stopColor="#67e8f9" />
            </linearGradient>
          </defs>
          <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6z" fill="url(#nova-logo)" />
        </svg>
      </span>
      <span className="text-[0.95rem] font-semibold tracking-tight text-nova-text">
        PoE 2 <span className="nova-gradient-text">Appraiser</span>
      </span>
    </a>
  )
}

function DesktopTabs({ route }: { route: NovaRoute }) {
  return (
    <nav aria-label="Pages" className="hidden md:block">
      <ul className="flex items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.03] p-1">
        {TABS.map((t) => {
          const on = t.route === route
          return (
            <li key={t.route}>
              <a
                href={t.href}
                aria-current={on ? 'page' : undefined}
                title={`${t.label} (${t.key})`}
                className={cx(
                  'relative flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition-colors duration-200',
                  on ? 'text-nova-text' : 'text-nova-muted hover:text-nova-text',
                )}
              >
                {on && (
                  <motion.span
                    layoutId="nova-nav-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-full border border-white/10 bg-gradient-to-b from-white/[0.13] to-white/[0.04] shadow-[0_6px_20px_-8px_rgb(139_92_246/0.7)]"
                  />
                )}
                <Icon className={cx('relative', on && 'text-nova-accent-soft')}>{t.icon}</Icon>
                <span className="relative">{t.label}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function MobileTabs({ route }: { route: NovaRoute }) {
  return (
    <nav aria-label="Pages" className="nova-glass-strong nova-safe-bottom fixed inset-x-0 bottom-0 z-40 border-x-0 border-b-0 px-3 pt-2 md:hidden">
      <ul className="mx-auto grid max-w-md grid-cols-3 gap-1">
        {TABS.map((t) => {
          const on = t.route === route
          return (
            <li key={t.route}>
              <a
                href={t.href}
                aria-current={on ? 'page' : undefined}
                className={cx('relative flex flex-col items-center gap-0.5 rounded-xl py-2 text-[0.7rem] font-medium transition-colors', on ? 'text-nova-text' : 'text-nova-muted')}
              >
                {on && <motion.span layoutId="nova-mobile-pill" transition={SPRING} className="absolute inset-0 rounded-xl bg-white/[0.08]" />}
                <motion.span className="relative" animate={{ y: on ? -1 : 0, scale: on ? 1.1 : 1 }} transition={SPRING}>
                  <Icon className={cx('size-5', on && 'text-nova-accent-soft')}>{t.icon}</Icon>
                </motion.span>
                <span className="relative">{t.label}</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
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

  return (
    <div ref={wrap} className="relative">
      <motion.button
        type="button"
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.95 }}
        transition={SPRING}
        onClick={() => (canInstall ? void install() : setHint((h) => !h))}
        aria-expanded={isIOS && !canInstall ? hint : undefined}
        aria-controls={isIOS && !canInstall ? 'nova-ios-hint' : undefined}
        className="flex h-8 items-center gap-1.5 rounded-full border border-nova-accent/40 bg-nova-accent/10 px-3 text-xs font-semibold text-nova-accent-soft transition-colors hover:bg-nova-accent/20"
      >
        <Icon className="size-3.5"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Icon>
        Install app
      </motion.button>
      <AnimatePresence>
        {hint && (
          <motion.div
            id="nova-ios-hint"
            role="dialog"
            aria-label="Install on iPhone or iPad"
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="nova-glass-strong absolute right-0 top-full z-50 mt-2 w-64 origin-top-right rounded-xl p-3.5 text-sm text-nova-text shadow-2xl"
          >
            <p className="font-medium">Add to your Home Screen</p>
            <ol className="mt-2 space-y-1.5 text-nova-muted">
              <li className="flex items-center gap-2">
                <span className="grid size-5 place-items-center rounded-md bg-white/10 text-nova-text">
                  <Icon className="size-3.5"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1" /></Icon>
                </span>
                Tap <strong className="text-nova-text">Share</strong> in Safari
              </li>
              <li className="flex items-center gap-2">
                <span className="grid size-5 place-items-center rounded-md bg-white/10 text-nova-text">
                  <Icon className="size-3.5"><path d="M12 8v8M8 12h8" /><rect x="4" y="4" width="16" height="16" rx="4" /></Icon>
                </span>
                Choose <strong className="text-nova-text">Add to Home Screen</strong>
              </li>
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function UpdateToast() {
  const { ready, reload } = useUpdateReady()
  const [dismissed, setDismissed] = useState(false)
  return (
    <AnimatePresence>
      {ready && !dismissed && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96 }}
          transition={SPRING}
          className="nova-glass-strong fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl p-3 pl-4 shadow-2xl md:bottom-6 md:left-auto md:right-6 md:mx-0"
        >
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-nova-accent-2 opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2.5 rounded-full bg-nova-accent-2" />
          </span>
          <p className="flex-1 text-sm text-nova-text">Update available</p>
          <button type="button" onClick={reload} className="nova-btn-primary h-8 rounded-lg px-3 text-sm font-medium">
            Reload
          </button>
          <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss" className="grid size-8 place-items-center rounded-lg text-nova-muted hover:bg-white/[0.06] hover:text-nova-text">
            <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function PageFallback() {
  return (
    <div aria-busy className="space-y-6" role="status" aria-label="Loading page">
      <Skeleton className="h-12 w-2/3 max-w-md rounded-xl" />
      <Skeleton className="h-5 w-1/2 max-w-sm" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  )
}

function Footer({ classicHref }: { classicHref: string }) {
  return (
    <footer className="mx-auto mt-20 flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] px-4 py-8 text-xs text-nova-muted sm:px-6">
      <p>
        PoE 2 Appraiser · Fan-made tool, not affiliated with or endorsed by Grinding Gear Games.
      </p>
      <div className="flex items-center gap-4">
        <span className="hidden items-center gap-1.5 md:flex">
          Jump with <Kbd>1</Kbd><Kbd>2</Kbd><Kbd>3</Kbd>
        </span>
        <a href={classicHref} className="underline decoration-white/20 underline-offset-4 transition-colors hover:text-nova-text hover:decoration-nova-accent-soft">
          Classic look
        </a>
      </div>
    </footer>
  )
}

/** Keys 1/2/3 switch pages when focus is not in a text field. */
function useTabHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      const tab = TABS.find((t) => t.key === e.key)
      if (tab) window.location.hash = tab.href.slice(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export default function Shell({ route, children, classicHref }: { route: NovaRoute; children: ReactNode; /** Link that switches to the Forge design. */ classicHref: string }) {
  const [scrolled, setScrolled] = useState(false)
  useTabHotkeys()

  useEffect(() => {
    const html = document.documentElement
    html.dataset.design = 'nova'
    return () => {
      delete html.dataset.design
    }
  }, [])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <div className="nova-root">
        <a href="#nova-main" className="sr-only z-[60] rounded-lg bg-nova-surface px-3 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Skip to content
        </a>
        <Aurora />

        <header
          className={cx(
            'sticky top-0 z-40 transition-[background-color,border-color,backdrop-filter] duration-300',
            scrolled ? 'border-b border-white/[0.07] bg-nova-bg/70 backdrop-blur-xl backdrop-saturate-150' : 'border-b border-transparent',
          )}
        >
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
            <Logo />
            <DesktopTabs route={route} />
            <div className="flex min-w-[2rem] justify-end">
              <InstallButton />
            </div>
          </div>
        </header>

        <main id="nova-main" className="mx-auto max-w-6xl px-4 pb-28 pt-8 sm:px-6 sm:pt-12 md:pb-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={route}
              // No filter/blur here: a lingering filter would turn position:fixed inside pages into absolute.
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              <Suspense fallback={<PageFallback />}>{children}</Suspense>
            </motion.div>
          </AnimatePresence>
        </main>

        <Footer classicHref={classicHref} />
        <MobileTabs route={route} />
        <UpdateToast />
      </div>
    </MotionConfig>
  )
}
