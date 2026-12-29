// How the printable score sheet is laid out for a number of players: the
// page's orientation, how many games fit on it, the rounds in each and the
// size of the cells, all in millimetres. One page of A4 or US Letter: the
// area both have inside a 10mm margin, 190 by 259mm, either way round.
//
// Every layout that keeps the cells writable by hand is tried (a column wide
// enough for a three-digit number, so a name box of two is wide enough for a
// first name; a row tall enough to write in; enough rounds for a game to
// 200), and the one with the most games wins, then the most comfortable
// cells, then the most rounds. A game to 200 usually takes 8 to 10 rounds
// (scripts/sheet-rounds.mjs, a simulation of the deck); 12 is the floor and
// 15, which every layout reaches, covers about 99 games in 100 even with two
// players. The table of what it picks is in docs/sheet.md.

export type Orientation = 'portrait' | 'landscape'

export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 12
export const DEFAULT_PLAYERS = 4

// The printable area, portrait; landscape swaps them.
export const AREA = { width: 190, height: 259 }
// The page's title strip, the scoring footer, and the space between them,
// the games and each other.
export const HEAD = 8
export const FOOT = 10
export const GAP = 4
export const GAME_GAP = 6
// Each game's date line, players' name row and Hand and Total row.
export const DATE_ROW = 6
export const NAME_ROW = 9
export const LABEL_ROW = 5
export const ROUND_COLUMN = 9

export const MIN_COLUMN = 10
export const MIN_ROW = 9
export const MAX_ROW = 12
export const MIN_ROUNDS = 12
export const MAX_ROUNDS = 15
// Cells this big are comfortable; a layout's comfort is how close its
// smaller side comes, so wide columns do not make up for short rows.
const EASY_COLUMN = 15
const EASY_ROW = 12

export interface SheetLayout {
  players: number
  orientation: Orientation
  // The printable area for that orientation.
  width: number
  height: number
  // Games side by side, and above one another.
  across: number
  down: number
  games: number
  rounds: number
  // A player's Hand or Total column, and a round's row.
  column: number
  row: number
}

export function sheetLayout(players: number): SheetLayout {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(players)))
  let best: SheetLayout | undefined
  for (const orientation of ['portrait', 'landscape'] as const) {
    const width = orientation === 'portrait' ? AREA.width : AREA.height
    const height = orientation === 'portrait' ? AREA.height : AREA.width
    for (let across = 1; across <= 6; across++) {
      const column = ((width - (across - 1) * GAME_GAP) / across - ROUND_COLUMN) / (n * 2)
      if (column < MIN_COLUMN) break
      for (let down = 1; down <= 4; down++) {
        const body = (height - HEAD - FOOT - 2 * GAP - (down - 1) * GAME_GAP) / down - DATE_ROW - NAME_ROW - LABEL_ROW
        const rounds = Math.min(MAX_ROUNDS, Math.floor(body / MIN_ROW))
        if (rounds < MIN_ROUNDS) break
        const row = Math.min(MAX_ROW, body / rounds)
        const layout = {
          players: n,
          orientation,
          width,
          height,
          across,
          down,
          games: across * down,
          rounds,
          column,
          row,
        }
        if (!best || better(layout, best)) best = layout
      }
    }
  }
  if (!best) throw new Error(`No writable score sheet for ${n} players`)
  return best
}

const comfort = (l: SheetLayout) => Math.min(1, l.column / EASY_COLUMN, l.row / EASY_ROW)

function better(a: SheetLayout, b: SheetLayout) {
  if (a.games !== b.games) return a.games > b.games
  if (comfort(a) !== comfort(b)) return comfort(a) > comfort(b)
  return a.rounds > b.rounds
}
