import type { CardName } from './cards'
import { type Game, handScore, scoredRounds, winners } from './game'
import type { PastGame } from './history'
import { personOf } from './identity'
import { scoreHand } from './scoring'
import { bustHolding, gameStats } from './stats'
import { listNames } from './summary'

// Each person's record across the games on this device, by their stable id
// (src/identity.ts), under the name they last went by.

export interface PlayerGame {
  id: string
  finishedAt: number
  // 1 for the winner; players on the same total share a place.
  position: number
  players: number
  rounds: number
  total: number
  won: boolean
  // Who won, when it was not them alone.
  winners: string
}

export interface PlayerRecord {
  // The person's id.
  id: string
  // The name as last used.
  name: string
  games: number
  wins: number
  // Wins as a whole percentage of games.
  winRate: number
  hands: number
  // Points per hand, busts counting 0; rounded.
  average: number
  best: { score: number; cards: CardName[] } | undefined
  busts: number
  // Busts as a whole percentage of hands.
  bustRate: number
  sevens: number
  // The most a bust of theirs had on the table, from busts whose cards were kept.
  boldest: number | undefined
  // Their games, newest first.
  played: PlayerGame[]
  // Every hand they scored, oldest first.
  handScores: { score: number; bust: boolean }[]
}

export function playerRecords(history: readonly PastGame[]): PlayerRecord[] {
  const byPerson = new Map<string, PlayerRecord & { points: number }>()
  // Oldest first, so the name kept is the latest and the hands run in order.
  for (const past of [...history].sort((a, b) => a.finishedAt - b.finishedAt)) {
    const { game } = past
    const won = winners(game)
    const wonIds = new Set(won.map((p) => p.id))
    const { ranked, rounds } = gameStats(game)
    const seen = new Set<string>()
    for (const player of game.players) {
      const id = personOf(player)
      const r = byPerson.get(id) ?? {
        id,
        name: player.name,
        games: 0,
        wins: 0,
        winRate: 0,
        hands: 0,
        average: 0,
        best: undefined,
        busts: 0,
        bustRate: 0,
        sevens: 0,
        boldest: undefined,
        played: [],
        handScores: [],
        points: 0,
      }
      r.name = player.name
      // Two seats merged into one person count the game once.
      if (!seen.has(id)) {
        seen.add(id)
        const total = ranked.find((x) => x.player.id === player.id)?.total ?? 0
        r.games += 1
        if (wonIds.has(player.id)) r.wins += 1
        r.played.unshift({
          id: past.id,
          finishedAt: past.finishedAt,
          position: 1 + ranked.filter((x) => x.total > total).length,
          players: game.players.length,
          rounds,
          total,
          won: wonIds.has(player.id),
          winners: listNames(won),
        })
      }
      for (const hand of handsOf(game, player.id)) {
        r.hands += 1
        const score = handScore(hand, game)
        const bust = hand.bust || scoreHand(hand.cards).bust
        r.points += score
        r.handScores.push({ score, bust })
        if (bust) r.busts += 1
        else if (!r.best || score > r.best.score) r.best = { score, cards: hand.cards }
        if (score > 0 && scoreHand(hand.cards).breakdown.sevenCardBonus > 0) r.sevens += 1
        const holding = bustHolding(hand, game)
        if (holding !== null && holding > 0 && (r.boldest === undefined || holding > r.boldest)) r.boldest = holding
      }
      byPerson.set(id, r)
    }
  }
  return [...byPerson.values()]
    .map(({ points, ...r }) => ({
      ...r,
      average: r.hands ? Math.round(points / r.hands) : 0,
      bustRate: r.hands ? Math.round((100 * r.busts) / r.hands) : 0,
      winRate: r.games ? Math.round((100 * r.wins) / r.games) : 0,
    }))
    .sort((a, b) => b.games - a.games || b.wins - a.wins || a.name.localeCompare(b.name))
}

function handsOf(game: Game, playerId: string) {
  return scoredRounds(game).flatMap((round) => (round[playerId] ? [round[playerId]] : []))
}
