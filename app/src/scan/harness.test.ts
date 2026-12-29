import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import type { Detection } from './detect'
import { type ReplayFrame, type ReplayHand, replayAll, replayHand, summarise } from './harness'
import { DEFAULT_RULES } from './session'

const region = { x: 0, y: 0, w: 640, h: 384 }
function frame(cards: CardName[], score = 0.95): ReplayFrame {
  const detections: Detection[] = cards.map((cls, i) => ({
    cls,
    score,
    box: { x1: 100 + i * 70, y1: 140, x2: 160 + i * 70, y2: 230 },
  }))
  return { id: cards.join('-'), region, threshold: 0.5, detections }
}
function hand(truth: CardName[], lock: ReplayFrame, history: ReplayFrame[] = [], previous: CardName[] | null = null) {
  return { id: '20261218-000000-000-test', split: 'test', truth, previous, history, lock } satisfies ReplayHand
}

describe('the replay harness', () => {
  it('scores a clear hand right, locked within a second and a half', () => {
    const run = replayHand(hand(['n3', 'n7', 'x2'], frame(['n3', 'n7', 'x2'])), DEFAULT_RULES, { rate: 8, seed: 1 })
    expect(run.outcome).toBe('right')
    expect(run.ms).toBeGreaterThanOrEqual(500)
    expect(run.ms).toBeLessThan(1500)
  })

  it('scores a lock on another hand as wrong', () => {
    expect(replayHand(hand(['n3', 'n9'], frame(['n3', 'n7'])), DEFAULT_RULES, { rate: 8, seed: 1 }).outcome).toBe(
      'wrong',
    )
    // After the hand before, one empty read (the camera passing over the
    // table between players) lets even the same cards lock again.
    const again = hand(['n3', 'n7'], frame(['n3', 'n7']), [], ['n3', 'n7'])
    expect(replayHand(again, DEFAULT_RULES, { rate: 8, seed: 1 }).outcome).toBe('right')
  })

  it('gives the same runs for the same seeds, and summarises them', () => {
    const hands = [hand(['n3', 'n7'], frame(['n3', 'n7'])), hand(['n5'], frame(['n5', 'n6']))]
    const a = replayAll(hands, DEFAULT_RULES, 8, 3)
    expect(replayAll(hands, DEFAULT_RULES, 8, 3)).toEqual(a)
    const s = summarise(a)
    expect(s.runs).toBe(6)
    expect(s.right + s.countIt + s.wrong + s.never).toBe(6)
    expect(s.wrong).toBe(3)
  })
})
