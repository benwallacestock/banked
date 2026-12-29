// Rolling timings of the scan loop, for the debug panel and the captures:
// how long each stage takes, how many frames a second reach the model, and
// how often the page's own drawing stalls.

export type Stage =
  // Main thread: taking the frame from the camera for the worker.
  | 'read'
  // Worker: turning, scaling and packing the frame into the model's input.
  | 'preprocess'
  // Worker: the model.
  | 'inference'
  // Worker and main thread: decoding boxes, then the hand, ticks and lock.
  | 'postprocess'
  // From taking the frame to its result shown.
  | 'cycle'
  // A capture's JPEG, off the scan loop.
  | 'encode'
  // Time between drawn frames on the main thread; long ones are visible stalls.
  | 'paint'

export interface StageSummary {
  median: number
  p90: number
  max: number
  count: number
}

export interface PerfSummary {
  fps: number
  stages: Partial<Record<Stage, StageSummary>>
  // Drawn frames that took longer than 50 ms in the window: stutter.
  longPaints: number
}

const WINDOW_MS = 5000

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!
}

const round1 = (v: number) => Math.round(v * 10) / 10

export class Perf {
  private samples: { stage: Stage; ms: number; at: number }[] = []
  private results: number[] = []

  constructor(private now: () => number = () => performance.now()) {}

  record(stage: Stage, ms: number) {
    const at = this.now()
    this.samples.push({ stage, ms, at })
    this.trim(at)
  }

  // Forgets every timing: the phone build's switches (useScanner.ts) start
  // a new model, whose times should not mix with the last one's.
  clear() {
    this.samples = []
    this.results = []
  }

  // One frame's result reached the page.
  result() {
    const at = this.now()
    this.results.push(at)
    this.trim(at)
  }

  summary(): PerfSummary {
    const at = this.now()
    this.trim(at)
    const stages: PerfSummary['stages'] = {}
    const by = new Map<Stage, number[]>()
    for (const s of this.samples) by.set(s.stage, [...(by.get(s.stage) ?? []), s.ms])
    for (const [stage, values] of by) {
      const sorted = [...values].sort((a, b) => a - b)
      stages[stage] = {
        median: round1(quantile(sorted, 0.5)),
        p90: round1(quantile(sorted, 0.9)),
        max: round1(sorted.at(-1)!),
        count: sorted.length,
      }
    }
    const span = this.results.length > 1 ? this.results.at(-1)! - this.results[0]! : 0
    return {
      fps: span > 0 ? round1(((this.results.length - 1) * 1000) / span) : 0,
      stages,
      longPaints: (by.get('paint') ?? []).filter((ms) => ms > 50).length,
    }
  }

  private trim(at: number) {
    const from = at - WINDOW_MS
    while (this.samples.length > 0 && this.samples[0]!.at < from) this.samples.shift()
    while (this.results.length > 0 && this.results[0]! < from) this.results.shift()
  }
}
