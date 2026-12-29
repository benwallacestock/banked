import { describe, expect, it } from 'vitest'
import { type Hand, handScore, initialState, isOver, reducer, runningTotals, winners } from './game'
import { gameStats } from './stats'
import { handEffect, leadLine, rulesLine } from './summary'

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
const seven = hand('n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6')

function fixed(rounds: number) {
  return reducer(initialState(), { type: 'begin', players, camera: false, fixedRounds: rounds, sevenBonus: 25 })
}

describe('game rules', () => {
  it('ends a fixed number of rounds after the last, highest total winning, whatever the target', () => {
    let state = fixed(2)
    const save = (id: string, h: Hand) => {
      state = reducer(state, { type: 'saveHand', playerId: id, hand: h })
    }
    save('a', hand('n12', 'n11', 'n10', 'n9', 'n8', 'n7', 'n6'))
    save('b', hand('n3'))
    // Ana is past nothing: there is no target, and one round is left.
    expect(isOver(state.game)).toBe(false)
    expect(leadLine(state.game)).toBe('Ana leads Ben by 85 with 1 round to play')
    save('a', hand('n1'))
    save('b', hand('n2'))
    expect(isOver(state.game)).toBe(true)
    expect(winners(state.game).map((p) => p.name)).toEqual(['Ana'])
    // No target line on the chart.
    expect(gameStats(state.game).target).toBeNull()
  })

  it('scores the seven-number bonus the game was set up with', () => {
    const { game } = fixed(3)
    expect(handScore(seven, game)).toBe(21 + 25)
    expect(handScore(seven)).toBe(21 + 15)
    expect(handScore(seven, { sevenBonus: 0 })).toBe(21)
    // Not stored when it is the default.
    expect(
      reducer(initialState(), { type: 'begin', players, camera: false, sevenBonus: 15 }).game.sevenBonus,
    ).toBeUndefined()
  })

  it('drops the target from the lead mid-round in a fixed number of rounds', () => {
    let state = fixed(3)
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12') })
    // The round being played counts among those to play.
    expect(leadLine(state.game, runningTotals(state.game))).toBe('Ana leads Ben by 12 with 3 rounds to play')
    expect(handEffect(state.game, 'b', 0, 300)).toBe('lead')
  })

  it('keeps the rules for a rematch and a change of players', () => {
    const state = fixed(4)
    const again = reducer(state, { type: 'newGame' }).game
    expect(again).toMatchObject({ fixedRounds: 4, sevenBonus: 25 })
    expect(reducer(state, { type: 'changePlayers' }).game).toMatchObject({ fixedRounds: 4, sevenBonus: 25 })
  })

  it('says the rules in one line', () => {
    expect(rulesLine({ target: 200 })).toBe('First to 200 · seven-number bonus 15')
    expect(rulesLine({ target: 200, fixedRounds: 5, sevenBonus: 10 })).toBe('5 rounds · seven-number bonus 10')
    expect(rulesLine({ target: 200, fixedRounds: 1 })).toBe('1 round · seven-number bonus 15')
  })
})
