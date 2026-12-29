import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildCaptureMeta, type CaptureInput, CaptureUploader, captureId, probeCaptures } from './capture'

const input: CaptureInput = {
  id: '20261214-153012-482-k3f9',
  event: 'lock',
  at: new Date('2026-12-14T15:30:12.482Z'),
  userAgent: 'Mozilla/5.0 (Linux; Android 15)',
  frameW: 1080,
  frameH: 1920,
  region: { x: 0, y: 60, w: 1080, h: 1800 },
  readMode: 'turned',
  model: { file: 'banked-nano.onnx', bytes: 1960135, backend: 'webgpu', portraitFile: null },
  threshold: 0.5,
  detections: [
    { cls: 'n5', score: 0.912345678, box: { x1: 100.04, y1: 200.06, x2: 300.44, y2: 500.55 } },
    { cls: 'n5', score: 0.81, box: { x1: 600, y1: 200, x2: 800, y2: 500 } },
  ],
  locked: true,
  cards: ['n5', 'n5'],
  bust: true,
  score: 0,
  perf: {
    backend: 'wasm',
    threads: 4,
    isolated: true,
    summary: {
      fps: 6.5,
      stages: {
        read: { median: 2.4, p90: 3, max: 4, count: 30 },
        inference: { median: 120, p90: 140, max: 160, count: 30 },
      },
      longPaints: 1,
    },
  },
  build: { time: '2026-12-14T17:27:00.000Z', commit: 'ffe97d5', mode: 'phone', serviceWorker: false },
  hidden: [{ cls: 'x2', score: 0.301234, waved: false }],
}

describe('buildCaptureMeta', () => {
  it('records the frame, the region, the model, every detection and the reading', () => {
    const meta = buildCaptureMeta(input)
    expect(meta).toMatchObject({
      id: input.id,
      event: 'lock',
      capturedAt: '2026-12-14T15:30:12.482Z',
      userAgent: 'Mozilla/5.0 (Linux; Android 15)',
      frame: { width: 1080, height: 1920, orientation: 'portrait' },
      region: { x: 0, y: 60, w: 1080, h: 1800 },
      readMode: 'turned',
      model: { file: 'banked-nano.onnx', bytes: 1960135, backend: 'webgpu', portraitFile: null },
      threshold: 0.5,
      locked: true,
      cards: ['n5', 'n5'],
      bust: true,
      score: 0,
      verdict: null,
      label: null,
      corrected: false,
      perf: {
        backend: 'wasm',
        threads: 4,
        isolated: true,
        fps: 6.5,
        readMs: 2.4,
        preprocessMs: null,
        inferenceMs: 120,
        postprocessMs: null,
        cycleMs: null,
        longPaints: 1,
        encodeMs: null,
      },
      build: { time: '2026-12-14T17:27:00.000Z', commit: 'ffe97d5', mode: 'phone', serviceWorker: false },
      hidden: [{ cls: 'x2', score: 0.3012, waved: false }],
      timeToLockMs: null,
    })
    expect(meta.detections[0]).toEqual({ cls: 'n5', score: 0.9123, box: { x1: 100, y1: 200.1, x2: 300.4, y2: 500.6 } })
    expect(meta.detections).toHaveLength(2)
  })

  it('records the model in force with the threads, so captures can be compared by model', () => {
    const perf = { ...input.perf, model: 'small', modelAuto: true, slowPhone: 4 }
    expect(buildCaptureMeta({ ...input, perf }).perf).toMatchObject({
      backend: 'wasm',
      threads: 4,
      model: 'small',
      modelAuto: true,
      slowPhone: 4,
    })
    // Captures from before kept no model.
    expect(buildCaptureMeta(input).perf).not.toHaveProperty('model')
  })

  it('calls a wide frame landscape and survives JSON', () => {
    const meta = buildCaptureMeta({ ...input, frameW: 1920, frameH: 1080 })
    expect(meta.frame.orientation).toBe('landscape')
    expect(JSON.parse(JSON.stringify(meta))).toEqual(meta)
  })
})

describe('captureId', () => {
  it('starts with the day, so the server can file it', () => {
    expect(captureId(new Date(2026, 11, 4, 9, 5, 7, 42), 0.123456)).toMatch(/^20261204-090507-042-[0-9a-z]{4}$/)
  })
})

describe('probeCaptures', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is on only when the phone server answers with its status', async () => {
    const answer = (body: string, type: string, status = 200) =>
      vi.fn(() => Promise.resolve(new Response(body, { status, headers: { 'content-type': type } })))
    const ok = answer(
      JSON.stringify({ enabled: true, count: 3, bytes: 10, limitBytes: 100, sampling: true }),
      'application/json',
    )
    vi.stubGlobal('fetch', ok)
    expect(await probeCaptures('/a/')).toEqual({ count: 3, bytes: 10, limitBytes: 100, sampling: true })
    // Asked once: a second call reuses the answer.
    expect(await probeCaptures('/a/')).not.toBeNull()
    expect(ok).toHaveBeenCalledTimes(1)
    // Another server: its app page, a 404, or nothing at all. (Each base is
    // asked afresh, standing in for a new page load.)
    vi.stubGlobal('fetch', answer('<!doctype html>', 'text/html'))
    expect(await probeCaptures('/b/')).toBeNull()
    // A no is asked again: one dropped request does not turn capture off.
    vi.stubGlobal('fetch', ok)
    await Promise.resolve()
    expect(await probeCaptures('/b/')).not.toBeNull()
    vi.stubGlobal('fetch', answer('{}', 'application/json', 404))
    expect(await probeCaptures('/c/')).toBeNull()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('offline'))),
    )
    expect(await probeCaptures('/d/')).toBeNull()
  })
})

describe('CaptureUploader', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends the photo, then its metadata, then updates, and ignores failures', async () => {
    const calls: string[] = []
    let fail = true
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url}`)
        if (fail) {
          fail = false
          return Promise.reject(new TypeError('server gone'))
        }
        return Promise.resolve(
          new Response('{"enabled":true,"count":1,"bytes":5,"limitBytes":9,"sampling":true}', {
            headers: { 'content-type': 'application/json' },
          }),
        )
      }),
    )
    const statuses: number[] = []
    const uploader = new CaptureUploader('/', (s) => statuses.push(s.count))
    const meta = buildCaptureMeta(input)
    uploader.send(new Blob(['a']), { ...meta, id: 'first' })
    uploader.send(new Blob(['b']), meta)
    uploader.update(meta.id, { verdict: 'right' })
    await vi.waitFor(() => expect(calls).toHaveLength(4))
    expect(calls).toEqual([
      'PUT /api/captures/first.jpg?event=lock',
      `PUT /api/captures/${meta.id}.jpg?event=lock`,
      `PUT /api/captures/${meta.id}.json`,
      `PATCH /api/captures/${meta.id}.json`,
    ])
    expect(statuses).toEqual([1, 1, 1])
  })

  it('drops sampled frames rather than queue many', async () => {
    const calls: string[] = []
    let release = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        calls.push(url)
        return new Promise<Response>((resolve) => (release = () => resolve(new Response('{}'))))
      }),
    )
    const uploader = new CaptureUploader('/', () => {})
    const sample = { ...buildCaptureMeta(input), event: 'sample' as const }
    for (let i = 0; i < 6; i++) uploader.send(new Blob(['x']), { ...sample, id: `s${i}` })
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    for (let i = 0; i < 10; i++) {
      release()
      await new Promise((r) => setTimeout(r, 0))
    }
    // The first three were queued; the rest were dropped.
    expect(calls.filter((c) => c.endsWith('.jpg?event=sample'))).toEqual([
      '/api/captures/s0.jpg?event=sample',
      '/api/captures/s1.jpg?event=sample',
      '/api/captures/s2.jpg?event=sample',
    ])
  })
})
