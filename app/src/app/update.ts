import { useSyncExternalStore } from 'react'

// New versions. With the app open, a new service worker (src/sw/sw.ts) waits
// rather than taking over on its own; once one is waiting, Home shows "A new
// version is ready" and its Reload button applies it. Nothing reloads by
// itself, so a game is never interrupted, and the reload lands on Home with
// Continue game. The public pages need none of this: the worker fetches them
// fresh. One that finds a new version waiting asks it to take over if no
// window of the app is open (the worker decides), and does not reload.

let ready = false
let apply: () => Promise<void> = async () => {}
// The worker's registration once registered; null where there is none.
let registered: Promise<ServiceWorkerRegistration | null> = Promise.resolve(null)
// Whether this page is the app or a public page (watchForUpdates).
let place: 'app' | 'page' = 'app'
const listeners = new Set<() => void>()

// Marks an update waiting, with what applies it (the worker, or a test).
export function updateReady(applyIt: () => Promise<void>) {
  ready = true
  apply = applyIt
  for (const listener of listeners) listener()
}

function installable(): boolean {
  return !import.meta.env.DEV && import.meta.env.MODE !== 'phone' && 'serviceWorker' in navigator
}

// Registers the service worker (sw.js, built from src/sw/sw.ts by
// vite-plugin-pwa), in the installable builds only (the phone build removes
// any worker; src/serviceWorker.ts), and looks for a new version whenever the
// page comes back on screen. A new worker that has installed while an old one
// runs is waiting: in the app, applying it tells it to take over, then the
// page reloads; on a public page ('page'), it is asked to take over if it
// may.
export function watchForUpdates(where: 'app' | 'page' = 'app') {
  if (!installable()) return
  place = where
  void register()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void registered.then((r) => r?.update()).catch(() => {})
  })
}

function register(): Promise<ServiceWorkerRegistration | null> {
  const sw = navigator.serviceWorker
  const offer = (worker: ServiceWorker) =>
    place === 'page'
      ? worker.postMessage({ type: 'TAKE_OVER_IF_NO_APP' })
      : updateReady(async () => {
          sw.addEventListener('controllerchange', () => location.reload(), { once: true })
          worker.postMessage({ type: 'SKIP_WAITING' })
        })
  registered = sw.register('/sw.js', { scope: '/' }).catch((e: unknown) => {
    console.warn('Could not register the service worker:', e)
    return null
  })
  void registered.then((registration) => {
    if (!registration) return
    if (registration.waiting && sw.controller) offer(registration.waiting)
    registration.addEventListener('updatefound', () => {
      const next = registration.installing
      next?.addEventListener('statechange', () => {
        // Installed with an old worker in charge: a new version. (With
        // none in charge it is the first install, nothing to offer.)
        if (next.state === 'installed' && sw.controller) offer(next)
      })
    })
  })
  return registered
}

// The service worker's registration (src/scan/precache.ts asks whether it is
// still installing); null in builds with none. A first install that failed
// (the connection dropped) leaves no worker in it: `again` registers anew,
// starting the install over from what it had cached.
export async function serviceWorkerRegistration(again = false): Promise<ServiceWorkerRegistration | null> {
  const registration = await registered
  const empty = !registration || (!registration.installing && !registration.waiting && !registration.active)
  return again && empty && installable() ? register() : registration
}

export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => ready,
    () => false,
  )
}

export function applyUpdate(): Promise<void> {
  return apply()
}

// For tests: none waiting.
export function resetUpdate() {
  ready = false
  for (const listener of listeners) listener()
}
