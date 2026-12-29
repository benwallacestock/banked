// The detector worker, one per page: started when the player picks camera
// scan in setup (or the entry screen first wants it) and kept for the rest
// of the visit, so the model loads once. It always loads the big model
// (models.ts), however slow the phone.
//
// The phone build alone keeps the automatic choice by the phone's speed
// (modelChoice.ts), its Auto: the big model unless the device remembers it
// too slow, and the small one in place of it, once, if the big one's reads
// turn out too slow during the visit. It can also force either, or another
// export (phoneOptions.ts). Every function of that choice below tests PHONE
// first, so no other build keeps any of it.
//
// While it loads, how far its files have come down (download.ts), for the
// scan screen's progress bar: counted by the worker, or on a first visit by
// the service worker's install, which the scanner waits for rather than
// fetching the same files twice (precache.ts).

import { deviceStorage } from '../app/GameContext'
import { BUILD } from '../build'
import { type Progress, SCANNER_BYTES } from './download'
import {
  type Choice,
  forget,
  noteRead,
  outcome,
  pauseReads,
  readRemembered,
  reloaded,
  remember,
  shouldSwitch,
  startChoice,
  switchToSmall,
} from './modelChoice'
import { type ModelId, modelFiles, shippedSizes } from './models'
import { currentPhoneOptions } from './phoneOptions'
import { mayWaitForInstall, waitForInstall } from './precache'
import type { Attempt, Backend, FromWorker, ToWorker } from './protocol'

export type ModelState =
  | { status: 'off' }
  | {
      status: 'loading'
      // When this load began (Date.now()), and how far its files
      // have come down, once anything says.
      since: number
      progress: Progress | null
    }
  | {
      status: 'ready'
      backend: Backend
      file: string
      fileBytes: number
      inputW: number
      inputH: number
      portrait: { file: string; inputW: number; inputH: number } | null
      threads: number
      isolated: boolean
      // Which model: big or small, or the phone build's folder.
      id: ModelId
      // Chosen by the phone's speed (not forced by the phone build).
      auto: boolean
      // The model's own threshold, from its json.
      threshold: number
    }
  // missing and failed for good; offline: its files did not come down, and
  // may when tried again (retryDetector).
  | { status: 'missing' | 'failed' | 'offline'; tried: Attempt[] }

const PHONE = import.meta.env.MODE === 'phone'

type Results = (msg: Extract<FromWorker, { type: 'result' | 'detectError' }>) => void

let worker: Worker | null = null
// A load under way or done: set at once, while the worker may wait for a
// first visit's install. Each load has its number; a later one supersedes it.
let started = false
let load = 0
let model: ModelState = { status: 'off' }
let onResults: Results | null = null
const listeners = new Set<() => void>()
// Phone build only: this visit's automatic choice; null until the first load.
let choice: Choice | null = null
// The small model, chosen for speed, would not load: the big one it is.
let smallFailed = false
// Phone build only: the benchmark's live camera section holds the scanner on
// a model and threads of its own (holdModel), with the choice as it stood.
let held: { id: ModelId; threads: number | null; choice: Choice | null; restarted: boolean } | null = null

function set(next: ModelState) {
  model = next
  for (const listener of listeners) listener()
}

// The model to load: the big one; in the phone build the forced one, or the
// automatic choice.
function inForce(): { id: ModelId; auto: boolean } {
  if (!PHONE) {
    // What an earlier build's automatic choice kept on the device means
    // nothing now: cleared, so it does not linger.
    forget(deviceStorage())
    return { id: 'big', auto: false }
  }
  if (held) return { id: held.id, auto: false }
  const forced = currentPhoneOptions().model
  if (forced) return { id: forced, auto: false }
  choice ??= startChoice(readRemembered(deviceStorage()), Date.now(), BUILD.commit)
  return { id: choice.model, auto: true }
}

// Starts loading the model, once.
export function warmDetector(): void {
  if (started || typeof Worker === 'undefined') return
  started = true
  const current = ++load
  set({ status: 'loading', since: Date.now(), progress: null })
  const { id, auto } = inForce()
  if (PHONE && choice) choice = reloaded(choice)
  if (!mayWaitForInstall()) {
    startWorker(current, id, auto, false)
    return
  }
  void waitForInstall((progress) => {
    if (current === load) setProgress(progress)
  }).then((from) => {
    if (current === load) startWorker(current, id, auto, from === 'cached')
  })
}

function setProgress(progress: Progress) {
  if (model.status === 'loading') set({ ...model, progress })
}

// The worker for this load. cached: its files are in the cache, the install
// having fetched them: the bar stays as the install left it rather than
// counting the same files again from nothing.
function startWorker(current: number, id: ModelId, auto: boolean, cached: boolean) {
  worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<FromWorker>) => {
    if (current !== load) return
    const msg = event.data
    if (msg.type === 'progress') {
      if (!cached) setProgress(msg.progress)
    } else if (msg.type === 'ready') {
      const { backend, file, fileBytes, inputW, inputH, portrait, threads, isolated, config } = msg
      set({
        status: 'ready',
        backend,
        file,
        fileBytes,
        inputW,
        inputH,
        portrait,
        threads,
        isolated,
        id,
        auto,
        threshold: config.threshold,
      })
    } else if (msg.type === 'failed') {
      if (PHONE && auto && id === 'small' && choice && !smallFailed && !msg.network) {
        // Slow is better than none: back to the big model for the visit,
        // and the next visit times the phone again.
        smallFailed = true
        forget(deviceStorage())
        choice = { ...choice, model: 'big', remembered: false }
        restartDetector()
        return
      }
      set({ status: msg.missing ? 'missing' : msg.network ? 'offline' : 'failed', tried: msg.tried })
    } else onResults?.(msg)
  }
  worker.onerror = (event) => {
    if (current !== load) return
    set({
      status: 'failed',
      tried: [{ backend: 'wasm', file: '-', error: event.message || 'The detector failed to start' }],
    })
  }
  const { threads, slow } = held ? { threads: held.threads, slow: 1 } : currentPhoneOptions()
  const files = modelFiles(id)
  worker.postMessage({
    type: 'load',
    files: files.files,
    portraitFiles: files.portraitFiles,
    configFile: files.config,
    sizes: shippedSizes(),
    runtimeBytes: SCANNER_BYTES.runtime,
    ...(threads ? { threads } : {}),
    ...(slow > 1 ? { slow } : {}),
  } satisfies ToWorker)
}

// A new worker for another model, or the phone build's switches (threads,
// the model, a slow phone are fixed when a worker loads). A frame the old one
// held is dropped with it.
export function restartDetector(): void {
  worker?.terminate()
  worker = null
  started = false
  warmDetector()
}

// The scan screen's Try again, after the files did not come down: the load
// again from the start.
export function retryDetector(): void {
  if (model.status === 'offline') restartDetector()
}

// Phone build only: one read's model time, from the scanner, while it scans.
// The automatic choice's verdict, once reached, is kept on the device.
export function timeRead(ms: number): void {
  if (!PHONE || held || !choice || model.status !== 'ready' || !model.auto) return
  const before = choice
  choice = noteRead(choice, ms)
  const found = outcome(before, choice, Date.now(), BUILD.commit)
  if (found) remember(deviceStorage(), found)
}

// Phone build only: the scan paused, the next reads are not timed
// (modelChoice.pauseReads).
export function pauseTiming(): void {
  if (PHONE && choice) choice = pauseReads(choice)
}

// Phone build only: moves to the small model if this phone was found too
// slow and the moment allows it (modelChoice.shouldSwitch); true when it did.
export function switchIfSlow(moment: { locked: boolean; scanning: boolean }): boolean {
  if (
    !PHONE ||
    held ||
    !choice ||
    smallFailed ||
    model.status !== 'ready' ||
    !model.auto ||
    !shouldSwitch(choice, moment)
  ) {
    return false
  }
  choice = switchToSmall(choice)
  restartDetector()
  return true
}

// What the automatic choice stands on, for the phone build's test options.
export function modelChoice(): Choice | null {
  return PHONE ? choice : null
}

// The phone build's "Measure again": the device forgets its timing and the
// big model is timed from now, loaded again if another is in force; true
// when it reloads.
export function measureAgain(): boolean {
  if (!PHONE) return false
  forget(deviceStorage())
  const was = choice?.model
  choice = startChoice(null, Date.now(), BUILD.commit)
  smallFailed = false
  if (!started || currentPhoneOptions().model || was === choice.model) return false
  restartDetector()
  return true
}

// Phone build only: the benchmark's live camera section (benchmark.ts) runs
// the scan loop on this model and these threads (null: the scanner's default)
// for a few seconds, whatever the test options say. A new worker only if the
// one loaded is not that already. Its reads are kept out of the automatic
// choice (timeRead, switchIfSlow), and releaseModel puts back the model and
// the choice as they stood.
export function holdModel(id: ModelId, threads: number | null): void {
  if (!PHONE || held) return
  const options = currentPhoneOptions()
  const loaded = worker !== null && model.status === 'ready' && model.id === id
  const same = loaded && options.threads === threads && options.slow === 1
  held = { id, threads, choice, restarted: !same }
  if (!same) restartDetector()
}

// The hold let go: the scanner's own model again (a new worker if the hold
// took one; true then), and the automatic choice where it stood, its next
// reads passed over as after any pause.
export function releaseModel(): boolean {
  if (!PHONE || !held) return false
  const { choice: before, restarted } = held
  held = null
  if (restarted) restartDetector()
  if (before) choice = pauseReads(before)
  return restarted
}

export function modelState(): ModelState {
  return model
}

export function subscribeModel(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Sends a frame; its result goes to the handler set with onDetections.
export function sendFrame(msg: Extract<ToWorker, { type: 'detect' }>): void {
  worker?.postMessage(msg, [msg.bitmap])
}

// The one reader of results: the entry screen's scanner.
export function onDetections(handler: Results | null): void {
  onResults = handler
}
