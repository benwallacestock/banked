// Messages between the entry screen's scanner and its detector worker.

import type { Detection } from './detect'
import type { Progress } from './download'
import type { ModelConfig } from './models'
import type { PictureQuality } from './quality'

export type Backend = 'webgpu' | 'wasm'

// How a frame reached the model: as it is, through a portrait export, or
// turned a quarter turn into the landscape model.
export type ReadMode = 'landscape' | 'portrait model' | 'turned'

// One backend-and-file combination the worker tried while loading.
export interface Attempt {
  backend: Backend
  file: string
  error?: string
  // The file was not there (as opposed to failing to load or run).
  missing?: boolean
  // It could not be fetched for want of a network: trying again may work.
  network?: boolean
}

export type ToWorker =
  // Tries each backend in turn with each file, and keeps the first that runs.
  // Files are float16 then float32; WASM tries them the other way round
  // unless exactFiles is set.
  // portraitFiles are an optional portrait export, tried on the same backend.
  | {
      type: 'load'
      files: string[]
      portraitFiles: string[]
      backend?: Backend
      exactFiles?: boolean
      // The model's json (models.ts): its classes, input size and threshold.
      configFile: string
      // WASM threads, before the runtime starts (phoneOptions.ts); the
      // scanner's default (DEFAULT_THREADS where the device has them) when
      // left out.
      threads?: number
      // The phone build's slow phone (phoneOptions.ts): each read is held
      // until it has taken this many times the model's own time.
      slow?: number
      // The sizes the build measured, by address, and the runtime's: the
      // download's progress is counted against them (download.ts).
      sizes?: Record<string, number>
      runtimeBytes?: number | null
    }
  // The part of the frame the model sees, at full resolution. Every card
  // box scoring at least `floor` comes back (detectCards).
  // `size` reads it scaled to that size (the camera; see framing.readSize).
  | { type: 'detect'; id: number; bitmap: ImageBitmap; floor: number; size?: { width: number; height: number } }

export interface Timing {
  prepMs: number
  runMs: number
  decodeMs: number
}

export type FromWorker =
  | {
      type: 'ready'
      backend: Backend
      file: string
      fileBytes: number
      inputW: number
      inputH: number
      portrait: { file: string; inputW: number; inputH: number } | null
      loadMs: number
      // From the model's json.
      config: ModelConfig
      threads: number
      isolated: boolean
      tried: Attempt[]
    }
  // network: nothing loaded for want of a network (Attempt.network).
  | { type: 'failed'; missing: boolean; network?: boolean; tried: Attempt[] }
  // How far the load's files have come down (download.ts), a few times a
  // second while they do.
  | { type: 'progress'; progress: Progress }
  // Boxes are in the bitmap's pixels; r is its letterbox scale (model input
  // pixels per bitmap pixel).
  | {
      type: 'result'
      id: number
      detections: Detection[]
      width: number
      height: number
      r: number
      mode: ReadMode
      timing: Timing
      // How dark and smeared the region was, on the pixels the model read.
      picture: PictureQuality
    }
  | { type: 'detectError'; id: number; message: string }
