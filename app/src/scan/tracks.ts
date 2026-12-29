// A steady view of the cards across frames. The model's confidence in a card
// swings from frame to frame (a +2 between 0.56 and 0.95 in the phone's
// captures), it sometimes reads one card as another class for a few frames
// (the same +2 as an x2 at 0.9 for three frames running), and boxes come and
// go, so the page follows each card as a track:
//
// - a track is one card, wherever the model's boxes for it fall: a box of
//   another class on the same spot (SAME_BOX_IOU) is the model reading that
//   card differently, not another card, and its label is the class with the
//   most smoothed evidence, changing only when another class leads by
//   CLASS_MARGIN;
// - it is counted once CONFIRM_FRAMES frames in a row read it (as anything)
//   at or over the threshold, and stays counted until CONFIRM_FRAMES frames in
//   a row read it well below (SHOW_MARGIN under the threshold) or it has been
//   missing for more than MAX_MISSES frames. One frame never switches a card
//   on or off: replaying the phone's frames at its 8 a second, single-frame
//   spikes showed a phantom 2 for an eighth of a second;
// - a card that is not counted but has been read at UNSURE_FLOOR or more
//   for CONFIRM_FRAMES frames in a row is unsure: perhaps a card mostly
//   hidden under others (hand.ts decides whether that matters). It stays
//   unsure until CONFIRM_FRAMES frames in a row read it under the floor: an
//   x2 under two 10s read between 0.2 and 0.4 from frame to frame;
// - a counted card is wavering while its reading is in doubt: its label
//   changed in the last STEADY_MS, this frame does not read it as its label
//   or reads it more strongly as another class, its label's evidence is
//   under the threshold, or another class's evidence is within CLASS_MARGIN
//   of it. A plus card or x2 that another card holds is no rival (no hand
//   holds two). A wavering card shows as
//   unsure and holds the lock (session.ts) until it has read as one class
//   for the hold. In the first real game a +8 was read as +2 at 0.84 for a
//   moment, then as +6 0.46 and +8 0.37, and locked as a +2 while its +2
//   evidence faded;
// - it keeps its identity (and its tick) through missed frames, and its
//   drawn position eases towards the detector's;
// - the hand, the bust and edge rules and the lock all read the tracks, not
//   the raw frame.

import { CARDS, type CardName } from '../cards'
import { type Box, boxCentre, boxRelation, type Detection } from './detect'

// A counted card stops counting when frames read it this far under the threshold.
export const SHOW_MARGIN = 0.2
// Frames in a row that switch a card on, or off.
export const CONFIRM_FRAMES = 2
// The lowest read a track starts from, and that keeps an uncounted card
// unsure. In the phone's captures an x2 mostly under other cards read 0.26
// to 0.40; boxes under 0.25 were mostly not cards at all.
export const UNSURE_FLOOR = 0.25
// A card missing from this many frames in a row still counts; one more and it goes.
export const MAX_MISSES = 2
// Boxes overlapping this much are the same card, whatever class they read as.
// Two cards stacked half a card apart overlap far less (IoU about 0.3).
export const SAME_BOX_IOU = 0.7
// A card's label changes when another class's evidence leads by this much.
export const CLASS_MARGIN = 0.2
// A detection takes a track of its class whose box centre is within this
// many card widths of its own: at 8 frames a second a hand-held card moves
// far less, and a read of its class on the card beside it is further away.
export const MATCH_DISTANCE = 0.5
// Counted this long without a break: steady (green).
export const STEADY_MS = 500
// Time constant of the easing: about two thirds of the way in this long.
export const EASE_MS = 90
// Weight of the newest frame in the smoothed evidence: a card read as another
// class needs about four frames running (half a second on the phone) to
// change its label.
const SCORE_WEIGHT = 0.3

export interface Track {
  id: number
  // What the card reads as (the class with the most evidence, see above).
  cls: CardName
  // The detector's latest box for it, in the region's pixels.
  box: Box
  // Where its tick is drawn (eased towards the box's centre), and the card's width.
  x: number
  y: number
  w: number
  // The smoothed evidence for its class, and for every class it has read as.
  score: number
  votes: Partial<Record<CardName, number>>
  // Counted in the hand, or not counted but perhaps there (see above).
  on: boolean
  unsure: boolean
  // Frames in a row without a matching detection.
  misses: number
  // Frames in a row arguing for switching it: at or over the threshold while
  // off, well under it while on.
  streak: number
  // Frames in a row arguing for switching unsure: read at UNSURE_FLOOR or
  // more while not unsure, under it while unsure.
  doubt: number
  // When it was last turned on (for steady), Infinity while off.
  since: number
  // The class of this frame's strongest read of it; null when missing.
  read: CardName | null
  // When its label last changed; -Infinity if never since it started.
  clsSince: number
  // Its reading is in doubt (see above).
  wavering: boolean
}

export type TickLook = 'settling' | 'steady' | 'action'

// Updates the tracks with one frame's card detections (no card backs). Each
// detection takes the nearest track of its class within MATCH_DISTANCE,
// pairs taken nearest first, so two 5s keep a track each. (Within two widths,
// a +2 whose box dipped out for a frame took over a weak +2 read on the x2
// beside it.) A detection left over that lies on a card's box (any class) is
// more evidence for that card; any other starts a track.
export function updateTracks(
  tracks: readonly Track[],
  detections: readonly Detection[],
  now: number,
  threshold: number,
): Track[] {
  const off = threshold - SHOW_MARGIN
  const pairs: { t: number; d: number; distance: number }[] = []
  detections.forEach((d, di) => {
    const c = boxCentre(d.box)
    const w = d.box.x2 - d.box.x1
    tracks.forEach((t, ti) => {
      const distance = Math.hypot(t.box.x1 + t.box.x2 - 2 * c.x, t.box.y1 + t.box.y2 - 2 * c.y) / 2
      if (t.cls === d.cls && distance <= MATCH_DISTANCE * Math.max(w, t.w)) pairs.push({ t: ti, d: di, distance })
    })
  })
  pairs.sort((a, b) => a.distance - b.distance)
  // The detections each track (old ones first, then new) sees this frame.
  const seen: Detection[][] = tracks.map(() => [])
  const boxes: Box[] = tracks.map((t) => t.box)
  const taken = new Set<number>()
  for (const p of pairs) {
    if (taken.has(p.d) || seen[p.t]!.length > 0) continue
    seen[p.t]!.push(detections[p.d]!)
    taken.add(p.d)
  }
  const rest = detections.filter((_, di) => !taken.has(di)).sort((a, b) => b.score - a.score)
  for (const d of rest) {
    let best = -1
    let bestIou = SAME_BOX_IOU
    boxes.forEach((b, ti) => {
      const iou = boxRelation(b, d.box).iou
      if (iou >= bestIou) [best, bestIou] = [ti, iou]
    })
    if (best >= 0) seen[best]!.push(d)
    else if (d.score >= Math.min(off, UNSURE_FLOOR)) {
      seen.push([d])
      boxes.push(d.box)
    }
  }

  let nextId = Math.max(0, ...tracks.map((t) => t.id)) + 1
  const next: Track[] = []
  // The classes each track was read as this frame.
  const readNow = new Map<number, Set<CardName>>()
  seen.forEach((frame, ti) => {
    const t: Track | undefined = tracks[ti]
    if (frame.length === 0) {
      // Missing from this frame: it keeps its place and state for a while.
      if (t && t.misses < MAX_MISSES) next.push({ ...t, misses: t.misses + 1, streak: t.on ? t.streak : 0, read: null })
      return
    }
    const strongest = frame.reduce((a, b) => (b.score > a.score ? b : a))
    const votes = vote(t?.votes ?? {}, frame, t ? SCORE_WEIGHT : 1)
    const cls = label(t?.cls ?? strongest.cls, votes)
    const wasOn = t?.on ?? false
    const arguing = wasOn ? strongest.score < off : strongest.score >= threshold
    const streak = arguing ? (t?.streak ?? 0) + 1 : 0
    const on = streak >= CONFIRM_FRAMES ? !wasOn : wasOn
    const wasUnsure = t?.unsure ?? false
    const doubting = wasUnsure ? strongest.score < UNSURE_FLOOR : strongest.score >= UNSURE_FLOOR
    const doubt = doubting ? (t?.doubt ?? 0) + 1 : 0
    const unsure = doubt >= CONFIRM_FRAMES ? !wasUnsure : wasUnsure
    const box = strongest.box
    const { x, y } = t ?? boxCentre(box)
    const id = t?.id ?? nextId++
    readNow.set(id, new Set(frame.map((d) => d.cls)))
    next.push({
      id,
      cls,
      box,
      x,
      y,
      w: box.x2 - box.x1,
      score: votes[cls] ?? 0,
      votes,
      on,
      unsure: unsure && !on,
      misses: 0,
      streak: on === wasOn ? streak : 0,
      doubt: unsure === wasUnsure ? doubt : 0,
      since: on ? (wasOn ? t!.since : now) : Infinity,
      read: strongest.cls,
      clsSince: t?.clsSince ?? Number.NEGATIVE_INFINITY,
      wavering: false,
    })
  })
  const before = new Map(tracks.map((t) => [t.id, t.cls]))
  const settled = oneOfEach(next, readNow)
  return settled
    .map((t) => {
      const was = before.get(t.id)
      const clsSince = was !== undefined && was !== t.cls ? now : t.clsSince
      if (t.read === null) return { ...t, clsSince }
      // A plus card or x2 another card holds is no rival: no hand holds two.
      const free = (cls: CardName) => !(isOneOff(cls) && settled.some((o) => o !== t && o.cls === cls))
      const readAs = readNow.get(t.id) ?? new Set<CardName>()
      return { ...t, clsSince, wavering: wavering(t, readAs, clsSince, now, threshold, free) }
    })
    .sort((a, b) => a.id - b.id)
}

function isOneOff(cls: CardName): boolean {
  const kind = CARDS[cls].kind
  return kind === 'plus' || kind === 'times'
}

function wavering(
  t: Track,
  readAs: ReadonlySet<CardName>,
  clsSince: number,
  now: number,
  threshold: number,
  free: (cls: CardName) => boolean,
): boolean {
  const lead = t.votes[t.cls] ?? 0
  const rivals = (Object.entries(t.votes) as [CardName, number][]).filter(([c]) => c !== t.cls && free(c))
  const rival = Math.max(0, ...rivals.map(([, v]) => v))
  // Read this frame as another class (one no other card holds), or not as
  // its own class at all.
  const readAsAnother = !readAs.has(t.cls) || (t.read !== null && t.read !== t.cls && free(t.read))
  return now - clsSince < STEADY_MS || readAsAnother || lead < threshold || rival >= lead - CLASS_MARGIN
}

// No hand holds two of a plus card or x2. When two cards read as the same
// one, the weaker takes its next-best class if that is nearly as likely, no
// other card holds it, and it read as that class this frame: a blurred +2
// read as x2 0.67 and +2 0.56, beside the real x2 at 0.93, is the +2. Old
// evidence never pushes it onto a class it is not being read as (a +6 losing
// to another +6 must not become the +2 it was misread as earlier).
function oneOfEach(tracks: Track[], readNow: ReadonlyMap<number, ReadonlySet<CardName>>): Track[] {
  const held = new Map<CardName, Track>()
  for (const t of [...tracks].sort((a, b) => b.score - a.score)) {
    const kind = CARDS[t.cls].kind
    if (kind !== 'plus' && kind !== 'times') continue
    if (!held.has(t.cls)) {
      held.set(t.cls, t)
      continue
    }
    const alt = (Object.entries(t.votes) as [CardName, number][])
      .filter(
        ([cls, v]) =>
          cls !== t.cls &&
          v >= t.score - CLASS_MARGIN &&
          readNow.get(t.id)?.has(cls) === true &&
          !tracks.some((o) => o !== t && o.cls === cls),
      )
      .sort((a, b) => b[1] - a[1])[0]
    if (alt) Object.assign(t, { cls: alt[0], score: alt[1] })
  }
  return tracks
}

// Each class's evidence moves towards its best score this frame (0 if the
// card was not read as it); evidence that has faded away is dropped.
function vote(old: Track['votes'], frame: readonly Detection[], weight: number): Track['votes'] {
  const now = new Map<CardName, number>()
  for (const d of frame) now.set(d.cls, Math.max(now.get(d.cls) ?? 0, d.score))
  const votes: Track['votes'] = {}
  for (const cls of new Set([...(Object.keys(old) as CardName[]), ...now.keys()])) {
    const before = old[cls] ?? 0
    const v = before + ((now.get(cls) ?? 0) - before) * weight
    if (v >= 0.02) votes[cls] = v
  }
  return votes
}

function label(current: CardName, votes: Track['votes']): CardName {
  let lead = current
  for (const [cls, v] of Object.entries(votes) as [CardName, number][]) if (v > (votes[lead] ?? 0)) lead = cls
  return lead !== current && (votes[lead] ?? 0) > (votes[current] ?? 0) + CLASS_MARGIN ? lead : current
}

// Tracks flagged this frame, and those flagged within the last MAX_MISSES
// frames that still exist and are not counted, with the frames since each
// was last flagged: a '?' that a weak read flags only now and then stays put.
export function holdFlags(
  held: ReadonlyMap<number, number>,
  flagged: readonly Track[],
  tracks: readonly Track[],
): Map<number, number> {
  const next = new Map<number, number>()
  const now = new Set(flagged.map((t) => t.id))
  for (const t of tracks) {
    if (t.on) continue
    if (now.has(t.id)) next.set(t.id, 0)
    else if ((held.get(t.id) ?? Infinity) < MAX_MISSES) next.set(t.id, held.get(t.id)! + 1)
  }
  return next
}

// Moves each tick part of the way to its card's centre, for a frame dt ms long.
export function easeTracks(tracks: readonly Track[], dt: number): Track[] {
  const k = 1 - Math.exp(-Math.max(0, dt) / EASE_MS)
  return tracks.map((t) => {
    const c = boxCentre(t.box)
    return { ...t, x: t.x + (c.x - t.x) * k, y: t.y + (c.y - t.y) * k }
  })
}

export function tickLook(track: Track, now: number): TickLook {
  if (track.wavering) return 'settling'
  if (CARDS[track.cls].kind === 'action') return 'action'
  return now - track.since >= STEADY_MS ? 'steady' : 'settling'
}

// A track as a detection, for the hand rules.
export function trackDetection(track: Track): Detection {
  return { cls: track.cls, score: track.score, box: track.box }
}
