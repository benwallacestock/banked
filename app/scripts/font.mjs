// Reads glyph outlines from a fontsource WOFF (zlib tables, TrueType
// outlines), for the outlined wordmark (scripts/outline-wordmark.mjs) and the
// social preview's tagline (scripts/make-icons.mjs), so no graphic needs a
// font to draw.
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

export function fontsource(family, weight) {
  return new URL(`../node_modules/@fontsource/${family}/files/${family}-latin-${weight}-normal.woff`, import.meta.url)
}

function tables(woff) {
  const count = woff.readUInt16BE(12)
  const out = {}
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20
    const tag = woff.toString('ascii', at, at + 4)
    const offset = woff.readUInt32BE(at + 4)
    const compLength = woff.readUInt32BE(at + 8)
    const origLength = woff.readUInt32BE(at + 12)
    const raw = woff.subarray(offset, offset + compLength)
    out[tag] = compLength < origLength ? inflateSync(raw) : Buffer.from(raw)
  }
  return out
}

// Unicode to glyph index, from the format 4 subtable.
function glyphIndex(cmap, code) {
  const n = cmap.readUInt16BE(2)
  for (let i = 0; i < n; i++) {
    const offset = cmap.readUInt32BE(4 + i * 8 + 4)
    if (cmap.readUInt16BE(offset) !== 4) continue
    const segs = cmap.readUInt16BE(offset + 6) / 2
    const ends = offset + 14
    const starts = ends + segs * 2 + 2
    const deltas = starts + segs * 2
    const ranges = deltas + segs * 2
    for (let s = 0; s < segs; s++) {
      const end = cmap.readUInt16BE(ends + s * 2)
      const start = cmap.readUInt16BE(starts + s * 2)
      if (code < start || code > end) continue
      const delta = cmap.readInt16BE(deltas + s * 2)
      const range = cmap.readUInt16BE(ranges + s * 2)
      if (range === 0) return (code + delta) & 0xffff
      const g = cmap.readUInt16BE(ranges + s * 2 + range + (code - start) * 2)
      return g === 0 ? 0 : (g + delta) & 0xffff
    }
  }
  throw new Error(`no glyph for ${String.fromCharCode(code)}`)
}

// A glyph's contours as lists of { x, y, on } points; none for an empty
// glyph (a space). A composite glyph (Inter's i, say) is its parts, each
// moved and scaled into place.
function contours(t, index) {
  const long = t.head.readInt16BE(50) === 1
  const locate = (i) => (long ? t.loca.readUInt32BE(i * 4) : t.loca.readUInt16BE(i * 2) * 2)
  const at = locate(index)
  if (locate(index + 1) === at) return []
  const g = t.glyf.subarray(at)
  const n = g.readInt16BE(0)
  if (n < 0) return composite(t, g)
  const ends = Array.from({ length: n }, (_, i) => g.readUInt16BE(10 + i * 2))
  const points = ends[n - 1] + 1
  let p = 10 + n * 2
  p += 2 + g.readUInt16BE(p)
  const flags = []
  while (flags.length < points) {
    const f = g[p++]
    flags.push(f)
    if (f & 8) for (let r = g[p++]; r > 0; r--) flags.push(f)
  }
  const coords = (short, same) => {
    let v = 0
    return flags.map((f) => {
      if (f & short) v += f & same ? g[p++] : -g[p++]
      else if (!(f & same)) {
        v += g.readInt16BE(p)
        p += 2
      }
      return v
    })
  }
  const xs = coords(2, 16)
  const ys = coords(4, 32)
  let start = 0
  return ends.map((end) => {
    const c = []
    for (let i = start; i <= end; i++) c.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 })
    start = end + 1
    return c
  })
}

function composite(t, g) {
  const out = []
  let p = 10
  let flags
  do {
    flags = g.readUInt16BE(p)
    const part = g.readUInt16BE(p + 2)
    p += 4
    if (!(flags & 2)) throw new Error('composite glyphs placed by point are not supported')
    let dx
    let dy
    if (flags & 1) {
      dx = g.readInt16BE(p)
      dy = g.readInt16BE(p + 2)
      p += 4
    } else {
      dx = g.readInt8(p)
      dy = g.readInt8(p + 1)
      p += 2
    }
    const f2dot14 = () => {
      const v = g.readInt16BE(p) / 16384
      p += 2
      return v
    }
    let [a, b, c, d] = [1, 0, 0, 1]
    if (flags & 8) a = d = f2dot14()
    else if (flags & 0x40) [a, d] = [f2dot14(), f2dot14()]
    else if (flags & 0x80) [a, b, c, d] = [f2dot14(), f2dot14(), f2dot14(), f2dot14()]
    for (const contour of contours(t, part)) {
      out.push(contour.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })))
    }
  } while (flags & 0x20)
  return out
}

// One contour as SVG path commands, y flipped so the baseline is y 0.
function contourPath(c, dx) {
  const pt = (q) => `${round(q.x + dx)} ${round(-q.y)}`
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true })
  const startAt = c.findIndex((q) => q.on)
  const ring = startAt >= 0 ? [...c.slice(startAt), ...c.slice(0, startAt)] : [mid(c[0], c[1]), ...c.slice(1), c[0]]
  let d = `M${pt(ring[0])}`
  for (let i = 1; i <= ring.length; i++) {
    const q = ring[i % ring.length]
    if (q.on) {
      d += `L${pt(q)}`
      continue
    }
    const next = ring[(i + 1) % ring.length]
    const end = next.on ? next : mid(q, next)
    d += `Q${pt(q)} ${pt(end)}`
    if (next.on) i++
  }
  return `${d}Z`
}

export const round = (v) => Math.round(v * 10) / 10

// The font's metrics, and a word set as outlines: each letter's path at its
// x, in font units, with `space(pair)` added between letters (tracking and
// any pair adjustment).
export function loadFont(url) {
  const t = tables(readFileSync(url))
  const metrics = t.hhea.readUInt16BE(34)
  const advance = (i) => t.hmtx.readUInt16BE(Math.min(i, metrics - 1) * 4)
  return {
    unitsPerEm: t.head.readUInt16BE(18),
    capHeight: t['OS/2'].readInt16BE(88),
    xHeight: t['OS/2'].readInt16BE(86),
    set(word, space = () => 0) {
      let x = 0
      const letters = []
      for (const [i, ch] of [...word].entries()) {
        const index = glyphIndex(t.cmap, ch.charCodeAt(0))
        const d = contours(t, index)
          .map((c) => contourPath(c, x))
          .join('')
        letters.push({ char: ch, x: round(x), advance: advance(index), d })
        x += advance(index) + (i < word.length - 1 ? space(word.slice(i, i + 2)) : 0)
      }
      return { letters, width: round(x) }
    },
  }
}
