import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Detection } from './detect'
import { IDLE_INTERVAL_MS, SCAN_INTERVAL_MS } from './pace'
import { Perf } from './perf'
import { perfLine, type Scanner, useScanner } from './useScanner'

// The worker, stood in for: every frame sent is answered at once with `view`.
const detector = vi.hoisted(() => ({
  sent: [] as { id: number; size: { width: number; height: number } }[],
  handler: null as null | ((msg: unknown) => void),
  view: [] as { cls: string; score: number; at: [number, number] }[],
  // The phone build's model choice hooks (detector.ts): each read's time,
  // the moments a move to the small model was asked about, and the answer.
  timed: [] as number[],
  asked: [] as { locked: boolean; scanning: boolean }[],
  slow: false,
  paused: 0,
  // The benchmark's hold on the model (holdModel, releaseModel).
  held: [] as [string, number | null][],
  released: 0,
}))

vi.mock('./detector', () => {
  const ready = {
    status: 'ready',
    backend: 'wasm',
    file: 'm.onnx',
    fileBytes: 1,
    inputW: 640,
    inputH: 384,
    portrait: null,
    threads: 4,
    isolated: true,
    id: 'big',
    auto: true,
    threshold: 0.5,
  }
  return {
    modelState: () => ready,
    subscribeModel: () => () => undefined,
    warmDetector: () => undefined,
    timeRead: (ms: number) => {
      detector.timed.push(ms)
    },
    pauseTiming: () => {
      detector.paused++
    },
    holdModel: (id: string, threads: number | null) => {
      detector.held.push([id, threads])
    },
    releaseModel: () => {
      detector.released++
      return true
    },
    switchIfSlow: (moment: { locked: boolean; scanning: boolean }) => {
      detector.asked.push(moment)
      return detector.slow && !moment.locked && moment.scanning
    },
    onDetections: (h: (msg: unknown) => void) => {
      detector.handler = h
    },
    sendFrame: (msg: { id: number; size: { width: number; height: number } }) => {
      detector.sent.push(msg)
      const { width, height } = msg.size
      // Cards a fifth of the width wide, at fractions of the bitmap.
      const detections: Detection[] = detector.view.map((c) => ({
        cls: c.cls as Detection['cls'],
        score: c.score,
        box: {
          x1: (c.at[0] - 0.1) * width,
          y1: (c.at[1] - 0.08) * height,
          x2: (c.at[0] + 0.1) * width,
          y2: (c.at[1] + 0.08) * height,
        },
      }))
      queueMicrotask(() =>
        detector.handler?.({
          type: 'result',
          id: msg.id,
          detections,
          width,
          height,
          r: 384 / width,
          mode: 'turned',
          timing: { prepMs: 1, runMs: 240, decodeMs: 1 },
          picture: { brightness: 100, sharpness: 1.2 },
        }),
      )
    },
  }
})

let scanner: Scanner
// The hook under test: the production build's, or the phone build's (phoneBuild).
let useScannerInForce = useScanner
function Harness({ active }: { active: boolean }) {
  scanner = useScannerInForce(active)
  return (
    <div ref={scanner.stripRef}>
      <div>
        <video ref={scanner.videoRef} playsInline muted />
      </div>
      <canvas ref={scanner.canvasRef} />
    </div>
  )
}

let visibility: DocumentVisibilityState = 'visible'
const restore: (() => void)[] = []
function stub<T extends object>(target: T, key: string, value: PropertyDescriptor) {
  const before = Object.getOwnPropertyDescriptor(target, key)
  Object.defineProperty(target, key, { configurable: true, ...value })
  restore.push(() => (before ? Object.defineProperty(target, key, before) : delete (target as never)[key]))
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  })
  detector.sent = []
  detector.view = []
  detector.timed = []
  detector.asked = []
  detector.slow = false
  detector.paused = 0
  detector.held = []
  detector.released = 0
  visibility = 'visible'
  stub(HTMLElement.prototype, 'clientWidth', { get: () => 390 })
  stub(HTMLElement.prototype, 'clientHeight', { get: () => 300 })
  stub(HTMLMediaElement.prototype, 'readyState', { get: () => 4 })
  stub(HTMLVideoElement.prototype, 'videoWidth', { get: () => 1080 })
  stub(HTMLVideoElement.prototype, 'videoHeight', { get: () => 1920 })
  stub(HTMLMediaElement.prototype, 'play', { value: () => Promise.resolve() })
  stub(document, 'visibilityState', { get: () => visibility })
  stub(window, 'isSecureContext', { get: () => true })
  stub(navigator, 'mediaDevices', {
    // A track that reports no capabilities, as Firefox's: no torch is offered.
    value: {
      getUserMedia: async () => {
        const track = { stop() {}, applyConstraints: async () => {} }
        return { getTracks: () => [track], getVideoTracks: () => [track] }
      },
    },
  })
  stub(window, 'matchMedia', { value: () => ({ matches: false }) })
  stub(globalThis, 'createImageBitmap', { value: async () => ({ width: 1080, height: 1800, close() {} }) })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  for (const undo of restore.splice(0).reverse()) undo()
  if (useScannerInForce !== useScanner) {
    useScannerInForce = useScanner
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})

// The phone build (`pnpm phone`): the scanner loaded afresh in its mode, for
// what only it does, such as its Auto's choice of model by the phone's speed.
async function phoneBuild() {
  vi.stubEnv('MODE', 'phone')
  vi.resetModules()
  useScannerInForce = (await import('./useScanner')).useScanner
}

// The camera starts (a promise, then a render) before the loop reads.
async function start() {
  for (let i = 0; i < 4; i++) await run(10)
}

async function run(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

const hand = [
  { cls: 'n3', score: 0.95, at: [0.3, 0.5] as [number, number] },
  { cls: 'n7', score: 0.95, at: [0.6, 0.5] as [number, number] },
]

describe('the scan loop', () => {
  it('reads at most 8 frames a second while cards are in view, however fast results come back', async () => {
    // Two cards read as +2, which no hand holds, hold the lock, so the scan keeps reading.
    detector.view = [
      { cls: 'n3', score: 0.95, at: [0.2, 0.5] },
      { cls: 'plus2', score: 0.95, at: [0.4, 0.5] },
      { cls: 'n7', score: 0.95, at: [0.6, 0.5] },
      { cls: 'plus2', score: 0.95, at: [0.8, 0.5] },
    ]
    render(<Harness active />)
    await start()
    const before = detector.sent.length
    await run(1000)
    expect(scanner.locked).toBe(false)
    // Results come back at once; without the pace it would be one a frame.
    expect(detector.sent.length - before).toBeLessThanOrEqual(1000 / SCAN_INTERVAL_MS + 1)
    expect(detector.sent.length - before).toBeGreaterThanOrEqual(1000 / SCAN_INTERVAL_MS - 1)
  })

  it('drops to 2 a second with nothing in view', async () => {
    render(<Harness active />)
    await start()
    await run(1500)
    const before = detector.sent.length
    await run(2000)
    expect(detector.sent.length - before).toBeLessThanOrEqual(2000 / IDLE_INTERVAL_MS + 1)
  })

  it('locks a steady hand as soon as before, then reads nothing while locked', async () => {
    detector.view = hand
    render(<Harness active />)
    let lockedAt = -1
    for (let t = 0; t < 2000 && lockedAt < 0; t += 25) {
      await run(25)
      if (scanner.locked) lockedAt = t
    }
    // Two reads to count the cards, then the half-second hold: well under a second.
    expect(lockedAt).toBeGreaterThan(0)
    expect(lockedAt).toBeLessThan(900)
    const sent = detector.sent.length
    await run(3000)
    expect(detector.sent.length).toBe(sent)
    // A new hand reads again.
    act(() => scanner.newHand())
    await run(500)
    expect(detector.sent.length).toBeGreaterThan(sent)
  })

  it('never times a read for a choice of model, nor asks to move, in a production build', async () => {
    detector.view = hand
    render(<Harness active />)
    for (let t = 0; t < 2000 && !scanner.locked; t += 25) await run(25)
    expect(scanner.locked).toBe(true)
    act(() => scanner.newHand())
    await run(500)
    act(() => {
      visibility = 'hidden'
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await run(50)
    expect(detector.sent.length).toBeGreaterThan(2)
    expect(detector.timed).toEqual([])
    expect(detector.asked).toEqual([])
    expect(detector.paused).toBe(0)
  })

  it('times each read for the model choice, and asks to move only while scanning an unlocked hand (phone build)', async () => {
    await phoneBuild()
    detector.view = hand
    render(<Harness active />)
    for (let t = 0; t < 2000 && !scanner.locked; t += 25) await run(25)
    expect(scanner.locked).toBe(true)
    expect(detector.timed.length).toBeGreaterThan(2)
    expect(detector.timed.every((ms) => ms === 240)).toBe(true)
    // Never asked on the read that locked, nor while locked.
    expect(detector.asked.every((m) => !m.locked && m.scanning)).toBe(true)
    const asked = detector.asked.length
    expect(asked).toBe(detector.timed.length - 1)
    await run(2000)
    expect(detector.asked.length).toBe(asked)
  })

  it('tracks the cards afresh when the phone moves to the small model, keeping the hand saved last held (phone build)', async () => {
    await phoneBuild()
    detector.view = hand
    render(<Harness active />)
    act(() => scanner.newHand(['n3', 'n7']))
    await start()
    await run(500)
    // The last hand's cards: held, not locked.
    expect(scanner.reading.sameAsSaved).toBe(true)
    detector.slow = true
    await run(300)
    detector.slow = false
    await run(2000)
    expect(scanner.locked).toBe(false)
    expect(scanner.reading.sameAsSaved).toBe(true)
  })

  it('does not time the reads after a pause (phone build)', async () => {
    await phoneBuild()
    render(<Harness active />)
    await start()
    const paused = detector.paused
    act(() => {
      visibility = 'hidden'
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await run(50)
    expect(detector.paused).toBe(paused + 1)
  })

  it('reads nothing while the page is hidden', async () => {
    detector.view = hand
    render(<Harness active />)
    await start()
    await run(300)
    expect(detector.sent.length).toBeGreaterThan(0)
    act(() => {
      visibility = 'hidden'
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await run(50)
    const sent = detector.sent.length
    await run(3000)
    expect(detector.sent.length).toBe(sent)
    expect(scanner.camera).toBe('off')
  })

  it('reads nothing when not active (tap mode, or a dialog over it)', async () => {
    detector.view = hand
    render(<Harness active={false} />)
    await run(2000)
    expect(detector.sent).toEqual([])
  })
})

describe('the benchmark’s live section', () => {
  it('runs the camera under the test options on the big model, times the loop, then puts everything back', async () => {
    vi.stubEnv('MODE', 'phone')
    vi.resetModules()
    try {
      const phone = await import('./useScanner')
      let s: Scanner | undefined
      function PhoneHarness({ active }: { active: boolean }) {
        s = phone.useScanner(active)
        return (
          <div ref={s.stripRef}>
            <div>
              <video ref={s.videoRef} playsInline muted />
            </div>
            <canvas ref={s.canvasRef} />
          </div>
        )
      }
      detector.view = hand
      const { rerender } = render(<PhoneHarness active />)
      await start()
      expect(s!.camera).toBe('live')
      // The panel opens: the scan stops, as under any dialog.
      rerender(<PhoneHarness active={false} />)
      await run(200)
      expect(s!.camera).toBe('off')
      let live: Awaited<ReturnType<Scanner['liveTest']>> | undefined
      void s!.liveTest(2000, new AbortController().signal).then((r) => {
        live = r
      })
      for (let i = 0; i < 50 && !live; i++) await run(100)
      expect(detector.held).toEqual([['big', null]])
      expect(live).toMatchObject({ status: 'ok', seconds: 2 })
      if (live?.status !== 'ok') throw new Error('no live section')
      // At the full rate however long nothing changes, and locks let go so the reads go on.
      expect(live.reads).toBeGreaterThanOrEqual(14)
      expect(live.locks).toBeGreaterThanOrEqual(1)
      expect(live.inference?.median).toBe(240)
      expect(live.model).toMatchObject({ id: 'big', threads: 4 })
      // Everything back: the model, no lock, the camera off under the panel again.
      expect(detector.released).toBe(1)
      expect(s!.locked).toBe(false)
      await run(200)
      expect(s!.camera).toBe('off')
      const sent = detector.sent.length
      await run(1000)
      expect(detector.sent).toHaveLength(sent)
    } finally {
      vi.unstubAllEnvs()
      vi.resetModules()
    }
  })

  it('skips without a camera running, and does nothing in a production build', async () => {
    render(<Harness active={false} />)
    await run(100)
    expect(await scanner.liveTest(1000, new AbortController().signal)).toEqual({
      status: 'skipped',
      reason: 'not the phone build',
    })
    expect(detector.held).toEqual([])
  })
})

describe('the phone build’s line by the captures badge', () => {
  const ready = {
    status: 'ready' as const,
    backend: 'wasm' as const,
    file: '/models/banked-small.onnx',
    fileBytes: 1,
    inputW: 640,
    inputH: 384,
    portrait: null,
    threads: 4,
    isolated: true,
    id: 'small',
    auto: true,
    threshold: 0.5,
  }

  it('names the model in force, whether the phone’s speed chose it, threads and the time a read', () => {
    let now = 0
    const perf = new Perf(() => now)
    for (const ms of [58, 61, 64]) {
      perf.record('inference', ms)
      now += 100
    }
    expect(perfLine(ready, perf, null)).toBe('small (auto) · 4 threads · 61 ms')
    expect(perfLine({ ...ready, id: 'big', auto: false, threads: 1 }, perf, null, 4)).toBe(
      'big · 1 thread · 61 ms · slow 4×',
    )
    expect(perfLine({ ...ready, id: 'tiny-v1-576', auto: false }, new Perf(), null)).toBe('576 · 4 threads')
    expect(perfLine({ status: 'loading', since: 0, progress: null }, perf, null)).toBe('loading the model')
  })
})
