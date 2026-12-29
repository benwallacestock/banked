// The phone server's benchmark endpoint, for the phone build's Run benchmark
// (src/scan/benchmark.ts): the fixed frames it reads, and the result it sends
// back. Only scripts/serve-phone.mjs mounts it, so no other server answers it.
//
//   GET  /api/benchmark/manifest.json        the frames, their expected hands and the laptop's reads
//   GET  /api/benchmark/<size>/<name>.png    one frame (training's banked-bench-frames writes them)
//   POST /api/benchmark/results              a run's result: written to <resultsDir>/<id>.json
//
// The frames folder is data (photos of home), built by training's
// banked-bench-frames into data/benchmark-frames/ and never part of the
// build; results go to data/benchmarks/, beside data/captures/. Both are
// gitignored. Print a result with scripts/benchmark-table.mjs.
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, normalize } from 'node:path'

// A run's id, as the page makes it (capture.ts's captureId): "20261220-153012-482-k3f9".
const ID = /^\d{8}-\d{6}-\d{3}-[a-z0-9]{4}$/
const MAX_RESULT = 8 * 1024 * 1024

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

// Where a result goes: one file a run, named by its id, never over another.
export function resultPath(dir, result) {
  if (typeof result !== 'object' || result === null || result.kind !== 'banked-benchmark') return null
  if (typeof result.id !== 'string' || !ID.test(result.id)) return null
  return join(dir, `${result.id}.json`)
}

export function benchmarkMiddleware({ framesDir, resultsDir }) {
  function send(res, code, body) {
    res.statusCode = code
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x')
      const name = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '')

      if (name === 'results' && req.method === 'POST') {
        const result = JSON.parse((await readBody(req, MAX_RESULT)).toString('utf8'))
        const path = resultPath(resultsDir, result)
        if (!path) return send(res, 400, { error: 'not a benchmark result' })
        if (existsSync(path)) return send(res, 409, { error: 'a result with this id is already there' })
        mkdirSync(resultsDir, { recursive: true })
        writeFileSync(path, `${JSON.stringify(result, null, 1)}\n`)
        return send(res, 200, { saved: path })
      }

      if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' })
      if (name !== 'manifest.json' && !/^\d+x\d+\/[\w.-]+\.png$/.test(name))
        return send(res, 404, { error: 'not found' })
      const file = join(framesDir, name)
      if (!file.startsWith(framesDir) || !existsSync(file) || !statSync(file).isFile()) {
        return send(res, 404, {
          error:
            name === 'manifest.json'
              ? `No benchmark frames on the laptop (${framesDir}): run training's banked-bench-frames`
              : 'not found',
        })
      }
      res.statusCode = 200
      res.setHeader('Content-Type', name.endsWith('.png') ? 'image/png' : 'application/json')
      res.setHeader('Content-Length', statSync(file).size)
      res.setHeader('Cache-Control', 'no-store')
      createReadStream(file).pipe(res)
    } catch (e) {
      return send(res, e.status ?? 400, { error: e.message })
    }
  }
}
