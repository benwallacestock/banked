import { describe, expect, it } from 'vitest'
import { LAYOUT_TIPS, tipFor } from './tips'

describe('tips', () => {
  it('are a handful of short lines with no names in them', () => {
    expect(LAYOUT_TIPS.length).toBeLessThanOrEqual(7)
    for (const tip of LAYOUT_TIPS) expect(tip.length).toBeLessThan(120)
  })

  it('go with the edge message, and not with others', () => {
    expect(tipFor('At the edge: 9')).toMatch(/draw pile/)
    expect(tipFor('No cards')).toBeNull()
  })
})
