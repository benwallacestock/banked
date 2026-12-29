import { useSyncExternalStore } from 'react'

// Whether any dialog is open over the page (the app's dialogs render with
// role dialog or alertdialog, in a portal under body): the scan reads
// nothing beneath one.
const SELECTOR = '[role="dialog"], [role="alertdialog"]'

function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener)
  observer.observe(document.body, { childList: true, subtree: true })
  return () => observer.disconnect()
}

const open = () => document.querySelector(SELECTOR) !== null

export function useDialogOpen(): boolean {
  return useSyncExternalStore(subscribe, open, () => false)
}
