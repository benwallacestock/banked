import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useAnnounce } from '../app/Announcer'
import { useGame } from '../app/GameContext'
import { useKeepScreenOn, wakeLockSupported } from '../app/wakeLock'
import { IconButton } from './IconButton'
import { ScreenOnIcon } from './icons'

// The device's 'Keep screen on' setting (app/wakeLock.ts) as Setup's options
// show it, where a new player first meets it: a row with a line saying what
// it does. Without the browser's wake lock it shows disabled.
export function KeepScreenOn({ className = '' }: { className?: string }) {
  const { storage } = useGame()
  const [on, setOn] = useKeepScreenOn(storage)
  const supported = wakeLockSupported()
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label
        className={`flex h-13 items-center gap-2.5 rounded-lg border border-border px-3.5 text-button font-semibold ${
          supported ? '' : 'text-muted'
        }`}
      >
        <input
          type="checkbox"
          checked={supported && on}
          disabled={!supported}
          onChange={(e) => setOn(e.target.checked)}
          className="m-0 size-5 accent-text"
        />
        Keep screen on
      </label>
      <p className="m-0 text-caption leading-[1.45] text-muted">
        {supported
          ? 'The phone stays awake while a game is on. It uses more battery.'
          : 'This browser cannot keep the screen on.'}
      </p>
    </div>
  )
}

// How long the words beside the button stay before they fade.
const SAID_MS = 1600
// What a tap says, on and off.
const SAID = ['Screen stays on', 'Screen can sleep'] as const
// The least room between the title and the words beside the button; with
// less (a long title, a big text size) the words go under the button.
const SAID_GAP = 16
// Beside the button the words are a line box one caption high, centred on
// the icon, which puts Inter's cap middle level with it (its ascent and
// descent sit evenly about that middle). Their ink, from the capital down
// through the y and p, centres 0.1em lower, and the eye reads that as low:
// lifted by it, the ink's middle (and the x-height's) is the icon's.
const LEVEL = '-translate-y-[calc(50%+0.1em)]'

// Whether the words fit between the title's text and the button, keeping
// SAID_GAP from the title. `words` is as wide as the longer of the two, so a
// tap on and a tap off show them in the same place.
function fitsBeside(box: HTMLElement, words: HTMLElement): boolean {
  const title = box.parentElement?.querySelector('h1')
  const text = document.createRange()
  // Without layout (the tests' DOM) there is nothing to measure.
  if (!title || !text.getBoundingClientRect) return true
  text.selectNodeContents(title)
  const end = Math.min(text.getBoundingClientRect().right, title.getBoundingClientRect().right)
  // pr-1 between the words and the button.
  return box.getBoundingClientRect().left - 4 - words.offsetWidth - end >= SAID_GAP
}

// The same setting at the right of the round's app bar: a toggle button, the
// sun while the screen is kept awake and a moon while it may sleep. A
// tap says what it now does, to a screen reader and in a few quiet words that
// fade, over the bar so nothing moves: beside the button, level with the
// icon, or, where the title leaves no room for them, in a small chip under
// the button, over the subtitle. Without the browser's wake lock it shows
// disabled, the moon.
export function KeepScreenOnButton() {
  const { storage } = useGame()
  const [on, setOn] = useKeepScreenOn(storage)
  const announce = useAnnounce()
  const supported = wakeLockSupported()
  const why = useId()
  const [said, setSaid] = useState({ text: '', showing: false, under: false })
  const box = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLSpanElement>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // Placed before the words are painted, from where the title ends now.
  useLayoutEffect(() => {
    if (!said.showing || !box.current || !words.current) return
    const under = !fitsBeside(box.current, words.current)
    setSaid((s) => (s.under === under ? s : { ...s, under }))
  }, [said.showing])

  function toggle() {
    const text = on ? SAID[1] : SAID[0]
    setOn(!on)
    announce(text)
    setSaid((s) => ({ ...s, text, showing: true }))
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaid((s) => ({ ...s, showing: false })), SAID_MS)
  }

  return (
    <div ref={box} className="relative -mr-3 shrink-0">
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute whitespace-nowrap transition-opacity duration-300 ${
          said.showing ? 'opacity-100' : 'opacity-0'
        } ${
          said.under
            ? 'top-full right-3 z-10 mt-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-caption leading-[1.45]'
            : `top-1/2 right-full ${LEVEL} pr-1 text-caption leading-none`
        }`}
      >
        <span ref={words} className="inline-grid justify-items-end font-sans text-caption text-muted">
          {SAID.map((text) => (
            <span key={text} className={`col-start-1 row-start-1 ${text === said.text ? '' : 'invisible'}`}>
              {text}
            </span>
          ))}
        </span>
      </span>
      <IconButton
        plain
        size={48}
        aria-label="Keep screen on"
        aria-pressed={supported && on}
        aria-describedby={supported ? undefined : why}
        disabled={!supported}
        onClick={toggle}
      >
        <ScreenOnIcon on={supported && on} />
      </IconButton>
      {!supported && (
        <span id={why} className="sr-only">
          This browser cannot keep the screen on.
        </span>
      )}
    </div>
  )
}
