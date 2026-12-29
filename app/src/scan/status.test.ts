import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import { EMPTY_READING, type ScanReading } from './session'
import { scanStatus } from './status'
import type { Track } from './tracks'

function track(cls: CardName, since: number): Track {
  return {
    id: Math.random(),
    cls,
    box: { x1: 0, y1: 0, x2: 1, y2: 1 },
    x: 0,
    y: 0,
    w: 1,
    score: 0.9,
    votes: {},
    on: true,
    unsure: false,
    misses: 0,
    streak: 0,
    doubt: 0,
    since,
    read: cls,
    clsSince: Number.NEGATIVE_INFINITY,
    wavering: false,
  }
}

function reading(hand: Track[], blockers: string[] = []): ScanReading {
  return { ...EMPTY_READING, hand, blockers }
}

describe('the scan status chip', () => {
  it('says what is loading', () => {
    expect(scanStatus('starting', 'loading', EMPTY_READING, 0, false).text).toBe('Starting the camera')
    expect(scanStatus('live', 'loading', EMPTY_READING, 0, false).text).toBe('Getting the scanner ready')
    expect(scanStatus('live', 'missing', EMPTY_READING, 0, false).text).toBe('Scanning is not available, tap the cards')
    expect(scanStatus('live', 'offline', EMPTY_READING, 0, false).text).toBe('The scanner did not download')
    expect(scanStatus('live', 'ready', EMPTY_READING, 0, false)).toEqual({
      tone: 'muted',
      text: 'Show one player’s cards',
    })
  })

  it('names the cards still settling, as in D1', () => {
    const hand = [track('n12', 0), track('n3', 900), track('x2', 900)]
    expect(scanStatus('live', 'ready', reading(hand, ['x']), 1000, false)).toEqual({
      tone: 'warn',
      text: 'Checking the 3 and ×2, hold steady',
    })
    expect(scanStatus('live', 'ready', reading([track('n12', 0)]), 1000, false).text).toBe('Hold steady')
    const more = [track('n3', 900), track('n4', 900), track('n5', 900)]
    expect(scanStatus('live', 'ready', reading(more), 1000, false).text).toBe('Checking 3 cards, hold steady')
  })

  it('names a card that has just come into view and holds the lock', () => {
    const hand = [track('n12', 0), track('freeze', 0)]
    const pending = { ...EMPTY_READING, hand, pending: [track('plus4', 1000)], blockers: ['Checking plus4'] }
    expect(scanStatus('live', 'ready', pending, 1000, false)).toEqual({
      tone: 'warn',
      text: 'Checking the +4, hold steady',
    })
  })

  it('names a card whose reading is in doubt, steady or not', () => {
    const eight = { ...track('plus8', 0), wavering: true }
    expect(scanStatus('live', 'ready', reading([track('n12', 0), eight], ['Checking plus8']), 1000, false)).toEqual({
      tone: 'warn',
      text: 'Checking the +8, hold steady',
    })
  })

  it('says when the picture is too dark or too blurred to read, before saying there are no cards', () => {
    expect(scanStatus('live', 'ready', { ...EMPTY_READING, picture: 'dark' }, 1000, false)).toEqual({
      tone: 'warn',
      text: 'Too dark to read: hold still or add light',
    })
    expect(scanStatus('live', 'ready', { ...EMPTY_READING, picture: 'dark' }, 1000, false, true).text).toBe(
      'Too dark to read: hold still or turn on the torch',
    )
    expect(scanStatus('live', 'ready', { ...reading([track('n12', 0)]), picture: 'smeared' }, 1000, false).text).toBe(
      'Too blurred to read: hold the phone still',
    )
    expect(scanStatus('live', 'ready', { ...reading([track('n12', 0)]), picture: 'dark' }, 1000, true).text).toBe(
      'Locked · 1 card',
    )
  })

  it('reads Locked with the count, as in D2', () => {
    const hand = Array.from({ length: 7 }, (_, i) => track(`n${i}` as CardName, 0))
    expect(scanStatus('live', 'ready', reading(hand), 1000, true)).toEqual({ tone: 'ok', text: 'Locked · 7 cards' })
  })

  it('asks about two of a number, and says what holds the lock', () => {
    const hand = [track('n10', 0), track('n10', 0)]
    const twoTens = { ...reading(hand), repeats: [{ value: 10, count: 2 }] }
    expect(scanStatus('live', 'ready', twoTens, 1000, false)).toEqual({ tone: 'warn', text: 'Two 10s, bust?' })
    expect(scanStatus('live', 'ready', twoTens, 1000, true)).toEqual({ tone: 'ok', text: 'Locked · bust, two 10s' })
    const twoPairs = {
      ...twoTens,
      repeats: [
        { value: 3, count: 2 },
        { value: 10, count: 2 },
      ],
    }
    expect(scanStatus('live', 'ready', twoPairs, 1000, true).text).toBe('Locked · bust, two 3s')
    expect(scanStatus('live', 'ready', reading(hand, ['At the edge: 12']), 1000, false).text).toBe(
      'Move back, the 12 is at the edge',
    )
    expect(scanStatus('live', 'ready', reading(hand, ['At the edge: 12, 3']), 1000, false).text).toBe(
      'Move back, cards are at the edge',
    )
    expect(
      scanStatus(
        'live',
        'ready',
        reading(hand, ['One card is partly hidden: spread it so its number shows']),
        1000,
        false,
      ).text,
    ).toBe('Spread the cards, one is partly hidden')
  })
  it('says part of the last hand scans once it holds, and how out of the whole of it', () => {
    expect(
      scanStatus('live', 'ready', { ...EMPTY_READING, sameAsSaved: true, savedPart: true }, 1000, false).text,
    ).toBe('Fewer cards than the last hand, hold steady')
    expect(scanStatus('live', 'ready', { ...EMPTY_READING, sameAsSaved: true }, 1000, false).text).toBe(
      'Last hand’s cards: clear them or Scan them',
    )
  })
  it('says blurred only with cards in view: a plain table in good light measures as smeared too', () => {
    expect(scanStatus('live', 'ready', { ...EMPTY_READING, picture: 'smeared' }, 1000, false).text).toBe(
      'Show one player’s cards',
    )
  })
})
