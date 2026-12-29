import type { CardName } from './cards'
import { type Game, type Hand, handScore, type Player, runningTotals, scoredRounds, sevenBonus } from './game'
import { scoreHand } from './scoring'

// The numbers on the game-over screen and the share image.

export interface BiggestRound {
  player: Player
  score: number
  // 1-based.
  round: number
  cards: CardName[]
}

// What a bust had on the table before the card that bust it: the hand
// scored without the second copy of each repeated number, as if the player
// had stopped one card earlier. Only a bust whose cards were kept has one.
export function bustHolding(hand: Hand, game?: Pick<Game, 'sevenBonus'>): number | null {
  if (!hand.bust || hand.cards.length === 0) return null
  return scoreHand([...new Set(hand.cards)], { bonus: sevenBonus(game) }).score
}

export interface BoldestBust {
  player: Player
  holding: number
  // 1-based.
  round: number
}

export interface GameStats {
  // Each player's total after each scored round, by player id.
  totalsByRound: Record<string, number[]>
  // Players by final total, highest first; seating order breaks a tie.
  ranked: { player: Player; total: number }[]
  biggest: BiggestRound | undefined
  // The bust that threw away the most.
  boldest: BoldestBust | undefined
  busts: number
  hands: number
  leadChanges: number
  rounds: number
  // The score the game was played to; null for a fixed number of rounds.
  target: number | null
  // Hands with seven numbers (the bonus), in order.
  sevens: { player: Player; round: number }[]
  // The most the winner was behind the leader at the end of a round, if
  // ever (a single winner only).
  comeback: { player: Player; behind: number; round: number } | undefined
  // The most rounds running one player led alone.
  longestLead: { player: Player; rounds: number } | undefined
  // Each player's best hand, busts and average a hand, by player id.
  players: Record<string, { best: number; busts: number; hands: number; average: number }>
}

export function gameStats(game: Game): GameStats {
  const rounds = scoredRounds(game)
  const totalsByRound: Record<string, number[]> = {}
  for (const p of game.players) {
    let total = 0
    totalsByRound[p.id] = rounds.map((round) => {
      const hand = round[p.id]
      total += hand ? handScore(hand, game) : 0
      return total
    })
  }

  let biggest: BiggestRound | undefined
  let boldest: BoldestBust | undefined
  let busts = 0
  let hands = 0
  const sevens: GameStats['sevens'] = []
  const players: GameStats['players'] = {}
  for (const p of game.players) players[p.id] = { best: 0, busts: 0, hands: 0, average: 0 }
  rounds.forEach((round, i) => {
    for (const player of game.players) {
      const hand = round[player.id]
      if (!hand) continue
      hands += 1
      if (hand.bust) busts += 1
      const score = handScore(hand, game)
      const mine = players[player.id]!
      mine.hands += 1
      mine.busts += hand.bust ? 1 : 0
      mine.best = Math.max(mine.best, score)
      mine.average += score
      if (!hand.bust && scoreHand(hand.cards, { bonus: sevenBonus(game) }).breakdown.sevenCardBonus > 0)
        sevens.push({ player, round: i + 1 })
      if (score > 0 && (!biggest || score > biggest.score))
        biggest = { player, score, round: i + 1, cards: [...hand.cards] }
      const holding = bustHolding(hand, game)
      if (holding !== null && holding > 0 && (!boldest || holding > boldest.holding))
        boldest = { player, holding, round: i + 1 }
    }
  })

  for (const p of Object.values(players)) p.average = p.hands ? Math.round(p.average / p.hands) : 0

  const final = runningTotals(game)
  const ranked = game.players
    .map((player) => ({ player, total: final[player.id] ?? 0 }))
    .sort((a, b) => b.total - a.total)

  return {
    totalsByRound,
    ranked,
    biggest,
    boldest,
    busts,
    hands,
    leadChanges: leadChanges(game.players, totalsByRound, rounds.length),
    rounds: rounds.length,
    target: game.fixedRounds ? null : game.target,
    sevens,
    comeback: comeback(ranked, totalsByRound, rounds.length),
    longestLead: longestLead(game.players, totalsByRound, rounds.length),
    players,
  }
}

// The most a sole winner trailed the leader at a round's end.
function comeback(
  ranked: GameStats['ranked'],
  totalsByRound: Record<string, number[]>,
  rounds: number,
): GameStats['comeback'] {
  const [first, second] = ranked
  if (!first || (second && second.total === first.total)) return undefined
  let best: GameStats['comeback']
  for (let r = 0; r < rounds; r++) {
    const lead = Math.max(...ranked.map((p) => totalsByRound[p.player.id]![r]!))
    const behind = lead - totalsByRound[first.player.id]![r]!
    if (behind > 0 && (!best || behind > best.behind)) best = { player: first.player, behind, round: r + 1 }
  }
  return best
}

// The longest run of rounds one player ended leading alone.
function longestLead(
  players: Player[],
  totalsByRound: Record<string, number[]>,
  rounds: number,
): GameStats['longestLead'] {
  let best: GameStats['longestLead']
  let leader: Player | undefined
  let run = 0
  for (let r = 0; r < rounds; r++) {
    const top = Math.max(...players.map((p) => totalsByRound[p.id]![r]!))
    const leaders = players.filter((p) => totalsByRound[p.id]![r] === top)
    const sole = leaders.length === 1 ? leaders[0] : undefined
    run = sole && sole === leader ? run + 1 : sole ? 1 : 0
    leader = sole
    if (leader && (!best || run > best.rounds)) best = { player: leader, rounds: run }
  }
  return best
}
// How often the sole leader changed from one round's end to another's. A tie
// for the lead has no sole leader and changes nothing; the first leader is not
// a change.
function leadChanges(players: Player[], totalsByRound: Record<string, number[]>, rounds: number): number {
  let leader: string | undefined
  let changes = 0
  for (let r = 0; r < rounds; r++) {
    const best = Math.max(...players.map((p) => totalsByRound[p.id]![r]!))
    const leaders = players.filter((p) => totalsByRound[p.id]![r] === best)
    if (leaders.length !== 1) continue
    const id = leaders[0]!.id
    if (leader !== undefined && id !== leader) changes += 1
    leader = id
  }
  return changes
}
