import { useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { useNav } from '../app/nav'
import { APP_NAME } from '../appName'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ListRow } from '../components/ListRow'
import { Screen, ScreenHeader } from '../components/Screen'
import { deleteGame, findGame, loadHistory } from '../history'
import { loadNames } from '../names'
import { playerRecords } from '../playerStats'
import { STORAGE_KEY } from '../storage'
import { GameSummary } from './GameOver'

// A past game's result, read only, with Share and Delete.
export function PastGameResult() {
  const { storage } = useGame()
  const { gameId = '' } = useParams()
  const nav = useNav()
  const announce = useAnnounce()
  const [confirming, setConfirming] = useState(false)
  const past = findGame(storage, gameId)
  if (!past) return <Navigate to="/" replace />
  return (
    <GameSummary
      game={past.game}
      date={new Date(past.finishedAt)}
      past
      onBack={() => nav.back('/')}
      backLabel="Back to home"
    >
      <Button variant="bust" onClick={() => setConfirming(true)}>
        Delete game
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this game?"
        description="It goes from the history and the players' records. This cannot be undone."
        cancel="Keep it"
        confirm="Delete game"
        danger
        onConfirm={() => {
          deleteGame(storage, past.id)
          announce('Game deleted.')
          nav.back('/')
        }}
      />
    </GameSummary>
  )
}

// Each player's record across the games in the history.
// Each player's record across the games in the history, and the way to take
// all the data off the phone.
export function Players() {
  const { storage, state } = useGame()
  const nav = useNav()
  const announce = useAnnounce()
  const games = loadHistory(storage)
  const records = playerRecords(games)

  // Everything this app keeps on the phone, as one JSON file.
  function exportAll() {
    const data = {
      app: APP_NAME,
      exportedAt: new Date().toISOString(),
      history: games,
      names: loadNames(storage),
      game: state,
      storageKey: STORAGE_KEY,
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${APP_NAME.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    announce('Data saved to your downloads.')
  }

  return (
    <Screen>
      <ScreenHeader
        title="Player stats"
        sub="Across the finished games on this device. Tap a player for their page."
        backLabel="Back to home"
        onBack={() => nav.back('/')}
      />
      {records.length === 0 ? (
        <p className="m-0 text-secondary text-muted">No finished games yet.</p>
      ) : (
        <div className="flex flex-col">
          <div className="flex justify-end pr-7 pb-1 text-caption text-muted" aria-hidden="true">
            Average hand
          </div>
          <ul className="m-0 flex list-none flex-col border-t border-track p-0">
            {records.map((r) => (
              <ListRow
                key={r.id}
                name={r.name}
                caption={`${count(r.games, 'game')} · ${count(r.wins, 'win')}`}
                total={r.average}
                totalLabel={`average hand ${r.average}`}
                onClick={() => nav.push(`/players/${encodeURIComponent(r.id)}`)}
                chevron
              />
            ))}
          </ul>
        </div>
      )}
      {/* In the flow after the last row, so the list scrolls cleanly. */}
      <Button size="sm" className="shrink-0" onClick={exportAll}>
        Export all data
      </Button>
    </Screen>
  )
}

const count = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`
