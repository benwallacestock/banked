// Captures for the test and training sets: while testing on a phone, frames
// and what the page read of them go to the Mac that serves the page
// (scripts/captures-server.mjs). This is a test instrument: it is on only in
// the phone build, when that endpoint answers, and every request fails
// silently without holding up scanning.

import type { BuildStamp } from '../build'
import type { CardName } from '../cards'
import type { Box, Detection, Rect } from './detect'
import type { PerfSummary } from './perf'
import type { Backend, ReadMode } from './protocol'
import type { PictureQuality } from './quality'
import type { CameraInfo } from './torch'

export type CaptureEvent = 'lock' | 'save' | 'sample'

// Unlocked frames are sampled about this often while cards are in view.
export const SAMPLE_EVERY_MS = 3000
export const JPEG_QUALITY = 0.9
// Sampled frames beyond this many waiting uploads are dropped, so a slow or
// missing server never builds up a backlog.
const MAX_WAITING = 3
const PROBE_TIMEOUT_MS = 3000
const UPLOAD_TIMEOUT_MS = 15000

export interface CaptureStatus {
  count: number
  bytes: number
  limitBytes: number
  // False once the folder is full: sampled frames stop, locks and saves go on.
  sampling: boolean
}

// The player's answer on a locked reading, and what the hand really held when
// they corrected it.
export interface CaptureLabel {
  cards: CardName[]
  bust: boolean
}

export interface CaptureMeta {
  id: string
  event: CaptureEvent
  capturedAt: string
  userAgent: string
  frame: { width: number; height: number; orientation: 'portrait' | 'landscape' }
  // The part of the frame the model read, and how it reached the model.
  region: Rect
  readMode: ReadMode | null
  model: { file: string; bytes: number; backend: Backend; portraitFile: string | null }
  threshold: number
  // Every box the model returned (down to the debug floor), in frame pixels.
  detections: { cls: CardName; score: number; box: Box }[]
  // The cards the page settled on (for a sample, those of that frame), and
  // its score: 0 for a bust.
  locked: boolean
  cards: CardName[]
  bust: boolean
  score: number
  // The answer buttons of the old scan page; null from the entry screen.
  verdict: 'right' | 'wrong' | null
  // From the entry screen: the cards saved for the hand, and whether the
  // player changed any key after the scan.
  label: CaptureLabel | null
  corrected: boolean
  // The hand was changed after it was saved, and this label is the change (relabel.ts).
  edited?: boolean
  // Set when the entry screen saved the hand this capture belongs to.
  saved?: boolean
  // How fast the page ran when it was taken (medians over the last 5 s, in
  // ms), and how long this capture's JPEG took to encode.
  perf: CapturePerf
  // Which build of the page took it, and whether a service worker served the
  // page (it should not, under the phone server).
  build: BuildStamp & { serviceWorker: boolean }
  // Cards the page thought might be hidden under the hand's (a '?' each),
  // and whether the player waved them on.
  hidden: { cls: CardName; score: number; waved: boolean }[]
  // For a lock: from the first result of this reading to the lock.
  timeToLockMs: number | null
  // What the camera track offered (torch, exposure modes, frame rates) and
  // the picture's brightness and sharpness, from 20 December's build.
  camera?: CameraInfo
  picture?: PictureQuality
}

export interface CapturePerf {
  backend: Backend
  threads: number
  isolated: boolean
  // The model in force (big, small or a phone server folder: models.ts),
  // whether the phone's speed chose it (modelChoice.ts) rather than the test
  // options, and the test options' slow phone (1 when off), from 20 December.
  model?: string
  modelAuto?: boolean
  slowPhone?: number
  fps: number
  readMs: number | null
  preprocessMs: number | null
  inferenceMs: number | null
  postprocessMs: number | null
  cycleMs: number | null
  // Drawn frames over 50 ms in the last 5 s: visible stutter.
  longPaints: number
  encodeMs: number | null
}

export interface CaptureInput {
  id: string
  event: CaptureEvent
  at: Date
  userAgent: string
  frameW: number
  frameH: number
  region: Rect
  readMode: ReadMode | null
  model: CaptureMeta['model']
  threshold: number
  detections: readonly Detection[]
  locked: boolean
  cards: readonly CardName[]
  bust: boolean
  score: number
  perf: {
    backend: Backend
    threads: number
    isolated: boolean
    model?: string
    modelAuto?: boolean
    slowPhone?: number
    summary: PerfSummary
  }
  build: CaptureMeta['build']
  hidden: CaptureMeta['hidden']
  timeToLockMs?: number | null
}

const round = (v: number, places: number) => Math.round(v * 10 ** places) / 10 ** places

export function buildCaptureMeta(input: CaptureInput): CaptureMeta {
  return {
    id: input.id,
    event: input.event,
    capturedAt: input.at.toISOString(),
    userAgent: input.userAgent,
    frame: {
      width: input.frameW,
      height: input.frameH,
      orientation: input.frameH > input.frameW ? 'portrait' : 'landscape',
    },
    region: input.region,
    readMode: input.readMode,
    model: input.model,
    threshold: input.threshold,
    detections: input.detections.map((d) => ({
      cls: d.cls,
      score: round(d.score, 4),
      box: { x1: round(d.box.x1, 1), y1: round(d.box.y1, 1), x2: round(d.box.x2, 1), y2: round(d.box.y2, 1) },
    })),
    locked: input.locked,
    cards: [...input.cards],
    bust: input.bust,
    score: input.score,
    verdict: null,
    label: null,
    corrected: false,
    perf: capturePerf(input.perf),
    build: input.build,
    hidden: input.hidden.map((h) => ({ ...h, score: Math.round(h.score * 1e4) / 1e4 })),
    timeToLockMs: input.timeToLockMs ?? null,
  }
}

function capturePerf({
  backend,
  threads,
  isolated,
  model,
  modelAuto,
  slowPhone,
  summary,
}: CaptureInput['perf']): CapturePerf {
  const median = (stage: keyof PerfSummary['stages']) => summary.stages[stage]?.median ?? null
  return {
    backend,
    threads,
    isolated,
    ...(model === undefined ? {} : { model, modelAuto: modelAuto ?? false, slowPhone: slowPhone ?? 1 }),
    fps: summary.fps,
    readMs: median('read'),
    preprocessMs: median('preprocess'),
    inferenceMs: median('inference'),
    postprocessMs: median('postprocess'),
    cycleMs: median('cycle'),
    longPaints: summary.longPaints,
    encodeMs: null,
  }
}

// "20261214-153012-482-k3f9": sortable, unique enough, and it names the day
// folder the server files it under (by the phone's clock).
export function captureId(at: Date, random = Math.random()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const day = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}`
  const time = `${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}-${p(at.getMilliseconds(), 3)}`
  return `${day}-${time}-${random.toString(36).slice(2, 6).padEnd(4, '0')}`
}

function withTimeout(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms)
  return controller.signal
}

// Asks whether the page is served by the phone server. Anything but its JSON
// answer (a 404, the app's HTML from another server, no network) is no. A yes
// is kept for the page's life; a no is asked again next time, so one dropped
// request does not turn capture off for the visit. Only the phone build asks
// (recorder.ts), so a page opened from the home screen asks too.
let probed: { base: string; answer: Promise<CaptureStatus | null> } | null = null

export function probeCaptures(base: string): Promise<CaptureStatus | null> {
  if (probed?.base === base) return probed.answer
  const answer = askServer(base)
  probed = { base, answer }
  void answer.then((status) => {
    if (!status && probed?.answer === answer) probed = null
  })
  return answer
}

async function askServer(base: string): Promise<CaptureStatus | null> {
  try {
    const res = await fetch(`${base}api/captures`, { cache: 'no-store', signal: withTimeout(PROBE_TIMEOUT_MS) })
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null
    const body = (await res.json()) as Partial<CaptureStatus> & { enabled?: boolean }
    return body.enabled === true ? toStatus(body) : null
  } catch {
    return null
  }
}

function toStatus(body: Partial<CaptureStatus>): CaptureStatus {
  return {
    count: body.count ?? 0,
    bytes: body.bytes ?? 0,
    limitBytes: body.limitBytes ?? 0,
    sampling: body.sampling ?? false,
  }
}

// Sends captures one request at a time. Each capture is its JPEG, then its
// metadata, then any updates, in that order; failures are dropped quietly.
export class CaptureUploader {
  private chain: Promise<void> = Promise.resolve()
  private waiting: { sample: boolean }[] = []

  constructor(
    private base: string,
    private onStatus: (status: CaptureStatus) => void,
  ) {}

  send(jpeg: Blob, meta: CaptureMeta): void {
    const sample = meta.event === 'sample'
    if (sample && this.waiting.length >= MAX_WAITING) return
    const ticket = { sample }
    this.waiting.push(ticket)
    this.enqueue(async () => {
      this.waiting = this.waiting.filter((w) => w !== ticket)
      const ok = await this.request('PUT', `${meta.id}.jpg?event=${meta.event}`, jpeg, 'image/jpeg')
      if (ok) await this.request('PUT', `${meta.id}.json`, JSON.stringify(meta), 'application/json')
    })
  }

  update(id: string, patch: Partial<CaptureMeta>): void {
    this.enqueue(() =>
      this.request('PATCH', `${id}.json`, JSON.stringify(patch), 'application/json').then(() => undefined),
    )
  }

  private enqueue(job: () => Promise<void>) {
    this.chain = this.chain.then(job).catch(() => undefined)
  }

  private async request(method: string, path: string, body: Blob | string, type: string): Promise<boolean> {
    try {
      const res = await fetch(`${this.base}api/captures/${path}`, {
        method,
        body,
        headers: { 'Content-Type': type },
        signal: withTimeout(UPLOAD_TIMEOUT_MS),
      })
      if (res.headers.get('content-type')?.includes('application/json')) this.onStatus(toStatus(await res.json()))
      return res.ok
    } catch {
      return false
    }
  }
}

// The full-resolution frame as a JPEG.
export async function frameJpeg(source: CanvasImageSource, width: number, height: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, 0, 0)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
}
