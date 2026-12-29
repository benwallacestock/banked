// Whether this browser has used the app: a game in progress or over, or any
// finished game. Reads the two keys as plain JSON rather than through the
// app's storage layer, which the landing page does not load (the keys are
// checked against it in landing.test.tsx).

export const GAME_KEY = 'banked:game'
export const HISTORY_KEY = 'banked:history'

export function hasData(storage: Storage | undefined): boolean {
  try {
    const game = JSON.parse(storage?.getItem(GAME_KEY) ?? 'null') as { state?: { game?: { phase?: string } } } | null
    const history = JSON.parse(storage?.getItem(HISTORY_KEY) ?? 'null') as { games?: unknown[] } | null
    const phase = game?.state?.game?.phase
    return phase === 'playing' || phase === 'over' || (Array.isArray(history?.games) && history.games.length > 0)
  } catch {
    return false
  }
}
