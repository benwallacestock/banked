import { Dialog } from '@base-ui/react/dialog'
import { type ReactNode, useState } from 'react'
import { deviceStorage } from '../app/GameContext'
import { BUILD } from '../build'
import type { LiveSection } from '../scan/benchmark'
import { fresh, type Remembered, readRemembered } from '../scan/modelChoice'
import {
  currentPhoneOptions,
  EXPOSURES,
  MODELS,
  type PhoneOptions as Options,
  SLOW,
  THREADS,
} from '../scan/phoneOptions'
import { BenchmarkPanel } from './Benchmark'
import { Button } from './Button'

type Choose = <K extends keyof Options>(name: K, value: Options[K]) => void

// Phone build only: the captures badge on the scan strip, which opens the
// experiments of src/scan/phoneOptions.ts to switch by tapping, for testing
// at the table without typing an address, and Measure again, which makes the
// device forget the model its speed chose (src/scan/modelChoice.ts) and time
// the big one afresh. The scanner puts a choice in force (useScanner.ts's
// choose and measureAgain). Run benchmark, at the top, needs nothing set: it
// times every model and sends the result to the laptop (Benchmark.tsx),
// leaving these options as they were.
export function PhoneOptions({
  children,
  onChoose,
  onMeasure,
  liveTest,
}: {
  children: ReactNode
  onChoose: Choose
  onMeasure: () => void
  liveTest: (ms: number, signal: AbortSignal) => Promise<LiveSection>
}) {
  const [open, setOpen] = useState(false)
  const [benchmark, setBenchmark] = useState(false)
  const [running, setRunning] = useState(false)
  const [options, setOptions] = useState(currentPhoneOptions)
  const [remembered, setRemembered] = useState(() => readRemembered(deviceStorage()))
  const choose: Choose = (name, value) => {
    setOptions((o) => ({ ...o, [name]: value }))
    onChoose(name, value)
  }
  const models = options.model && !MODELS.includes(options.model as never) ? [...MODELS, options.model] : MODELS
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        // A running benchmark is cancelled from its own panel, never closed under it.
        if (running) return
        setOpen(next)
        if (!next) setBenchmark(false)
      }}
    >
      {/* The badge where it always was; the button round it is 44px tall. */}
      <Dialog.Trigger
        onClick={() => setRemembered(readRemembered(deviceStorage()))}
        className="absolute top-1 right-1 flex min-h-11 items-center border-0 bg-transparent p-2"
      >
        <span className="flex h-7 items-center rounded-card bg-bg px-2.5 text-caption font-semibold text-muted">
          {children}
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-20 bg-bg/80" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-20 flex max-h-[calc(100dvh-32px)] w-[min(360px,calc(100vw-40px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-lg border border-border bg-surface p-4 text-text">
          {benchmark ? (
            <BenchmarkPanel liveTest={liveTest} onRunning={setRunning} />
          ) : (
            <>
              <Dialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
                Test options
              </Dialog.Title>
              <div className="flex flex-col gap-1.5">
                <Button variant="primary" onClick={() => setBenchmark(true)}>
                  Run benchmark
                </Button>
                <p className="m-0 text-caption leading-[1.45] text-muted">
                  Times every model at 1, 2 and 4 threads on the laptop’s frames, then the camera, and sends the result
                  to the laptop. About 2 to 3 minutes; nothing to set.
                </p>
              </div>
              <Choice
                label="Threads"
                values={THREADS}
                current={options.threads}
                name={(v) => (v === null ? 'Default' : String(v))}
                onPick={(v) => choose('threads', v)}
              />
              <Choice
                label="Exposure"
                values={EXPOSURES}
                current={options.exposure}
                name={(v) => v[0]!.toUpperCase() + v.slice(1)}
                onPick={(v) => choose('exposure', v)}
              />
              <Choice
                label="Model"
                values={models}
                current={options.model}
                name={(v) => (v === null ? 'Auto' : v === 'big' ? 'Big' : v === 'small' ? 'Small' : v)}
                onPick={(v) => choose('model', v)}
              />
              <Choice
                label="Slow phone"
                values={SLOW}
                current={options.slow as (typeof SLOW)[number]}
                name={(v) => (v === 1 ? 'Off' : `${v}×`)}
                onPick={(v) => choose('slow', v)}
              />
              <div className="flex items-center gap-3">
                <p className="m-0 grow text-caption leading-[1.45] text-muted">{rememberedText(remembered)}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => {
                    onMeasure()
                    setRemembered(null)
                  }}
                >
                  Measure again
                </Button>
              </div>
              <p className="m-0 text-caption leading-[1.45] text-muted">
                Threads, model and slow phone load the model again; exposure restarts the camera. Kept until the tab is
                closed.
              </p>
              <Dialog.Close render={<Button />}>Done</Dialog.Close>
            </>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// What the device remembers of its timing, for Auto.
function rememberedText(remembered: Remembered | null): string {
  if (!remembered) return 'Auto remembers nothing: it times the big model.'
  const day = new Date(remembered.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const stale = fresh(remembered, Date.now(), BUILD.commit) ? '' : ' Out of date: it times again.'
  return `Auto remembers ${remembered.model}: big took ${remembered.ms} ms a read, ${day}.${stale}`
}

function Choice<T>({
  label,
  values,
  current,
  name,
  onPick,
}: {
  label: string
  values: readonly T[]
  current: T
  name: (value: T) => string
  onPick: (value: T) => void
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
      <legend className="mb-1.5 p-0 text-secondary text-muted">{label}</legend>
      <div className="flex gap-2">
        {values.map((v) => (
          <Button
            key={name(v)}
            size="sm"
            variant={v === current ? 'primary' : 'secondary'}
            aria-pressed={v === current}
            className="min-w-0 flex-auto truncate px-2"
            onClick={() => v !== current && onPick(v)}
          >
            {name(v)}
          </Button>
        ))}
      </div>
    </fieldset>
  )
}
