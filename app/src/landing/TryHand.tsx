import { useEffect, useRef, useState } from 'react'
import type { CardName } from '../cards'
import { Button } from '../components/Button'
import { bustingPair, countsOf, describePair, handFromCounts, keyLabel, nextCount, working } from '../entry'
import { scoreHand } from '../scoring'

const cards: CardName[] = ['n12', 'n9', 'n6', 'plus4', 'x2', 'n3', 'n5', 'n8', 'n11']

export default function TryHand() {
  const [counts, setCounts] = useState(() => countsOf(cards.slice(0, 4)))
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus({ preventScroll: true }), [])
  const hand = handFromCounts(counts)
  const pair = bustingPair(hand.cards)
  return (
    <section aria-label="Try a hand">
      <p className="m-0 mb-3 text-secondary text-soft">Tap a card to add it. A second copy of a number is a bust.</p>
      <div className="grid max-w-[360px] grid-cols-5 gap-2">
        {cards.map((card) => {
          const count = counts.get(card) ?? 0
          return (
            <button
              key={card}
              ref={card === cards[0] ? first : undefined}
              type="button"
              className={`min-h-14 rounded-card border font-display text-panel-title font-semibold transition-colors motion-reduce:transition-none ${count === 2 ? 'border-danger bg-danger text-bg' : count ? 'border-card bg-card text-bg' : 'border-border bg-surface text-text hover:border-text'}`}
              aria-label={count === 2 ? describePair(card) : undefined}
              aria-pressed={count > 0}
              onClick={() => setCounts(new Map(counts).set(card, nextCount(card, count)))}
            >
              {keyLabel(card)}
              {count === 2 && <sup>2</sup>}
            </button>
          )
        })}
        <Button size="sm" className="h-full px-0" onClick={() => setCounts(new Map())}>
          Clear
        </Button>
      </div>
      <output className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1" aria-live="polite">
        <span className={`font-display text-score leading-none font-bold ${pair ? 'text-danger' : 'text-ok'}`}>
          {pair ? 'Bust' : scoreHand(hand.cards).score}
        </span>
        <span className="text-secondary text-muted">
          {pair ? `${describePair(pair)} · scores 0` : working(hand.cards)}
        </span>
      </output>
    </section>
  )
}
