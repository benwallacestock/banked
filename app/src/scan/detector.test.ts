import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILD } from '../build'
import { MODEL_CHOICE_KEY, WARMUP_READS, WINDOW_READS } from './modelChoice'
import type { FromWorker, ToWorker } from './protocol'

// The detector worker, stood in for: each one keeps what it was sent.
class FakeWorker {
  static all: FakeWorker[] = []
  posted: ToWorker[] = []
  terminated = false
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(msg: ToWorker) {
    this.posted.push(msg)
  }
  terminate() {
    this.terminated = true
  }
  // The model loaded, with its config's threshold.
  ready(threshold = 0.5) {
    const load = this.posted[0] as Extract<ToWorker, { type: 'load' }>
    this.onmessage?.({
      data: {
        type: 'ready',
        backend: 'wasm',
        file: load.files[0]!,
        fileBytes: 1,
        inputW: 640,
        inputH: 384,
        portrait: null,
        loadMs: 1,
        config: { name: 'YOLOX', threshold, classes: ['n1'], inputW: 640, inputH: 384 },
        threads: 4,
        isolated: true,
        tried: [],
      },
    } as unknown as MessageEvent<FromWorker>)
  }
  failed(network = false) {
    this.onmessage?.({
      data: { type: 'failed', missing: false, network, tried: [] },
    } as unknown as MessageEvent<FromWorker>)
  }
  progress(received: number, total: number | null, done = false) {
    this.onmessage?.({
      data: { type: 'progress', progress: { received, total, done } },
    } as unknown as MessageEvent<FromWorker>)
  }
}

const last = () => FakeWorker.all.at(-1)!
const loaded = (w: FakeWorker) => (w.posted[0] as Extract<ToWorker, { type: 'load' }>).configFile

// A fresh page each time: the detector keeps one worker and one choice a visit.
async function page() {
  vi.resetModules()
  return import('./detector')
}

beforeEach(() => {
  FakeWorker.all = []
  vi.stubGlobal('Worker', FakeWorker)
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  localStorage.clear()
  sessionStorage.clear()
})

// The phone build (`pnpm phone`), whose Auto keeps the choice by the phone's
// speed: set before page() loads the detector afresh.
function phoneBuild() {
  vi.stubEnv('MODE', 'phone')
}

describe('the detector’s model in a production build', () => {
  it('loads the big model and uses its own config', async () => {
    const d = await page()
    d.warmDetector()
    expect(loaded(last())).toBe('/models/banked-nano.json')
    expect(last().posted[0]).toMatchObject({ files: ['/models/banked-nano.onnx', '/models/banked-nano.fp32.onnx'] })
    // No phone-build switches in a production build.
    expect(last().posted[0]).not.toHaveProperty('slow')
    expect(last().posted[0]).not.toHaveProperty('threads')
    last().ready(0.6)
    expect(d.modelState()).toMatchObject({ status: 'ready', id: 'big', auto: false, threshold: 0.6 })
  })

  it('stays on the big model however slow the phone, and keeps nothing on the device', async () => {
    const d = await page()
    d.warmDetector()
    last().ready()
    for (let i = 0; i < 200; i++) d.timeRead(2000)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(false)
    expect(d.modelChoice()).toBeNull()
    expect(FakeWorker.all).toHaveLength(1)
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBeNull()
    // Nothing to measure again.
    expect(d.measureAgain()).toBe(false)
    expect(FakeWorker.all).toHaveLength(1)
  })

  it('ignores the small model an earlier build remembered, and clears it', async () => {
    localStorage.setItem(
      MODEL_CHOICE_KEY,
      JSON.stringify({ model: 'small', ms: 450, at: Date.now() - 1000, build: BUILD.commit }),
    )
    localStorage.setItem('banked:other', 'kept')
    const d = await page()
    d.warmDetector()
    expect(loaded(last())).toBe('/models/banked-nano.json')
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBeNull()
    expect(localStorage.getItem('banked:other')).toBe('kept')
  })

  it('reports a big model that would not load as failed, with no small one to fall back on', async () => {
    const d = await page()
    d.warmDetector()
    last().failed()
    expect(FakeWorker.all).toHaveLength(1)
    expect(d.modelState().status).toBe('failed')
  })
})

describe('the detector’s choice of model (phone build, Auto)', () => {
  beforeEach(phoneBuild)

  it('starts on the big model, chosen automatically', async () => {
    const d = await page()
    d.warmDetector()
    expect(loaded(last())).toBe('/models/banked-nano.json')
    last().ready(0.6)
    expect(d.modelState()).toMatchObject({ status: 'ready', id: 'big', auto: true, threshold: 0.6 })
  })

  it('moves a slow phone to the small model at a safe moment, remembers it, and stays there', async () => {
    const d = await page()
    d.warmDetector()
    const big = last()
    big.ready()
    for (let i = 0; i < WARMUP_READS + WINDOW_READS; i++) d.timeRead(450)
    expect(JSON.parse(localStorage.getItem(MODEL_CHOICE_KEY)!)).toMatchObject({
      model: 'small',
      ms: 450,
      build: BUILD.commit,
    })
    // Not while a hand is locked, nor while the scan is paused.
    expect(d.switchIfSlow({ locked: true, scanning: true })).toBe(false)
    expect(d.switchIfSlow({ locked: false, scanning: false })).toBe(false)
    expect(FakeWorker.all).toHaveLength(1)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(true)
    expect(big.terminated).toBe(true)
    expect(loaded(last())).toBe('/models/banked-small.json')
    expect(d.modelState().status).toBe('loading')
    last().ready(0.45)
    expect(d.modelState()).toMatchObject({ id: 'small', auto: true, threshold: 0.45 })
    // However fast or slow it reads now, it stays small for the visit.
    for (let i = 0; i < 100; i++) d.timeRead(i % 2 ? 40 : 2000)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(false)
    expect(FakeWorker.all).toHaveLength(2)
  })

  it('keeps a fast phone on the big model', async () => {
    const d = await page()
    d.warmDetector()
    last().ready()
    for (let i = 0; i < 200; i++) d.timeRead(i === 50 ? 5000 : 220)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(false)
    expect(JSON.parse(localStorage.getItem(MODEL_CHOICE_KEY)!)).toMatchObject({ model: 'big', ms: 220 })
  })

  it('starts the next visit on the small model the device remembers, until it is out of date', async () => {
    const kept = { model: 'small', ms: 450, at: Date.now() - 1000, build: BUILD.commit }
    localStorage.setItem(MODEL_CHOICE_KEY, JSON.stringify(kept))
    let d = await page()
    d.warmDetector()
    expect(loaded(last())).toBe('/models/banked-small.json')
    localStorage.setItem(MODEL_CHOICE_KEY, JSON.stringify({ ...kept, build: 'older' }))
    d = await page()
    d.warmDetector()
    expect(loaded(last())).toBe('/models/banked-nano.json')
  })

  it('goes back to the big model if the small one will not load', async () => {
    localStorage.setItem(
      MODEL_CHOICE_KEY,
      JSON.stringify({ model: 'small', ms: 450, at: Date.now(), build: BUILD.commit }),
    )
    const d = await page()
    d.warmDetector()
    last().failed()
    expect(loaded(last())).toBe('/models/banked-nano.json')
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBeNull()
    last().ready()
    for (let i = 0; i < WARMUP_READS + WINDOW_READS; i++) d.timeRead(450)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(false)
  })

  it('does not time the reads just after a pause', async () => {
    const d = await page()
    d.warmDetector()
    last().ready()
    for (let i = 0; i < WARMUP_READS + WINDOW_READS - 1; i++) d.timeRead(450)
    d.pauseTiming()
    for (let i = 0; i < WARMUP_READS; i++) d.timeRead(5000)
    expect(d.modelChoice()?.verdict).toBeNull()
    d.timeRead(450)
    expect(d.modelChoice()?.verdict).toBe('slow')
  })

  it('measures again from the big model when asked', async () => {
    const d = await page()
    d.warmDetector()
    last().ready()
    for (let i = 0; i < WARMUP_READS + WINDOW_READS; i++) d.timeRead(450)
    d.switchIfSlow({ locked: false, scanning: true })
    last().ready()
    expect(d.measureAgain()).toBe(true)
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBeNull()
    expect(loaded(last())).toBe('/models/banked-nano.json')
  })
})

describe('the scanner’s download', () => {
  it('says how far the files have come while it loads, with the sizes the build measured', async () => {
    const d = await page()
    const before = Date.now()
    d.warmDetector()
    const load = last().posted[0] as Extract<ToWorker, { type: 'load' }>
    expect(load.sizes?.['/models/banked-nano.onnx']).toBeGreaterThan(0)
    expect(load.runtimeBytes).toBeGreaterThan(0)
    const state = d.modelState()
    expect(state).toMatchObject({ status: 'loading', progress: null })
    expect(state.status === 'loading' && state.since).toBeGreaterThanOrEqual(before)
    last().progress(5, 20)
    expect(d.modelState()).toMatchObject({ status: 'loading', progress: { received: 5, total: 20 } })
    last().ready()
    expect(d.modelState().status).toBe('ready')
  })

  it('says the files did not come down, and loads again from the start when asked', async () => {
    const d = await page()
    d.warmDetector()
    const first = last()
    first.failed(true)
    expect(d.modelState().status).toBe('offline')
    d.retryDetector()
    expect(first.terminated).toBe(true)
    expect(FakeWorker.all).toHaveLength(2)
    expect(d.modelState()).toMatchObject({ status: 'loading', progress: null })
    last().ready()
    expect(d.modelState().status).toBe('ready')
    // Only after a failed download: a scanner that loaded is left alone.
    d.retryDetector()
    expect(FakeWorker.all).toHaveLength(2)
  })

  it('keeps a slow phone on the small model when only the network failed (phone build)', async () => {
    phoneBuild()
    localStorage.setItem(
      MODEL_CHOICE_KEY,
      JSON.stringify({ model: 'small', ms: 450, at: Date.now(), build: BUILD.commit }),
    )
    const d = await page()
    d.warmDetector()
    last().failed(true)
    expect(FakeWorker.all).toHaveLength(1)
    expect(d.modelState().status).toBe('offline')
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).not.toBeNull()
  })

  it('ignores a worker it has moved on from', async () => {
    const d = await page()
    d.warmDetector()
    const old = last()
    d.restartDetector()
    old.progress(1, 2)
    old.failed(true)
    expect(d.modelState()).toMatchObject({ status: 'loading', progress: null })
  })
})

describe('the benchmark’s hold on the scanner (phone build)', () => {
  it('runs the big model at the scanner’s default threads, keeps its reads out of the choice, then puts it all back', async () => {
    phoneBuild()
    const d = await page()
    d.warmDetector()
    const own = last()
    own.ready()
    for (let i = 0; i < WARMUP_READS + 10; i++) d.timeRead(220)
    const before = d.modelChoice()
    expect(before?.times).toHaveLength(10)
    d.holdModel('big', null)
    // The same model at the same threads needs no new worker.
    expect(FakeWorker.all).toHaveLength(1)
    // However slow its reads, they reach neither the choice nor the device.
    for (let i = 0; i < 100; i++) d.timeRead(5000)
    expect(d.switchIfSlow({ locked: false, scanning: true })).toBe(false)
    expect(d.modelChoice()).toEqual(before)
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBeNull()
    expect(d.releaseModel()).toBe(false)
    expect(d.modelChoice()).toEqual({ ...before, skip: WARMUP_READS })
  })

  it('takes a worker of its own at the test options’ threads, and leaves the options as they were', async () => {
    phoneBuild()
    sessionStorage.setItem('banked:phone:threads', '2')
    const d = await page()
    d.warmDetector()
    expect(last().posted[0]).toMatchObject({ threads: 2 })
    last().ready()
    d.holdModel('big', null)
    expect(FakeWorker.all).toHaveLength(2)
    expect(last().posted[0]).not.toHaveProperty('threads')
    last().ready()
    expect(d.releaseModel()).toBe(true)
    expect(last().posted[0]).toMatchObject({ threads: 2 })
    expect(sessionStorage.getItem('banked:phone:threads')).toBe('2')
  })

  it('takes a worker of its own for another model, and gives the scanner its own back', async () => {
    phoneBuild()
    const kept = { model: 'small', ms: 450, at: Date.now() - 1000, build: BUILD.commit }
    localStorage.setItem(MODEL_CHOICE_KEY, JSON.stringify(kept))
    const d = await page()
    d.warmDetector()
    last().ready()
    expect(d.modelState()).toMatchObject({ id: 'small', auto: true })
    const before = d.modelChoice()
    d.holdModel('big', null)
    const heldWorker = last()
    expect(FakeWorker.all).toHaveLength(2)
    expect(FakeWorker.all[0]!.terminated).toBe(true)
    expect(loaded(heldWorker)).toBe('/models/banked-nano.json')
    expect(heldWorker.posted[0]).not.toHaveProperty('threads')
    heldWorker.ready()
    expect(d.modelState()).toMatchObject({ id: 'big', auto: false })
    for (let i = 0; i < 50; i++) d.timeRead(100)
    expect(d.releaseModel()).toBe(true)
    expect(heldWorker.terminated).toBe(true)
    expect(loaded(last())).toBe('/models/banked-small.json')
    last().ready()
    expect(d.modelState()).toMatchObject({ id: 'small', auto: true })
    expect(d.modelChoice()).toEqual({ ...before, skip: WARMUP_READS })
    expect(JSON.parse(localStorage.getItem(MODEL_CHOICE_KEY)!)).toEqual(kept)
  })

  it('holds nothing in a production build', async () => {
    const d = await page()
    d.warmDetector()
    last().ready()
    d.holdModel('small', 1)
    expect(FakeWorker.all).toHaveLength(1)
    expect(d.releaseModel()).toBe(false)
  })
})
