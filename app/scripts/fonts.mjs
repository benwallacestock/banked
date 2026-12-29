// The web fonts, cut to what the pages use (`pnpm fonts`): Inter 400, 500
// and 600 and Space Grotesk 600 and 700, each as a small file of the Latin
// the app writes (ASCII, Latin-1, the punctuation and signs it uses) and the
// fontsource Latin Extended file for names that need more, each declared with
// its unicode-range so a browser fetches only what the text on screen needs.
// Writes src/fonts/*.woff2 and src/fonts/fonts.css, both committed.
//
// fonts.css also declares a fallback face per weight: Arial (or Roboto on
// Android, almost the same widths) scaled and given the web font's vertical
// metrics, so text drawn before the web font arrives takes the same room and
// nothing moves when it swaps in (font-display: swap).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { entireMetricsCollection as metrics } from '@capsizecss/metrics/entireMetricsCollection'
import subsetFont from 'subset-font'
import { fontsource, loadFont } from './font.mjs'

const out = new URL('../src/fonts/', import.meta.url)
const files = (family, file) =>
  new URL(`../node_modules/@fontsource/${family}/files/${family}-${file}-normal.woff2`, import.meta.url)

const FAMILIES = [
  { id: 'inter', name: 'Inter', capsize: 'inter', weights: [400, 500, 600] },
  { id: 'space-grotesk', name: 'Space Grotesk', capsize: 'spaceGrotesk', weights: [600, 700] },
]

// The small file's characters: ASCII, Latin-1 (accented names), the dashes,
// quotes and dots, and the signs the app writes (× − ⋮ ≡ € ™ ←↑→↓).
const CORE = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x131, 0x131],
  [0x152, 0x153],
  [0x2010, 0x2027],
  [0x2030, 0x203a],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
  [0x2190, 0x2193],
  [0x2212, 0x2212],
  [0x2261, 0x2261],
  [0x22ee, 0x22ee],
]
const hex = (n) => n.toString(16).toUpperCase()
const CORE_RANGE = CORE.map(([a, b]) => (a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`)).join(', ')
const CORE_TEXT = CORE.flatMap(([a, b]) =>
  Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)),
).join('')
// Fontsource's Latin Extended range, declared first: the core file, declared
// after it, wins where they overlap.
const EXT_RANGE =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF'

// The fallback's scale: a sample of English as wide in Arial as in the web
// font. Arial's widths, per em, measured from macOS's Arial.ttf and Arial
// Bold.ttf the same way (advances, no kerning); Roboto's are within 0.3%.
const SAMPLE =
  'Show the camera each hand, or tap the cards in, and it keeps the totals and says who needs what. First to 200 wins.'
const ARIAL = { 400: 51.4736, 700: 54.959 }
const LOCAL = {
  400: "local('Arial'), local('ArialMT'), local('Roboto'), local('Roboto-Regular')",
  700: "local('Arial Bold'), local('Arial-BoldMT'), local('Roboto Bold'), local('Roboto-Bold')",
}
const pct = (v) => `${(v * 100).toFixed(2)}%`

mkdirSync(out, { recursive: true })
const css = ['/* Written by scripts/fonts.mjs (pnpm fonts): do not edit. */', '']
for (const family of FAMILIES) {
  const m = metrics[family.capsize]
  for (const weight of family.weights) {
    const core = await subsetFont(readFileSync(files(family.id, `latin-${weight}`)), CORE_TEXT, {
      targetFormat: 'woff2',
    })
    writeFileSync(new URL(`${family.id}-${weight}.woff2`, out), core)
    copyFileSync(files(family.id, `latin-ext-${weight}`), new URL(`${family.id}-ext-${weight}.woff2`, out))
    for (const [file, range] of [
      [`${family.id}-ext-${weight}.woff2`, EXT_RANGE],
      [`${family.id}-${weight}.woff2`, CORE_RANGE],
    ])
      css.push(
        '@font-face {',
        `  font-family: '${family.name}';`,
        '  font-style: normal;',
        `  font-weight: ${weight};`,
        '  font-display: swap;',
        `  src: url('./${file}') format('woff2');`,
        `  unicode-range: ${range};`,
        '}',
      )
    const font = loadFont(fontsource(family.id, weight))
    const arial = weight >= 600 ? 700 : 400
    const scale = font.set(SAMPLE).width / font.unitsPerEm / ARIAL[arial]
    const em = m.unitsPerEm * scale
    css.push(
      '@font-face {',
      `  font-family: '${family.name} fallback';`,
      '  font-style: normal;',
      `  font-weight: ${weight};`,
      `  src: ${LOCAL[arial]};`,
      `  size-adjust: ${pct(scale)};`,
      `  ascent-override: ${pct(m.ascent / em)};`,
      `  descent-override: ${pct(Math.abs(m.descent) / em)};`,
      `  line-gap-override: ${pct(m.lineGap / em)};`,
      '}',
    )
    console.log(`${family.name} ${weight}: ${core.length} bytes, fallback ${pct(scale)}`)
  }
}
writeFileSync(new URL('fonts.css', out), `${css.join('\n')}\n`)
