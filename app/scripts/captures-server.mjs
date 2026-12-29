// The phone server's capture endpoint: the entry screen sends camera frames and
// what it read of them, to grow the test and training sets. Only
// scripts/serve-phone.mjs mounts it, so no other server answers it, and the
// page turns capture on only when this answers.
//
//   GET   /api/captures                      status: { enabled, count, bytes, limitBytes, sampling }
//   PUT   /api/captures/<id>.jpg?event=<e>   the full camera frame (JPEG)
//   PUT   /api/captures/<id>.json            its metadata (merged into any already there)
//   PATCH /api/captures/<id>.json            more metadata later: the verdict, the label
//
// Files go to <dir>/<YYYY-MM-DD>/<id>.jpg and .json, the date taken from the
// id (YYYYMMDD-...). Once the folder holds limitBytes, sampled frames
// (event=sample) are refused; locks, saves and verdicts still go through.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ID = /^(\d{4})(\d{2})(\d{2})-[\w-]{1,60}$/
const MAX_JPEG = 20 * 1024 * 1024
const MAX_JSON = 1024 * 1024

function folderBytes(dir) {
  let bytes = 0
  let count = 0
  if (!existsSync(dir)) return { bytes, count }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = folderBytes(path)
      bytes += inner.bytes
      count += inner.count
    } else {
      bytes += statSync(path).size
      if (entry.name.endsWith('.jpg')) count += 1
    }
  }
  return { bytes, count }
}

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

export function capturesMiddleware({ dir, limitBytes }) {
  const totals = folderBytes(dir)

  function status() {
    return { enabled: true, count: totals.count, bytes: totals.bytes, limitBytes, sampling: totals.bytes < limitBytes }
  }

  function send(res, code, body) {
    res.statusCode = code
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }

  function write(path, data) {
    const before = existsSync(path) ? statSync(path).size : 0
    writeFileSync(path, data)
    totals.bytes += data.length - before
  }

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x')
      const name = url.pathname.replace(/^\/+/, '')
      if (name === '' && req.method === 'GET') return send(res, 200, status())
      const match = /^(.+)\.(jpg|json)$/.exec(name)
      const id = match?.[1] ?? ''
      const date = ID.exec(id)
      if (!match || !date) return send(res, 404, { error: 'not found' })
      const folder = join(dir, `${date[1]}-${date[2]}-${date[3]}`)
      const path = join(folder, `${id}.${match[2]}`)

      if (match[2] === 'jpg' && req.method === 'PUT') {
        const event = url.searchParams.get('event')
        if (event === 'sample' && totals.bytes >= limitBytes) {
          req.resume()
          return send(res, 507, { error: 'capture folder is full', ...status() })
        }
        const body = await readBody(req, MAX_JPEG)
        if (body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8) return send(res, 400, { error: 'not a JPEG' })
        mkdirSync(folder, { recursive: true })
        const isNew = !existsSync(path)
        write(path, body)
        if (isNew) totals.count += 1
        return send(res, 200, status())
      }

      if (match[2] === 'json' && (req.method === 'PUT' || req.method === 'PATCH')) {
        const update = JSON.parse((await readBody(req, MAX_JSON)).toString('utf8'))
        if (typeof update !== 'object' || update === null || Array.isArray(update))
          return send(res, 400, { error: 'expected an object' })
        const existing = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
        if (req.method === 'PATCH' && !existing) return send(res, 404, { error: 'no such capture' })
        mkdirSync(folder, { recursive: true })
        write(path, Buffer.from(`${JSON.stringify({ ...existing, ...update }, null, 2)}\n`))
        return send(res, 200, status())
      }

      return send(res, 405, { error: 'method not allowed' })
    } catch (e) {
      return send(res, e.status ?? 400, { error: e.message })
    }
  }
}
