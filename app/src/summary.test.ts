import { describe, expect, it } from 'vitest'
import type { CardName } from './cards'
import { type AppState, type Hand, initialState, reducer, runningTotals } from './game'
import { gameStats } from './stats'
import { countWord, handEffect, highlights, leadLine, listNames, progressLine, winTitle } from './summary'

function hand(...cards: CardName[]): Hand {
  return { cards, bust: false }
}

const ana = { id: 'a', name: 'Ana' }
const ben = { id: 'b', name: 'Ben' }
const cy = { id: 'c', name: 'Cy' }

function play(hands: [string, Hand][]): AppState {
  let state = reducer(initialState(), { type: 'begin', players: [ana, ben, cy], camera: true })
  for (const [playerId, h] of hands) state = reducer(state, { type: 'saveHand', playerId, hand: h })
  return state
}

describe('summary lines', () => {
  it('words small counts and lists names', () => {
    expect(countWord(5)).toBe('Five')
    expect(countWord(13)).toBe('13')
    expect(listNames([ana])).toBe('Ana')
    expect(listNames([ana, ben])).toBe('Ana and Ben')
    expect(listNames([ana, ben, cy])).toBe('Ana, Ben and Cy')
  })

  it('tells Home who leads and how many hands are left', () => {
    expect(progressLine(play([]).game)).toBe('No hands scored yet this round.')
    expect(progressLine(play([['b', hand('n12')]]).game)).toBe('Ben leads on 12. Two hands still to score this round.')
    expect(
      progressLine(
        play([
          ['a', hand('n5')],
          ['b', hand('n5')],
        ]).game,
      ),
    ).toBe('Ana and Ben lead on 5. One hand still to score this round.')
  })

  it('tells Round done the lead and the distance to 200', () => {
    const state = play([
      ['a', hand('n12', 'n11')],
      ['b', hand('n2')],
      ['c', hand('n7')],
    ])
    expect(leadLine(state.game)).toBe('Ana leads Cy by 16 and is 177 short of 200')
    const tied = play([
      ['a', hand('n7')],
      ['b', hand('n2')],
      ['c', hand('n7')],
    ])
    expect(leadLine(tied.game)).toBe('Ana and Cy share the lead on 7')
    // A first round where everyone bust: nobody leads on 0.
    const none = play([
      ['a', { cards: [], bust: true }],
      ['b', { cards: ['n4', 'n4'], bust: true }],
      ['c', { cards: [], bust: true }],
    ])
    expect(leadLine(none.game)).toBe('Nobody has a point yet')
  })

  it('names the winner, or a shared win', () => {
    expect(winTitle([ana], 206)).toBe('Ana wins with 206')
    expect(winTitle([ana, ben], 206)).toBe('Ana and Ben share the win on 206')
  })

  it('tells the round screen the lead so far, with this round’s saved hands', () => {
    const { game } = play([
      ['a', hand('n12', 'n11', 'n10')],
      ['b', hand('n9')],
    ])
    const t = runningTotals(game)
    expect(leadLine(game, t)).toBe('Ana leads Ben by 24 and is 167 short of 200')
    // Past the target before the round is out: the round still decides it.
    expect(leadLine({ ...game, target: 30 }, t)).toBe('Ana leads Ben by 24 and is past 30')
    const tied = play([
      ['a', hand('n9')],
      ['b', hand('n9')],
    ]).game
    expect(leadLine(tied, runningTotals(tied))).toBe('Ana and Ben share the lead on 9')
  })

  it('tells the entry screen when a hand takes the lead or reaches the target', () => {
    const { game } = play([['a', hand('n12', 'n11', 'n10')]])
    // Ben on 0: 30 stays behind Ana's 33, 34 passes her.
    expect(handEffect(game, 'b', 0, 30)).toBeNull()
    expect(handEffect(game, 'b', 0, 34)).toBe('lead')
    // Ana already leads.
    expect(handEffect(game, 'a', 33, 60)).toBeNull()
    expect(handEffect(game, 'a', 190, 205)).toBe('reaches')
    expect(handEffect(game, 'b', 0, 200)).toBe('reaches')
  })
})

describe('the game highlights', () => {
  const players = [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Ben' },
  ]
  const H = (cards: CardName[], bust = false): Hand => ({ cards, bust })
  function play(rounds: [Hand, Hand][]) {
    let s: AppState = reducer(initialState(), { type: 'begin', players, camera: false, target: 1000 })
    for (const [a, b] of rounds) {
      s = reducer(s, { type: 'saveHand', playerId: 'a', hand: a })
      s = reducer(s, { type: 'saveHand', playerId: 'b', hand: b })
    }
    return highlights(gameStats(reducer(s, { type: 'endGame' }).game))
  }

  it('names only what happened: no boldest bust, lead changes or busts in a quiet game', () => {
    const notes = play([
      [H(['n5', 'n4']), H(['n3'])],
      [H(['n6']), H(['n2'])],
    ])
    expect(notes.map((h) => h.label)).toEqual(['Biggest round'])
    expect(notes[0]).toMatchObject({ value: 'Ana, 9 in round 1', cards: ['n5', 'n4'] })
  })

  it('adds the boldest bust, busts and lead changes when there are some', () => {
    const notes = play([
      [H(['n12', 'n11', 'n12'], true), H(['n3'])],
      [H(['n10', 'n9']), H(['n2'])],
    ])
    expect(notes.map((h) => h.label)).toEqual(['Biggest round', 'Boldest bust', 'Lead changes', 'Busts'])
    expect(notes.find((h) => h.label === 'Busts')!.value).toBe('1 of 4 hands')
  })

  it('names a comeback of 20 or more, and a lead held three rounds running', () => {
    const notes = play([
      [H(['n1']), H(['n12', 'n11', 'n10'])],
      [H(['n2']), H(['n1'])],
      [H(['n12', 'n11', 'n10', 'n9']), H(['n1'])],
      [H(['n12', 'n11']), H(['n1'])],
      [H(['n12', 'n10']), H(['n1'])],
    ])
    expect(notes.find((h) => h.label === 'Comeback')!.value).toBe('Ana was 32 behind after round 1')
    expect(notes.find((h) => h.label === 'Longest lead')!.value).toBe('Ana, 3 rounds running')
  })

  it('counts seven-number hands', () => {
    const seven: CardName[] = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6']
    expect(play([[H(seven), H(['n1'])]]).find((h) => h.label === 'Seven numbers')!.value).toBe('Ana in round 1')
    expect(
      play([
        [H(seven), H(seven)],
        [H(seven), H(['n1'])],
      ]).find((h) => h.label === 'Seven numbers')!.value,
    ).toBe('3 times, Ana and Ben')
  })
})
