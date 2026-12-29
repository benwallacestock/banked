import { useEffect, useState } from 'react'

// Asking the browser to keep the scores: without it a browser may clear
// this site's storage when the phone is short of space (and Safari after a
// week unused). Asked once a page, when the first hand is saved: by then
// there is something worth keeping. Chrome decides silently; Firefox may
// ask the player.

let asked = false

export function keepScores(): void {
  if (asked) return
  asked = true
  const storage = globalThis.navigator?.storage
  if (!storage?.persist) return
  void storage
    .persisted()
    .then((already) => already || storage.persist())
    .catch(() => {
      // Not allowed here: the scores are still saved, just not protected.
    })
}

// Whether the browser has promised to keep them: null until known, or
// where it cannot say.
export function usePersisted(): boolean | null {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  useEffect(() => {
    let live = true
    void globalThis.navigator?.storage
      ?.persisted?.()
      .then((yes) => live && setPersisted(yes))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return persisted
}

// For tests.
export function resetKeepScores() {
  asked = false
}
