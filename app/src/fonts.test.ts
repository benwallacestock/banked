import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The web fonts (scripts/fonts.mjs writes src/fonts/): each face limited to
// its characters, so a page fetches only the files its text needs, and a
// metric-matched fallback for each, so nothing moves when they arrive.

const css = readFileSync('src/fonts/fonts.css', 'utf8')
const faces = [...css.matchAll(/@font-face \{([^}]*)\}/g)].map((m) => m[1] ?? '')
const prop = (face: string, name: string) => face.match(new RegExp(`${name}: ([^;]+);`))?.[1]

describe('the web fonts', () => {
  it('has the weights the app uses, each in a Latin and an extended file with its unicode-range', () => {
    const web = faces.filter((f) => !prop(f, 'font-family')?.includes('fallback'))
    const weights = (family: string) => [
      ...new Set(web.filter((f) => prop(f, 'font-family') === `'${family}'`).map((f) => prop(f, 'font-weight'))),
    ]
    expect(weights('Inter')).toEqual(['400', '500', '600'])
    expect(weights('Space Grotesk')).toEqual(['600', '700'])
    expect(web).toHaveLength(10)
    for (const face of web) {
      expect(prop(face, 'unicode-range')).toBeTruthy()
      expect(prop(face, 'font-display')).toBe('swap')
      expect(prop(face, 'src')).toMatch(/^url\('\.\/[a-z-]+-\d00\.woff2'\) format\('woff2'\)$/)
    }
  })

  it('gives every weight a fallback sized to match', () => {
    const fallbacks = faces.filter((f) => prop(f, 'font-family')?.includes('fallback'))
    expect(fallbacks).toHaveLength(5)
    for (const face of fallbacks) {
      expect(prop(face, 'src')).toMatch(/^local\('Arial/)
      for (const name of ['size-adjust', 'ascent-override', 'descent-override', 'line-gap-override'])
        expect(prop(face, name), name).toMatch(/^\d+\.\d\d%$/)
    }
  })

  it('names the fallbacks in the font stacks, and both pages load the fonts', () => {
    const tokens = readFileSync('src/index.css', 'utf8')
    expect(tokens).toContain("--font-sans: Inter, 'Inter fallback', system-ui, sans-serif;")
    expect(tokens).toContain("--font-display: 'Space Grotesk', 'Space Grotesk fallback', system-ui, sans-serif;")
    for (const entry of ['src/main.tsx', 'src/landing/main.tsx'])
      expect(readFileSync(entry, 'utf8'), entry).toMatch(/^import '\.\.?\/(fonts\/)?fonts\.css'$/m)
  })
})
