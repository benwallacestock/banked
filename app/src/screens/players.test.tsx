import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type AppState, type Hand, initialState, type Player, reducer } from '../game'
import { loadHistory, recordGame } from '../history'
import { loadPeople, rememberPeople } from '../names'
import { renderApp } from '../test/helpers'

afterEach(cleanup)

const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const ana: Player = { id: 'a', name: 'Ana', person: 'p-ana' }
const ben: Player = { id: 'b', name: 'Ben', person: 'p-ben' }
const cy: Player = { id: 'c', name: 'Cy', person: 'p-cy' }

// A game to 30 won by `winner` in one round; the others score 3 and 5.
function game(id: string, players: Player[], winner: Player): AppState['game'] {
  let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id, at: 1 })
  for (const [i, p] of players.entries())
    state = reducer(state, {
      type: 'saveHand',
      playerId: p.id,
      hand: p === winner ? hand('n12', 'n11', 'n10') : i % 2 ? hand('n5') : { cards: ['n3', 'n3'], bust: true },
    })
  return state.game
}

// Six games: Ana wins four, Ben two; Cy plays two.
async function withHistory(state?: AppState) {
  const view = renderApp('/history/players', state)
  const { storage, router } = view
  for (let i = 0; i < 6; i++) {
    const players = i < 4 ? [ana, ben] : [ben, ana, cy]
    recordGame(storage, game(`g${i}`, players, i < 4 ? ana : ben), Date.UTC(2026, 11, 1 + i))
  }
  rememberPeople(
    storage,
    [ana, ben, cy].map((p) => ({ id: p.person!, name: p.name })),
  )
  await router.navigate('/')
  await router.navigate('/history/players')
  // The list as read after the games were recorded.
  await screen.findByRole('button', { name: /^Ana6 games/ })
  return view
}

describe('player pages', () => {
  it('lists one row per player by games then wins, each opening their page', async () => {
    const { user } = await withHistory()
    const rows = screen.getAllByRole('button', { name: /^(Ana|Ben|Cy)/ })
    expect(rows.map((r) => r.textContent?.match(/^(Ana|Ben|Cy)/)?.[0])).toEqual(['Ana', 'Ben', 'Cy'])
    expect(within(rows[0]!).getByText('6 games · 4 wins')).toBeTruthy()
    await user.click(rows[0]!)
    expect(await screen.findByRole('heading', { name: 'Ana' })).toBeTruthy()
    const wins = screen.getByText('Wins').parentElement!
    expect(within(wins).getByText('4')).toBeTruthy()
    expect(within(wins).getByText('67%')).toBeTruthy()
    // Both charts, each saying what it shows.
    expect(screen.getByRole('img', { name: /^Hands over time: 6 hands/ })).toBeTruthy()
    expect(
      screen.getByRole('img', {
        name: /^Finishing position in 6 games, oldest first: 1st, 1st, 1st, 1st, 2nd, 2nd\. 4 wins\./,
      }),
    ).toBeTruthy()
    // Their games, newest first, each opening its result.
    const games = within(screen.getByRole('heading', { name: 'Games' }).parentElement!).getAllByRole('button')
    expect(games[0]!.textContent).toContain('2nd with 5 · Ben won')
    expect(games.at(-1)!.textContent).toContain('Won with 33')
    await user.click(games.at(-1)!)
    expect(await screen.findByRole('heading', { name: 'Ana wins with 33' })).toBeTruthy()
  })

  it('shows a note instead of a chart with too few points', async () => {
    const { user } = await withHistory()
    await user.click(button(/^Cy/))
    expect(await screen.findByText('Not enough games yet for a chart.')).toBeTruthy()
    expect(screen.queryByRole('img', { name: /^Finishing position/ })).toBeNull()
  })

  it('renames a player everywhere, the game in progress too', async () => {
    const playing = reducer(initialState(), { type: 'begin', players: [ana, cy], camera: false })
    const { user, storage } = await withHistory(playing)
    await user.click(button(/^Ana/))
    await user.click(button('Rename'))
    const input = screen.getByRole('textbox', { name: 'Name' })
    await user.clear(input)
    await user.type(input, 'Anna{Enter}')
    expect(screen.getByRole('heading', { name: 'Anna' })).toBeTruthy()
    expect(loadPeople(storage).find((p) => p.id === 'p-ana')?.name).toBe('Anna')
    expect(loadHistory(storage).every((g) => g.game.players.every((p) => p.name !== 'Ana'))).toBe(true)
    // The game in progress shows the new name.
    await user.click(button('Back to player stats'))
    expect(await screen.findByRole('button', { name: /^Anna/ })).toBeTruthy()
    const saved = JSON.parse(storage.getItem('banked:game')!)
    expect(saved.state.game.players[0].name).toBe('Anna')
  })

  it('asks before merging into someone who has the name, and keeps both on cancel', async () => {
    const { user, storage } = await withHistory()
    await user.click(button(/^Cy/))
    await user.click(button('Rename'))
    const input = screen.getByRole('textbox', { name: 'Name' })
    await user.clear(input)
    await user.type(input, 'ben{Enter}')
    const prompt = screen.getByRole('alertdialog')
    expect(within(prompt).getByText('Merge with the existing Ben?')).toBeTruthy()
    await user.click(within(prompt).getByRole('button', { name: 'Keep both' }))
    expect(screen.getByRole('heading', { name: 'Cy' })).toBeTruthy()
    // Again, and merge: Cy's games are Ben's now.
    await user.click(button('Rename'))
    await user.clear(screen.getByRole('textbox', { name: 'Name' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Ben{Enter}')
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Merge' }))
    expect(await screen.findByRole('heading', { name: 'Ben' })).toBeTruthy()
    expect(screen.getByText('6 games on this device')).toBeTruthy()
    expect(loadPeople(storage).map((p) => p.id)).not.toContain('p-cy')
  })

  it('forgets a player after asking; their games stay', async () => {
    const { user, storage } = await withHistory()
    await user.click(button(/^Cy/))
    await user.click(button('Forget this player'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Forget' }))
    expect(await screen.findByRole('heading', { name: 'Player stats' })).toBeTruthy()
    expect(loadPeople(storage).map((p) => p.name)).toEqual(['Ana', 'Ben'])
    expect(screen.getByRole('button', { name: /^Cy/ })).toBeTruthy()
  })
})
