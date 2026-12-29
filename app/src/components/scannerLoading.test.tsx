import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelState } from '../scan/detector'
import { SHOW_AFTER_MS } from '../scan/download'
import { useShowProgress } from './ScannerLoading'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const loading = (since: number, received: number, done = false): ModelState => ({
  status: 'loading',
  since,
  progress: { received, total: 100, done },
})

describe('the download’s progress on the scan screen', () => {
  it('shows only once loading has lasted a moment with files still coming', () => {
    const since = Date.now()
    const { result, rerender } = renderHook(({ model }) => useShowProgress(model), {
      initialProps: { model: loading(since, 0) },
    })
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(SHOW_AFTER_MS - 1))
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(true)
    // In, but not ready yet: it stays rather than flicking back to the chip.
    rerender({ model: loading(since, 100, true) })
    expect(result.current).toBe(true)
    rerender({ model: { status: 'missing', tried: [] } })
    expect(result.current).toBe(false)
  })

  it('never flashes up for a load from the cache', () => {
    const since = Date.now()
    const { result, rerender } = renderHook(({ model }) => useShowProgress(model), {
      initialProps: { model: loading(since, 0) },
    })
    act(() => vi.advanceTimersByTime(200))
    rerender({ model: loading(since, 100, true) })
    // The scanner takes a while longer to start on its files: no bar.
    act(() => vi.advanceTimersByTime(5000))
    expect(result.current).toBe(false)
  })

  it('starts afresh for the next load (the small model in place of the big)', () => {
    const first = Date.now()
    const { result, rerender } = renderHook(({ model }) => useShowProgress(model), {
      initialProps: { model: loading(first, 0) },
    })
    act(() => vi.advanceTimersByTime(SHOW_AFTER_MS))
    expect(result.current).toBe(true)
    rerender({ model: loading(Date.now(), 0) })
    expect(result.current).toBe(false)
  })
})
