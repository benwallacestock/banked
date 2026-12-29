// The two models in public/models/, each with its own json config beside it:
//
// - big: banked-nano.onnx, tiny-v1 (YOLOX-Tiny at 640×384, float16, 10.2 MB;
//   the file kept the name the app has always loaded). The better reader:
//   97% of the held-out test hands right in the replay harness against 90%,
//   half the wrong locks, no hand left unlocked (report of 19 December). It
//   takes 160 to 240 ms a read on the user's phone. The app always runs it,
//   however slow the phone, and precaches it so the scan works offline from
//   install.
// - small: banked-small.onnx, real-v8 (YOLOX-Nano at 640×384, float16,
//   1.96 MB), the model before it: about four times faster. Shipped in the
//   phone build only, for its test options and their Auto, which moves a
//   phone too slow for the big one to it (modelChoice.ts); every other build
//   leaves it out (vite.config.ts).
//
// The phone build can also load another export from the phone server's
// phone-models folder by its folder name (phoneOptions.ts).

import { type CardName, isCardName } from '../cards'
import { SCANNER_BYTES } from './download'
import { DEFAULT_THRESHOLD } from './session'

export type ShippedModel = 'big' | 'small'
// A shipped model, or in the phone build a folder of the phone server's.
export type ModelId = ShippedModel | (string & {})

export interface ModelFiles {
  // float16 then float32 (the worker tries them the other way round on WASM).
  files: string[]
  // An optional portrait export of the same weights (detector.worker.ts).
  portraitFiles: string[]
  config: string
}

export function modelFiles(id: ModelId, base: string = import.meta.env.BASE_URL): ModelFiles {
  if (id === 'big' || id === 'small') {
    const name = id === 'big' ? 'banked-nano' : 'banked-small'
    return {
      files: [`${base}models/${name}.onnx`, `${base}models/${name}.fp32.onnx`],
      portraitFiles:
        id === 'big' ? [`${base}models/${name}-portrait.onnx`, `${base}models/${name}-portrait.fp32.onnx`] : [],
      config: `${base}models/${name}.json`,
    }
  }
  const dir = `${base}models-alt/${id}`
  return {
    files: [`${dir}/banked-nano.onnx`, `${dir}/banked-nano.fp32.onnx`],
    portraitFiles: [],
    config: `${dir}/banked-nano.json`,
  }
}

// The shipped models' files by address, with the sizes the build measured
// (download.ts): what the worker counts their download against.
export function shippedSizes(base: string = import.meta.env.BASE_URL, bytes = SCANNER_BYTES): Record<string, number> {
  return Object.fromEntries(Object.entries(bytes.files).map(([file, size]) => [`${base}${file}`, size]))
}

// What the app takes from a model's json (training's banked-export writes it;
// the app's copies add the threshold).
export interface ModelConfig {
  // What the json calls it ("YOLOX-Tiny"), for the record: never shown.
  name: string
  // A card counts at this score (tracks.ts); DEFAULT_THRESHOLD if the json has none.
  threshold: number
  // The class of each output column, in the model's order.
  classes: CardName[]
  inputW: number
  inputH: number
}

// Reads a model's json; throws, naming the fault, when it is not one the app can use.
export function parseModelConfig(json: unknown): ModelConfig {
  const data = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>
  const input = (typeof data.input === 'object' && data.input !== null ? data.input : {}) as Record<string, unknown>
  const shape = Array.isArray(input.shape) ? input.shape.map(Number) : []
  const [, channels, inputH, inputW] = shape
  if (shape.length !== 4 || channels !== 3 || !(inputH! > 0) || !(inputW! > 0)) {
    throw new Error(`the config's input shape is not [1, 3, H, W]: ${JSON.stringify(input.shape)}`)
  }
  const classes = data.classes
  if (!Array.isArray(classes) || classes.length === 0) throw new Error('the config lists no classes')
  const unknown = classes.filter((c) => !isCardName(c))
  if (unknown.length > 0) throw new Error(`the config names classes the app does not know: ${unknown.join(', ')}`)
  const threshold = data.threshold ?? DEFAULT_THRESHOLD
  if (typeof threshold !== 'number' || !(threshold > 0 && threshold < 1)) {
    throw new Error(`the config's threshold is not between 0 and 1: ${JSON.stringify(data.threshold)}`)
  }
  return {
    name: typeof data.model === 'string' ? data.model : 'unnamed',
    threshold,
    classes: classes as CardName[],
    inputW: inputW!,
    inputH: inputH!,
  }
}
