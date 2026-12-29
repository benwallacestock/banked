// Phone build only: the test options' Run benchmark (components/Benchmark.tsx).
// One tap times every model the phone build can load, on the same frames
// every time, and sends the result to the laptop, so runs on different days
// and phones compare and nothing has to be set by hand:
//
// - The frames: 24 labelled region frames fetched from the phone server
//   (scripts/benchmark-server.mjs; training's banked-bench-frames writes them
//   to data/benchmark-frames/), each at every model's input scale and turned
//   to the portrait region the phone reads, so the worker turns it back and
//   the model sees exactly the pixels the laptop's banked-eval-hands gives it.
// - The plan (benchmarkPlan): Big, Small and tiny-v1-576, each at 4, 2 and 1
//   threads, then the first again, so drift from heat shows (reads back to
//   back warm the phone), then the live camera. A model the server does not
//   have is recorded as unavailable and passed over.
// - Each configuration: a new detector worker (detector.worker.ts, the
//   scanner's own, sent the scanner's own messages: models.ts's files, the
//   threads before the runtime starts, framing.readSize), WARMUP_READS reads
//   passed over, then passes over every frame until MIN_TIMED_MS has gone
//   (at most MAX_PASSES). Inference, preparing and decoding times (median,
//   p10, p90), the load time, and the first pass's boxes for every frame with
//   whether its hand matched the frame's label.
// - The live camera: 10 s of the scan loop itself on the big model at the
//   scanner's default threads (useScanner's liveTest), if the camera was
//   running.
// - The page hidden during a step (the browser slows or stops a hidden page)
//   marks that step invalid rather than reporting its times.
//
// Nothing it does is kept: it never sets a test option, its reads never
// reach the automatic choice of model (modelChoice.ts) or what the device
// remembers of it, and the game is not touched. A production build has none
// of it (BENCHMARK).

import { BUILD, type BuildStamp } from '../build'
import type { CardName } from '../cards'
import { captureId } from './capture'
import type { Box } from './detect'
import { readSize, turnBox } from './framing'
import { type ModelId, modelFiles } from './models'
import type { FromWorker, ReadMode, ToWorker } from './protocol'

export const BENCHMARK = import.meta.env.MODE === 'phone'

export const BENCH_MODELS: readonly { id: ModelId; label: string }[] = [
  { id: 'big', label: 'Big' },
  { id: 'small', label: 'Small' },
  { id: 'tiny-v1-576', label: '576' },
]
export const BENCH_THREADS = [4, 2, 1] as const
export const WARMUP_READS = 3
export const MIN_TIMED_MS = 5000
export const MAX_PASSES = 4
export const LIVE_MS = 10_000
// Every box down to this score comes back, as for the scanner's captures.
export const BENCH_FLOOR = 0.05
const LOAD_TIMEOUT_MS = 90_000
const READ_TIMEOUT_MS = 30_000

export type Step = { kind: 'model'; model: ModelId; label: string; threads: number; repeat: boolean } | { kind: 'live' }

export function benchmarkPlan(models = BENCH_MODELS, threads: readonly number[] = BENCH_THREADS): Step[] {
  const steps: Step[] = models.flatMap((m) =>
    threads.map((t) => ({ kind: 'model' as const, model: m.id, label: m.label, threads: t, repeat: false })),
  )
  const first = steps[0]
  return [...steps, ...(first?.kind === 'model' ? [{ ...first, repeat: true }] : []), { kind: 'live' }]
}

export function stepName(step: Step): string {
  if (step.kind === 'live') return 'Live camera'
  return `${step.label}, ${step.threads} ${step.threads === 1 ? 'thread' : 'threads'}${step.repeat ? ' again' : ''}`
}

// The statistics: nearest rank, as perf.ts and modelChoice.ts take them.
export interface Stats {
  n: number
  median: number
  p10: number
  p90: number
  min: number
  max: number
}

const round1 = (v: number) => Math.round(v * 10) / 10

// Rounded to `places` (a tenth of a millisecond by default).
export function stats(values: readonly number[], places = 1): Stats | null {
  if (values.length === 0) return null
  const round = (v: number) => Math.round(v * 10 ** places) / 10 ** places
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!)
  return {
    n: sorted.length,
    median: at(0.5),
    p10: at(0.1),
    p90: at(0.9),
    min: round(sorted[0]!),
    max: round(sorted.at(-1)!),
  }
}

// The hand a frame's boxes make, as banked-eval-hands judges one: every class
// with a box at the threshold, card backs left out, in class order.
export function handOf(detections: readonly { cls: CardName; score: number }[], threshold: number): CardName[] {
  return [...new Set(detections.filter((d) => d.score >= threshold && d.cls !== 'back').map((d) => d.cls))]
}

export function sameHand(a: readonly CardName[], b: readonly CardName[]): boolean {
  return a.length === b.length && a.every((c) => b.includes(c))
}

// The frames folder's manifest (training's bench_frames.py).
export interface BenchFrame {
  name: string
  set: string
  source: string
  expected: CardName[]
  // By input size ('640x384'): the frame's file under /api/benchmark/.
  files: Record<string, string>
}

export interface BenchManifest {
  kind: 'banked-benchmark-frames'
  builtAt: string
  sizes: string[]
  frames: BenchFrame[]
}

export interface FrameRead {
  name: string
  expected: CardName[]
  found: CardName[]
  right: boolean
  // In the landscape frame's model pixels, as the laptop's reads in the manifest.
  detections: { cls: CardName; score: number; box: [number, number, number, number] }[]
}

export type StepStatus = 'ok' | 'unavailable' | 'failed' | 'invalid'

export interface ConfigResult {
  step: number
  model: ModelId
  label: string
  threadsAsked: number
  repeat: boolean
  status: StepStatus
  reason?: string
  load?: {
    // From the worker's start to the model ready (fetching it included), and
    // the session alone (the worker's loadMs: creating it and one run).
    ms: number
    sessionMs: number
    file: string
    bytes: number
    backend: string
    threads: number
    isolated: boolean
    inputW: number
    inputH: number
    threshold: number
  }
  mode?: ReadMode
  reads?: number
  passes?: number
  timedMs?: number
  inference?: Stats | null
  prep?: Stats | null
  decode?: Stats | null
  // From sending the frame to its result on the page.
  roundTrip?: Stats | null
  framesRight?: number
  framesTotal?: number
  // Every pass read every frame the same (the hand and every score within 0.001).
  steady?: boolean
  frames?: FrameRead[]
}

export interface LiveSample {
  at: number
  readMs: number | null
  prepMs: number
  runMs: number
  decodeMs: number
  // Decoding plus the page's own step (the hand, ticks and lock).
  postMs: number
  cycleMs: number | null
  brightness: number
  sharpness: number
}

export type LiveSection =
  | { status: 'skipped'; reason: string }
  | {
      status: 'ok' | 'invalid'
      reason?: string
      seconds: number
      reads: number
      readsPerSecond: number
      read: Stats | null
      prep: Stats | null
      inference: Stats | null
      post: Stats | null
      cycle: Stats | null
      brightness: Stats | null
      sharpness: Stats | null
      // Hands that would have locked (each let go, so the reads went on).
      locks: number
      model: Record<string, unknown>
      camera: Record<string, unknown>
    }

// The scan loop's samples, summed up (useScanner's liveTest).
export function liveSummary(
  samples: readonly LiveSample[],
  ms: number,
  locks: number,
  model: Record<string, unknown>,
  camera: Record<string, unknown>,
): Extract<LiveSection, { status: 'ok' | 'invalid' }> {
  const span = samples.length > 1 ? samples.at(-1)!.at - samples[0]!.at : 0
  const of = (pick: (s: LiveSample) => number | null, places = 1) =>
    stats(
      samples.map(pick).filter((v): v is number => v !== null),
      places,
    )
  return {
    status: 'ok',
    seconds: round1(ms / 1000),
    reads: samples.length,
    readsPerSecond: span > 0 ? Math.round(((samples.length - 1) * 1000 * 100) / span) / 100 : 0,
    read: of((s) => s.readMs),
    prep: of((s) => s.prepMs),
    inference: of((s) => s.runMs),
    post: of((s) => s.postMs),
    cycle: of((s) => s.cycleMs),
    brightness: of((s) => s.brightness),
    sharpness: of((s) => s.sharpness, 3),
    locks,
    model,
    camera,
  }
}

export interface DeviceInfo {
  userAgent: string
  hardwareConcurrency: number | null
  deviceMemory: number | null
  crossOriginIsolated: boolean
  screen: { width: number; height: number; devicePixelRatio: number }
  viewport: { width: number; height: number }
}

export interface Battery {
  level: number
  charging: boolean
}

export interface BenchResult {
  kind: 'banked-benchmark'
  version: 1
  id: string
  startedAt: string
  endedAt: string
  durationMs: number
  build: BuildStamp
  device: DeviceInfo
  battery: { start: Battery | null; end: Battery | null }
  frames: { builtAt: string; count: number; sizes: string[] }
  plan: { warmupReads: number; minTimedMs: number; maxPasses: number; liveMs: number; floor: number }
  configs: ConfigResult[]
  // The first configuration at the start and again at the end.
  drift: { first: number; again: number; ratio: number } | null
  live: LiveSection
}

export interface Progress {
  step: number
  total: number
  name: string
  // 0 to 1 over the whole run.
  fraction: number
}

// A frame decoded once; each read sends a fresh copy (a sent bitmap is the worker's).
export interface FrameSource {
  width: number
  height: number
  copy(): Promise<ImageBitmap>
}

export interface WorkerLike {
  postMessage(msg: ToWorker, transfer?: Transferable[]): void
  terminate(): void
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
}

export interface BenchDeps {
  manifest(): Promise<BenchManifest>
  frame(file: string): Promise<FrameSource>
  worker(): WorkerLike
  now(): number
  hidden(): boolean
  // Called whenever the page is shown or hidden; returns the unsubscribe.
  onVisibility(listener: () => void): () => void
  live(signal: AbortSignal): Promise<LiveSection>
  device(): DeviceInfo
  battery(): Promise<Battery | null>
}

export class Cancelled extends Error {
  constructor() {
    super('Cancelled')
  }
}

function cancelled(signal: AbortSignal) {
  if (signal.aborted) throw new Cancelled()
}

// The worker's next message that `accept` takes, or a failure.
function nextMessage<T>(
  worker: WorkerLike,
  accept: (msg: FromWorker) => T | undefined,
  ms: number,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(() => reject(new Error(`no answer from the worker in ${ms / 1000} s`))), ms)
    const abort = () => finish(() => reject(new Cancelled()))
    const finish = (then: () => void) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.onmessage = null
      worker.onerror = null
      then()
    }
    signal.addEventListener('abort', abort)
    worker.onmessage = (event) => {
      const taken = accept(event.data)
      if (taken !== undefined) finish(() => resolve(taken))
    }
    worker.onerror = (event) => finish(() => reject(new Error(event.message || 'the worker failed')))
  })
}

// Resolves once the page shows (at once if it does).
function untilVisible(deps: BenchDeps, signal: AbortSignal): Promise<void> {
  if (!deps.hidden()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const abort = () => {
      off()
      reject(new Cancelled())
    }
    const off = deps.onVisibility(() => {
      if (deps.hidden()) return
      off()
      signal.removeEventListener('abort', abort)
      resolve()
    })
    signal.addEventListener('abort', abort)
  })
}

const box4 = (b: Box): [number, number, number, number] => [round1(b.x1), round1(b.y1), round1(b.x2), round1(b.y2)]

async function runConfig(
  step: Extract<Step, { kind: 'model' }>,
  index: number,
  deps: BenchDeps,
  manifest: BenchManifest,
  frames: Map<string, FrameSource>,
  signal: AbortSignal,
  onFraction: (fraction: number) => void,
): Promise<ConfigResult> {
  const base = {
    step: index + 1,
    model: step.model,
    label: step.label,
    threadsAsked: step.threads,
    repeat: step.repeat,
  }
  const worker = deps.worker()
  try {
    const files = modelFiles(step.model)
    const t0 = deps.now()
    worker.postMessage({
      type: 'load',
      files: files.files,
      portraitFiles: files.portraitFiles,
      configFile: files.config,
      threads: step.threads,
    })
    const ready = await nextMessage(
      worker,
      (m) => (m.type === 'ready' || m.type === 'failed' ? m : undefined),
      LOAD_TIMEOUT_MS,
      signal,
    )
    if (ready.type === 'failed') {
      return {
        ...base,
        status: ready.missing ? 'unavailable' : 'failed',
        reason: ready.tried.map((t) => `${t.file}: ${t.error ?? 'loaded'}`).join('; '),
      }
    }
    const load = {
      ms: round1(deps.now() - t0),
      sessionMs: round1(ready.loadMs),
      file: ready.file,
      bytes: ready.fileBytes,
      backend: ready.backend,
      threads: ready.threads,
      isolated: ready.isolated,
      inputW: ready.inputW,
      inputH: ready.inputH,
      threshold: ready.config.threshold,
    }
    const size = `${ready.inputW}x${ready.inputH}`
    const list = manifest.frames.filter((f) => f.files[size])
    if (list.length === 0) return { ...base, status: 'failed', reason: `no benchmark frames at ${size}`, load }
    for (const f of list) {
      if (!frames.has(f.files[size]!)) frames.set(f.files[size]!, await deps.frame(f.files[size]!))
      cancelled(signal)
    }
    let hidden = deps.hidden()
    const off = deps.onVisibility(() => {
      if (deps.hidden()) hidden = true
    })
    let id = 0
    let mode: ReadMode | undefined
    const read = async (frame: BenchFrame) => {
      const source = frames.get(frame.files[size]!)!
      const bitmap = await source.copy()
      const want = readSize(
        { x: 0, y: 0, w: source.width, h: source.height },
        { w: ready.inputW, h: ready.inputH },
        ready.portrait && { w: ready.portrait.inputW, h: ready.portrait.inputH },
      )
      const sent = ++id
      const started = deps.now()
      worker.postMessage(
        { type: 'detect', id: sent, bitmap, floor: BENCH_FLOOR, size: { width: want.w, height: want.h } },
        [bitmap],
      )
      const msg = await nextMessage(
        worker,
        (m) => ((m.type === 'result' || m.type === 'detectError') && m.id === sent ? m : undefined),
        READ_TIMEOUT_MS,
        signal,
      )
      if (msg.type === 'detectError') throw new Error(msg.message)
      mode = msg.mode
      return { msg, roundTrip: deps.now() - started }
    }
    try {
      for (let i = 0; i < WARMUP_READS; i++) await read(list[i % list.length]!)
      const times = { run: [] as number[], prep: [] as number[], decode: [] as number[], trip: [] as number[] }
      const first: FrameRead[] = []
      const firstScores: number[][] = []
      let steady = true
      let passes = 0
      const timedFrom = deps.now()
      do {
        for (const [k, frame] of list.entries()) {
          const { msg, roundTrip } = await read(frame)
          times.run.push(msg.timing.runMs)
          times.prep.push(msg.timing.prepMs)
          times.decode.push(msg.timing.decodeMs)
          times.trip.push(roundTrip)
          const found = handOf(msg.detections, load.threshold)
          const scores = msg.detections.map((d) => d.score)
          if (passes === 0) {
            first.push({
              name: frame.name,
              expected: frame.expected,
              found,
              right: sameHand(found, frame.expected),
              detections: msg.detections.map((d) => ({
                cls: d.cls,
                score: Math.round(d.score * 1e4) / 1e4,
                box: box4(msg.mode === 'turned' ? turnBox(d.box, msg.height) : d.box),
              })),
            })
            firstScores.push(scores)
          } else if (
            !sameHand(found, first[k]!.found) ||
            scores.length !== firstScores[k]!.length ||
            scores.some((s, j) => Math.abs(s - firstScores[k]![j]!) > 0.001)
          ) {
            steady = false
          }
          onFraction(Math.min(1, (passes * list.length + k + 1) / list.length))
        }
        passes += 1
      } while (deps.now() - timedFrom < MIN_TIMED_MS && passes < MAX_PASSES)
      hidden ||= deps.hidden()
      return {
        ...base,
        status: hidden ? 'invalid' : 'ok',
        ...(hidden ? { reason: 'the page was hidden during this step' } : {}),
        load,
        mode,
        reads: times.run.length,
        passes,
        timedMs: round1(deps.now() - timedFrom),
        inference: stats(times.run),
        prep: stats(times.prep),
        decode: stats(times.decode),
        roundTrip: stats(times.trip),
        framesRight: first.filter((f) => f.right).length,
        framesTotal: first.length,
        steady,
        frames: first,
      }
    } finally {
      off()
    }
  } catch (e) {
    if (e instanceof Cancelled) throw e
    return { ...base, status: 'failed', reason: e instanceof Error ? e.message : String(e) }
  } finally {
    worker.terminate()
  }
}

// Runs the whole plan. Throws Cancelled when the signal aborts, and an error
// when the frames cannot be had (nothing is timed without them).
export async function runBenchmark(
  deps: BenchDeps,
  {
    signal,
    onProgress = () => {},
    plan = benchmarkPlan(),
    phone = BENCHMARK,
  }: {
    signal: AbortSignal
    onProgress?: (progress: Progress) => void
    plan?: Step[]
    phone?: boolean
  },
): Promise<BenchResult> {
  if (!phone) throw new Error('The benchmark is in the phone build only')
  const startedAt = new Date()
  const t0 = deps.now()
  const batteryStart = await deps.battery()
  const manifest = await deps.manifest()
  if (manifest.kind !== 'banked-benchmark-frames' || manifest.frames.length === 0) {
    throw new Error('The laptop’s benchmark frames are empty: run training’s banked-bench-frames')
  }
  const frames = new Map<string, FrameSource>()
  const configs: ConfigResult[] = []
  let live: LiveSection = { status: 'skipped', reason: 'not in the plan' }
  for (const [i, step] of plan.entries()) {
    cancelled(signal)
    const progress = (within: number) =>
      onProgress({ step: i + 1, total: plan.length, name: stepName(step), fraction: (i + within) / plan.length })
    progress(0)
    await untilVisible(deps, signal)
    if (step.kind === 'live') {
      let hidden = deps.hidden()
      const off = deps.onVisibility(() => {
        if (deps.hidden()) hidden = true
      })
      try {
        live = await deps.live(signal)
      } finally {
        off()
      }
      if (hidden && live.status === 'ok') live = { ...live, status: 'invalid', reason: 'the page was hidden during it' }
    } else {
      configs.push(await runConfig(step, i, deps, manifest, frames, signal, progress))
    }
  }
  const first = configs[0]
  const again = configs.find((c) => c.repeat)
  const ok = (c: ConfigResult | undefined) => (c?.status === 'ok' ? c.inference?.median : undefined)
  const [a, b] = [ok(first), ok(again)]
  onProgress({ step: plan.length, total: plan.length, name: 'Done', fraction: 1 })
  return {
    kind: 'banked-benchmark',
    version: 1,
    id: captureId(startedAt),
    startedAt: startedAt.toISOString(),
    endedAt: new Date().toISOString(),
    durationMs: Math.round(deps.now() - t0),
    build: BUILD,
    device: deps.device(),
    battery: { start: batteryStart, end: await deps.battery() },
    frames: { builtAt: manifest.builtAt, count: manifest.frames.length, sizes: manifest.sizes },
    plan: {
      warmupReads: WARMUP_READS,
      minTimedMs: MIN_TIMED_MS,
      maxPasses: MAX_PASSES,
      liveMs: LIVE_MS,
      floor: BENCH_FLOOR,
    },
    configs,
    drift: a !== undefined && b !== undefined ? { first: a, again: b, ratio: Math.round((b / a) * 1000) / 1000 } : null,
    live,
  }
}

// Sends a result to the phone server; resolves to the file it wrote.
export async function sendResult(result: BenchResult, base: string = import.meta.env.BASE_URL): Promise<string> {
  const res = await fetch(`${base}api/benchmark/results`, {
    method: 'POST',
    body: JSON.stringify(result),
    headers: { 'Content-Type': 'application/json' },
  })
  const body = (await res.json().catch(() => ({}))) as { saved?: string; error?: string }
  if (!res.ok || !body.saved) throw new Error(body.error ?? `the laptop answered HTTP ${res.status}`)
  return body.saved
}

// The browser's own: frames from the phone server, the scanner's worker.
export function browserDeps(
  live: (signal: AbortSignal) => Promise<LiveSection>,
  base: string = import.meta.env.BASE_URL,
): BenchDeps {
  return {
    async manifest() {
      const res = await fetch(`${base}api/benchmark/manifest.json`, { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as (BenchManifest & { error?: string }) | null
      if (!res.ok || !body) throw new Error(body?.error ?? `No benchmark frames from the laptop (HTTP ${res.status})`)
      return body
    },
    async frame(file) {
      const res = await fetch(`${base}api/benchmark/${file}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
      // As the file holds it: no colour management, so the pixels are the laptop's.
      const bitmap = await createImageBitmap(await res.blob(), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      })
      return { width: bitmap.width, height: bitmap.height, copy: () => createImageBitmap(bitmap) }
    },
    worker: () => new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' }) as WorkerLike,
    now: () => performance.now(),
    hidden: () => document.visibilityState === 'hidden',
    onVisibility(listener) {
      document.addEventListener('visibilitychange', listener)
      return () => document.removeEventListener('visibilitychange', listener)
    },
    live,
    device: () => ({
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency ?? null,
      deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
      crossOriginIsolated: globalThis.crossOriginIsolated ?? false,
      screen: { width: screen.width, height: screen.height, devicePixelRatio: devicePixelRatio },
      viewport: { width: innerWidth, height: innerHeight },
    }),
    async battery() {
      try {
        const getBattery = (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery
        if (!getBattery) return null
        const b = await getBattery.call(navigator)
        return { level: b.level, charging: b.charging }
      } catch {
        return null
      }
    },
  }
}

// Waits ms, or throws Cancelled.
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Cancelled())
    const abort = () => {
      clearTimeout(timer)
      reject(new Cancelled())
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

// Polls until ready() holds (true) or ms pass (false); throws Cancelled.
export async function until(ready: () => boolean, ms: number, signal: AbortSignal, every = 100): Promise<boolean> {
  const end = performance.now() + ms
  while (!ready()) {
    if (performance.now() >= end) return false
    await pause(every, signal)
  }
  return true
}
