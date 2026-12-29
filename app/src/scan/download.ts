// The scanner's download, counted: its runtime (the .wasm) and the model with
// its json, as one figure for the scan screen's progress bar
// (components/ScannerLoading.tsx). Bytes are counted as the body streams in,
// against each file's size: the size the build measured (SCANNER_BYTES), or
// else the response's Content-Length when the body is not compressed. A
// compressed body streams out larger than its Content-Length, so that length
// says nothing of how far along it is; a file with neither is counted with
// no total, and the bar says how much has come so far instead.

// The sizes of the files the service worker precaches for the scanner, measured
// by vite.config.ts at build time: the runtime, and each shipped model's
// .onnx and .json by their path under the app's base (the big model's alone,
// but in the phone build, which ships the small one too).
export interface ScannerBytes {
  runtime: number | null
  files: Record<string, number>
}

declare const __SCANNER_BYTES__: ScannerBytes
export const SCANNER_BYTES: ScannerBytes = __SCANNER_BYTES__

// How far one file has come.
export interface FileProgress {
  received: number
  // Its whole size, as streamed (decompressed); null when unknown.
  expected: number | null
  done: boolean
}

// How far the whole download has come. total is null while any file still
// coming has no known size.
export interface Progress {
  received: number
  total: number | null
  done: boolean
}

// The size a response's body will stream out at, or null. Content-Length
// counts the bytes sent, which are the body's only when it is not compressed
// (fetch hands over the body decompressed, its Content-Encoding header kept).
export function contentLength(headers: Headers): number | null {
  const encoding = (headers.get('content-encoding') ?? '').trim().toLowerCase()
  if (encoding !== '' && encoding !== 'identity') return null
  const length = Number(headers.get('content-length') ?? Number.NaN)
  return Number.isSafeInteger(length) && length > 0 ? length : null
}

// A file's size: an uncompressed response's own length is exact; otherwise
// the build's measure of it, if any.
export function expectedBytes(headers: Headers, known: number | null | undefined): number | null {
  return contentLength(headers) ?? known ?? null
}

export function combine(files: Iterable<FileProgress>): Progress {
  let received = 0
  let total: number | null = 0
  let done = true
  for (const file of files) {
    received += file.received
    if (!file.done) done = false
    // A finished file's size is what came; a size passed is a size wrong.
    const size = file.done ? file.received : file.expected === null ? null : Math.max(file.expected, file.received)
    total = total === null || size === null ? null : total + size
  }
  return { received, total, done }
}

// 0 to 1, or null when there is no total to measure against. Short of 1
// until the last byte is in, however a size undercounted.
export function fraction(progress: Progress): number | null {
  if (progress.done) return 1
  if (progress.total === null || progress.total <= 0) return null
  return Math.min(0.99, progress.received / progress.total)
}

// "40%", never 100% before the last byte; or with no total "3.2 MB so far".
export function progressText(progress: Progress): string {
  const f = fraction(progress)
  if (f !== null) return `${Math.floor(f * 100)}%`
  return progress.received > 0 ? `${megabytes(progress.received)} so far` : ''
}

// Megabytes as the app writes them elsewhere (15 MB): a decimal under 10.
export function megabytes(bytes: number): string {
  const mb = bytes / 1_000_000
  return `${mb < 10 ? (Math.floor(mb * 10) / 10).toFixed(1) : Math.floor(mb)} MB`
}

// The files of one load, each added when it is known to be wanted: planned
// with the build's size before its request goes out, so the total is right
// from the start, or when its response arrives.
export class Downloads {
  private readonly files = new Map<string, FileProgress>()

  // Wanted, with its size if known.
  plan(url: string, expected: number | null): void {
    if (!this.files.has(url)) this.files.set(url, { received: 0, expected, done: false })
  }

  // Its response is in: the body's size, as far as it can be told.
  start(url: string, expected: number | null): void {
    const file = this.files.get(url)
    this.files.set(url, { received: 0, expected: expected ?? file?.expected ?? null, done: false })
  }

  add(url: string, bytes: number): void {
    const file = this.files.get(url)
    if (file) file.received += bytes
  }

  finish(url: string): void {
    const file = this.files.get(url)
    if (file) file.done = true
  }

  // Not coming after all (not there, or failed): out of the total.
  drop(url: string): void {
    this.files.delete(url)
  }

  progress(): Progress {
    return combine(this.files.values())
  }
}

// The file could not be fetched for want of a network: no connection, a
// dropped one, a server error. Trying again may work.
export class NetworkError extends Error {}

// Reads a response's body, counting each chunk into `downloads` under `url`.
// The body is collected straight into one buffer when its size is known.
export async function readCounted(
  url: string,
  res: Response,
  downloads: Downloads,
  known: number | null,
  onChunk: () => void = () => {},
): Promise<Uint8Array> {
  const expected = expectedBytes(res.headers, known)
  downloads.start(url, expected)
  if (!res.body) {
    const bytes = new Uint8Array(await res.arrayBuffer())
    downloads.add(url, bytes.length)
    downloads.finish(url)
    onChunk()
    return bytes
  }
  const reader = res.body.getReader()
  let buffer = new Uint8Array(expected ?? 1 << 20)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (length + value.length > buffer.length) {
        const grown = new Uint8Array(Math.max(buffer.length * 2, length + value.length))
        grown.set(buffer.subarray(0, length))
        buffer = grown
      }
      buffer.set(value, length)
      length += value.length
      downloads.add(url, value.length)
      onChunk()
    }
  } catch (e) {
    downloads.drop(url)
    throw new NetworkError(`${url}: the download stopped (${e instanceof Error ? e.message : String(e)})`)
  }
  downloads.finish(url)
  onChunk()
  return length === buffer.length ? buffer : buffer.slice(0, length)
}

// How long a load may take before the scan screen shows its progress: a
// download from the cache, or a model getting ready, is over by then.
export const SHOW_AFTER_MS = 1000

// Whether the scan screen shows the download's progress: once loading has
// lasted SHOW_AFTER_MS with files still coming, and from then on until the
// scanner is ready, so it never flickers away and back.
export function showProgress(elapsedMs: number, progress: Progress | null, shown: boolean): boolean {
  if (shown) return true
  if (elapsedMs < SHOW_AFTER_MS) return false
  return !progress?.done
}
