import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { makeAd } from './ad.mjs'
import { seed } from './game.mjs'
import { table } from './table.mjs'

const ad = process.argv.includes('--ad')
// The two landing page loops, in frames at 25 fps.
const scenes = {
  scan: { frames: 225, poster: 134, taps: { 28: /^Tom, to scan/, 161: 'Save' } },
  tap: { frames: 200, poster: 115, taps: { 18: '12', 40: '9', 62: '+4', 84: '×2', 127: '9', 162: 'Save bust' } },
}

async function webp(page, dir, path, width) {
  const file = `${dir}/screen.png`
  await page.screenshot({ path: file, animations: 'disabled' })
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    width ? '80' : '90',
    '-m',
    '6',
    ...(width ? ['-resize', width, '0'] : []),
    file,
    '-o',
    `public/${path}.webp`,
  ])
}

async function still(page, dir, name) {
  if (name === 'scan') await page.evaluate(() => document.body.classList.add('still'))
  if (name !== 'player')
    await page.screenshot({ path: `../docs/screens/${name}.png`, scale: 'css', animations: 'disabled' })
  if (name !== 'scan' && name !== 'player') await webp(page, dir, `screenshots/${name}`)
  if (name !== 'home' && name !== 'entry') {
    await page.setViewportSize({ width: 390, height: 720 })
    // The scanner redraws its frozen camera frame on the next animation frame.
    if (name === 'scan') await page.clock.runFor(80)
    await webp(page, dir, `landing/${name}`, '560')
    await page.setViewportSize({ width: 390, height: 844 })
    if (name === 'scan') await page.clock.runFor(80)
  }
  if (name === 'scan') await page.evaluate(() => document.body.classList.remove('still'))
}

async function record(browser, url, dir, name, { frames, taps, poster } = {}) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: ad ? 6 : 2,
    isMobile: true,
    hasTouch: true,
    locale: 'en-GB',
  })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (error) => console.error(error))
  if (name === 'scan') await page.addInitScript(table, ad)
  await page.clock.install({ time: new Date('2026-12-20T18:00:00Z') })
  await page.goto(`${url}app`)
  await page.getByText('Start a new game').waitFor()
  const stats = await page.evaluate(seed, name)
  await page.reload()
  const button = (label) => page.getByRole('button', { name: label, exact: true })
  await button('Continue game').tap()
  await button('Bust the rest').waitFor()
  if (name === 'tap' || name === 'entry') await button(/^Tom, to enter/).tap()
  await page.evaluate(() => document.fonts.ready)
  if (name === 'chart') {
    assert.deepEqual(
      stats.ranked.map(({ total }) => total),
      [207, 163, 131, 94],
    )
    assert.deepEqual([stats.busts, stats.leadChanges, stats.comeback.behind, stats.biggest.score], [14, 4, 35, 73])
    await button(/^Jon, to enter/).tap()
    await button('9').tap()
    await button('9').tap()
    await button('Save bust, finish round').tap()
    await page.getByText('Maya wins with 207').first().waitFor()
    await page.evaluate(() => document.fonts.ready)
    if (!ad) {
      await still(page, dir, 'game-over')
      await page.evaluate(async () => {
        const { addSampleGames } = await import('/src/history.ts')
        const { sampleGames } = await import('/src/sample.ts')
        addSampleGames(localStorage, sampleGames())
      })
      await button('Back to home').tap()
      await page.getByText('Maya won with 207').first().waitFor()
      await button('Not now').tap() // This screenshot is already on the install sheet.
      await still(page, dir, 'home')
      await button('Player stats').tap()
      await button(/^Maya/).tap()
      await button('Rename').waitFor()
      await still(page, dir, 'player')
      await page.close()
      return
    }
    await page.screenshot({ path: `${dir}/chart.png` })
    const download = page.waitForEvent('download')
    await button('Share result as an image').tap()
    await (await download).saveAs(`${dir}/share.png`)
    await page.close()
    return
  }
  if (name === 'entry') {
    for (const key of ['12', '9', '6', '+4']) await button(key).tap()
    await page.getByText('31', { exact: true }).first().waitFor()
    await still(page, dir, 'entry')
    await page.close()
    return
  }
  if (name === 'scan') {
    await page.getByText('Maya leads Tom by 30 and is 97 short of 200').waitFor()
    if (!ad) await still(page, dir, 'round')
  }
  if (!ad && name === 'scan')
    await page.addStyleTag({
      content:
        'body:not(.still)::after { content:""; position:fixed; inset:0; border:2px solid #4a514c; border-radius:24px; box-shadow:0 0 0 24px #0f1110; pointer-events:none }',
    })
  await page.clock.pauseAt(new Date('2026-12-20T18:01:00Z'))
  let tap
  let cdp
  const take = { landed: [], ticks: [], scores: [], camera: [] }
  const press = name === 'scan' ? 161 : 127
  if (ad) {
    cdp = await page.context().newCDPSession(page)
    await cdp.send('Animation.enable')
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
  }
  for (let i = 0; i < frames; i++) {
    const label = taps[i + 7]
    if (!ad && label) {
      const key = button(label)
      const box = await key.boundingBox()
      tap = { x: box.x + box.width / 2, y: box.y + box.height / 2, frame: i }
    }
    if (ad && i === press - 3) {
      take.box = await button(taps[press]).boundingBox()
      const { x, y, width, height } = take.box
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
      })
    }
    if (ad && i === press) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await button(name === 'scan' ? /^Tom, .+104, leads/ : '9, two, bust').waitFor()
    } else if (taps[i]) await button(taps[i]).tap()
    if (ad && name === 'scan' && i === 28) await page.locator('video').waitFor({ state: 'attached' })
    await page.clock.runFor(40)
    if (tap && i - tap.frame <= 7)
      await page.evaluate(
        ({ x, y, t }) => {
          const ring = document.querySelector('#tap') ?? document.body.appendChild(document.createElement('div'))
          ring.id = 'tap'
          ring.style.cssText = `position:fixed;z-index:9999;pointer-events:none;border-radius:50%;left:${x}px;top:${y}px;width:40px;height:40px;border:3px solid #f2f4f2;background:#a9afab55;box-shadow:0 0 0 2px #0f1110aa;transform:translate(-50%,-50%) scale(${0.6 + t});opacity:${1 - t}`
        },
        { ...tap, t: (i - tap.frame) / 7 },
      )
    if (i === 151 && name === 'tap') assert.ok(await button('Save bust').isEnabled())
    if (i === poster || i === frames - 1) {
      const text = await page.locator('body').innerText()
      if (name === 'scan')
        assert.match(text, i === poster ? /Locked: \+31 for Tom/ : /Tom leads Maya by 1 and is 96 short of 200/)
      if (name === 'tap') assert.match(text, i === poster ? /46/ : /Tom leads Maya by 4 and is 62 short of 200/)
    }
    if (!ad && name === 'scan' && i === poster) await still(page, dir, 'scan')
    if (ad) {
      // Playwright's clock advances JS but CSS runs on the compositor clock.
      // Seek skipped frames too, so the next shot opens with earlier presses settled.
      await page.evaluate(() => {
        window.starts ??= new WeakMap()
        for (const animation of document.getAnimations()) {
          if (!window.starts.has(animation)) window.starts.set(animation, performance.now())
          const elapsed = performance.now() - window.starts.get(animation)
          animation.currentTime = elapsed
          if (animation.playState !== 'finished' && Math.abs(animation.currentTime - elapsed) > 0.01)
            throw Error('Animation out of step with the take')
        }
      })
      if (name === 'scan' ? i !== 0 && (i < 33 || (i > 126 && i < 131) || i > 216) : i < 100 || i > 155) continue
      if (name === 'scan' && i >= 33 && i <= 126) {
        const info = await page.evaluate(() => {
          if (!window.deal?.started) return null
          const canvas = document.querySelector('canvas')
          const region = document.querySelector('video').parentElement.getBoundingClientRect()
          const chip = document.querySelector('.rounded-card.bg-bg.h-7').getBoundingClientRect()
          // The green tick appears only on a settled card, in deal order.
          const ctx = canvas.getContext('2d')
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          const green = [0, 0, 0, 0]
          for (let j = 0; j < pixels.length; j += 4) {
            if (pixels[j + 1] > 175 && pixels[j] < 100 && pixels[j + 2] < 150)
              green[Number((j / 4) % canvas.width > canvas.width / 2) + 2 * Number(j >= pixels.length / 2)]++
          }
          return {
            landed: window.deal.landed,
            ticks: green.filter((n) => n > 20).length,
            score: document.querySelector('[data-score]').textContent,
            region: region.toJSON(),
            chip: chip.toJSON(),
            locked: !!document.querySelector('.lock-frame'),
          }
        })
        if (!info) continue
        take.first ??= i
        if (info.landed > take.landed.length) take.landed.push(i)
        if (info.ticks > take.ticks.length) take.ticks.push(i)
        take.camera[i] = { region: info.region, chip: info.chip }
        if (info.locked) {
          take.lock ??= i
          take.scores.push(Number(info.score))
        }
      }
    }
    await page.screenshot({ path: `${dir}/${name}-${i}.png` })
  }
  await page.close()
  return take
}

function encode(dir, name, { poster, frames }) {
  const out = `public/landing/clips/${name}`
  const ffmpeg = (...args) =>
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-framerate',
      '25',
      '-i',
      `${dir}/${name}-%d.png`,
      '-frames:v',
      String(frames),
      ...args,
    ])
  const video = [
    '-vf',
    `scale=624:1350:flags=lanczos,setsar=1,format=yuv420p,fade=in:d=0.16,fade=out:st=${frames / 25 - 0.2}:d=0.2`,
  ]
  ffmpeg(...video, '-c:v', 'libvpx-vp9', '-row-mt', '1', '-b:v', '0', '-crf', '28', `${out}.webm`)
  ffmpeg(...video, '-c:v', 'libx264', '-crf', '19', '-movflags', '+faststart', `${out}.mp4`)
  execFileSync('cwebp', [
    '-quiet',
    '-q',
    '88',
    '-resize',
    '624',
    '1350',
    `${dir}/${name}-${poster}.png`,
    '-o',
    `${out}.webp`,
  ])
  if (name === 'scan')
    ffmpeg(
      '-filter_complex',
      'fps=15,scale=390:844:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      '-loop',
      '0',
      '../docs/media/scan.gif',
    )
}

mkdirSync('public/landing/clips', { recursive: true })
mkdirSync('../docs/media', { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 4864, strictPort: true, hmr: false } })
try {
  await server.listen()
  const browser = await chromium.launch()
  const dir = mkdtempSync(`${import.meta.dirname}/../../node_modules/frames-`)
  try {
    const url = server.resolvedUrls.local[0]
    await record(browser, url, dir, 'chart')
    if (!ad) await record(browser, url, dir, 'entry')
    const scan = await record(browser, url, dir, 'scan', scenes.scan)
    const tap = await record(browser, url, dir, 'tap', scenes.tap)
    if (ad) {
      assert.ok(
        scan.lock > 55 &&
          scan.lock < 103 &&
          scan.ticks.length === 4 &&
          scan.landed.length === 4 &&
          scan.scores.includes(31),
      )
      await makeAd(browser, url, dir, scan, tap)
    } else {
      for (const [name, scene] of Object.entries(scenes)) encode(dir, name, scene)
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
      await page.goto(url)
      await page.getByRole('button', { name: 'Play video' }).waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.waitForLoadState('networkidle')
      await webp(page, dir, 'screenshots/wide')
    }
  } finally {
    rmSync(dir, { recursive: true })
    await browser.close()
  }
} finally {
  await server.close()
}
