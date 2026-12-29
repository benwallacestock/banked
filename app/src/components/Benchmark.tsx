import { Dialog } from '@base-ui/react/dialog'
import { useEffect, useRef, useState } from 'react'
import { useWakeLock } from '../app/wakeLock'
import {
  type BenchResult,
  benchmarkPlan,
  browserDeps,
  Cancelled,
  type ConfigResult,
  LIVE_MS,
  type LiveSection,
  type Progress,
  runBenchmark,
  sendResult,
} from '../scan/benchmark'
import { Button } from './Button'

type View =
  | { kind: 'running'; progress: Progress }
  | { kind: 'done'; result: BenchResult; sent: { file: string } | { error: string } }
  | { kind: 'failed'; error: string }
  | { kind: 'cancelled' }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

// Phone build only: the test options' Run benchmark (src/scan/benchmark.ts),
// in the options' own panel. It starts as it opens: the progress, a Cancel,
// and at the end a short table and whether the laptop has the result. The
// screen is kept on while it runs, and the panel cannot be closed until it
// is done.
export function BenchmarkPanel({
  liveTest,
  onRunning,
}: {
  liveTest: (ms: number, signal: AbortSignal) => Promise<LiveSection>
  onRunning: (running: boolean) => void
}) {
  const [view, setView] = useState<View>({
    kind: 'running',
    progress: { step: 0, total: benchmarkPlan().length, name: 'Fetching the frames from the laptop', fraction: 0 },
  })
  const abort = useRef<AbortController | null>(null)
  const running = view.kind === 'running'
  useWakeLock(running)
  useEffect(() => onRunning(running), [running, onRunning])

  useEffect(() => {
    const controller = new AbortController()
    abort.current = controller
    void (async () => {
      try {
        const result = await runBenchmark(
          browserDeps((signal) => liveTest(LIVE_MS, signal)),
          { signal: controller.signal, onProgress: (progress) => setView({ kind: 'running', progress }) },
        )
        const sent = await sendResult(result).then(
          (file) => ({ file }),
          (e: unknown) => ({ error: message(e) }),
        )
        setView({ kind: 'done', result, sent })
      } catch (e) {
        setView(e instanceof Cancelled ? { kind: 'cancelled' } : { kind: 'failed', error: message(e) })
      }
    })()
    return () => controller.abort()
  }, [liveTest])

  if (view.kind === 'running') {
    const { step, total, name, fraction } = view.progress
    return (
      <>
        <Dialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">Benchmark</Dialog.Title>
        <p className="m-0 text-body">{step > 0 ? `${step} of ${total}: ${name}…` : `${name}…`}</p>
        <div
          role="progressbar"
          aria-label="Benchmark"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          className="h-2 overflow-hidden rounded-full bg-track"
        >
          <div className="h-full bg-ok transition-[width] duration-300" style={{ width: `${fraction * 100}%` }} />
        </div>
        <p className="m-0 text-caption leading-[1.45] text-muted">
          About 2 to 3 minutes. Put the phone down and leave this page open: a step the page is hidden for is not
          counted.
        </p>
        <Button onClick={() => abort.current?.abort()}>Cancel</Button>
      </>
    )
  }

  return (
    <>
      <Dialog.Title className="m-0 font-display text-panel-title leading-[1.2] font-semibold">
        {view.kind === 'done'
          ? 'Benchmark done'
          : view.kind === 'cancelled'
            ? 'Benchmark cancelled'
            : 'Benchmark failed'}
      </Dialog.Title>
      {view.kind === 'done' && 'file' in view.sent && (
        <p className="m-0 text-body text-ok">Sent to the laptop: {view.sent.file.split(/[/\\]/).pop()}</p>
      )}
      {view.kind === 'done' && 'error' in view.sent && (
        <p className="m-0 text-body text-danger">Not sent to the laptop: {view.sent.error}</p>
      )}
      {view.kind === 'failed' && <p className="m-0 text-body text-danger">{view.error}</p>}
      {view.kind === 'cancelled' && <p className="m-0 text-body text-muted">Cancelled: nothing was sent.</p>}
      {view.kind === 'done' && <Summary result={view.result} />}
      <Dialog.Close render={<Button />}>Done</Dialog.Close>
    </>
  )
}

function cell(c: ConfigResult): string {
  if (c.status === 'ok') return `${Math.round(c.inference!.median)} ms`
  return { invalid: 'Hidden', unavailable: 'Not there', failed: 'Failed' }[c.status]
}

function Summary({ result }: { result: BenchResult }) {
  const { drift, live } = result
  const first = result.configs[0]
  return (
    <>
      <table className="w-full border-collapse text-secondary tabular-nums">
        <thead>
          <tr className="text-muted">
            <th className="py-1 text-left font-normal">Model</th>
            <th className="py-1 text-right font-normal">Threads</th>
            <th className="py-1 text-right font-normal">Median</th>
            <th className="py-1 text-right font-normal">Right</th>
          </tr>
        </thead>
        <tbody>
          {result.configs.map((c) => (
            <tr key={c.step} className="border-t border-border">
              <td className="py-1">{c.repeat ? `${c.label} again` : c.label}</td>
              <td className="py-1 text-right">{c.load?.threads ?? c.threadsAsked}</td>
              <td className={`py-1 text-right ${c.status === 'ok' ? '' : 'text-muted'}`}>{cell(c)}</td>
              <td className="py-1 text-right">{c.framesTotal ? `${c.framesRight}/${c.framesTotal}` : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {drift && first && (
        <p className="m-0 text-caption leading-[1.45] text-muted">
          {first.label} at {first.threadsAsked} threads again at the end: {Math.round(drift.again)} ms against{' '}
          {Math.round(drift.first)} at the start ({drift.ratio >= 1 ? '+' : ''}
          {Math.round((drift.ratio - 1) * 100)}%).
        </p>
      )}
      <p className="m-0 text-caption leading-[1.45] text-muted">
        {live.status === 'skipped'
          ? `Live camera skipped: ${live.reason}.`
          : `Live camera${live.status === 'invalid' ? ' (page hidden, not counted)' : ''}: ${live.readsPerSecond} reads a second, ${Math.round(live.inference?.median ?? 0)} ms model, ${Math.round((live.read?.median ?? 0) * 10) / 10} ms taking the frame.`}
      </p>
    </>
  )
}
