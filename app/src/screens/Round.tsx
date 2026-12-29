import { useState } from 'react'
import { Navigate } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { gameScreen, useNav, useNavState } from '../app/nav'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EndGameDialog } from '../components/EndGameDialog'
import { CheckIcon, ChevronRight } from '../components/icons'
import { KeepScreenOnButton } from '../components/KeepScreenOn'
import { Screen, ScreenHeader } from '../components/Screen'
import { describeCards } from '../entry'
import {
  type Hand,
  handScore,
  isOver,
  type Player,
  reducer,
  runningTotals,
  scoredRounds,
  waitingPlayers,
} from '../game'
import { leaders, leadLine } from '../summary'

// D14, the game's own screen while it is played, and its one list of
// players: every player of the round in seating order, big enough to hit
// with a thumb, with this round's state and their total. Hands are scored as
// players go out of the round (bust, stay or frozen), in whatever order that
// happens: a tap opens that player's hand (Entry), saving comes back here,
// and the round's last save ends it. A player already scored opens their
// hand to change it; the list button on a hand opens that player's earlier
// rounds (ChangeHand). The leader's total is green with "Leads" by the name,
// and the line under the title says by how much and how far from the target.
//
// `done`: the round just finished (Round done, D3), the same rows with the
// round's hands, each still open to change, and the next round to start.
// Once the game is over it is the last round again, for Game over's "Change
// a hand": a row opens that player's hands, round by round.
//
// While the round is played, Keep screen on is an icon toggle at the right of
// the app bar (Setup has the same setting as a row, with its line).
export function Round({ done = false }: { done?: boolean }) {
  const { state, dispatch } = useGame()
  const nav = useNav()
  const announce = useAnnounce()
  const navState = useNavState()
  const [ending, setEnding] = useState(false)
  const [bustingRest, setBustingRest] = useState(false)
  const { game, camera } = state
  if (game.phase === 'setup' || game.players.length === 0) return <Navigate to="/" replace />
  // Won, or ended by hand (End game).
  const over = isOver(game)
  if (over && !done) return <Navigate to="/game-over" replace state={navState} />
  // Over, the rounds that count: a game ended by hand counts the round it
  // was ended in.
  const played = over ? scoredRounds(game) : game.rounds
  const finished = played[played.length - 1]
  if (done && !finished) return <Navigate to={over ? '/game-over' : '/round'} replace state={navState} />

  const t = runningTotals(game)
  const n = played.length + (done ? 0 : 1)
  const hands = done ? finished! : game.current
  const waiting = done ? [] : waitingPlayers(game)
  const scored = game.players.length - waiting.length
  const verb = camera ? 'scan' : 'enter'
  // Nobody leads on 0, and once the game is over the result names the winner.
  const lead = leaders(game, t)
  const ahead = lead.total > 0 && !over ? lead.players : []
  const leading = ahead.length > 0 ? leadLine(game, t) : ''
  const rules = game.fixedRounds ? `round ${n} of ${game.fixedRounds}` : `first to ${game.target}`
  const sub = over ? (
    <>
      <div>Tap a player to change one of their hands</div>
      <div>Shown: round {n}, the last</div>
    </>
  ) : done ? (
    leadLine(game, t)
  ) : (
    <>
      <div>
        {scored === 0 && !leading
          ? `Tap a player when they are out of the round to ${verb} their hand · ${rules}`
          : `${scored} of ${game.players.length} scored · ${rules}`}
      </div>
      {leading && <div>{leading}</div>}
    </>
  )

  // Undo moves to wherever it leaves the game: Round done's undo can reopen
  // the round (or end the game again), and once the game is over, undoing
  // the hand that won it goes back to the round it was saved in.
  function undo() {
    const after = gameScreen(reducer(state, { type: 'undo' }).game)
    dispatch({ type: 'undo' })
    announce('Last change undone.')
    if (over && after !== '/game-over') nav.toGame(after)
    else if (done && !over && after !== '/round-done') nav.swap(after)
  }
  const undoButton = (className = '') => (
    <Button className={className} disabled={state.past.length === 0} onClick={undo}>
      Undo last
    </Button>
  )

  return (
    <Screen
      actions={
        over ? (
          <>
            <Button variant="primary" onClick={() => nav.toGame('/game-over')}>
              See the result
            </Button>
            {undoButton()}
          </>
        ) : (
          <>
            {done && (
              <Button variant="primary" onClick={() => nav.swap('/round')}>
                Start round {n + 1}
              </Button>
            )}
            <div className="flex gap-2">
              {undoButton('flex-1')}
              <Button className="flex-1" onClick={() => setEnding(true)}>
                End game
              </Button>
            </div>
          </>
        )
      }
    >
      <ScreenHeader
        title={over ? 'Change a hand' : done ? `Round ${n} done` : `Round ${n}`}
        sub={sub}
        backLabel={over ? 'Back to the result' : 'Back to home'}
        onBack={over ? () => nav.back('/game-over') : nav.home}
        action={done ? undefined : <KeepScreenOnButton />}
      />
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {game.players.map((player) => (
          <RoundRow
            key={player.id}
            player={player}
            hand={hands[player.id]}
            score={hands[player.id] ? handScore(hands[player.id]!, game) : 0}
            total={t[player.id] ?? 0}
            leads={ahead.includes(player)}
            toScore={over ? null : `To ${verb}`}
            onClick={() =>
              nav.push(
                over
                  ? `/hands/${player.id}`
                  : done
                    ? `/hand?player=${player.id}&round=${n}`
                    : `/hand?player=${player.id}`,
              )
            }
          />
        ))}
      </ul>
      {!done && waiting.length > 0 && (
        // Out of the thumb's way, under the list: for a round where everyone
        // still in went bust, from the round's start ("Bust everyone") on. A
        // round ended by seven numbers is not this: the others bank what they
        // hold, so each is scored.
        <Button variant="bust" className="shrink-0 self-start" onClick={() => setBustingRest(true)}>
          {scored === 0 ? 'Bust everyone' : 'Bust the rest'}
        </Button>
      )}
      <ConfirmDialog
        open={bustingRest}
        onOpenChange={setBustingRest}
        title={`Bust ${names(waiting)}?`}
        description="They score nothing this round, and the round ends. You can change any of them after, or undo it."
        cancel="Cancel"
        confirm="Bust them"
        danger
        onConfirm={() => {
          // Round done, or the result when the round leaves someone on the target.
          const after = gameScreen(reducer(state, { type: 'bustRest' }).game)
          dispatch({ type: 'bustRest' })
          announce(`${names(waiting)} bust. Round ${n} done.`)
          nav.swap(after)
        }}
      />
      <EndGameDialog
        open={ending}
        onOpenChange={setEnding}
        description={
          done ? 'The highest total wins.' : 'The highest total wins. Hands not yet scored this round count as nothing.'
        }
        onFinish={() => {
          dispatch({ type: 'endGame' })
          nav.swap('/game-over')
        }}
        onDiscard={() => {
          dispatch({ type: 'discardGame' })
          announce('Game discarded.')
          nav.home()
        }}
      />
    </Screen>
  )
}

// 'Tom, Lena and Sam'.
function names(players: readonly Player[]): string {
  const all = players.map((p) => p.name)
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? '')
}

// One player: still to score is a raised tile with a chevron, the thing to
// do; a scored hand sits flat, ticked green when banked or red when bust,
// its cards small beside the score. The leader's total is green, banked
// points, with "Leads" by the name so the colour is not alone in saying so.
function RoundRow({
  player,
  hand,
  score,
  total,
  leads,
  toScore,
  onClick,
}: {
  player: Player
  hand: Hand | undefined
  score: number
  total: number
  leads: boolean
  // What a row with no hand says while the round is played ('To scan');
  // null once the game is over, when a game ended by hand mid-round leaves
  // a row with no hand: not scored, flat, nothing to do.
  toScore: string | null
  onClick: () => void
}) {
  const cards = hand ? describeCards(hand.cards) : ''
  const todo = !hand && toScore !== null
  const missing = toScore ?? 'Not scored'
  const state = !hand ? missing.toLowerCase() : hand.bust ? 'bust' : `+${score} this round`
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-label={`${player.name}, ${state}, total ${total}${leads ? ', leads' : ''}`}
        className={`flex min-h-16 w-full items-center gap-3 rounded-lg px-4 py-2.5 text-left font-sans text-text transition-colors duration-150 ${
          todo
            ? 'border border-border bg-surface hover:border-border-dashed'
            : 'border border-transparent bg-transparent hover:bg-surface'
        }`}
      >
        <span className="flex min-w-0 grow flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="truncate text-name font-semibold">{player.name}</span>
            {leads && <span className="shrink-0 text-caption font-semibold text-ok">Leads</span>}
          </span>
          <span
            className={`flex min-w-0 items-center gap-1 text-caption ${
              !hand ? (todo ? 'font-semibold text-warn' : 'text-muted') : hand.bust ? 'text-danger' : 'text-ok'
            }`}
          >
            {hand && !hand.bust && <CheckIcon size={12} />}
            <span className="shrink-0">{!hand ? missing : hand.bust ? 'Bust' : `+${score}`}</span>
            {cards && <span className="truncate text-muted">&nbsp;· {cards}</span>}
          </span>
        </span>
        <span
          className={`font-display text-list-total leading-none font-semibold ${leads ? 'text-ok' : ''}`}
          aria-hidden="true"
        >
          {total}
        </span>
        {/* A row with nothing to do keeps the chevron's room, so the totals line up. */}
        <span className={`shrink-0 text-muted ${todo ? '' : 'invisible'}`} aria-hidden="true">
          <ChevronRight size={16} />
        </span>
      </button>
    </li>
  )
}
