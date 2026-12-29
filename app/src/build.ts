// Which build this page is: set by vite.config.ts when it is built. The phone
// test server builds in the 'phone' mode (scripts/serve-phone.mjs).

export interface BuildStamp {
  // When it was built (ISO), and the commit it was built from, with
  // "-dirty" when app/ had changes not yet committed.
  time: string
  commit: string
  mode: string
}

declare const __BANKED_BUILD__: BuildStamp

export const BUILD: BuildStamp = __BANKED_BUILD__

// Short enough for a header: "14 Dec 17:27 · ffe97d5".
export function describeBuild(build: BuildStamp, timeZone?: string): string {
  const at = new Date(build.time)
  if (Number.isNaN(at.getTime())) return build.commit
  const day = at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone })
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone })
  return `${day} ${time} · ${build.commit}`
}
