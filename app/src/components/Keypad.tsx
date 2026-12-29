import { type CardName, NUMBER_CARDS } from '../cards'
import { KEY_GROUPS, keyLabel } from '../entry'
import { COMPACT_KEY_GAP, COMPACT_KEY_HEIGHT, COMPACT_NUMBER_COLUMNS } from './CameraStrip'
import { Key, type KeyState } from './Key'

export interface KeypadProps {
  stateOf: (card: CardName) => KeyState
  // How many of each card the hand holds; one for every key on if left out.
  countOf?: (card: CardName) => number
  // The hand's Second chance covers its doubled numbers (scoring.ts): they
  // are no bust, and their keys say so.
  covered?: boolean
  onToggle: (card: CardName) => void
  // A key held down, or Backspace on it: back to off.
  onReset?: (card: CardName) => void
  // 56px keys without the camera (D7); 44px otherwise.
  big?: boolean
  // With the camera on: the strip takes the room, so the keys are small, the
  // numbers sit in two rows and the group labels are for screen readers only.
  compact?: boolean
  disabled?: boolean
  // The seven-number celebration is playing: the lit number keys run.
  celebrate?: boolean
}

const COLUMNS = { 3: 'grid-cols-3', 5: 'grid-cols-5', 6: 'grid-cols-6' }

export function Keypad({
  stateOf,
  countOf,
  covered = false,
  onToggle,
  onReset,
  big = false,
  compact = false,
  disabled = false,
  celebrate = false,
}: KeypadProps) {
  // The lit number keys, left to right, top to bottom, for the run.
  const lit = celebrate ? NUMBER_CARDS.filter((c) => stateOf(c) !== 'off') : []
  return (
    // Never wider than a phone's: on a big screen the keys keep their size
    // (about 72px at most) and the grid sits in the middle.
    <div
      className={`mx-auto flex w-full flex-col ${compact ? 'max-w-[440px] gap-2.5 short:gap-2' : big ? 'max-w-[400px] gap-3.5' : 'max-w-[400px] gap-2.5'}`}
    >
      {KEY_GROUPS.map((group) => (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend cannot sit in the flex layout the design uses
        <div key={group.label} role="group" aria-labelledby={`keys-${group.columns}`} className="flex flex-col gap-1.5">
          <div id={`keys-${group.columns}`} className={compact ? 'sr-only' : 'text-caption font-semibold text-muted'}>
            {group.label}
          </div>
          <div
            className={`grid ${compact ? '' : `gap-2 ${COLUMNS[group.columns]}`}`}
            style={
              compact
                ? {
                    gap: COMPACT_KEY_GAP,
                    gridTemplateColumns: `repeat(${group.columns === 5 ? COMPACT_NUMBER_COLUMNS : group.columns}, minmax(0, 1fr))`,
                  }
                : undefined
            }
          >
            {group.cards.map((card) => (
              <Key
                key={card}
                label={keyLabel(card)}
                state={stateOf(card)}
                count={countOf?.(card)}
                covered={covered}
                run={lit.includes(card) ? lit.indexOf(card) : undefined}
                action={group.columns === 3}
                big={big}
                height={compact ? COMPACT_KEY_HEIGHT : undefined}
                disabled={disabled}
                onToggle={() => onToggle(card)}
                onReset={onReset && (() => onReset(card))}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
