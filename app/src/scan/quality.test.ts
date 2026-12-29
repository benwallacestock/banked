import { describe, expect, it } from 'vitest'
import { DARK, HINT_MS, PictureWatch, pictureQuality, SMEARED } from './quality'

// A w by h picture of vertical stripes `period` pixels wide, smeared
// sideways over `smear` pixels, at a given brightness.
function stripes(w: number, h: number, period: number, smear: number, level: number): Uint8ClampedArray {
  const row: number[] = Array.from({ length: w }, (_, x) => (Math.floor(x / period) % 2 ? 1 : 0))
  const smeared = row.map((_, x) => {
    const from = Math.max(0, x - smear)
    const part = row.slice(from, x + 1)
    return part.reduce((a, b) => a + b, 0) / part.length
  })
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = 30 + smeared[x]! * level
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  return data
}

describe('the picture measure', () => {
  it('scores a smeared picture lower whatever its brightness', () => {
    const sharp = pictureQuality(stripes(160, 96, 16, 0, 160), 160, 96)
    const dark = pictureQuality(stripes(160, 96, 16, 0, 40), 160, 96)
    const smeared = pictureQuality(stripes(160, 96, 16, 24, 160), 160, 96)
    expect(sharp.sharpness).toBeGreaterThan(SMEARED)
    expect(dark.sharpness).toBeCloseTo(sharp.sharpness, 5)
    expect(smeared.sharpness).toBeLessThan(sharp.sharpness / 2)
    expect(dark.brightness).toBeLessThan(DARK)
    expect(sharp.brightness).toBeGreaterThan(DARK)
  })

  it('gives a flat picture no sharpness', () => {
    expect(pictureQuality(new Uint8ClampedArray(64 * 64 * 4).fill(90), 64, 64)).toEqual({
      brightness: 90,
      sharpness: 0,
    })
  })
})

describe('watching the pictures', () => {
  const sharp = { brightness: 98, sharpness: 1.2 }
  const smear = { brightness: 46, sharpness: 0.3 }
  const soft = { brightness: 46, sharpness: 0.5 }

  it('leaves out a smear that comes just after a sharp frame, never a sharp one', () => {
    const watch = new PictureWatch()
    expect(watch.note(sharp, 0).skip).toBe(false)
    expect(watch.note(smear, 200).skip).toBe(true)
    expect(watch.note(sharp, 400).skip).toBe(false)
    // A second on, the sharp frames are forgotten.
    expect(watch.note(smear, 1500).skip).toBe(false)
  })

  it('reads steady soft frames, as a dim room gives, rather than skipping them all', () => {
    const watch = new PictureWatch()
    const skips = [0, 200, 400, 600, 800].map((t) => watch.note(soft, t).skip)
    expect(skips).toEqual([false, false, false, false, false])
  })

  it('says the picture is too dark once it has stayed smeared and dark, and lets go when sharp', () => {
    const watch = new PictureWatch()
    // Three frames, at the 3 a second YOLOX-Tiny reads on the phone.
    const hints = [0, 333, 667].map((t) => watch.note(soft, t).hint)
    expect(hints).toEqual([null, null, 'dark'])
    expect(watch.note({ ...soft, brightness: 100 }, 1000).hint).toBe('dark')
    for (let t = 1200; t < 1200 + HINT_MS; t += 200) watch.note(sharp, t)
    expect(watch.note(sharp, 1200 + HINT_MS).hint).toBe(null)
  })

  it('says only blurred in a bright room', () => {
    const watch = new PictureWatch()
    let hint = null
    for (let t = 0; t <= 800; t += 200) hint = watch.note({ brightness: 100, sharpness: 0.3 }, t).hint
    expect(hint).toBe('smeared')
  })
})
