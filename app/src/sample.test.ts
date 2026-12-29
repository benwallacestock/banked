import { describe, expect, it } from 'vitest'
import { type Game, type Hand, initialState, reducer } from './game'
import { loadHistory, recordGame } from './history'
import { loadNames, rememberNames } from './names'
import { playerRecords } from './playerStats'
import { addSampleData, removeSampleData, SAMPLE_NAMES, sampleGames } from './sample'
import { scoreHand } from './scoring'
import { gameStats } from './stats'
import { STORAGE_KEY } from './storage'
import { memoryStorage } from './test/helpers'

const NOW = Date.UTC(2026, 11, 14, 20)

function realGame(): Game {
  let state = reducer(initialState(), {
    type: 'begin',
    players: [
      { id: 'a', name: 'Maya' },
      { id: 'b', name: 'Ben' },
    ],
    camera: false,
    target: 50,
    id: 'real-1',
  })
  const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
  state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10', 'n9') })
  state = reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n3') })
  return state.game
}

describe('sample data', () => {
  it('is eight finished games, the same each time, with every figure the screens show', () => {
    const games = sampleGames(NOW)
    expect(games).toEqual(sampleGames(NOW))
    expect(games).toHaveLength(8)
    for (const { game } of games) {
      expect(game.players.length).toBeGreaterThanOrEqual(2)
      expect(game.players.length).toBeLessThanOrEqual(6)
      const rounds = gameStats(game).rounds
      expect(rounds).toBeGreaterThanOrEqual(3)
      expect(rounds).toBeLessThanOrEqual(7)
    }
    expect(games.some((g) => g.game.fixedRounds)).toBe(true)
    // Different winners.
    const winners = new Set(games.map((g) => gameStats(g.game).ranked[0]!.player.name))
    expect(winners.size).toBeGreaterThanOrEqual(3)
    // Best hands, busts with their cards, seven-number bonuses, boldest busts.
    const hands = games.flatMap((g) => g.game.rounds.flatMap((r) => Object.values(r)))
    expect(hands.some((h) => h.bust && h.cards.length > 0)).toBe(true)
    expect(hands.some((h) => scoreHand(h.cards).breakdown.sevenCardBonus > 0)).toBe(true)
    expect(games.some((g) => gameStats(g.game).boldest)).toBe(true)
    const records = playerRecords(games)
    expect(records.filter((r) => r.games >= 4).length).toBeGreaterThanOrEqual(4)
    expect(records.every((r) => r.best)).toBe(true)
  })

  it('adds once, and removes exactly what it added, leaving real play alone', () => {
    // A game in progress, which sample data never touches.
    const playing = reducer(initialState(), { type: 'begin', players: [{ id: 'x', name: 'Ana' }], camera: true })
    const storage = memoryStorage(playing)
    const saved = storage.getItem(STORAGE_KEY)
    recordGame(storage, realGame(), NOW - 1000)
    rememberNames(storage, ['Maya', 'Ben'])
    addSampleData(storage, NOW)
    addSampleData(storage, NOW)
    expect(loadHistory(storage)).toHaveLength(9)
    // The real game is still the most recent.
    expect(loadHistory(storage)[0]?.id).toBe('real-1')
    expect(new Set(loadNames(storage))).toEqual(new Set(['Maya', 'Ben', ...SAMPLE_NAMES]))
    removeSampleData(storage)
    expect(loadHistory(storage).map((g) => g.id)).toEqual(['real-1'])
    // Maya was a real name before the samples: she stays.
    expect(loadNames(storage)).toEqual(['Maya', 'Ben'])
    expect(storage.getItem(STORAGE_KEY)).toBe(saved)
  })
})
