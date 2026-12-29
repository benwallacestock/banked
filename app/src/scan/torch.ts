// What the phone's camera can do for a dim room, found by asking the track
// (MediaStreamTrack.getCapabilities), never by the browser's name:
//
// - A frame-rate floor (applyConstraints frameRate min). The camera may not
//   expose a frame for longer than 1/FRAME_RATE_FLOOR s, so in a dim room it
//   gives a darker, sharper frame rather than a long smeared one, which the
//   model reads better (quality.ts: a smear costs it far more hands than the
//   dark does). Tried once the stream runs; a camera that cannot keep it
//   keeps its own rate (the constraint fails and nothing changes).
//   applyConstraints replaces every constraint, so the floor repeats the
//   stream's own: asked alone, Firefox on Android dropped the camera from
//   1920x1080 to 640x480 (19 December, build c9c1b7d). A camera that still
//   gives a smaller picture with the floor goes back to the stream's own
//   constraints ('dropped').
// - The torch (applyConstraints advanced torch), offered only where the track
//   lists it. Chrome on Android does. Firefox on Android is not known to
//   (MDN lists no getCapabilities there, and nothing found says it offers a
//   torch); Safari on iOS added the torch constraint in WebKit only lately.
//   So each phone's captures say what its track offered (CameraInfo).
//
// The player's torch choice is remembered on the device (a convenience:
// storage may refuse), and the torch is turned off before the camera stops.

import type { ExposureState } from './exposure'

export const FRAME_RATE_FLOOR = 24
const TORCH_KEY = 'banked:torch'

// What the camera track offered and is set to, kept with each capture.
export interface CameraInfo {
  // getCapabilities was there to ask.
  capabilities: boolean
  torch: boolean
  exposureModes: string[]
  frameRate: { min: number; max: number } | null
  // The frame-rate floor took (or why it did not).
  floor: 'set' | 'failed' | 'unsupported' | 'dropped'
  settings: { frameRate?: number; exposureMode?: string; width?: number; height?: number }
  // The dim-room fast mode as it stood when the capture was taken (exposure.ts).
  exposure?: ExposureState
}

type Capabilities = MediaTrackCapabilities & {
  torch?: boolean
  exposureMode?: string[]
}

export function cameraInfo(track: MediaStreamTrack, floor: CameraInfo['floor']): CameraInfo {
  const caps: Capabilities | null = typeof track.getCapabilities === 'function' ? track.getCapabilities() : null
  const rate = caps?.frameRate
  const settings = (typeof track.getSettings === 'function' ? track.getSettings() : {}) as MediaTrackSettings & {
    exposureMode?: string
  }
  return {
    capabilities: caps !== null,
    torch: caps?.torch === true,
    exposureModes: caps?.exposureMode ?? [],
    frameRate: rate && rate.min !== undefined && rate.max !== undefined ? { min: rate.min, max: rate.max } : null,
    floor,
    settings: {
      frameRate: settings.frameRate,
      exposureMode: settings.exposureMode,
      width: settings.width,
      height: settings.height,
    },
  }
}

// Asks for the frame-rate floor with the stream's own constraints (base);
// says whether it took.
export async function setFrameRateFloor(
  track: MediaStreamTrack,
  base: MediaTrackConstraints,
): Promise<CameraInfo['floor']> {
  const caps: Capabilities | null = typeof track.getCapabilities === 'function' ? track.getCapabilities() : null
  if (caps?.frameRate?.max !== undefined && caps.frameRate.max < FRAME_RATE_FLOOR) return 'unsupported'
  const pixels = () => {
    const s = typeof track.getSettings === 'function' ? track.getSettings() : {}
    return (s.width ?? 0) * (s.height ?? 0)
  }
  const before = pixels()
  try {
    await track.applyConstraints({ ...base, frameRate: { min: FRAME_RATE_FLOOR, ideal: 30 } })
  } catch {
    return 'failed'
  }
  if (before > 0 && pixels() < before) {
    try {
      await track.applyConstraints(base)
    } catch {
      // Left as it is: the picture the floor gave.
    }
    return 'dropped'
  }
  return 'set'
}

export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<boolean> {
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
    return true
  } catch {
    return false
  }
}

export function torchWanted(storage: Storage | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(TORCH_KEY) === 'on'
  } catch {
    return false
  }
}

export function rememberTorch(on: boolean, storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(TORCH_KEY, on ? 'on' : 'off')
  } catch {
    // Not remembered: the torch starts off next time.
  }
}
