// How dark and how smeared the picture is, measured on the region the model
// reads (the detector worker, on the pixels it already has), and what the
// scan makes of it: a smeared frame is left out of the reading when sharper
// ones came just before it, and a picture that stays smeared says so on the
// status chip instead of flickering.
//
// From the captures (training's lowlight check, 19 December):
// - Smear, not darkness, is what stops the model reading. Darkening 44
//   labelled frames of 18 December to 19 December's level cost tiny-v1 3
//   hands (43 to 40); twice the noise 4 more; a smear of 8 px at 640 wide
//   took it to 32, 12 px to 26, 20 px to 10, as bright or dark. So a short
//   exposure (dark, noisy, sharp) reads better than a long bright smeared one.
// - sharpness: the Laplacian's variance against the picture's own variance,
//   on a copy BLOCK times smaller (which averages the sensor noise away, so
//   a dark noisy frame does not pass for a sharp one). 18 December's lock
//   frames: 0.70 at the 5th percentile, median 1.2; 19 December's: median
//   0.53 (like a smear of 8 to 12 px); its samples down to 0.1.
// - brightness: the mean grey, 0 to 255. 18 December 89 or more (10th
//   percentile); 19 December 51 or less (90th).

export interface PictureQuality {
  brightness: number
  sharpness: number
}

export const BLOCK = 4
// Below these a frame counts as smeared, or dark.
export const SMEARED = 0.6
export const DARK = 65
// A frame smeared below SKIP_BELOW (a smear of about 20 px at 640 wide) is
// left out when the sharpest frame of the last GATE_MS was GATE_RATIO times
// sharper: the hand is built from the still moments.
export const SKIP_BELOW = 0.35
export const GATE_MS = 1000
export const GATE_RATIO = 1.5
// The chip says the picture is smeared (or too dark) once at least
// HINT_SHARE of the frames over the last HINT_MS were smeared, and at least
// HINT_FRAMES of them: 3, since YOLOX-Tiny reads only 2.5 to 4.4 frames a
// second on the phone (19 December), 2 a second when the pace idles.
export const HINT_MS = 1500
export const HINT_SHARE = 0.7
export const HINT_FRAMES = 3

export type PictureHint = 'dark' | 'smeared' | null

// The picture's brightness and sharpness, from RGBA pixels w by h.
export function pictureQuality(data: Uint8ClampedArray, w: number, h: number): PictureQuality {
  const bw = Math.floor(w / BLOCK)
  const bh = Math.floor(h / BLOCK)
  const small = new Float64Array(bw * bh)
  let total = 0
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / BLOCK) * bw
    const inBlock = y < bh * BLOCK
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const g = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!
      total += g
      if (inBlock && x < bw * BLOCK) small[row + Math.floor(x / BLOCK)]! += g
    }
  }
  const n = BLOCK * BLOCK
  let mean = 0
  for (let i = 0; i < small.length; i++) {
    small[i]! /= n
    mean += small[i]!
  }
  mean /= small.length || 1
  let variance = 0
  for (const v of small) variance += (v - mean) ** 2
  variance /= small.length || 1
  // The Laplacian's variance over the inner blocks.
  let sum = 0
  let sum2 = 0
  let count = 0
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const i = y * bw + x
      const lap = 4 * small[i]! - small[i - bw]! - small[i + bw]! - small[i - 1]! - small[i + 1]!
      sum += lap
      sum2 += lap * lap
      count++
    }
  }
  const lapVariance = count ? sum2 / count - (sum / count) ** 2 : 0
  return {
    brightness: w * h ? total / (w * h) : 0,
    sharpness: variance > 1 ? lapVariance / variance : 0,
  }
}

// Watches the pictures as they come: whether each is worth reading, and
// whether the chip should say why nothing reads.
export class PictureWatch {
  private recent: { at: number; q: PictureQuality }[] = []

  note(q: PictureQuality, now: number): { skip: boolean; hint: PictureHint } {
    const keep = Math.max(GATE_MS, HINT_MS)
    this.recent = this.recent.filter((r) => now - r.at < keep)
    const sharpest = Math.max(0, ...this.recent.filter((r) => now - r.at < GATE_MS).map((r) => r.q.sharpness))
    this.recent.push({ at: now, q })
    const skip = q.sharpness < SKIP_BELOW && sharpest > q.sharpness * GATE_RATIO
    const window = this.recent.filter((r) => now - r.at < HINT_MS)
    const smeared = window.filter((r) => r.q.sharpness < SMEARED)
    let hint: PictureHint = null
    if (window.length >= HINT_FRAMES && smeared.length >= HINT_SHARE * window.length) {
      const brightness = window.map((r) => r.q.brightness).sort((a, b) => a - b)
      hint = brightness[Math.floor(brightness.length / 2)]! < DARK ? 'dark' : 'smeared'
    }
    return { skip, hint }
  }

  reset() {
    this.recent = []
  }
}
