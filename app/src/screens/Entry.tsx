import { useEffect, useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { useAnnounce } from '../app/Announcer'
import { type Draft, useGame } from '../app/GameContext'
import { SHORT, useMedia } from '../app/media'
import { useNav, useNavState } from '../app/nav'
import { CARD_CLASSES, CARDS, type CardName } from '../cards'
import { BottomBar } from '../components/BottomBar'
import { Button } from '../components/Button'
import { CameraBlocked, CameraStrip } from '../components/CameraStrip'
import { Confetti, CountUp, prefersStill, useSevenCelebration } from '../components/Celebration'
import { IconButton } from '../components/IconButton'
import { CameraIcon, CheckIcon, TorchIcon } from '../components/icons'
import type { KeyState } from '../components/Key'
import { Keypad } from '../components/Keypad'
import { PhoneOptions } from '../components/PhoneOptions'
import { type HeaderCaption, PlayerHeader } from '../components/PlayerHeader'
import { ScannerOffline, ScannerProgress, useShowProgress } from '../components/ScannerLoading'
import { COLUMN } from '../components/Screen'
import { StatusChip } from '../components/StatusChip'
import { useDialogOpen } from '../components/useDialogOpen'
import {
  bustingPair,
  canSave,
  countsOf,
  describeCovered,
  describePair,
  handFromCounts,
  MAX_NUMBERS,
  maxCount,
  nextCount,
  numberCount,
  working,
} from '../entry'
import {
  type Action,
  type AppState,
  type Game,
  handScore,
  isOver,
  nextToScore,
  type Player,
  reducer,
  runningTotals,
  sevenBonus,
  waitingPlayers,
} from '../game'
import { handKey } from '../scan/relabel'
import { repeatText, scanCounts, scanKeys } from '../scan/session'
import { scanStatus } from '../scan/status'
import { type Scanner, useScanner } from '../scan/useScanner'
import { scoreHand } from '../scoring'
import { handEffect } from '../summary'

// D7, D8, D9 (and D1, D2, D10 with the camera). /hand?player=<id> enters that
// player's hand for the current round, opened from the round screen (Round.tsx)
// when that player is out; a hand already saved this round reopens to be
// changed. &round=<n> changes their hand in finished round n instead.
export function Entry() {
  const { state } = useGame()
  const [params] = useSearchParams()
  const { game } = state
  const roundParam = params.get('round')
  const round = roundParam === null ? undefined : Number(roundParam) - 1
  // Changing a saved hand, the camera reads the cards again (EntryHand);
  // changing a finished round is otherwise tap only.
  const [rescan, setRescan] = useState(false)
  const navState = useNavState()
  // Nothing is read under a dialog.
  const dialogOpen = useDialogOpen()
  const asked = params.get('player')
  // While the hand shows as bust the camera is off, its place kept (EntryHand
  // says, from its first effect; until then a saved bust reopened is one), so
  // nothing reads or locks a bust hand and the phone saves the battery.
  const [bustShown, setBustShown] = useState<boolean | null>(null)
  const stored = asked === null ? undefined : (round === undefined ? game.current : game.rounds[round])?.[asked]
  const bust = bustShown ?? stored?.bust === true
  const scanner = useScanner(
    game.phase === 'playing' &&
      !dialogOpen &&
      !bust &&
      (rescan || (state.camera && round === undefined && !isOver(game))),
  )
  if (game.phase !== 'playing' || game.players.length === 0) return <Navigate to="/" replace />

  // Redirects keep this screen's way back (nav.tsx).
  if (round !== undefined && !game.rounds[round]) return <Navigate to="/round" replace state={navState} />

  // No player named (an old link): the first still to score.
  const player = game.players.find((p) => p.id === asked) ?? (round === undefined ? nextToScore(game) : undefined)
  if (!player) return <Navigate to={isOver(game) ? '/game-over' : '/round'} replace state={navState} />
  if (round === undefined && !asked && isOver(game)) return <Navigate to="/game-over" replace state={navState} />
  if (asked !== player.id)
    return (
      <Navigate to={`/hand?player=${player.id}${roundParam ? `&round=${roundParam}` : ''}`} replace state={navState} />
    )

  return (
    <EntryHand
      key={`${player.id}:${round ?? 'now'}`}
      player={player}
      round={round}
      scanner={scanner}
      rescan={rescan}
      onRescan={setRescan}
      onBust={setBustShown}
    />
  )
}
// The lock's gesture on the camera strip (LockFrame, the lock-* keyframes in
// index.css), and the score's count-up with it.
export const LOCK_MS = 480

// Where a screen goes once a hand is saved: back to the round's players, or
// on to Round done when it was the round's last hand. A hand changed after
// the game was over goes back to the result, recalculated, or on to Round
// done when nobody is on the target any longer.
function afterSave(before: Game, after: AppState, playerId: string, round: number | undefined): string {
  if (isOver(before)) return isOver(after.game) ? '/game-over' : '/round-done'
  if (round !== undefined) return `/hands/${playerId}`
  if (isOver(after.game)) return '/game-over'
  if (after.game.rounds.length > before.rounds.length) return '/round-done'
  return '/round'
}

interface Busted {
  // Whether this screen saved the bust, so that undo takes it back.
  saved: boolean
  // Where "Done" goes, and what it says, as they were when the bust was
  // saved: saving the round's last hand finishes the round.
  to: string
  // The bust's cards, which may still be in view when Next moves on.
  cards: CardName[]
  label: string
  caption: HeaderCaption | null
  // Whether the camera's place shows while the bust does: as it was when the
  // bust was saved, or, for a saved bust reopened, as Undo bust will leave
  // it. Nothing moves either way (the camera is off meanwhile: Entry).
  strip: boolean
  // The keys as they were before the bust, for Undo bust: the bust holds
  // every key as the player's own (touched), so that the scan leaves its
  // cards alone; undone, the keys the scan fills are its again. With the
  // draft kept for the round, if there was one. Null for a saved bust
  // reopened, whose keys are already as they were.
  before: {
    counts: ReadonlyMap<CardName, number>
    touched: ReadonlySet<CardName>
    draft: Draft | undefined
  } | null
}

interface EntryHandProps {
  player: Player
  round: number | undefined
  scanner: Scanner
  // Amending a saved hand with the camera: the scan's read replaces the keys,
  // saved only by Save changes.
  rescan: boolean
  onRescan: (on: boolean) => void
  // Whether the hand shows as bust, for the camera (Entry); null once the
  // hand is left.
  onBust: (bust: boolean | null) => void
}

function EntryHand({ player, round, scanner, rescan, onRescan, onBust }: EntryHandProps) {
  const { state, dispatch, drafts, heldCards } = useGame()
  const nav = useNav()
  const announce = useAnnounce()
  const { game, camera } = state
  const editing = round !== undefined
  const saved = editing ? game.rounds[round]?.[player.id] : game.current[player.id]
  const over = isOver(game)
  // Changing a hand already scored: one of a finished round, or any hand
  // once the game is over.
  const changing = editing || over
  // The scan fills the keys of a hand not yet saved. A saved hand reopened
  // (amended) keeps its cards until the player taps, or reads them again
  // with the camera button (rescan), which leaves the game's camera setting
  // alone and stays on this hand.
  const amending = changing || saved !== undefined
  const scanning = amending ? rescan : camera
  useEffect(() => () => onRescan(false), [])
  // The keys as they were when the rescan opened, for when it is closed.
  const beforeRescan = useRef<{ counts: ReadonlyMap<CardName, number>; touched: ReadonlySet<CardName> } | null>(null)
  // The hand saved last may still lie on the table: the scan will not lock
  // on those cards until the view changes (ScanSession.holdAfter), though
  // the round screen came in between and the camera stopped.
  useEffect(() => {
    if (scanning && !amending && heldCards.current) scanner.newHand(heldCards.current)
  }, [])

  // Keys left unsaved earlier in this round come back (GameContext drafts).
  const draft = changing || saved ? undefined : drafts.get(player.id)
  // How many of each card the keys hold.
  const [counts, setCounts] = useState<ReadonlyMap<CardName, number>>(() =>
    countsOf(saved?.cards ?? draft?.cards ?? []),
  )
  // Keys the player has tapped in this hand: the scan never changes them again.
  const [touched, setTouched] = useState<ReadonlySet<CardName>>(() => new Set(draft?.touched ?? []))
  const [busted, setBusted] = useState<Busted | null>(() =>
    saved?.bust
      ? // Undo bust clears a hand of this round (undoBust): unsaved, it scans
        // if the camera is on.
        {
          saved: false,
          to: '',
          label: '',
          caption: null,
          cards: saved.cards,
          strip: !changing && camera,
          before: null,
        }
      : null,
  )
  const isBust = busted !== null
  useEffect(() => onBust(isBust), [isBust])
  useEffect(() => () => onBust(null), [])
  // The last hand's cards still in view fill no keys (ScanSession.holdAfter).
  const reading = scanning && !scanner.reading.sameAsSaved
  const fromScan = reading ? scanKeys(scanner.reading, scanner.readAt) : new Map()
  const scanned = reading ? scanCounts(scanner.reading) : new Map<CardName, number>()
  function stateOf(card: CardName): KeyState {
    if (scanning && !touched.has(card)) return fromScan.get(card) ?? 'off'
    return (counts.get(card) ?? 0) > 0 ? 'on' : 'off'
  }
  // The scan counts the copies it reads (two 10s are a bust).
  function countOf(card: CardName): number {
    if (scanning && !touched.has(card))
      return fromScan.has(card) ? Math.min(maxCount(card), Math.max(1, scanned.get(card) ?? 1)) : 0
    return counts.get(card) ?? 0
  }
  const keyCounts = new Map(CARD_CLASSES.map((c) => [c, countOf(c)] as const).filter(([, n]) => n > 0))
  // Every card held, a pair as two.
  const cards = handFromCounts(keyCounts).cards
  // Two of a number with no Second chance to cover it: the hand is a bust,
  // its cards kept. A covered one is said, so it does not look misread.
  const pair = bustingPair(cards)
  const bonus = sevenBonus(game)
  const result = scoreHand(cards, { bonus })
  const live = result.score
  const covered = describeCovered(result.covered)
  const base = (runningTotals(game)[player.id] ?? 0) - (saved ? handScore(saved, game) : 0)
  // The round's last hand still to score: saving it finishes the round.
  const last = !amending && waitingPlayers(game).every((p) => p.id === player.id)
  // A lock waits for the player: the picture stays frozen with its ticks and
  // the primary button saves (keys can still be fixed first). Nothing saves
  // by itself, so the next player's hand never starts unseen.
  const locked = scanning && scanner.locked && !busted
  const lockedBust = locked && pair !== null
  // A copy of a number in the hand that the scan left out as apart from it:
  // never dropped silently. Until it is counted (or the key is), the row
  // under the picture names it, and one tap counts it: a bust, or a copy a
  // Second chance covers.
  const uncounted = locked ? scanner.reading.apartCopies.find((c) => countOf(c) === 1) : undefined
  // Once per lock: the gesture (the frame drawn in, the score counted up),
  // a light haptic tick, and what was read, said. Rescan or the move to the
  // next hand clear it at once.
  const [lockMoment, setLockMoment] = useState(false)
  useEffect(() => {
    if (!locked) {
      setLockMoment(false)
      return
    }
    navigator.vibrate?.(8)
    if (!prefersStill()) setLockMoment(true)
    const timer = window.setTimeout(() => setLockMoment(false), LOCK_MS)
    announce(
      lockedBust
        ? `Locked as a bust, ${repeatText(scanner.reading.repeats).toLowerCase()}. Check the keys, then save.`
        : `Locked, ${cards.length} cards, ${live} points. Check the keys, then save.`,
    )
    return () => clearTimeout(timer)
  }, [locked])
  function dispatchAndFollow(action: Action): string {
    const after = reducer(state, action)
    dispatch(action)
    return afterSave(game, after, player.id, round)
  }

  // A tap moves the key to its next count (off, one, two, off) and the scan
  // leaves it alone from then on. An unsure key confirms on the first tap.
  function toggle(card: CardName) {
    setKey(card, stateOf(card) === 'unsure' ? Math.max(1, countOf(card)) : nextCount(card, countOf(card)))
  }

  function setKey(card: CardName, count: number) {
    const nextCounts = new Map(counts)
    if (count > 0) nextCounts.set(card, count)
    else nextCounts.delete(card)
    const nextTouched = scanning ? new Set([...touched, card]) : touched
    setCounts(nextCounts)
    setTouched(nextTouched)
    // Kept for the round if the player moves away without saving.
    if (!changing && !saved)
      drafts.set(player.id, { cards: handFromCounts(nextCounts).cards, touched: [...nextTouched] })
  }

  function labelScan(bust: boolean) {
    if (scanning) scanner.label(cards, bust, touched.size > 0, handKey(game.id, round ?? game.rounds.length, player.id))
  }

  // Saves the keys as they are: two of a number saves a bust, with its cards.
  function save() {
    drafts.delete(player.id)
    const hand = handFromCounts(keyCounts)
    const to = dispatchAndFollow({ type: 'saveHand', playerId: player.id, hand, round })
    labelScan(hand.bust)
    announce(hand.bust ? `Saved ${player.name}, bust.` : `Saved ${player.name}, ${live}.`)
    leave(to, hand.cards)
  }

  // Unfreezes the picture and reads this hand again; keys tapped still win.
  function scanAgain() {
    scanner.newHand()
  }

  // Amending: the camera button opens the scan on this hand, or closes it
  // and puts the keys back as they were when it opened.
  function toggleRescan() {
    scanner.newHand()
    if (!rescan) {
      beforeRescan.current = { counts, touched }
      setTouched(new Set())
      onRescan(true)
      announce('Rescanning: show the camera the cards, then save changes.')
    } else {
      const before = beforeRescan.current
      if (before) {
        setCounts(before.counts)
        setTouched(before.touched)
      }
      onRescan(false)
    }
  }

  // A quick bust: whatever keys are set are kept with it.
  function bust() {
    const before = { counts, touched, draft: drafts.get(player.id) }
    drafts.delete(player.id)
    const to = dispatchAndFollow({
      type: 'saveHand',
      playerId: player.id,
      hand: handFromCounts(keyCounts, true),
      round,
    })
    labelScan(true)
    setCounts(keyCounts)
    setTouched(new Set(CARD_CLASSES))
    setBusted({ saved: true, to, label: nextLabel, caption: doneCaption, cards, strip, before })
    announce(`${player.name} bust.`)
  }

  function undoBust() {
    if (busted?.saved) dispatch({ type: 'undo' })
    else if (!changing) dispatch({ type: 'clearHand', playerId: player.id })
    const before = busted?.before
    if (before) {
      setCounts(before.counts)
      setTouched(before.touched)
      if (before.draft) drafts.set(player.id, before.draft)
    }
    setBusted(null)
  }

  function doneAfterBust() {
    if (busted?.to) leave(busted.to, busted.saved ? busted.cards : undefined)
    else leave(changing ? `/hands/${player.id}` : '/round')
  }

  // Off to another screen: the scan stops, so this hand's lock never shows
  // on another. After a save (`savedCards`) from a scan, the next hand's scan
  // will not lock on those cards while they stay in view (heldCards). This
  // screen is opened on top of the round screen (nav.tsx), so going back to
  // the round pops to it; on to Round done or the result replaces it; a hand
  // of a finished round goes back to the list it was opened from.
  function leave(to: string, savedCards?: CardName[]) {
    if (scanning && !amending && savedCards) heldCards.current = savedCards
    scanner.newHand()
    if (to === `/hands/${player.id}`) nav.back(to)
    else nav.toGame(to)
  }

  // This player's hands, round by round, opened on top: back returns here,
  // the keys kept as a draft.
  function openHands() {
    scanner.newHand()
    nav.push(`/hands/${player.id}`)
  }

  const scored = game.players.length - waitingPlayers(game).length
  const roundLine = `round ${(round ?? game.rounds.length) + 1}`
  const doneCaption: HeaderCaption = amending
    ? { main: `${roundLine} · changing a saved hand` }
    : { main: roundLine, after: `${scored + 1} of ${game.players.length} scored` }
  const caption: HeaderCaption =
    busted?.caption ||
    (amending
      ? doneCaption
      : { main: roundLine, after: `${scored} of ${game.players.length} scored${last ? ', the last' : ''}` })
  const nextLabel = busted?.label || (last ? 'Finish round' : 'Done')
  const saveLabel = amending ? 'Save changes' : `Save${pair ? ' bust' : ''}${last ? ', finish round' : ''}`
  const seven = !busted && !pair && numberCount(cards) === MAX_NUMBERS
  // Seven numbers reached in this hand: the moment, once.
  // Tapped in, it plays on the seventh key; scanned, at the lock, as part of
  // it, never for a reading still settling (which may not lock at all).
  const party = useSevenCelebration(seven && !changing && (!scanning || locked), scanning ? LOCK_MS : 0)
  // Whether this hand reaches the target or takes the lead (not when changing
  // a finished round).
  const effect = changing || live === 0 ? null : handEffect(game, player.id, base, base + live)
  // The camera's place: shown while scanning, and kept through a bust and
  // its undo, whatever the bust's save does to the hand (a saved hand does
  // not scan), so nothing on the screen moves.
  const strip = busted ? busted.strip : scanning
  const short = useMedia(SHORT)
  const problem =
    !busted &&
    (scanner.camera === 'blocked' ||
      scanner.camera === 'none' ||
      scanner.camera === 'insecure' ||
      scanner.camera === 'error')
      ? scanner.camera
      : null
  const status = scanStatus(
    scanner.camera,
    scanner.model.status,
    scanner.reading,
    scanner.readAt,
    scanner.locked,
    scanner.torch.available && !scanner.torch.on,
  )
  // The scanner's files still coming down after a moment: their progress in
  // the chip's place (a quick load from the cache never shows it).
  const downloading = useShowProgress(scanner.model)
  useEffect(() => {
    if (scanning && scanner.model.status === 'offline')
      announce('The scanner did not download. Tap the cards, or try again.')
  }, [scanner.model.status])

  // On a computer: the digit keys toggle the cards 0 to 9 and Enter saves,
  // except where something else takes the key (a field its digits, a
  // focused button or link its Enter, an open dialog everything).
  const keyboard = useRef({ toggle, save, canSave: false, locked: false })
  keyboard.current = { toggle, save, canSave: !busted && canSave(cards), locked: busted !== null }
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName ?? ''
      const { toggle, save, canSave, locked } = keyboard.current
      if (/^[0-9]$/.test(event.key)) {
        if (locked || ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || target?.isContentEditable) return
        event.preventDefault()
        toggle(`n${event.key}` as CardName)
      } else if (event.key === 'Enter' && canSave) {
        if (['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
        event.preventDefault()
        save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main className={`flex h-dvh bg-bg text-text col:max-h-[1000px] ${COLUMN} short:max-w-none`}>
      <div className="flex min-h-0 min-w-0 grow flex-col overflow-y-auto">
        <PlayerHeader
          name={busted || lockedBust ? `${player.name} bust` : locked ? `${player.name} +${live}` : player.name}
          total={locked && !lockedBust ? base + live : base}
          caption={caption}
          onBack={() => leave(changing ? `/hands/${player.id}` : '/round')}
          // This player's hands, round by round, to change an earlier one:
          // once there is an earlier round, and not when that list is where
          // this hand was opened from (the back button goes there).
          hands={
            game.rounds.length > 0 && nav.from !== `/hands/${player.id}`
              ? { label: `All of ${player.name}'s hands`, onOpen: openHands }
              : undefined
          }
        />
        {/* A phone held sideways: the picture and the keys side by side. */}
        <div className="flex min-h-0 grow flex-col short:flex-row">
          {strip && problem && (
            <CameraBlocked
              problem={problem}
              onRetry={scanner.retry}
              onTapOnly={() => dispatch({ type: 'setCamera', on: false })}
            />
          )}
          {strip && (
            // The strip and, under it once the scan locks (or while the last
            // hand's cards are still in view), a row saying so: the strip
            // gives it the room, and the picture is fitted to what is left,
            // so the whole frozen frame shows.
            <div className={`flex min-h-0 grow flex-col short:min-w-0 short:basis-0 ${problem ? 'hidden' : ''}`}>
              <CameraStrip stripRef={scanner.stripRef}>
                {busted ? (
                  <BustPanel />
                ) : (
                  <>
                    {/* The region the model reads, placed and clipped by the scanner. */}
                    <div aria-hidden="true" className="absolute overflow-hidden">
                      <video ref={scanner.videoRef} className="absolute max-w-none" playsInline muted />
                    </div>
                    <canvas ref={scanner.canvasRef} className="pointer-events-none absolute inset-0 size-full" />
                    {locked && <LockFrame bust={lockedBust} />}
                    {/* The chip (or the download in its place), and under it
                    the seven-number banner: one place through scanning and
                    locked. */}
                    <div className="pointer-events-none absolute top-3 right-3 left-3 flex flex-col items-start gap-2">
                      {scanner.model.status === 'offline' ? (
                        <ScannerOffline onRetry={scanner.retryScanner} />
                      ) : downloading && scanner.model.status === 'loading' ? (
                        <ScannerProgress progress={scanner.model.progress} />
                      ) : (
                        <StatusChip tone={status.tone}>{status.text}</StatusChip>
                      )}
                      {seven && (
                        <SevenBanner
                          bonus={bonus}
                          className={`self-stretch bg-bg ${party.playing ? 'seven-banner' : ''}`}
                        />
                      )}
                    </div>
                    {import.meta.env.MODE === 'phone' && scanner.captures !== undefined && (
                      // Phone build only: whether captures reach the Mac, and how
                      // many it holds; tapped, the test options.
                      <PhoneOptions
                        onChoose={scanner.choose}
                        onMeasure={scanner.measureAgain}
                        liveTest={scanner.liveTest}
                      >
                        {scanner.captures ? `${scanner.captures.count} captures` : 'Captures off'}
                        {scanner.perfLine && ` · ${scanner.perfLine}`}
                      </PhoneOptions>
                    )}
                    {scanner.torch.available && (
                      // The phone's torch, where the camera has one (torch.ts); ringed
                      // when the picture is too dark to read and it is off.
                      <IconButton
                        aria-label="Torch"
                        aria-pressed={scanner.torch.on}
                        onClick={scanner.torch.toggle}
                        className={`absolute right-3 bottom-3 rounded-full bg-bg ${
                          scanner.torch.on
                            ? 'border-ok text-ok'
                            : scanner.reading.picture === 'dark'
                              ? 'border-warn text-warn'
                              : 'border-border'
                        }`}
                      >
                        <TorchIcon lit={scanner.torch.on} />
                      </IconButton>
                    )}
                  </>
                )}
              </CameraStrip>
              {locked &&
                (uncounted ? (
                  <StripRow
                    text={`A second ${CARDS[uncounted].value} is in view, not counted`}
                    action="Count it"
                    onAction={() => setKey(uncounted, countOf(uncounted) + 1)}
                  />
                ) : (
                  <StripRow
                    text={lockedBust ? `Locked: bust for ${player.name}` : `Locked: +${live} for ${player.name}`}
                    action="Rescan"
                    onAction={scanAgain}
                  />
                ))}
              {scanning && !busted && !locked && scanner.reading.sameAsSaved && !scanner.reading.savedPart && (
                <StripRow text={`Same hand for ${player.name}?`} action="Scan them" onAction={scanner.scanSame} />
              )}
            </div>
          )}
          <div
            className={`relative flex flex-col px-safe py-3 short:min-w-0 short:grow short:basis-0 short:overflow-y-auto ${strip ? 'shrink-0' : 'min-h-0 grow overflow-y-auto'}`}
          >
            {/* Without the camera, the same place: the top of the space above the
            keys, out of the flow, so nothing moves when it appears. */}
            {seven && !strip && (
              <div className="pointer-events-none absolute inset-x-0 top-3 px-safe">
                <SevenBanner bonus={bonus} className={`bg-bg ${party.playing ? 'seven-banner' : ''}`} />
              </div>
            )}
            <div className={`my-auto flex flex-col ${strip ? 'gap-2.5' : 'gap-3.5'}`}>
              <Keypad
                // A saved bust shows its cards, still until Undo bust (D9).
                stateOf={stateOf}
                countOf={countOf}
                covered={result.covered.length > 0}
                onToggle={toggle}
                onReset={(card) => setKey(card, 0)}
                big={!strip && !short}
                compact={strip || short}
                disabled={busted !== null}
                celebrate={party.playing}
              />
            </div>
          </div>
        </div>
        {busted ? (
          <BottomBar
            score="Bust"
            bust
            lines={[
              '0 this round',
              <>
                Total stays <strong className="font-semibold text-text">{base}</strong>
              </>,
            ]}
          >
            <Button className="w-34 shrink-0" onClick={undoBust}>
              Undo bust
            </Button>
            <Button variant="primary" className="grow" onClick={doneAfterBust}>
              {nextLabel}
            </Button>
          </BottomBar>
        ) : (
          <BottomBar
            score={
              pair ? (
                'Bust'
              ) : lockMoment && !lockedBust ? (
                <>
                  +<CountUp from={0} to={live} ms={LOCK_MS} className="" />
                </>
              ) : party.playing && !party.still && !scanning ? (
                <>
                  {locked ? '+' : ''}
                  <CountUp from={live - bonus} to={live} />
                </>
              ) : locked ? (
                `+${live}`
              ) : (
                live
              )
            }
            bust={pair !== null}
            banked={locked && !lockedBust}
            lines={
              pair
                ? [
                    <>
                      {describePair(pair)} · Total stays <strong className="font-semibold text-text">{base}</strong>
                    </>,
                    `${cards.length} ${cards.length === 1 ? 'card' : 'cards'} kept with the bust`,
                  ]
                : locked
                  ? [
                      covered || working(cards, bonus),
                      <>
                        {player.name} {base} → <strong className="font-semibold text-text">{base + live}</strong>
                        {!game.fixedRounds &&
                          ` · ${game.target - base - live > 0 ? `${game.target - base - live} short of ${game.target}` : `past ${game.target}`}`}
                      </>,
                    ]
                  : [
                      covered || working(cards, bonus),
                      <>
                        {effect === 'reaches'
                          ? `Reaches ${game.target} with `
                          : effect === 'lead'
                            ? 'Takes the lead with '
                            : 'Total would be '}
                        <strong className="font-semibold text-text">{base + live}</strong>
                      </>,
                    ]
            }
          >
            <IconButton
              size={48}
              aria-label={
                amending
                  ? rescan
                    ? 'Stop rescanning'
                    : 'Rescan the cards'
                  : camera
                    ? 'Turn camera off'
                    : 'Turn camera on'
              }
              onClick={amending ? toggleRescan : () => dispatch({ type: 'setCamera', on: !camera })}
            >
              <CameraIcon />
            </IconButton>
            <Button variant="bust" className="w-20 shrink-0" onClick={bust}>
              Bust
            </Button>
            <Button variant="primary" className="grow" disabled={!canSave(cards)} onClick={save}>
              {saveLabel}
            </Button>
          </BottomBar>
        )}
      </div>
      {party.playing && !party.still && <Confetti />}
    </main>
  )
}

// D8: seven number cards add 15.
function SevenBanner({ bonus, className = '' }: { bonus: number; className?: string }) {
  return (
    <div
      className={`flex h-10 items-center gap-2 rounded-lg border border-ok px-3 text-secondary font-semibold ${className}`}
    >
      <span className="text-ok">
        <CheckIcon />
      </span>
      {bonus > 0 ? `Seven numbers: +${bonus} bonus added` : 'Seven numbers: the round ends'}
    </div>
  )
}

// D9 with the camera: in the camera's place while the hand is bust, the
// same size, so nothing moves. The camera is off meanwhile (Entry), and back
// on Undo bust.
function BustPanel() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-5 text-center">
      <div className="font-display text-panel-title leading-[1.2] font-semibold text-danger">Bust</div>
      <div className="text-secondary text-muted">Camera paused until Undo bust</div>
    </div>
  )
}

// D2, under the camera: once the scan locks, what it read, to confirm with
// the primary button, and a way to read the hand again; or, while the last
// hand's cards are still in view, a way to scan them for this player too.
// Below the picture, never over it.
function StripRow({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-border bg-bg px-4">
      <span className="min-w-0 truncate text-secondary font-semibold">{text}</span>
      <button
        type="button"
        onClick={onAction}
        className="flex h-9 shrink-0 items-center rounded-lg border border-border bg-transparent px-3 font-sans text-secondary font-medium text-text"
      >
        {action}
      </button>
    </div>
  )
}

// D2: the lock, as one gesture on the camera strip, an overlay that takes
// no touches and moves nothing: a soft flash as the picture freezes, and a
// frame drawn in round the strip (ok, or danger for a bust) that settles to
// a steady 2px border for as long as the hand is locked. With reduced motion
// the frame is simply there.
function LockFrame({ bust }: { bust: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`lock-frame pointer-events-none absolute inset-0 ${bust ? 'text-danger' : 'text-ok'}`}
    >
      <div className="lock-flash absolute inset-0 bg-text" />
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        <rect width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth={4} pathLength={1} />
      </svg>
    </div>
  )
}
