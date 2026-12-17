import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  __resetPwaForTests,
  createStore,
  detectIOS,
  installStore,
  isStandalone,
  listenForInstallPrompt,
  onUpdateReady,
  markUpdateReady,
  promptInstall,
  updateStore,
} from '../../pwa'

function fakePromptEvent(outcome: 'accepted' | 'dismissed') {
  const e = new Event('beforeinstallprompt', { cancelable: true })
  const prompt = vi.fn(() => Promise.resolve())
  Object.assign(e, { platforms: ['web'], prompt, userChoice: Promise.resolve({ outcome, platform: 'web' }) })
  return { e, prompt }
}

afterEach(() => __resetPwaForTests())

describe('createStore', () => {
  it('notifies subscribers on change only, and unsubscribes', () => {
    const s = createStore(1)
    const l = vi.fn()
    const off = s.subscribe(l)
    s.set(1)
    expect(l).not.toHaveBeenCalled()
    s.set(2)
    expect(l).toHaveBeenCalledTimes(1)
    expect(s.get()).toBe(2)
    off()
    s.set(3)
    expect(l).toHaveBeenCalledTimes(1)
  })
})

describe('detectIOS', () => {
  it('detects iPhone and iPadOS-as-Mac, not desktop Mac or Android', () => {
    expect(detectIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true)
    expect(detectIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5)).toBe(true)
    expect(detectIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 0)).toBe(false)
    expect(detectIOS('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5)).toBe(false)
  })
})

describe('isStandalone', () => {
  it('reads display-mode and iOS navigator.standalone', () => {
    expect(isStandalone({ matchMedia: () => ({ matches: true }) })).toBe(true)
    expect(isStandalone({ matchMedia: () => ({ matches: false }) })).toBe(false)
    expect(isStandalone({ navigator: { standalone: true } })).toBe(true)
    expect(isStandalone({})).toBe(false)
  })
})

describe('install prompt', () => {
  it('captures beforeinstallprompt, prevents the default infobar and accepts', async () => {
    const target = new EventTarget()
    listenForInstallPrompt(target)
    const { e, prompt } = fakePromptEvent('accepted')
    target.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(installStore.get().deferred).toBe(e)

    await expect(promptInstall()).resolves.toBe('accepted')
    expect(prompt).toHaveBeenCalledTimes(1)
    expect(installStore.get()).toEqual({ deferred: null, installed: true })
  })

  it('a dismissed prompt cannot be reused', async () => {
    const target = new EventTarget()
    listenForInstallPrompt(target)
    target.dispatchEvent(fakePromptEvent('dismissed').e)
    await expect(promptInstall()).resolves.toBe('dismissed')
    expect(installStore.get().installed).toBe(false)
    await expect(promptInstall()).resolves.toBe('unavailable')
  })

  it('is unavailable without a captured event and ignores plain events', async () => {
    const target = new EventTarget()
    listenForInstallPrompt(target)
    target.dispatchEvent(new Event('beforeinstallprompt'))
    expect(installStore.get().deferred).toBeNull()
    await expect(promptInstall()).resolves.toBe('unavailable')
  })

  it('is idempotent, marks appinstalled and stops listening on cleanup', () => {
    const target = new EventTarget()
    const add = vi.spyOn(target, 'addEventListener')
    const stop = listenForInstallPrompt(target)
    expect(listenForInstallPrompt(target)).toBe(stop)
    expect(add).toHaveBeenCalledTimes(2)

    target.dispatchEvent(fakePromptEvent('accepted').e)
    target.dispatchEvent(new Event('appinstalled'))
    expect(installStore.get()).toEqual({ deferred: null, installed: true })

    __resetPwaForTests()
    target.dispatchEvent(fakePromptEvent('accepted').e)
    expect(installStore.get().deferred).toBeNull()
  })
})

describe('update ready', () => {
  it('records the waiting worker once and notifies listeners', () => {
    const worker = { postMessage: vi.fn() } as unknown as ServiceWorker
    const cb = vi.fn()
    const off = onUpdateReady(cb)
    expect(cb).not.toHaveBeenCalled()
    markUpdateReady(worker)
    markUpdateReady(worker)
    expect(updateStore.get()).toBe(worker)
    expect(cb).toHaveBeenCalledTimes(1)
    off()

    const late = vi.fn()
    onUpdateReady(late)()
    expect(late).toHaveBeenCalledWith(worker)
  })
})
