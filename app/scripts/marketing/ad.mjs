import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { parseArgs } from 'node:util'
import { soundtrack } from './sound.mjs'

// One 25 fps cue sheet for the pictures and sound. The scanner supplies
// the tick and lock frames, and the values shown by the real score counter.
function cues(scan) {
  // Start as the first card settles. Trim only the still interval after
  // the third tick, leaving the real fourth tick and lock together.
  const first = scan.landed[0] - 2
  const lock = 44
  const count = lock + 24
  const skip = scan.lock - first - lock
  const tick = scan.ticks.map((i) => i - first)
  tick[3] -= skip
  assert.ok(skip >= 0 && tick[2] <= lock - 5 && tick[3] === lock, 'Only trim settled camera frames')
  return {
    first,
    skip,
    deal: scan.landed.map((i) => i - first),
    tick,
    lock,
    count,
    banked: count + scan.scores.indexOf(31),
    button: 104,
    save: 131,
    saved: 134,
    lead: 146,
    keys: 190,
    nine: 214,
    pair: 217,
    bust: 219,
    chart: 246,
    chartEnd: 276,
    share: 292,
    end: 322,
    logo: 330,
    frames: 412,
  }
}

async function edit({ scan, tap, at }) {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const ctx = canvas.getContext('2d')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.imageSmoothingQuality = 'high'
  const bg = '#0f1110'
  const white = '#f2f4f2'
  const green = '#3ddc84'
  const clamp = (x) => Math.max(0, Math.min(1, x))
  const ease = (x) => 1 - (1 - clamp(x)) ** 3
  const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
  async function load(path) {
    const image = new Image()
    image.src = path
    await image.decode()
    return image
  }
  const frame = (name) => load(`/takes/${name}.png`)
  const [brand, share, chart, before] = await Promise.all([
    load('/brand/lockup.svg'),
    frame('share'),
    frame('chart'),
    frame('scan-0'),
    document.fonts.load('700 100px "Space Grotesk"'),
    document.fonts.load('600 24px "Space Grotesk"'),
    document.fonts.load('600 60px Inter'),
  ])

  function label(text, y, size, colour = white, face = '700 SIZEpx "Space Grotesk"') {
    ctx.save()
    ctx.font = face.replace('SIZE', size)
    ctx.letterSpacing = `${-size * 0.035}px`
    ctx.fillStyle = colour
    ctx.fillText(text, 540, y, 880)
    ctx.restore()
  }

  function caption(text, age, second = false, colour = white) {
    ctx.save()
    ctx.globalAlpha = 0.7 + 0.3 * ease(age / 2)
    label(text, 490 + (second ? 126 : 0) + 16 * (1 - ease(age / 2)), 128, colour)
    ctx.restore()
  }

  function fan(age, y, scale, cards = ['12', '9', '6', '+4']) {
    for (const [i, text] of cards.entries()) {
      const a = age - i * 3
      if (a < 0) continue
      const t = ease(a / 5)
      const dx = i - 1.5
      ctx.save()
      ctx.globalAlpha = Math.min(1, (a + 1) / 2)
      ctx.translate(540, y)
      ctx.scale(scale, scale)
      ctx.translate(dx * (170 + 36 * t), dx * dx * 26 + 96 * (1 - t) + (a === 5 ? 5 : 0))
      ctx.rotate(dx * 0.15 - 0.34 * (1 - t))
      ctx.beginPath()
      ctx.roundRect(-125, -175, 250, 350, 23)
      ctx.fillStyle = '#f3f1ea'
      ctx.shadowColor = '#0008'
      ctx.shadowBlur = 24
      ctx.shadowOffsetY = 12
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.lineWidth = 7
      ctx.strokeStyle = bg
      ctx.stroke()
      ctx.fillStyle = bg
      ctx.font = '700 126px "Space Grotesk"'
      ctx.fillText(text, 0, 0)
      ctx.restore()
    }
  }

  // Draw in the take's CSS coordinates so touches follow the control
  // throughout a push-in. The output never enlarges a source pixel.
  function shot(image, x, y, w, h, cy, width, paint, alpha = 1) {
    const dpr = image.width / 390
    const k = width / w
    if (k > dpr || cy - (h * k) / 2 < 285 || cy + (h * k) / 2 > 1635) throw Error('Unsafe crop')
    ctx.save()
    ctx.translate(540 - width / 2, cy - (h * k) / 2)
    ctx.scale(k, k)
    ctx.translate(-x, -y)
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 24 / k)
    ctx.clip()
    ctx.drawImage(image, x * dpr, y * dpr, w * dpr, h * dpr, x, y, w, h)
    paint?.(dpr)
    ctx.restore()
  }

  // The app buttons have no :active style. Repaint just the captured
  // control a little smaller and darker until the finger lifts.
  function control(image, box, age, save, width, cy) {
    const { x, y, width: w, height: h } = box
    const cx = x + w / 2,
      cyKey = y + h / 2
    const pressed = age >= 0 && age <= 3
    const opacity = age < 0 ? 0 : 1 - smooth((age - 3) / 7)
    if (!save || age <= 3)
      shot(image, save ? 158 : 228, save ? 765 : 275, save ? 218 : 150, save ? 62 : 65, cy, width, (dpr) => {
        if (pressed) {
          ctx.save()
          ctx.fillStyle = bg
          ctx.fillRect(x - 1, y - 1, w + 2, h + 2)
          ctx.translate(cx, cyKey)
          ctx.scale(0.97, 0.97)
          ctx.filter = 'brightness(92%)'
          ctx.drawImage(image, x * dpr, y * dpr, w * dpr, h * dpr, -w / 2, -h / 2, w, h)
          ctx.restore()
        }
      })
    if (opacity) {
      const k = width / (save ? 218 : 150)
      // Clear the full Save label and keep the 9 ripple inside its count badge.
      const radius = (save ? 30 : 15) * (0.85 + 0.15 * ease(age / 2) + 0.5 * ease((age - 3) / 7))
      ctx.save()
      ctx.translate(540 + (cx - (save ? 267 : 303)) * k, cy + (cyKey - (save ? 796 : 307.5)) * k)
      ctx.scale(k, k)
      ctx.globalAlpha = opacity
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, 2 * Math.PI)
      // Green alone is too pale on white. Edge it in ink.
      ctx.lineWidth = 5
      ctx.strokeStyle = bg
      ctx.stroke()
      ctx.lineWidth = 2
      ctx.strokeStyle = green
      ctx.stroke()
      ctx.restore()
    }
    return { pressed, opacity, cx, cy: cyKey }
  }

  // Start with the saved hand already in place. Transfer the real badge
  // and colour between rows as the total catches up with the +31.
  function standings(image, f) {
    const a = f - at.saved
    const total = 73 + Math.round(31 * clamp(a / 12))
    const change = smooth((f - at.lead + 5) / 5)
    shot(image, 25, 116, 315, 150, 890 + 184 * smooth((a - 4) / 12), 760 + a * 2, (dpr) => {
      if (f >= at.lead + 4) return
      ctx.save()
      ctx.globalAlpha = 1 - change
      ctx.drawImage(before, 25 * dpr, 116 * dpr, 315 * dpr, 74 * dpr, 25, 116, 315, 74)
      ctx.fillStyle = bg
      ctx.globalAlpha = 1 - smooth((f - at.lead + 1) / 5)
      ctx.fillRect(78, 205, 55, 23)
      ctx.restore()
      ctx.fillStyle = bg
      if (f >= at.lead) return
      ctx.fillRect(265, 207, 68, 42)
      ctx.textAlign = 'right'
      ctx.font = '600 24px "Space Grotesk"'
      ctx.fillStyle = white
      ctx.fillText(total, 325, 228)
      ctx.fillStyle = bg
      ctx.globalAlpha = 1 - smooth((a + 1) / 5)
      ctx.fillRect(25, 116, 315, 150)
    })
    return total
  }

  let outgoing
  window.frame = async (f) => {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 1080, 1920)
    const log = { f }
    if (f < at.count) {
      label('Still doing', 417, 150)
      label('the sums?', 561, 150)
      const cut = at.lock - 3
      const src = at.first + f + (f >= cut ? at.skip : 0)
      const draw = async (index, alpha) => {
        const image = await frame(`scan-${index}`)
        const { region, chip } = scan.camera[index]
        const w = region.width - 3
        shot(
          image,
          195 - w / 2,
          64 + region.height * 0.112,
          w,
          region.height * 0.78,
          1154,
          564 + f * 0.85,
          undefined,
          alpha,
        )
        if (f >= at.lock)
          shot(
            image,
            chip.x + 2,
            chip.y + 2,
            chip.width - 4,
            chip.height - 4,
            681,
            (chip.width - 4) * 4,
            undefined,
            smooth((f - at.lock + 1) / 4),
          )
      }
      await draw(src, 1)
      if (f === cut - 1 || f === cut) await draw(src + (f < cut ? at.skip : -at.skip), 1 / 3)
      log.src = src
    } else if (f < at.button) {
      const a = f - at.count
      caption('It adds up.', a)
      label(`+${scan.scores[a] ?? 31}`, 1040, 355 + 24 * ease(a / 20) + a * 0.72, green)
    } else if (f < at.keys) {
      log.src = f - at.saved + 161
      const image = await frame(`scan-${log.src}`)
      if (f <= at.saved + 3) caption('Tap Save.', f - at.button)
      else caption('Ahead by', f - at.saved - 4)
      if (f < at.saved) {
        shot(image, 10, 473, 150, 30, 870, 675 + (f - at.button) * 2, undefined, 1 - smooth((f - at.save) / 3))
        outgoing = image
      } else {
        if (f >= at.lead) caption('one point.', f - at.lead, true, green)
        log.total = standings(image, f)
      }
      if (f <= at.save + 10)
        log.touch = control(outgoing, scan.box, f - at.save, true, 920 + (f - at.button) * 1.5, 1305)
    } else if (f < at.chart) {
      caption('Another 9?', f - at.keys)
      log.src = f - at.pair + 127
      const image = await frame(`tap-${log.src}`)
      fan(20, 740, 0.64 + (f - at.keys) * 0.00065, ['12', '9', '+4', '×2'])
      log.touch = control(image, tap.box, f - at.nine, false, 714 + (f - at.keys) * 1.4, 1108)
      if (f >= at.bust) {
        const t = ease((f - at.bust + 1) / 6)
        log.bust = t
        shot(image, 14, 712, 115, 54, 1440, 485 * (1.12 - 0.12 * t) + (f - at.bust), undefined, t)
      }
    } else if (f < at.share) {
      const age = f - at.chart
      caption('Game over.', age)
      shot(chart, 0, 0, 390, 311, 1040, 810 + age * 1.3, () => {
        ctx.fillStyle = bg
        ctx.fillRect(390 * smooth(age / (at.chartEnd - at.chart)), 110, 390, 202)
      })
    } else if (f < at.end) {
      const age = f - at.share
      caption('Share the result.', age)
      const w = 680 + age * 1.1
      ctx.save()
      ctx.translate(540 - w / 2, 1046 - w * 0.625 + 120 * (1 - ease(age / 8)))
      ctx.beginPath()
      ctx.roundRect(0, 0, w, w * 1.25, 32)
      ctx.shadowColor = '#000b'
      ctx.shadowBlur = 40
      ctx.shadowOffsetY = 16
      ctx.fillStyle = bg
      ctx.fill()
      ctx.shadowColor = 'transparent'
      ctx.clip()
      ctx.drawImage(share, 0, 0, w, w * 1.25)
      ctx.lineWidth = 5
      ctx.strokeStyle = '#4a514c'
      ctx.stroke()
      ctx.restore()
    } else {
      const a = f - at.end
      fan(a, 558 - a * 0.28, 0.56 + a * 0.00016)
      const width = 852 * (0.94 + 0.06 * smooth((a - 2) / 10) + (0.009 * a) / 90)
      ctx.save()
      ctx.globalAlpha = smooth((a - 2) / 6)
      ctx.drawImage(brand, 540 - width / 2, 888 - width * 0.16, width, width * 0.32)
      ctx.restore()
      ctx.save()
      ctx.globalAlpha = ease((a - 9) / 6)
      label('Free. No ads. No account.', 1110, 68)
      label('Works offline.', 1190, 68)
      ctx.globalAlpha = ease((a - 13) / 5)
      label('banked.bnjmn.ws', 1400, 68, green, '600 SIZEpx Inter')
      ctx.restore()
    }
    // Alpha blending can round a dark backing down by one RGB level.
    if (f > at.save && f < at.saved + 4) {
      ctx.globalCompositeOperation = 'lighten'
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.globalCompositeOperation = 'source-over'
    }
    return { log, png: canvas.toDataURL().split(',')[1] }
  }
}

export async function makeAd(browser, url, dir, scan, tap) {
  const {
    values: { track, mute },
  } = parseArgs({
    options: {
      ad: { type: 'boolean' },
      mute: { type: 'boolean' },
      track: { type: 'string', default: 'b' },
    },
  })
  const choices = ['a', 'b', 'c']
  assert.ok(choices.includes(track), 'Choose --track=a, --track=b or --track=c')
  const at = cues(scan)
  assert.ok(at.count - at.lock >= 20 && at.keys - at.lead >= 40 && at.chart - at.bust >= 25)
  assert.equal(at.frames % 2, 0)
  const log = []
  assert.ok(at.banked - at.count >= 11 && at.banked - at.count <= 13)
  const page = await browser.newPage()
  await page.route('**/takes/*.png', (route) => route.fulfill({ path: `${dir}/${basename(route.request().url())}` }))
  await page.goto(url)
  await page.evaluate(edit, { scan, tap, at })
  console.log('First scan frame', scan.first, 'lock', scan.lock)
  console.log('Cues', at)
  console.log('Editing the ad')
  for (let i = 0; i < at.frames; i++) {
    const { png, log: entry } = await page.evaluate((i) => window.frame(i), i)
    log.push(entry)
    writeFileSync(`${dir}/cut-${i}.png`, Buffer.from(png, 'base64'))
  }
  await page.close()
  for (const [take, down, response, src, end] of [
    ['scan', at.save, at.saved, 161, at.keys],
    ['tap', at.nine, at.pair, 127, at.chart],
  ]) {
    assert.equal(response - down, 3)
    assert.ok(end - response >= 5)
    for (let f = down - 10; f < end; f++) {
      assert.equal(log[f].src, src + f - response)
      const a = f - down
      const touch = log[f].touch
      assert.equal(!!touch?.pressed, a >= 0 && a <= 3)
      assert.equal(!!touch?.opacity, a >= 0 && a < 10)
      if (a > 3 && a <= 10) assert.ok(touch.opacity <= log[f - 1].touch.opacity)
      console.log(JSON.stringify({ take, ...log[f] }))
    }
  }
  assert.equal(log[at.saved].total, 73)
  assert.equal(log[at.lead].total, 104)
  assert.equal(new Set(log.slice(at.saved, at.lead + 1).map((entry) => entry.total)).size, 13)
  assert.ok(log[at.bust].bust < 1 && log[at.bust + 5].bust === 1)
  console.log('Encoding the ad')
  const out = '../docs/media/banked'
  const encode = (...args) =>
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '25', '-i', `${dir}/cut-%d.png`, ...args])
  // Encode the vertical picture once so all three comparisons have identical frames.
  const h264 = ['-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '18', '-movflags', '+faststart']
  const picture = `${dir}/picture.mp4`
  encode(...h264, picture)
  const audio = (file, codec) => (file ? ['-i', file, '-c:a', codec, '-b:a', '160k'] : [])
  let mix
  if (!mute) {
    for (const choice of choices) {
      const file = soundtrack(dir, at, choice)
      if (choice === track) mix = file
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        picture,
        ...audio(file, 'aac'),
        '-c:v',
        'copy',
        '-movflags',
        '+faststart',
        `${out}-${choice}.mp4`,
      ])
    }
  }
  copyFileSync(mute ? picture : `${out}-${track}.mp4`, `${out}.mp4`)
  encode(...audio(mix, 'aac'), ...h264, '-vf', 'crop=1080:1350', `${out}-4x5.mp4`)
  encode(
    ...audio(mix, 'libopus'),
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libvpx-vp9',
    '-row-mt',
    '1',
    '-cpu-used',
    '4',
    '-b:v',
    '0',
    '-crf',
    '29',
    `${out}.webm`,
  )
  execFileSync('cwebp', ['-quiet', '-q', '92', `${dir}/cut-${at.count - 2}.png`, '-o', `${out}.webp`])
  encode(
    '-filter_complex',
    'crop=1080:1350,fps=12.5,scale=400:500:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    '-loop',
    '0',
    `${out}.gif`,
  )
}
