// Prints a benchmark result (the test options' Run benchmark, written by the
// phone server to data/benchmarks/<id>.json) as tables: the phone, each
// configuration's times and hands right, the heat drift, the live camera,
// and how the phone's reads compare with the laptop's reads of the same
// frames (from the frames folder's manifest.json, when it is there).
//
//   node scripts/benchmark-table.mjs [result.json | folder] [--frames <folder>]
//
// With no file, the newest result in BANKED_BENCHMARKS (default:
// data/benchmarks/ at the top of the checkout); the frames folder defaults to
// BANKED_BENCHMARK_FRAMES (default: data/benchmark-frames/).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function table(header, rows) {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)))
  const line = (cells) =>
    cells.map((c, i) => (i === 0 ? String(c).padEnd(widths[i]) : String(c).padStart(widths[i]))).join('  ')
  return [line(header), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n')
}

// Whole milliseconds, or tenths under 10.
const ms = (v) => (v === null || v === undefined ? '-' : String(v < 10 ? Math.round(v * 10) / 10 : Math.round(v)))
const spread = (s) => (s ? `${ms(s.median)} (${ms(s.p10)}–${ms(s.p90)})` : '-')

// The best box of each class, as the laptop's reads keep them.
function bestPerClass(detections) {
  const best = new Map()
  for (const d of detections) if (!best.has(d.cls) || best.get(d.cls).score < d.score) best.set(d.cls, d)
  return best
}

const handAt = (detections, threshold) =>
  [...new Set(detections.filter((d) => d.score >= threshold && d.cls !== 'back').map((d) => d.cls))].sort().join(' ')

// Per configuration: frames whose hand differs from the laptop's, and the
// largest score difference on a class either side read at 0.3 or more.
export function compareWithLaptop(config, manifest) {
  const laptop = manifest?.laptop?.[config.model]
  if (!laptop || !config.frames) return null
  let differ = 0
  let worst = { diff: 0, frame: null, cls: null }
  const differing = []
  for (const frame of config.frames) {
    const theirs = laptop.reads[frame.name]
    if (!theirs) continue
    const threshold = config.load?.threshold ?? laptop.threshold ?? 0.5
    if (handAt(frame.detections, threshold) !== handAt(theirs, threshold)) {
      differ += 1
      differing.push(frame.name)
    }
    const mine = bestPerClass(frame.detections)
    const other = bestPerClass(theirs)
    for (const cls of new Set([...mine.keys(), ...other.keys()])) {
      const a = mine.get(cls)?.score ?? 0
      const b = other.get(cls)?.score ?? 0
      if (Math.max(a, b) < 0.3) continue
      const diff = Math.abs(a - b)
      if (diff > worst.diff) worst = { diff, frame: frame.name, cls }
    }
  }
  return { differ, differing, worst }
}

export function formatResult(result, manifest = null) {
  const d = result.device ?? {}
  const battery = (b) => (b ? `${Math.round(b.level * 100)}%${b.charging ? ' charging' : ''}` : '-')
  const out = [
    `Benchmark ${result.id}: ${result.startedAt} to ${result.endedAt} (${Math.round(result.durationMs / 1000)} s)`,
    `Build ${result.build?.commit} (${result.build?.mode}, ${result.build?.time})`,
    `Phone: ${d.userAgent}`,
    `  ${d.hardwareConcurrency ?? '?'} cores, ${d.deviceMemory ?? '?'} GB, cross-origin isolated ${d.crossOriginIsolated}, ` +
      `screen ${d.screen?.width}×${d.screen?.height} @${d.screen?.devicePixelRatio}`,
    `  battery ${battery(result.battery?.start)} at the start, ${battery(result.battery?.end)} at the end`,
    `Frames: ${result.frames?.count} at ${result.frames?.sizes?.join(', ')} (built ${result.frames?.builtAt}); ` +
      `${result.plan?.warmupReads} warm-up reads, then passes for at least ${result.plan?.minTimedMs} ms (at most ${result.plan?.maxPasses})`,
    '',
    'Times in ms: median (p10–p90)',
    table(
      [
        'model',
        'threads',
        'status',
        'load (session)',
        'inference',
        'prepare',
        'decode',
        'round trip',
        'reads',
        'right',
      ],
      result.configs.map((c) => [
        `${c.label}${c.repeat ? ' again' : ''}`,
        c.load
          ? c.load.threads === c.threadsAsked
            ? c.load.threads
            : `${c.threadsAsked}→${c.load.threads}`
          : c.threadsAsked,
        c.status,
        c.load ? `${ms(c.load.ms)} (${ms(c.load.sessionMs)})` : '-',
        spread(c.inference),
        spread(c.prep),
        spread(c.decode),
        spread(c.roundTrip),
        c.reads ? `${c.reads}${c.passes ? `/${c.passes}p` : ''}` : '-',
        c.framesTotal ? `${c.framesRight}/${c.framesTotal}${c.steady === false ? ' unsteady' : ''}` : '-',
      ]),
    ),
  ]
  for (const c of result.configs) if (c.reason) out.push(`  ${c.label} ${c.threadsAsked}: ${c.reason}`)
  out.push(
    '',
    result.drift
      ? `Heat: the first configuration ${ms(result.drift.first)} ms at the start, ${ms(result.drift.again)} ms at the end (×${result.drift.ratio})`
      : 'Heat: no drift figure (the first configuration or its repeat did not run cleanly)',
  )
  const live = result.live
  out.push('')
  if (!live || live.status === 'skipped') out.push(`Live camera: skipped (${live?.reason ?? 'not run'})`)
  else {
    const cam = live.camera ?? {}
    const settings = cam.settings ?? {}
    out.push(
      `Live camera (${live.status}): ${live.reads} reads in ${live.seconds} s, ${live.readsPerSecond} a second, ${live.locks} locks let go`,
      `  model ${live.model?.id} at ${live.model?.threads} threads; camera ${cam.width}×${cam.height}, ` +
        `${settings.frameRate ?? '?'} fps, exposure ${settings.exposureMode ?? '?'}${cam.exposure ? ` (fast mode ${cam.exposure.mode})` : ''}${cam.fake ? ', a stand-in camera' : ''}`,
      table(
        ['', 'median', 'p10', 'p90'],
        [
          ['taking the frame', live.read],
          ['prepare', live.prep],
          ['inference', live.inference],
          ['after (decode, hand)', live.post],
          ['frame to result', live.cycle],
          ['brightness', live.brightness],
        ].map(([name, s]) => [name, ms(s?.median), ms(s?.p10), ms(s?.p90)]),
      ),
      `  sharpness median ${live.sharpness?.median ?? '-'} (p10 ${live.sharpness?.p10 ?? '-'})`,
    )
  }
  if (manifest?.laptop) {
    const rows = result.configs
      .filter((c) => c.status === 'ok' || c.status === 'invalid')
      .map((c) => [c, compareWithLaptop(c, manifest)])
      .filter(([, cmp]) => cmp)
      .map(([c, cmp]) => [
        `${c.label}${c.repeat ? ' again' : ''} ${c.threadsAsked}`,
        `${cmp.differ}/${c.frames.length}`,
        cmp.worst.frame ? `${cmp.worst.diff.toFixed(3)} (${cmp.worst.cls}, ${cmp.worst.frame})` : '0',
        cmp.differing.join(' ') || '-',
      ])
    out.push(
      '',
      'Against the laptop’s reads of the same frames',
      table(['config', 'hands differ', 'largest score difference', 'frames'], rows),
    )
  }
  return out.join('\n')
}

function newest(dir) {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : []
  if (files.length === 0) throw new Error(`no benchmark results in ${dir}`)
  return join(dir, files.sort().at(-1))
}

function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const at = argv.indexOf('--frames')
  const framesDir = resolve(
    at >= 0 ? argv[at + 1] : (process.env.BANKED_BENCHMARK_FRAMES ?? join(root, '..', 'data', 'benchmark-frames')),
  )
  const given = argv.filter((_, i) => at < 0 || (i !== at && i !== at + 1))[0]
  const target = resolve(given ?? process.env.BANKED_BENCHMARKS ?? join(root, '..', 'data', 'benchmarks'))
  const file = statSync(target).isDirectory() ? newest(target) : target
  const manifestFile = join(framesDir, 'manifest.json')
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null
  console.log(`${file}\n`)
  console.log(formatResult(JSON.parse(readFileSync(file, 'utf8')), manifest))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2))
