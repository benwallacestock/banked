/// <reference lib="webworker" />
// Runs the detector off the main thread: loads the model and its json (its
// classes, input size and threshold: models.ts), then reads frames
// (ImageBitmaps of the part of the frame the model sees) and posts back the
// cards it found (detectCards), in the bitmap's pixels. A portrait bitmap
// goes to the portrait export when there is one, or is turned a quarter turn
// into the landscape model (see framing.ts).
//
// It fetches the runtime's .wasm itself, alongside the model, and hands it to
// onnxruntime (wasmBinary), so the scan screen's progress bar counts every
// byte of the load (download.ts); the runtime's glue (.mjs) and its threads
// load as before.

import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
// The WASM-only build: its runtime is 15 MB where the WebGPU (JSEP) build's
// is 30 MB, over Cloudflare Pages' 25 MB a file, and every scan on the test
// phones ran on WASM anyway (WebGPU was never used).
import * as ort from 'onnxruntime-web/wasm'
import { detectCards, letterboxTensor } from './detect'
import { Downloads, NetworkError, readCounted } from './download'
import { unturnBox } from './framing'
import { type ModelConfig, parseModelConfig } from './models'
import { threadsFor } from './phoneOptions'
import type { Attempt, Backend, FromWorker, ReadMode, ToWorker } from './protocol'
import { pictureQuality } from './quality'

declare const self: DedicatedWorkerGlobalScope

// The runtime's files come from the app, not a CDN, so it works offline.
ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl }
ort.env.logLevel = 'error'

interface Model {
  session: ort.InferenceSession
  file: string
  bytes: number
  inW: number
  inH: number
  input: Float32Array
}

let model: Model | null = null
// A portrait (taller than wide) export of the same weights, if there is one.
let portraitModel: Model | null = null
let config: ModelConfig | null = null
// The phone build's slow phone: each read takes this many times the model's time.
let slow = 1
let canvas: OffscreenCanvas | null = null
// This load's files, counted, and the sizes the build measured.
let downloads = new Downloads()
let sizes: Record<string, number> = {}
let reportedAt = Number.NEGATIVE_INFINITY

function post(message: FromWorker, transfer: Transferable[] = []) {
  self.postMessage(message, transfer)
}

// The download's progress, a few times a second (and at once when asked).
function report(now = false) {
  const t = performance.now()
  if (!now && t - reportedAt < 120) return
  reportedAt = t
  post({ type: 'progress', progress: downloads.progress() })
}

class MissingModel extends Error {}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

// A file's response, or why not: not there (a dev server answers a missing
// file with the app's HTML page), or no network to ask (a server error
// counts as that: trying again may work).
async function request(url: string, what: string, init?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw new NetworkError(`${url}: ${message(e)}`)
  }
  if (res.status >= 500) throw new NetworkError(`${url}: HTTP ${res.status}`)
  if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) {
    throw new MissingModel(`${url}: ${res.ok ? `not a ${what}` : `HTTP ${res.status}`}`)
  }
  return res
}

// A file's bytes, counted as they come.
async function download(url: string, what: string, init?: RequestInit): Promise<Uint8Array> {
  try {
    return await readCounted(url, await request(url, what, init), downloads, sizes[url] ?? null, report)
  } catch (e) {
    downloads.drop(url)
    report(true)
    throw e
  }
}

const fetchModel = (url: string) => download(url, 'model file', { cache: 'no-cache' })

// The model's json. Without it the model is not loaded: the classes and the
// threshold the app uses are the loaded model's own.
async function fetchConfig(url: string): Promise<ModelConfig> {
  const bytes = await download(url, 'model config', { cache: 'no-cache' })
  return parseModelConfig(JSON.parse(new TextDecoder().decode(bytes)))
}

async function load(msg: Extract<ToWorker, { type: 'load' }>) {
  // Read once, as the runtime starts: later changes are ignored. The threads
  // in force (onnxruntime's own count once it has started) go back with
  // ready.
  const threads = threadsFor(msg.threads, navigator.hardwareConcurrency, self.crossOriginIsolated)
  if (threads) ort.env.wasm.numThreads = threads
  slow = msg.slow && msg.slow > 1 ? msg.slow : 1
  // Every file whose size is known is in the total from the start. The
  // runtime starts with the json, the model once the runtime is in (the
  // same time in all, on one connection).
  sizes = msg.sizes ?? {}
  downloads = new Downloads()
  for (const url of [msg.configFile, ...msg.files, ...msg.portraitFiles]) {
    if (sizes[url] !== undefined) downloads.plan(url, sizes[url])
  }
  if (msg.runtimeBytes) downloads.plan(wasmUrl, msg.runtimeBytes)
  report(true)
  const runtime = download(wasmUrl, 'runtime').catch((e: Error) => e)
  let own: ModelConfig
  try {
    own = await fetchConfig(msg.configFile)
  } catch (e) {
    post({
      type: 'failed',
      missing: e instanceof MissingModel,
      network: e instanceof NetworkError,
      tried: [{ backend: 'wasm', file: msg.configFile, error: message(e), network: e instanceof NetworkError }],
    })
    return
  }
  config = own
  const binary = await runtime
  if (binary instanceof Error) {
    const network = binary instanceof NetworkError
    post({
      type: 'failed',
      missing: false,
      network,
      tried: [{ backend: 'wasm', file: wasmUrl, error: binary.message, network }],
    })
    return
  }
  ort.env.wasm.wasmBinary = binary
  const backends: Backend[] = msg.backend ? [msg.backend] : ['wasm']
  const bytes = new Map<string, Uint8Array | Error>()
  const tried: Attempt[] = []
  for (const backend of backends) {
    if (backend === 'webgpu' && !('gpu' in navigator)) {
      tried.push({ backend, file: '-', error: 'WebGPU is not available in this browser' })
      continue
    }
    // On the CPU the float32 file runs faster (about 19 ms against 24 on an
    // M-series Mac), so WASM tries it first when it is there.
    const files = backend === 'wasm' && !msg.exactFiles ? [...msg.files].reverse() : msg.files
    for (const file of files) {
      if (!bytes.has(file)) {
        bytes.set(file, await fetchModel(file).catch((e: Error) => e))
      }
      const bytesOrError = bytes.get(file)!
      if (bytesOrError instanceof Error) {
        tried.push({
          backend,
          file,
          error: bytesOrError.message,
          missing: bytesOrError instanceof MissingModel,
          network: bytesOrError instanceof NetworkError,
        })
        continue
      }
      const started = performance.now()
      try {
        const loaded = await createModel(bytesOrError, backend, file)
        if (loaded.inW !== own.inputW || loaded.inH !== own.inputH) {
          throw new Error(`the config says ${own.inputW}×${own.inputH}, the model takes ${loaded.inW}×${loaded.inH}`)
        }
        model = loaded
        tried.push({ backend, file })
        const loadMs = performance.now() - started
        portraitModel = await loadPortrait(portraitFiles(msg, backend), backend, tried)
        post({
          type: 'ready',
          backend,
          file,
          fileBytes: model.bytes,
          inputW: model.inW,
          inputH: model.inH,
          portrait: portraitModel && { file: portraitModel.file, inputW: portraitModel.inW, inputH: portraitModel.inH },
          loadMs,
          config: own,
          threads: backend === 'wasm' ? (ort.env.wasm.numThreads ?? 0) : 0,
          isolated: self.crossOriginIsolated,
          tried,
        })
        return
      } catch (e) {
        tried.push({ backend, file, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }
  const missing = tried.length > 0 && tried.every((t) => t.missing)
  // Some file could not be fetched, and none that came failed to load.
  const network = tried.some((t) => t.network) && tried.every((t) => t.missing || t.network)
  post({ type: 'failed', missing, network, tried })
}

// Loads a model on a backend and runs it once: that proves the backend can
// execute it, not just load it.
async function createModel(bytes: Uint8Array, backend: Backend, file: string): Promise<Model> {
  const session = await ort.InferenceSession.create(bytes, {
    executionProviders: [backend],
    graphOptimizationLevel: 'all',
  })
  const meta = session.inputMetadata[0]
  const shape = meta?.isTensor ? meta.shape : []
  const [inH, inW] = [Number(shape[2]), Number(shape[3])]
  if (!(inH > 0 && inW > 0)) throw new Error(`unexpected input shape [${shape.join(', ')}]`)
  const input = new Float32Array(3 * inW * inH).fill(114)
  const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, inH, inW]) })
  out[session.outputNames[0]!]!.dispose()
  return { session, file, bytes: bytes.length, inW, inH, input }
}

function portraitFiles(msg: Extract<ToWorker, { type: 'load' }>, backend: Backend): string[] {
  return backend === 'wasm' && !msg.exactFiles ? [...msg.portraitFiles].reverse() : msg.portraitFiles
}

// The portrait export, on the backend the main model runs on. Its absence is
// normal: portrait regions are then turned into the landscape model.
async function loadPortrait(files: string[], backend: Backend, tried: Attempt[]): Promise<Model | null> {
  for (const file of files) {
    const bytes = await fetchModel(file).catch(() => null)
    if (!bytes) continue
    try {
      const m = await createModel(bytes, backend, file)
      if (m.inH > m.inW) {
        tried.push({ backend, file })
        return m
      }
      tried.push({ backend, file, error: `not a portrait model (${m.inW}×${m.inH})` })
    } catch (e) {
      tried.push({ backend, file, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return null
}

async function detect(msg: Extract<ToWorker, { type: 'detect' }>) {
  const { bitmap } = msg
  if (!model) {
    bitmap.close()
    return
  }
  const t0 = performance.now()
  // A camera frame is drawn straight at the model's input size (msg.size),
  // so only that much is read back; a photo is read at full size and
  // resized below exactly as training's cv2 does.
  const { width, height } = msg.size ?? { width: bitmap.width, height: bitmap.height }
  const portrait = height > width
  const mode: ReadMode = !portrait ? 'landscape' : portraitModel ? 'portrait model' : 'turned'
  const m = mode === 'portrait model' ? portraitModel! : model
  // Turned: a quarter turn clockwise, (x, y) to (height - y, x). Exact
  // quarter turns move whole pixels.
  const [cw, ch] = mode === 'turned' ? [height, width] : [width, height]
  if (!canvas || canvas.width !== cw || canvas.height !== ch) canvas = new OffscreenCanvas(cw, ch)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'medium'
  if (mode === 'turned') ctx.setTransform(0, 1, -1, 0, height, 0)
  ctx.drawImage(bitmap, 0, 0, width, height)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const pixels = ctx.getImageData(0, 0, cw, ch)
  bitmap.close()
  const picture = pictureQuality(pixels.data, cw, ch)
  const { r } = letterboxTensor(pixels, m.inW, m.inH, m.input)
  const t1 = performance.now()
  const feeds = { [m.session.inputNames[0]!]: new ort.Tensor('float32', m.input, [1, 3, m.inH, m.inW]) }
  const results = await m.session.run(feeds)
  // A slow phone, stood in for: the read held until it has taken `slow`
  // times the model's time, so the page paces and times it as a slower
  // phone's.
  if (slow > 1) await new Promise((done) => setTimeout(done, (slow - 1) * (performance.now() - t1)))
  const t2 = performance.now()
  const out = results[m.session.outputNames[0]!]!
  const data = (await out.getData()) as Float32Array
  let detections = detectCards(data, r, msg.floor, config?.classes)
  if (mode === 'turned') detections = detections.map((d) => ({ ...d, box: unturnBox(d.box, height) }))
  out.dispose()
  const t3 = performance.now()
  post({
    type: 'result',
    id: msg.id,
    detections,
    width,
    height,
    r,
    mode,
    timing: { prepMs: t1 - t0, runMs: t2 - t1, decodeMs: t3 - t2 },
    picture,
  })
}

// Frames are handled one at a time; the page sends the next when this one is back.
self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data
  const work = msg.type === 'load' ? load(msg) : detect(msg)
  work.catch((e: unknown) => {
    const message = e instanceof Error ? e.message : String(e)
    if (msg.type === 'detect') post({ type: 'detectError', id: msg.id, message })
    else
      post({ type: 'failed', missing: false, tried: [{ backend: msg.backend ?? 'wasm', file: '-', error: message }] })
  })
}
