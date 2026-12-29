import { type ReactNode, useState } from 'react'
import { Navigate } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { gameScreen, useNav, useNavState } from '../app/nav'
import { CARDS, type CardName } from '../cards'
import { chartGeometry } from '../chart'
import { Button } from '../components/Button'
import { Chart, LineKey } from '../components/Chart'
import { ActionBar, ScreenHeader, WIDE_COLUMN } from '../components/Screen'
import { type Game, isOver, rules, scoredRounds, winners } from '../game'
import { drawShareImage, shareImage } from '../share/shareImage'
import { gameStats } from '../stats'
import { highlights, rulesLine, winTitle } from '../summary'

// D4. Shown when a round ends with someone on the target or more, or the game is ended.
export function GameOver() {
  const { state, dispatch } = useGame()
  const nav = useNav()
  const navState = useNavState()
  const { game } = state
  // Rematch starts the new game, then moves to its first round. React Router
  // applies a navigation in a transition, after the game's own update, so for
  // a render this screen sees a game that is not over while still on
  // /game-over; the redirect below would then send the player Home ahead of
  // the move. While the rematch starts it shows nothing instead.
  const [rematch, setRematch] = useState(false)
  // A changed hand can reopen the game: then the round it ended on is done.
  // An undo of the hand that won it reopens that round.
  if (!isOver(game)) {
    const to = gameScreen(game)
    return rematch ? null : <Navigate to={to} replace state={to === '/' ? undefined : navState} />
  }
  return (
    <GameSummary
      game={game}
      date={new Date()}
      onBack={nav.home}
      backLabel="Back to home"
      // The last round's players (Round.tsx), each opening their hands.
      onChangeHand={scoredRounds(game).length > 0 ? () => nav.push('/round-done') : undefined}
    >
      <div className="flex gap-2">
        <Button
          className="flex-1"
          onClick={() => {
            setRematch(true)
            dispatch({
              type: 'begin',
              players: game.players,
              camera: state.camera,
              target: game.target,
              ...rules(game),
            })
            nav.swap('/round')
          }}
        >
          Rematch
        </Button>
        <Button className="flex-1" onClick={() => nav.swap('/setup')}>
          New game
        </Button>
      </div>
    </GameSummary>
  )
}

export interface GameSummaryProps {
  game: Game
  // When it ended, for the image.
  date: Date
  // Beside the title, the way back, and what it says.
  onBack: () => void
  backLabel?: string
  // A game from the history: dated, rather than "Game over".
  past?: boolean
  // The quiet link to change a hand; left out for a game in the history.
  onChangeHand?: () => void
  // Actions under Share.
  children?: ReactNode
}

// The result of a game: the title, the chart, three stats, the final scores
// and Share. Game over shows the game just played; the history shows a past
// one, read only.
export function GameSummary({
  game,
  date,
  onBack,
  backLabel = 'Back',
  past = false,
  onChangeHand,
  children,
}: GameSummaryProps) {
  const announce = useAnnounce()
  const [sharing, setSharing] = useState(false)
  const stats = gameStats(game)
  const won = winners(game)
  const title = winTitle(won, stats.ranked[0]?.total ?? 0)
  const geometry = chartGeometry(stats)
  const notes = highlights(stats)
  const subtitle = `${stats.rounds} ${stats.rounds === 1 ? 'round' : 'rounds'} · ${game.players.length} players`
  const rows = Math.ceil(stats.ranked.length / 2)
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

  async function share() {
    setSharing(true)
    try {
      const canvas = await drawShareImage({
        date: day,
        subtitle,
        title,
        geometry,
        stats,
        highlights: notes,
      })
      const outcome = await shareImage(canvas, 'result.png')
      if (outcome === 'downloaded') announce('Image saved to your downloads.')
    } catch {
      announce('Could not make the image.')
    } finally {
      setSharing(false)
    }
  }

  return (
    <main className={`flex h-dvh flex-col bg-bg text-text col:h-auto ${WIDE_COLUMN}`}>
      {/* From 900px the chart sits beside the figures and final scores. */}
      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-safe pt-safe pb-4 col:overflow-visible col:pt-8 tall:pt-16 wide:grid wide:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] wide:content-start wide:gap-x-12">
        <div className="wide:col-span-2">
          <ScreenHeader
            title={title}
            sub={
              <>
                {past ? day : 'Game over'} · {subtitle}
                <div className="text-caption text-muted">{rulesLine(game)}</div>
              </>
            }
            backLabel={backLabel}
            onBack={onBack}
          />
        </div>
        <Chart geometry={geometry} />
        <div className="flex flex-col gap-4">
          <dl className="m-0 flex flex-col border-t border-track">
            {/* The same highlights as the image, each only when it happened. */}
            {notes.map((h) => (
              <Stat key={h.label} label={h.label} detail={h.cards && cardsText(h.cards)}>
                {h.value}
              </Stat>
            ))}
          </dl>
          <section className="flex flex-col gap-1.5">
            <h2 className="m-0 text-caption font-semibold text-muted">Final scores</h2>
            <ol
              className="m-0 grid list-none grid-flow-col grid-cols-2 gap-x-8 p-0"
              style={{ gridTemplateRows: `repeat(${rows}, auto)` }}
            >
              {stats.ranked.map((r, i) => (
                <li key={r.player.id} className="flex items-center justify-between gap-2 text-secondary leading-[26px]">
                  {/* Too many lines for names at their ends: each score is keyed to its line. */}
                  {geometry.legend && <LineKey line={geometry.lines[i]!} />}
                  <span className="grow truncate">
                    <span className="font-display font-semibold">{i + 1}</span> {r.player.name}
                  </span>
                  <b className="font-display text-button font-semibold">{r.total}</b>
                </li>
              ))}
            </ol>
          </section>
          {onChangeHand && (
            // A quiet way back: a misread last hand can decide the winner.
            <Button size="sm" className="self-start" onClick={onChangeHand}>
              Change a hand
            </Button>
          )}
        </div>
      </div>
      <ActionBar>
        <Button variant="primary" disabled={sharing} onClick={() => void share()}>
          Share result as an image
        </Button>
        {children}
      </ActionBar>
    </main>
  )
}

// The best hand's cards as a short line: "12 9 6 +4 ×2".
export function cardsText(cards: readonly CardName[]): string {
  return cards.map((c) => CARDS[c].label).join(' ')
}

function Stat({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 border-b border-track py-1.5 text-secondary">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="m-0 flex flex-col items-end text-right font-semibold">
        {children}
        {/* The best hand's cards, on a line of their own. */}
        {detail && <span className="text-caption font-normal text-muted">{detail}</span>}
      </dd>
    </div>
  )
}
