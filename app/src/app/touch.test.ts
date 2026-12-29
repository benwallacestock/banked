import { afterEach, describe, expect, it } from 'vitest'
import './touch'

const root = document.documentElement

function pointer(type: string, pointerType: string) {
  document.body.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }))
}

afterEach(() => root.removeAttribute('data-touch'))

describe('watchTouch', () => {
  it('marks the page while the last pointer was a finger, for the hover variant', () => {
    pointer('pointerdown', 'touch')
    expect(root.hasAttribute('data-touch')).toBe(true)
    pointer('pointerover', 'mouse')
    expect(root.hasAttribute('data-touch')).toBe(false)
    pointer('pointerover', 'touch')
    expect(root.hasAttribute('data-touch')).toBe(true)
    pointer('pointerdown', 'pen')
    expect(root.hasAttribute('data-touch')).toBe(false)
  })
})
