import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CardName } from '../cards'
import type { BenchResult, Progress } from '../scan/benchmark'
import { BottomBar } from './BottomBar'
import { Keypad } from './Keypad'
import { PhoneOptions } from './PhoneOptions'
import { PlayerHeader } from './PlayerHeader'

// The benchmark's run, stood in for: the test resolves it when it likes.
const bench = vi.hoisted(() => ({
  progress: null as null | ((p: Progress) => void),
  finish: null as null | ((r: BenchResult) => void),
  fail: null as null | ((e: Error) => void),
  sent: [] as BenchResult[],
}))

vi.mock('../scan/benchmark', async (original) => ({
  ...(await original<typeof import('../scan/benchmark')>()),
  browserDeps: () => ({}),
  runBenchmark: (_deps: unknown, { onProgress, signal }: { onProgress: (p: Progress) => void; signal: AbortSignal }) =>
    new Promise((resolve, reject) => {
      bench.progress = onProgress
      bench.finish = resolve
      bench.fail = reject
      signal.addEventListener('abort', async () => reject(new (await import('../scan/benchmark')).Cancelled()))
    }),
  sendResult: async (result: BenchResult) => {
    bench.sent.push(result)
    return '/data/benchmarks/20261220-153012-482-k3f9.json'
  },
}))

afterEach(cleanup)

describe('Keypad', () => {
  it('shows each key as on, off or unsure, and toggles by tap', async () => {
    const onToggle = vi.fn()
    const states: Partial<Record<CardName, 'on' | 'unsure'>> = { n3: 'unsure', n7: 'on', second_chance: 'on' }
    render(<Keypad stateOf={(c) => states[c] ?? 'off'} onToggle={onToggle} />)
    expect(screen.getByRole('button', { name: '7' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '3' }).getAttribute('aria-pressed')).toBe('mixed')
    expect(screen.getByRole('button', { name: '8' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'Second chance' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '×2' }))
    expect(onToggle).toHaveBeenCalledWith('x2')
  })

  it('draws a selected action card as any selected key: text-colour fill, dark label', () => {
    const on = new Set<CardName>(['n7', 'x2', 'freeze', 'flip_three', 'second_chance'])
    render(<Keypad stateOf={(c) => (on.has(c) ? 'on' : 'off')} onToggle={() => {}} />)
    const look = (name: string) =>
      screen
        .getByRole('button', { name })
        .className.split(/\s+/)
        .filter((c) => /^(border|bg-|text-(bg|text)|enabled:)/.test(c))
        .sort()
    expect(look('7')).toEqual(['bg-text', 'border', 'border-text', 'enabled:hover:bg-soft', 'text-bg'])
    for (const name of ['×2', 'Freeze', 'Flip three', 'Second chance']) expect(look(name)).toEqual(look('7'))
    // Their labels stay words, set smaller.
    expect(screen.getByRole('button', { name: 'Freeze' }).className).toContain('text-caption')
  })

  it('has the three labelled groups', () => {
    render(<Keypad stateOf={() => 'off'} onToggle={() => {}} />)
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-labelledby'))).toHaveLength(3)
    expect(screen.getByRole('group', { name: 'Numbers' }).querySelectorAll('button')).toHaveLength(13)
    expect(screen.getByRole('group', { name: 'Bonus' }).querySelectorAll('button')).toHaveLength(6)
    expect(screen.getByRole('group', { name: 'Action cards, no points' }).querySelectorAll('button')).toHaveLength(3)
  })

  it('takes no taps when disabled', async () => {
    const onToggle = vi.fn()
    render(<Keypad stateOf={() => 'off'} onToggle={onToggle} disabled />)
    const key = screen.getByRole('button', { name: '5' })
    expect((key as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(key)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('uses 56px keys without the camera and 44px with it', () => {
    const { rerender } = render(<Keypad stateOf={() => 'off'} onToggle={() => {}} big />)
    expect(screen.getByRole('button', { name: '5' }).className).toContain('h-14')
    expect(screen.getByRole('button', { name: 'Freeze' }).className).toContain('h-12')
    rerender(<Keypad stateOf={() => 'off'} onToggle={() => {}} />)
    expect(screen.getByRole('button', { name: '5' }).className).toContain('h-11')
  })
})

describe('BottomBar', () => {
  it('shows the score, two lines and the buttons, in one fixed shape', () => {
    render(
      <BottomBar score={66} lines={['31 ×2, +4 · 4 of 7 numbers', 'Total would be 184']}>
        <button type="button">Save</button>
      </BottomBar>,
    )
    expect(screen.getByText('66')).toBeTruthy()
    expect(screen.getByText('31 ×2, +4 · 4 of 7 numbers')).toBeTruthy()
    expect(screen.getByText('Total would be 184')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
    // The score line and the button row have fixed heights; each line is one truncated line.
    expect(screen.getByText('66').parentElement!.className).toContain('h-11')
    expect(screen.getByText('Total would be 184').className).toContain('truncate')
    expect(screen.getByRole('button', { name: 'Save' }).parentElement!.className).toContain('h-12')
  })

  it('keeps room for two lines when given one', () => {
    render(
      <BottomBar score="Bust" bust lines={['0 this round']}>
        <button type="button">Next</button>
      </BottomBar>,
    )
    expect(screen.getByText('0 this round').parentElement!.children).toHaveLength(2)
  })

  it('shows a bust in the danger colour', () => {
    render(
      <BottomBar score="Bust" bust lines={['0 this round']}>
        <span />
      </BottomBar>,
    )
    expect(screen.getByText('Bust').className).toContain('text-danger')
  })
})

describe('PlayerHeader', () => {
  it('puts the name alone on the first line and the total, with its word, first on the second', () => {
    const onBack = vi.fn()
    render(<PlayerHeader name="Tom" total={73} caption={{ main: 'round 2', after: '1 of 4 scored' }} onBack={onBack} />)
    const header = screen.getByRole('banner')
    const name = within(header).getByText('Tom')
    const second = name.nextElementSibling as HTMLElement
    expect(second.textContent!.replace(/\s+/g, ' ')).toBe('Total 73 · round 2 · 1 of 4 scored')
    // The number in the display face.
    expect(within(second).getByText('73').className).toMatch(/font-display/)
    screen.getByRole('button', { name: 'Back to the round' }).click()
    expect(onBack).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Next player' })).toBeNull()
    // No earlier round: no list button, its room kept so the name stays centred.
    expect(within(header).getAllByRole('button')).toHaveLength(1)
  })

  it('opens the player’s hands from the list button once there are earlier rounds', () => {
    const onOpen = vi.fn()
    render(
      <PlayerHeader
        name="Tom"
        total={73}
        caption={{ main: 'round 2' }}
        onBack={() => {}}
        hands={{ label: "All of Tom's hands", onOpen }}
      />,
    )
    screen.getByRole('button', { name: "All of Tom's hands" }).click()
    expect(onOpen).toHaveBeenCalled()
  })
})

describe('PhoneOptions', () => {
  it('opens from the captures badge and switches each experiment by tapping', async () => {
    const onChoose = vi.fn()
    const onMeasure = vi.fn()
    render(
      <PhoneOptions onChoose={onChoose} onMeasure={onMeasure} liveTest={vi.fn()}>
        3 captures · 4 threads
      </PhoneOptions>,
    )
    await userEvent.click(screen.getByRole('button', { name: '3 captures · 4 threads' }))
    const threads = screen.getByRole('group', { name: 'Threads' })
    expect(within(threads).getByRole('button', { name: 'Default' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(within(threads).getByRole('button', { name: '2' }))
    expect(onChoose).toHaveBeenCalledWith('threads', 2)
    expect(within(threads).getByRole('button', { name: '2' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: 'Fast' }))
    expect(onChoose).toHaveBeenCalledWith('exposure', 'fast')
    // The model: chosen by the phone's speed unless one is held.
    const model = screen.getByRole('group', { name: 'Model' })
    expect(within(model).getByRole('button', { name: 'Auto' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(within(model).getByRole('button', { name: 'Small' }))
    expect(onChoose).toHaveBeenCalledWith('model', 'small')
    await userEvent.click(within(model).getByRole('button', { name: 'Big' }))
    expect(onChoose).toHaveBeenCalledWith('model', 'big')
    await userEvent.click(within(model).getByRole('button', { name: 'tiny-v1-576' }))
    expect(onChoose).toHaveBeenCalledWith('model', 'tiny-v1-576')
    await userEvent.click(within(model).getByRole('button', { name: 'Auto' }))
    expect(onChoose).toHaveBeenLastCalledWith('model', null)
    // A slower phone, stood in for.
    const slow = screen.getByRole('group', { name: 'Slow phone' })
    expect(within(slow).getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(within(slow).getByRole('button', { name: '4×' }))
    expect(onChoose).toHaveBeenLastCalledWith('slow', 4)
    // What Auto remembers, and forgetting it.
    expect(screen.getByText('Auto remembers nothing: it times the big model.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Measure again' }))
    expect(onMeasure).toHaveBeenCalledOnce()
  })

  it('runs the benchmark from one tap at the top, and cannot be closed while it runs', async () => {
    const onChoose = vi.fn()
    render(
      <PhoneOptions onChoose={onChoose} onMeasure={vi.fn()} liveTest={vi.fn()}>
        3 captures
      </PhoneOptions>,
    )
    await userEvent.click(screen.getByRole('button', { name: '3 captures' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByRole('button')[0]!.textContent).toBe('Run benchmark')
    await userEvent.click(screen.getByRole('button', { name: 'Run benchmark' }))
    expect(screen.getByText('Fetching the frames from the laptop…')).toBeTruthy()
    act(() => bench.progress!({ step: 3, total: 11, name: 'Big, 1 thread', fraction: 0.25 }))
    expect(screen.getByText('3 of 11: Big, 1 thread…')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('25')
    // No options to set meanwhile, and no way out but Cancel.
    expect(screen.queryByRole('group', { name: 'Threads' })).toBeNull()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeTruthy()
    const result = {
      configs: [
        {
          step: 1,
          model: 'big',
          label: 'Big',
          threadsAsked: 4,
          repeat: false,
          status: 'ok',
          load: { threads: 4 },
          inference: { median: 201.4 },
          framesRight: 20,
          framesTotal: 24,
        },
        { step: 2, model: 'tiny-v1-576', label: '576', threadsAsked: 4, repeat: false, status: 'unavailable' },
        {
          step: 3,
          model: 'big',
          label: 'Big',
          threadsAsked: 4,
          repeat: true,
          status: 'ok',
          load: { threads: 4 },
          inference: { median: 223 },
          framesRight: 20,
          framesTotal: 24,
        },
      ],
      drift: { first: 201.4, again: 223, ratio: 1.107 },
      live: { status: 'skipped', reason: 'the camera was not running (blocked)' },
    } as unknown as BenchResult
    await act(async () => bench.finish!(result))
    expect(bench.sent).toEqual([result])
    expect(screen.getByText('Sent to the laptop: 20261220-153012-482-k3f9.json')).toBeTruthy()
    const rows = screen.getAllByRole('row').map((r) => r.textContent)
    expect(rows).toEqual(['ModelThreadsMedianRight', 'Big4201 ms20/24', '5764Not there–', 'Big again4223 ms20/24'])
    expect(screen.getByText('Big at 4 threads again at the end: 223 ms against 201 at the start (+11%).')).toBeTruthy()
    expect(screen.getByText('Live camera skipped: the camera was not running (blocked).')).toBeTruthy()
    // Nothing chosen on the way.
    expect(onChoose).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    // Opened again: the options, as they were.
    await userEvent.click(screen.getByRole('button', { name: '3 captures' }))
    expect(screen.getByRole('group', { name: 'Threads' })).toBeTruthy()
  })

  it('cancels a run, sending nothing', async () => {
    bench.sent = []
    render(
      <PhoneOptions onChoose={vi.fn()} onMeasure={vi.fn()} liveTest={vi.fn()}>
        3 captures
      </PhoneOptions>,
    )
    await userEvent.click(screen.getByRole('button', { name: '3 captures' }))
    await userEvent.click(screen.getByRole('button', { name: 'Run benchmark' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Cancelled: nothing was sent.')).toBeTruthy()
    expect(bench.sent).toEqual([])
  })

  it('says what Auto remembers', async () => {
    localStorage.setItem(
      'banked:scan-model',
      JSON.stringify({ model: 'small', ms: 412, at: Date.UTC(2026, 11, 19, 12), build: 'other' }),
    )
    try {
      render(
        <PhoneOptions onChoose={vi.fn()} onMeasure={vi.fn()} liveTest={vi.fn()}>
          3 captures
        </PhoneOptions>,
      )
      await userEvent.click(screen.getByRole('button', { name: '3 captures' }))
      expect(
        screen.getByText('Auto remembers small: big took 412 ms a read, 19 Dec. Out of date: it times again.'),
      ).toBeTruthy()
    } finally {
      localStorage.removeItem('banked:scan-model')
    }
  })
})
