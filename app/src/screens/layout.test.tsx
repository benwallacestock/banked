import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHORT } from '../app/media'
import { type AppState, initialState, reducer } from '../game'
import { recordGame } from '../history'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Cy' },
]
// Ana 33 to Ben 1 and Cy 0, to 30.
function finished() {
  let s = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1', at: 1 })
  s = reducer(s, { type: 'saveHand', playerId: 'a', hand: { cards: ['n12', 'n11', 'n10'], bust: false } })
  s = reducer(s, { type: 'saveHand', playerId: 'b', hand: { cards: ['n1'], bust: false } })
  return reducer(s, { type: 'saveHand', playerId: 'c', hand: { cards: ['n0'], bust: false } }).game
}
const started = (camera = false): AppState => reducer(initialState(), { type: 'begin', players, camera })

// Pretends the window matches these media queries (jsdom has none).
function media(matching: string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.includes(query),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
}

describe('the shell', () => {
  it('keeps a list screen, its app bar and its pinned bar in one centred column', () => {
    renderApp('/round', started())
    const main = screen.getByRole('main')
    expect(main.className).toMatch(/\bmx-auto\b/)
    expect(main.className).toMatch(/col:max-w-\[560px\]/)
    const bar = screen.getByRole('button', { name: 'End game' }).closest('.max-w-\\[520px\\]')
    expect(bar).toBeTruthy()
  })

  it('keeps the entry screen in the one column too: the round screen is the list of players', () => {
    renderApp('/hand', started())
    expect(screen.getByRole('main').className).toMatch(/col:max-w-\[560px\]/)
    expect(screen.queryByRole('complementary')).toBeNull()
  })

  it("holds Entry's bottom bar and keypad to a phone's width", () => {
    renderApp('/hand', started())
    const score = document.querySelector('[data-score]')!
    expect(score.closest('.max-w-\\[520px\\]')).toBeTruthy()
    const keypad = screen.getByRole('group', { name: 'Numbers' }).parentElement!
    expect(keypad.className).toMatch(/max-w-\[400px\]/)
  })
})

describe('Entry on a phone held sideways', () => {
  it('uses the compact keypad, numbers in rows of seven', () => {
    media([SHORT])
    renderApp('/hand', started())
    const numbers = screen.getByRole('group', { name: 'Numbers' }).lastElementChild as HTMLElement
    expect(numbers.style.gridTemplateColumns).toMatch(/^repeat\(7, /)
  })

  it('keeps the big keys upright', () => {
    media([])
    renderApp('/hand', started())
    const numbers = screen.getByRole('group', { name: 'Numbers' }).lastElementChild as HTMLElement
    expect(numbers.className).toMatch(/grid-cols-5/)
  })
})

describe('Entry from a keyboard', () => {
  it('toggles the cards 0 to 9 with the digit keys and saves with Enter', () => {
    const view = renderApp('/hand?player=a', started())
    fireEvent.keyDown(document.body, { key: '7' })
    fireEvent.keyDown(document.body, { key: '3' })
    expect(screen.getByRole('button', { name: '7' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '3' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(load(view.storage).game.current.a?.cards).toEqual(['n3', 'n7'])
  })

  it('leaves Enter to a focused button', () => {
    const view = renderApp('/hand?player=a', started())
    fireEvent.keyDown(document.body, { key: '5' })
    const bust = screen.getByRole('button', { name: 'Bust' })
    fireEvent.keyDown(bust, { key: 'Enter' })
    expect(load(view.storage).game.current.a).toBeUndefined()
  })
})

describe('Home on a big screen', () => {
  // The grid holding Home's panes: the parent of the column with the title.
  const panes = () => screen.getByRole('heading', { level: 1 }).closest('div.flex.flex-col.gap-6')!.parentElement!

  it('keeps a first launch in one column at least 320px wide (560px at 1280)', () => {
    renderApp('/')
    const grid = panes()
    // No two panes without history: one column, the whole 560px column wide.
    expect(grid.className).not.toMatch(/wide:grid/)
    expect(grid.parentElement!.className).toMatch(/col:max-w-\[560px\]/)
    expect(grid.parentElement!.className).not.toMatch(/wide:max-w/)
  })

  it('keeps a game in progress with no history in one column too', () => {
    renderApp('/', reducer(initialState(), { type: 'begin', players, camera: false }))
    expect(panes().className).not.toMatch(/wide:grid/)
  })

  it('splits into two panes only with a history, the left one never under 360px', async () => {
    const view = renderApp('/history/players')
    recordGame(view.storage, finished(), 2)
    await act(() => view.router.navigate('/'))
    await screen.findByText('Past games')
    expect(panes().className).toMatch(/wide:grid-cols-\[minmax\(360px,5fr\)/)
  })
})
