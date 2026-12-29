import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { benchmarkMiddleware, resultPath } from './benchmark-server.mjs'

let dir
let server
let base

function result(fields = {}) {
  return { kind: 'banked-benchmark', version: 1, id: '20261220-153012-482-k3f9', configs: [], ...fields }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bench-'))
  const framesDir = join(dir, 'frames')
  mkdirSync(join(framesDir, '640x384'), { recursive: true })
  writeFileSync(join(framesDir, 'manifest.json'), JSON.stringify({ kind: 'banked-benchmark-frames', frames: [] }))
  writeFileSync(join(framesDir, '640x384', 'f1.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  writeFileSync(join(dir, 'secret.json'), '{"no": true}')
  const middleware = benchmarkMiddleware({ framesDir, resultsDir: join(dir, 'results') })
  server = createServer((req, res) => {
    req.url = req.url.replace(/^\/api\/benchmark/, '')
    middleware(req, res)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${server.address().port}/api/benchmark`
})

afterEach(async () => {
  await new Promise((done) => server.close(done))
})

describe('the phone server’s benchmark route', () => {
  it('serves the manifest and the frames, and nothing outside the frames folder', async () => {
    const manifest = await fetch(`${base}/manifest.json`)
    expect(manifest.status).toBe(200)
    expect(manifest.headers.get('content-type')).toBe('application/json')
    expect((await manifest.json()).kind).toBe('banked-benchmark-frames')
    const frame = await fetch(`${base}/640x384/f1.png`)
    expect(frame.status).toBe(200)
    expect(frame.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await frame.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
    for (const path of ['/../secret.json', '/%2e%2e/secret.json', '/640x384/../../secret.json', '/f1.png']) {
      expect((await fetch(`${base}${path}`)).status).toBe(404)
    }
  })

  it('says what to run when the laptop has no frames', async () => {
    const middleware = benchmarkMiddleware({ framesDir: join(dir, 'none'), resultsDir: join(dir, 'results') })
    const other = createServer((req, res) => middleware(req, res))
    await new Promise((done) => other.listen(0, '127.0.0.1', done))
    try {
      const res = await fetch(`http://127.0.0.1:${other.address().port}/manifest.json`)
      expect(res.status).toBe(404)
      expect((await res.json()).error).toMatch(/banked-bench-frames/)
    } finally {
      await new Promise((done) => other.close(done))
    }
  })

  it('writes each result to a file of its own, named by its id, never over another', async () => {
    const post = (body) => fetch(`${base}/results`, { method: 'POST', body: JSON.stringify(body) })
    const res = await post(result())
    expect(res.status).toBe(200)
    const { saved } = await res.json()
    expect(saved).toBe(join(dir, 'results', '20261220-153012-482-k3f9.json'))
    expect(JSON.parse(readFileSync(saved, 'utf8'))).toEqual(result())
    expect((await post(result())).status).toBe(409)
    expect((await post(result({ id: '20261220-153013-001-abcd' }))).status).toBe(200)
    expect(readdirSync(join(dir, 'results')).sort()).toEqual([
      '20261220-153012-482-k3f9.json',
      '20261220-153013-001-abcd.json',
    ])
  })

  it('refuses anything that is not a result', async () => {
    const post = (body) => fetch(`${base}/results`, { method: 'POST', body })
    expect((await post(JSON.stringify(result({ id: '../../escape' })))).status).toBe(400)
    expect((await post(JSON.stringify({ id: '20261220-153012-482-k3f9' }))).status).toBe(400)
    expect((await post('not json')).status).toBe(400)
    expect((await fetch(`${base}/manifest.json`, { method: 'PUT', body: '{}' })).status).toBe(405)
    expect(existsSync(join(dir, 'results'))).toBe(false)
  })
})

describe('resultPath', () => {
  it('names a result by its id only when the id is one the page makes', () => {
    expect(resultPath('/r', result())).toBe(join('/r', '20261220-153012-482-k3f9.json'))
    expect(resultPath('/r', result({ id: 'x/../../y' }))).toBeNull()
    expect(resultPath('/r', result({ kind: 'other' }))).toBeNull()
    expect(resultPath('/r', null)).toBeNull()
  })
})
