import { useState } from 'react'
import { APP_NAME } from '../appName'
import type { CardName } from '../cards'
import { Button } from '../components/Button'
import { Keypad } from '../components/Keypad'
import {
  bustingPair,
  describeCovered,
  describePair,
  handFromCounts,
  MAX_NUMBERS,
  nextCount,
  numberCount,
  working,
} from '../entry'
import { scoreHand } from '../scoring'
import { CALCULATOR, FAQ, SCORING } from './pages'
import { Intro, OpenApp, PageShell, Part } from './Site'

// One hand's score on the page itself: the app's keypad and its scoring,
// nothing else of the app (no game, no storage, no scanner). The keys count
// as in the app: a number tapped twice is a pair, and a bust.

export function Calculator() {
  const [counts, setCounts] = useState<ReadonlyMap<CardName, number>>(new Map())
  const set = (card: CardName, count: number) =>
    setCounts((now) => {
      const next = new Map(now)
      if (count > 0) next.set(card, count)
      else next.delete(card)
      return next
    })
  return (
    <PageShell page={CALCULATOR}>
      <Intro title="Flip 7 score calculator">
        <p>Tap in one player's hand to see what it scores, and how.</p>
      </Intro>

      <section
        aria-label="Calculator"
        className="grid gap-6 pb-14 min-[800px]:grid-cols-12 min-[800px]:gap-x-8 min-[800px]:pb-20"
      >
        <div className="sticky top-0 z-10 -mx-5 bg-bg px-5 pt-2 pb-4 min-[800px]:col-span-5 min-[800px]:mx-0 min-[800px]:self-start min-[800px]:px-0 min-[800px]:pt-0">
          <HandScore counts={counts} onClear={() => setCounts(new Map())} />
        </div>
        <div className="min-[800px]:col-span-7">
          <Keypad
            big
            stateOf={(card) => ((counts.get(card) ?? 0) > 0 ? 'on' : 'off')}
            countOf={(card) => counts.get(card) ?? 0}
            covered={scoreHand(handFromCounts(counts).cards).covered.length > 0}
            onToggle={(card) => set(card, nextCount(card, counts.get(card) ?? 0))}
            onReset={(card) => set(card, 0)}
          />
        </div>
      </section>

      <Part title="How it adds up">
        <p>
          The number cards are added up and doubled if the hand holds the ×2; then the plus cards are added, and 15 more
          for seven different numbers. A pair of the same number is a bust and scores 0.{' '}
          <a href={SCORING.path}>How scoring works</a> goes through it with worked hands.
        </p>
      </Part>

      <Part title="Tapping the cards">
        <p>
          Tap a number again for a second copy: that is a bust, and the card shows a small 2, unless the hand holds a
          Second Chance, which covers it. Tap once more to take it off, or hold any card for half a second. Freeze, Flip
          Three and Second Chance can be tapped in, but score nothing.
        </p>
      </Part>

      <OpenApp title="Keeping score for a whole game?">
        <p>
          {APP_NAME} keeps every player's total, round by round, and can read the hand with your phone's camera instead
          of you tapping the cards in. It is free and works offline; see the <a href={FAQ.path}>questions</a>.
        </p>
      </OpenApp>
    </PageShell>
  )
}

export default Calculator

// The score, large, and the line that shows how it was reached.
function HandScore({ counts, onClear }: { counts: ReadonlyMap<CardName, number>; onClear: () => void }) {
  const { cards, bust } = handFromCounts(counts)
  const result = scoreHand(cards, { bust })
  const tooMany = numberCount(cards) > MAX_NUMBERS
  const pair = bustingPair(cards)
  const covered = describeCovered(result.covered)
  const score = tooMany ? '–' : bust ? 'Bust' : String(result.score)
  const line =
    tooMany || !bust
      ? `${covered && !tooMany ? `${covered} · ` : ''}${working(cards)}`
      : `${pair ? describePair(pair) : 'Bust'} · scores 0`
  return (
    <div className="flex items-end justify-between gap-4 border-b border-track pb-4">
      <output aria-live="polite" className="flex min-w-0 flex-col gap-1">
        <span className="sr-only">Score: </span>
        <span
          className={`font-display text-score leading-none font-bold ${bust ? 'text-danger' : cards.length > 0 ? 'text-text' : 'text-muted'}`}
        >
          {score}
        </span>
        <span className="text-secondary leading-[1.4] text-muted">{line}</span>
      </output>
      <Button size="sm" className="shrink-0 px-4" onClick={onClear} disabled={cards.length === 0}>
        Clear
      </Button>
    </div>
  )
}
