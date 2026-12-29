// Imported by the service worker (vite.config.ts, workbox importScripts).
// While it installs, it tells pages how much of the scanner's files (the
// runtime's .wasm, the models and their json) it has fetched, on the
// 'banked-scanner-files' channel: { files: { [path]: { received, done } } },
// every file so far, a few times a second and when asked ({ type: 'ask' }).
// A first visit's scan screen, not yet the worker's page, follows that rather
// than fetching the same files a second time (src/scan/precache.ts). The
// install's own fetches are counted as their bodies stream into the cache;
// nothing else is touched.
;(() => {
  const SCANNER = /\/(assets\/[^/]+\.wasm|models\/[^/]+\.(onnx|json))$/
  const channel = new BroadcastChannel('banked-scanner-files')
  const files = {}
  let installing = false
  let timer = 0
  const tell = () => channel.postMessage({ files })
  const soon = () => {
    if (!timer)
      timer = setTimeout(() => {
        timer = 0
        tell()
      }, 150)
  }
  channel.onmessage = (event) => {
    if (event.data && event.data.type === 'ask') tell()
  }
  // Added before workbox's own, so set before its first fetch.
  self.addEventListener('install', () => {
    installing = true
  })
  self.addEventListener('activate', () => {
    installing = false
  })
  const plain = self.fetch.bind(self)
  self.fetch = async (input, init) => {
    const response = await plain(input, init)
    const path = new URL(input instanceof Request ? input.url : String(input), self.location.href).pathname
    if (!installing || !SCANNER.test(path) || !response.ok || !response.body) return response
    const file = { received: 0, done: false }
    files[path] = file
    const counted = response.body.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          file.received += chunk.byteLength
          soon()
          controller.enqueue(chunk)
        },
        flush() {
          file.done = true
          tell()
        },
      }),
    )
    return new Response(counted, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }
})()
