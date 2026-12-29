// Experiments for the phone build only (`pnpm phone`), set from the address
// and remembered for the browser session, so the user can try them at the
// table without a rebuild:
//
// - ?threads=1|2|4: onnxruntime's WASM threads, set before the model loads
//   (default: DEFAULT_THREADS, 2, as in every build). The value in force
//   shows on the captures badge and in each capture's perf.threads.
// - ?exposure=auto|fast|normal: the dim-room fast mode (exposure.ts) as it
//   decides, held on, or held off, for an A/B at the table.
// - ?model=big|small|<folder>: the model, held instead of chosen by the
//   phone's speed (modelChoice.ts, the default: Auto): either shipped model
//   (models.ts), or another export served by the phone server from its
//   gitignored phone-models folder (/models-alt/<folder>/banked-nano.onnx),
//   such as tiny-v1 exported at 576x352. The model in force shows on the
//   captures badge and in each capture's perf.model.
// - ?slow=2|4: a slower phone, stood in for: each read is held until it has
//   taken that many times the model's time (detector.worker.ts), so the
//   pace, the time to lock and the automatic choice all behave as on a
//   phone that much slower. Auto with 4 moves to the small model.
//
// A production build ignores them all. ?<name>=default forgets a choice.
// The scan screen's captures badge opens the same choices to tap
// (components/PhoneOptions.tsx), so the address need not be typed.

import type { ExposureChoice } from './exposure'

const PHONE = import.meta.env.MODE === 'phone'
const KEY = 'banked:phone:'

export interface PhoneOptions {
  threads: number | null
  exposure: ExposureChoice
  // null: chosen by the phone's speed.
  model: string | null
  slow: number
}

function pick(
  name: string,
  valid: (value: string) => boolean,
  search: string,
  storage: Storage | undefined,
): string | null {
  const asked = new URLSearchParams(search).get(name)
  try {
    if (asked === 'default') storage?.removeItem(KEY + name)
    else if (asked !== null && valid(asked)) storage?.setItem(KEY + name, asked)
    const kept = storage?.getItem(KEY + name) ?? null
    return kept !== null && valid(kept) ? kept : null
  } catch {
    // No session storage: the address alone.
    return asked !== null && valid(asked) ? asked : null
  }
}

// The choices the scan screen offers. The model folders are the phone
// server's (scripts/serve-phone.mjs); one given in the address is offered too.
export const THREADS = [null, 1, 2, 4] as const
export const EXPOSURES: readonly ExposureChoice[] = ['auto', 'fast', 'normal']
export const MODELS = [null, 'big', 'small', 'tiny-v1-576'] as const
export const SLOW = [1, 2, 4] as const

// The scanner's WASM threads in every build, unless the phone build asks
// for others: 2. On the user's phone (8 cores, Firefox on Android) the
// benchmark's fixed frames read about 15% faster on 2 than on the 4
// onnxruntime would choose there, for every model (the big one 128 ms a
// read against 149; 250 on 1). A device with fewer cores, or a page that is
// not cross-origin isolated (no threads at all), is left to onnxruntime as
// before: one thread.
export const DEFAULT_THREADS = 2

// The threads to ask onnxruntime for, from the worker as it loads (it reads
// the device there): those asked for, else DEFAULT_THREADS where the device
// has them; undefined leaves onnxruntime its own choice.
export function threadsFor(
  asked: number | undefined,
  cores: number | undefined,
  isolated: boolean,
): number | undefined {
  if (asked) return asked
  return isolated && cores && cores >= DEFAULT_THREADS ? DEFAULT_THREADS : undefined
}

// Every build's own choices, and a production build's only ones.
const NONE: PhoneOptions = { threads: null, exposure: 'auto', model: null, slow: 1 }

let cached: PhoneOptions | null = null

// The options for this page, read once (the app calls it as it starts, while
// the address still holds them).
export function currentPhoneOptions(): PhoneOptions {
  // Tested first, so a production build keeps none of the reading below.
  if (!PHONE) return { ...NONE }
  cached ??= phoneOptions()
  return cached
}

export function phoneOptions(
  phone = PHONE,
  search = globalThis.location?.search ?? '',
  storage: Storage | undefined = sessionStorageOrNone(),
): PhoneOptions {
  if (!phone) return { ...NONE }
  const threads = pick('threads', (v) => ['1', '2', '4'].includes(v), search, storage)
  const exposure = pick('exposure', (v) => ['auto', 'fast', 'normal'].includes(v), search, storage)
  const model = pick('model', (v) => /^[\w-]{1,40}$/.test(v), search, storage)
  const slow = pick('slow', (v) => ['2', '4'].includes(v), search, storage)
  return {
    threads: threads === null ? null : Number(threads),
    exposure: (exposure ?? 'auto') as ExposureChoice,
    model,
    slow: slow === null ? 1 : Number(slow),
  }
}

// A choice tapped on the scan screen: in force from now on, and kept for the
// session as the address's are. The caller applies it (useScanner.ts). A
// production build keeps nothing.
export function setPhoneOption<K extends keyof PhoneOptions>(
  name: K,
  value: PhoneOptions[K],
  phone = PHONE,
  storage: Storage | undefined = sessionStorageOrNone(),
): PhoneOptions {
  if (!phone) return { ...NONE }
  const next = { ...currentPhoneOptions(), [name]: value }
  try {
    if (value === null || value === 'auto' || (name === 'slow' && value === 1)) storage?.removeItem(KEY + name)
    else storage?.setItem(KEY + name, String(value))
  } catch {
    // No session storage: this page only.
  }
  cached = next
  return next
}

function sessionStorageOrNone(): Storage | undefined {
  try {
    return globalThis.sessionStorage
  } catch {
    return undefined
  }
}
