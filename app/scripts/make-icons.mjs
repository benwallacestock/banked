// Draws the Banked mark (src/brand/mark.ts) into public/: the favicons, the
// app icons (any and maskable), the Apple touch icon, and the brand SVGs in
// public/brand; and into docs/brand the README's lockups and the repository's
// social preview. The PNGs are rasterised here from the same geometry, with a
// small signed-distance renderer for the mark and a scanline one for the
// outlined letters, so nothing is drawn by hand and no font is needed. Run
// with `pnpm icons`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { BRAND, COLOURS, inset, MARK, MARK_16, MARK_32, MARK_PLAIN } from '../src/brand/mark.ts'
import { displayLayout, lockupLayout, lockupSvg, markSvg } from '../src/brand/svg.ts'
import { WORDMARK } from '../src/brand/wordmark.ts'
import { fontsource, loadFont } from './font.mjs'

const hex = (h) => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16))

// Signed distance to a card (a rectangle with its own radius at each corner).
function sdCard(c, x, y) {
  const cx = c.x + c.w / 2
  const cy = c.y + c.h / 2
  const px = x - cx
  const py = y - cy
  const [tl, tr, br, bl] = c.r
  const r = px > 0 ? (py > 0 ? br : tr) : py > 0 ? bl : tl
  const qx = Math.abs(px) - c.w / 2 + r
  const qy = Math.abs(py) - c.h / 2 + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// The colour at a point of the mark's grid, painted as src/brand/svg.ts
// paints it: the green card and its frame, then the gap stroke round the
// off-white card (on its outline and its counter's), the card, its frame.
function markColour(g, colours, x, y, below) {
  let colour = below
  const frameAt = (card) => g.frame && Math.abs(sdCard(inset(card, g.frame.inset), x, y)) <= g.frame.width / 2
  const { lower, upper } = g
  if (sdCard(lower.card, x, y) <= 0 && sdCard(lower.counter, x, y) > 0) colour = colours.accent
  if (sdCard(lower.card, x, y) <= 0 && frameAt(lower.card)) colour = colours.cut
  const onCard = sdCard(upper.card, x, y)
  const onCounter = sdCard(upper.counter, x, y)
  if (Math.abs(onCard) <= g.gap / 2 || Math.abs(onCounter) <= g.gap / 2) colour = colours.cut
  if (onCard <= 0 && onCounter > 0) colour = colours.fg
  if (onCard <= 0 && frameAt(upper.card)) colour = colours.cut
  return colour
}

// A square icon: the mark on a tile of the background colour, scaled about
// the centre; `radius` rounds the tile (transparent outside), 0 fills it.
function draw(size, g, { scale = 1, radius = 0 } = {}) {
  const colours = Object.fromEntries(Object.entries(COLOURS.full).map(([k, v]) => [k, hex(v)]))
  const bg = hex(BRAND.bg)
  const tile = { x: 0, y: 0, w: g.grid, h: g.grid, r: [radius, radius, radius, radius] }
  const n = size <= 32 ? 6 : 4
  const pixels = Buffer.alloc(size * size * 4)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0
      let gr = 0
      let b = 0
      let covered = 0
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const u = ((px + (sx + 0.5) / n) / size) * g.grid
          const v = ((py + (sy + 0.5) / n) / size) * g.grid
          if (radius && sdCard(tile, u, v) > 0) continue
          const half = g.grid / 2
          const c = markColour(g, colours, half + (u - half) / scale, half + (v - half) / scale, bg)
          r += c[0]
          gr += c[1]
          b += c[2]
          covered++
        }
      }
      const i = (py * size + px) * 4
      pixels[i] = covered ? r / covered : 0
      pixels[i + 1] = covered ? gr / covered : 0
      pixels[i + 2] = covered ? b / covered : 0
      pixels[i + 3] = (255 * covered) / (n * n)
    }
  }
  return png(size, size, pixels)
}

function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w, 0)
  header.writeUInt32BE(h, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

function crc32(buf) {
  let c = ~0
  for (const byte of buf) {
    c ^= byte
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  return ~c >>> 0
}

// A path of M, L, Q and Z (the outlined letters) as polygons, each curve
// flattened to short lines; `at` maps a point into pixels.
function polygons(d, at) {
  const tokens = d.match(/[MLQZ]|-?\d+(?:\.\d+)?/g) ?? []
  const polys = []
  let poly = []
  let last
  for (let i = 0; i < tokens.length; ) {
    const op = tokens[i++]
    const num = () => Number(tokens[i++])
    if (op === 'Z') {
      polys.push(poly)
      poly = []
    } else if (op === 'Q') {
      const c = [num(), num()]
      const e = [num(), num()]
      for (let k = 1; k <= 8; k++) {
        const t = k / 8
        const u = 1 - t
        poly.push(
          at(u * u * last[0] + 2 * u * t * c[0] + t * t * e[0], u * u * last[1] + 2 * u * t * c[1] + t * t * e[1]),
        )
      }
      last = e
    } else {
      last = [num(), num()]
      poly.push(at(...last))
    }
  }
  return polys
}

// How much of each pixel the polygons cover (0 to 1), filled nonzero: 16
// rows of samples a pixel, each row's spans measured exactly.
function coverage(w, h, polys) {
  const ROWS = 16
  const cover = new Float32Array(w * h)
  const edges = []
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i]
      const [bx, by] = poly[(i + 1) % poly.length]
      if (ay === by) continue
      edges.push(ay < by ? { x: ax, y: ay, x2: bx, y2: by, dir: 1 } : { x: bx, y: by, x2: ax, y2: ay, dir: -1 })
    }
  }
  const top = Math.max(0, Math.floor(Math.min(...edges.map((e) => e.y)) * ROWS))
  const bottom = Math.min(h * ROWS, Math.ceil(Math.max(...edges.map((e) => e.y2)) * ROWS))
  for (let sy = top; sy < bottom; sy++) {
    const y = (sy + 0.5) / ROWS
    const row = Math.floor(y) * w
    const xs = edges
      .filter((e) => y >= e.y && y < e.y2)
      .map((e) => [e.x + ((y - e.y) * (e.x2 - e.x)) / (e.y2 - e.y), e.dir])
      .sort((a, b) => a[0] - b[0])
    let winding = 0
    let from = 0
    for (const [x, dir] of xs) {
      if (winding === 0) from = x
      winding += dir
      if (winding !== 0) continue
      for (let px = Math.max(0, Math.floor(from)); px < Math.min(w, Math.ceil(x)); px++) {
        cover[row + px] += (Math.min(x, px + 1) - Math.max(from, px)) / ROWS
      }
    }
  }
  return cover
}

// The repository's social preview: the display lockup (the mark as the B)
// with the tagline under it in the muted colour, centred on the background,
// well inside the 40px GitHub may crop and legible at half size. The
// tagline leaves out the game's name, which stays out of every graphic.
const PREVIEW_TAGLINE = 'An unofficial score keeper'
const MUTED = '#a9afab' // --color-muted

function socialPreview() {
  const W = 1280
  const H = 640
  const CAP = 150
  const GAP = 64
  const layout = displayLayout()
  const k = CAP / WORDMARK.capHeight
  const inter = loadFont(fontsource('inter', 500))
  const tag = inter.set(PREVIEW_TAGLINE)
  const k2 = 42 / inter.unitsPerEm
  const tagCap = inter.capHeight * k2
  const baseline = Math.round((H - (CAP + GAP + tagCap)) / 2 + CAP)
  const ox = (W - layout.box.w * k) / 2 - layout.box.x * k
  const tx = (W - tag.width * k2) / 2
  const tagBaseline = baseline + GAP + tagCap

  const [bg, fg, muted] = [BRAND.bg, BRAND.text, MUTED].map(hex)
  const pixels = Buffer.alloc(W * H * 4)
  for (let i = 0; i < W * H; i++) pixels.set([...bg, 255], i * 4)
  const blend = (i, colour, a) => {
    for (let c = 0; c < 3; c++) pixels[i * 4 + c] = pixels[i * 4 + c] * (1 - a) + colour[c] * a
  }

  // The mark, sampled 4 by 4 a pixel across its box.
  const colours = Object.fromEntries(Object.entries(COLOURS.full).map(([key, v]) => [key, hex(v)]))
  const { mark } = layout
  const toPx = (g) => [ox + (mark.x + g[0] * mark.scale) * k, baseline + (mark.y + g[1] * mark.scale) * k]
  const [x0, y0] = toPx([120, 80]).map(Math.floor)
  const [x1, y1] = toPx([392, 432]).map(Math.ceil)
  const n = 4
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      const sum = [0, 0, 0]
      for (let sy = 0; sy < n; sy++) {
        for (let sx = 0; sx < n; sx++) {
          const u = ((px + (sx + 0.5) / n - ox) / k - mark.x) / mark.scale
          const v = ((py + (sy + 0.5) / n - baseline) / k - mark.y) / mark.scale
          const c = markColour(MARK, colours, u, v, bg)
          for (let i = 0; i < 3; i++) sum[i] += c[i]
        }
      }
      pixels.set(
        sum.map((v) => v / (n * n)),
        (py * W + px) * 4,
      )
    }
  }

  const letters = layout.letters.flatMap((l) =>
    polygons(l.d, (x, y) => [ox + (x + layout.shift) * k, baseline + y * k]),
  )
  const tagline = tag.letters.flatMap((l) => polygons(l.d, (x, y) => [tx + x * k2, tagBaseline + y * k2]))
  for (const [polys, colour] of [
    [letters, fg],
    [tagline, muted],
  ]) {
    const cover = coverage(W, H, polys)
    for (let i = 0; i < W * H; i++) if (cover[i] > 0) blend(i, colour, Math.min(1, cover[i]))
  }
  return png(W, H, pixels)
}

const out = new URL('../public/', import.meta.url)
const write = (name, data) => writeFileSync(new URL(name, out), data)

// Favicons: the pixel-snapped marks, on a rounded tile.
write('favicon.svg', `${markSvg(MARK_32, COLOURS.full, { fill: BRAND.bg, radius: 6 })}\n`)
write('favicon-32.png', draw(32, MARK_32, { radius: 6 }))
write('favicon-16.png', draw(16, MARK_16, { radius: 3 }))
// Any-purpose app icons: a rounded tile, the mark a little larger. 192 is
// small enough to drop the frame.
write('icon-192.png', draw(192, MARK_PLAIN, { scale: 1.15, radius: 112 }))
write('icon-512.png', draw(512, MARK, { scale: 1.15, radius: 112 }))
// Maskable: the square filled, the mark inside the safe zone as drawn. A
// launcher shows these at about 48 to 60dp, where the frame would only blur,
// so they use the plain mark; the framed one is for the splash and stores.
write('icon-maskable-192.png', draw(192, MARK_PLAIN))
write('icon-maskable-512.png', draw(512, MARK_PLAIN))
// iOS rounds the corners itself, and wants no transparency.
write('apple-touch-icon.png', draw(180, MARK_PLAIN, { scale: 1.15 }))

// The brand files.
mkdirSync(new URL('brand/', out), { recursive: true })
const svg = (name, text) => write(`brand/${name}`, `${text}\n`)
svg('mark.svg', markSvg(MARK, COLOURS.full))
svg('mark-mono.svg', markSvg(MARK, COLOURS.mono))
svg('mark-reversed.svg', markSvg(MARK, COLOURS.reversed))
svg('mark-small.svg', markSvg(MARK_PLAIN, COLOURS.full))
svg('mark-32.svg', markSvg(MARK_32, COLOURS.full, { fill: BRAND.bg, radius: 6 }))
svg('mark-16.svg', markSvg(MARK_16, COLOURS.full, { fill: BRAND.bg, radius: 3 }))
svg('lockup.svg', lockupSvg(lockupLayout(), MARK_PLAIN, COLOURS.full, BRAND.bg))
svg('lockup-mono.svg', lockupSvg(lockupLayout(), MARK_PLAIN, COLOURS.mono, BRAND.bg))
svg('lockup-reversed.svg', lockupSvg(lockupLayout(), MARK_PLAIN, COLOURS.reversed, BRAND.text))
svg('lockup-display.svg', lockupSvg(displayLayout(), MARK, COLOURS.full, BRAND.bg))
svg('lockup-display-reversed.svg', lockupSvg(displayLayout(), MARK, COLOURS.reversed, BRAND.text))

// For the root README: no background, the gap and frame in GitHub's own page
// colour for each theme, so each reads as cut out of the page.
const docs = new URL('../../docs/brand/', import.meta.url)
mkdirSync(docs, { recursive: true })
const doc = (name, data) => writeFileSync(new URL(name, docs), data)
doc('lockup-github-dark.svg', `${lockupSvg(lockupLayout(), MARK_PLAIN, { ...COLOURS.full, cut: '#0d1117' })}\n`)
doc('lockup-github-light.svg', `${lockupSvg(lockupLayout(), MARK_PLAIN, { ...COLOURS.reversed, cut: '#ffffff' })}\n`)
const preview = socialPreview()
doc('social-preview.png', preview)
// And beside the page, for the landing page's link previews (index.html).
write('social-preview.png', preview)
console.log('wrote the icons, public/brand and docs/brand')
