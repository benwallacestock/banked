import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'

// A polite live region for lock, save and bust (the spec's accessibility rules).
const AnnounceContext = createContext<(message: string) => void>(() => {})

export function Announcer({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  // A repeat of the same words is still read: the text changes in between.
  const announce = useCallback((text: string) => {
    setMessage('')
    requestAnimationFrame(() => setMessage(text))
  }, [])
  return (
    <AnnounceContext value={announce}>
      {children}
      <div aria-live="polite" role="status" className="sr-only">
        {message}
      </div>
    </AnnounceContext>
  )
}

export function useAnnounce(): (message: string) => void {
  return useContext(AnnounceContext)
}
