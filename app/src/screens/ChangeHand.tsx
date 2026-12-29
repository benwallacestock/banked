import { Navigate, useParams } from 'react-router'
import { useGame } from '../app/GameContext'
import { useNav } from '../app/nav'
import { ListRow } from '../components/ListRow'
import { COLUMN, ScreenHeader } from '../components/Screen'
import { describeCards } from '../entry'
import { type Hand, handScore, runningTotals } from '../game'

// D12. One player's rounds with the cards in each; a row reopens that hand on
// the entry screen. Opened from the list button on that player's hand, or
// from a row of Game over's "Change a hand"; back returns there.
export function ChangeHand() {
  const { state } = useGame()
  const nav = useNav()
  const { playerId } = useParams()
  const { game } = state
  const player = game.players.find((p) => p.id === playerId)
  if (game.phase === 'setup' || !player) return <Navigate to="/" replace />

  const hands: { label: string; hand: Hand; to: string }[] = []
  game.rounds.forEach((round, i) => {
    const hand = round[player.id]
    if (hand) hands.push({ label: `Round ${i + 1}`, hand, to: `/hand?player=${player.id}&round=${i + 1}` })
  })
  const current = game.current[player.id]
  if (current) hands.push({ label: `Round ${game.rounds.length + 1}`, hand: current, to: `/hand?player=${player.id}` })
  const roundCount = game.rounds.length + (current ? 1 : 0)

  return (
    <main className="h-dvh overflow-y-auto bg-bg text-text">
      <div className={`flex flex-col gap-4 px-safe pt-safe pb-safe col:pt-8 tall:pt-16 ${COLUMN}`}>
        <ScreenHeader
          title={`${player.name}'s hands`}
          sub="Tap a round to reopen it on the keypad. Totals update as soon as you save."
          backLabel="Back"
          onBack={() => nav.back('/round')}
        />
        {hands.length === 0 ? (
          <p className="m-0 text-secondary text-muted">No hands saved yet.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col border-t border-track p-0">
            {hands.map(({ label, hand, to }) => (
              <ListRow
                key={label}
                name={label}
                caption={
                  hand.bust
                    ? ['Bust', describeCards(hand.cards)].filter(Boolean).join(' · ')
                    : describeCards(hand.cards) || 'No cards'
                }
                captionTone={hand.bust ? 'danger' : 'muted'}
                total={handScore(hand, game)}
                onClick={() => nav.push(to)}
                chevron
              />
            ))}
          </ul>
        )}
        {roundCount > 0 && (
          <div className="flex items-baseline justify-between">
            <div className="text-secondary text-muted">Total after round {roundCount}</div>
            <div className="font-display text-final leading-none font-bold">{runningTotals(game)[player.id] ?? 0}</div>
          </div>
        )}
      </div>
    </main>
  )
}
