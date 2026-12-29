import { useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { type Game, isOver } from '../game'
import { useRelabelChangedHands } from '../scan/relabel'
import { useGame } from './GameContext'
import { useKeepScreenOn, useWakeLock } from './wakeLock'

// Moving between screens so that the on-screen back button, the browser's
// back and Android's back gesture all go to the same place:
//
// - Home is the root. A screen opened on top of another is pushed and
//   remembers where it came from (`from`) and how many screens it is above
//   Home (`depth`), so back pops the real history to it.
// - The game's own screen, the one Home opened (Setup, then the round,
//   Round done, Game over), changes in place: on to Round done or Game over
//   replaces it. A player's hand opens on top of the round. Back from any of
//   them goes Home, never to a hand already saved or a countdown that ran out.
// - Finishing something opened on top (changing a saved hand) pops back down
//   to the game's screen and replaces it with where the game now is.
// - A screen reached with no history behind it (a reload lands on Home)
//   goes back by replacing itself with its parent, never out of the app.

export interface NavState {
  from?: string
  depth?: number
}

// Where to replace to once a pop down to the game's screen has landed.
let pending: string | null = null

export function useNav() {
  const navigate = useNavigate()
  const location = useLocation()
  const state = (location.state ?? {}) as NavState & Record<string, unknown>
  const here = location.pathname + location.search
  const depth = state.depth ?? 0
  const swap = (to: string, extra?: object) =>
    navigate(to, { replace: true, state: { ...extra, from: state.from, depth } })
  return {
    from: state.from,
    // Opens a screen on top of this one; back returns here.
    push: (to: string, extra?: object) => navigate(to, { state: { ...extra, from: here, depth: depth + 1 } }),
    // Another screen in this one's place, with the same way back.
    swap,
    // To where this screen was opened from, or its parent if nothing opened it.
    back: (parent: string) => {
      if (state.from !== undefined && depth > 0) navigate(-1)
      else navigate(parent, { replace: true })
    },
    // Down to the game's own screen, which becomes `to`.
    toGame: (to: string) => {
      if (depth <= 1) return swap(to)
      pending = to
      navigate(-(depth - 1))
    },
    home: () => {
      if (depth > 0) navigate(-depth)
      else navigate('/', { replace: true })
    },
  }
}

// The game's own screen for a game as it now stands: the result once it is
// over; Round done when a round is finished and no hand of the next is saved
// yet (after an undo, the round that was done); otherwise the round.
export function gameScreen(game: Game): string {
  if (game.phase === 'setup' || game.players.length === 0) return '/'
  if (isOver(game)) return '/game-over'
  return game.rounds.length > 0 && Object.keys(game.current).length === 0 ? '/round-done' : '/round'
}

// The location's way back, for a redirect that keeps it.
export function useNavState(): NavState | undefined {
  return (useLocation().state ?? undefined) as NavState | undefined
}

// The screens of a game in play, where the screen is kept on (wakeLock.ts).
const IN_GAME = /^\/(round|hand|round-done|hands\/[^/]+)$/

// Wraps every screen: finishes a pop down to the game's screen by replacing
// it with where the game now is.
export function NavShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { state, storage } = useGame()
  const [keepScreenOn] = useKeepScreenOn(storage)
  useRelabelChangedHands(state.game, storage)
  useWakeLock(keepScreenOn && state.game.phase === 'playing' && !isOver(state.game) && IN_GAME.test(location.pathname))
  useEffect(() => {
    const to = pending
    if (!to) return
    pending = null
    if (to !== location.pathname + location.search) navigate(to, { replace: true, state: location.state })
  }, [location.key])
  return <Outlet />
}
