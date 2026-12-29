// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isPagePicture, isPublicPage, mayTakeOver, networkFirst, pageFiles } from './rules'

const origin = 'https://banked.bnjmn.ws'
const at = (path: string) => new URL(path, origin)
const navigate = { mode: 'navigate', method: 'GET' }

describe('which requests are fetched fresh', () => {
  it('takes every public page, and none of the app’s addresses', () => {
    for (const path of ['/', '/faq', '/privacy', '/flip-7-scoring', '/flip-7-score-sheet', '/flip-7-score-calculator'])
      expect(isPublicPage(navigate, at(path), origin)).toBe(true)
    for (const path of ['/app', '/app/round', '/app/hand?player=a', '/setup', '/hands/a', '/history/g1', '/players/p'])
      expect(isPublicPage(navigate, at(path), origin)).toBe(false)
  })

  it('takes only navigations on this site', () => {
    expect(isPublicPage({ mode: 'cors', method: 'GET' }, at('/'), origin)).toBe(false)
    expect(isPublicPage({ mode: 'navigate', method: 'POST' }, at('/'), origin)).toBe(false)
    expect(isPublicPage(navigate, new URL('https://example.com/'), origin)).toBe(false)
  })

  it('takes the landing page’s pictures, not its clips or the chunks', () => {
    expect(isPagePicture({ method: 'GET' }, at('/landing/round.webp'), origin)).toBe(true)
    expect(isPagePicture({ method: 'GET' }, at('/landing/clips/scan.webm'), origin)).toBe(false)
    expect(isPagePicture({ method: 'GET' }, at('/landing/clips/scan.webp'), origin)).toBe(false)
    expect(isPagePicture({ method: 'GET' }, at('/assets/Landing-abc.js'), origin)).toBe(false)
    expect(isPagePicture({ method: 'GET' }, new URL('https://example.com/landing/round.webp'), origin)).toBe(false)
  })
})

describe('the precached file for a public page', () => {
  it('is found as the precache’s own route finds it', () => {
    expect(pageFiles('/')).toEqual(['/index.html'])
    expect(pageFiles('/faq')).toEqual(['/faq.html', '/faq'])
    expect(pageFiles('/faq.html')).toEqual(['/faq.html'])
    expect(pageFiles('/guides/')).toEqual(['/guides/index.html'])
  })
})

describe('taking over at once', () => {
  it('is allowed with no window open, or only public pages', () => {
    expect(mayTakeOver([])).toBe(true)
    expect(mayTakeOver([`${origin}/`, `${origin}/faq`, `${origin}/privacy?x=1`])).toBe(true)
  })

  it('is refused while any window of the app is open, on any of its addresses', () => {
    expect(mayTakeOver([`${origin}/`, `${origin}/app`])).toBe(false)
    expect(mayTakeOver([`${origin}/app/hand?player=a`])).toBe(false)
    expect(mayTakeOver([`${origin}/faq`, `${origin}/setup`])).toBe(false)
    expect(mayTakeOver([`${origin}/players/p1`])).toBe(false)
  })
})

describe('network first', () => {
  const page = (body: string, status = 200) => new Response(body, { status })
  const never = () => new Promise<void>(() => {})
  const now = () => Promise.resolve()
  const text = async (response: Promise<Response>) => (await response).text()

  it('serves the network’s answer when it comes in time', async () => {
    let asked = false
    const cached = async () => {
      asked = true
      return page('cached')
    }
    expect(await text(networkFirst(Promise.resolve(page('fresh')), cached, 3000, never))).toBe('fresh')
    expect(asked).toBe(false)
  })

  it('serves a missing page’s 404 as it is', async () => {
    const response = await networkFirst(Promise.resolve(page('gone', 404)), async () => page('cached'), 3000, never)
    expect(response.status).toBe(404)
  })

  it('serves the cached copy offline', async () => {
    expect(
      await text(networkFirst(Promise.reject(new TypeError('offline')), async () => page('cached'), 3000, never)),
    ).toBe('cached')
  })

  it('serves the cached copy for a server error', async () => {
    expect(await text(networkFirst(Promise.resolve(page('oops', 503)), async () => page('cached'), 3000, never))).toBe(
      'cached',
    )
  })

  it('serves the cached copy when the network is too slow', async () => {
    expect(await text(networkFirst(new Promise<Response>(() => {}), async () => page('cached'), 3000, now))).toBe(
      'cached',
    )
  })

  it('waits for the network when there is no copy', async () => {
    let answer: (response: Response) => void = () => {}
    const network = new Promise<Response>((resolve) => {
      answer = resolve
    })
    const served = networkFirst(network, async () => undefined, 3000, now)
    answer(page('late'))
    expect(await text(served)).toBe('late')
  })

  it('fails as the network failed when there is no copy', async () => {
    const failed = new TypeError('offline')
    await expect(networkFirst(Promise.reject(failed), async () => undefined, 3000, never)).rejects.toBe(failed)
    expect((await networkFirst(Promise.resolve(page('oops', 500)), async () => undefined, 3000, never)).status).toBe(
      500,
    )
  })

  it('times out after the time given', async () => {
    const waited: number[] = []
    const wait = (ms: number) => {
      waited.push(ms)
      return Promise.resolve()
    }
    await networkFirst(new Promise<Response>(() => {}), async () => page('cached'), 1234, wait)
    expect(waited).toEqual([1234])
  })
})
