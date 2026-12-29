import { ACTION_CARDS, CARD_CLASSES, CARDS, type CardName, NUMBER_CARDS, PLUS_CARDS } from './cards'
import type { Hand } from './game'
import { scoreHand } from './scoring'

// The keypad's three groups (D1, D7), in the order the keys show.
export const KEY_GROUPS: { label: string; cards: readonly CardName[]; columns: 3 | 5 | 6 }[] = [
  { label: 'Numbers', cards: NUMBER_CARDS, columns: 5 },
  { label: 'Bonus', cards: [...PLUS_CARDS, 'x2'], columns: 6 },
  { label: 'Action cards, no points', cards: ACTION_CARDS, columns: 3 },
]

export const MAX_NUMBERS = 7

// A key's label: the card's own, with "×2" for the multiplier.
export function keyLabel(card: CardName): string {
  return card === 'x2' ? '×2' : CARDS[card].label
}

// How many of a card a hand can hold, by the deck: one 0 and one 1, and a
// second copy of any other number only as a bust, or covered by a Second
// chance; one of each plus card and
// of ×2; up to three of each action card.
export function maxCount(card: CardName): number {
  const info = CARDS[card]
  if (info.kind === 'number') return info.value <= 1 ? 1 : 2
  if (info.kind === 'action') return 3
  return info.kind === 'back' ? 0 : 1
}

// A key's next count on a tap: off, one, two (or three), then off again.
export function nextCount(card: CardName, count: number): number {
  return (count + 1) % (maxCount(card) + 1)
}

// A saved hand's cards are its keys' counts, each card as many times as it
// was held, in class order. Two of a number makes it a bust, unless a Second
// chance covers it (scoring.ts); `bust` is the Bust button, a bust whatever
// the cards.
export function handFromCounts(counts: ReadonlyMap<CardName, number>, bust = false): Hand {
  const cards = CARD_CLASSES.flatMap((c) => Array<CardName>(counts.get(c) ?? 0).fill(c))
  return { cards, bust: bust || scoreHand(cards).bust }
}

export function countsOf(cards: readonly CardName[]): Map<CardName, number> {
  const counts = new Map<CardName, number>()
  for (const c of cards) counts.set(c, (counts.get(c) ?? 0) + 1)
  return counts
}

// The highest number held twice, or null.
export function pairedNumber(cards: readonly CardName[]): CardName | null {
  const counts = countsOf(cards)
  let best: CardName | null = null
  for (const [c, n] of counts)
    if (CARDS[c].kind === 'number' && n >= 2 && (!best || CARDS[c].value > CARDS[best].value)) best = c
  return best
}

// "Two 10s".
export function describePair(card: CardName): string {
  return `Two ${CARDS[card].value}s`
}

// The number that busts the hand, held twice with no Second chance to cover
// it, or null: what the bust line names.
export function bustingPair(cards: readonly CardName[]): CardName | null {
  return scoreHand(cards).bust ? pairedNumber(cards) : null
}

const ORDINALS = ['', 'first', 'second', 'third', 'fourth']

// What the hand's Second chance cards cover (scoring.ts), so a hand holding
// two of a number does not look misread: "Second chance covers the second
// 12", "Second chances cover the second and third 12". Empty when none.
export function describeCovered(covered: readonly number[]): string {
  if (covered.length === 0) return ''
  const copies = new Map<number, number>()
  for (const v of covered) copies.set(v, (copies.get(v) ?? 0) + 1)
  const which = [...copies].map(
    ([value, n]) =>
      `the ${Array.from({ length: n }, (_, i) => ORDINALS[i + 2] ?? `${i + 2}th`).join(' and ')} ${value}`,
  )
  return `${covered.length === 1 ? 'Second chance covers' : 'Second chances cover'} ${which.join(' and ')}`
}

// Different numbers in the hand.
export function numberCount(cards: readonly CardName[]): number {
  return new Set(cards.filter((c) => CARDS[c].kind === 'number')).size
}

// Whether the hand can be saved: at least one card, and no more numbers than
// a round allows.
export function canSave(cards: readonly CardName[]): boolean {
  return cards.length > 0 && numberCount(cards) <= MAX_NUMBERS
}

// The working line of the bottom bar: "31 ×2, +4 · 4 of 7 numbers",
// "28, +15 bonus · 7 of 7 numbers".
export function working(cards: readonly CardName[], bonus?: number): string {
  if (cards.length === 0) return 'No cards picked yet'
  const count = numberCount(cards)
  if (count > MAX_NUMBERS) return `${count} numbers, a hand stops at ${MAX_NUMBERS}`
  const b = scoreHand(cards, { bonus }).breakdown
  const parts: string[] = []
  if (count > 0 || b.doubled) parts.push(b.doubled ? `${b.numberTotal} ×2` : String(b.numberTotal))
  for (const p of b.plus) parts.push(`+${p}`)
  if (b.sevenCardBonus) parts.push(`+${b.sevenCardBonus} bonus`)
  const sum = parts.length > 0 ? parts.join(', ') : 'No points'
  return `${sum} · ${count} of ${MAX_NUMBERS} numbers`
}

// A saved hand's cards for a list (D12): numbers high to low, ×2, plus cards
// high to low, then action cards. "12 · 9 · 7 · 3 · ×2 · +4 · Second chance".
export function describeCards(cards: readonly CardName[]): string {
  const order = (c: CardName) => {
    const info = CARDS[c]
    if (info.kind === 'number') return 100 - info.value
    if (info.kind === 'times') return 200
    if (info.kind === 'plus') return 300 - info.value
    return 400 + info.id
  }
  return [...cards]
    .sort((a, b) => order(a) - order(b))
    .map(keyLabel)
    .join(' · ')
}
