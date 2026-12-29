import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'

const rate = 48000
const { sin, exp, PI } = Math
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12)
const ramp = (x) => 0.5 - 0.5 * Math.cos(PI * Math.max(0, Math.min(1, x)))

// All cues use the picture edit's frame numbers. Pitches are MIDI notes
// in D major. Optional stems use the same gain as the final mix.
export function soundtrack(dir, at, track, stems = false) {
  const length = (at.frames * rate) / 25
  const mix = new Float32Array(length * 2)
  let seed = 17
  function event(frame, seconds, pan, sample) {
    const start = Math.round((frame * rate) / 25)
    for (let i = 0; i < seconds * rate; i++) {
      const t = i / rate
      const index = start + i
      if (index < 0 || index >= length) continue
      const v = sample(t) * ramp((seconds - t) / 0.008)
      mix[2 * index] += v * (1 - pan)
      mix[2 * index + 1] += v * (1 + pan)
    }
  }

  function tone(f, note, gain, decay, pan = 0) {
    const rad = 2 * PI * hz(note)
    event(
      f,
      decay * 5,
      pan,
      (t) =>
        gain *
        (sin(rad * t) + 0.31 * sin(2 * rad * t) + 0.13 * sin(3 * rad * t) * exp(-t / 0.05)) *
        ramp(t / 0.007) *
        exp(-t / decay),
    )
  }

  // A band of air for paper, finger contact and the share sheet.
  function air(f, seconds, gain, pan = 0, attack = 0.24, frequency = 2400) {
    // Resonant band-pass centred on the fingertip and paper texture.
    const angle = (2 * PI * frequency) / rate
    const radius = 0.87
    const feedback = 2 * radius * Math.cos(angle)
    let last = 0
    let older = 0
    event(f, seconds, pan, (t) => {
      seed = (seed * 16807) % 2147483647
      const v = (seed / 2147483647) * 2 - 1 + feedback * last - radius ** 2 * older
      const band = (v - older) * (1 - radius)
      older = last
      last = v
      const x = t / seconds
      return gain * band * ramp(x / attack) * ramp((1 - x) / (1 - attack))
    })
  }

  for (const [i, f] of at.deal.entries()) {
    const pan = i % 2 ? 0.18 : -0.18
    air(f, 0.055, 0.27, pan, 0.15)
    air(f + 0.28, 0.075, 0.105, -pan, 0.12, 1150)
    tone(f, [54, 57, 55, 54][i], 0.097, 0.04, pan)
  }
  at.tick.forEach((f, i) => {
    air(f, 0.031, 0.15, 0, 0.22, 1850)
    tone(f, [74, 76, 78, 81][i], 0.088, 0.025)
  })
  tone(at.lock, 69, 0.078, 0.18)
  tone(at.lock + 2, 74, 0.07, 0.23)

  // Four soft steps, with the resolving chord on the actual +31.
  for (const [i, note] of [66, 69, 71, 74].entries()) {
    const f = at.count + 3 * i
    tone(f, note, 0.078, 0.062)
    tone(f, note + 12, 0.025, 0.028)
  }
  for (const note of [66, 69, 74]) tone(at.banked, note, 0.05, 0.19)

  for (const down of [at.save, at.nine]) {
    air(down, 0.022, 0.22, 0, 0.21, 1550)
    // Brief, damped contact, with no sustained pitched tail.
    event(
      down,
      0.026,
      0,
      (t) => (0.128 * sin(2 * PI * hz(69) * t) + 0.107 * sin(2 * PI * hz(76) * t)) * ramp(t / 0.004) * exp(-t / 0.025),
    )
  }
  tone(at.saved, 66, 0.083, 0.095)
  tone(at.saved + 2, 69, 0.075, 0.125)
  tone(at.lead, 71, 0.082, 0.095)
  tone(at.lead + 3, 74, 0.07, 0.16)

  air(at.bust, 0.067, 0.19, 0, 0.16, 1100)
  tone(at.bust, 55, 0.112, 0.095)
  tone(at.bust, 64, 0.081, 0.066)
  tone(at.bust + 2, 62, 0.081, 0.13)
  for (const [i, note] of [64, 69, 74, 76].entries())
    tone(at.chart + ((at.chartEnd - at.chart) * i) / 3, note, 0.082, 0.135, i * 0.1 - 0.15)
  air(at.share, 0.31, 0.197, 0, 0.048)
  air(at.end, 0.2, 0.18, 0, 0.07)
  for (const note of [62, 66, 69, 74, 76]) tone(at.logo, note, 0.041, 0.55)

  // A short diffuse room tail on the effects. Stagger the stereo delays
  // and damp the return so paper and wood don't leave a bright echo.
  for (const side of [0, 1]) {
    const wet = new Float32Array(length)
    for (let i = 0; i < length; i++) wet[i] = mix[i * 2 + side]
    for (const delay of [367, 577, 887, 1187]) {
      const n = delay + side * 31
      const line = new Float32Array(n)
      for (let i = 0; i < length; i++) {
        const v = wet[i] + 0.63 * line[i % n]
        wet[i] = line[i % n] - 0.63 * v
        line[i % n] = v
      }
    }
    let tail = 0
    for (let i = 0; i < length; i++) {
      tail += 0.23 * (wet[i] - tail)
      mix[i * 2 + side] += 0.135 * tail
    }
  }

  const fx = stems && mix.slice()
  if (track === 'c') {
    // A little call and response. Leave the count and the two taps clear.
    function pluck(f, note, level, pan) {
      const w = 2 * PI * hz(note)
      event(
        f,
        1.05,
        pan,
        (t) =>
          level *
          ramp(t / 0.012) *
          exp(-t / 0.185) *
          (sin(w * t) + 0.31 * sin(2 * w * t) * exp(-t / 0.09) + 0.11 * sin(3 * w * t) * exp(-t / 0.042)),
      )
    }
    // Frame offsets inside each shot. The bass follows the picture cuts.
    function phrase(start, root, ...notes) {
      pluck(start, root, 0.034, -0.05)
      for (const [i, [offset, note]] of notes.entries()) pluck(start + offset, note, 0.039, i % 2 ? 0.2 : -0.2)
      if (start !== at.end) pluck(start + 22, root + 12, 0.026, 0.06)
    }
    phrase(0, 50, [2, 78], [12, 81], [27, 83], [32, 81], [54, 76])
    phrase(at.count, 50, [24, 81], [30, 78])
    phrase(at.button, 47, [0, 74], [11, 78], [17, 81])
    phrase(at.lead, 55, [12, 83], [18, 81], [30, 78], [36, 74])
    phrase(at.keys, 52, [0, 76], [11, 79], [17, 83])
    phrase(at.bust, 55, [13, 71], [19, 74])
    phrase(at.chart, 57, [5, 76], [15, 81], [25, 83], [38, 81])
    phrase(at.share, 57, [0, 78], [10, 76], [20, 73])
    phrase(at.end, 50, [0, 69], [8, 74])
  }

  // One voice per pitch. Keep common notes in phase across chord
  // changes, with a short overlap and no periodic detuning.
  if (track === 'b') {
    const chords = [
      [0, at.button, [50, 66, 73, 76]],
      [at.button, at.keys, [47, 66, 69, 74]],
      [at.keys, at.chart, [55, 66, 71, 74]],
      [at.chart, at.share, [57, 64, 69, 74]],
      [at.share, at.end, [57, 64, 69, 73]],
      [at.end, at.frames, [50, 66, 69, 76]],
    ]
    for (const [from, to, notes] of chords) {
      const start = from / 25
      const end = to / 25
      for (const note of notes) {
        const rad = (2 * PI * hz(note)) / rate
        const pan = 0.14 * sin(note)
        for (let i = Math.round(start * rate); i < Math.min(length, (end + 0.4) * rate); i++) {
          const t = i / rate
          const env = ramp((t - start) / (start ? 0.4 : 0.038)) * ramp((end + 0.4 - t) / 0.4)
          const p = i * rad + note
          const v = 0.008 * env ** 0.75 * (sin(p) + 0.09 * sin(2 * p) - 0.045 * sin(3 * p))
          mix[i * 2] += v * (1 - pan)
          mix[i * 2 + 1] += v * (1 + pan)
        }
      }
    }
  }
  const input = Buffer.from(mix.buffer)
  const raw = ['-f', 'f32le', '-ar', String(rate), '-ac', '2', '-i', 'pipe:0']
  const filter = `highpass=f=100,lowpass=f=9300,highshelf=f=6000:g=-4,afade=t=out:st=${length / rate - 0.55}:d=0.55`
  const level = (report) => Number(report.match(/I:\s*(-?[\d.]+) LUFS/)[1])
  function measure(args, input) {
    const meter = spawnSync('ffmpeg', ['-hide_banner', ...args, '-af', 'ebur128=peak=true', '-f', 'null', '-'], {
      input,
    })
    assert.equal(meter.status, 0)
    return meter.stderr.toString().split('Summary:').at(-1)
  }
  const file = `${dir}/${track}.wav`
  let gain = -14 - level(measure(raw, input))
  function render(path, data) {
    execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        ...raw,
        '-af',
        `${filter},volume=${gain}dB,alimiter=limit=0.75:level=false:release=32:latency=true`,
        path,
      ],
      { input: Buffer.from(data.buffer) },
    )
  }
  // Sparse effects and a continuous bed lose different amounts to limiting.
  let report
  for (let pass = 0; pass < 4; pass++) {
    render(file, mix)
    report = measure(['-i', file])
    const error = -14 - level(report)
    if (Math.abs(error) <= 0.3 || pass === 3) break
    gain += error
  }
  assert.ok(Math.abs(level(report) + 14) <= 1, report)
  assert.ok(Number(report.match(/Peak:\s*(-?[\d.]+) dBFS/)[1]) <= -1, report)
  if (stems) {
    render(`${dir}/fx.wav`, fx)
    render(
      `${dir}/bed.wav`,
      mix.map((v, i) => v - fx[i]),
    )
  }
  return file
}
