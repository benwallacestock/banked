// Runs the replay harness (harness.ts) over a night's captures for each rule
// variant tried, at the phone's rate and the scanner's 8 a second:
//   BANKED_HARNESS_CAPTURES=../data/captures/2026-12-18 \
//   BANKED_HARNESS_TRUTH=../data/labels/harness-1218.json \
//   BANKED_HARNESS_OUT=harness.txt pnpm vitest run harness.replay
// BANKED_HARNESS_RATES sets the read rates (default 13,8): a larger model
// reads more slowly on the phone (YOLOX-Tiny about 5 a second).
// BANKED_HARNESS_CAPTURES may instead be a folder of re-read copies
// (training's banked-captures redetect), to score another model's boxes.
// The truth file maps each capture id to its event, hand group, split and,
// for saved locks, the hand saved (checked by eye). Skipped without it.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CardName } from '../cards'
import type { CaptureMeta } from './capture'
import { type ReplayFrame, type ReplayHand, replayAll, type Summary, summarise } from './harness'
import type { PictureQuality } from './quality'
import { DEFAULT_RULES, type ScanRules } from './session'

const captures = process.env.BANKED_HARNESS_CAPTURES
const truthFile = process.env.BANKED_HARNESS_TRUTH
// Each capture's picture measures (quality.ts), for the picture gate:
// training's `banked-captures quality` writes them.
const pictures: Record<string, PictureQuality> = process.env.BANKED_HARNESS_QUALITY
  ? JSON.parse(readFileSync(process.env.BANKED_HARNESS_QUALITY, 'utf8'))
  : {}

interface Truth {
  event: string
  group: string
  split: string
  truth: CardName[] | null
}

function frame(meta: CaptureMeta): ReplayFrame {
  const { region } = meta
  return {
    id: meta.id,
    region: { x: 0, y: 0, w: region.w, h: region.h },
    threshold: meta.threshold,
    picture: pictures[meta.id] && {
      brightness: pictures[meta.id]!.brightness,
      sharpness: pictures[meta.id]!.sharpness,
    },
    detections: meta.detections
      .filter((d) => d.cls !== 'back')
      .map((d) => ({
        ...d,
        box: { x1: d.box.x1 - region.x, y1: d.box.y1 - region.y, x2: d.box.x2 - region.x, y2: d.box.y2 - region.y },
      })),
  }
}

// Each saved lock with its history: the frames of its hand group since the
// lock saved before it. A lock saved again in the same hand group is the same
// hand scanned again (Rescan, or Change a hand), which holds nothing back, so
// only a hand of another group is held with holdAfter.
export function buildHands(metas: readonly CaptureMeta[], truth: Record<string, Truth>): ReplayHand[] {
  const ordered = [...metas].filter((m) => truth[m.id]).sort((a, b) => a.id.localeCompare(b.id))
  const hands: ReplayHand[] = []
  let since = 0
  let previous: { cards: CardName[]; group: string } | null = null
  ordered.forEach((meta, i) => {
    const t = truth[meta.id]!
    if (meta.event !== 'lock' || !t.truth) return
    const history = ordered
      .slice(since, i)
      .filter((m) => truth[m.id]!.group === t.group)
      .map(frame)
    hands.push({
      id: meta.id,
      split: t.split === 'test' ? 'test' : 'train',
      truth: t.truth,
      previous: previous && previous.group !== t.group ? previous.cards : null,
      history,
      lock: frame(meta),
    })
    previous = { cards: t.truth, group: t.group }
    since = i + 1
  })
  return hands
}

const on = (patch: Partial<ScanRules>): ScanRules => ({ ...DEFAULT_RULES, ...patch })
// The rules as they were before the pending-card hold, the current rules, and
// the variants tried and left off (numbers in the report of 19 December: a
// copy joining took false busts on the generator's scenes from 3.05% to
// 3.56%; the edge guide held 5.5% of them, for a stray or a pile 12 times in
// 13).
export const VARIANTS: Record<string, ScanRules> = {
  'before (no pending hold)': on({ pendingHold: false }),
  'current rules': DEFAULT_RULES,
  'no picture gate': on({ pictureGate: false }),
  'part of the last hand held (before)': on({ subsetRelease: null }),
  'copy within 0.75 joins': on({ hand: { copyGap: 0.75, edgeGuide: 0 } }),
  'card near edge: move back (0.2)': on({ hand: { copyGap: 0, edgeGuide: 0.2 } }),
}

function row(name: string, s: Summary): string {
  const pct = (n: number) => `${n} (${((100 * n) / s.runs).toFixed(1)}%)`
  return `| ${name} | ${s.runs} | ${pct(s.right)} | ${pct(s.countIt)} | ${pct(s.wrong)} | ${pct(s.never)} | ${s.medianMs ?? '-'} | ${s.p90Ms ?? '-'} |`
}

describe.runIf(Boolean(captures && truthFile))('the lock rules over a night of captures', () => {
  it('replays every hand under each variant', () => {
    const truth = JSON.parse(readFileSync(truthFile!, 'utf8')) as Record<string, Truth>
    const metas = readdirSync(captures!)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(captures!, f), 'utf8')) as CaptureMeta)
    const hands = buildHands(metas, truth)
    const only = process.env.BANKED_HARNESS_VARIANTS ? process.env.BANKED_HARNESS_VARIANTS.split(',') : undefined
    const lines: string[] = []
    const seeds = Number(process.env.BANKED_HARNESS_SEEDS ?? 5)
    const rates = (process.env.BANKED_HARNESS_RATES ?? '13,8').split(',').map(Number)
    for (const rate of rates) {
      for (const split of ['train', 'test']) {
        const these = hands.filter((h) => h.split === split)
        lines.push(
          `\n${rate} reads a second, ${split} hands (${these.length}, ${seeds} runs each)\n`,
          '| rules | runs | right | right after Count it | wrong lock | never | median ms | p90 ms |',
          '|---|---|---|---|---|---|---|---|',
        )
        for (const [name, rules] of Object.entries(VARIANTS)) {
          if (only && !only.includes(name)) continue
          lines.push(row(name, summarise(replayAll(these, rules, rate, seeds))))
        }
      }
    }
    if (process.env.BANKED_HARNESS_HANDS) {
      // Each hand's outcomes under one variant (the current rules unless named) at 8 a second.
      const rules = VARIANTS[process.env.BANKED_HARNESS_HANDS] ?? DEFAULT_RULES
      for (const hand of hands) {
        const runs = replayAll([hand], rules, 8)
        lines.push(
          `${hand.id.slice(9, 15)} ${hand.split} ${runs.map((r) => `${r.outcome}${r.ms === null ? '' : ` ${Math.round(r.ms)}`}`).join(', ')} | truth ${hand.truth.join(' ')} | locked ${runs.find((r) => r.outcome === 'wrong')?.cards.join(' ') ?? '-'} | held by ${runs.find((r) => r.outcome === 'never')?.blockers.join('; ') ?? '-'}`,
        )
      }
    }
    writeFileSync(process.env.BANKED_HARNESS_OUT ?? 'harness.txt', lines.join('\n'))
    expect(hands.length).toBeGreaterThan(0)
  }, 1_800_000)
})
