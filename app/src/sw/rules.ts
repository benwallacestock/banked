import { APP_PATHS } from '../boot'

// The service worker's decisions (src/sw/sw.ts), kept apart from it so they
// can be tested without one.
//
// The app (APP_PATHS) and the public pages are served differently. The app
// is served from the precache, whole, until Home's Reload takes the new
// version, so a game is never swapped under the players. A public page is
// fetched fresh whenever the network answers in time, with its pictures, so a
// visitor sees the version deployed now; offline, or on a network too slow
// to answer, it is the precached copy, which matches the precached chunks.

// How long a public page or picture waits for the network before the
// precached copy is served instead.
export const NETWORK_MS = 3000

// A page of this site opened in the browser that is not one of the app's
// addresses: the landing page, the guides, the privacy page, the 404 page.
export function isPublicPage(request: { mode: string; method: string }, url: URL, origin: string): boolean {
  return (
    request.mode === 'navigate' && request.method === 'GET' && url.origin === origin && !APP_PATHS.test(url.pathname)
  )
}

// The public pages' pictures, under /landing/ (src/landing/Landing.tsx). Not
// the clips, which are not precached and are fetched in ranges.
export function isPagePicture(request: { method: string }, url: URL, origin: string): boolean {
  return (
    request.method === 'GET' &&
    url.origin === origin &&
    url.pathname.startsWith('/landing/') &&
    !url.pathname.startsWith('/landing/clips/')
  )
}

// The precached files that may hold a public page's address, the first first,
// as the precache's own route finds them: '/' is index.html, '/faq' is
// faq.html, '/faq.html' is itself.
export function pageFiles(pathname: string): string[] {
  if (pathname.endsWith('/')) return [`${pathname}index.html`]
  if (pathname.endsWith('.html')) return [pathname]
  return [`${pathname}.html`, pathname]
}

// Whether a new version may take over at once, rather than wait for Home's
// Reload: only when no window of the app is open, so no game in progress
// (nor any app page at all) has its files changed under it. The public
// pages, fetched fresh anyway, are no reason to wait.
export function mayTakeOver(windowUrls: readonly string[]): boolean {
  return windowUrls.every((href) => !APP_PATHS.test(new URL(href).pathname))
}

type Outcome = { response: Response } | { error: unknown }

// Network first: the network's answer if it comes within `ms` and is not a
// server error; otherwise the cached copy, if there is one; otherwise
// whatever the network gives in the end (an error offline, where the browser
// shows its own page, as for any address never cached).
export async function networkFirst(
  network: Promise<Response>,
  cached: () => Promise<Response | undefined>,
  ms: number,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<Response> {
  const settled: Promise<Outcome> = network.then(
    (response) => ({ response }),
    (error: unknown) => ({ error }),
  )
  const first = await Promise.race([settled, wait(ms).then(() => null)])
  if (first && 'response' in first && first.response.status < 500) return first.response
  const copy = await cached()
  if (copy) return copy
  const outcome = await settled
  if ('response' in outcome) return outcome.response
  throw outcome.error
}
