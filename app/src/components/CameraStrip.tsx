import type { ReactNode, Ref } from 'react'
import { Button } from './Button'

// The strip's least height on the entry screen. With the camera on it takes
// all the height the header, the compact keypad and the bottom bar leave
// (an experiment: about 440px on a 390×844 screen). The region sent to the
// model has the strip's shape, so tune these after testing the detector.
export const STRIP_HEIGHT = 220
// The keypad with the camera on: smaller keys, numbers in two rows.
export const COMPACT_KEY_HEIGHT = 36
export const COMPACT_KEY_GAP = 6
export const COMPACT_NUMBER_COLUMNS = 7

export interface CameraStripProps {
  stripRef?: Ref<HTMLDivElement>
  // Kept mounted but out of view while a problem shows in its place.
  hidden?: boolean
  // The video and what is drawn over it; the strip shows camera-bg until the
  // video starts.
  children?: ReactNode
}

export function CameraStrip({ stripRef, hidden = false, children }: CameraStripProps) {
  return (
    // STRIP_HEIGHT at least; on a phone held sideways it shares the row with
    // the keypad and may be lower.
    <div
      ref={stripRef}
      className={`relative min-h-[220px] w-full grow overflow-hidden bg-camera-bg short:min-h-0 short:w-auto short:min-w-0 short:basis-0 ${hidden ? 'hidden' : ''}`}
    >
      {children}
    </div>
  )
}

export type CameraProblem = 'blocked' | 'none' | 'insecure' | 'error'

const PROBLEMS: Record<CameraProblem, { title: string; body: string }> = {
  blocked: {
    title: 'Camera is blocked',
    body: 'Allow camera access for this site in your browser settings, or carry on by tapping the cards below.',
  },
  none: {
    title: 'No camera found',
    body: 'This browser has no camera it can use. Carry on by tapping the cards below.',
  },
  insecure: {
    title: 'Camera needs a secure page',
    body: 'Open the app over https to scan, or carry on by tapping the cards below.',
  },
  error: {
    title: 'The camera did not start',
    body: 'Try again, or carry on by tapping the cards below.',
  },
}

export interface CameraBlockedProps {
  problem: CameraProblem
  onRetry: () => void
  onTapOnly: () => void
}

// D10: in place of the strip when the camera cannot be used.
export function CameraBlocked({ problem, onRetry, onTapOnly }: CameraBlockedProps) {
  const { title, body } = PROBLEMS[problem]
  return (
    <section
      className="flex min-h-[220px] w-full grow flex-col justify-center gap-3 bg-surface p-5 short:min-h-0 short:w-auto short:min-w-0 short:basis-0"
      aria-label="Camera"
    >
      <div className="flex flex-col gap-1">
        <div className="text-name font-semibold">{title}</div>
        <div className="text-secondary leading-[1.45] text-muted">{body}</div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" className="flex-1" onClick={onRetry}>
          Try again
        </Button>
        <Button size="sm" className="flex-1" onClick={onTapOnly}>
          Use tap only
        </Button>
      </div>
    </section>
  )
}
