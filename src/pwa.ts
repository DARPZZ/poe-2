import { useSyncExternalStore } from 'react'

/* ------------------------------------------------------------------ *
 * PWA support: service-worker registration, install prompt, updates.
 *
 * main.tsx:
 *   import { registerServiceWorker } from './pwa'
 *   registerServiceWorker()            // no-op outside production builds
 *
 * Components:
 *   const { canInstall, install, installed, isIOS } = useInstallPrompt()
 *   const { ready, reload } = useUpdateReady()
 * ------------------------------------------------------------------ */

/** Chromium's non-standard install event (not in lib.dom). */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable'

/* ---------------------------- tiny store ---------------------------- */

export interface Store<T> {
  get(): T
  set(next: T): void
  subscribe(listener: () => void): () => void
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(next) {
      if (Object.is(next, state)) return
      state = next
      for (const l of [...listeners]) l()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/* ----------------------------- helpers ------------------------------ */

/** iPhone/iPad/iPod, including iPadOS 13+ which reports itself as a Mac with touch. */
export function detectIOS(userAgent: string, platform = '', maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true
  return (platform === 'MacIntel' || /Macintosh/.test(userAgent)) && maxTouchPoints > 1
}

interface StandaloneEnv {
  matchMedia?: (query: string) => { matches: boolean }
  navigator?: { standalone?: boolean }
}

/** True when running as an installed app (display-mode standalone, or iOS home-screen). */
export function isStandalone(env: StandaloneEnv): boolean {
  if (env.navigator?.standalone === true) return true
  try {
    return env.matchMedia?.('(display-mode: standalone)').matches === true
  } catch {
    return false
  }
}

function isBeforeInstallPromptEvent(e: Event): e is BeforeInstallPromptEvent {
  return typeof (e as Partial<BeforeInstallPromptEvent>).prompt === 'function'
}

const hasWindow = typeof window !== 'undefined'

/* --------------------------- install store -------------------------- */

export interface InstallState {
  deferred: BeforeInstallPromptEvent | null
  installed: boolean
}

export const installStore = createStore<InstallState>({
  deferred: null,
  installed: hasWindow ? isStandalone(window as StandaloneEnv) : false,
})

let installTarget: EventTarget | null = null
let stopInstallListening: (() => void) | null = null

/**
 * Capture `beforeinstallprompt` so the app can show its own Install button.
 * Idempotent; call as early as possible (registerServiceWorker calls it too).
 * `target` is injectable for tests; defaults to window.
 */
export function listenForInstallPrompt(target: EventTarget | undefined = hasWindow ? window : undefined): () => void {
  if (!target) return () => {}
  if (installTarget === target && stopInstallListening) return stopInstallListening
  stopInstallListening?.()

  const onPrompt = (e: Event) => {
    if (!isBeforeInstallPromptEvent(e)) return
    e.preventDefault() // suppress the mini-infobar; we prompt from our own UI
    installStore.set({ ...installStore.get(), deferred: e })
  }
  const onInstalled = () => installStore.set({ deferred: null, installed: true })

  target.addEventListener('beforeinstallprompt', onPrompt)
  target.addEventListener('appinstalled', onInstalled)
  installTarget = target
  stopInstallListening = () => {
    target.removeEventListener('beforeinstallprompt', onPrompt)
    target.removeEventListener('appinstalled', onInstalled)
    if (installTarget === target) {
      installTarget = null
      stopInstallListening = null
    }
  }
  return stopInstallListening
}

/** Show the browser's install dialog (only possible after `beforeinstallprompt`). */
export async function promptInstall(): Promise<InstallOutcome> {
  const { deferred } = installStore.get()
  if (!deferred) return 'unavailable'
  // A deferred prompt can only be used once.
  installStore.set({ ...installStore.get(), deferred: null })
  try {
    await deferred.prompt()
    const { outcome } = await deferred.userChoice
    if (outcome === 'accepted') installStore.set({ deferred: null, installed: true })
    return outcome
  } catch {
    return 'unavailable'
  }
}

const IS_IOS = hasWindow ? detectIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints) : false

export interface InstallPrompt {
  /** The browser offered an install prompt and the app is not installed yet. */
  canInstall: boolean
  install(): Promise<InstallOutcome>
  installed: boolean
  /** iOS never fires beforeinstallprompt: show "Share → Add to Home Screen" instructions when !installed. */
  isIOS: boolean
}

export function useInstallPrompt(): InstallPrompt {
  const state = useSyncExternalStore(installStore.subscribe, installStore.get, installStore.get)
  return {
    canInstall: state.deferred !== null && !state.installed,
    install: promptInstall,
    installed: state.installed,
    isIOS: IS_IOS,
  }
}

/* ---------------------------- update store -------------------------- */

/** A new service worker is installed and waiting; null when there is none. */
export const updateStore = createStore<ServiceWorker | null>(null)

/** Window event dispatched once a new version is ready (detail: the waiting ServiceWorker). */
export const UPDATE_READY_EVENT = 'pwa:update-ready'

export function markUpdateReady(worker: ServiceWorker): void {
  if (updateStore.get() === worker) return
  updateStore.set(worker)
  if (hasWindow) window.dispatchEvent(new CustomEvent<ServiceWorker>(UPDATE_READY_EVENT, { detail: worker }))
}

/** Subscribe to "update ready" outside React. Fires immediately if one is already waiting. */
export function onUpdateReady(cb: (worker: ServiceWorker) => void): () => void {
  const check = () => {
    const w = updateStore.get()
    if (w) cb(w)
  }
  check()
  return updateStore.subscribe(check)
}

let reloading = false

/** Activate the waiting worker and reload once it takes control. */
export function applyUpdate(): void {
  const waiting = updateStore.get()
  if (!hasWindow) return
  if (!waiting || !('serviceWorker' in navigator)) {
    window.location.reload()
    return
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    window.location.reload()
  })
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

export function useUpdateReady(): { ready: boolean; reload(): void } {
  const waiting = useSyncExternalStore(updateStore.subscribe, updateStore.get, updateStore.get)
  return { ready: waiting !== null, reload: applyUpdate }
}

/* --------------------------- registration --------------------------- */

const UPDATE_CHECK_MS = 60 * 60 * 1000

/**
 * Register `${BASE_URL}sw.js` with scope BASE_URL. Production builds only (dev
 * would cache Vite's module graph). Safe to call more than once.
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | undefined> {
  listenForInstallPrompt()
  if (!import.meta.env.PROD || !hasWindow || !('serviceWorker' in navigator)) return undefined

  // Wait for load so registration does not compete with first paint.
  if (document.readyState !== 'complete') {
    await new Promise<void>((resolve) => window.addEventListener('load', () => resolve(), { once: true }))
  }

  const base = import.meta.env.BASE_URL
  try {
    const reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base })
    watchRegistration(reg)
    setInterval(() => void reg.update().catch(() => undefined), UPDATE_CHECK_MS)
    return reg
  } catch (err) {
    console.warn('[pwa] service worker registration failed', err)
    return undefined
  }
}

function watchRegistration(reg: ServiceWorkerRegistration): void {
  // Only treat a waiting worker as an *update* when a page is already controlled;
  // on first install there is nothing to update from.
  const hasController = () => navigator.serviceWorker.controller !== null
  if (reg.waiting && hasController()) markUpdateReady(reg.waiting)

  reg.addEventListener('updatefound', () => {
    const worker = reg.installing
    if (!worker) return
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && hasController()) markUpdateReady(worker)
    })
  })
}

/** Test-only: reset module state between tests. */
export function __resetPwaForTests(): void {
  stopInstallListening?.()
  installStore.set({ deferred: null, installed: false })
  updateStore.set(null)
  reloading = false
}
