import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { loadNames, rememberNames } from '../names'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const button = (name: string | RegExp) => screen.getByRole('button', { name })
// While a seat's list is open, Base UI hides the other rows from assistive
// technology, so the lookup includes hidden ones.
const seat = (n: number) => screen.getByRole('combobox', { name: `Player ${n}`, hidden: true }) as HTMLInputElement

describe('remembered players in setup', () => {
  const options = () => screen.queryAllByRole('option').map((o) => o.textContent)

  it('offers the five most recent names on focus, leaving out those seated', async () => {
    const { user, storage } = renderApp('/')
    rememberNames(storage, ['Ana', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay'])
    await user.click(button('Start a new game'))
    await user.click(seat(1))
    expect(seat(1).getAttribute('role')).toBe('combobox')
    expect(seat(1).getAttribute('aria-expanded')).toBe('true')
    expect(options()).toEqual(['Ana', 'Ben', 'Cy', 'Dee', 'Eve'])
    await user.click(screen.getByRole('option', { name: 'Ben' }))
    expect(seat(1).value).toBe('Ben')
    // The focus moves on to the next empty seat, whose list leaves Ben out.
    expect(document.activeElement).toBe(seat(2))
    expect(options()).toEqual(['Ana', 'Cy', 'Dee', 'Eve', 'Fay'])
    // Choosing for the last empty seat adds no seat.
    await user.click(screen.getByRole('option', { name: 'Cy' }))
    expect(screen.getAllByRole('combobox', { hidden: true })).toHaveLength(2)
    expect([seat(1).value, seat(2).value]).toEqual(['Ben', 'Cy'])
  })

  it('filters as you type, by prefix then substring, case ignored', async () => {
    const { user, storage } = renderApp('/')
    rememberNames(storage, ['Tom', 'Emma', 'Maya'])
    await user.click(button('Start a new game'))
    await user.type(seat(1), 'MA')
    expect(options()).toEqual(['Maya', 'Emma'])
    // A new name typed in full works as before.
    await user.clear(seat(1))
    await user.type(seat(1), 'Zed')
    expect(options()).toEqual([])
    expect(seat(1).value).toBe('Zed')
    // Escape closes the list; it never clears what was typed.
    await user.clear(seat(1))
    await user.type(seat(1), 'M')
    await user.keyboard('{Escape}{Escape}')
    expect(seat(1).value).toBe('M')
  })

  it('works from the keyboard: arrows, Enter to choose, Escape to close', async () => {
    const { user, storage } = renderApp('/')
    rememberNames(storage, ['Ana', 'Ben'])
    await user.click(button('Start a new game'))
    await user.click(seat(1))
    await user.keyboard('{Escape}')
    expect(seat(1).getAttribute('aria-expanded')).toBe('false')
    await user.keyboard('{ArrowDown}')
    expect(seat(1).getAttribute('aria-expanded')).toBe('true')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(seat(1).getAttribute('aria-activedescendant')).toBeTruthy()
    await user.keyboard('{Enter}')
    expect(seat(1).value).toBe('Ben')
    expect(document.activeElement).toBe(seat(2))
  })

  it('remembers the players of a game when it starts', async () => {
    const { user, storage } = renderApp('/')
    await user.click(button('Start a new game'))
    await user.type(seat(1), 'Dee')
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))
    // The unnamed seat is not remembered as "Player 2".
    expect(loadNames(storage)).toEqual(['Dee'])
  })
})

describe('seating order in setup', () => {
  async function seated(names: string[]) {
    const view = renderApp('/')
    await view.user.click(button('Start a new game'))
    await view.user.click(button('Add player'))
    await view.user.click(button('Add player'))
    for (const [i, name] of names.entries()) await view.user.type(seat(i + 1), name)
    return view
  }
  const order = () => [1, 2, 3, 4].map((n) => seat(n).value)

  it('moves a player with the arrow keys on the handle, saying where they went', async () => {
    const { user } = await seated(['Ana', 'Ben', 'Cy', 'Dee'])
    button('Move Ben, position 2 of 4').focus()
    await user.keyboard('{ArrowDown}')
    expect(order()).toEqual(['Ana', 'Cy', 'Ben', 'Dee'])
    expect(await screen.findByText('Ben, position 3 of 4')).toBeTruthy()
    // The handle keeps the focus, so the moves go on.
    expect(document.activeElement).toBe(button('Move Ben, position 3 of 4'))
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(order()).toEqual(['Ana', 'Cy', 'Dee', 'Ben'])
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}')
    expect(order()).toEqual(['Ben', 'Ana', 'Cy', 'Dee'])
    expect(await screen.findByText('Ben, position 1 of 4')).toBeTruthy()
  })

  it('moves a player by dragging the handle', async () => {
    await seated(['Ana', 'Ben', 'Cy', 'Dee'])
    const handle = button('Move Ana, position 1 of 4')
    // Rows are 50px apart when nothing is measured (jsdom); 120px is two rows down.
    fireEvent.pointerDown(handle, { button: 0, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientY: 220, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientY: 220, pointerId: 1 })
    expect(order()).toEqual(['Ben', 'Cy', 'Ana', 'Dee'])
  })

  it('starts the game in the new order, and a rematch keeps it', async () => {
    const { user, storage } = await seated(['Ana', 'Ben', 'Cy', 'Dee'])
    button('Move Dee, position 4 of 4').focus()
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}')
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))
    expect(load(storage).game.players.map((p) => p.name)).toEqual(['Dee', 'Ana', 'Ben', 'Cy'])
    const rows = within(screen.getByRole('list')).getAllByRole('button')
    expect(rows.map((r) => r.getAttribute('aria-label')?.split(',')[0])).toEqual(['Dee', 'Ana', 'Ben', 'Cy'])
  })
})
