// The card classes from docs/classes.md, in class-id order. The detector, the
// generator and the app share this list, so do not rename or reorder it.
// biome-ignore format: one line per kind of card
export const CARD_CLASSES = [
  'n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8', 'n9', 'n10', 'n11', 'n12',
  'plus2', 'plus4', 'plus6', 'plus8', 'plus10',
  'x2',
  'freeze', 'flip_three', 'second_chance',
  'back',
] as const

export type CardName = (typeof CARD_CLASSES)[number]

export type CardKind = 'number' | 'plus' | 'times' | 'action' | 'back'

export interface CardInfo {
  name: CardName
  id: number
  kind: CardKind
  // Face value of a number card, or the bonus of a plus card; 0 otherwise.
  value: number
  label: string
}

const ACTION_LABELS: Partial<Record<CardName, string>> = {
  freeze: 'Freeze',
  flip_three: 'Flip three',
  second_chance: 'Second chance',
}

function describe(name: CardName, id: number): CardInfo {
  if (name.startsWith('n')) {
    const value = Number(name.slice(1))
    return { name, id, kind: 'number', value, label: String(value) }
  }
  if (name.startsWith('plus')) {
    const value = Number(name.slice(4))
    return { name, id, kind: 'plus', value, label: `+${value}` }
  }
  if (name === 'x2') return { name, id, kind: 'times', value: 0, label: '×2' }
  if (name === 'back') return { name, id, kind: 'back', value: 0, label: 'Card back' }
  return { name, id, kind: 'action', value: 0, label: ACTION_LABELS[name] ?? name }
}

export const CARDS: Record<CardName, CardInfo> = Object.fromEntries(
  CARD_CLASSES.map((name, id) => [name, describe(name, id)]),
) as Record<CardName, CardInfo>

export function isCardName(value: unknown): value is CardName {
  return typeof value === 'string' && (CARD_CLASSES as readonly string[]).includes(value)
}

export const NUMBER_CARDS = CARD_CLASSES.filter((n) => CARDS[n].kind === 'number')
export const PLUS_CARDS = CARD_CLASSES.filter((n) => CARDS[n].kind === 'plus')
export const ACTION_CARDS = CARD_CLASSES.filter((n) => CARDS[n].kind === 'action')
