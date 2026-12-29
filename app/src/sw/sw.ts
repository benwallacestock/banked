/// <reference lib="webworker" />
// The service worker (vite.config.ts builds it into sw.js, with the list of
// files to precache in place of self.__WB_MANIFEST). What it keeps and why
// is in app/README.md, Installable and offline.
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, PrecacheController, type PrecacheEntry, PrecacheRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { APP_PATHS } from '../boot'
import { isPagePicture, isPublicPage, mayTakeOver, NETWORK_MS, networkFirst, pageFiles } from './rules'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | PrecacheEntry)[] }

// Deletes the caches older builds filled with the runtime and model when the
// camera was first used (public/sw-cleanup.js), and tells a waiting page how
// far the install has fetched the scanner's files (public/sw-progress.js).
// First, so their listeners come before the install's own.
importScripts('sw-cleanup.js', 'sw-progress.js')

const precache = new PrecacheController()
precache.addToCacheList(self.__WB_MANIFEST)

// A new version takes over at once when no window of the app is open
// (rules.ts, mayTakeOver): asked once its files are all in the cache, and
// again when a public page finds it waiting (src/app/update.ts). With the app
// open it waits for Home's Reload, which sends SKIP_WAITING. The first
// install has no version to wait for and takes charge at once anyway.
async function takeOverIfNoApp() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  if (mayTakeOver(windows.map((client) => client.url))) await self.skipWaiting()
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache.install(event).then(takeOverIfNoApp))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(precache.activate(event))
})
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
  if (event.data?.type === 'TAKE_OVER_IF_NO_APP') event.waitUntil(takeOverIfNoApp())
})

// The first install takes charge of the page it was installed from (and any
// other open), so that page's scan then reads the scanner's files from the
// cache (src/scan/precache.ts).
clientsClaim()
cleanupOutdatedCaches()

// A public page: fresh from the network, else its precached file. The fresh
// page's chunks that this version did not precache come from the network
// too (no route below claims them); offline, the precached page asks only
// for chunks this version precached.
registerRoute(
  ({ request, url }) => isPublicPage(request, url, self.location.origin),
  ({ request, url }) =>
    networkFirst(
      fetch(request),
      async () => {
        for (const file of pageFiles(url.pathname)) {
          const copy = await precache.matchPrecache(file)
          if (copy) return copy
        }
        return undefined
      },
      NETWORK_MS,
    ),
)

// Their pictures: fresh with the page, else the precached copy.
registerRoute(
  ({ request, url }) => isPagePicture(request, url, self.location.origin),
  ({ request, url }) => networkFirst(fetch(request), () => precache.matchPrecache(url.pathname), NETWORK_MS),
)

// Everything else precached is served from the precache: the app's shell,
// the chunks, the fonts, the icons, the scanner's files.
registerRoute(new PrecacheRoute(precache))

// Any address in the app gets its shell; other addresses not precached go to
// the network (a 404 there).
registerRoute(new NavigationRoute(precache.createHandlerBoundToURL('app.html'), { allowlist: [APP_PATHS] }))
