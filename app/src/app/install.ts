import { useSyncExternalStore } from 'react'
import { isStandalone } from '../boot'

// Installing the app. The browser's install offer (beforeinstallprompt) is
// kept from page load: src/main.tsx imports this before anything is drawn,
// so the event is never missed. Where the browser has no such offer,
// `installHelp` says what that browser can do instead.

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface InstallState {
  // The browser's offer, while it has one (each can be shown only once).
  offer: InstallPromptEvent | null
  // Installed on this device: opened from the home screen, just installed,
  // or (Chrome on Android) listed by getInstalledRelatedApps.
  installed: boolean
}

// As at page load, and as a prerendered page was drawn: hydration starts
// from this, then shows the real state.
const INITIAL: InstallState = { offer: null, installed: false }
let state = INITIAL
const listeners = new Set<() => void>()

function set(next: Partial<InstallState>) {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

export function listenForInstall(target: Window) {
  target.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    set({ offer: event as InstallPromptEvent })
  })
  target.addEventListener('appinstalled', () => set({ offer: null, installed: true }))
  if (isStandalone()) set({ installed: true })
  const nav = target.navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<unknown[]>
  }
  void nav
    .getInstalledRelatedApps?.()
    .then((apps) => apps.length > 0 && set({ installed: true }))
    .catch(() => {
      // Not allowed here: nothing to learn.
    })
}

if (typeof window !== 'undefined') listenForInstall(window)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  )
}

// Shows the browser's own install sheet. 'unavailable' when it has none (or
// has used it): then show `installHelp`.
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const offer = state.offer
  if (!offer) return 'unavailable'
  set({ offer: null })
  await offer.prompt()
  const { outcome } = await offer.userChoice
  if (outcome === 'accepted') set({ installed: true })
  return outcome
}

// For tests: as at page load.
export function resetInstall() {
  state = INITIAL
  for (const listener of listeners) listener()
}

export interface InstallHelp {
  title: string
  // Three short steps at most, in the browser's own words.
  steps: string[]
  // The address to open elsewhere, when this browser cannot install.
  address?: boolean
}

// What this browser can do without an install offer, from its user agent
// (maxTouchPoints tells an iPad, which says it is a Mac).
export function installHelp(ua: string, maxTouchPoints = 0): InstallHelp {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
  const android = /Android/.test(ua)
  if (ios) {
    const other = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)
    if (other)
      return {
        title: 'Add to your home screen',
        steps: [
          'Tap Share, in the address bar or the menu.',
          'Tap Add to Home Screen.',
          'If it is not there, open this page in Safari and add it from there.',
        ],
      }
    return {
      title: 'Add to your home screen',
      steps: ['Tap Share at the bottom of Safari.', 'Scroll down and tap Add to Home Screen.', 'Tap Add.'],
    }
  }
  if (android && /Firefox\//.test(ua))
    return {
      title: 'Add to your home screen',
      steps: ['Tap the menu (⋮).', 'Tap Add app to Home screen (or Install).', 'Tap Add.'],
    }
  if (android && /SamsungBrowser/.test(ua))
    return {
      title: 'Add to your home screen',
      steps: ['Tap the menu (≡).', 'Tap Add page to, then Home screen.'],
    }
  if (android)
    return {
      title: 'Add to your home screen',
      steps: ['Tap the menu (⋮).', 'Tap Add to Home screen or Install app.', 'Tap Install.'],
    }
  if (/Firefox\//.test(ua))
    return {
      title: 'Install it on your phone',
      steps: ['Firefox on a computer cannot install web apps.', 'Open this address on your phone and add it there.'],
      address: true,
    }
  if (/Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua))
    return {
      title: 'Add to your Dock',
      steps: ['In the menu bar, choose File, then Add to Dock.', 'Click Add.'],
    }
  if (/Edg\//.test(ua))
    return {
      title: 'Install the app',
      steps: ['Open the menu (…).', 'Choose Apps, then Install this site as an app.'],
    }
  return {
    title: 'Install the app',
    steps: [
      'Click the install icon at the right of the address bar,',
      'or open the menu (⋮) and choose Cast, save, and share, then Install page as app.',
    ],
  }
}
