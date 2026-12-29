import { Toggle } from '@base-ui/react/toggle'
import { useRef } from 'react'

// What a key shows. 'unsure' is a card the scan holds but doubts: it counts,
// drawn with a dashed warn border.
export type KeyState = 'off' | 'on' | 'unsure'

// Press and hold this long to put a key back to off.
export const HOLD_MS = 500

export interface KeyProps {
  label: string
  state: KeyState
  // How many of the card the hand holds: a small count mark from two up.
  count?: number
  // A second copy of this number is covered by the hand's Second chance.
  covered?: boolean
  // The seven-number celebration: this key's place in the run, from 0.
  run?: number
  // Action cards score nothing: their labels are words, set smaller.
  action?: boolean
  // 56px keys (48px action keys) when the camera strip is hidden, 44px with it.
  big?: boolean
  // The compact keypad's height in px, with the camera on.
  height?: number
  disabled?: boolean
  onToggle: () => void
  // Back to off: a long press, or Backspace or Delete on the focused key.
  onReset?: () => void
}

// One look for every key, number, bonus or action card alike.
const STATES = {
  off: 'border border-border bg-surface text-text enabled:hover:border-border-dashed',
  on: 'border border-text bg-text text-bg enabled:hover:bg-soft',
  unsure: 'border-2 border-dashed border-warn bg-surface text-warn',
}

const WORDS = ['', 'one', 'two', 'three']

export function Key({
  label,
  state,
  count = state === 'off' ? 0 : 1,
  covered = false,
  run,
  action = false,
  big = false,
  height: px,
  disabled = false,
  onToggle,
  onReset,
}: KeyProps) {
  const height = px ? '' : big ? (action ? 'h-12' : 'h-14') : 'h-11'
  const look = STATES[state]
  const type = action ? 'font-sans text-caption font-medium' : 'font-display text-name font-semibold'
  // A long press resets the key; the tap its release would make is dropped.
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const cancel = () => window.clearTimeout(timer.current)
  // Two of a number is a bust, or covered by a Second chance; the name says so.
  const doubled = !action && label !== '×2' ? (covered ? ', covered by Second chance' : ', bust') : ''
  const spoken = count >= 2 ? `${label}, ${WORDS[count] ?? count}${doubled}` : undefined
  return (
    <Toggle
      pressed={state !== 'off'}
      onPressedChange={() => {
        if (held.current) held.current = false
        else onToggle()
      }}
      onPointerDown={() => {
        held.current = false
        if (!onReset || disabled) return
        cancel()
        timer.current = window.setTimeout(() => {
          held.current = true
          onReset()
        }, HOLD_MS)
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === 'Backspace' || e.key === 'Delete') && onReset) {
          e.preventDefault()
          onReset()
        }
      }}
      disabled={disabled}
      aria-pressed={state === 'unsure' ? 'mixed' : state === 'on'}
      aria-label={spoken}
      style={{
        ...(px ? { height: px } : {}),
        ...(run !== undefined ? { animationDelay: `${run * 70}ms` } : {}),
      }}
      className={`relative ${run !== undefined ? 'seven-run' : ''} ${height} min-w-0 touch-manipulation select-none rounded-lg p-0 transition-colors duration-150 disabled:opacity-35 ${type} ${look}`}
    >
      {label}
      {count >= 2 && (
        <span aria-hidden="true" className="absolute top-0.5 right-1.5 font-display text-[11px] leading-none font-bold">
          {count}
        </span>
      )}
    </Toggle>
  )
}
