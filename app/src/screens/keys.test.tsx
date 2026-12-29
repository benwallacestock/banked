import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, initialState, reducer } from '../game'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]

function started(): AppState {
  return reducer(initialState(), { type: 'begin', players, camera: false })
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const pressed = (name: string) => button(name).getAttribute('aria-pressed')

describe('keys that count', () => {
  it('cycles a number off, one, two, off; 0, 1 and bonus keys on and off; actions to three', async () => {
    const { user } = renderApp('/hand', started())
    await user.click(button('10'))
    expect(pressed('10')).toBe('true')
    await user.click(button('10'))
    expect(pressed('10, two, bust')).toBe('true')
    expect(screen.getByText('2', { selector: 'span' })).toBeTruthy()
    await user.click(button('10, two, bust'))
    expect(pressed('10')).toBe('false')

    for (const k of ['1', '+4', '×2']) {
      await user.click(button(k))
      expect(pressed(k)).toBe('true')
      await user.click(button(k))
      expect(pressed(k)).toBe('false')
    }

    await user.click(button('Freeze'))
    await user.click(button('Freeze'))
    expect(pressed('Freeze, two')).toBe('true')
    await user.click(button('Freeze, two'))
    expect(pressed('Freeze, three')).toBe('true')
    await user.click(button('Freeze, three'))
    expect(pressed('Freeze')).toBe('false')
  })

  it('puts a key back to off on a long press, without also tapping it', async () => {
    const { user } = renderApp('/hand', started())
    await user.click(button('Second chance'))
    await user.click(button('Second chance'))
    const key = button('Second chance, two')
    await user.pointer({ keys: '[MouseLeft>]', target: key })
    await new Promise((resolve) => setTimeout(resolve, 600))
    await user.pointer({ keys: '[/MouseLeft]', target: key })
    expect(pressed('Second chance')).toBe('false')
    // A short press is still a tap.
    await user.click(button('Second chance'))
    expect(pressed('Second chance')).toBe('true')
  })

  it('reads two of a number as a bust, and back to a score when one comes off', async () => {
    const { user } = renderApp('/hand', started())
    for (const k of ['12', '4', '10']) await user.click(button(k))
    expect(screen.getByText(/Takes the lead with/)).toBeTruthy()
    await user.click(button('10'))
    expect(screen.getByText('Bust', { selector: 'div' }).className).toContain('text-danger')
    expect(screen.getByText(/Two 10s · Total stays/)).toBeTruthy()
    // The keypad stays usable.
    expect((button('7') as HTMLButtonElement).disabled).toBe(false)
    expect(button('Save bust')).toBeTruthy()
    await user.click(button('10, two, bust'))
    await user.click(button('10'))
    expect(screen.getByText(/Takes the lead with/)).toBeTruthy()
    expect(button('Save')).toBeTruthy()
  })

  it('saves a bust with its cards, the pair as two, and shows them in Change a hand', async () => {
    const { user, storage, router } = renderApp('/hand', started())
    // Two taps on 10: two of them.
    for (const k of ['12', '7', '10', '10']) await user.click(button(k))
    await user.click(button('Save bust'))
    expect(load(storage).game.current.a).toEqual({ cards: ['n7', 'n10', 'n10', 'n12'], bust: true })
    await router.navigate('/hands/a')
    expect(await screen.findByText('Bust · 12 · 10 · 10 · 7')).toBeTruthy()
    await user.click(button(/Round 1/))
    // Reopened, the keys show the hand as saved.
    expect(pressed('10, two, bust')).toBe('true')
    expect(pressed('12')).toBe('true')
    expect(pressed('7')).toBe('true')
  })

  it('keeps tapped cards with a quick bust, and Undo bust brings the keys back', async () => {
    const { user, storage } = renderApp('/hand', started())
    for (const k of ['9', '3']) await user.click(button(k))
    await user.click(button('Bust'))
    expect(load(storage).game.current.a).toEqual({ cards: ['n3', 'n9'], bust: true })
    expect(pressed('9')).toBe('true')
    await user.click(button('Undo bust'))
    expect(load(storage).game.current).toEqual({})
    expect(pressed('9')).toBe('true')
    expect(screen.getByText(/Takes the lead with/)).toBeTruthy()
  })
})

describe('a Second chance covering a pair', () => {
  it('says so in place of the bust, keeps the count of two on the key, and saves a score', async () => {
    const { user, storage } = renderApp('/hand', started())
    await user.click(button('12'))
    await user.click(button('12'))
    expect(button('12, two, bust')).toBeTruthy()
    expect(screen.getByText(/Two 12s · Total stays/)).toBeTruthy()

    await user.click(button('9'))
    await user.click(button('Second chance'))
    expect(button('12, two, covered by Second chance').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('2', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText('Second chance covers the second 12')).toBeTruthy()
    expect(screen.queryByText(/Two 12s/)).toBeNull()
    expect(screen.getByText('21', { selector: 'div' })).toBeTruthy()

    await user.click(button('Save'))
    expect(load(storage).game.current.a).toEqual({ cards: ['n9', 'n12', 'n12', 'second_chance'], bust: false })
  })

  it('is still a bust when the Bust button says so', async () => {
    const { user, storage } = renderApp('/hand', started())
    for (const k of ['12', '12', '9', 'Second chance']) await user.click(button(k === '12' ? /^12/ : k))
    await user.click(button('Bust'))
    expect(load(storage).game.current.a).toEqual({ cards: ['n9', 'n12', 'n12', 'second_chance'], bust: true })
  })
})
