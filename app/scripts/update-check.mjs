// The update check (app/README.md, Installable and offline): a returning
// visitor sees a new version of the public pages at once, while the app keeps
// its own until Home's Reload, and both still open offline.
//
//   pnpm update-check                      both browsers, version A built from this checkout
//   pnpm update-check --from=main          version A built from a commit (an older worker)
//   pnpm update-check --browsers=firefox   one browser
//   PORT=4876 pnpm update-check            the port it serves on (4876)
//
// It copies app/ to a temporary folder and builds version A there; then
// version B, the same with a new headline, a new picture in the place of
// /landing/round.webp (another of a different size) and a new label on Home's
// Continue game. Both are served in turn on one origin, with the headers and
// rewrites of public/_headers and public/_redirects, as Cloudflare does, and
// with only that version's files (an old version's chunks are gone, as after
// a deploy). In each browser, two visitors:
//
// - with the app open throughout: '/' and '/faq' open, and '/app' with a
//   game started. After B is deployed '/' is reloaded until it shows B (at
//   most three loads; how many it took is printed); the app tab, never
//   reloaded, scores a hand by tapping and goes Home, where "A new version is
//   ready" is offered; its Reload brings B. Then, offline, '/', '/app' and
//   '/faq' still open (the app cross-origin isolated, as its threads need).
// - with only public pages open (the app used once, then closed): '/' is
//   reloaded until it shows B, then opens offline.
//
// With this checkout as A, both visitors must see B on the first load. With
// --from, A is that commit's worker: what a returning visitor sees after a
// deploy is printed, not asserted, and the app's Reload must still bring B.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox } from 'playwright'

const appRoot = fileURLToPath(new URL('..', import.meta.url))
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value = 'true'] = arg.replace(/^--/, '').split('=')
    return [key, value]
  }),
)
const PORT = Number(process.env.PORT || 4876)
const ORIGIN = `http://127.0.0.1:${PORT}`
const BROWSERS = (args.browsers ?? 'chromium,firefox').split(',')
const FROM = args.from
const OLD_HEADLINE = 'Show it the hand.'
const NEW_HEADLINE = 'Deal it the hand.'
const NEW_CONTINUE = 'Continue this game'
const MAX_LOADS = 3

// ---- The two versions -------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), 'banked-update-'))
process.on('exit', () => rmSync(work, { recursive: true, force: true }))
const realModules = join(appRoot, 'node_modules')

// app/ without what is built or installed, with node_modules linked entry by
// entry, so what a build writes there stays in the copy.
function copyApp(dest) {
  const skip = new Set(['node_modules', 'dist', 'dev-dist', '.wrangler', 'tsconfig.tsbuildinfo'])
  cpSync(appRoot, dest, { recursive: true, filter: (src) => !skip.has(src.slice(appRoot.length).split('/')[0]) })
  linkModules(dest)
}

function linkModules(dest) {
  mkdirSync(join(dest, 'node_modules'), { recursive: true })
  for (const name of readdirSync(realModules))
    if (!/^\.(banked|vite)/.test(name)) symlinkSync(join(realModules, name), join(dest, 'node_modules', name))
}

function exportCommit(ref, dest) {
  mkdirSync(dest, { recursive: true })
  // From the top of the checkout: in a folder, git archive keeps only that folder of the tree.
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: appRoot, encoding: 'utf8' }).trim()
  const archive = execFileSync('git', ['archive', `${ref}:app`], { cwd: top, maxBuffer: 1 << 30 })
  execFileSync('tar', ['-x', '-C', dest], { input: archive })
  linkModules(dest)
}

function build(source, out, label) {
  const started = Date.now()
  try {
    execFileSync(
      process.execPath,
      [join(realModules, 'vite', 'bin', 'vite.js'), 'build', '--outDir', out, '--emptyOutDir'],
      {
        cwd: source,
        stdio: 'pipe',
        maxBuffer: 1 << 28,
      },
    )
  } catch (error) {
    process.stderr.write(String(error.stdout ?? ''))
    process.stderr.write(String(error.stderr ?? ''))
    throw new Error(`Building ${label} failed`)
  }
  console.log(`Built ${label} in ${((Date.now() - started) / 1000).toFixed(1)} s`)
}

const sourceB = join(work, 'src-b')
const sourceA = FROM ? join(work, 'src-a') : sourceB
const distA = join(work, 'a')
const distB = join(work, 'b')
copyApp(sourceB)
if (FROM) exportCommit(FROM, sourceA)
build(sourceA, distA, FROM ? `A (${FROM})` : 'A (this checkout)')
// B: a new headline, a new picture and a new label in the app.
{
  const change = (path, from, to) => {
    const file = join(sourceB, path)
    const text = readFileSync(file, 'utf8')
    assert.ok(text.includes(from), `${path} no longer has ${JSON.stringify(from)}: update this check`)
    writeFileSync(file, text.replace(from, to))
  }
  change('src/landing/Landing.tsx', OLD_HEADLINE, NEW_HEADLINE)
  change('src/screens/Home.tsx', '        Continue game\n', `        ${NEW_CONTINUE}\n`)
  cpSync(join(sourceB, 'public/screenshots/home.webp'), join(sourceB, 'public/landing/round.webp'))
}
build(sourceB, distB, 'B (a new headline, picture and label)')

// The picture's width in each version: B's is another picture, wider.
const OLD_PICTURE_WIDTH = 560
const NEW_PICTURE_WIDTH = 780
const appScript = (dist) =>
  readFileSync(join(dist, 'app.html'), 'utf8').match(/<script type="module"[^>]*src="([^"]+)"/)[1]
const scriptB = appScript(distB)
assert.notEqual(appScript(distA), scriptB, 'B’s app chunk should differ from A’s')

// ---- The server -------------------------------------------------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
}

// Cloudflare's _headers: a path (with * for any part) and the headers under
// it, every matching block applied. Rules for other hosts are left out.
function readHeaders(dist) {
  const rules = []
  for (const line of readFileSync(join(dist, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      const pattern = line.startsWith('/')
        ? new RegExp(
            `^${line
              .trim()
              .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
              .replace(/\*/g, '.*')}$`,
          )
        : null
      rules.push({ pattern, headers: [] })
    } else {
      const [name, ...value] = line.trim().split(':')
      rules.at(-1).headers.push([name.trim(), value.join(':').trim()])
    }
  }
  return (path) => rules.filter((rule) => rule.pattern?.test(path)).flatMap((rule) => rule.headers)
}

// Cloudflare's _redirects, as used here: rewrites ('200') to the app's shell.
function readRewrites(dist) {
  return readFileSync(join(dist, '_redirects'), 'utf8')
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('#'))
    .map((line) => {
      const [from, to] = line.trim().split(/\s+/)
      return { pattern: new RegExp(`^${from.replace(/\*/g, '.*')}$`), to }
    })
}

function fileFor(dist, path) {
  const rewrite = readRewrites(dist).find((rule) => rule.pattern.test(path))
  const wanted = rewrite ? rewrite.to : path
  const candidates = wanted.endsWith('/') ? [`${wanted}index.html`] : [wanted, `${wanted}.html`]
  for (const candidate of candidates) {
    const file = join(dist, normalize(candidate))
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) return { file, status: 200 }
  }
  return { file: join(dist, '404.html'), status: 404 }
}

function startServer() {
  const state = { dist: distA, server: null }
  const handler = (req, res) => {
    const path = decodeURIComponent(new URL(req.url, ORIGIN).pathname)
    const { file, status } = fileFor(state.dist, path)
    res.statusCode = status
    for (const [name, value] of readHeaders(state.dist)(path)) res.setHeader(name, value)
    if (!res.hasHeader('Content-Type'))
      res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream')
    res.setHeader('Content-Length', statSync(file).size)
    if (req.method === 'HEAD') return res.end()
    createReadStream(file).pipe(res)
  }
  const listen = () =>
    new Promise((resolve, reject) => {
      state.server = createServer(handler)
      state.server.once('error', reject)
      state.server.listen(PORT, '127.0.0.1', resolve)
    })
  return {
    listen,
    deploy: (dist) => {
      state.dist = dist
    },
    stop: () =>
      new Promise((resolve) => {
        state.server.close(resolve)
        state.server.closeAllConnections()
      }),
  }
}

// ---- The visitors -----------------------------------------------------------

async function controlled(page) {
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 120_000 })
}

// The page's worker has finished any install it started (the browser looks
// for a new sw.js on every load), as a visitor reading it would leave time.
async function settled(page) {
  await page.waitForTimeout(1500)
  await page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      return !registration?.installing
    },
    null,
    { timeout: 120_000, polling: 250 },
  )
}

async function headline(page) {
  return (await page.locator('h1').innerText()).replace(/\s+/g, ' ')
}

// The width of the picture at /landing/round.webp as the page shows it.
async function pictureWidth(page) {
  const picture = page.locator('img[src="/landing/round.webp"]').first()
  await picture.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    () => {
      const img = document.querySelector('img[src="/landing/round.webp"]')
      return img?.complete && img.naturalWidth > 0
    },
    null,
    { timeout: 30_000 },
  )
  return picture.evaluate((img) => img.naturalWidth)
}

async function waitingWorker(page) {
  return page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))
}

// Reloads until the page shows B, at most MAX_LOADS times: the load it first
// did, or null.
async function loadsToNew(page) {
  for (let load = 1; load <= MAX_LOADS; load++) {
    await page.reload()
    const shown = await headline(page)
    const width = await pictureWidth(page)
    await settled(page)
    if (shown.includes(NEW_HEADLINE)) {
      assert.equal(width, NEW_PICTURE_WIDTH, `load ${load} has B's headline but A's picture`)
      // B's script ran too (its chunks, which A's precache lacks, came).
      await page.waitForFunction(
        () => Object.keys(document.getElementById('root') ?? {}).some((key) => key.startsWith('__reactContainer')),
        null,
        { timeout: 10_000 },
      )
      return load
    }
    assert.ok(shown.includes(OLD_HEADLINE), `load ${load} shows neither version: ${shown}`)
  }
  return null
}

const button = (page, name) => page.getByRole('button', { name, exact: true })

async function startGame(app) {
  await button(app, 'Start a new game').click()
  await app.getByRole('combobox', { name: 'Player 1' }).fill('Ana')
  await app.getByRole('combobox', { name: 'Player 2' }).fill('Ben')
  await app.getByRole('radio', { name: 'Tapping cards' }).check()
  await button(app, 'Start game').click()
  await app.waitForURL(/\/app\/round$/)
}

async function scoreAHand(app) {
  await app.getByRole('button', { name: /^Ana, to enter/ }).click()
  await app.waitForURL(/\/app\/hand/)
  for (const key of ['12', '9', '+4']) await button(app, key).click()
  await button(app, 'Save').click()
  await app.waitForURL(/\/app\/round$/)
  await app.getByRole('button', { name: /^Ana, .*total 25/ }).waitFor()
}

async function offlineChecks(context, server, label) {
  await server.stop()
  await context.setOffline(true)
  const out = {}
  const page = await context.newPage()
  for (const path of ['/', '/faq', '/app']) {
    await page.goto(ORIGIN + path)
    if (path === '/app') {
      await page.getByRole('heading').first().waitFor()
      out.isolated = await page.evaluate(() => crossOriginIsolated)
      assert.ok(out.isolated, `${label}: the app offline is not cross-origin isolated`)
    } else {
      out[path] = await headline(page)
      assert.ok(out[path].length > 0, `${label}: ${path} did not open offline`)
    }
  }
  assert.ok(out['/'].includes(NEW_HEADLINE), `${label}: offline '/' shows ${out['/']}`)
  out.picture = await (async () => {
    await page.goto(`${ORIGIN}/`)
    return pictureWidth(page)
  })()
  assert.equal(out.picture, NEW_PICTURE_WIDTH, `${label}: offline '/' has A's picture`)
  await context.setOffline(false)
  await server.listen()
  return out
}

// A visitor's browser profile. It notes the scanner's files the first
// install reports fetching (public/sw-progress.js), and every error a page
// throws or logs.
async function visitor(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    const channel = new BroadcastChannel('banked-scanner-files')
    channel.onmessage = (event) => {
      if (event.data?.files) window.__scannerFiles = event.data.files
    }
  })
  const errors = []
  context.on('weberror', (error) => errors.push(String(error.error())))
  context.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return { context, errors }
}

// The first install told the page as it fetched the scanner's files, and
// fetched them all.
async function installReported(page) {
  const files = await page.evaluate(() => window.__scannerFiles ?? {})
  const done = Object.entries(files)
    .filter(([, file]) => file.done)
    .map(([path]) => path)
  assert.ok(
    done.some((path) => path.endsWith('.wasm')) && done.some((path) => path.endsWith('.onnx')),
    `the first install did not report the scanner's files: ${JSON.stringify(files)}`,
  )
  return done.length
}

async function withAppOpen(browser, server) {
  server.deploy(distA)
  const { context, errors } = await visitor(browser)
  const landing = await context.newPage()
  await landing.goto(`${ORIGIN}/`)
  await controlled(landing)
  const scannerFiles = await installReported(landing)
  const app = await context.newPage()
  await app.goto(`${ORIGIN}/app`)
  await controlled(app)
  await startGame(app)
  const faq = await context.newPage()
  await faq.goto(`${ORIGIN}/faq`)
  assert.ok((await headline(landing)).includes(OLD_HEADLINE))
  assert.equal(await pictureWidth(landing), OLD_PICTURE_WIDTH)

  server.deploy(distB)
  const result = { scannerFiles, loads: await loadsToNew(landing) }

  // The app, open throughout and never reloaded: still A, and working.
  assert.ok(await waitingWorker(app), 'B should be waiting while the app is open')
  await scoreAHand(app)
  await button(app, 'Back to home').click()
  await app.waitForURL(/\/app$/)
  await app.getByRole('region', { name: 'Update' }).waitFor({ timeout: 30_000 })
  assert.ok(await button(app, 'Continue game').isVisible(), 'the app tab should still be A before Reload')
  result.appWorked = true
  await Promise.all([app.waitForEvent('load', { timeout: 30_000 }), button(app, 'Reload').click()])
  await button(app, NEW_CONTINUE).waitFor({ timeout: 30_000 })
  const script = await app.evaluate(() => document.querySelector('script[type="module"][src]').getAttribute('src'))
  assert.equal(script, scriptB, 'after Reload the app runs B')
  assert.equal(await waitingWorker(app), false)
  result.reloadBroughtB = true
  // Where '/' had not yet shown B (an older worker), it does now.
  if (result.loads === null) result.loadsAfterAppReload = await loadsToNew(landing)
  result.errors = [...errors]

  result.offline = await offlineChecks(context, server, 'app open')
  await context.close()
  return result
}

async function publicPagesOnly(browser, server) {
  server.deploy(distA)
  const { context, errors } = await visitor(browser)
  const landing = await context.newPage()
  await landing.goto(`${ORIGIN}/`)
  await controlled(landing)
  const app = await context.newPage()
  await app.goto(`${ORIGIN}/app`)
  await controlled(app)
  await app.close()
  const faq = await context.newPage()
  await faq.goto(`${ORIGIN}/faq`)
  assert.ok((await headline(landing)).includes(OLD_HEADLINE))

  server.deploy(distB)
  const result = { loads: await loadsToNew(landing) }
  result.workerTookOver = !(await waitingWorker(landing))
  result.errors = [...errors]
  result.offline = await offlineChecks(context, server, 'public pages only')
  await context.close()
  return result
}

const server = startServer()
await server.listen()
const results = {}
let failed = false
try {
  for (const name of BROWSERS) {
    const browser = await { chromium, firefox }[name].launch()
    try {
      results[name] = {}
      for (const [scenario, run] of [
        ['with the app open', withAppOpen],
        ['public pages only', publicPagesOnly],
      ]) {
        try {
          results[name][scenario] = await run(browser, server)
        } catch (error) {
          failed = true
          results[name][scenario] = { error: error.message.split('\n')[0] }
          await server.listen().catch(() => {})
        }
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.stop().catch(() => {})
}

const loads = (n) => (n === null ? `not within ${MAX_LOADS} loads` : `on load ${n}`)
for (const [name, scenarios] of Object.entries(results)) {
  console.log(`\n${name}`)
  for (const [scenario, r] of Object.entries(scenarios)) {
    if (r.error) {
      console.log(`  ${scenario}: FAILED: ${r.error}`)
      continue
    }
    const parts = [`B's '/' ${loads(r.loads)}`]
    if ('loadsAfterAppReload' in r) parts.push(`after the app's Reload ${loads(r.loadsAfterAppReload)}`)
    if (r.scannerFiles) parts.push(`first install reported ${r.scannerFiles} scanner files`)
    if (r.appWorked) parts.push('the open app scored a hand and offered Reload, which brought B')
    if ('workerTookOver' in r) parts.push(r.workerTookOver ? 'B took over at once' : 'B still waiting')
    parts.push(`offline: '/', '/faq' and '/app' open${r.offline.isolated ? ' (app isolated)' : ''}`)
    parts.push(r.errors.length ? `errors online: ${r.errors.join(' | ')}` : 'no errors online')
    console.log(`  ${scenario}: ${parts.join('; ')}`)
  }
}

if (!FROM)
  for (const [name, scenarios] of Object.entries(results))
    for (const [scenario, r] of Object.entries(scenarios)) {
      if (!r.error && r.loads !== 1) {
        failed = true
        console.log(`${name}, ${scenario}: expected B's '/' on the first load`)
      }
      if (!r.error && r.errors.length > 0) {
        failed = true
        console.log(`${name}, ${scenario}: expected no errors online`)
      }
    }
if (FROM)
  for (const [name, scenarios] of Object.entries(results))
    for (const [scenario, r] of Object.entries(scenarios))
      if (!r.error && (r.loads ?? r.loadsAfterAppReload) === null) {
        failed = true
        console.log(`${name}, ${scenario}: B never reached '/'`)
      }
process.exitCode = failed ? 1 : 0
