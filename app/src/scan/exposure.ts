// A shorter exposure when a dim room smears the picture (quality.ts).
//
// On 19 December, with the camera back at 1920x1080 (build bc4a226), the
// lock frames' sharpness was still 0.54 at the median, as in the first dim
// session: the camera already ran at 30 a second, so the frame-rate floor of
// 24 (torch.ts) changed nothing, and a 33 ms exposure is what smears. Dark
// and sharp reads better than bright and smeared (quality.ts), so in a dim,
// smeared picture this asks the camera for a fast mode:
//
// - where the track offers a manual exposure time (Chrome on Android), the
//   time capped at about 1/100 s;
// - otherwise a frame rate of 60 (or 48) a second, so no frame can be exposed
//   longer than about 16 ms. Firefox on the user's phone offers only this
//   (frameRate 0 to 60, no exposure modes). Many cameras give 60 only at
//   1280x720, so that step down is allowed: the model reads 640x384 of a
//   region about 0.94 of the frame's long side, which 1280x720 still covers
//   with room; the 640x480 collapse of build c9c1b7d never is.
//
// Each switch is checked: the settings read back must show what was asked,
// the frame no smaller than MIN_SIDE, and over the next reads the picture as
// sharp as before or sharper and not black; otherwise the camera goes back
// and fast mode rests for a while. It goes back to normal once the picture
// is bright again (fast frames are darker, so a bright fast frame means
// light to spare), with at most a switch every MIN_DWELL_MS.

import { DARK, type PictureQuality, SMEARED } from './quality'
import { FRAME_RATE_FLOOR } from './torch'

export type ExposureChoice = 'auto' | 'fast' | 'normal'
export type ExposureMode = 'normal' | 'fast'

// Enter fast mode: over ENTER_MS, at least ENTER_FRAMES frames, ENTER_SHARE
// of them smeared, and the median brightness below DIM.
export const ENTER_MS = 2000
export const ENTER_FRAMES = 3
export const ENTER_SHARE = 0.7
export const DIM = DARK + 15
// Leave it: the median brightness at least BRIGHT over LEAVE_MS.
export const LEAVE_MS = 3000
export const BRIGHT = 90
// No switch sooner than this after the last (at most two a minute).
export const MIN_DWELL_MS = 30_000
// A fast mode that failed rests this long before it is tried again.
export const REST_MS = 120_000
// After a switch: frames read in the first SETTLE_MS are ignored, then
// VERIFY_FRAMES decide; the fast mode stays if their median sharpness is at
// least KEEP_RATIO of the median before, and their brightness above BLACK.
export const SETTLE_MS = 600
export const VERIFY_FRAMES = 5
export const KEEP_RATIO = 0.95
export const BLACK = 18
// The frame's short side may not fall below this (1280x720).
export const MIN_SIDE = 720
// Fast frame rates tried, and the most a manual exposure may last (100 us
// units, as the Image Capture spec counts it: 100 is 10 ms).
export const FAST_RATES = [60, 48]
export const MAX_EXPOSURE = 100

type Settings = MediaTrackSettings & { exposureMode?: string; exposureTime?: number }
type Range = { min?: number; max?: number }
type Capabilities = MediaTrackCapabilities & { exposureMode?: string[]; exposureTime?: Range }

// The track as this needs it, so tests can stand one in.
export interface CameraTrack {
  getCapabilities?: () => Capabilities
  getSettings: () => Settings
  applyConstraints: (constraints: MediaTrackConstraints) => Promise<void>
}

// What each capture records of it: what was asked and granted, and the
// sharpness either side of the last switch.
export interface ExposureState {
  choice: ExposureChoice
  mode: ExposureMode
  method: 'exposureTime' | 'frameRate' | null
  requested: MediaTrackConstraints | null
  granted: { frameRate?: number; width?: number; height?: number; exposureMode?: string; exposureTime?: number } | null
  sharpnessBefore: number | null
  sharpnessAfter: number | null
  // Why the last switch, or refusal, happened.
  reason: string
  switches: number
}

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0
}

function granted(s: Settings): ExposureState['granted'] {
  return {
    frameRate: s.frameRate,
    width: s.width,
    height: s.height,
    exposureMode: s.exposureMode,
    exposureTime: s.exposureTime,
  }
}

export class ExposureControl {
  private recent: { at: number; q: PictureQuality }[] = []
  private busy = false
  private since = Number.NEGATIVE_INFINITY
  private restUntil = Number.NEGATIVE_INFINITY
  // After a switch to fast: when it was applied, the frames since.
  private verifying: { at: number; frames: PictureQuality[] } | null = null
  private current: ExposureState

  constructor(
    private track: CameraTrack,
    // The stream's own constraints: applyConstraints replaces them all.
    private base: MediaTrackConstraints,
    choice: ExposureChoice = 'auto',
  ) {
    this.current = {
      choice,
      mode: 'normal',
      method: null,
      requested: null,
      granted: null,
      sharpnessBefore: null,
      sharpnessAfter: null,
      reason: choice === 'normal' ? 'held normal' : 'start',
      switches: 0,
    }
  }

  state(): ExposureState {
    return { ...this.current }
  }

  // One frame's measures. Starts a switch when one is due; resolves when any
  // camera change it started has been applied (tests wait on it).
  async note(q: PictureQuality, now: number): Promise<void> {
    this.recent = this.recent.filter((r) => now - r.at < Math.max(ENTER_MS, LEAVE_MS))
    this.recent.push({ at: now, q })
    if (this.busy) return
    const { choice, mode } = this.current
    if (this.verifying) {
      if (now - this.verifying.at >= SETTLE_MS) this.verifying.frames.push(q)
      if (this.verifying.frames.length >= VERIFY_FRAMES) await this.verify(now)
      return
    }
    if (choice === 'normal') return
    if (mode === 'normal') {
      if (choice === 'fast' ? this.current.switches === 0 : this.dimAndSmeared(now)) await this.goFast(now)
    } else if (choice === 'auto' && now - this.since >= MIN_DWELL_MS && this.bright(now)) {
      await this.goNormal(now, 'bright again')
    }
  }

  private window(now: number, ms: number) {
    return this.recent.filter((r) => now - r.at < ms).map((r) => r.q)
  }

  private dimAndSmeared(now: number): boolean {
    if (now - this.since < MIN_DWELL_MS || now < this.restUntil) return false
    const frames = this.window(now, ENTER_MS)
    if (frames.length < ENTER_FRAMES) return false
    const smeared = frames.filter((f) => f.sharpness < SMEARED).length
    return smeared >= ENTER_SHARE * frames.length && median(frames.map((f) => f.brightness)) < DIM
  }

  private bright(now: number): boolean {
    const frames = this.window(now, LEAVE_MS)
    return frames.length >= ENTER_FRAMES && median(frames.map((f) => f.brightness)) >= BRIGHT
  }

  private caps(): Capabilities | null {
    try {
      return typeof this.track.getCapabilities === 'function' ? this.track.getCapabilities() : null
    } catch {
      return null
    }
  }

  // The settings read back are what fast mode needs.
  private took(method: 'exposureTime' | 'frameRate', s: Settings): boolean {
    const side = Math.min(s.width ?? 0, s.height ?? 0)
    if (side > 0 && side < MIN_SIDE) return false
    if (method === 'frameRate') return (s.frameRate ?? 0) >= Math.min(...FAST_RATES) - 3
    return s.exposureMode === 'manual' && (s.exposureTime ?? Number.POSITIVE_INFINITY) <= MAX_EXPOSURE * 1.05
  }

  // The fast constraints to try, best first.
  private plans(): { method: 'exposureTime' | 'frameRate'; constraints: MediaTrackConstraints }[] {
    const caps = this.caps()
    const plans: { method: 'exposureTime' | 'frameRate'; constraints: MediaTrackConstraints }[] = []
    const time = caps?.exposureTime
    if (caps?.exposureMode?.includes('manual') && time) {
      const t = Math.min(Math.max(MAX_EXPOSURE, time.min ?? 0), time.max ?? MAX_EXPOSURE)
      if (t <= MAX_EXPOSURE)
        plans.push({
          method: 'exposureTime',
          constraints: {
            ...this.base,
            advanced: [{ exposureMode: 'manual', exposureTime: t } as MediaTrackConstraintSet],
          },
        })
    }
    const top = caps?.frameRate?.max
    for (const rate of FAST_RATES) {
      if (top !== undefined && top < rate) continue
      const frameRate = { min: rate, ideal: rate }
      plans.push({ method: 'frameRate', constraints: { ...this.base, frameRate } })
      plans.push({
        method: 'frameRate',
        constraints: { ...this.base, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate },
      })
    }
    return plans
  }

  private async goFast(now: number) {
    this.busy = true
    const before = median(this.window(now, ENTER_MS).map((f) => f.sharpness))
    try {
      for (const plan of this.plans()) {
        try {
          await this.track.applyConstraints(plan.constraints)
        } catch {
          continue
        }
        const settings = this.track.getSettings()
        if (!this.took(plan.method, settings)) continue
        this.current = {
          ...this.current,
          mode: 'fast',
          method: plan.method,
          requested: plan.constraints,
          granted: granted(settings),
          sharpnessBefore: before,
          sharpnessAfter: null,
          reason: this.current.choice === 'fast' ? 'held fast' : 'dim and smeared',
          switches: this.current.switches + 1,
        }
        this.since = now
        this.verifying = { at: now, frames: [] }
        return
      }
      // Nothing took: back to the stream's own constraints, and rest.
      await this.restore()
      this.current = { ...this.current, reason: 'the camera gave no fast mode' }
      this.restUntil = now + REST_MS
    } finally {
      this.busy = false
    }
  }

  private async verify(now: number) {
    const frames = this.verifying!.frames
    this.verifying = null
    const after = median(frames.map((f) => f.sharpness))
    const light = median(frames.map((f) => f.brightness))
    this.current = { ...this.current, sharpnessAfter: after }
    const before = this.current.sharpnessBefore ?? 0
    if (light < BLACK) await this.goNormal(now, 'too dark in fast mode', true)
    else if (this.current.choice === 'auto' && after < before * KEEP_RATIO)
      await this.goNormal(now, 'no sharper in fast mode', true)
  }

  private async goNormal(now: number, reason: string, rest = false) {
    this.busy = true
    try {
      await this.restore()
      this.current = {
        ...this.current,
        mode: 'normal',
        granted: granted(this.track.getSettings()),
        reason,
        switches: this.current.switches + 1,
      }
      this.since = now
      if (rest) this.restUntil = now + REST_MS
    } finally {
      this.busy = false
    }
  }

  // The stream's own constraints, with the frame-rate floor, and the
  // exposure back to automatic where it was manual.
  private async restore() {
    const constraints: MediaTrackConstraints = { ...this.base, frameRate: { min: FRAME_RATE_FLOOR, ideal: 30 } }
    if (this.caps()?.exposureMode?.includes('continuous'))
      constraints.advanced = [{ exposureMode: 'continuous' } as MediaTrackConstraintSet]
    try {
      await this.track.applyConstraints(constraints)
    } catch {
      await this.track.applyConstraints(this.base).catch(() => undefined)
    }
  }
}
