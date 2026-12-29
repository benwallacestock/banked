// From one frame's detections to a hand, and the rule for locking it.

import { CARD_CLASSES, CARDS, type CardName } from '../cards'
import { describeScore, scoreHand } from '../scoring'
import { type Box, boxRelation, type Detection, sameCard, touchesEdge } from './detect'

// How long the same cards must hold before the frame freezes, counted in
// time so a slower phone waits no longer, and the fewest results that may
// count as holding. Half a second is four results on the phone at 8 a
// second. A reading that may be wrong in the way that costs most (a repeated
// number, a bust; or a card the player waved on as not hidden) holds for
// LOCK_DOUBT_MS. Replaying the phone's frames, a steady hand took 1.15 s to
// lock with a one-second hold, 0.6 s with this.
export const LOCK_HOLD_MS = 500
export const LOCK_DOUBT_MS = 1000
export const LOCK_MIN_FRAMES = 2

// A second box of a class counts as another card, not noise, when it is
// another card's place (not the same card as those kept, by detect.ts's
// sameCard: centres 0.4 card widths apart or more), both it and the first score at least SECOND_CARD_SCORE, and
// no stronger box of another class sits on it (IoU 0.5 or more; that is a
// misread of a different card). Its size and overlap do not matter: a card
// half under another shows a small box that overlaps it. A missed bust gives
// the player points they should not have, a false one shows and is one tap
// to undo, so the rule leans towards two. On the generator's 800 held-out
// images it finds 55 of 68 labelled second number cards and adds a false
// one in 2.4% of images, most of them a card of another class misread; at
// 0.5 it would find one more for a false one in 3.5%.
export const SECOND_CARD_SCORE = 0.6
export const RIVAL_IOU = 0.5

// Number cards and action cards may show twice. Two of a number is a bust
// (docs/classes.md). The deck may hold several of an action card, and they
// score nothing, so both are shown and the score is unchanged (an
// assumption: the rules recorded here do not say). A hand cannot hold two of
// the same plus card or x2 (training/README.md), so a second is a misread
// and only the best counts.
function mayRepeat(card: CardName): boolean {
  const kind = CARDS[card].kind
  return kind === 'number' || kind === 'action'
}

function isAnotherCard(d: Detection, kept: readonly Detection[], all: readonly Detection[]): boolean {
  // kept is best first, so the first of the class scores at least as well.
  if (d.score < SECOND_CARD_SCORE) return false
  const apart = kept.every((k) => !sameCard(k.box, d.box))
  const misread = all.some((o) => o.cls !== d.cls && o.score > d.score && boxRelation(o.box, d.box).iou >= RIVAL_IOU)
  return apart && !misread
}

// The cards of a hand from one frame's detections, in class order: the best
// box of each class at or over the threshold, and any further box of a
// number or action card that is clearly another card. The card back is left
// out (it never scores and is usually the draw pile).
export function handDetections(detections: readonly Detection[], threshold: number): Detection[] {
  const sorted = [...detections].sort((a, b) => b.score - a.score)
  const byClass = new Map<CardName, Detection[]>()
  for (const d of sorted) {
    if (d.cls === 'back' || d.score < threshold) continue
    const kept = byClass.get(d.cls)
    if (!kept) byClass.set(d.cls, [d])
    else if (mayRepeat(d.cls) && isAnotherCard(d, kept, detections)) kept.push(d)
  }
  return CARD_CLASSES.flatMap((c) => byClass.get(c) ?? [])
}

// Number cards held more than once, lowest first, with how many: a bust,
// unless the hand's Second chance cards cover them (scoring.ts).
export function repeatedNumbers(cards: readonly CardName[]): { value: number; count: number }[] {
  const counts = new Map<number, number>()
  for (const c of cards) {
    if (CARDS[c].kind === 'number') counts.set(CARDS[c].value, (counts.get(CARDS[c].value) ?? 0) + 1)
  }
  return [...counts]
    .filter(([, count]) => count > 1)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => a.value - b.value)
}

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four']

// "two 5s", "two 5s and three 7s": what makes the hand a bust.
export function describeRepeats(repeats: readonly { value: number; count: number }[]): string {
  return repeats.map(({ value, count }) => `${COUNT_WORDS[count] ?? count} ${value}s`).join(' and ')
}

// Cards whose boxes are within GROUP_GAP card widths of each other (the
// shorter side of a box, the median over the cards in view) form one group,
// or within GROUP_SPACING times the hand's own spacing (the median gap from
// each card to its nearest, up to MAX_GAP), so a spread row with even gaps
// holds together.
// A card cut by the edge of the picture is weak evidence: it joins only
// within EDGE_GAP. A card already in the hand stays until its gap passes
// STAY_FACTOR times these, so it does not join and leave as the phone shakes.
//
// In the phone's captures, hand cards sat at most 0.42 from their nearest
// (the top card of a column), or 0.31 when cut by the edge; strays sat 0.63
// and more (a card in the game box), or 0.40 and more at the edge (the game
// box read as an 11, a 10 lying at the left edge 0.73 to 1.03 away, which a
// gap of one card width let in and out as the phone moved). On the
// generator's 7,846 labelled scenes these keep 99.3% of hands whole (99.15%
// of spread rows; 99.75% and 99.24% with a gap of one card width), and keep
// 3,821 of 3,836 hand cards cut by the edge.
export const GROUP_GAP = 0.5
export const GROUP_SPACING = 2
export const MAX_GAP = 1
export const EDGE_GAP = 0.35
export const STAY_FACTOR = 1.3
// A second copy of a number is grouped like any other card: one that would
// be in the hand by these distances counts, and the hand is a bust (unless a
// Second chance covers it, scoring.ts). A copy left out as apart is never
// dropped silently: the reading names it (apartCopies) and the locked screen
// offers to count it.
//
// Until 18 December a copy linked more loosely than 0.25 card widths (or the
// hand's spacing) was left out rather than made a bust, added with the
// half-width group on 14 December, when false busts in the captures fell from
// 9 to 1. That fall came from the narrower group: replaying the captures
// without the looser rule for copies leaves the false busts as they were.
// It hid a real bust at 22:13:21 on 18 December: +2, 6 and a second 6 set
// 0.49 below in a column, locked as +8. On the 192 captures with a saved
// label, counting copies like any card reads 160 busts right against 155,
// with the same 3 false busts and 29 missed against 34 (the 22:02:03 and
// 22:13:21 locks among them). On the generator's scenes, where hands never
// hold a repeat but a stray copy of a hand number often lies near, false
// busts go from 4.30% to 4.86% of 7,999 scenes (2.44% to 2.75% of 7,452 in
// the second set): a stray copy 0.25 to 0.5 from the hand, where a stray of
// any other number already joins it. A false bust shows on the locked screen
// and is one tap to fix; a missed one scores points nobody sees.

// The distance between two boxes: 0 when they touch or overlap.
export function boxGap(a: Box, b: Box): number {
  const dx = Math.max(0, b.x1 - a.x2, a.x1 - b.x2)
  const dy = Math.max(0, b.y1 - a.y2, a.y1 - b.y2)
  return Math.hypot(dx, dy)
}

function distanceToBox(p: { x: number; y: number }, b: Box): number {
  return Math.hypot(Math.max(0, b.x1 - p.x, p.x - b.x2), Math.max(0, b.y1 - p.y, p.y - b.y2))
}

export interface GroupOptions<T> {
  // The picture, to tell cards cut by its edge.
  frame?: { w: number; h: number; edgeMargin: number }
  // Cards in the hand last frame.
  member?: (card: T) => boolean
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0
}

// The player's hand among the cards in view: the largest group of cards
// linked as above, the one nearer the centre of the picture if two are as
// large. Cards apart from it (a draw pile, someone else's card) are left out.
export function mainGroup<T extends { box: Box }>(
  cards: readonly T[],
  centre: { x: number; y: number },
  options: GroupOptions<T> = {},
): { kept: T[]; left: T[] } {
  if (cards.length === 0) return { kept: [], left: [] }
  const unit = median(cards.map((c) => Math.min(c.box.x2 - c.box.x1, c.box.y2 - c.box.y1)))
  const { frame, member } = options
  const edge = cards.map((c) => (frame ? touchesEdge(c.box, frame.w, frame.h, frame.edgeMargin) : false))
  const gaps = cards.map((a) => cards.map((b) => boxGap(a.box, b.box) / unit))
  const nearest = (i: number, among: readonly number[]) =>
    Math.min(...among.filter((j) => j !== i).map((j) => gaps[i]![j]!))
  const all = cards.map((_, i) => i)
  const spacing = cards.length > 1 ? median(all.map((i) => nearest(i, all))) : 0
  const join = Math.max(GROUP_GAP, Math.min(MAX_GAP, GROUP_SPACING * spacing))
  const wasIn = cards.map((c) => member?.(c) ?? false)
  // Union-find over cards linked within their pair's gap.
  const parent = cards.map((_, i) => i)
  const find = (i: number): number => {
    if (parent[i] !== i) parent[i] = find(parent[i]!)
    return parent[i]!
  }
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const limit = (edge[i] || edge[j] ? Math.min(join, EDGE_GAP) : join) * (wasIn[i] && wasIn[j] ? STAY_FACTOR : 1)
      if (gaps[i]![j]! <= limit) parent[find(i)] = find(j)
    }
  }
  const groups = new Map<number, number[]>()
  cards.forEach((_, i) => {
    groups.set(find(i), [...(groups.get(find(i)) ?? []), i])
  })
  let best: number[] = []
  let bestDistance = Infinity
  for (const members of groups.values()) {
    const distance = Math.min(...members.map((i) => distanceToBox(centre, cards[i]!.box)))
    if (members.length > best.length || (members.length === best.length && distance < bestDistance)) {
      best = members
      bestDistance = distance
    }
  }
  const inGroup = new Set(best)
  return {
    kept: cards.filter((_, i) => inGroup.has(i)),
    left: cards.filter((_, i) => !inGroup.has(i)),
  }
}

// Rule variants for the replay harness; the defaults are the page's rules.
export interface HandOptions {
  // A copy of a number the hand holds, left out as apart, joins the hand when
  // it lies within this many card widths of it; 0 for off (it is named, and
  // the locked screen offers to count it).
  copyGap: number
  // A card left out that lies within MAX_GAP card widths of the hand and this
  // many card widths of the picture's edge holds the lock as a card at the
  // edge (move back) instead of being left out; 0 for off.
  edgeGuide: number
}

export const DEFAULT_HAND_OPTIONS: HandOptions = { copyGap: 0, edgeGuide: 0 }

function edgeDistance(b: Box, frame: { w: number; h: number }): number {
  return Math.min(b.x1, b.y1, frame.w - b.x2, frame.h - b.y2)
}

// The steady reading of the cards in view: the counted tracks, grouped, then
// the hand rules. hand holds the tracks the hand counts, left those of the
// cards left out as apart from the hand (drawn dimmed, counted for nothing),
// and hidden the unsure ones that may be cards of the hand partly hidden
// under others (hiddenCards). Every copy of a number in the group counts, so
// two make a bust. apartCopies are the cards left out that are another copy
// of a number in the hand: never dropped silently, the screen names them.
export function stableHand<T extends { cls: CardName; score: number; box: Box }>(
  counted: readonly T[],
  region: { w: number; h: number; edgeMargin?: number },
  unsure: readonly T[] = [],
  member?: (card: T) => boolean,
  options: HandOptions = DEFAULT_HAND_OPTIONS,
): {
  hand: T[]
  left: T[]
  apartCopies: T[]
  hidden: T[]
  clashes: string[]
  doubts: string[]
  nearEdge: T[]
} {
  const faces = counted.filter((t) => t.cls !== 'back')
  const frame = { w: region.w, h: region.h, edgeMargin: region.edgeMargin ?? 0 }
  const grouped = mainGroup(faces, { x: region.w / 2, y: region.h / 2 }, { frame, member })
  let { kept, left } = grouped
  const unit = median(faces.map((c) => Math.min(c.box.x2 - c.box.x1, c.box.y2 - c.box.y1)))
  const gapToHand = (t: T) => Math.min(...kept.map((k) => boxGap(k.box, t.box))) / unit
  if (options.copyGap > 0) {
    const numbers = new Set(kept.filter((t) => CARDS[t.cls].kind === 'number').map((t) => t.cls))
    const join = left.filter((t) => numbers.has(t.cls) && gapToHand(t) <= options.copyGap)
    kept = [...kept, ...join]
    left = left.filter((t) => !join.includes(t))
  }
  const nearEdge =
    options.edgeGuide > 0 && kept.length > 0
      ? left.filter((t) => gapToHand(t) <= MAX_GAP && edgeDistance(t.box, frame) <= options.edgeGuide * unit)
      : []
  // handDetections returns the same objects it is given, in class order.
  const hand = handDetections(kept, 0) as T[]
  const held = new Set(hand.map((t) => t.cls))
  return {
    hand,
    left,
    apartCopies: left.filter((t) => CARDS[t.cls].kind === 'number' && held.has(t.cls)),
    hidden: hiddenCards(hand, unsure, frame),
    clashes: impossibleRepeats(kept),
    doubts: edgeDoubts(kept, unsure, frame),
    nearEdge,
  }
}

// Two cards in different places read as one plus card or x2, which no hand
// holds, so one is misread: it holds the lock until the reading settles. In
// the captures every frame with one was wrong (a +2 read as a second x2, an
// x2 as a second +2), and no right frame had one.
export function impossibleRepeats<T extends { cls: CardName; box: Box }>(grouped: readonly T[]): string[] {
  const clashes: string[] = []
  for (const cls of new Set(grouped.map((t) => t.cls))) {
    const kind = CARDS[cls].kind
    if (kind !== 'plus' && kind !== 'times') continue
    const copies = grouped.filter((t) => t.cls === cls)
    if (copies.some((a, i) => copies.slice(i + 1).some((b) => !sameCard(a.box, b.box))))
      clashes.push(`Two cards read as ${CARDS[cls].label}`)
  }
  return clashes
}

// A faint card cut by the edge of the picture lying on the hand may be a hand
// card or nothing (an x2 at the left edge at 18:07:27, a phantom freeze at
// the right edge at 16:04:02): it does not block, but holds the lock longer.
export function edgeDoubts<T extends { cls: CardName; box: Box }>(
  grouped: readonly T[],
  unsure: readonly T[],
  frame: { w: number; h: number; edgeMargin: number },
): string[] {
  const doubts: string[] = []
  const edgeOnHand = unsure.filter(
    (u) =>
      u.cls !== 'back' &&
      touchesEdge(u.box, frame.w, frame.h, frame.edgeMargin) &&
      grouped.some((h) => boxGap(h.box, u.box) === 0),
  )
  if (edgeOnHand.length > 0) doubts.push('A card at the edge is unclear')
  return doubts
}

// Of the cards the model is unsure of (read at 0.25 or more but under the
// threshold, two frames running: tracks.ts), those that may be a card of the
// hand mostly hidden under others: lying on one of the hand's cards, not a
// misread of a hand card of another class (RIVAL_IOU), not a hand card of its
// own class seen again, and not a second plus card or x2, which no hand
// holds. Each blocks the lock until the cards are spread or the player
// waves it on. Low boxes away from the hand (the game box at the edge, a
// draw pile) never count, nor one cut by the edge of the picture (a second
// freeze read at 0.44 there blocked the draw-pile scene's lock for seconds). In the phone's captures this flagged the x2
// hidden under two 10s in both locks that had left it out (0.30 to 0.40),
// and nothing in the 13 other locks.
export function hiddenCards<T extends { cls: CardName; box: Box }>(
  hand: readonly T[],
  unsure: readonly T[],
  frame?: { w: number; h: number; edgeMargin: number },
): T[] {
  return unsure.filter(
    (u) =>
      u.cls !== 'back' &&
      // Cut by the edge of the picture, not hidden under the hand.
      !(frame && touchesEdge(u.box, frame.w, frame.h, frame.edgeMargin)) &&
      hand.some((h) => boxGap(h.box, u.box) === 0) &&
      !hand.some((h) => h.cls !== u.cls && boxRelation(h.box, u.box).iou >= RIVAL_IOU) &&
      !hand.some((h) => h.cls === u.cls && (sameCard(h.box, u.box) || !mayRepeat(u.cls))),
  )
}

export function hiddenBlocker(count: number): string {
  return count === 1
    ? 'One card is partly hidden: spread it so its number shows'
    : `${count} cards are partly hidden: spread them so their numbers show`
}

// The result of a locked hand, with the player's bust mark if they set one:
// otherwise a repeated number card makes it a bust, unless a Second chance
// covers it. Scored by scoring.ts.
export function handResult(cards: readonly CardName[], bustMark: boolean | null) {
  const bust = bustMark ?? scoreHand(cards).bust
  const repeats = bust ? repeatedNumbers(cards) : []
  const score = scoreHand(cards, { bust })
  const line = bust ? (repeats.length > 0 ? `Bust: ${describeRepeats(repeats)}` : 'Bust') : describeScore(score)
  return { bust, repeats, score, line }
}

// Why a frame's hand may not lock, or nothing when it may.
export function lockBlockers(
  hand: readonly Detection[],
  threshold: number,
  frame: { w: number; h: number; edgeMargin: number },
): string[] {
  if (hand.length === 0) return ['No cards']
  const blockers: string[] = []
  const weak = hand.filter((d) => d.score < threshold)
  if (weak.length > 0) blockers.push(`Unsure of ${weak.map((d) => CARDS[d.cls].label).join(', ')}`)
  const cut = hand.filter((d) => touchesEdge(d.box, frame.w, frame.h, frame.edgeMargin))
  if (cut.length > 0) blockers.push(`At the edge: ${cut.map((d) => CARDS[d.cls].label).join(', ')}`)
  // A repeated number is a bust, which is a reading like any other; only a
  // hand that cannot exist at all (more than seven numbers) may not lock.
  blockers.push(...scoreHand([...new Set(hand.map((d) => d.cls))]).problems)
  return blockers
}

export interface LockTrack {
  // The cards held, as a key: class names in class order, repeats included.
  key: string
  since: number
  frames: number
}

// One frame's step of the lock rule, on the cards the hand counts (cards
// left out never count, and tracks.ts keeps ticks steady through jitter). A
// frame that may not lock, or holds different cards, starts the count again.
// progress is the share of the hold done, for the bar.
export function stepLock(
  track: LockTrack | null,
  hand: readonly Detection[],
  canLock: boolean,
  now: number,
  holdMs = LOCK_HOLD_MS,
): { track: LockTrack | null; locked: boolean; progress: number } {
  if (!canLock) return { track: null, locked: false, progress: 0 }
  const key = hand.map((d) => d.cls).join(' ')
  const next = track && track.key === key ? { ...track, frames: track.frames + 1 } : { key, since: now, frames: 1 }
  const held = now - next.since
  return {
    track: next,
    locked: held >= holdMs && next.frames >= LOCK_MIN_FRAMES,
    progress: Math.min(1, held / holdMs),
  }
}

// How long a reading must hold: longer when it may be a bust, the player
// waved on a card that might be hidden, or the reading has doubts
// (readingDoubts).
export function lockHold(cards: readonly CardName[], waved: boolean, doubts: readonly string[] = []): number {
  return waved || doubts.length > 0 || repeatedNumbers(cards).length > 0 ? LOCK_DOUBT_MS : LOCK_HOLD_MS
}
