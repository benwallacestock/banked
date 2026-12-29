/// <reference lib="webworker" />
// Encodes capture frames as JPEGs off the main thread and off the detector's
// worker, so a capture never holds up scanning.

import { JPEG_QUALITY } from './capture'

declare const self: DedicatedWorkerGlobalScope

export interface EncodeRequest {
  id: string
  bitmap: ImageBitmap
}

export interface EncodeResult {
  id: string
  jpeg: Blob | null
  encodeMs: number
}

self.onmessage = async (event: MessageEvent<EncodeRequest>) => {
  const { id, bitmap } = event.data
  const t0 = performance.now()
  let jpeg: Blob | null = null
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
  } catch {
    // Lost capture; scanning carries on.
  } finally {
    bitmap.close()
  }
  self.postMessage({ id, jpeg, encodeMs: performance.now() - t0 } satisfies EncodeResult)
}
