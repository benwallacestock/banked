// How to lay cards out so they scan well, in plain words. Some limits are
// physical: the model cannot read a number that another card covers. Each
// line comes from what went wrong in the phone's captures.

export const LAYOUT_TIPS: readonly string[] = [
  'Lay the hand in a line or a loose group, with every card’s number showing.',
  'Don’t let one card cover another’s number. Keep +2 and ×2 cards fully in view: half covered, they look alike.',
  'Two of the same number? Put them side by side, not one on the other.',
  'Keep the draw pile, the discards, the box and other players’ cards out of the picture.',
  'Fill the frame with one player’s hand and hold still for a second.',
  'Tilt the phone if the shiny cards catch the light.',
]

// What to do about a reason the page will not lock (hand.ts), if there is
// something the player can do.
export function tipFor(blocker: string): string | null {
  if (blocker.startsWith('At the edge')) return 'Step back so every card is in view, and keep the draw pile out of it.'
  if (blocker.startsWith('Two cards read as'))
    return 'Keep +2 and ×2 cards fully in view: half covered, they look alike.'
  return null
}

// Cards apart from the hand are left out; usually a pile or someone else's cards.
export const LEFT_OUT_TIP = 'Move the draw pile and other cards out of view.'
