import { type ReactNode, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { useInstallState } from '../app/install'
import { useNav } from '../app/nav'
import { usePersisted } from '../app/persist'
import { applyUpdate, useUpdateReady } from '../app/update'
import { APP_NAME, TAGLINE } from '../appName'
import { DisplayLockup, Lockup } from '../brand/Logo'
import { BUILD, describeBuild } from '../build'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { IconButton } from '../components/IconButton'
import { InstallButton } from '../components/Install'
import { ChevronRight, CloseIcon } from '../components/icons'
import { COLUMN, HeaderAction, TOP, WIDE_COLUMN } from '../components/Screen'
import { type Game, isOver, runningTotals, scoredRounds, winners } from '../game'
import { deleteGame, loadHistory, type PastGame, recordGame } from '../history'
import { addSampleData, removeSampleData } from '../sample'
import { gameStats } from '../stats'
import { listNames, progressLine } from '../summary'

// D5, shown on launch. Top to bottom: the name; the game in progress with
// Continue game, and Start a new game; three figures
// from the history and Player stats; and every past game, newest first, each
// opening its result (where it can be deleted). On a first launch, what the
// app does and how.

// What Home says when there is nothing yet: no game, no history.
export const INTRO = 'Keep score for your card game. Tap the cards in, or scan them with the camera.'

export const HOW_IT_WORKS = [
  'Tap or scan each player’s hand at the end of a round.',
  'It adds up the scores as you go.',
  'The first to the target wins.',
]

// Past games are grouped by month once there are more than this many.
const GROUP_AFTER = 10

export function Home() {
  const { state, storage } = useGame()
  const nav = useNav()
  const announce = useAnnounce()
  const [confirming, setConfirming] = useState(false)
  const { game } = state
  // The game just finished is in the history before Home reads it (the
  // provider records it too, but only after this first render).
  const [history, setHistory] = useState(() => {
    if (isOver(game)) recordGame(storage, game)
    return loadHistory(storage)
  })
  const inProgress = game.phase === 'playing' && !isOver(game) && game.players.length > 0
  const first = !inProgress && history.length === 0
  const start = () => (inProgress ? setConfirming(true) : nav.push('/setup'))
  // Opened by the New game shortcut (src/boot.ts): as the button, once.
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (new URLSearchParams(location.search).get('start') !== 'new') return
    navigate('/', { replace: true })
    start()
  }, [])
  // The game just finished opens on Game over, where Rematch is.
  const open = (past: PastGame) => nav.push(past.id === game.id && isOver(game) ? '/game-over' : `/history/${past.id}`)

  return (
    // Nothing shrinks: a long Home scrolls instead.
    <main className="h-dvh overflow-y-auto bg-bg text-text">
      {/* From 900px with a history, two panes: the game and its actions on
          the left, the figures and past games on the right. */}
      <div
        className={`flex min-h-full flex-col gap-6 px-safe ${TOP} pb-safe [&>*]:shrink-0 ${history.length > 0 ? WIDE_COLUMN : COLUMN}`}
      >
        <div
          className={`flex flex-col gap-6 ${history.length > 0 ? 'wide:grid wide:grid-cols-[minmax(360px,5fr)_minmax(0,7fr)] wide:items-start wide:gap-x-12' : ''}`}
        >
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              {/* The logo's one home in the app: the mark as the B on a first
            launch, where there is room; the mark beside the word after. */}
              <div className={`flex flex-col ${first ? 'gap-3' : ''}`}>
                <h1 className="m-0 leading-none">{first ? <DisplayLockup height={44} /> : <Lockup height={30} />}</h1>
                {first && <p className="m-0 text-caption text-muted">{TAGLINE}</p>}
              </div>
              {first && <p className="m-0 text-body leading-[1.45] text-muted">{INTRO}</p>}
            </div>

            <UpdateRow />

            <div className="flex flex-col gap-2">
              {inProgress && <InProgress game={game} onContinue={() => nav.push('/round')} />}
              <Button variant={inProgress ? 'secondary' : 'primary'} onClick={start}>
                Start a new game
              </Button>
            </div>

            {first && <HowItWorks />}
            {history.length > 0 && <InstallRow />}
          </div>

          {history.length > 0 && (
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <Figures history={history} />
                <Button size="sm" onClick={() => nav.push('/history/players')}>
                  Player stats
                </Button>
              </div>
              <PastGames
                history={history}
                onOpen={open}
                onDelete={(past) => {
                  deleteGame(storage, past.id)
                  setHistory(loadHistory(storage))
                  announce('Game deleted.')
                }}
              />
            </div>
          )}
        </div>

        {/* The foot at the bottom on a phone; under the content on a bigger
            screen, not a window away. */}
        <div className="grow col:hidden" />
        <Foot onSample={() => setHistory(loadHistory(storage))} hasScores={history.length > 0 || inProgress} />
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Start a new game?"
        description="The game in progress will be lost."
        cancel="Keep playing"
        confirm="Start new game"
        onConfirm={() => nav.push('/setup')}
      />
    </main>
  )
}

// "Maya leads on 184" for a game in progress, the banked figure in green.
function leaderLine(game: Game): ReactNode {
  const t = runningTotals(game)
  const best = Math.max(0, ...game.players.map((p) => t[p.id] ?? 0))
  if (best === 0) return 'No scores yet'
  const lead = game.players.filter((p) => t[p.id] === best)
  return (
    <>
      {listNames(lead)} {lead.length === 1 ? 'leads' : 'lead'} on <span className="text-ok">{best}</span>
    </>
  )
}

function InProgress({ game, onContinue }: { game: Game; onContinue: () => void }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-caption font-semibold text-muted">Game in progress</h2>
        <div className="font-display text-panel-title leading-[1.2] font-semibold">
          Round {game.rounds.length + 1} · {leaderLine(game)}
        </div>
        <p className="m-0 text-secondary leading-[1.45] text-muted">{progressLine(game)}</p>
      </div>
      <Button variant="primary" onClick={onContinue}>
        Continue game
      </Button>
    </section>
  )
}

function HowItWorks() {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-caption font-semibold text-muted">How it works</h2>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {HOW_IT_WORKS.map((line, i) => (
          <li key={line} className="flex gap-3 text-secondary leading-[1.45]">
            <span className="w-4 shrink-0 font-display font-semibold text-muted">{i + 1}</span>
            {line}
          </li>
        ))}
      </ol>
    </section>
  )
}

// Games, hands scored and busts across the history.
function Figures({ history }: { history: PastGame[] }) {
  let hands = 0
  let busts = 0
  for (const { game } of history)
    for (const round of scoredRounds(game))
      for (const hand of Object.values(round)) {
        hands += 1
        if (hand.bust) busts += 1
      }
  return (
    <dl className="m-0 grid grid-cols-3 gap-2">
      <Tile label="Games" value={history.length} />
      <Tile label="Hands scored" value={hands} />
      <Tile label="Busts" value={busts} />
    </dl>
  )
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-track px-3 py-2.5">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 font-display text-list-total leading-none font-semibold">{value}</dd>
    </div>
  )
}

// "Jon won with 214" over "5 players · 6 rounds · Tom 206" (the runner-up).
export function pastGameLines(past: PastGame): { title: string; detail: string } {
  const { game } = past
  const stats = gameStats(game)
  const won = winners(game)
  const top = stats.ranked[0]?.total ?? 0
  const title =
    won.length > 1 ? `${listNames(won)} shared the win on ${top}` : `${won[0]?.name ?? 'Nobody'} won with ${top}`
  const runnerUp = stats.ranked.find((r) => !won.some((w) => w.id === r.player.id))
  const parts = [
    `${game.players.length} players`,
    `${stats.rounds} ${stats.rounds === 1 ? 'round' : 'rounds'}`,
    ...(runnerUp ? [`${runnerUp.player.name} ${runnerUp.total}`] : []),
  ]
  return { title, detail: parts.join(' · ') }
}

const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const month = (at: number) => new Date(at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

function PastGames({
  history,
  onOpen,
  onDelete,
}: {
  history: PastGame[]
  onOpen: (past: PastGame) => void
  onDelete: (past: PastGame) => void
}) {
  // Edit puts a Delete button on each row (no swipe), Done takes them away.
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState<PastGame | null>(null)
  // Newest first, under month labels once the list is long.
  const groups: { label: string | null; games: PastGame[] }[] = []
  for (const past of history) {
    const label = history.length > GROUP_AFTER ? month(past.finishedAt) : null
    const group = groups.at(-1)
    if (group && group.label === label) group.games.push(past)
    else groups.push({ label, games: [past] })
  }
  const row = 'flex min-h-14 w-full items-center gap-3 border-x-0 border-t-0 border-b border-track bg-transparent py-2'
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-caption font-semibold text-muted">Past games</h2>
        <HeaderAction onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</HeaderAction>
      </div>
      {groups.map((group) => (
        <div key={group.label ?? 'all'} className="flex flex-col">
          {group.label && <h3 className="m-0 pt-3 pb-1 text-caption font-medium text-muted">{group.label}</h3>}
          <ul className="m-0 flex list-none flex-col border-t border-track p-0">
            {group.games.map((past) => {
              const { title, detail } = pastGameLines(past)
              const lines = (
                <span className="flex min-w-0 grow flex-col gap-0.5">
                  <span className="truncate text-body font-semibold">{title}</span>
                  <span className="truncate text-caption text-muted">{detail}</span>
                </span>
              )
              return (
                <li key={past.id}>
                  {editing ? (
                    <div className={`${row} pr-0`}>
                      {lines}
                      <span className="shrink-0 text-caption text-muted">{day(past.finishedAt)}</span>
                      <button
                        type="button"
                        aria-label={`Delete ${title}, ${day(past.finishedAt)}`}
                        onClick={() => setDeleting(past)}
                        className="flex h-12 shrink-0 items-center rounded-lg border border-border bg-transparent px-3 font-sans text-button font-semibold text-danger"
                      >
                        Delete
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpen(past)}
                      className={`${row} text-left font-sans text-text hover:bg-surface`}
                    >
                      {lines}
                      <span className="shrink-0 text-caption text-muted">{day(past.finishedAt)}</span>
                      <span className="shrink-0 text-muted">
                        <ChevronRight size={16} />
                      </span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this game?"
        description="It goes from the history and the players' records. This cannot be undone."
        cancel="Keep it"
        confirm="Delete game"
        danger
        onConfirm={() => deleting && onDelete(deleting)}
      />
    </section>
  )
}

// A new version, waiting for the player to take it (src/app/update.ts).
function UpdateRow() {
  const ready = useUpdateReady()
  if (!ready) return null
  return (
    <section aria-label="Update" className="flex items-center gap-2 border-y border-track py-1.5 pl-0.5">
      <p className="m-0 grow text-secondary leading-[1.4] text-muted">A new version is ready</p>
      <Button size="sm" className="shrink-0" onClick={() => void applyUpdate()}>
        Reload
      </Button>
    </section>
  )
}

// Whether Home still offers installing: 'dismissed' or 'installed' ends it.
export const INSTALL_ROW_KEY = 'banked:install-row'

// Installing, offered once and quietly: a row on Home from the first
// finished game, until it is dismissed or the app is installed.
function InstallRow() {
  const { storage } = useGame()
  const { installed } = useInstallState()
  const [ended, setEnded] = useState(() => {
    try {
      return storage?.getItem(INSTALL_ROW_KEY) != null
    } catch {
      return false
    }
  })
  const end = (why: 'dismissed' | 'installed') => {
    try {
      storage?.setItem(INSTALL_ROW_KEY, why)
    } catch {
      // Storage blocked: it is offered again next time.
    }
    setEnded(true)
  }
  useEffect(() => {
    if (installed && !ended) end('installed')
  })
  if (installed || ended) return null
  return (
    <section aria-label="Install" className="flex items-center gap-2 border-y border-track py-1.5 pl-0.5">
      <p className="m-0 grow text-secondary leading-[1.4] text-muted">
        Install {APP_NAME} for quicker starts and offline play
      </p>
      <InstallButton size="sm" className="shrink-0">
        Install
      </InstallButton>
      <IconButton plain aria-label="Not now" onClick={() => end('dismissed')}>
        <CloseIcon />
      </IconButton>
    </section>
  )
}

// The foot: the offline line, and in the phone build the build stamp and
// the sample data controls.
function Foot({ onSample, hasScores }: { onSample: () => void; hasScores: boolean }) {
  const { storage } = useGame()
  const { installed } = useInstallState()
  const persisted = usePersisted()
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-caption leading-[1.45] text-muted">
        Works offline. Scores are saved on this device only.
        {/* Only where it is a real risk: a browser tab, not promised. */}
        {hasScores &&
          !installed &&
          persisted === false &&
          ' This browser may clear them if it needs the space; installing the app keeps them safer.'}
      </p>
      {import.meta.env.MODE === 'phone' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="m-0 w-full text-caption text-muted">Build {describeBuild(BUILD)}</p>
          <SmallButton
            onClick={() => {
              addSampleData(storage)
              onSample()
            }}
          >
            Add sample data
          </SmallButton>
          <SmallButton
            onClick={() => {
              removeSampleData(storage)
              onSample()
            }}
          >
            Remove sample data
          </SmallButton>
        </div>
      )}
    </div>
  )
}

// The phone build's own controls: small and quiet.
function SmallButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 items-center rounded-card border border-border bg-transparent px-2 font-sans text-caption font-semibold text-muted"
    >
      {children}
    </button>
  )
}
