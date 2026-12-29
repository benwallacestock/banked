// Builds the app and serves it over HTTPS on this Mac's network addresses, so
// a phone on the same Wi-Fi (or VPN) can open the app and scan: browsers only
// allow the camera on a secure page. Run with `pnpm phone`.
//
// The certificate is self-signed, made with openssl into .cert/ and remade
// when the Mac's addresses change, so the phone shows a warning to tap
// through once. Model files are served straight from public/models/, so a
// model copied there while this runs is picked up on the next reload.
//
// It builds in the 'phone' mode, in which the page keeps no service worker
// and removes one an earlier build left (see vite.config.ts), and it sends
// the page and the service worker's files with no-store, so a reload always
// runs the build this server has. The build's stamp (time and commit) is
// printed at start and shows at the foot of Home.
//
// It also takes captures from the entry screen (scripts/captures-server.mjs):
// frames and what the page read of them, written to BANKED_CAPTURES
// (default: data/captures/ at the top of the checkout), with sampled frames
// stopping once that folder holds BANKED_CAPTURES_LIMIT_GB (default 2).
//
// And it serves the test options' Run benchmark (scripts/benchmark-server.mjs):
// the fixed frames from BANKED_BENCHMARK_FRAMES (default:
// data/benchmark-frames/, written by training's banked-bench-frames), and
// each run's result written to BANKED_BENCHMARKS (default: data/benchmarks/).
import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, preview } from 'vite'
import { benchmarkMiddleware } from './benchmark-server.mjs'
import { capturesMiddleware } from './captures-server.mjs'

const PORT = Number(process.env.PORT ?? 5443)
const root = fileURLToPath(new URL('..', import.meta.url))
const certDir = join(root, '.cert')
const modelsDir = join(root, 'public', 'models')
// Other exports to try on the phone with ?model=<folder> (src/scan/phoneOptions.ts),
// each a folder holding banked-nano.onnx: gitignored, like all data.
const altModelsDir = resolve(process.env.BANKED_PHONE_MODELS ?? join(root, '..', 'data', 'phone-models'))
const capturesDir = resolve(process.env.BANKED_CAPTURES ?? join(root, '..', 'data', 'captures'))
const capturesLimit = Number(process.env.BANKED_CAPTURES_LIMIT_GB ?? 2) * 1024 ** 3
const benchmarkFrames = resolve(process.env.BANKED_BENCHMARK_FRAMES ?? join(root, '..', 'data', 'benchmark-frames'))
const benchmarks = resolve(process.env.BANKED_BENCHMARKS ?? join(root, '..', 'data', 'benchmarks'))

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address)
}

function localName() {
  try {
    return `${execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim()}.local`
  } catch {
    return `${hostname().replace(/\.local$/, '')}.local`
  }
}

// A self-signed certificate naming every address the phone might use.
function certificate(names, ips) {
  const key = join(certDir, 'key.pem')
  const cert = join(certDir, 'cert.pem')
  const wanted = [...names.map((n) => `DNS:${n}`), ...ips.map((ip) => `IP:${ip}`)].join(',')
  const stamp = join(certDir, 'names.txt')
  if (existsSync(cert) && existsSync(key) && existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) {
    return { key: readFileSync(key), cert: readFileSync(cert) }
  }
  mkdirSync(certDir, { recursive: true })
  const config = join(certDir, 'openssl.cnf')
  writeFileSync(
    config,
    [
      '[req]',
      'distinguished_name = dn',
      'x509_extensions = ext',
      'prompt = no',
      '[dn]',
      'CN = banked dev server',
      '[ext]',
      `subjectAltName = ${wanted}`,
      'keyUsage = digitalSignature, keyEncipherment',
      'extendedKeyUsage = serverAuth',
      'basicConstraints = CA:FALSE',
      '',
    ].join('\n'),
  )
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '397',
      '-keyout',
      key,
      '-out',
      cert,
      '-config',
      config,
    ],
    {
      stdio: 'ignore',
    },
  )
  writeFileSync(stamp, wanted)
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

// Serves /models/* from public/models/ as it is now, not as it was at build time,
// and /models-alt/* from the phone-models folder.
// And takes captures from the entry screen at /api/captures, and serves the
// benchmark at /api/benchmark.
// The page (index.html, and the routes that serve it) and the service
// worker's files are never kept by the browser or any cache between.
const NO_STORE = /^\/(?:[^.]*|.*\.html|sw\.js|registerSW\.js|workbox-[^/]*\.js|manifest\.webmanifest|build\.json)$/

// A folder's files as they are now, never anything outside it.
function serveFiles(dir) {
  return (req, res) => {
    const name = normalize(decodeURIComponent((req.url ?? '/').split('?')[0])).replace(/^(\.\.[/\\])+/, '')
    const file = join(dir, name)
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404
      res.end('not found')
      return
    }
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Length', statSync(file).size)
    res.setHeader('Cache-Control', 'no-cache')
    createReadStream(file).pipe(res)
  }
}

const liveModels = {
  name: 'banked-live-models',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (NO_STORE.test((req.url ?? '/').split('?')[0])) {
        // Vite's page middleware sets no-cache after this runs; hold no-store.
        const setHeader = res.setHeader.bind(res)
        res.setHeader = (name, value) => setHeader(name, name.toLowerCase() === 'cache-control' ? 'no-store' : value)
        res.setHeader('Cache-Control', 'no-store')
      }
      next()
    })
    server.middlewares.use('/models', serveFiles(modelsDir))
    server.middlewares.use('/models-alt', serveFiles(altModelsDir))
    server.middlewares.use('/api/captures', capturesMiddleware({ dir: capturesDir, limitBytes: capturesLimit }))
    server.middlewares.use(
      '/api/benchmark',
      benchmarkMiddleware({ framesDir: benchmarkFrames, resultsDir: benchmarks }),
    )
  },
}

const ips = lanAddresses()
const local = localName()
const https = certificate(['localhost', local], ['127.0.0.1', ...ips])

await build({ root, mode: 'phone', logLevel: 'warn' })
const stamp = JSON.parse(readFileSync(join(root, 'dist', 'build.json'), 'utf8'))
const server = await preview({
  root,
  mode: 'phone',
  plugins: [liveModels],
  preview: { host: true, port: PORT, strictPort: true, https, allowedHosts: [local] },
})

// The shipped models (src/scan/models.ts): the big one and the small one.
const shipped = ['banked-nano.onnx', 'banked-small.onnx'].map((file) => join(modelsDir, file))
const lines = [
  '',
  'The app, over HTTPS for a phone on the same network (the landing page is at /):',
  ...ips.map((ip) => `  https://${ip}:${PORT}/app`),
  `  https://${local}:${PORT}/app`,
  '',
  shipped.every((file) => existsSync(file))
    ? `Models: ${shipped.join(' (big), ')} (small)`
    : `Models: missing from ${modelsDir}/ (banked-nano.onnx, banked-small.onnx); copy them there and reload the page.`,
  `Other models (?model=<folder>): ${altModelsDir}`,
  `Build: ${stamp.time} · ${stamp.commit} (shown at the foot of Home and in every capture)`,
  `Captures: ${capturesDir} (sampled frames stop at ${capturesLimit / 1024 ** 3} GB)`,
  existsSync(join(benchmarkFrames, 'manifest.json'))
    ? `Benchmark: frames from ${benchmarkFrames}, results to ${benchmarks}`
    : `Benchmark: no frames in ${benchmarkFrames} (training's banked-bench-frames writes them); results to ${benchmarks}`,
  'The certificate is self-signed: tap through the warning once (see app/README.md). Ctrl+C stops the server.',
  '',
]
console.log(lines.join('\n'))
process.on('SIGINT', () => server.close().then(() => process.exit(0)))
