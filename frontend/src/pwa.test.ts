import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerServiceWorker } from './pwa'

const loaded = vi.hoisted(() => [] as string[])
vi.mock('./pages/ServicesCatalogPage', () => {
  loaded.push('services')
  return {}
})
vi.mock('./pages/TrackPage', () => {
  loaded.push('track')
  return {}
})
vi.mock('./pages/VerifyPage', () => {
  loaded.push('verify')
  return {}
})

function fakeServiceWorker() {
  const listeners = new Map<string, () => void>()
  return {
    controller: null,
    register: vi.fn().mockResolvedValue({}),
    addEventListener: vi.fn((type: string, listener: () => void) => listeners.set(type, listener)),
    fire: (type: string) => listeners.get(type)?.(),
  }
}

describe('registerServiceWorker', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('registers nothing in development', () => {
    const serviceWorker = fakeServiceWorker()
    vi.stubGlobal('navigator', { serviceWorker })

    registerServiceWorker()
    window.dispatchEvent(new Event('load'))

    expect(serviceWorker.register).not.toHaveBeenCalled()
  })

  it('fetches the offline pages once the new worker controls the page', async () => {
    vi.stubEnv('PROD', true)
    const serviceWorker = fakeServiceWorker()
    vi.stubGlobal('navigator', { serviceWorker })
    vi.stubGlobal('requestIdleCallback', (run: () => void) => run())

    registerServiceWorker()
    window.dispatchEvent(new Event('load'))

    expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js')
    await vi.waitFor(() =>
      expect(serviceWorker.addEventListener).toHaveBeenCalledWith('controllerchange', expect.any(Function), { once: true }),
    )
    expect(loaded).toEqual([])

    serviceWorker.fire('controllerchange')

    await vi.waitFor(() => expect(loaded).toEqual(['services', 'track', 'verify']))
  })
})
