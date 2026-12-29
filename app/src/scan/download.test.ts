import { describe, expect, it } from 'vitest'
import {
  combine,
  contentLength,
  Downloads,
  expectedBytes,
  fraction,
  megabytes,
  NetworkError,
  progressText,
  readCounted,
  SHOW_AFTER_MS,
  showProgress,
} from './download'

// A response whose body comes in these chunks, then ends, or fails if `fail`.
function streamed(chunks: number[], headers: Record<string, string> = {}, fail?: Error): Response {
  let i = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) controller.enqueue(new Uint8Array(chunks[i++]!).fill(i))
      else if (fail) controller.error(fail)
      else controller.close()
    },
  })
  return new Response(body, { headers })
}

describe('a file’s size', () => {
  it('is its Content-Length when the body is not compressed', () => {
    expect(contentLength(new Headers({ 'content-length': '1000' }))).toBe(1000)
    expect(contentLength(new Headers({ 'content-length': '1000', 'content-encoding': 'identity' }))).toBe(1000)
  })

  it('is not its Content-Length when the body is compressed: that counts the bytes sent', () => {
    expect(contentLength(new Headers({ 'content-length': '380', 'content-encoding': 'br' }))).toBeNull()
    expect(contentLength(new Headers({ 'content-length': '380', 'content-encoding': 'gzip' }))).toBeNull()
  })

  it('is unknown with no usable length', () => {
    expect(contentLength(new Headers())).toBeNull()
    expect(contentLength(new Headers({ 'content-length': 'lots' }))).toBeNull()
    expect(contentLength(new Headers({ 'content-length': '0' }))).toBeNull()
  })

  it('falls back to the build’s measure, which an uncompressed length overrules', () => {
    expect(expectedBytes(new Headers({ 'content-encoding': 'br' }), 14_848_852)).toBe(14_848_852)
    expect(expectedBytes(new Headers({ 'content-length': '2000' }), 1000)).toBe(2000)
    expect(expectedBytes(new Headers({ 'content-encoding': 'gzip' }), null)).toBeNull()
  })
})

describe('the download’s progress', () => {
  it('adds the files up against their sizes', () => {
    const p = combine([
      { received: 5, expected: 10, done: false },
      { received: 0, expected: 30, done: false },
    ])
    expect(p).toEqual({ received: 5, total: 40, done: false })
    expect(fraction(p)).toBe(0.125)
    expect(progressText(p)).toBe('12%')
  })

  it('has no total while a file still coming has no size', () => {
    const p = combine([
      { received: 3_200_000, expected: null, done: false },
      { received: 0, expected: 10, done: false },
    ])
    expect(p.total).toBeNull()
    expect(fraction(p)).toBeNull()
    expect(progressText(p)).toBe('3.2 MB so far')
  })

  it('counts a finished file at what came, sized or not', () => {
    const p = combine([
      { received: 7, expected: null, done: true },
      { received: 2, expected: 4, done: false },
    ])
    expect(p).toEqual({ received: 9, total: 11, done: false })
  })

  it('never says 100% before the last byte, nor past it when a size was short', () => {
    expect(progressText({ received: 999, total: 1000, done: false })).toBe('99%')
    expect(progressText(combine([{ received: 1200, expected: 1000, done: false }]))).toBe('99%')
    expect(progressText({ received: 1000, total: 1000, done: true })).toBe('100%')
  })

  it('says nothing before the first byte of an unsized file', () => {
    expect(progressText({ received: 0, total: null, done: false })).toBe('')
  })

  it('writes megabytes as the app does', () => {
    expect(megabytes(3_249_000)).toBe('3.2 MB')
    expect(megabytes(14_848_852)).toBe('14 MB')
    expect(megabytes(0)).toBe('0.0 MB')
  })
})

describe('reading a body, counted', () => {
  it('counts against the Content-Length of an uncompressed body', async () => {
    const downloads = new Downloads()
    const seen: (number | null)[] = []
    const bytes = await readCounted('/m.onnx', streamed([4, 4, 2], { 'content-length': '10' }), downloads, null, () =>
      seen.push(fraction(downloads.progress())),
    )
    expect(bytes).toHaveLength(10)
    expect([...bytes]).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3])
    // Every byte in, but done only when the body ends.
    expect(seen).toEqual([0.4, 0.8, 0.99, 1])
    expect(downloads.progress()).toEqual({ received: 10, total: 10, done: true })
  })

  it('counts a compressed body against the build’s size, not its Content-Length', async () => {
    const downloads = new Downloads()
    const seen: (number | null)[] = []
    const res = streamed([25, 25, 25, 25], { 'content-length': '30', 'content-encoding': 'br' })
    const bytes = await readCounted('/r.wasm', res, downloads, 100, () => seen.push(fraction(downloads.progress())))
    expect(bytes).toHaveLength(100)
    expect(seen).toEqual([0.25, 0.5, 0.75, 0.99, 1])
  })

  it('counts a body of no known size with no total, megabytes so far', async () => {
    const downloads = new Downloads()
    const texts: string[] = []
    const bytes = await readCounted('/x', streamed([600_000, 600_000]), downloads, null, () =>
      texts.push(progressText(downloads.progress())),
    )
    expect(bytes).toHaveLength(1_200_000)
    expect(texts).toEqual(['0.6 MB so far', '1.2 MB so far', '100%'])
  })

  it('throws a NetworkError when the body stops partway, and drops the file', async () => {
    const downloads = new Downloads()
    downloads.plan('/other', 50)
    const res = streamed([10, 10], { 'content-length': '50' }, new TypeError('network error'))
    await expect(readCounted('/m.onnx', res, downloads, null)).rejects.toBeInstanceOf(NetworkError)
    expect(downloads.progress()).toEqual({ received: 0, total: 50, done: false })
  })

  it('grows its buffer when a size was short', async () => {
    const bytes = await readCounted('/m', streamed([8, 8]), new Downloads(), 4)
    expect(bytes).toHaveLength(16)
  })
})

describe('several files as one bar', () => {
  it('is right from the start with the planned sizes, and done when all are in', async () => {
    const downloads = new Downloads()
    downloads.plan('/m.json', 10)
    downloads.plan('/m.onnx', 40)
    downloads.plan('/r.wasm', 50)
    expect(downloads.progress()).toEqual({ received: 0, total: 100, done: false })
    // The json and the runtime come together; the runtime's response is
    // compressed, so its planned size stands.
    await Promise.all([
      readCounted('/m.json', streamed([10], { 'content-length': '10' }), downloads, 10),
      readCounted('/r.wasm', streamed([25, 25], { 'content-encoding': 'gzip' }), downloads, 50),
    ])
    expect(fraction(downloads.progress())).toBe(0.6)
    await readCounted('/m.onnx', streamed([20, 20], { 'content-length': '40' }), downloads, 40)
    expect(downloads.progress()).toEqual({ received: 100, total: 100, done: true })
  })

  it('leaves a file that was not there out of the total', () => {
    const downloads = new Downloads()
    downloads.plan('/m.fp32.onnx', 80)
    downloads.plan('/m.onnx', 20)
    downloads.drop('/m.fp32.onnx')
    expect(downloads.progress().total).toBe(20)
  })
})

describe('when the progress shows', () => {
  const coming = { received: 1, total: 10, done: false }
  const done = { received: 10, total: 10, done: true }

  it('waits a moment: a quick load never shows it', () => {
    expect(showProgress(0, coming, false)).toBe(false)
    expect(showProgress(SHOW_AFTER_MS - 1, coming, false)).toBe(false)
    expect(showProgress(SHOW_AFTER_MS, coming, false)).toBe(true)
    // Nothing heard yet after the moment: still loading, so it shows.
    expect(showProgress(SHOW_AFTER_MS, null, false)).toBe(true)
  })

  it('never shows for files already in, however long the scanner takes to start', () => {
    expect(showProgress(10_000, done, false)).toBe(false)
  })

  it('stays once shown, until the load ends', () => {
    expect(showProgress(20_000, done, true)).toBe(true)
  })
})
