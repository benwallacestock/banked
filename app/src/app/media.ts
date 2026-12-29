import { useSyncExternalStore } from 'react'

// Whether a media query matches now, following it as the window changes
// (a phone turned, a window resized). False where there is no matchMedia.
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = globalThis.matchMedia?.(query)
      list?.addEventListener('change', listener)
      return () => list?.removeEventListener('change', listener)
    },
    () => globalThis.matchMedia?.(query).matches ?? false,
    () => false,
  )
}

// The breakpoints in src/index.css.
export const WIDE = '(min-width: 900px)'
export const SHORT = '(max-height: 480px) and (orientation: landscape)'
