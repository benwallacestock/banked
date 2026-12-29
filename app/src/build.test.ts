import { describe, expect, it } from 'vitest'
import { BUILD, describeBuild } from './build'

describe('the build stamp', () => {
  it('is set when the page is built', () => {
    expect(BUILD.commit).toMatch(/^([0-9a-f]{7,}(-dirty)?|unknown)$/)
    expect(Number.isNaN(Date.parse(BUILD.time))).toBe(false)
  })

  it('reads short in the header', () => {
    expect(describeBuild({ time: '2026-12-14T17:27:39Z', commit: 'ffe97d5', mode: 'phone' }, 'UTC')).toBe(
      '14 Dec 17:27 · ffe97d5',
    )
    expect(describeBuild({ time: 'unknown', commit: 'ffe97d5', mode: 'phone' })).toBe('ffe97d5')
  })
})
