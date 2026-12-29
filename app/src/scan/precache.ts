// On a first visit the service worker installs in the background, fetching
// the scanner's files into its cache (vite.config.ts), while the page it was
// installed from is not yet its own: that page's requests go straight to the
// network. A scan started then would fetch the same 25 MB a second time,
// alongside the install, on the same connection. Instead the scanner waits
// for the install, showing its progress (public/sw-progress.js counts it),
// and once the worker takes charge of the page (clientsClaim) loads its files
// through it, from the cache.
//
// Anywhere else (a page the worker already controls, a build or browser with
// no worker, an install that failed) the scanner fetches its files itself.

import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { serviceWorkerRegistration } from '../app/update'
import { combine, type Progress, SCANNER_BYTES } from './download'

export const PROGRESS_CHANNEL = 'banked-scanner-files'
// How long the worker may take to take charge of the page once installed,
// and once activated.
const CLAIM_MS = 5000
const CLAIMED_MS = 500

// What the install's worker says: each scanner file it has fetched so far.
export interface InstallFiles {
  files: Record<string, { received: number; done: boolean }>
}

// The install's progress over the scanner's files it fetches, each against
// its size from the build.
export function installProgress(
  reported: InstallFiles['files'],
  bytes = SCANNER_BYTES,
  base: string = import.meta.env.BASE_URL,
  runtimePath = new URL(wasmUrl, location.href).pathname,
): Progress {
  const planned: [string, number | null][] = [
    [runtimePath, bytes.runtime],
    ...Object.entries(bytes.files).map(([file, size]): [string, number] => [`${base}${file}`, size]),
  ]
  return combine(
    planned.map(([path, expected]) => {
      const file = reported[path]
      return { received: file?.received ?? 0, expected, done: file?.done ?? false }
    }),
  )
}

// Whether a scan starting now must wait for an install: a first visit's page,
// with a worker that may be installing. Answered at once, so a page the
// worker controls (every visit but the first) starts its scanner at once.
export function mayWaitForInstall(): boolean {
  if (import.meta.env.DEV || import.meta.env.MODE === 'phone') return false
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker
  return sw !== undefined && sw.controller === null
}

function controlled(sw: ServiceWorkerContainer, ms: number): Promise<boolean> {
  if (sw.controller) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      sw.removeEventListener('controllerchange', claimed)
      resolve(sw.controller !== null)
    }, ms)
    function claimed() {
      clearTimeout(timer)
      resolve(true)
    }
    sw.addEventListener('controllerchange', claimed, { once: true })
  })
}

// Waits out a first visit's install, telling onProgress how far it has
// fetched the scanner's files. 'cached': the worker now controls the page and
// the files are in its cache. 'fetch': the scanner fetches them itself (no
// install under way, it failed, or the worker never took charge).
export async function waitForInstall(onProgress: (progress: Progress) => void): Promise<'cached' | 'fetch'> {
  const sw = navigator.serviceWorker
  // A first install that failed is started again, so the files still come
  // down once, into the cache.
  const registration = await serviceWorkerRegistration(true)
  if (!registration) return 'fetch'
  const installing = registration.installing
  if (!installing) {
    const worker = registration.waiting ?? registration.active
    if (!worker) return 'fetch'
    // Installed already: the worker is taking charge of the page. One long
    // activated and still not in charge will not be (a reload that bypassed
    // it): a moment's grace for a claim just made, no more.
    return (await controlled(sw, worker.state === 'activated' ? CLAIMED_MS : CLAIM_MS)) ? 'cached' : 'fetch'
  }
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(PROGRESS_CHANNEL)
  if (channel) {
    channel.onmessage = (event: MessageEvent<InstallFiles>) => {
      if (event.data?.files) onProgress(installProgress(event.data.files))
    }
    channel.postMessage({ type: 'ask' })
  }
  const installed = await new Promise<boolean>((resolve) => {
    const check = () => {
      if (installing.state === 'installing') return
      installing.removeEventListener('statechange', check)
      resolve(installing.state !== 'redundant')
    }
    installing.addEventListener('statechange', check)
    check()
  })
  channel?.close()
  if (!installed) return 'fetch'
  return (await controlled(sw, CLAIM_MS)) ? 'cached' : 'fetch'
}
