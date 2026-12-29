import { useEffect, useReducer, useState } from 'react'
import type { ModelState } from '../scan/detector'
import { fraction, type Progress, progressText, SHOW_AFTER_MS, showProgress } from '../scan/download'
import { Button } from './Button'

// In the status chip's place on the camera strip while the scanner's files
// come down (download.ts): what is happening, how far along, and that the
// keys work meanwhile. A load that is quick (everything already cached)
// never shows it: only one still downloading after SHOW_AFTER_MS.

// Whether to show the download's progress now: re-checked when the delay is
// up, and kept until the load ends once shown.
export function useShowProgress(model: ModelState): boolean {
  const loading = model.status === 'loading' ? model : null
  const since = loading?.since ?? null
  const [shown, setShown] = useState<number | null>(null)
  const [, recheck] = useReducer((n: number) => n + 1, 0)
  const show = loading !== null && showProgress(Date.now() - loading.since, loading.progress, shown === since)
  useEffect(() => {
    if (show && shown !== since) setShown(since)
  }, [show, shown, since])
  useEffect(() => {
    if (since === null || show) return
    const timer = setTimeout(recheck, Math.max(0, since + SHOW_AFTER_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [since, show])
  return show
}

const PANEL = 'flex w-[min(360px,100%)] flex-col rounded-card bg-bg'

export function ScannerProgress({ progress }: { progress: Progress | null }) {
  // The files are in; the scanner is starting on them.
  const title = progress?.done ? 'Getting the scanner ready' : 'Downloading the scanner'
  const f = progress && fraction(progress)
  const amount = progress ? progressText(progress) : ''
  return (
    <div className={`${PANEL} gap-1.5 px-2.5 pt-2 pb-2.5`}>
      <div className="flex h-5 items-center justify-between gap-3 text-caption font-semibold">
        <span>{title}</span>
        <span className="font-display text-muted">{amount}</span>
      </div>
      <div
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={f === null ? undefined : Math.floor(f * 100)}
        aria-valuetext={amount || undefined}
        className="h-1 overflow-hidden rounded-[2px] bg-track"
      >
        {/* No total (a compressed file of no known size): the track alone,
            the megabytes counting up beside it. */}
        <div
          className="h-full bg-text transition-[width] duration-150 ease-out"
          style={{ width: `${f ? Math.floor(f * 100) : 0}%` }}
        />
      </div>
      <p className="m-0 text-caption leading-[1.45] text-muted">First time only. Tap the cards meanwhile.</p>
    </div>
  )
}

// The files did not come down (no connection, or it dropped): said plainly,
// with a way to try again. The keys work as ever.
export function ScannerOffline({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={`${PANEL} pointer-events-auto gap-2 p-3`}>
      <div className="flex flex-col gap-0.5">
        <div className="text-secondary font-semibold">The scanner did not download</div>
        <p className="m-0 text-caption leading-[1.45] text-muted">
          Check the connection and try again. Tapping the cards still works.
        </p>
      </div>
      <Button size="sm" className="self-start" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}
