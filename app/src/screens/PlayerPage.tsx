import { Dialog } from '@base-ui/react/dialog'
import { type FormEvent, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { useNav } from '../app/nav'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { CheckIcon, ChevronRight } from '../components/icons'
import { HandsChart, ordinal, PositionChart } from '../components/PlayerCharts'
import { HeaderAction, Screen, ScreenHeader } from '../components/Screen'
import { describeCards } from '../entry'
import { isOver } from '../game'
import { loadHistory } from '../history'
import { forgetPerson, type Person } from '../names'
import { mergePeople, otherNamed, renamePerson } from '../people'
import { type PlayerGame, playerRecords } from '../playerStats'

// One player across the games on this phone: their figures, two charts,
// their games, and ways to rename them (merging with whoever already has
// the name) or forget them.
export function PlayerPage() {
  const { personId = '' } = useParams()
  // A fresh page for each person (a merge swaps to the other's).
  return <Player key={personId} personId={personId} />
}

function Player({ personId }: { personId: string }) {
  const { storage, state, dispatch } = useGame()
  const nav = useNav()
  const announce = useAnnounce()
  // Read again after a rename.
  const [, setVersion] = useState(0)
  const [renaming, setRenaming] = useState(false)
  const [merging, setMerging] = useState<Person | null>(null)
  const [forgetting, setForgetting] = useState(false)
  // Set by a merge: this person is gone, and the page is on its way to the other.
  const merged = useRef(false)
  const record = playerRecords(loadHistory(storage)).find((r) => r.id === personId)
  if (!record) return merged.current ? null : <Navigate to="/history/players" replace />

  function rename(name: string) {
    setRenaming(false)
    if (name === record!.name) return
    const other = otherNamed(storage, name, record!.id)
    if (other) {
      setMerging(other)
      return
    }
    renamePerson(storage, record!.id, name)
    dispatch({ type: 'renamePerson', person: record!.id, name })
    announce(`Renamed to ${name}`)
    setVersion((v) => v + 1)
  }

  function merge(into: Person) {
    merged.current = true
    mergePeople(storage, record!.id, into)
    dispatch({ type: 'mergePerson', from: record!.id, to: into.id, name: into.name })
    announce(`Merged with ${into.name}`)
    nav.swap(`/players/${encodeURIComponent(into.id)}`)
  }

  // The game just finished opens on Game over, as from Home.
  const open = (g: PlayerGame) =>
    nav.push(g.id === state.game.id && isOver(state.game) ? '/game-over' : `/history/${g.id}`)

  return (
    <Screen wide>
      <ScreenHeader
        title={record.name}
        sub={`${count(record.games, 'game')} on this device`}
        backLabel="Back to player stats"
        onBack={() => nav.back('/history/players')}
        action={<HeaderAction onClick={() => setRenaming(true)}>Rename</HeaderAction>}
      />

      {/* From 900px the tiles sit beside the charts; the games below both. */}
      <div className="flex flex-col gap-4 wide:grid wide:grid-cols-2 wide:items-start wide:gap-x-12">
        <dl className="m-0 grid grid-cols-3 gap-2">
          <Tile label="Games" value={record.games} />
          <Tile label="Wins" value={record.wins} note={`${record.winRate}%`} banked={record.wins > 0} />
          <Tile label="Average hand" value={record.average} />
          <Tile label="Bust rate" value={`${record.bustRate}%`} />
          <Tile label="Seven bonus" value={record.sevens} />
          <Tile label="Boldest bust" value={record.boldest ?? '–'} />
          <div className="col-span-3 flex flex-col gap-1 rounded-lg border border-track px-3 py-2.5">
            <dt className="text-caption text-muted">Best hand</dt>
            <dd className="m-0 flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-secondary">
                {record.best ? describeCards(record.best.cards) : 'None yet'}
              </span>
              {record.best && (
                <span className="shrink-0 font-display text-list-total leading-none font-semibold">
                  {record.best.score}
                </span>
              )}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-4">
          <Section title="Hands over time">
            <HandsChart hands={record.handScores} />
            <Legend
              items={[
                ['bg-text h-0.5', 'running average'],
                ['bg-danger size-2 rounded-full', 'bust'],
              ]}
            />
          </Section>

          <Section title="Finishing position">
            <PositionChart played={record.played} />
            <Legend items={[['bg-ok size-2 rounded-sm', 'win']]} />
          </Section>
        </div>
      </div>

      <Section title="Games">
        <ul className="m-0 flex list-none flex-col border-t border-track p-0">
          {record.played.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => open(g)}
                className="flex min-h-14 w-full items-center gap-3 border-x-0 border-t-0 border-b border-track bg-transparent py-2 text-left font-sans text-text hover:bg-surface"
              >
                <span className="flex min-w-0 grow flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 truncate text-body font-semibold">
                    {g.won && (
                      <span className="text-ok">
                        <CheckIcon size={14} />
                      </span>
                    )}
                    {g.won ? `Won with ${g.total}` : `${ordinal(g.position)} with ${g.total} · ${g.winners} won`}
                  </span>
                  <span className="truncate text-caption text-muted">
                    {count(g.players, 'player')} · {count(g.rounds, 'round')}
                  </span>
                </span>
                <span className="shrink-0 text-caption text-muted">{day(g.finishedAt)}</span>
                <span className="shrink-0 text-muted">
                  <ChevronRight size={16} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Button className="shrink-0 text-danger" onClick={() => setForgetting(true)}>
        Forget this player
      </Button>

      <RenameDialog open={renaming} onOpenChange={setRenaming} name={record.name} onSave={rename} />
      <ConfirmDialog
        open={merging !== null}
        onOpenChange={(o) => !o && setMerging(null)}
        title={`Merge with the existing ${merging?.name ?? ''}?`}
        description={`${record.name} and ${merging?.name ?? ''} become one player: their games and figures together, under the name ${merging?.name ?? ''}.`}
        cancel="Keep both"
        confirm="Merge"
        onConfirm={() => merging && merge(merging)}
      />
      <ConfirmDialog
        open={forgetting}
        onOpenChange={setForgetting}
        title={`Forget ${record.name}?`}
        description={`${record.name} is no longer suggested when setting up a game. Their finished games stay unless you delete them.`}
        cancel="Keep"
        confirm="Forget"
        onConfirm={() => {
          forgetPerson(storage, record.id)
          announce(`${record.name} forgotten`)
          nav.back('/history/players')
        }}
      />
    </Screen>
  )
}

function RenameDialog({
  open,
  onOpenChange,
  name,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  onSave: (name: string) => void
}) {
  const [value, setValue] = useState(name)
  const trimmed = value.trim()
  function submit(e: FormEvent) {
    e.preventDefault()
    if (trimmed) onSave(trimmed)
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        if (o) setValue(name)
        onOpenChange(o)
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-bg/80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-20 flex w-[min(350px,calc(100vw-40px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-border bg-surface p-4 text-text">
          <Dialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
            Rename {name}
          </Dialog.Title>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-caption font-semibold text-muted">Name</span>
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                enterKeyHint="done"
                className="h-11 rounded-lg border border-border bg-bg px-3.5 font-sans text-body font-medium text-text"
              />
            </label>
            <p className="m-0 text-caption leading-[1.45] text-muted">
              Changes the name everywhere on this device: past games, the game in progress and the names offered in
              setup.
            </p>
            <div className="flex gap-2">
              <Dialog.Close render={<Button className="flex-1" />}>Cancel</Dialog.Close>
              <Button type="submit" variant="primary" className="flex-1" disabled={!trimmed}>
                Save
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex shrink-0 flex-col gap-2">
      <h2 className="m-0 text-caption font-semibold text-muted">{title}</h2>
      {children}
    </section>
  )
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex gap-4 text-caption text-muted" aria-hidden="true">
      {items.map(([swatch, label]) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className={`inline-block w-3 ${swatch}`} />
          {label}
        </span>
      ))}
    </div>
  )
}

// banked: a figure of points or wins kept, in green.
function Tile({
  label,
  value,
  note,
  banked = false,
}: {
  label: string
  value: string | number
  note?: string
  banked?: boolean
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-track px-3 py-2.5">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 flex items-baseline gap-1.5">
        <span className={`font-display text-list-total leading-none font-semibold ${banked ? 'text-ok' : ''}`}>
          {value}
        </span>
        {note && <span className="text-caption text-muted">{note}</span>}
      </dd>
    </div>
  )
}

const count = (n: number, word: string) => `${n} ${n === 1 ? word : `${word}s`}`
const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
