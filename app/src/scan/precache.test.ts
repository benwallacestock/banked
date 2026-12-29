import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Progress, SCANNER_BYTES } from './download'
import { installProgress, PROGRESS_CHANNEL, waitForInstall } from './precache'

const registration = vi.hoisted(() => ({ value: null as unknown, again: [] as boolean[] }))
vi.mock('../app/update', () => ({
  serviceWorkerRegistration: async (again = false) => {
    registration.again.push(again)
    return registration.value
  },
}))

// The scanner's files as a production build measures them: the runtime and
// the big model alone.
const BYTES = {
  runtime: 100,
  files: {
    'models/banked-nano.onnx': 96,
    'models/banked-nano.json': 4,
  },
}

describe('the install’s progress', () => {
  it('counts the files the build precaches: the runtime and the big model, not the small one', () => {
    expect(SCANNER_BYTES.runtime).toBeGreaterThan(0)
    expect(Object.keys(SCANNER_BYTES.files).sort()).toEqual(['models/banked-nano.json', 'models/banked-nano.onnx'])
  })

  it('counts the scanner’s files the install fetches against their sizes from the build', () => {
    const p = installProgress(
      {
        '/assets/ort-wasm-simd-threaded-abc.wasm': { received: 100, done: true },
        '/models/banked-nano.onnx': { received: 30, done: false },
        // Not one of the scanner's: not counted.
        '/assets/app.js': { received: 999, done: true },
      },
      BYTES,
      '/',
      '/assets/ort-wasm-simd-threaded-abc.wasm',
    )
    expect(p).toEqual({ received: 130, total: 200, done: false })
  })

  it('is right before the install reaches the scanner’s files', () => {
    expect(installProgress({}, BYTES, '/', '/r.wasm')).toEqual({ received: 0, total: 200, done: false })
  })

  it('is done, at the full total, once the runtime and the big model are in', () => {
    const p = installProgress(
      {
        '/r.wasm': { received: 100, done: true },
        '/models/banked-nano.onnx': { received: 96, done: true },
        '/models/banked-nano.json': { received: 4, done: true },
      },
      BYTES,
      '/',
      '/r.wasm',
    )
    expect(p).toEqual({ received: 200, total: 200, done: true })
  })
})

// The page's worker container and the worker installing, stood in for.
class FakeInstalling extends EventTarget {
  state: ServiceWorkerState = 'installing'
  become(state: ServiceWorkerState) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

class FakeContainer extends EventTarget {
  controller: object | null = null
  claim() {
    this.controller = {}
    this.dispatchEvent(new Event('controllerchange'))
  }
}

class FakeChannel {
  static all: FakeChannel[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  sent: unknown[] = []
  closed = false
  constructor(public name: string) {
    FakeChannel.all.push(this)
  }
  postMessage(data: unknown) {
    this.sent.push(data)
  }
  close() {
    this.closed = true
  }
  hear(data: unknown) {
    this.onmessage?.({ data } as MessageEvent)
  }
}

let container: FakeContainer

beforeEach(() => {
  container = new FakeContainer()
  vi.stubGlobal('navigator', { serviceWorker: container })
  vi.stubGlobal('BroadcastChannel', FakeChannel)
  FakeChannel.all = []
  registration.again = []
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a first visit’s scan, while the worker installs', () => {
  it('follows the install’s progress, then loads from the cache once the worker takes charge', async () => {
    const installing = new FakeInstalling()
    registration.value = { installing, waiting: null, active: null }
    const seen: Progress[] = []
    const result = waitForInstall((p) => seen.push(p))
    await tick()
    const channel = FakeChannel.all[0]!
    expect(channel.name).toBe(PROGRESS_CHANNEL)
    // It asks at once, so a page arriving mid-install hears what came before.
    expect(channel.sent).toEqual([{ type: 'ask' }])
    channel.hear({ files: { '/models/banked-nano.onnx': { received: 1000, done: false } } })
    expect(seen.at(-1)?.received).toBe(1000)
    installing.become('installed')
    await tick()
    expect(channel.closed).toBe(true)
    container.claim()
    expect(await result).toBe('cached')
  })

  it('fetches the files itself when the install fails', async () => {
    const installing = new FakeInstalling()
    registration.value = { installing, waiting: null, active: null }
    const result = waitForInstall(() => {})
    await tick()
    installing.become('redundant')
    expect(await result).toBe('fetch')
  })

  it('registers again when the last install failed, so the files still come down once', async () => {
    registration.value = null
    expect(await waitForInstall(() => {})).toBe('fetch')
    expect(registration.again).toEqual([true])
  })

  it('fetches the files itself if the worker never takes charge', async () => {
    vi.useFakeTimers()
    registration.value = { installing: null, waiting: null, active: {} }
    const result = waitForInstall(() => {})
    await vi.advanceTimersByTimeAsync(5000)
    expect(await result).toBe('fetch')
  })

  it('does not keep a reload that bypassed the worker waiting', async () => {
    vi.useFakeTimers()
    registration.value = { installing: null, waiting: null, active: { state: 'activated' } }
    const result = waitForInstall(() => {})
    await vi.advanceTimersByTimeAsync(500)
    expect(await result).toBe('fetch')
  })

  it('loads from the cache when the install is over and the worker takes charge', async () => {
    registration.value = { installing: null, waiting: null, active: {} }
    const result = waitForInstall(() => {})
    await tick()
    container.claim()
    expect(await result).toBe('cached')
  })
})
