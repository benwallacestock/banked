import { describe, expect, it, vi } from 'vitest'
import {
  type CameraTrack,
  ENTER_MS,
  ExposureControl,
  MIN_DWELL_MS,
  REST_MS,
  SETTLE_MS,
  VERIFY_FRAMES,
} from './exposure'
import type { PictureQuality } from './quality'

const BASE = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
const dimSmeared: PictureQuality = { brightness: 50, sharpness: 0.45 }
const bright: PictureQuality = { brightness: 110, sharpness: 1.1 }

// A camera like the user's phone in Firefox: frame rates 0 to 60, no
// exposure modes. `sixty` says at what size it gives 60 a second.
function phone({ sixty = 'full' as 'full' | 'hd' | 'vga' | 'never' } = {}) {
  let settings: MediaTrackSettings = { width: 1920, height: 1080, frameRate: 30 }
  const apply = vi.fn(async (c: MediaTrackConstraints) => {
    const rate = (c.frameRate as ConstrainULongRange | undefined)?.min ?? 30
    const wantsHd = (c.width as ConstrainULongRange | undefined)?.ideal === 1280
    if (rate <= 30) settings = { width: 1920, height: 1080, frameRate: 30 }
    else if (sixty === 'never') throw new Error('OverconstrainedError')
    else if (sixty === 'full') settings = { width: 1920, height: 1080, frameRate: rate }
    else if (sixty === 'hd')
      settings = wantsHd ? { width: 1280, height: 720, frameRate: rate } : { width: 1920, height: 1080, frameRate: 30 }
    else settings = { width: 640, height: 480, frameRate: rate }
  })
  const track: CameraTrack = {
    getCapabilities: () => ({ frameRate: { min: 0, max: 60 } }),
    getSettings: () => settings,
    applyConstraints: apply,
  }
  return { track, apply, settings: () => settings }
}

// Feeds frames 250 ms apart from `start`; returns the time after the last.
async function feed(control: ExposureControl, frames: PictureQuality[], start: number) {
  let now = start
  for (const q of frames) {
    await control.note(q, now)
    now += 250
  }
  return now
}

const times = (q: PictureQuality, n: number) => Array<PictureQuality>(n).fill(q)

describe('the dim-room fast mode', () => {
  it('asks for 60 a second once the picture stays dim and smeared, with the stream’s own constraints', async () => {
    const { track, apply, settings } = phone()
    const control = new ExposureControl(track, BASE)
    await feed(control, times(dimSmeared, 3), MIN_DWELL_MS)
    expect(apply).toHaveBeenCalledWith({ ...BASE, frameRate: { min: 60, ideal: 60 } })
    expect(settings().frameRate).toBe(60)
    expect(control.state()).toMatchObject({ mode: 'fast', method: 'frameRate', reason: 'dim and smeared' })
  })

  it('leaves a bright picture alone, and a dim sharp one', async () => {
    const { track, apply } = phone()
    const control = new ExposureControl(track, BASE)
    await feed(control, times(bright, 12), MIN_DWELL_MS)
    await feed(control, times({ brightness: 50, sharpness: 1.0 }, 12), MIN_DWELL_MS + 4000)
    expect(apply).not.toHaveBeenCalled()
  })

  it('steps down to 1280x720 where that is what 60 takes, never to the 640x480 collapse', async () => {
    const hd = phone({ sixty: 'hd' })
    const ok = new ExposureControl(hd.track, BASE)
    await feed(ok, times(dimSmeared, 3), MIN_DWELL_MS)
    expect(ok.state()).toMatchObject({ mode: 'fast', granted: { width: 1280, height: 720, frameRate: 60 } })

    const vga = phone({ sixty: 'vga' })
    const refused = new ExposureControl(vga.track, BASE)
    await feed(refused, times(dimSmeared, 3), MIN_DWELL_MS)
    expect(refused.state()).toMatchObject({ mode: 'normal', reason: 'the camera gave no fast mode' })
    // Back to the stream's own size and rate.
    expect(vga.settings()).toEqual({ width: 1920, height: 1080, frameRate: 30 })
  })

  it('goes back, and rests, when fast frames are no sharper', async () => {
    const { track, settings } = phone()
    const control = new ExposureControl(track, BASE)
    let now = await feed(control, times(dimSmeared, 3), MIN_DWELL_MS)
    // Frames in the settling time do not count; then VERIFY_FRAMES as smeared as before.
    now = await feed(
      control,
      times({ brightness: 30, sharpness: 0.3 }, Math.ceil(SETTLE_MS / 250) + VERIFY_FRAMES),
      now,
    )
    expect(control.state()).toMatchObject({ mode: 'normal', reason: 'no sharper in fast mode', sharpnessBefore: 0.45 })
    expect(settings().frameRate).toBe(30)
    // Resting: not tried again for REST_MS, however dim.
    const calls = control.state().switches
    await feed(control, times(dimSmeared, 20), now + MIN_DWELL_MS)
    expect(control.state().switches).toBe(calls)
    await feed(control, times(dimSmeared, 10), now + REST_MS + 1000)
    expect(control.state().mode).toBe('fast')
  })

  it('keeps fast mode when frames are sharper, and records sharpness either side', async () => {
    const { track } = phone()
    const control = new ExposureControl(track, BASE)
    const now = await feed(control, times(dimSmeared, 3), MIN_DWELL_MS)
    await feed(control, times({ brightness: 32, sharpness: 0.8 }, Math.ceil(SETTLE_MS / 250) + VERIFY_FRAMES), now)
    expect(control.state()).toMatchObject({ mode: 'fast', sharpnessBefore: 0.45, sharpnessAfter: 0.8 })
  })

  it('goes back to normal when the picture is bright again, but not sooner than MIN_DWELL_MS', async () => {
    const { track } = phone()
    const control = new ExposureControl(track, BASE)
    let now = await feed(control, times(dimSmeared, 3), MIN_DWELL_MS)
    now = await feed(control, times({ brightness: 100, sharpness: 0.9 }, 20), now)
    expect(control.state().mode).toBe('fast')
    await feed(control, times({ brightness: 100, sharpness: 0.9 }, 20), now + MIN_DWELL_MS)
    expect(control.state()).toMatchObject({ mode: 'normal', reason: 'bright again' })
  })

  it('switches at most every MIN_DWELL_MS however the light flickers', async () => {
    const { track } = phone()
    const control = new ExposureControl(track, BASE)
    let now = MIN_DWELL_MS
    for (let i = 0; i < 60; i++) now = await feed(control, times(i % 2 ? bright : dimSmeared, 12), now)
    // About 3 minutes of flicker.
    expect(now - MIN_DWELL_MS).toBeGreaterThan(170_000)
    expect(control.state().switches).toBeLessThanOrEqual(Math.ceil((now - MIN_DWELL_MS) / MIN_DWELL_MS) + 1)
  })

  it('caps the exposure time where the camera offers manual exposure (Chrome), and backs off a black frame', async () => {
    let settings: MediaTrackSettings & { exposureMode?: string; exposureTime?: number } = {
      width: 1920,
      height: 1080,
      frameRate: 30,
      exposureMode: 'continuous',
    }
    const apply = vi.fn(async (c: MediaTrackConstraints) => {
      const set = (c.advanced?.[0] ?? {}) as { exposureMode?: string; exposureTime?: number }
      settings = { ...settings, exposureMode: set.exposureMode ?? 'continuous', exposureTime: set.exposureTime }
    })
    const track: CameraTrack = {
      getCapabilities: () => ({
        frameRate: { min: 1, max: 30 },
        exposureMode: ['continuous', 'manual'],
        exposureTime: { min: 1, max: 5000 },
      }),
      getSettings: () => settings,
      applyConstraints: apply,
    }
    const control = new ExposureControl(track, BASE)
    const now = await feed(control, times(dimSmeared, 3), MIN_DWELL_MS)
    expect(apply).toHaveBeenCalledWith({ ...BASE, advanced: [{ exposureMode: 'manual', exposureTime: 100 }] })
    expect(control.state()).toMatchObject({ mode: 'fast', method: 'exposureTime' })
    // Nearly black: back to automatic exposure.
    await feed(control, times({ brightness: 8, sharpness: 0.9 }, Math.ceil(SETTLE_MS / 250) + VERIFY_FRAMES), now)
    expect(control.state()).toMatchObject({ mode: 'normal', reason: 'too dark in fast mode' })
    expect(settings.exposureMode).toBe('continuous')
  })

  it('holds fast or normal when the phone build asks (?exposure=)', async () => {
    const held = phone()
    const fast = new ExposureControl(held.track, BASE, 'fast')
    await fast.note(bright, 0)
    expect(fast.state()).toMatchObject({ mode: 'fast', reason: 'held fast' })
    // Not given up for being no sharper: only a black frame ends it.
    await feed(fast, times(bright, 12), 250)
    expect(fast.state().mode).toBe('fast')

    const off = phone()
    const normal = new ExposureControl(off.track, BASE, 'normal')
    await feed(normal, times(dimSmeared, 12), MIN_DWELL_MS)
    expect(off.apply).not.toHaveBeenCalled()
  })

  it('needs ENTER_MS of evidence, not one dark smeared frame', async () => {
    const { track, apply } = phone()
    const control = new ExposureControl(track, BASE)
    await control.note(dimSmeared, MIN_DWELL_MS)
    await control.note(bright, MIN_DWELL_MS + 250)
    await control.note(dimSmeared, MIN_DWELL_MS + ENTER_MS)
    expect(apply).not.toHaveBeenCalled()
  })
})
