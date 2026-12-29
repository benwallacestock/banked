import { CARDS, isCardName } from './cards'

export const SEVEN_CARD_BONUS = 15

export interface ScoreBreakdown {
  // Face values of the number cards, highest first.
  numbers: number[]
  numberTotal: number
  doubled: boolean
  // The number total after ×2, if the hand holds it.
  numberTotalAfterDouble: number
  // Values of the plus cards, highest first.
  plus: number[]
  plusTotal: number
  sevenCardBonus: number
}

export interface HandScore {
  score: number
  bust: boolean
  // The extra copies of numbers that the hand's Second chance cards cover
  // (one each), as face values, highest first: such a hand is no bust and
  // scores each number once. Empty for a bust.
  covered: number[]
  // False when the hand cannot have been banked; the score is then unreliable.
  valid: boolean
  problems: string[]
  breakdown: ScoreBreakdown
}

// Scores one player's banked hand by the rules in docs/classes.md:
// add the number cards, double that total if the hand holds x2, add the plus
// cards, and add 15 for seven different number cards. A bust scores 0: one
// marked as a bust, or one holding more extra copies of numbers (a pair is
// one extra, three of a number two) than it holds Second chance cards. Each
// Second chance covers one extra copy, which then counts for nothing: the
// cards were left on the table, but in the game the copy was discarded with
// the Second chance. A bust's cards are kept with it. Action cards and card
// backs score nothing.
export function scoreHand(cards: readonly string[], options: { bust?: boolean; bonus?: number } = {}): HandScore {
  const problems: string[] = []
  const numbers: number[] = []
  const plus: number[] = []
  let doubled = false
  let secondChances = 0

  for (const card of cards) {
    if (!isCardName(card)) {
      problems.push(`Unknown card "${card}".`)
      continue
    }
    const info = CARDS[card]
    if (info.kind === 'number') numbers.push(info.value)
    else if (info.kind === 'plus') plus.push(info.value)
    else if (info.kind === 'times') doubled = true
    else if (card === 'second_chance') secondChances += 1
  }

  const seen = new Set<number>()
  const extra: number[] = []
  for (const n of numbers) {
    if (seen.has(n)) extra.push(n)
    seen.add(n)
  }
  if (seen.size > 7) {
    problems.push('More than seven number cards: the round ends at seven.')
  }

  const bust = (options.bust ?? false) || extra.length > secondChances
  const covered = bust ? [] : extra.sort((a, b) => b - a)
  // Each number once when its extra copies are covered; a bust keeps them
  // all (it scores 0 either way).
  const counted = bust ? numbers : [...seen]
  counted.sort((a, b) => b - a)
  plus.sort((a, b) => b - a)
  const numberTotal = sum(counted)
  const numberTotalAfterDouble = doubled ? numberTotal * 2 : numberTotal
  const plusTotal = sum(plus)
  // Seven different numbers; a bust gets nothing.
  const sevenCardBonus = !bust && seen.size >= 7 ? (options.bonus ?? SEVEN_CARD_BONUS) : 0

  return {
    score: bust ? 0 : numberTotalAfterDouble + plusTotal + sevenCardBonus,
    bust,
    covered,
    valid: problems.length === 0,
    problems,
    breakdown: { numbers: counted, numberTotal, doubled, numberTotalAfterDouble, plus, plusTotal, sevenCardBonus },
  }
}

// One line a person can check against the cards, such as "(12 + 5) ×2 = 34, +6, +15 bonus".
export function describeScore(result: HandScore): string {
  if (result.bust) return 'Bust'
  const b = result.breakdown
  const parts: string[] = []
  if (b.numbers.length > 0) {
    const added = b.numbers.join(' + ')
    if (b.doubled) {
      parts.push(`${b.numbers.length > 1 ? `(${added})` : added} ×2 = ${b.numberTotalAfterDouble}`)
    } else {
      parts.push(b.numbers.length > 1 ? `${added} = ${b.numberTotal}` : added)
    }
  } else if (b.doubled) {
    parts.push('×2 of nothing')
  }
  for (const p of b.plus) parts.push(`+${p}`)
  if (b.sevenCardBonus) parts.push(`+${b.sevenCardBonus} for seven`)
  return parts.length > 0 ? parts.join(', ') : 'No scoring cards'
}

function sum(values: number[]): number {
  return values.reduce((total, v) => total + v, 0)
}
