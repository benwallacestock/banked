// The chip at the top left of the camera strip: what the scan is doing, in
// a few words (D1, D2).

import type { ChipTone } from '../components/StatusChip'
import { keyLabel } from '../entry'
import type { ModelState } from './detector'
import { repeatText, type ScanReading } from './session'
import { tickLook } from './tracks'
import type { CameraStatus } from './useScanner'

export interface ScanStatus {
  tone: ChipTone
  text: string
}

function listLabels(labels: string[]): string {
  return labels.length === 2 ? `${labels[0]} and ${labels[1]}` : labels.join('')
}

export function scanStatus(
  camera: CameraStatus,
  model: ModelState['status'],
  reading: ScanReading,
  readAt: number,
  locked: boolean,
  // A torch the camera offers and is not lit: the dark message suggests it.
  torchOff = false,
): ScanStatus {
  if (camera === 'starting' || camera === 'off') return { tone: 'muted', text: 'Starting the camera' }
  if (model === 'missing' || model === 'failed')
    return { tone: 'muted', text: 'Scanning is not available, tap the cards' }
  // The strip shows this with Try again (components/ScannerLoading.tsx).
  if (model === 'offline') return { tone: 'warn', text: 'The scanner did not download' }
  if (model !== 'ready') return { tone: 'muted', text: 'Getting the scanner ready' }
  const count = reading.hand.length
  const repeats = reading.repeats.length > 0
  if (locked && repeats) return { tone: 'ok', text: `Locked · bust, ${repeatText(reading.repeats).toLowerCase()}` }
  if (locked) return { tone: 'ok', text: `Locked · ${count} ${count === 1 ? 'card' : 'cards'}` }
  // Part of the last hand: it scans once it holds. All of it: the way out is
  // the Scan them button under the strip, or clearing the table.
  if (reading.savedPart) return { tone: 'warn', text: 'Fewer cards than the last hand, hold steady' }
  if (reading.sameAsSaved) return { tone: 'warn', text: 'Last hand’s cards: clear them or Scan them' }
  // The picture has stayed smeared: say why nothing reads, and what helps
  // (quality.ts), before it would say there are no cards.
  if (reading.picture === 'dark')
    return {
      tone: 'warn',
      text: torchOff
        ? 'Too dark to read: hold still or turn on the torch'
        : 'Too dark to read: hold still or add light',
    }
  // Blurred, only with cards in view: a plain table in good light has little
  // detail and measures as smeared too.
  if (reading.picture === 'smeared' && count > 0)
    return { tone: 'warn', text: 'Too blurred to read: hold the phone still' }
  if (count === 0) return { tone: 'muted', text: 'Show one player’s cards' }
  // A bust holds a little longer before it locks.
  if (repeats) return { tone: 'warn', text: `${repeatText(reading.repeats)}, bust?` }
  const blocker = reading.blockers[0]
  if (blocker?.includes('partly hidden')) return { tone: 'warn', text: 'Spread the cards, one is partly hidden' }
  if (blocker?.startsWith('At the edge')) {
    const cut = blocker.slice('At the edge: '.length).split(', ')
    return {
      tone: 'warn',
      text: cut.length === 1 ? `Move back, the ${cut[0]} is at the edge` : 'Move back, cards are at the edge',
    }
  }
  if (blocker?.startsWith('Two cards read as')) {
    return { tone: 'warn', text: `Checking the ${blocker.slice('Two cards read as '.length)}, hold steady` }
  }
  if (blocker?.startsWith('More than seven')) return { tone: 'warn', text: 'More than seven numbers, check the cards' }
  // Cards still settling, and a card just come into view that holds the lock
  // until it counts (a +4 out from under the glare).
  const settling = [
    ...new Set(
      [...reading.hand.filter((t) => tickLook(t, readAt) === 'settling'), ...reading.pending].map((t) =>
        keyLabel(t.cls),
      ),
    ),
  ]
  // Two names fit the chip; more become a count.
  if (settling.length > 2) return { tone: 'warn', text: `Checking ${settling.length} cards, hold steady` }
  if (settling.length > 0) return { tone: 'warn', text: `Checking the ${listLabels(settling)}, hold steady` }
  return { tone: 'warn', text: 'Hold steady' }
}
