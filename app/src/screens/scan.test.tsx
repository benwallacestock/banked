import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CardName } from '../cards'
import { type AppState, initialState, reducer } from '../game'
import { EMPTY_READING, type ScanReading } from '../scan/session'
import type { Track } from '../scan/tracks'
import type { Scanner } from '../scan/useScanner'
import { load } from '../storage'
import { headerLine, renderApp } from '../test/helpers'

// The entry screen with a scanner whose readings the test sets.
const fake = vi.hoisted(() => ({
  value: null as unknown as Scanner,
  listeners: new Set<() => void>(),
  active: false,
  // Screens using the scanner now: the camera runs only while one does.
  mounted: 0,
}))
vi.mock('../scan/useScanner', async () => {
  const { useEffect, useReducer } = await import('react')
  return {
    useScanner: (active: boolean) => {
      fake.active = active
      const [, force] = useReducer((n: number) => n + 1, 0)
      useEffect(() => {
        fake.mounted++
        return () => {
          fake.mounted--
        }
      }, [])
      useEffect(() => {
        fake.listeners.add(force)
        return () => {
          fake.listeners.delete(force)
        }
      }, [])
      return fake.value
    },
  }
})

const NOW = 10_000

function track(cls: CardName, steady: boolean): Track {
  return {
    id: Math.random(),
    cls,
    box: { x1: 0, y1: 0, x2: 10, y2: 10 },
    x: 5,
    y: 5,
    w: 10,
    score: 0.9,
    votes: {},
    on: true,
    unsure: false,
    misses: 0,
    streak: 0,
    doubt: 0,
    // Steady after half a second (tracks.ts STEADY_MS).
    since: steady ? NOW - 1000 : NOW - 100,
    read: cls,
    clsSince: Number.NEGATIVE_INFINITY,
    wavering: false,
  }
}

function scan(change: Omit<Partial<Scanner>, 'reading'> & { hand?: Track[]; reading?: Partial<ScanReading> }) {
  const { hand, reading, ...rest } = change
  fake.value = {
    ...fake.value,
    ...rest,
    reading: { ...fake.value.reading, ...(hand ? { hand, blockers: [] } : {}), ...reading },
  }
  act(() => {
    for (const listener of fake.listeners) listener()
  })
}

function started(): AppState {
  return reducer(initialState(), {
    type: 'begin',
    players: [
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Ben' },
    ],
    camera: true,
  })
}

const key = (name: string) => screen.getByRole('button', { name })

function readyModel(): Scanner['model'] {
  return {
    status: 'ready',
    backend: 'wasm',
    file: 'm.onnx',
    fileBytes: 1,
    inputW: 640,
    inputH: 384,
    portrait: null,
    threads: 1,
    isolated: false,
    id: 'big',
    auto: true,
    threshold: 0.5,
  }
}

beforeEach(() => {
  fake.value = {
    stripRef: { current: null },
    videoRef: () => {},
    canvasRef: { current: null },
    camera: 'live',
    model: { status: 'loading', since: 0, progress: null },
    reading: EMPTY_READING,
    readAt: NOW,
    locked: false,
    captures: undefined,
    retry: vi.fn(),
    retryScanner: vi.fn(),
    newHand: vi.fn(() => {
      fake.value = { ...fake.value, locked: false, reading: EMPTY_READING }
    }),
    scanSame: vi.fn(),
    label: vi.fn(),
    torch: { available: false, on: false, toggle: vi.fn() },
    perfLine: null,
    choose: vi.fn(),
    measureAgain: vi.fn(),
    liveTest: vi.fn(),
  }
  fake.value.model = {
    status: 'ready',
    backend: 'wasm',
    file: 'm.onnx',
    fileBytes: 1,
    inputW: 640,
    inputH: 384,
    portrait: null,
    threads: 1,
    isolated: false,
    id: 'big',
    auto: true,
    threshold: 0.5,
  }
})
afterEach(cleanup)

describe('scanning on the entry screen', () => {
  it('turns keys on for steady cards and unsure for settling ones', () => {
    renderApp('/hand', started())
    scan({ hand: [track('n12', true), track('n3', false), track('second_chance', true)] })
    expect(key('12').getAttribute('aria-pressed')).toBe('true')
    expect(key('3').getAttribute('aria-pressed')).toBe('mixed')
    expect(key('Second chance').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('15', { selector: 'div' })).toBeTruthy()
    expect(screen.getByText('Checking the 3, hold steady')).toBeTruthy()
  })

  it('shows no captures badge or test options outside the phone build', () => {
    fake.value = {
      ...fake.value,
      captures: { count: 3, bytes: 1, limitBytes: 10, sampling: true },
      perfLine: '4 threads',
    }
    renderApp('/hand', started())
    expect(screen.queryByText(/captures/)).toBeNull()
    expect(screen.queryByRole('button', { name: /captures/ })).toBeNull()
    expect(screen.queryByText(/Slow phone|Measure again|Test options|Run benchmark|Benchmark/)).toBeNull()
  })

  it('never names a model, even while it swaps one for another', () => {
    fake.value = {
      ...fake.value,
      perfLine: 'small (auto) · 4 threads · 61 ms',
      model: { status: 'loading', since: Date.now(), progress: null },
    }
    renderApp('/hand', started())
    expect(screen.getByText('Getting the scanner ready')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/model|\bAI\b|small|auto\)/i)
  })

  it('offers the torch where the camera has one, and suggests it when too dark to read', () => {
    renderApp('/hand', started())
    expect(screen.queryByRole('button', { name: 'Torch' })).toBeNull()
    fake.value = { ...fake.value, torch: { available: true, on: false, toggle: vi.fn() } }
    scan({ reading: { picture: 'dark' } })
    const torch = key('Torch')
    expect(torch.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('Too dark to read: hold still or turn on the torch')).toBeTruthy()
    act(() => torch.click())
    expect(fake.value.torch.toggle).toHaveBeenCalled()
  })

  it('never changes a key the player tapped', async () => {
    const { user } = renderApp('/hand', started())
    scan({ hand: [track('n12', true), track('n3', false)] })
    await user.click(key('3'))
    // Backspace on a key puts it back to off.
    key('12').focus()
    await user.keyboard('{Backspace}')
    expect(key('3').getAttribute('aria-pressed')).toBe('true')
    expect(key('12').getAttribute('aria-pressed')).toBe('false')
    scan({ hand: [track('n12', true), track('n7', true)] })
    expect(key('3').getAttribute('aria-pressed')).toBe('true')
    expect(key('12').getAttribute('aria-pressed')).toBe('false')
    expect(key('7').getAttribute('aria-pressed')).toBe('true')
  })

  // The row under the picture once the scan locks.
  const lockRow = () => screen.queryByText(/^Locked: /, { selector: 'span' })?.textContent ?? null

  it('waits for one tap after a lock: nothing saves by itself', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ hand: [track('n12', true), track('x2', true)] })
    scan({ locked: true })
    expect(screen.getByText('Locked · 2 cards')).toBeTruthy()
    expect(screen.getByText('Ana +24')).toBeTruthy()
    expect(lockRow()).toBe('Locked: +24 for Ana')
    expect(screen.getByRole('button', { name: 'Rescan' })).toBeTruthy()
    // Locked: the score is banked, so green.
    expect(document.querySelector('[data-score]')!.className).toContain('text-ok')
    expect(screen.getByRole('button', { name: 'Bust' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Turn camera off' })).toBeTruthy()
    // Long past the old three-second countdown, nothing is saved.
    await new Promise((resolve) => setTimeout(resolve, 3500))
    expect(load(storage).game.current).toEqual({})
    expect(fake.value.label).not.toHaveBeenCalled()

    // One tap saves and goes back to the round; the next hand's scan will
    // not lock on these cards.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n12', 'x2'], bust: false })
    expect(fake.value.label).toHaveBeenCalledWith(['n12', 'x2'], false, false, expect.any(String))
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^Ben, to scan/ }))
    expect(fake.value.newHand).toHaveBeenLastCalledWith(['n12', 'x2'])
  }, 8000)

  it("holds back the last hand's cards for the next hand opened from the round", async () => {
    const { user } = renderApp('/hand', started())
    scan({ hand: [track('n12', true)] })
    scan({ locked: true })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(screen.getByRole('button', { name: /^Ben, to scan/ }))
    expect(fake.value.newHand).toHaveBeenLastCalledWith(['n12'])
    // The camera still on Ana's 12: no lock, no keys lit, and a way to scan them.
    scan({ hand: [track('n12', true)], reading: { sameAsSaved: true } })
    expect(screen.getByText('Last hand’s cards: clear them or Scan them')).toBeTruthy()
    expect(screen.getByText('Same hand for Ben?')).toBeTruthy()
    expect(key('12').getAttribute('aria-pressed')).toBe('false')
    await user.click(screen.getByRole('button', { name: 'Scan them' }))
    expect(fake.value.scanSame).toHaveBeenCalled()
  })

  it('keeps the bottom bar one shape through scanning, locked and a bust lock', () => {
    renderApp('/hand', started())
    // The bar's rows and its buttons, in order.
    const shape = () => {
      // The score's row, and the buttons' row beside it.
      const bar = document.querySelector('[data-score]')!.parentElement!.parentElement!
      return {
        rows: [...bar.children].map((row) => row.className.match(/\bh-\d+\b/)?.[0]),
        buttons: [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent),
      }
    }
    scan({ hand: [track('n12', true)] })
    const scanning = shape()
    expect(scanning).toEqual({ rows: ['h-11', 'h-12'], buttons: ['Turn camera off', 'Bust', 'Save'] })
    scan({ locked: true })
    expect(shape()).toEqual(scanning)
    cleanup()
    renderApp('/hand', started())
    scan({ hand: [track('n10', true), track('n10', true)], reading: { repeats: [{ value: 10, count: 2 }] } })
    scan({ locked: true })
    expect(shape()).toEqual({ ...scanning, buttons: ['Turn camera off', 'Bust', 'Save bust'] })
  })

  it('keeps the seven-number banner in one place through scanning and locked', () => {
    renderApp('/hand', started())
    const sevenTracks = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'].map((c) => track(c as CardName, true))
    // Under the chip, in the same column, whatever the chip says.
    const place = () => {
      const banner = screen.getByText('Seven numbers: +15 bonus added').closest('div')!
      return { column: banner.parentElement!.className, under: banner.previousElementSibling?.textContent }
    }
    scan({ hand: sevenTracks })
    const scanning = place()
    expect(scanning.under).toMatch(/hold steady/i)
    scan({ locked: true })
    expect(place()).toEqual({ column: scanning.column, under: 'Locked · 7 cards' })
  })

  it('rescans after a lock, keeping the keys tapped', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ hand: [track('n12', true)] })
    scan({ locked: true })
    await user.click(key('5'))
    await user.click(screen.getByRole('button', { name: 'Rescan' }))
    expect(fake.value.locked).toBe(false)
    // A fresh read locks again, the 5 still on.
    scan({ hand: [track('n12', true)] })
    scan({ locked: true })
    expect(lockRow()).toBe('Locked: +17 for Ana')
    expect(key('5').getAttribute('aria-pressed')).toBe('true')
    expect(load(storage).game.current).toEqual({})
  })

  it('records that a key changed after the scan', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ hand: [track('n12', true)] })
    scan({ locked: true })
    await user.click(key('5'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n5', 'n12'], bust: false })
    expect(fake.value.label).toHaveBeenCalledWith(['n5', 'n12'], false, true, expect.any(String))
  })

  const twoTens = () => ({
    hand: [track('n10', true), track('n10', true), track('n4', true)],
    reading: { repeats: [{ value: 10, count: 2 }] },
  })

  it('asks about two of a number while the bust holds', () => {
    const { storage } = renderApp('/hand', started())
    scan(twoTens())
    expect(screen.getByText('Two 10s, bust?')).toBeTruthy()
    // The keys count the pair.
    expect(key('10, two, bust').getAttribute('aria-pressed')).toBe('true')
    expect(lockRow()).toBeNull()
    expect(load(storage).game.current).toEqual({})
  })

  it('locks two of a number as a bust, saved on the tap', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan(twoTens())
    scan({ locked: true })
    expect(screen.getByText('Locked · bust, two 10s')).toBeTruthy()
    expect(screen.getByText('Bust', { selector: 'div' }).className).toContain('text-danger')
    expect(screen.getByText(/Two 10s · Total stays/)).toBeTruthy()
    expect(screen.getByText('Ana bust')).toBeTruthy()
    expect(headerLine()).toBe('Total 0 · round 1 · 0 of 2 scored')
    expect(lockRow()).toBe('Locked: bust for Ana')
    expect(load(storage).game.current).toEqual({})
    // Every card read is kept with the bust, the pair as two.
    await user.click(screen.getByRole('button', { name: 'Save bust' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n4', 'n10', 'n10'], bust: true })
    expect(fake.value.label).toHaveBeenCalledWith(['n4', 'n10', 'n10'], true, false, expect.any(String))
    expect(screen.getByRole('button', { name: 'Ana, bust, total 0' })).toBeTruthy()
  })

  it('locks two of a number with a Second chance as a score, saying what it covers', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({
      hand: [track('n10', true), track('n10', true), track('n4', true), track('second_chance', true)],
      reading: { repeats: [] },
    })
    scan({ locked: true })
    expect(screen.getByText('Locked · 4 cards')).toBeTruthy()
    expect(lockRow()).toBe('Locked: +14 for Ana')
    expect(screen.getByText('Second chance covers the second 10')).toBeTruthy()
    expect(key('10, two, covered by Second chance').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText(/bust for|Two 10s|Locked · bust/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n4', 'n10', 'n10', 'second_chance'], bust: false })
    expect(fake.value.label).toHaveBeenCalledWith(
      ['n4', 'n10', 'n10', 'second_chance'],
      false,
      false,
      expect.any(String),
    )
  })

  it('fixes a bust lock, then saves a score', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan(twoTens())
    scan({ locked: true })
    // The keys still hold the pair: a bust until the misread 10 comes off.
    expect(screen.getByRole('button', { name: 'Save bust' })).toBeTruthy()
    await user.click(key('10, two, bust'))
    expect(screen.queryByText(/Total stays/)).toBeNull()
    expect(lockRow()).toBe('Locked: +4 for Ana')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n4'], bust: false })
    expect(fake.value.label).toHaveBeenCalledWith(['n4'], false, true, expect.any(String))
  })

  it('saves a bust lock with a key tapped as a bust, with its cards', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan(twoTens())
    await user.click(key('7'))
    scan({ locked: true })
    await user.click(screen.getByRole('button', { name: 'Save bust' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n4', 'n7', 'n10', 'n10'], bust: true })
  })

  it('names a second copy the scan left out apart, and counts it on one tap: a bust', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ hand: [track('plus2', true), track('n6', true)], reading: { apartCopies: ['n6'] } })
    scan({ locked: true })
    expect(screen.getByText('A second 6 is in view, not counted', { selector: 'span' })).toBeTruthy()
    expect(screen.queryByText(/^Locked: /, { selector: 'span' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Count it' }))
    expect(key('6, two, bust').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Locked: bust for Ana', { selector: 'span' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save bust' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n6', 'n6', 'plus2'], bust: true })
  })

  it('counts that copy as covered when a Second chance is in the hand', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({
      hand: [track('plus2', true), track('n6', true), track('second_chance', true)],
      reading: { apartCopies: ['n6'] },
    })
    scan({ locked: true })
    await user.click(screen.getByRole('button', { name: 'Count it' }))
    expect(screen.getByText('Second chance covers the second 6')).toBeTruthy()
    expect(screen.getByText('Locked: +8 for Ana', { selector: 'span' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n6', 'n6', 'plus2', 'second_chance'], bust: false })
  })

  it('says nothing about a stray of another number', () => {
    renderApp('/hand', started())
    scan({ hand: [track('plus2', true), track('n6', true)] })
    scan({ locked: true })
    expect(screen.queryByText(/is in view, not counted/)).toBeNull()
    expect(screen.getByText('Locked: +8 for Ana', { selector: 'span' })).toBeTruthy()
  })

  it('celebrates seven numbers at the lock, not while the reading settles', async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    renderApp('/hand', started())
    const sevenTracks = ['n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6'].map((c) => track(c as CardName, true))
    scan({ hand: sevenTracks })
    // The banner says so, but nothing plays yet.
    expect(screen.getByText('Seven numbers: +15 bonus added')).toBeTruthy()
    expect(screen.queryByTestId('confetti')).toBeNull()
    expect(vibrate).not.toHaveBeenCalled()
    scan({ locked: true })
    // The lock's gesture and tick first, then the moment, straight after.
    expect(vibrate).toHaveBeenCalledWith(8)
    expect(screen.queryByTestId('confetti')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('confetti')).toBeTruthy(), { timeout: 1500 })
    expect(vibrate).toHaveBeenLastCalledWith(12)
    expect(vibrate).toHaveBeenCalledTimes(2)
  })

  it('marks the lock on the camera strip: a frame that stays while locked, in danger for a bust', async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    const { user } = renderApp('/hand', started())
    const frame = () => document.querySelector('.lock-frame')
    scan({ hand: [track('n12', true), track('x2', true)] })
    expect(frame()).toBeNull()
    scan({ locked: true })
    expect(frame()?.className).toContain('text-ok')
    expect(frame()?.getAttribute('aria-hidden')).toBe('true')
    expect(frame()?.className).toContain('pointer-events-none')
    expect(vibrate).toHaveBeenCalledWith(8)
    // The score counts up into place, then rests at +24.
    await waitFor(() => expect(document.querySelector('[data-score]')?.textContent).toBe('+24'))
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(frame()).toBeTruthy()
    // Rescan clears it at once.
    await user.click(screen.getByRole('button', { name: 'Rescan' }))
    scan({ hand: [track('n12', true)] })
    expect(frame()).toBeNull()
    cleanup()
    renderApp('/hand', started())
    scan({ hand: [track('n10', true), track('n10', true)], reading: { repeats: [{ value: 10, count: 2 }] } })
    scan({ locked: true })
    expect(frame()?.className).toContain('text-danger')
    expect(document.querySelector('[data-score]')?.textContent).toBe('Bust')
  })

  it('with reduced motion, shows the frame and the score at once', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('reduce'),
        addEventListener() {},
        removeEventListener() {},
      })),
    )
    renderApp('/hand', started())
    scan({ hand: [track('n12', true), track('x2', true)] })
    scan({ locked: true })
    expect(document.querySelector('.lock-frame')).toBeTruthy()
    expect(document.querySelector('[data-score]')?.textContent).toBe('+24')
    vi.unstubAllGlobals()
  })

  it('runs the camera on a hand only, never on the round screen', async () => {
    const { user } = renderApp('/hand', started())
    expect(fake.active).toBe(true)
    expect(fake.mounted).toBe(1)
    await user.click(screen.getByRole('button', { name: 'Back to the round' }))
    expect(screen.getByRole('heading', { name: 'Round 1' })).toBeTruthy()
    expect(fake.mounted).toBe(0)
  })

  it('keeps the camera’s place through Bust and Undo bust, the camera off meanwhile', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ hand: [track('n12', true)] })
    expect(fake.active).toBe(true)
    const strip = document.querySelector('.bg-camera-bg')
    expect(strip).toBeTruthy()
    expect(key('12').style.height).toBe('36px')
    await user.click(screen.getByRole('button', { name: 'Bust' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n12'], bust: true })
    // The same strip, now saying bust: nothing read, nothing moved.
    expect(fake.active).toBe(false)
    expect(document.querySelector('.bg-camera-bg')).toBe(strip)
    expect(document.querySelector('video')).toBeNull()
    expect(strip!.textContent).toBe('BustCamera paused until Undo bust')
    expect(key('12').style.height).toBe('36px')
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    expect(load(storage).game.current).toEqual({})
    expect(fake.active).toBe(true)
    expect(document.querySelector('.bg-camera-bg')).toBe(strip)
    expect(document.querySelector('video')).toBeTruthy()
    expect(key('12').style.height).toBe('36px')
  })

  // The owner's game: Bust, Undo bust, then the cards scanned scored 0.
  it('scans the cards after Bust and Undo bust', async () => {
    const { user, storage } = renderApp('/hand', started())
    await user.click(screen.getByRole('button', { name: 'Bust' }))
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    scan({ hand: [track('n12', true), track('x2', true)] })
    expect(key('12').getAttribute('aria-pressed')).toBe('true')
    expect(key('×2').getAttribute('aria-pressed')).toBe('true')
    scan({ locked: true })
    expect(screen.getByText('Ana +24')).toBeTruthy()
    // Once the lock's count-up is over.
    await waitFor(() => expect(document.querySelector('[data-score]')?.textContent).toBe('+24'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(load(storage).game.current.a).toEqual({ cards: ['n12', 'x2'], bust: false })
  })

  it('puts the keys back as they were before the bust on Undo bust, the scan reading on', async () => {
    const { user } = renderApp('/hand', started())
    scan({ hand: [track('n12', true)] })
    await user.click(key('3'))
    await user.click(screen.getByRole('button', { name: 'Bust' }))
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    // The tapped 3 is still the player's; the scan still fills the rest.
    expect(key('3').getAttribute('aria-pressed')).toBe('true')
    scan({ hand: [track('n7', true)] })
    expect(key('12').getAttribute('aria-pressed')).toBe('false')
    expect(key('7').getAttribute('aria-pressed')).toBe('true')
    expect(key('3').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-score]')?.textContent).toBe('10')
  })

  it('scans the cards after Undo bust on a saved bust reopened', async () => {
    const s = reducer(started(), { type: 'saveHand', playerId: 'a', hand: { cards: [], bust: true } })
    const { user } = renderApp('/hand?player=a', s)
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    scan({ hand: [track('n9', true)] })
    expect(key('9').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-score]')?.textContent).toBe('9')
  })

  it('keeps the cards tapped before a bust after Undo bust, without the camera', async () => {
    const { user } = renderApp('/hand', { ...started(), camera: false })
    await user.click(key('5'))
    await user.click(screen.getByRole('button', { name: 'Bust' }))
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    expect(key('5').getAttribute('aria-pressed')).toBe('true')
    await user.click(key('7'))
    expect(document.querySelector('[data-score]')?.textContent).toBe('12')
  })

  it('keeps the camera off on a saved bust reopened, its place ready for Undo bust', async () => {
    const s = reducer(started(), { type: 'saveHand', playerId: 'a', hand: { cards: ['n4'], bust: true } })
    const { user } = renderApp('/hand?player=a', s)
    expect(fake.active).toBe(false)
    expect(screen.getByText('Camera paused until Undo bust')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Undo bust' }))
    // Unsaved again, the hand scans as any other.
    expect(fake.active).toBe(true)
    expect(document.querySelector('video')).toBeTruthy()
  })

  it('shows the blocked camera with a way to tap only', async () => {
    const { user, storage } = renderApp('/hand', started())
    scan({ camera: 'blocked' })
    expect(screen.getByText('Camera is blocked')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(fake.value.retry).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Use tap only' }))
    expect(load(storage).camera).toBe(false)
  })
})

describe('the scanner’s download on the entry screen', () => {
  // One load, begun `ago` ms before the test.
  let since = 0
  beforeEach(() => {
    since = Date.now()
  })
  const downloading = (received: number, total: number | null, ago = 5000, done = false) => ({
    status: 'loading' as const,
    since: since - ago,
    progress: { received, total, done },
  })

  it('shows how far it has come in the chip’s place, while the keys still tap', async () => {
    fake.value = { ...fake.value, model: downloading(6_000_000, 15_000_000) }
    const { user } = renderApp('/hand', started())
    const bar = screen.getByRole('progressbar', { name: 'Downloading the scanner' })
    expect(bar.getAttribute('aria-valuenow')).toBe('40')
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('100')
    expect(screen.getByText('40%')).toBeTruthy()
    expect(screen.getByText('First time only. Tap the cards meanwhile.')).toBeTruthy()
    expect(screen.queryByText('Getting the scanner ready')).toBeNull()
    await user.click(key('5'))
    await user.click(key('+4'))
    expect(key('5').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-score]')?.textContent).toBe('9')
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(false)
    // Further along, then in: the scanner is starting on its files.
    scan({ model: downloading(12_000_000, 15_000_000) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('80')
    scan({ model: downloading(15_000_000, 15_000_000, 5000, true) })
    expect(screen.getByRole('progressbar', { name: 'Getting the scanner ready' }).getAttribute('aria-valuenow')).toBe(
      '100',
    )
    // Ready: out of the way, the chip back.
    scan({ model: readyModel() })
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByText('Show one player’s cards')).toBeTruthy()
  })

  it('with no size to measure against, says how much has come', () => {
    fake.value = { ...fake.value, model: downloading(3_200_000, null) }
    renderApp('/hand', started())
    const bar = screen.getByRole('progressbar', { name: 'Downloading the scanner' })
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
    expect(bar.getAttribute('aria-valuetext')).toBe('3.2 MB so far')
    expect(screen.getByText('3.2 MB so far')).toBeTruthy()
  })

  it('shows nothing new for a load just begun, nor for files already in', () => {
    fake.value = { ...fake.value, model: downloading(1, 10, 0) }
    renderApp('/hand', started())
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByText('Getting the scanner ready')).toBeTruthy()
    cleanup()
    fake.value = { ...fake.value, model: downloading(10, 10, 5000, true) }
    renderApp('/hand', started())
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByText('Getting the scanner ready')).toBeTruthy()
  })

  it('says plainly when the download failed, with Try again, and the keys still tap', async () => {
    fake.value = { ...fake.value, model: { status: 'offline', tried: [] } }
    const { user } = renderApp('/hand', started())
    expect(screen.getByText('The scanner did not download')).toBeTruthy()
    expect(screen.getByText('Check the connection and try again. Tapping the cards still works.')).toBeTruthy()
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('The scanner did not download. Tap the cards, or try again.'),
    )
    await user.click(key('7'))
    expect(document.querySelector('[data-score]')?.textContent).toBe('7')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(fake.value.retryScanner).toHaveBeenCalledTimes(1)
    expect(fake.value.retry).not.toHaveBeenCalled()
  })

  it('never names a model or AI while it downloads or fails', () => {
    fake.value = { ...fake.value, model: downloading(1, 10) }
    renderApp('/hand', started())
    expect(document.body.textContent).not.toMatch(/model|\bAI\b/i)
    cleanup()
    fake.value = { ...fake.value, model: { status: 'offline', tried: [] } }
    renderApp('/hand', started())
    expect(document.body.textContent).not.toMatch(/model|\bAI\b/i)
  })
})

describe('rescanning a saved hand in Change a hand', () => {
  // Round 1 done: Ana 1, Ben 7; the game scans with the camera.
  function finishedRound(): AppState {
    let s = started()
    s = reducer(s, { type: 'saveHand', playerId: 'a', hand: { cards: ['n1'], bust: false } })
    return reducer(s, { type: 'saveHand', playerId: 'b', hand: { cards: ['n7'], bust: false } })
  }

  it('reads the cards again on this hand, replacing the keys, and saves only on Save changes', async () => {
    const { user, storage, router } = renderApp('/hand?player=a&round=1', finishedRound())
    // No camera on a saved hand until asked; the game's setting is left alone.
    expect(fake.active).toBe(false)
    expect(document.querySelector('video')).toBeNull()
    expect(key('1').getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Rescan the cards' }))
    expect(fake.active).toBe(true)
    expect(document.querySelector('video')).toBeTruthy()
    expect(load(storage).camera).toBe(true)

    scan({ hand: [track('n12', true), track('n3', true)] })
    scan({ locked: true })
    expect(screen.getByText('Locked: +15 for Ana', { selector: 'span' })).toBeTruthy()
    expect(key('12').getAttribute('aria-pressed')).toBe('true')
    expect(key('1').getAttribute('aria-pressed')).toBe('false')
    await new Promise((resolve) => setTimeout(resolve, 3500))
    expect(load(storage).game.rounds[0]!.a).toEqual({ cards: ['n1'], bust: false })

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(load(storage).game.rounds[0]!.a).toEqual({ cards: ['n3', 'n12'], bust: false })
    expect(router.state.location.pathname).toBe('/hands/a')
  }, 8000)

  it('puts the keys back as they were when the camera is closed', async () => {
    const { user, storage, router } = renderApp('/hand?player=a&round=1', finishedRound())
    await user.click(screen.getByRole('button', { name: 'Rescan the cards' }))
    scan({ hand: [track('n12', true)] })
    scan({ locked: true })
    expect(key('12').getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Stop rescanning' }))
    expect(fake.active).toBe(false)
    expect(document.querySelector('video')).toBeNull()
    expect(key('1').getAttribute('aria-pressed')).toBe('true')
    expect(key('12').getAttribute('aria-pressed')).toBe('false')
    expect(router.state.location.search).toBe('?player=a&round=1')
    expect(load(storage).game.rounds[0]!.a).toEqual({ cards: ['n1'], bust: false })
    expect(load(storage).camera).toBe(true)
  })
})
