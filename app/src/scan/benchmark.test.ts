import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CardName } from '../cards'
import {
  type BenchDeps,
  type BenchManifest,
  benchmarkPlan,
  Cancelled,
  handOf,
  type LiveSection,
  liveSummary,
  MAX_PASSES,
  MIN_TIMED_MS,
  runBenchmark,
  type Step,
  stats,
  stepName,
  WARMUP_READS,
  type WorkerLike,
} from './benchmark'
import { MODEL_CHOICE_KEY } from './modelChoice'
import { currentPhoneOptions } from './phoneOptions'
import type { FromWorker, ToWorker } from './protocol'

describe('the benchmark’s plan', () => {
  it('runs every model at 4, 2 and 1 threads, the first again, then the live camera', () => {
    const plan = benchmarkPlan()
    expect(plan.map(stepName)).toEqual([
      'Big, 4 threads',
      'Big, 2 threads',
      'Big, 1 thread',
      'Small, 4 threads',
      'Small, 2 threads',
      'Small, 1 thread',
      '576, 4 threads',
      '576, 2 threads',
      '576, 1 thread',
      'Big, 4 threads again',
      'Live camera',
    ])
    expect(plan[0]).toEqual({ kind: 'model', model: 'big', label: 'Big', threads: 4, repeat: false })
    expect(plan[9]).toEqual({ ...plan[0], repeat: true })
    expect(plan.filter((s) => s.kind === 'model' && s.model === 'tiny-v1-576')).toHaveLength(3)
  })
})

describe('the benchmark’s statistics', () => {
  it('takes the median, p10 and p90 by nearest rank, as the perf line does', () => {
    const values = Array.from({ length: 20 }, (_, i) => 100 + i)
    expect(stats(values.reverse())).toEqual({ n: 20, median: 110, p10: 102, p90: 118, min: 100, max: 119 })
    expect(stats([42.26])).toEqual({ n: 1, median: 42.3, p10: 42.3, p90: 42.3, min: 42.3, max: 42.3 })
    expect(stats([])).toBeNull()
  })

  it('judges a hand as banked-eval-hands does: classes at the threshold, card backs left out', () => {
    const dets = [
      { cls: 'n5' as CardName, score: 0.9 },
      { cls: 'n5' as CardName, score: 0.8 },
      { cls: 'back' as CardName, score: 0.95 },
      { cls: 'plus2' as CardName, score: 0.49 },
      { cls: 'x2' as CardName, score: 0.5 },
    ]
    expect(handOf(dets, 0.5)).toEqual(['n5', 'x2'])
  })

  it('sums up the scan loop’s own reads for the live section', () => {
    const samples = Array.from({ length: 11 }, (_, i) => ({
      at: 1000 + i * 250,
      readMs: 8,
      prepMs: 3,
      runMs: 200 + i,
      decodeMs: 1,
      postMs: 4,
      cycleMs: 230,
      brightness: 90,
      sharpness: 0.81234,
    }))
    const live = liveSummary(samples, 10_000, 1, { id: 'big' }, { width: 1920 })
    expect(live).toMatchObject({ status: 'ok', seconds: 10, reads: 11, readsPerSecond: 4, locks: 1 })
    expect(live.inference).toMatchObject({ median: 205, p10: 201, p90: 209 })
    expect(live.sharpness?.median).toBe(0.812)
  })
})

// The detector worker, stood in for: each model reads in a fixed time, and
// each frame has fixed boxes.
const FRAMES = ['f1', 'f2', 'f3', 'f4']
const EXPECTED: Record<string, CardName[]> = { f1: ['n5'], f2: ['n7', 'x2'], f3: ['n12'], f4: ['plus4'] }
const MS: Record<string, number> = { big: 200, small: 50, 'tiny-v1-576': 170 }

const manifest: BenchManifest = {
  kind: 'banked-benchmark-frames',
  builtAt: '2026-12-20T10:00:00+00:00',
  sizes: ['640x384', '576x352'],
  frames: FRAMES.map((name) => ({
    name,
    set: 'testset-game-1218',
    source: `${name}.jpg`,
    expected: EXPECTED[name]!,
    files: { '640x384': `640x384/${name}.png`, '576x352': `576x352/${name}.png` },
  })),
}

interface World {
  clock: number
  hidden: boolean
  listeners: Set<() => void>
  workers: FakeWorker[]
  // Called before each read is answered (the test's hook into the run).
  onRead?: (worker: FakeWorker, reads: number) => void
  missing: Set<string>
}

class FakeWorker implements WorkerLike {
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  model = ''
  threads = 0
  reads = 0
  terminated = false
  constructor(private world: World) {
    world.workers.push(this)
  }
  postMessage(msg: ToWorker) {
    const answer = (data: FromWorker) => queueMicrotask(() => this.onmessage?.({ data } as MessageEvent<FromWorker>))
    if (msg.type === 'load') {
      this.model = msg.configFile.includes('banked-small')
        ? 'small'
        : msg.configFile.includes('models-alt')
          ? 'tiny-v1-576'
          : 'big'
      this.threads = msg.threads ?? 4
      if (this.world.missing.has(this.model)) {
        answer({
          type: 'failed',
          missing: true,
          tried: [{ backend: 'wasm', file: msg.configFile, error: 'HTTP 404', missing: true }],
        })
        return
      }
      const [w, h] = this.model === 'tiny-v1-576' ? [576, 352] : [640, 384]
      this.world.clock += 900
      answer({
        type: 'ready',
        backend: 'wasm',
        file: msg.files[1]!,
        fileBytes: 1000,
        inputW: w,
        inputH: h,
        portrait: null,
        loadMs: 400,
        config: { name: 'YOLOX', threshold: 0.5, classes: [], inputW: w, inputH: h },
        threads: this.threads,
        isolated: true,
        tried: [],
      })
      return
    }
    this.reads += 1
    this.world.onRead?.(this, this.reads)
    const name = (msg.bitmap as unknown as { name: string }).name
    // The size asked is the frame's own, turned into the landscape model.
    expect(msg.size).toEqual({ width: msg.bitmap.width, height: msg.bitmap.height })
    const ms = (MS[this.model]! * 4) / this.threads
    this.world.clock += ms + 5
    const cards = this.model === 'small' && name === 'f2' ? ['n7'] : EXPECTED[name]!
    answer({
      type: 'result',
      id: msg.id,
      detections: cards.map((cls) => ({ cls: cls as CardName, score: 0.9, box: { x1: 10, y1: 20, x2: 60, y2: 100 } })),
      width: msg.bitmap.width,
      height: msg.bitmap.height,
      r: 1,
      mode: 'turned',
      timing: { prepMs: 3, runMs: ms, decodeMs: 1 },
      picture: { brightness: 100, sharpness: 0.9 },
    })
  }
  terminate() {
    this.terminated = true
  }
}

function world(): World {
  return { clock: 0, hidden: false, listeners: new Set(), workers: [], missing: new Set() }
}

function deps(w: World, live: (signal: AbortSignal) => Promise<LiveSection> = async () => liveOk()): BenchDeps {
  return {
    manifest: async () => manifest,
    frame: async (file) => {
      const [size, rest] = file.split('/')
      const [mw, mh] = size!.split('x').map(Number)
      const name = rest!.replace('.png', '')
      // Portrait, as the phone holds it.
      return {
        width: mh!,
        height: mw!,
        copy: async () => ({ name, width: mh!, height: mw! }) as unknown as ImageBitmap,
      }
    },
    worker: () => new FakeWorker(w),
    now: () => w.clock,
    hidden: () => w.hidden,
    onVisibility: (listener) => {
      w.listeners.add(listener)
      return () => w.listeners.delete(listener)
    },
    live,
    device: () => ({
      userAgent: 'test',
      hardwareConcurrency: 8,
      deviceMemory: 8,
      crossOriginIsolated: true,
      screen: { width: 412, height: 915, devicePixelRatio: 2.6 },
      viewport: { width: 412, height: 800 },
    }),
    battery: async () => ({ level: 0.8, charging: false }),
  }
}

function liveOk(): LiveSection {
  return liveSummary([], 10_000, 0, {}, {})
}

const run = (d: BenchDeps, plan?: Step[], signal = new AbortController().signal) =>
  runBenchmark(d, { signal, phone: true, ...(plan ? { plan } : {}) })

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('a benchmark run', () => {
  it('times every configuration through a worker of its own, with the threads asked', async () => {
    const w = world()
    const progress: string[] = []
    const result = await runBenchmark(deps(w), {
      signal: new AbortController().signal,
      phone: true,
      onProgress: (p) => progress.push(`${p.step}/${p.total} ${p.name}`),
    })
    expect(result.kind).toBe('banked-benchmark')
    expect(result.id).toMatch(/^\d{8}-\d{6}-\d{3}-[a-z0-9]{4}$/)
    expect(result.configs.map((c) => `${c.model}:${c.threadsAsked}${c.repeat ? '+' : ''}:${c.status}`)).toEqual([
      'big:4:ok',
      'big:2:ok',
      'big:1:ok',
      'small:4:ok',
      'small:2:ok',
      'small:1:ok',
      'tiny-v1-576:4:ok',
      'tiny-v1-576:2:ok',
      'tiny-v1-576:1:ok',
      'big:4+:ok',
    ])
    // A worker each, each let go.
    expect(w.workers).toHaveLength(10)
    expect(w.workers.every((x) => x.terminated)).toBe(true)
    expect(w.workers.map((x) => x.threads)).toEqual([4, 2, 1, 4, 2, 1, 4, 2, 1, 4])
    const big4 = result.configs[0]!
    expect(big4.load).toMatchObject({ ms: 900, sessionMs: 400, threads: 4, inputW: 640, inputH: 384 })
    expect(big4.inference).toMatchObject({ median: 200, p10: 200, p90: 200 })
    expect(big4.prep?.median).toBe(3)
    expect(big4.decode?.median).toBe(1)
    // Warm-up reads are not counted; passes go on until MIN_TIMED_MS.
    expect(w.workers[0]!.reads).toBe(WARMUP_READS + big4.reads!)
    expect(big4.passes).toBe(Math.min(MAX_PASSES, Math.ceil(MIN_TIMED_MS / (4 * 205))))
    expect(big4.reads).toBe(big4.passes! * FRAMES.length)
    // Slow configurations take one pass.
    expect(result.configs[2]!.passes).toBe(2)
    // The hands: right or not, per frame, and the boxes in the landscape frame's pixels.
    expect(big4).toMatchObject({ framesRight: 4, framesTotal: 4, steady: true, mode: 'turned' })
    expect(result.configs[3]).toMatchObject({ framesRight: 3, framesTotal: 4 })
    expect(result.configs[3]!.frames![1]).toMatchObject({
      name: 'f2',
      expected: ['n7', 'x2'],
      found: ['n7'],
      right: false,
    })
    expect(big4.frames![0]!.detections[0]).toEqual({ cls: 'n5', score: 0.9, box: [540, 10, 620, 60] })
    // 576 reads its own frames.
    expect(result.configs[6]!.load).toMatchObject({ inputW: 576, inputH: 352 })
    // Heat: the first configuration again at the end.
    expect(result.drift).toEqual({ first: 200, again: 200, ratio: 1 })
    expect(result.live.status).toBe('ok')
    expect(result.battery).toEqual({ start: { level: 0.8, charging: false }, end: { level: 0.8, charging: false } })
    expect(result.device.hardwareConcurrency).toBe(8)
    expect(result.build.commit).toBeTruthy()
    expect(progress[0]).toBe('1/11 Big, 4 threads')
    expect(progress).toContain('11/11 Live camera')
  })

  it('records a model the laptop does not have as unavailable, and goes on', async () => {
    const w = world()
    w.missing.add('tiny-v1-576')
    const result = await run(deps(w))
    const missing = result.configs.filter((c) => c.model === 'tiny-v1-576')
    expect(missing.map((c) => c.status)).toEqual(['unavailable', 'unavailable', 'unavailable'])
    expect(missing[0]!.reason).toMatch(/HTTP 404/)
    expect(result.configs.at(-1)).toMatchObject({ repeat: true, status: 'ok' })
  })

  it('marks a configuration the page was hidden in invalid, and waits for the page before the next', async () => {
    const w = world()
    const plan = benchmarkPlan().slice(0, 3)
    w.onRead = (worker, reads) => {
      if (worker === w.workers[1] && reads === 5) {
        w.hidden = true
        for (const l of w.listeners) l()
        // Shown again a moment later.
        setTimeout(() => {
          w.hidden = false
          for (const l of w.listeners) l()
        }, 5)
      }
    }
    const result = await run(deps(w), plan)
    expect(result.configs.map((c) => c.status)).toEqual(['ok', 'invalid', 'ok'])
    expect(result.configs[1]!.reason).toBe('the page was hidden during this step')
    // Its numbers are kept, for the record, but not reported as good.
    expect(result.configs[1]!.inference).not.toBeNull()
    expect(result.drift).toBeNull()
  })

  it('marks the live section invalid when the page was hidden during it', async () => {
    const w = world()
    const plan: Step[] = [{ kind: 'live' }]
    const result = await run(
      deps(w, async () => {
        w.hidden = true
        for (const l of w.listeners) l()
        w.hidden = false
        return liveOk()
      }),
      plan,
    )
    expect(result.live).toMatchObject({ status: 'invalid', reason: 'the page was hidden during it' })
  })

  it('stops at Cancel, letting the worker go', async () => {
    const w = world()
    const controller = new AbortController()
    w.onRead = (_worker, reads) => {
      if (reads === 2) controller.abort()
    }
    await expect(run(deps(w), undefined, controller.signal)).rejects.toBeInstanceOf(Cancelled)
    expect(w.workers).toHaveLength(1)
    expect(w.workers[0]!.terminated).toBe(true)
  })

  it('leaves the test options and the automatic choice as they were', async () => {
    sessionStorage.setItem('banked:phone:threads', '2')
    const remembered = JSON.stringify({ model: 'big', ms: 210, at: Date.now(), build: 'x' })
    localStorage.setItem(MODEL_CHOICE_KEY, remembered)
    const before = currentPhoneOptions()
    await run(deps(world()))
    expect(currentPhoneOptions()).toEqual(before)
    expect(sessionStorage.getItem('banked:phone:threads')).toBe('2')
    expect(sessionStorage.length).toBe(1)
    expect(localStorage.getItem(MODEL_CHOICE_KEY)).toBe(remembered)
    expect(localStorage.length).toBe(1)
  })

  it('says so when the laptop has no frames', async () => {
    const d = deps(world())
    d.manifest = async () => {
      throw new Error('No benchmark frames on the laptop')
    }
    await expect(run(d)).rejects.toThrow('No benchmark frames on the laptop')
  })

  it('does nothing in a production build', async () => {
    const w = world()
    const live = vi.fn()
    await expect(runBenchmark(deps(w, live), { signal: new AbortController().signal, phone: false })).rejects.toThrow(
      'phone build only',
    )
    expect(w.workers).toHaveLength(0)
    expect(live).not.toHaveBeenCalled()
  })
})
