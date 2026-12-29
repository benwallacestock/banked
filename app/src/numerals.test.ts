import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Space Grotesk's tabular figures draw a 1 with a foot, its default figures
// one without, so a number set in it with tabular-nums sits beside others
// with a different 1. Its numbers keep the default figures everywhere (as
// the artboards do); tabular-nums is for Inter text only.
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('numerals', () => {
  it('never set Space Grotesk with tabular figures', () => {
    const offenders: string[] = []
    for (const file of sources(join(import.meta.dirname))) {
      const classes = readFileSync(file, 'utf8').match(/className=(?:"[^"]*"|\{`[^`]*`\})/g) ?? []
      for (const c of classes)
        if (c.includes('font-display') && c.includes('tabular-nums')) offenders.push(`${file}: ${c}`)
    }
    expect(offenders).toEqual([])
  })
})
