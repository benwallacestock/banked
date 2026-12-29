import { IconButton } from './IconButton'
import { ArrowLeft } from './icons'

// The way back at the top left of a screen, as app bars draw it: a plain
// 24px arrow in a 48px target, pulled left so the arrow lines up with the
// screen's 20px margin. Named for where it goes.
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconButton plain size={48} aria-label={label} onClick={onClick} className="-ml-3">
      <ArrowLeft />
    </IconButton>
  )
}
