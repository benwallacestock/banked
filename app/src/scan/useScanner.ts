// The entry screen's camera: the stream, the frame loop through the detector
// worker, the scan session (session.ts) and the outlines drawn over the strip.
// The region read is the largest centred part of the frame in the model's
// own shape (framing.modelRegion: 1080×1800 of a portrait 1080×1920 frame,
// read turned), so the model's input is filled; the strip shows exactly that
// region, whole, fitted and centred, with camera-bg bars beside it.

import { type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CardName } from '../cards'
import { type LiveSample, type LiveSection, liveSummary, pause, until } from './benchmark'
import { type CaptureStatus, SAMPLE_EVERY_MS } from './capture'
import type { Detection, Rect } from './detect'
import {
  holdModel,
  type ModelState,
  measureAgain as measureModelAgain,
  modelState,
  onDetections,
  pauseTiming,
  releaseModel,
  restartDetector,
  retryDetector,
  sendFrame,
  subscribeModel,
  switchIfSlow,
  timeRead,
  warmDetector,
} from './detector'
import { ExposureControl } from './exposure'
import { fakeCameraStream, fakeCameraUrls } from './fakeCamera'
import { fitRegion, modelRegion, readSize } from './framing'
import { drawMarks, type MarkColours, marksFor } from './marks'
import { MOTION_EVERY_MS, MOTION_THRESHOLD, motionScore, Pace } from './pace'
import { Perf } from './perf'
import { currentPhoneOptions, type PhoneOptions, setPhoneOption } from './phoneOptions'
import type { ReadMode } from './protocol'
import type { PictureQuality } from './quality'
import { Recorder } from './recorder'
import { EMPTY_READING, type ScanReading, ScanSession } from './session'
import { type CameraInfo, cameraInfo, rememberTorch, setFrameRateFloor, setTorch, torchWanted } from './torch'
import { EASE_MS, STEADY_MS, tickLook, UNSURE_FLOOR } from './tracks'

// Every card box down to this score comes back, for the captures.
const CANDIDATE_FLOOR = 0.05
// After a reading the marks ease towards their cards and turn steady
// (tracks.ts): the strip is drawn until then, and not again until something
// changes.
const SETTLE_MS = STEADY_MS + 6 * EASE_MS
// The tiny copy of the region compared for motion while idle (pace.ts).
const MOTION_SIZE = 24
// The benchmark's live camera section: how long the camera and the big model
// may take to be ready, and the reads passed over once they are.
const LIVE_START_MS = 30_000
const LIVE_SETTLE_MS = 1500
// The phone build: the benchmark's pieces and the automatic choice of model
// below are tested against it, so a production build drops them.
const PHONE = import.meta.env.MODE === 'phone'

export type CameraStatus = 'off' | 'starting' | 'live' | 'blocked' | 'none' | 'insecure' | 'error'

// The camera asked for: the back camera, as sharp as it gives. The frame-rate
// floor repeats it (torch.ts: applyConstraints replaces every constraint).
const VIDEO: MediaTrackConstraints = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 1920 },
  height: { ideal: 1080 },
}

export interface Scanner {
  stripRef: RefObject<HTMLDivElement | null>
  // A callback ref: the stream follows the video element from one player's
  // hand to the next.
  videoRef: (video: HTMLVideoElement | null) => void
  canvasRef: RefObject<HTMLCanvasElement | null>
  camera: CameraStatus
  model: ModelState
  reading: ScanReading
  // When the reading was made (performance.now()), for scanKeys.
  readAt: number
  // The hand locked: the frame is frozen until newHand.
  locked: boolean
  // The camera again, after it did not start.
  retry: () => void
  // The scanner's files again, after they did not come down (model 'offline').
  retryScanner: () => void
  // A new hand. `after`: the cards of the hand just saved, which may still be
  // in view; the new hand will not lock on them (ScanSession.holdAfter).
  newHand: (after?: readonly CardName[]) => void
  // Lock on the cards in view even though they are the last hand's.
  scanSame: () => void
  // Phone mode: the server's capture status (null while it does not answer),
  // for a counter on the strip; undefined in other builds.
  captures: CaptureStatus | null | undefined
  // The hand was saved after a scan: label its captures (phone mode). `hand`
  // names it in the game (relabel.ts's handKey).
  label: (cards: CardName[], bust: boolean, corrected: boolean, hand: string) => void
  // The phone's torch, where the camera offers one (torch.ts).
  torch: { available: boolean; on: boolean; toggle: () => void }
  // Phone build only: the model in force, threads, time a read and the
  // camera's mode, for the experiments of phoneOptions.ts; null elsewhere.
  perfLine: string | null
  // Phone build only: one of those experiments, tapped on the strip, put in
  // force without leaving the screen.
  choose: <K extends keyof PhoneOptions>(name: K, value: PhoneOptions[K]) => void
  // Phone build only: forget the model this device chose by its speed and
  // time it again (detector.measureAgain).
  measureAgain: () => void
  // Phone build only: the benchmark's live camera section (benchmark.ts): ms
  // of this scan loop's own timings on the big model at the scanner's default
  // threads, under the test options' panel, then everything as it was.
  liveTest: (ms: number, signal: AbortSignal) => Promise<LiveSection>
}

function subscribeVisibility(listener: () => void) {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}

function cameraError(e: unknown): CameraStatus {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'none'
  return 'error'
}

// While the scan is idle (pace.ts), a tiny copy of the region every
// MOTION_EVERY_MS: when it changes, the scan goes back to its full rate.
function watchMotion(
  state: { pace: Pace; motion: { ctx: CanvasRenderingContext2D; last: Uint8ClampedArray | null; at: number } | null },
  video: HTMLVideoElement,
  region: Rect,
  now: number,
) {
  if (state.motion && now - state.motion.at < MOTION_EVERY_MS) return
  if (!state.motion) {
    const canvas = document.createElement('canvas')
    canvas.width = MOTION_SIZE
    canvas.height = MOTION_SIZE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    state.motion = { ctx, last: null, at: 0 }
  }
  const motion = state.motion
  motion.at = now
  motion.ctx.drawImage(video, region.x, region.y, region.w, region.h, 0, 0, MOTION_SIZE, MOTION_SIZE)
  const pixels = motion.ctx.getImageData(0, 0, MOTION_SIZE, MOTION_SIZE).data
  if (motion.last && motionScore(motion.last, pixels) >= MOTION_THRESHOLD) state.pace.wake(now)
  motion.last = pixels
}

// Runs while active (the strip is showing); the stream stops when it is not,
// or the page is hidden.
export function useScanner(active: boolean): Scanner {
  const stripRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const setVideo = useCallback((video: HTMLVideoElement | null) => {
    videoRef.current = video
    if (video && streamRef.current && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current
      void video.play().catch(() => undefined)
    }
  }, [])
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
    () => true,
  )
  const model = useSyncExternalStore(subscribeModel, modelState, modelState)
  const [camera, setCamera] = useState<CameraStatus>('off')
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [reading, setReading] = useState<{ reading: ScanReading; at: number }>({ reading: EMPTY_READING, at: 0 })
  const [locked, setLocked] = useState(false)
  const [captures, setCaptures] = useState<CaptureStatus | null | undefined>(undefined)
  // Phone build only: the benchmark's live section runs the camera under the
  // test options' panel, which otherwise pauses it as any dialog does.
  const [liveHold, setLiveHold] = useState(false)
  const want = (active || (PHONE && liveHold)) && visible
  // How the camera last stood before it went off: the benchmark runs its live
  // section only if the camera was running when its panel opened.
  const seenCamera = useRef<CameraStatus>('off')
  if (PHONE && camera !== 'off' && camera !== 'starting') seenCamera.current = camera

  // State the loops read without re-rendering.
  const live = useRef({
    session: new ScanSession(),
    perf: new Perf(),
    recorder: null as Recorder | null,
    busy: false,
    nextId: 1,
    crops: new Map<number, Rect>(),
    readAt: new Map<number, number>(),
    reading: EMPTY_READING,
    candidates: [] as Detection[],
    mode: null as ReadMode | null,
    region: null as Rect | null,
    frozen: null as { bitmap: ImageBitmap; region: Rect } | null,
    freezing: false,
    lastSampleAt: 0,
    pace: new Pace(),
    lastSentAt: Number.NEGATIVE_INFINITY,
    readingAt: 0,
    motion: null as { ctx: CanvasRenderingContext2D; last: Uint8ClampedArray | null; at: number } | null,
    // What the camera offered (kept with each capture), and whether the torch is lit.
    cameraInfo: null as CameraInfo | null,
    // The dim-room fast mode (exposure.ts), on a real camera only.
    exposure: null as ExposureControl | null,
    torchOn: false,
    picture: null as PictureQuality | null,
    // The benchmark's live section, while it runs: each read's time from the
    // camera, and the samples it keeps (phone build only).
    bench: null as { reads: Map<number, number>; samples: LiveSample[]; locks: number; collecting: boolean } | null,
    want,
    camera,
    model,
  })
  live.current.want = want
  live.current.camera = camera
  live.current.model = model

  useEffect(() => {
    if (active) warmDetector()
  }, [active])

  // Phone build only: reads after a pause are not timed for the model's
  // choice (modelChoice.ts).
  useEffect(() => {
    if (PHONE && !want) pauseTiming()
  }, [want])

  // The stream.
  useEffect(() => {
    if (!want) {
      setCamera('off')
      return
    }
    let stop: (() => void) | null = null
    let cancelled = false
    setCamera('starting')
    void (async () => {
      try {
        const fake = fakeCameraUrls()
        let stream: MediaStream
        if (fake.length > 0) {
          const f = await fakeCameraStream(fake)
          stream = f.stream
          stop = f.stop
        } else {
          if (!window.isSecureContext) return setCamera('insecure')
          if (!navigator.mediaDevices?.getUserMedia) return setCamera('none')
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: VIDEO,
          })
          const track = stream.getVideoTracks()[0]
          stop = () => {
            // The torch off first: some phones keep it lit a moment after the track stops.
            if (track && live.current.torchOn) void setTorch(track, false)
            live.current.torchOn = false
            live.current.exposure = null
            for (const t of stream.getTracks()) t.stop()
          }
          if (track) {
            // A dim room: a shorter exposure rather than a longer smear.
            const floor = await setFrameRateFloor(track, VIDEO)
            const info = cameraInfo(track, floor)
            live.current.cameraInfo = info
            live.current.exposure = new ExposureControl(track, VIDEO, currentPhoneOptions().exposure)
            setTorchAvailable(info.torch)
            if (info.torch && torchWanted() && (await setTorch(track, true))) {
              live.current.torchOn = true
              setTorchOn(true)
            }
          }
        }
        if (cancelled) return stop()
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => undefined)
        }
        if (!cancelled) setCamera('live')
      } catch (e) {
        if (!cancelled) setCamera(cameraError(e))
      }
    })()
    return () => {
      cancelled = true
      stop?.()
      setTorchOn(false)
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    }
  }, [want, attempt])

  const freeze = useCallback(async () => {
    const state = live.current
    const video = videoRef.current
    const region = state.region
    if (!video || !region || state.frozen || state.freezing) return
    state.freezing = true
    try {
      const bitmap = await createImageBitmap(video)
      state.frozen = { bitmap, region }
      setLocked(true)
      const startedAt = state.session.startedAt
      void state.recorder?.send(
        {
          event: 'lock',
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          region,
          mode: state.mode,
          detections: state.candidates,
          cards: state.reading.hand.map((t) => t.cls),
          locked: true,
          hidden: state.reading.hidden.map((t) => ({ cls: t.cls, score: t.score })),
          timeToLockMs: startedAt === null ? null : Math.round(performance.now() - startedAt),
          threshold: state.session.threshold,
          camera: state.cameraInfo && { ...state.cameraInfo, exposure: state.exposure?.state() },
          picture: state.picture,
        },
        state.model,
      )
    } finally {
      state.freezing = false
    }
  }, [])

  // Results from the detector.
  useEffect(() => {
    const state = live.current
    state.recorder ??= new Recorder(state.perf, setCaptures)
    onDetections((msg) => {
      state.busy = false
      const crop = state.crops.get(msg.id)
      state.crops.delete(msg.id)
      const sentAt = state.readAt.get(msg.id)
      state.readAt.delete(msg.id)
      if (msg.type === 'detectError') {
        console.error('detector:', msg.message)
        return
      }
      if (!crop || state.frozen || !state.want) return
      const t0 = performance.now()
      // The loaded model's own threshold (its json), and in the phone build
      // its time, for the choice of model by the phone's speed.
      if (state.model.status === 'ready') state.session.threshold = state.model.threshold
      if (PHONE) timeRead(msg.timing.runMs)
      // The worker read a bitmap msg.width wide; boxes go to the region's pixels.
      const scale = crop.w / msg.width
      const detections = msg.detections.map((d) => ({
        ...d,
        box: { x1: d.box.x1 * scale, y1: d.box.y1 * scale, x2: d.box.x2 * scale, y2: d.box.y2 * scale },
      }))
      const now = performance.now()
      state.picture = msg.picture
      void state.exposure?.note(msg.picture, now)
      const next = state.session.step(detections, crop, msg.r / scale, now, msg.picture)
      state.reading = next
      state.candidates = detections
      state.mode = msg.mode
      state.region = crop
      state.readingAt = now
      state.pace.note(
        state.session.tracks.length > 0 || detections.some((d) => d.score >= UNSURE_FLOOR),
        `${next.hand.map((t) => t.cls).join()}|${next.blockers.join()}|${next.hidden.length}|${next.sameAsSaved}`,
        now,
      )
      setReading({ reading: next, at: now })
      state.perf.record('preprocess', msg.timing.prepMs)
      state.perf.record('inference', msg.timing.runMs)
      state.perf.record('postprocess', msg.timing.decodeMs + performance.now() - t0)
      if (sentAt !== undefined) state.perf.record('cycle', performance.now() - sentAt)
      state.perf.result()
      const bench = PHONE ? state.bench : null
      if (bench) {
        const readMs = bench.reads.get(msg.id) ?? null
        bench.reads.delete(msg.id)
        if (bench.collecting) {
          bench.samples.push({
            at: now,
            readMs,
            prepMs: msg.timing.prepMs,
            runMs: msg.timing.runMs,
            decodeMs: msg.timing.decodeMs,
            postMs: msg.timing.decodeMs + performance.now() - t0,
            cycleMs: sentAt === undefined ? null : performance.now() - sentAt,
            brightness: msg.picture.brightness,
            sharpness: msg.picture.sharpness,
          })
        }
      }
      const video = videoRef.current
      if (next.locked && bench) {
        // The benchmark reads on: the hand is let go rather than frozen.
        bench.locks += 1
        state.session.reset()
      } else if (next.locked) void freeze()
      else if (PHONE && switchIfSlow({ locked: next.locked, scanning: state.want })) {
        // The phone build's Auto, on too slow a phone for the big model: the
        // small one loads in its place ("Getting the scanner ready"
        // meanwhile), and the cards in view are tracked afresh with it. The
        // reading stays on the keys until its first read; the hand saved
        // last is still held.
        state.session.reset()
        dropReads(state)
      } else if (
        state.recorder?.on &&
        video &&
        next.hand.length > 0 &&
        now - state.lastSampleAt >= SAMPLE_EVERY_MS &&
        !state.recorder.busy
      ) {
        // Frames that never lock are the ones most worth having.
        state.lastSampleAt = now
        void state.recorder.send(
          {
            event: 'sample',
            source: video,
            width: video.videoWidth,
            height: video.videoHeight,
            region: crop,
            mode: msg.mode,
            detections,
            cards: next.hand.map((t) => t.cls),
            locked: false,
            hidden: next.hidden.map((t) => ({ cls: t.cls, score: t.score })),
            timeToLockMs: null,
            threshold: state.session.threshold,
            camera: state.cameraInfo && { ...state.cameraInfo, exposure: state.exposure?.state() },
            picture: state.picture,
          },
          state.model,
        )
      }
    })
    return () => onDetections(null)
  }, [freeze])

  // The frame loop: one frame in the worker at a time, at the pace's rate
  // (pace.ts); nothing while the hand is locked.
  useEffect(() => {
    let raf = 0
    const pump = async () => {
      raf = requestAnimationFrame(pump)
      const state = live.current
      const m = state.model
      const video = videoRef.current
      const strip = stripRef.current
      if (!state.want || state.camera !== 'live' || m.status !== 'ready' || state.busy || state.frozen) return
      if (!video || !strip || video.readyState < 2 || !video.videoWidth || !strip.clientWidth || !strip.clientHeight)
        return
      const region = modelRegion(video.videoWidth, video.videoHeight, m.inputW, m.inputH)
      const now = performance.now()
      // The benchmark times the loop at its full rate, never the idle one.
      if (PHONE && state.bench) state.pace.wake(now)
      if (now - state.lastSentAt < state.pace.interval(now)) {
        if (state.pace.idle(now)) watchMotion(state, video, region, now)
        return
      }
      state.lastSentAt = now
      const size = readSize(
        region,
        { w: m.inputW, h: m.inputH },
        m.portrait && { w: m.portrait.inputW, h: m.portrait.inputH },
      )
      state.busy = true
      try {
        const t0 = performance.now()
        const bitmap = await createImageBitmap(video, region.x, region.y, region.w, region.h)
        const readMs = performance.now() - t0
        state.perf.record('read', readMs)
        const id = state.nextId++
        if (PHONE) state.bench?.reads.set(id, readMs)
        state.crops.set(id, region)
        state.readAt.set(id, t0)
        sendFrame({ type: 'detect', id, bitmap, floor: CANDIDATE_FLOOR, size: { width: size.w, height: size.h } })
      } catch {
        state.busy = false
      }
    }
    raf = requestAnimationFrame(pump)
    return () => cancelAnimationFrame(raf)
  }, [])

  // The draw loop: the video placed so the region shows whole in the strip,
  // fitted and centred and clipped to itself (or the frozen frame), and a
  // mark on each card (marks.ts).
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const style = getComputedStyle(document.documentElement)
    const colour = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
    const colours: MarkColours = {
      bg: colour('bg'),
      text: colour('text'),
      ok: colour('ok'),
      warn: colour('warn'),
      action: colour('action'),
      muted: colour('muted'),
    }
    void document.fonts?.load('600 12px "Space Grotesk"')
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let drawn = ''
    let lastFrame = last
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const now = performance.now()
      const state = live.current
      state.perf.record('paint', now - lastFrame)
      lastFrame = now
      const canvas = canvasRef.current
      const strip = stripRef.current
      const video = videoRef.current
      if (!canvas || !strip || !video) return
      const width = strip.clientWidth
      const height = strip.clientHeight
      const frozen = state.frozen
      // Nothing new to show: no reading settling, and the strip, the frame and
      // the picture's size as last drawn.
      const shape = `${width}x${height}@${window.devicePixelRatio}|${video.videoWidth}x${video.videoHeight}|${frozen ? 'frozen' : ''}|${state.readingAt}`
      if (shape === drawn && now - state.readingAt > SETTLE_MS) {
        last = now
        return
      }
      drawn = shape
      state.session.ease(still.matches ? Number.POSITIVE_INFINITY : now - last)
      last = now
      const m = state.model
      // Until the model says its input size, the 640×384 every export has had.
      const [inW, inH] = m.status === 'ready' ? [m.inputW, m.inputH] : [640, 384]
      const region =
        frozen?.region ?? (video.videoWidth ? modelRegion(video.videoWidth, video.videoHeight, inW, inH) : null)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (!region || !width || !height) return
      const view = fitRegion(region, width, height)
      const { scale } = view
      // The video's box is the region's place in the strip; the frame outside
      // the region is clipped away.
      const clip = video.parentElement
      if (clip) {
        clip.style.left = `${view.left}px`
        clip.style.top = `${view.top}px`
        clip.style.width = `${view.width}px`
        clip.style.height = `${view.height}px`
      }
      video.style.width = `${video.videoWidth * scale}px`
      video.style.height = `${video.videoHeight * scale}px`
      video.style.left = `${-region.x * scale}px`
      video.style.top = `${-region.y * scale}px`
      const k = dpr * scale
      // Region pixels to canvas pixels.
      ctx.setTransform(k, 0, 0, k, dpr * view.left, dpr * view.top)
      if (frozen) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, region.w, region.h)
        ctx.clip()
        ctx.drawImage(frozen.bitmap, -region.x, -region.y)
        ctx.restore()
      }
      // Marks belong to the region they were read in.
      if (!state.region || state.region.w !== region.w || state.region.h !== region.h) return
      const byId = new Map(state.session.tracks.map((t) => [t.id, t]))
      const marks = marksFor(
        state.reading,
        (t) => byId.get(t.id) ?? t,
        (t) => tickLook(t, now) === 'settling',
        frozen !== null,
        scale,
      )
      // CSS pixels from the region view's corner.
      ctx.setTransform(dpr, 0, 0, dpr, dpr * view.left, dpr * view.top)
      drawMarks(ctx, marks, colours)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])

  const newHand = useCallback((after?: readonly CardName[]) => {
    const state = live.current
    state.frozen?.bitmap.close()
    state.frozen = null
    state.session.reset()
    state.session.holdAfter(after ?? null)
    state.reading = EMPTY_READING
    state.region = null
    state.recorder?.newHand()
    state.pace.wake(performance.now())
    setLocked(false)
    setReading({ reading: EMPTY_READING, at: 0 })
  }, [])

  const scanSame = useCallback(() => live.current.session.releaseSaved(), [])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  const retryScanner = useCallback(() => {
    dropReads(live.current)
    retryDetector()
  }, [])

  const toggleTorch = useCallback(() => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const next = !live.current.torchOn
    void setTorch(track, next).then((ok) => {
      if (!ok) return
      live.current.torchOn = next
      setTorchOn(next)
      rememberTorch(next)
    })
  }, [])

  // Threads, the model and a slow phone take a new detector worker; the
  // exposure choice is the camera's, so the stream starts again with it.
  const choose = useCallback(<K extends keyof PhoneOptions>(name: K, value: PhoneOptions[K]) => {
    if (import.meta.env.MODE !== 'phone') return
    setPhoneOption(name, value)
    const state = live.current
    if (name === 'exposure') {
      setAttempt((n) => n + 1)
      return
    }
    if (name === 'model') state.session.reset()
    dropReads(state)
    restartDetector()
  }, [])

  const measureAgain = useCallback(() => {
    if (import.meta.env.MODE !== 'phone') return
    const state = live.current
    if (!measureModelAgain()) return
    state.session.reset()
    dropReads(state)
  }, [])

  const liveTest = useCallback(async (ms: number, signal: AbortSignal): Promise<LiveSection> => {
    if (!PHONE) return { status: 'skipped', reason: 'not the phone build' }
    const state = live.current
    if (state.frozen) return { status: 'skipped', reason: 'a hand was locked on the scan screen' }
    if (seenCamera.current !== 'live') {
      return { status: 'skipped', reason: `the camera was not running (${seenCamera.current})` }
    }
    holdModel('big', null)
    dropReads(state)
    const bench = { reads: new Map<number, number>(), samples: [] as LiveSample[], locks: 0, collecting: false }
    state.bench = bench
    setLiveHold(true)
    try {
      const ready = () => state.camera === 'live' && state.model.status === 'ready' && state.model.id === 'big'
      if (!(await until(ready, LIVE_START_MS, signal))) {
        const why =
          state.camera !== 'live' ? `the camera did not start (${state.camera})` : 'the big model did not load'
        return { status: 'skipped', reason: why }
      }
      await pause(LIVE_SETTLE_MS, signal)
      bench.collecting = true
      await pause(ms, signal)
      bench.collecting = false
      const m = state.model
      const video = videoRef.current
      const track = streamRef.current?.getVideoTracks()[0]
      return liveSummary(
        bench.samples,
        ms,
        bench.locks,
        m.status === 'ready'
          ? { id: m.id, file: m.file, backend: m.backend, threads: m.threads, inputW: m.inputW, inputH: m.inputH }
          : { status: m.status },
        {
          width: video?.videoWidth ?? null,
          height: video?.videoHeight ?? null,
          settings: typeof track?.getSettings === 'function' ? track.getSettings() : null,
          offered: state.cameraInfo,
          exposure: state.exposure?.state() ?? null,
          torch: state.torchOn,
          fake: fakeCameraUrls().length > 0,
        },
      )
    } finally {
      state.bench = null
      setLiveHold(false)
      if (releaseModel()) dropReads(state)
      // What it read of the table is not this hand's.
      state.session.reset()
      state.reading = EMPTY_READING
      setReading({ reading: EMPTY_READING, at: 0 })
    }
  }, [])

  const label = useCallback((cards: CardName[], bust: boolean, corrected: boolean, hand: string) => {
    live.current.recorder?.label(cards, bust, corrected, hand)
  }, [])

  return {
    stripRef,
    videoRef: setVideo,
    canvasRef,
    camera,
    model,
    reading: reading.reading,
    readAt: reading.at,
    locked,
    captures,
    retry,
    retryScanner,
    newHand,
    scanSame,
    label,
    torch: { available: torchAvailable, on: torchOn, toggle: toggleTorch },
    perfLine:
      captures === undefined
        ? null
        : perfLine(model, live.current.perf, live.current.exposure, currentPhoneOptions().slow),
    choose,
    measureAgain,
    liveTest,
  }
}

// A worker started again: the frame it held and the last one's times go.
function dropReads(state: { busy: boolean; crops: Map<number, Rect>; readAt: Map<number, number>; perf: Perf }) {
  state.busy = false
  state.crops.clear()
  state.readAt.clear()
  state.perf.clear()
}

// The phone build's name for a model: big, small, or the end of a phone
// server folder's name ('576' for tiny-v1-576).
export function modelLabel(id: string): string {
  return id === 'big' || id === 'small' ? id : (/-(\d+)$/.exec(id)?.[1] ?? id)
}

// The phone build's line under the captures count: the model in force (and
// whether the phone's speed chose it), threads, the model's median time a
// read, a slow phone and the dim-room mode
// ('big (auto) · 2 threads · 128 ms · fast').
export function perfLine(model: ModelState, perf: Perf, exposure: ExposureControl | null, slow = 1): string | null {
  if (model.status === 'loading') return 'loading the model'
  if (model.status !== 'ready') return null
  const inference = perf.summary().stages.inference?.median
  const parts = [
    `${modelLabel(model.id)}${model.auto ? ' (auto)' : ''}`,
    model.backend === 'wasm' ? `${model.threads} ${model.threads === 1 ? 'thread' : 'threads'}` : model.backend,
    ...(inference ? [`${Math.round(inference)} ms`] : []),
    ...(slow > 1 ? [`slow ${slow}×`] : []),
    ...(exposure?.state().mode === 'fast' ? ['fast'] : []),
  ]
  return parts.join(' · ')
}
