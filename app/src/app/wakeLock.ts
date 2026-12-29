// Keeping the screen on during a game (the Screen Wake Lock API). Phones
// dim and sleep after a minute or so without a touch, which in a game is
// mid-hand; until now the app held no wake lock at all.
//
// The setting belongs to the device (KEEP_SCREEN_ON_KEY, on unless turned
// off). While it is on, every screen of a game in play holds the lock (the
// round, the entry screen in either mode, round done, changing a hand);
// Home, Game over and every other screen release it. The browser releases
// a wake lock whenever the page is hidden, so it is asked for again each
// time the page comes back. Browsers without the API (older iOS Safari)
// show the setting disabled and hold nothing; no video-loop workaround.

import { useEffect, useSyncExternalStore } from 'react'

export const KEEP_SCREEN_ON_KEY = 'banked:keep-screen-on'

export function wakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator && !!navigator.wakeLock
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function read(storage: Storage | undefined): boolean {
  try {
    return storage?.getItem(KEEP_SCREEN_ON_KEY) !== 'off'
  } catch {
    return true
  }
}

// The setting, and a way to change it, shared by every screen that shows it.
export function useKeepScreenOn(storage: Storage | undefined): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribe,
    () => read(storage),
    () => true,
  )
  const set = (next: boolean) => {
    try {
      if (next) storage?.removeItem(KEEP_SCREEN_ON_KEY)
      else storage?.setItem(KEEP_SCREEN_ON_KEY, 'off')
    } catch {
      // Storage refused (a private window): the choice lasts this visit.
    }
    for (const listener of listeners) listener()
  }
  return [on, set]
}

// Holds a screen wake lock while `enabled`, asking again each time the page
// comes back into view, and releases it when no longer enabled.
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !wakeLockSupported()) return
    let sentinel: WakeLockSentinel | null = null
    let asking = false
    let done = false
    const acquire = async () => {
      if (done || asking || sentinel || document.visibilityState !== 'visible') return
      asking = true
      try {
        const lock = await navigator.wakeLock.request('screen')
        if (done) {
          void lock.release()
          return
        }
        sentinel = lock
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null
        })
      } catch {
        // Refused (battery saver, or the page hidden meanwhile): asked again on return.
      } finally {
        asking = false
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire()
    }
    void acquire()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', onVisibility)
      const lock = sentinel
      sentinel = null
      void lock?.release()
    }
  }, [enabled])
}
