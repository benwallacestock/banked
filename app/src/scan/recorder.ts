// Captures from the entry screen for the test and training sets, in phone
// mode only (the build `pnpm phone` serves; see capture.ts): the frame at
// each lock and a sample every few seconds while cards are in view, then,
// when the hand is saved, the cards saved and whether the player changed a
// key after the scan, as the label.

import { deviceStorage } from '../app/GameContext'
import { BUILD } from '../build'
import type { CardName } from '../cards'
import { scoreHand } from '../scoring'
import {
  buildCaptureMeta,
  type CaptureEvent,
  type CaptureMeta,
  type CaptureStatus,
  CaptureUploader,
  captureId,
  frameJpeg,
  probeCaptures,
} from './capture'
import type { EncodeRequest, EncodeResult } from './capture.worker'
import type { Detection, Rect } from './detect'
import { offsetBox } from './detect'
import type { ModelState } from './detector'
import type { Perf } from './perf'
import { currentPhoneOptions } from './phoneOptions'
import type { ReadMode } from './protocol'
import type { PictureQuality } from './quality'
import { rememberCaptures } from './relabel'
import type { CameraInfo } from './torch'

const BASE = import.meta.env.BASE_URL

export interface Shot {
  event: CaptureEvent
  source: CanvasImageSource
  width: number
  height: number
  region: Rect
  mode: ReadMode | null
  // The frame's boxes, in the region's pixels.
  detections: readonly Detection[]
  cards: CardName[]
  locked: boolean
  hidden: { cls: CardName; score: number }[]
  timeToLockMs: number | null
  threshold: number
  // What the camera offered, and the picture's measures (torch.ts, quality.ts).
  camera?: CameraInfo | null
  picture?: PictureQuality | null
}

// A capture's bust and score: every card seen is kept in its cards, and
// these follow scoring.ts (a Second chance covers a repeated number).
export function captureScore(cards: readonly CardName[]): { bust: boolean; score: number } {
  const { bust, score } = scoreHand(cards)
  return { bust, score }
}

export class Recorder {
  private uploader: CaptureUploader | null = null
  private encoder: Worker | null = null
  private encoding = new Map<string, CaptureMeta>()
  private hand = new HandCaptures()

  // onStatus hears the server's count after each upload, or null while the
  // server does not answer (capture off), for the strip's counter.
  constructor(
    private perf: Perf,
    onStatus: (status: CaptureStatus | null) => void = () => {},
  ) {
    if (import.meta.env.MODE !== 'phone') return
    void probeCaptures(BASE).then((status) => {
      onStatus(status)
      if (!status) return
      this.uploader = new CaptureUploader(BASE, onStatus)
      if (typeof OffscreenCanvas !== 'undefined' && 'convertToBlob' in OffscreenCanvas.prototype) {
        this.encoder = new Worker(new URL('./capture.worker.ts', import.meta.url), { type: 'module' })
        this.encoder.onmessage = (event: MessageEvent<EncodeResult>) => this.encoded(event.data)
      }
    })
  }

  get on(): boolean {
    return this.uploader !== null
  }

  // A sample waits while another capture is still encoding.
  get busy(): boolean {
    return this.encoding.size > 0
  }

  async send(shot: Shot, model: ModelState): Promise<void> {
    if (!this.uploader || model.status !== 'ready') return
    if (shot.event === 'sample' && this.busy) return
    const at = new Date()
    const id = captureId(at)
    const result = captureScore(shot.cards)
    const meta = buildCaptureMeta({
      id,
      event: shot.event,
      at,
      userAgent: navigator.userAgent,
      frameW: shot.width,
      frameH: shot.height,
      region: shot.region,
      readMode: shot.mode,
      model: {
        file: model.file.split('/').pop() ?? model.file,
        bytes: model.fileBytes,
        backend: model.backend,
        portraitFile: model.portrait?.file.split('/').pop() ?? null,
      },
      threshold: shot.threshold,
      // Boxes go into the metadata in the full frame's pixels.
      detections: shot.detections.map((d) => ({ ...d, box: offsetBox(d.box, shot.region.x, shot.region.y) })),
      locked: shot.locked,
      cards: shot.cards,
      bust: result.bust,
      score: result.score,
      perf: {
        backend: model.backend,
        threads: model.threads,
        isolated: model.isolated,
        model: model.id,
        modelAuto: model.auto,
        slowPhone: currentPhoneOptions().slow,
        summary: this.perf.summary(),
      },
      hidden: shot.hidden.map((h) => ({ ...h, waved: false })),
      timeToLockMs: shot.timeToLockMs,
      build: { ...BUILD, serviceWorker: Boolean(navigator.serviceWorker?.controller) },
    })
    if (shot.camera) meta.camera = shot.camera
    if (shot.picture) meta.picture = shot.picture
    this.hand.add(id, shot.event, shot.cards)
    if (this.encoder) {
      this.encoding.set(id, meta)
      try {
        const bitmap = await createImageBitmap(shot.source)
        this.encoder.postMessage({ id, bitmap } satisfies EncodeRequest, [bitmap])
      } catch {
        this.encoding.delete(id)
      }
      return
    }
    const t0 = performance.now()
    const jpeg = await frameJpeg(shot.source, shot.width, shot.height)
    if (jpeg)
      this.uploader.send(jpeg, { ...meta, perf: { ...meta.perf, encodeMs: Math.round(performance.now() - t0) } })
  }

  private encoded({ id, jpeg, encodeMs }: EncodeResult) {
    const meta = this.encoding.get(id)
    this.encoding.delete(id)
    this.perf.record('encode', encodeMs)
    if (meta && jpeg) this.uploader?.send(jpeg, { ...meta, perf: { ...meta.perf, encodeMs: Math.round(encodeMs) } })
  }

  // The hand was saved: label its captures with what was saved, and keep on
  // the device which they were (`hand`: relabel.ts's handKey), so a later
  // change to the hand labels them again.
  label(cards: CardName[], bust: boolean, corrected: boolean, hand?: string): void {
    const ids = this.hand.saved(cards)
    for (const id of ids) this.uploader?.update(id, { label: { cards, bust }, corrected, saved: true })
    if (hand && this.uploader) rememberCaptures(deviceStorage(), hand, ids)
  }

  // A new hand: captures from now on belong to it.
  newHand(): void {
    this.hand.newHand()
  }
}

// Which captures belong to the hand on screen, to be labelled when it is
// saved. A sample taken on the next hand's screen that still shows the hand
// just saved (19:43:16, 19:46:38 in the first real game) belongs to neither
// and goes unlabelled; the first sample that shows something else ends that.
export class HandCaptures {
  private ids: string[] = []
  private last: CardName[] | null = null
  private previous: CardName[] | null = null

  add(id: string, event: CaptureEvent, cards: readonly CardName[]): void {
    if (event === 'sample' && this.previous && showsHand(cards, this.previous)) return
    this.previous = null
    this.ids.push(id)
  }

  // The hand was saved with these cards: its captures, to label.
  saved(cards: CardName[]): string[] {
    const ids = this.ids
    this.ids = []
    this.last = cards
    return ids
  }

  newHand(): void {
    this.ids = []
    this.previous = this.last
    this.last = null
  }
}

// Whether a frame's cards are (nearly all) those of a saved hand: the camera
// still on the previous player's cards after their hand was saved (19:43:16,
// 19:46:38 in the first real game).
export function showsHand(cards: readonly CardName[], hand: readonly CardName[]): boolean {
  const seen = new Set(cards)
  if (seen.size === 0) return false
  const held = new Set(hand)
  return [...seen].filter((c) => held.has(c)).length / seen.size >= SAME_HAND
}

// The share of a frame's cards that must belong to the saved hand.
const SAME_HAND = 0.8
