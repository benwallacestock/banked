import { type CSSProperties, useEffect, useState } from 'react'
import { APP_NAME } from '../appName'
import { Button } from '../components/Button'
import { IconButton } from '../components/IconButton'
import { SEVEN_CARD_BONUS } from '../scoring'
import { CALCULATOR, SCORING, SHEET, SITE_URL } from './pages'
import { browserStorage, Intro, OpenApp, PageShell, Part } from './Site'
import {
  DATE_ROW,
  DEFAULT_PLAYERS,
  FOOT,
  GAME_GAP,
  GAP,
  HEAD,
  LABEL_ROW,
  MAX_PLAYERS,
  MIN_PLAYERS,
  NAME_ROW,
  ROUND_COLUMN,
  type SheetLayout,
  sheetLayout,
} from './sheetLayout'

// A score sheet to print, laid out for the number of players: as many games
// as fit on one page of A4 or US Letter with cells writable by hand
// (sheetLayout.ts), and the page turned to suit from the print CSS. The sheet
// is drawn in millimetres: on paper 1mm is 1mm, and on screen the same sheet,
// with its paper margin, is scaled to the width of its box, so the preview is
// the printout. The prerendered page has the default sheet, so it prints
// without JavaScript; the stepper changes it, and the choice is kept on this
// device.

export const PLAYERS_KEY = 'banked:sheet-players'
const MARGIN = 10

export function ScoreSheet({ storage }: { storage?: Storage }) {
  const [players, setPlayers] = useState(DEFAULT_PLAYERS)
  useEffect(() => {
    const saved = Number((storage ?? browserStorage())?.getItem(PLAYERS_KEY))
    if (Number.isInteger(saved) && saved >= MIN_PLAYERS && saved <= MAX_PLAYERS) setPlayers(saved)
  }, [storage])
  const choose = (n: number) => {
    setPlayers(n)
    try {
      ;(storage ?? browserStorage())?.setItem(PLAYERS_KEY, String(n))
    } catch {
      // Not kept: the sheet still changes.
    }
  }
  const layout = sheetLayout(players)
  return (
    <PageShell page={SHEET}>
      <Intro title="Printable Flip 7 score sheet">
        <p>
          A score sheet for {MIN_PLAYERS} to {MAX_PLAYERS} players, with a column for each player's hand and one for
          their running total. Say how many are playing and the page is laid out to suit: the fewer players, the more
          games fit on it. It prints on one page of A4 or US Letter; choose Save as PDF in the print dialog to keep a
          copy.
        </p>
      </Intro>

      <div className="flex flex-col gap-5 pb-6 min-[640px]:flex-row min-[640px]:items-end min-[640px]:gap-8 print:hidden">
        <PlayerStepper players={players} onChange={choose} />
        <div className="flex flex-col gap-2">
          <Button variant="primary" className="px-6" onClick={() => window.print()}>
            Print the sheet
          </Button>
        </div>
      </div>
      <p className="m-0 max-w-[60ch] pb-6 text-secondary text-muted print:hidden" aria-live="polite">
        {describeLayout(layout)}
        {layout.orientation === 'landscape' &&
          ' If the print preview shows it upright, choose Landscape in the print dialog.'}
      </p>

      <Sheet layout={layout} />

      <Part title="Filling it in">
        <p>
          Write each player's name in a box at the top, then each hand's score in their Hand column and add it to the
          Total beside it. A bust is 0 for the hand, and the total stays where it was. The first player on 200 or more
          at the end of a round wins.
        </p>
        <p>
          For the scoring of a hand, the ×2 and the bonus, see <a href={SCORING.path}>how scoring works</a>, or tap the
          cards into the <a href={CALCULATOR.path}>score calculator</a>.
        </p>
      </Part>

      <OpenApp title={`Or let ${APP_NAME} add it up`}>
        <p>
          {APP_NAME} keeps the sheet for you on your phone: show the camera each hand or tap the cards in, and it adds
          every hand to the right total and says who needs what. Free, no account, works offline.
        </p>
      </OpenApp>
    </PageShell>
  )
}

export default ScoreSheet

export function describeLayout({ players, games, rounds, orientation }: SheetLayout): string {
  const sheet = games === 1 ? 'one game' : `${games} games`
  return `${players} players: ${sheet} of ${rounds} rounds on a ${orientation} page.`
}

function PlayerStepper({ players, onChange }: { players: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      <legend className="p-0 pb-1.5 text-caption font-semibold text-muted">Players</legend>
      <div className="flex items-center gap-3">
        <IconButton
          aria-label="One player fewer"
          disabled={players <= MIN_PLAYERS}
          onClick={() => onChange(players - 1)}
          className="font-display text-panel-title"
        >
          −
        </IconButton>
        <output aria-live="polite" className="w-8 text-center font-display text-panel-title font-semibold">
          {players}
        </output>
        <IconButton
          aria-label="One player more"
          disabled={players >= MAX_PLAYERS}
          onClick={() => onChange(players + 1)}
          className="font-display text-panel-title"
        >
          +
        </IconButton>
      </div>
    </fieldset>
  )
}

const STEPS = [
  'Add the number cards.',
  'The ×2 doubles them, and only them.',
  'Add the plus cards.',
  `Seven different numbers: +${SEVEN_CARD_BONUS}.`,
  'A bust scores 0.',
]

// A length in the sheet's millimetres: --u is 1mm on paper and a fraction of
// the preview's width on screen.
const mm = (n: number) => `calc(var(--u) * ${n})`

function Sheet({ layout }: { layout: SheetLayout }) {
  const { orientation, width, height, across, games } = layout
  const paper = width + 2 * MARGIN
  return (
    <section aria-label="The score sheet" className="pb-14 print:p-0">
      {/* The page turned to suit; index.css has the margin. */}
      <style>{`@page { size: ${orientation}; }`}</style>
      <div
        className={`@container ${orientation === 'portrait' ? 'max-w-[600px]' : ''} print:max-w-none`}
        data-orientation={orientation}
      >
        <div
          className="flex flex-col overflow-hidden rounded-card bg-card text-bg [--u:calc(100cqw/var(--paper))] print:items-center print:overflow-visible print:rounded-none print:bg-transparent print:p-0! print:[--u:1mm]"
          style={
            {
              '--paper': paper,
              padding: mm(MARGIN),
              fontSize: mm(2.6),
              lineHeight: 1.3,
            } as CSSProperties
          }
        >
          <div className="flex flex-col print:break-inside-avoid" style={{ width: mm(width), height: mm(height - 1) }}>
            <div className="flex items-baseline justify-between" style={{ height: mm(HEAD), marginBottom: mm(GAP) }}>
              <h2 className="m-0 font-display font-semibold" style={{ fontSize: mm(5), lineHeight: 1 }}>
                Flip 7 score sheet
              </h2>
              <p className="m-0 text-border">{SITE_URL.replace('https://', '')}</p>
            </div>
            <div
              className="grid items-start"
              style={{ gridTemplateColumns: `repeat(${across}, 1fr)`, gap: mm(GAME_GAP) }}
            >
              {Array.from({ length: games }, (_, i) => (
                <Game key={i} layout={layout} number={i + 1} />
              ))}
            </div>
            <div
              className="flex items-start justify-between gap-[1em]"
              style={{ height: mm(FOOT), marginTop: mm(GAP) }}
            >
              <ol className="m-0 flex list-none flex-wrap gap-x-[1.4em] p-0 [&>li]:whitespace-nowrap">
                {STEPS.map((step) => (
                  <li key={step}>{step}</li>
                ))}
                <li className="font-semibold">First to 200 at the end of a round wins.</li>
              </ol>
              <p className="m-0 shrink-0 text-right text-border">Unofficial, not affiliated with the game's makers.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function Game({ layout, number }: { layout: SheetLayout; number: number }) {
  const { players, rounds, row, games } = layout
  const cell = 'border border-neutral print:border-border'
  const columns = Array.from({ length: players }, (_, i) => i + 1)
  return (
    <div>
      <p className="m-0 flex items-end gap-[0.5em]" style={{ height: mm(DATE_ROW) }}>
        Date <span className="inline-block border-b border-bg" style={{ width: mm(32), height: '1.1em' }} />
      </p>
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">
          {games > 1 ? `Game ${number} of ${games}: ` : ''}a row for each of {rounds} rounds, and for each of {players}{' '}
          players a column for the hand and one for the running total.
        </caption>
        <colgroup>
          <col style={{ width: mm(ROUND_COLUMN) }} />
          {columns.flatMap((n) => [<col key={`h${n}`} />, <col key={`t${n}`} />])}
        </colgroup>
        <thead>
          <tr style={{ height: mm(NAME_ROW) }}>
            <th
              scope="col"
              rowSpan={2}
              className={`${cell} p-0 align-bottom font-semibold`}
              style={{ fontSize: mm(2.2), paddingBottom: mm(1) }}
            >
              Round
            </th>
            {columns.map((n) => (
              <th
                key={n}
                scope="colgroup"
                colSpan={2}
                className={`${cell} text-left align-top font-normal text-border`}
                style={{ padding: `${mm(0.6)} ${mm(1)}` }}
              >
                Player {n}
              </th>
            ))}
          </tr>
          <tr style={{ height: mm(LABEL_ROW) }}>
            {columns.flatMap((n) => [
              <th key={`h${n}`} scope="col" className={`${cell} p-0 font-semibold`}>
                Hand
              </th>,
              <th key={`t${n}`} scope="col" className={`${cell} p-0 font-semibold`}>
                Total
              </th>,
            ])}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rounds }, (_, i) => (
            <tr key={i} style={{ height: mm(row) }}>
              <th scope="row" className={`${cell} p-0 font-display font-semibold`} style={{ fontSize: mm(3.2) }}>
                {i + 1}
              </th>
              {columns.flatMap((n) => [
                <td key={`h${n}`} className={cell} />,
                <td key={`t${n}`} className={`${cell} border-l-0`} />,
              ])}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
