import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const button = (name: string | RegExp) => screen.getByRole('button', { name })

describe('game rules in setup', () => {
  it('plays a fixed number of rounds with its own bonus, to Game over and a rematch that keeps them', async () => {
    const { user, storage, router } = renderApp('/setup')
    await user.click(button(/Game rules/))
    await user.click(screen.getByRole('radio', { name: 'Play a fixed number of rounds' }))
    // The target drops out.
    expect(screen.queryByRole('spinbutton', { name: 'Play to' })).toBeNull()
    const rounds = screen.getByRole('spinbutton', { name: 'Rounds' })
    await user.clear(rounds)
    await user.type(rounds, '21')
    expect(screen.getByText('A whole number from 1 to 20')).toBeTruthy()
    expect((button('Start game') as HTMLButtonElement).disabled).toBe(true)
    await user.clear(rounds)
    await user.type(rounds, '1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seven-number bonus' }), '+30')
    expect(button(/Game rules\s*1 round · seven-number bonus 30/)).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: 'Tapping cards' }))
    await user.click(button('Start game'))
    expect(load(storage).game).toMatchObject({ fixedRounds: 1, sevenBonus: 30 })

    // The only round: seven numbers score 21 + 30.
    await user.click(button(/^Player 1, to enter/))
    for (const key of ['0', '1', '2', '3', '4', '5', '6']) await user.click(button(key))
    expect(screen.getByText('Seven numbers: +30 bonus added')).toBeTruthy()
    await user.click(button('Save'))
    await user.click(button(/^Player 2, to enter/))
    await user.click(button('3'))
    await user.click(button('Save, finish round'))
    expect(router.state.location.pathname).toBe('/game-over')
    expect(screen.getByRole('heading', { name: 'Player 1 wins with 51' })).toBeTruthy()
    expect(screen.getByText('1 round · seven-number bonus 30')).toBeTruthy()

    await user.click(button('Rematch'))
    expect(load(storage).game).toMatchObject({ fixedRounds: 1, sevenBonus: 30, rounds: [] })
  })

  it('opens the section when a rule needs fixing', async () => {
    const { user } = renderApp('/setup')
    await user.click(button(/Game rules/))
    const playTo = screen.getByRole('spinbutton', { name: 'Play to' })
    await user.clear(playTo)
    expect(button(/Game rules\s*Check the rules/)).toBeTruthy()
  })
})
