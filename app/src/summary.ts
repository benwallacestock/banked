import type { CardName } from './cards'
import { type Game, type Player, runningTotals, totals, waitingPlayers } from './game'
import type { GameStats } from './stats'

// The sentences the list screens put under their titles.

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']

// "Five" at the start of a sentence, numerals past twelve.
export function countWord(n: number): string {
  return WORDS[n] ?? String(n)
}

// "Maya", "Maya and Lena", "Maya, Lena and Tom".
export function listNames(players: readonly Player[]): string {
  const names = players.map((p) => p.name)
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// Who holds the highest total, and what it is (no one leads on 0 until
// someone scores: the total is then 0 and every player is listed).
export function leaders(game: Game, t: Record<string, number>): { players: Player[]; total: number } {
  const total = Math.max(0, ...game.players.map((p) => t[p.id] ?? 0))
  return { players: game.players.filter((p) => t[p.id] === total), total }
}

// Home's saved-game panel: "Maya leads on 184. Five hands still to score this round."
export function progressLine(game: Game): string {
  const lead = leaders(game, runningTotals(game))
  const parts: string[] = []
  if (lead.total > 0) {
    const verb = lead.players.length === 1 ? 'leads' : 'lead'
    parts.push(`${listNames(lead.players)} ${verb} on ${lead.total}.`)
  }
  const waiting = waitingPlayers(game).length
  if (waiting === game.players.length) parts.push('No hands scored yet this round.')
  else parts.push(`${countWord(waiting)} ${waiting === 1 ? 'hand' : 'hands'} still to score this round.`)
  return parts.join(' ')
}

// The round screen and Round done: "Maya leads Lena by 21 and is 16 short
// of 200" (the game's target), on the totals given: mid-round, with the
// hands saved so far this round.
export function leadLine(game: Game, t: Record<string, number> = totals(game)): string {
  const ranked = [...game.players].sort((a, b) => (t[b.id] ?? 0) - (t[a.id] ?? 0))
  const lead = leaders(game, t)
  const short = game.target - lead.total
  // Nobody leads on 0: Round done after a first round where everyone bust.
  if (lead.total === 0) return 'Nobody has a point yet'
  if (lead.players.length > 1) return `${listNames(lead.players)} share the lead on ${lead.total}`
  const first = ranked[0]
  const second = ranked[1]
  if (!first) return ''
  const left = (game.fixedRounds ?? 0) - game.rounds.length
  const distance = short > 0 ? `${short} short of ${game.target}` : `past ${game.target}`
  // A fixed number of rounds has no target: the rounds left take its place.
  const tail = game.fixedRounds ? `with ${left} ${left === 1 ? 'round' : 'rounds'} to play` : `and is ${distance}`
  if (!second) return game.fixedRounds ? `${first.name} leads ${tail}` : `${first.name} is ${distance}`
  const by = lead.total - (t[second.id] ?? 0)
  return `${first.name} leads ${second.name} by ${by} ${tail}`
}

// "Maya wins with 206", "Maya and Lena share the win on 206".
export function winTitle(winners: readonly Player[], total: number): string {
  if (winners.length === 1) return `${winners[0]!.name} wins with ${total}`
  return `${listNames(winners)} share the win on ${total}`
}

// What this hand would do, for the entry screen's bottom bar: reach the
// target, take the lead from someone else, or neither.
export function handEffect(game: Game, playerId: string, before: number, after: number): 'reaches' | 'lead' | null {
  if (!game.fixedRounds && before < game.target && after >= game.target) return 'reaches'
  const t = runningTotals(game)
  const others = Math.max(0, ...game.players.filter((p) => p.id !== playerId).map((p) => t[p.id] ?? 0))
  if (game.players.length > 1 && before <= others && after > others) return 'lead'
  return null
}

// The rules in one line, for setup's closed Game rules row and a result:
// "First to 200 · seven-number bonus 15", "5 rounds · seven-number bonus 15".
export function rulesLine(rules: { target: number; fixedRounds?: number; sevenBonus?: number }): string {
  const end = rules.fixedRounds
    ? `${rules.fixedRounds} ${rules.fixedRounds === 1 ? 'round' : 'rounds'}`
    : `First to ${rules.target}`
  return `${end} · seven-number bonus ${rules.sevenBonus ?? 15}`
}

// The game's highlights for Game over and the share image, in the order
// they are worth showing, each only when it happened: no "Lead changes 0",
// no boldest bust without one. The image shows as many as fit.
export interface Highlight {
  label: string
  value: string
  // The best hand's cards, for chips.
  cards?: CardName[]
}

// A comeback worth naming, in points behind the leader.
export const COMEBACK_MIN = 20
// A lead worth naming, in rounds running, in a game of at least LEAD_GAME rounds.
export const LEAD_MIN = 3
const LEAD_GAME = 4

export function highlights(stats: GameStats): Highlight[] {
  const out: Highlight[] = []
  const { biggest, boldest, sevens, comeback, longestLead } = stats
  if (biggest)
    out.push({
      label: 'Biggest round',
      value: `${biggest.player.name}, ${biggest.score} in round ${biggest.round}`,
      cards: biggest.cards,
    })
  if (boldest) out.push({ label: 'Boldest bust', value: `${boldest.player.name}, bust holding ${boldest.holding}` })
  if (sevens.length === 1)
    out.push({ label: 'Seven numbers', value: `${sevens[0]!.player.name} in round ${sevens[0]!.round}` })
  else if (sevens.length > 1) {
    const who = [...new Set(sevens.map((s) => s.player))]
    out.push({
      label: 'Seven numbers',
      value: `${sevens.length} times, ${who.length <= 2 ? listNames(who) : `by ${who.length} players`}`,
    })
  }
  if (comeback && comeback.behind >= COMEBACK_MIN)
    out.push({
      label: 'Comeback',
      value: `${comeback.player.name} was ${comeback.behind} behind after round ${comeback.round}`,
    })
  if (longestLead && longestLead.rounds >= LEAD_MIN && stats.rounds >= LEAD_GAME)
    out.push({ label: 'Longest lead', value: `${longestLead.player.name}, ${longestLead.rounds} rounds running` })
  if (stats.leadChanges > 0) out.push({ label: 'Lead changes', value: String(stats.leadChanges) })
  if (stats.busts > 0) out.push({ label: 'Busts', value: `${stats.busts} of ${stats.hands} hands` })
  return out
}
