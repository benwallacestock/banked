import { Autocomplete } from '@base-ui/react/autocomplete'
import { type Ref, useState } from 'react'

interface NameFieldProps {
  label: string
  value: string
  // The remembered names to offer for this seat, already matched to it.
  matches: string[]
  onChange: (name: string) => void
  // A remembered name was picked from the list.
  onChoose: (name: string) => void
  inputRef?: Ref<HTMLInputElement>
  highlighted?: boolean
}

// A seat's name: a text input that offers remembered names as you type (an
// accessible combobox). The list opens on focus, sits under the input (or
// above it when the keyboard leaves no room), and a free-typed name works as
// any other.
export function NameField({ label, value, matches, onChange, onChoose, inputRef, highlighted }: NameFieldProps) {
  const [open, setOpen] = useState(false)
  return (
    <Autocomplete.Root
      items={matches}
      filter={null}
      value={value}
      open={open && matches.length > 0}
      onOpenChange={setOpen}
      onValueChange={(next, details) => {
        // Escape closes the list; it never clears a name typed in.
        if (details.reason === 'escape-key') return
        if (details.reason === 'item-press') {
          setOpen(false)
          onChoose(next)
        } else onChange(next)
      }}
    >
      <Autocomplete.Input
        ref={inputRef}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="next"
        onFocus={(e) => {
          setOpen(true)
          // Room under the input for the list, above the on-screen keyboard.
          const input = e.currentTarget
          setTimeout(() => input.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 250)
        }}
        className={`h-11 w-full min-w-0 rounded-lg border bg-surface px-3.5 font-sans text-body font-medium text-text placeholder:text-muted ${highlighted ? 'border-text' : 'border-border'}`}
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner sideOffset={4} className="z-50 w-(--anchor-width) outline-none">
          <Autocomplete.Popup className="max-h-(--available-height) overflow-y-auto rounded-lg border border-border bg-surface py-1 shadow-none">
            <Autocomplete.List>
              {(name: string) => (
                <Autocomplete.Item
                  key={name}
                  value={name}
                  className="flex h-11 cursor-default items-center px-3.5 font-sans text-body text-text outline-none data-highlighted:bg-track"
                >
                  {name}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  )
}
