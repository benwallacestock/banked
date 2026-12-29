// Runs in the recording browser. Each take starts at a different point
// in this same game, just before the player in the shot saves their hand.
export async function seed(scene) {
  const { initialState, reducer } = await import('/src/game.ts')
  const { save } = await import('/src/storage.ts')
  const { scoreHand } = await import('/src/scoring.ts')
  const { gameStats } = await import('/src/stats.ts')
  const players = ['Maya', 'Tom', 'Priya', 'Jon'].map((name) => ({ id: name, name }))
  let state = reducer(initialState(), { type: 'begin', players, camera: scene === 'scan', id: 'demo' })
  const rounds = [
    ['12 8 7', '11 4 11', '12 10 x2', '11 7 5'],
    ['9 8 7 9', '12 11 9 6 4', '12 10 8 10', '10 9 6'],
    ['11 8 5 x2', '12 10 9', '11 8 4', '12 5 8 5'],
    ['12 9 7', '12 9 6 plus4', '8 5 8', '11 9 4 9'],
    ['12 10 8 7 10', '11 10 7 plus6', '12 11 10 7', '10 9'],
    ['11 9 8 3', '12 9 plus4 x2 9', '11 8 11', '9 6 8 6'],
    ['12 11 6 12', '12 8 5', '10 9 5 10', '11 9 7'],
    ['12 11 10 9 8 5 3', '12 7 12', '10 8 6', '9 9'],
  ]
  const round = { scan: 4, entry: 4, tap: 6, chart: 8 }[scene]
  for (const [r, row] of rounds.entries()) {
    for (const [i, values] of row.entries()) {
      if (r + 1 === round) {
        if (scene === 'chart' && i === 3) save(state) // Enter Jon's two nines on the keypad.
        if (scene !== 'chart' && (i === 1 || i === 3)) continue
      }
      const cards = values.split(' ').map((v) => (/^\d+$/.test(v) ? `n${v}` : v))
      const { valid, problems, bust } = scoreHand(cards)
      if (!valid) throw new Error(problems.join(' '))
      state = reducer(state, { type: 'saveHand', playerId: players[i].id, hand: { cards, bust } })
    }
    if (r + 1 === round) break
  }
  if (scene === 'chart') return gameStats(state.game)
  save(state)
}
