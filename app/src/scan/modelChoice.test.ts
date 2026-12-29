import { describe, expect, it } from 'vitest'
import { type ReplayHand, replayHand } from './harness'
import {
  type Choice,
  EARLY_READS,
  forget,
  fresh,
  MODEL_CHOICE_KEY,
  noteRead,
  outcome,
  pauseReads,
  REMEMBER_MS,
  type Remembered,
  readRemembered,
  reloaded,
  remember,
  SLOW_READ_MS,
  shouldSwitch,
  startChoice,
  switchToSmall,
  WARMUP_READS,
  WINDOW_READS,
} from './modelChoice'
import { DEFAULT_RULES } from './session'

const BUILD = 'f6464b3'
const NOW = Date.UTC(2026, 11, 19, 20)
const scanning = { locked: false, scanning: true }

function reads(choice: Choice, times: number[]): Choice {
  return times.reduce(noteRead, choice)
}
const many = (n: number, ms: number) => Array.from({ length: n }, () => ms)
// The warm-up reads, slow as a first read is, then the reads that count.
const timed = (times: number[]) => [...many(WARMUP_READS, 2000), ...times]

function memory(): Storage {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as unknown as Storage
}

describe('the choice of model by the phone’s speed (the phone build’s Auto)', () => {
  it('starts on the big model', () => {
    expect(startChoice(null, NOW, BUILD)).toMatchObject({ model: 'big', verdict: null, remembered: false })
  })

  it('moves a slow phone to the small model', () => {
    const choice = reads(startChoice(null, NOW, BUILD), timed(many(WINDOW_READS, 450)))
    expect(choice.verdict).toBe('slow')
    expect(shouldSwitch(choice, scanning)).toBe(true)
    expect(switchToSmall(choice).model).toBe('small')
  })

  it('keeps a fast phone on the big model, the user’s phone included', () => {
    // 160 to 240 ms a read on 4 threads.
    const times = Array.from({ length: WINDOW_READS }, (_, i) => 160 + ((i * 37) % 81))
    const choice = reads(startChoice(null, NOW, BUILD), timed(times))
    expect(choice.verdict).toBe('fast')
    expect(shouldSwitch(choice, scanning)).toBe(false)
  })

  it('decides nothing before the window is full, and does not time the warm-up', () => {
    let choice = reads(startChoice(null, NOW, BUILD), many(WARMUP_READS, 5000))
    expect(choice.times).toEqual([])
    choice = reads(choice, many(WINDOW_READS - 1, 450))
    expect(choice.verdict).toBeNull()
    expect(shouldSwitch(choice, scanning)).toBe(false)
  })

  it('is not moved by an outlier: a hiccup, a backgrounded tab, a thermal blip', () => {
    const fast = many(WINDOW_READS, 200)
    // One read of 5 s (the tab hidden mid-read), and a run of slow ones.
    fast[10] = 5000
    for (let i = 20; i < 27; i++) fast[i] = 900
    const choice = reads(startChoice(null, NOW, BUILD), timed(fast))
    expect(choice.verdict).toBe('fast')
    expect(shouldSwitch(choice, scanning)).toBe(false)
  })

  it('lets a phone far too slow go early, but not on a few slow reads', () => {
    const verySlow = reads(startChoice(null, NOW, BUILD), timed(many(EARLY_READS, 1000)))
    expect(verySlow.verdict).toBe('slow')
    const mixed = reads(startChoice(null, NOW, BUILD), timed([...many(4, 200), ...many(EARLY_READS - 4, 1000)]))
    expect(mixed.verdict).toBeNull()
  })

  it('never moves while a hand is locked or the scan is paused (a dialog, the page hidden)', () => {
    const choice = reads(startChoice(null, NOW, BUILD), timed(many(WINDOW_READS, 450)))
    expect(shouldSwitch(choice, { locked: true, scanning: true })).toBe(false)
    expect(shouldSwitch(choice, { locked: false, scanning: false })).toBe(false)
    // Found slow, it waits for the moment: the next read of an unlocked hand,
    // however fast that read was.
    const later = reads(choice, many(5, 100))
    expect(later.verdict).toBe('slow')
    expect(shouldSwitch(later, scanning)).toBe(true)
  })

  it('stays small for the visit: no flapping', () => {
    let choice = switchToSmall(reads(startChoice(null, NOW, BUILD), timed(many(WINDOW_READS, 450))))
    choice = reads(choice, timed(many(3 * WINDOW_READS, 40)))
    expect(choice.model).toBe('small')
    expect(choice.times).toEqual([])
    expect(shouldSwitch(choice, scanning)).toBe(false)
    expect(reloaded(choice).model).toBe('small')
    expect(pauseReads(choice).model).toBe('small')
  })

  it('times afresh after a pause and after a new worker', () => {
    const fast = reads(startChoice(null, NOW, BUILD), timed(many(WINDOW_READS, 200)))
    expect(pauseReads(fast)).toMatchObject({ skip: WARMUP_READS, verdict: 'fast', times: fast.times })
    expect(reloaded(fast)).toMatchObject({ skip: WARMUP_READS, verdict: null, times: [] })
  })

  it('remembers the outcome on the device, and starts the next visit on it', () => {
    const storage = memory()
    const start = startChoice(null, NOW, BUILD)
    const slow = reads(start, timed(many(WINDOW_READS, 450)))
    const kept = outcome(start, slow, NOW, BUILD)
    expect(kept).toEqual({ model: 'small', ms: 450, at: NOW, build: BUILD })
    remember(storage, kept!)
    expect(readRemembered(storage)).toEqual(kept)
    expect(startChoice(readRemembered(storage), NOW + 60_000, BUILD)).toMatchObject({
      model: 'small',
      remembered: true,
    })
    // Only a change of verdict is kept.
    expect(outcome(slow, noteRead(slow, 450), NOW, BUILD)).toBeNull()
    forget(storage)
    expect(readRemembered(storage)).toBeNull()
    expect(storage.getItem(MODEL_CHOICE_KEY)).toBeNull()
  })

  it('times the phone again after an update or a week', () => {
    const small: Remembered = { model: 'small', ms: 450, at: NOW, build: BUILD }
    expect(fresh(small, NOW + REMEMBER_MS - 1, BUILD)).toBe(true)
    expect(startChoice(small, NOW + REMEMBER_MS, BUILD).model).toBe('big')
    expect(startChoice(small, NOW + 1000, 'a1b2c3d').model).toBe('big')
    // A clock put back does not keep it for ever.
    expect(startChoice(small, NOW - 1000, BUILD).model).toBe('big')
    // A fast verdict starts on the big model, as anything else does.
    expect(startChoice({ ...small, model: 'big' }, NOW + 1000, BUILD).model).toBe('big')
  })

  it('reads nothing it cannot trust from storage', () => {
    const storage = memory()
    storage.setItem(MODEL_CHOICE_KEY, '{"model":"huge","ms":1,"at":1,"build":"x"}')
    expect(readRemembered(storage)).toBeNull()
    storage.setItem(MODEL_CHOICE_KEY, 'not json')
    expect(readRemembered(storage)).toBeNull()
    expect(readRemembered(undefined)).toBeNull()
    const refusing = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
      removeItem: () => {
        throw new Error('denied')
      },
    } as unknown as Storage
    expect(readRemembered(refusing)).toBeNull()
    expect(() => remember(refusing, { model: 'small', ms: 1, at: 1, build: 'x' })).not.toThrow()
    expect(() => forget(refusing)).not.toThrow()
  })

  it('draws the line where a hand takes about 2 s to lock', () => {
    // A read is the model's time plus about 35 ms (the phone: 12.9 reads a
    // second at 42.6 ms of model).
    const region = { x: 0, y: 0, w: 640, h: 384 }
    const lock = {
      id: 'clear',
      region,
      threshold: 0.5,
      detections: (['n3', 'n7', 'x2'] as const).map((cls, i) => ({
        cls,
        score: 0.95,
        box: { x1: 100 + i * 70, y1: 140, x2: 160 + i * 70, y2: 230 },
      })),
    }
    const hand: ReplayHand = {
      id: 'clear',
      split: 'test',
      truth: ['n3', 'n7', 'x2'],
      previous: null,
      history: [],
      lock,
    }
    const at = (ms: number) => {
      const runs = Array.from({ length: 20 }, (_, seed) => replayHand(hand, DEFAULT_RULES, { rate: 1000 / ms, seed }))
      return runs.map((r) => r.ms!).sort((a, b) => a - b)[10]!
    }
    // A clear hand, every card at 0.95, locks four reads in; the night's
    // hands, with their doubts and flicker, about six (the table in
    // modelChoice.ts): at the line that is about 2 s. A line much higher
    // would leave even a clear hand over it.
    expect(at(SLOW_READ_MS + 35)).toBeLessThanOrEqual(1500)
    expect(at(240 + 35)).toBeLessThan(at(SLOW_READ_MS + 35))
    expect(at(125)).toBeLessThan(1000)
  })
})
