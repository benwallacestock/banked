// Under the phone test server the page must always run the build the server
// has, so it keeps no service worker (vite.config.ts registers none in the
// 'phone' mode). A worker an earlier build left on the phone is removed here,
// with the caches it filled; its own update check meanwhile fetches the
// server's sw.js, which removes itself and reloads the pages it served.
export async function dropServiceWorkers(): Promise<number> {
  let dropped = 0
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations()
    const results = await Promise.all(registrations.map((r) => r.unregister()))
    dropped = results.filter(Boolean).length
  }
  if ('caches' in globalThis) {
    const names = await caches.keys()
    await Promise.all(names.map((name) => caches.delete(name)))
  }
  return dropped
}
