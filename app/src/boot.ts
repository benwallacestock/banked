// Where a load starts. The public pages and the app are separate files
// (prerender.ts, app.html); this is the little each needs to decide first.
// Kept apart from both so neither's script imports the other.

export const APP_BASE = '/app'

// Every address the app's shell is served for: /app and under it, and the
// app's paths from before it moved under /app, for old bookmarks. The same
// list is in public/_redirects; the dev and preview servers and the service
// worker read it from here (vite.config.ts).
export const APP_PATHS = /^\/(app|setup|hand|standings|round-done|hands|game-over|history|players)(\/|$)/

// The address the app shows for a load. Every load of the app starts on its
// Home, which offers "Continue game" (a reload, too): /app/* and the paths
// from before the app moved under /app (public/_redirects serves them the
// app) land on /app, keeping the query. Setup (the home screen icon's New
// game shortcut) is Home asked to start a new game, which asks first when
// one is in progress.
export function appStart(pathname: string, search: string): string {
  if (pathname === `${APP_BASE}/setup` || pathname === '/setup') {
    const query = new URLSearchParams(search)
    query.set('start', 'new')
    return `${APP_BASE}?${query}`
  }
  return `${APP_BASE}${search}`
}

// An installed app that opens the home page (one added to a home screen
// before the app moved to /app starts there) goes to the app instead; any
// other public page, such as Privacy from the app's dialog, stays.
export function landingRedirect(pathname: string, search: string, standalone: boolean): string | null {
  return standalone && pathname === '/' ? `${APP_BASE}${search}` : null
}

// Opened from the home screen: an installed web app (iOS says so its own way).
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
