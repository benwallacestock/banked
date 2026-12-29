import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropServiceWorkers } from './serviceWorker'

describe('dropServiceWorkers', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('unregisters every service worker and empties every cache', async () => {
    const unregister = vi.fn(() => Promise.resolve(true))
    vi.stubGlobal('navigator', {
      ...navigator,
      serviceWorker: { getRegistrations: () => Promise.resolve([{ unregister }, { unregister }]) },
    })
    const deleted: string[] = []
    vi.stubGlobal('caches', {
      keys: () => Promise.resolve(['workbox-precache-v2-https://x/', 'detector-runtime']),
      delete: (name: string) => Promise.resolve(deleted.push(name) > 0),
    })
    expect(await dropServiceWorkers()).toBe(2)
    expect(unregister).toHaveBeenCalledTimes(2)
    expect(deleted).toEqual(['workbox-precache-v2-https://x/', 'detector-runtime'])
  })

  it('does nothing where there are no service workers or caches', async () => {
    expect(await dropServiceWorkers()).toBe(0)
  })
})
