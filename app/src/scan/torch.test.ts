import { describe, expect, it, vi } from 'vitest'
import { cameraInfo, FRAME_RATE_FLOOR, rememberTorch, setFrameRateFloor, setTorch, torchWanted } from './torch'

function track(caps: Record<string, unknown> | null, apply = vi.fn(async () => {})) {
  return {
    getCapabilities: caps ? () => caps : undefined,
    getSettings: () => ({ frameRate: 30, width: 1920, height: 1080 }),
    applyConstraints: apply,
  } as unknown as MediaStreamTrack
}

describe('the camera in a dim room', () => {
  it('says what the track offers, torch and all, from its capabilities', () => {
    const info = cameraInfo(
      track({ torch: true, exposureMode: ['continuous', 'manual'], frameRate: { min: 1, max: 30 } }),
      'set',
    )
    expect(info).toMatchObject({
      capabilities: true,
      torch: true,
      exposureModes: ['continuous', 'manual'],
      floor: 'set',
    })
    expect(info.frameRate).toEqual({ min: 1, max: 30 })
  })

  it('offers no torch where the track cannot say (as on Firefox)', () => {
    expect(cameraInfo(track(null), 'failed')).toMatchObject({ capabilities: false, torch: false, frameRate: null })
  })

  const BASE = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }

  it('asks for the frame-rate floor with the stream’s own constraints, and leaves a camera that cannot keep it alone', async () => {
    const apply = vi.fn(async () => {})
    expect(await setFrameRateFloor(track({ frameRate: { min: 1, max: 30 } }, apply), BASE)).toBe('set')
    expect(apply).toHaveBeenCalledWith({ ...BASE, frameRate: { min: FRAME_RATE_FLOOR, ideal: 30 } })
    expect(await setFrameRateFloor(track({ frameRate: { min: 1, max: 15 } }), BASE)).toBe('unsupported')
    const refuse = vi.fn(async () => {
      throw new Error('OverconstrainedError')
    })
    expect(await setFrameRateFloor(track(null, refuse), BASE)).toBe('failed')
  })

  it('goes back to the stream’s own constraints when the floor shrinks the picture (Firefox, 19 December)', async () => {
    let size = { width: 1920, height: 1080 }
    const apply = vi.fn(async (c: MediaTrackConstraints) => {
      size = c.frameRate ? { width: 640, height: 480 } : { width: 1920, height: 1080 }
    })
    const shrinking = {
      getCapabilities: () => ({ frameRate: { min: 0, max: 60 } }),
      getSettings: () => size,
      applyConstraints: apply,
    } as unknown as MediaStreamTrack
    expect(await setFrameRateFloor(shrinking, BASE)).toBe('dropped')
    expect(apply).toHaveBeenLastCalledWith(BASE)
    expect(size).toEqual({ width: 1920, height: 1080 })
  })

  it('lights the torch, and says when the camera refuses', async () => {
    const apply = vi.fn(async () => {})
    expect(await setTorch(track({ torch: true }, apply), true)).toBe(true)
    expect(apply).toHaveBeenCalledWith({ advanced: [{ torch: true }] })
    expect(
      await setTorch(
        track(
          null,
          vi.fn(async () => Promise.reject(new Error('no'))),
        ),
        true,
      ),
    ).toBe(false)
  })

  it('remembers the torch on the device, and starts off where storage refuses', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage
    expect(torchWanted(storage)).toBe(false)
    rememberTorch(true, storage)
    expect(torchWanted(storage)).toBe(true)
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    expect(torchWanted(broken as unknown as Storage)).toBe(false)
    expect(() => rememberTorch(true, broken as unknown as Storage)).not.toThrow()
  })
})
