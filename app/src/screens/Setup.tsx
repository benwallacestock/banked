import { Collapsible } from '@base-ui/react/collapsible'
import { useEffect, useRef, useState } from 'react'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { useNav } from '../app/nav'
import { Button } from '../components/Button'
import { ChevronRight, CloseIcon, GripIcon } from '../components/icons'
import { KeepScreenOn } from '../components/KeepScreenOn'
import { NameField } from '../components/NameField'
import { Screen, ScreenHeader } from '../components/Screen'
import { useReorder } from '../components/useReorder'
import {
  DEFAULT_SEVEN_BONUS,
  DEFAULT_TARGET,
  MAX_FIXED_ROUNDS,
  MAX_TARGET,
  MIN_TARGET,
  newPlayerId,
  type Player,
  parseTarget,
} from '../game'
import { legacyPersonId, newPersonId, sameName } from '../identity'
import { loadNames, matchNames, type Person, rememberPeople } from '../names'
import { knownPeople } from '../people'
import { warmDetector } from '../scan/detector'
import { rulesLine } from '../summary'

const MIN_PLAYERS = 2

// D6. Starts with two empty seats, each offering the names remembered from
// earlier games as it is typed in (Rematch on Game over plays again with the
// same people). Setup left unfinished comes back as it was. The last
// game's rules and camera choice carry over as the defaults.
export function Setup() {
  const { state, dispatch, storage, setupDraft } = useGame()
  const nav = useNav()
  const [draft] = useState(() => setupDraft.current)
  const [players, setPlayers] = useState<Player[]>(
    () => draft?.players ?? Array.from({ length: MIN_PLAYERS }, () => ({ id: newPlayerId(), name: '' })),
  )
  const last = state.game.players.length > 0 ? state.game : undefined
  const [camera, setCamera] = useState(draft?.camera ?? state.camera)
  // The last game's target, or 200; a whole number from 50 to 1000.
  const [targetText, setTargetText] = useState(draft?.targetText ?? String(last?.target ?? DEFAULT_TARGET))
  const target = parseTarget(targetText)
  // Game rules: the last game's, or the defaults.
  const [fixed, setFixed] = useState(draft?.fixed ?? Boolean(last?.fixedRounds))
  const [roundsText, setRoundsText] = useState(draft?.roundsText ?? String(last?.fixedRounds ?? 5))
  const rounds = parseRounds(roundsText)
  const [bonus, setBonus] = useState(draft?.bonus ?? last?.sevenBonus ?? DEFAULT_SEVEN_BONUS)
  // Kept as it changes, for coming straight back.
  useEffect(() => {
    setupDraft.current = { players, camera, targetText, fixed, roundsText, bonus }
  }, [players, camera, targetText, fixed, roundsText, bonus, setupDraft])
  // The target only matters when play goes on until someone reaches it.
  const ready = fixed ? rounds !== null : target !== null
  // Names from earlier games on this device, most recent first.
  const [known] = useState(() => loadNames(storage))
  // Everyone this device knows, so a name already played keeps its person.
  const [people] = useState(() => knownPeople(storage))
  // The person a seat was filled with (a remembered name picked), while the
  // seat still has that name.
  const attached = useRef(new Map<string, Person>())
  const focusId = useRef<string | null>(null)
  const handles = useRef(new Map<string, HTMLButtonElement>())
  // After a move by keys, the moved row's handle keeps the focus.
  const handleFocus = useRef<string | null>(null)
  const announce = useAnnounce()

  // Moves a seat, and says where it went.
  function moveSeat(from: number, to: number) {
    if (to < 0 || to >= players.length || from === to) return
    const moved = players[from]!
    setPlayers((all) => {
      const next = [...all]
      const [p] = next.splice(from, 1)
      next.splice(to, 0, p!)
      return next
    })
    handleFocus.current = moved.id
    announce(`${seatName(moved)}, position ${to + 1} of ${players.length}`)
  }
  const reorder = useReorder(
    players.map((p) => p.id),
    moveSeat,
  )

  useEffect(() => {
    if (!handleFocus.current) return
    const el = handles.current.get(handleFocus.current)
    handleFocus.current = null
    if (el && document.activeElement !== el) el.focus()
  })
  const inputs = useRef(new Map<string, HTMLInputElement>())

  // The model loads while players are named, so the first scan is ready.
  useEffect(() => {
    if (camera) warmDetector()
  }, [camera])

  useEffect(() => {
    if (!focusId.current) return
    inputs.current.get(focusId.current)?.focus()
    focusId.current = null
  })

  // Each seat's person: the one it was filled with, else whoever already
  // goes by the name, else someone new. Unnamed seats are "Player 3" by name.
  function personFor(seatId: string, name: string, typed: boolean): string {
    const was = attached.current.get(seatId)
    if (was && sameName(was.name, name)) return was.id
    if (!typed) return legacyPersonId(name)
    return people.find((p) => sameName(p.name, name))?.id ?? newPersonId()
  }

  function start() {
    const named = players.map((p, i) => {
      const name = p.name.trim() || `Player ${i + 1}`
      return { id: p.id, name, person: personFor(p.id, name, Boolean(p.name.trim())) }
    })
    if (!ready) return
    dispatch({
      type: 'begin',
      players: named,
      camera,
      target: target ?? last?.target ?? DEFAULT_TARGET,
      fixedRounds: fixed ? (rounds ?? undefined) : undefined,
      sevenBonus: bonus,
    })
    rememberPeople(
      storage,
      named.map((p) => ({ id: p.person, name: p.name })),
    )
    nav.swap('/round')
  }

  // A remembered name picked for a seat; the focus moves on to the next
  // empty seat, if there is one.
  function choose(id: string, name: string) {
    const at = players.findIndex((p) => p.id === id)
    const next = [...players.slice(at + 1), ...players.slice(0, at)].find((p) => !p.name.trim())
    setPlayers((all) => all.map((p) => (p.id === id ? { ...p, name } : p)))
    const person = people.find((p) => sameName(p.name, name))
    if (person) attached.current.set(id, person)
    if (next) focusId.current = next.id
    else inputs.current.get(id)?.blur()
  }

  return (
    <Screen
      actions={
        <Button variant="primary" onClick={start} disabled={!ready}>
          Start game
        </Button>
      }
    >
      <ScreenHeader title="New game" backLabel="Back to home" onBack={() => nav.back('/')} />
      {/* 8px between seats, 12 before Add player, 24 before the next section. */}
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 p-0 text-caption font-semibold text-muted">Players, in seating order</legend>
        {players.map((player, i) => {
          const dragged = reorder.drag?.id === player.id
          const dy = reorder.offset(player.id, i)
          return (
            <div
              key={player.id}
              ref={reorder.rowRef(player.id)}
              className={`relative flex gap-1.5 ${dragged ? 'z-10' : 'transition-transform duration-150 motion-reduce:transition-none'}`}
              style={dy ? { transform: `translateY(${dy}px)` } : undefined}
            >
              <button
                type="button"
                ref={(el) => {
                  if (el) handles.current.set(player.id, el)
                  else handles.current.delete(player.id)
                }}
                aria-label={`Move ${seatName(player)}, position ${i + 1} of ${players.length}`}
                aria-describedby="move-help"
                onKeyDown={(e) => {
                  const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
                  if (!by) return
                  e.preventDefault()
                  moveSeat(i, i + by)
                }}
                {...reorder.handle(player.id)}
                className={`-ml-3 flex h-11 w-11 shrink-0 cursor-grab items-center justify-center rounded-lg border bg-transparent p-0 transition-colors duration-150 ${
                  dragged ? 'cursor-grabbing border-text text-text' : 'border-transparent text-muted'
                }`}
              >
                <GripIcon />
              </button>
              <NameField
                inputRef={(el) => {
                  if (el) inputs.current.set(player.id, el)
                  else inputs.current.delete(player.id)
                }}
                label={`Player ${i + 1}`}
                value={player.name}
                matches={matchNames(
                  known,
                  player.name,
                  players.filter((p) => p.id !== player.id).map((p) => p.name),
                )}
                onChange={(name) => setPlayers((all) => all.map((p) => (p.id === player.id ? { ...p, name } : p)))}
                onChoose={(name) => choose(player.id, name)}
                highlighted={dragged}
              />
              <button
                type="button"
                aria-label={`Remove ${player.name.trim() || `player ${i + 1}`}`}
                disabled={players.length <= MIN_PLAYERS}
                onClick={() => setPlayers((all) => all.filter((p) => p.id !== player.id))}
                className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-transparent p-0 text-muted transition-colors duration-150 disabled:opacity-35"
              >
                <CloseIcon />
              </button>
            </div>
          )
        })}
        <p id="move-help" className="sr-only">
          Drag to change the seating order, or use the up and down arrow keys.
        </p>
        <Button
          className="mt-1 w-full"
          onClick={() => {
            const id = newPlayerId()
            focusId.current = id
            setPlayers((all) => [...all, { id, name: '' }])
          }}
        >
          Add player
        </Button>
      </fieldset>
      <fieldset className="m-0 mt-2 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-caption font-semibold text-muted">Score hands by</legend>
        <div className="grid grid-cols-2 gap-2">
          <ModeOption label="Camera scan" checked={camera} onSelect={() => setCamera(true)} />
          <ModeOption label="Tapping cards" checked={!camera} onSelect={() => setCamera(false)} />
        </div>
        <p className="m-0 text-caption leading-[1.45] text-muted">
          The keypad is always there for fixes, and you can turn the camera on or off during the game.
        </p>
      </fieldset>
      <KeepScreenOn className="mt-2" />
      <GameRules
        targetText={targetText}
        onTargetText={setTargetText}
        target={target}
        fixed={fixed}
        onFixed={setFixed}
        roundsText={roundsText}
        onRoundsText={setRoundsText}
        rounds={rounds}
        bonus={bonus}
        onBonus={setBonus}
      />
    </Screen>
  )
}

function ModeOption({ label, checked, onSelect }: { label: string; checked: boolean; onSelect: () => void }) {
  return (
    <label
      className={`flex h-13 items-center gap-2.5 rounded-lg text-button font-semibold transition-colors duration-150 ${
        checked ? 'border-2 border-text bg-surface px-[13px]' : 'border border-border px-3.5'
      }`}
    >
      <input type="radio" name="mode" checked={checked} onChange={onSelect} className="m-0 size-5 accent-text" />
      {label}
    </label>
  )
}

const BONUSES = [0, 5, 10, 15, 20, 25, 30]

export function parseRounds(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null
  const n = Number(text.trim())
  return n >= 1 && n <= MAX_FIXED_ROUNDS ? n : null
}

interface GameRulesProps {
  targetText: string
  onTargetText: (text: string) => void
  target: number | null
  fixed: boolean
  onFixed: (fixed: boolean) => void
  roundsText: string
  onRoundsText: (text: string) => void
  rounds: number | null
  bonus: number
  onBonus: (bonus: number) => void
}

const NUMBER_INPUT =
  'h-11 w-32 rounded-lg border border-border bg-surface px-3.5 font-sans text-body font-medium text-text [appearance:textfield] aria-invalid:border-danger [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

// Every rule in one section, closed by default, with the rules in one line
// on the closed row so they can be read without opening it.
function GameRules(props: GameRulesProps) {
  const { targetText, onTargetText, target, fixed, onFixed, roundsText, onRoundsText, rounds, bonus, onBonus } = props
  const invalid = fixed ? rounds === null : target === null
  const summary = invalid
    ? 'Check the rules'
    : rulesLine({ target: target ?? 0, fixedRounds: fixed ? (rounds ?? undefined) : undefined, sevenBonus: bonus })
  return (
    <Collapsible.Root defaultOpen={invalid} className="flex flex-col rounded-lg border border-border">
      <Collapsible.Trigger className="group flex min-h-14 items-center gap-3 rounded-lg border-0 bg-transparent px-3.5 py-2 text-left font-sans text-text">
        <span className="flex min-w-0 grow flex-col gap-0.5">
          <span className="text-body font-semibold">Game rules</span>
          <span className={`text-caption ${invalid ? 'text-danger' : 'text-muted'}`}>{summary}</span>
        </span>
        <span className="shrink-0 text-muted transition-transform duration-150 group-data-[panel-open]:rotate-90">
          <ChevronRight size={16} />
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel className="flex flex-col gap-4 border-t border-track px-3.5 pt-3.5 pb-4">
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-caption font-semibold text-muted">The game ends</legend>
          <RuleOption label="Play until someone reaches the score" checked={!fixed} onSelect={() => onFixed(false)} />
          <RuleOption label="Play a fixed number of rounds" checked={fixed} onSelect={() => onFixed(true)} />
        </fieldset>
        {fixed ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rounds" className="text-caption font-semibold text-muted">
              Rounds
            </label>
            <input
              id="rounds"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_FIXED_ROUNDS}
              step={1}
              value={roundsText}
              onChange={(e) => onRoundsText(e.target.value)}
              aria-invalid={rounds === null}
              aria-describedby="rounds-help"
              className={NUMBER_INPUT}
            />
            <p id="rounds-help" className={`m-0 text-caption ${rounds === null ? 'text-danger' : 'text-muted'}`}>
              {rounds === null ? `A whole number from 1 to ${MAX_FIXED_ROUNDS}` : 'The highest total wins.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="target" className="text-caption font-semibold text-muted">
              Play to
            </label>
            <input
              id="target"
              type="number"
              inputMode="numeric"
              min={MIN_TARGET}
              max={MAX_TARGET}
              step={1}
              value={targetText}
              onChange={(e) => onTargetText(e.target.value)}
              aria-invalid={target === null}
              aria-describedby={target === null ? 'target-error' : undefined}
              className={NUMBER_INPUT}
            />
            {target === null && (
              <p id="target-error" className="m-0 text-caption text-danger">
                A whole number from {MIN_TARGET} to {MAX_TARGET}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="bonus" className="text-caption font-semibold text-muted">
            Seven-number bonus
          </label>
          <select
            id="bonus"
            value={bonus}
            onChange={(e) => onBonus(Number(e.target.value))}
            className="h-11 w-32 rounded-lg border border-border bg-surface px-3 font-sans text-body font-medium text-text"
          >
            {BONUSES.map((b) => (
              <option key={b} value={b}>
                {b === 0 ? 'None' : `+${b}`}
              </option>
            ))}
          </select>
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}

function RuleOption({ label, checked, onSelect }: { label: string; checked: boolean; onSelect: () => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-secondary font-medium">
      <input
        type="radio"
        name="ends"
        checked={checked}
        onChange={onSelect}
        className="m-0 size-5 shrink-0 accent-text"
      />
      {label}
    </label>
  )
}

// A seat's name for a screen reader: the name typed, or "unnamed player".
function seatName(player: Player): string {
  return player.name.trim() || 'Unnamed player'
}
