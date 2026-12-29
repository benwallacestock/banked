// Imported by the service worker (vite.config.ts, workbox importScripts).
// Builds before 20 December kept the scanner's runtime and model in caches
// of their own, filled when the camera was first used; they are precached
// now, so a worker taking over deletes those copies (about 25 MB).
self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all(['detector-runtime', 'detector-model'].map((name) => caches.delete(name))))
})
