import { describe, expect, it } from 'vitest'
import { appStart, landingRedirect } from './boot'

describe('appStart', () => {
  it('starts every load of the app on its Home, keeping the query', () => {
    expect(appStart('/app', '')).toBe('/app')
    expect(appStart('/app/standings', '')).toBe('/app')
    expect(appStart('/app/hand', '?player=tom&fakeCamera=/a.jpg')).toBe('/app?player=tom&fakeCamera=/a.jpg')
  })

  it('takes the old paths to Home', () => {
    for (const path of ['/hand', '/standings', '/round-done', '/hands/maya', '/game-over', '/history/g1'])
      expect(appStart(path, '?x=1'), path).toBe('/app?x=1')
  })

  it('takes Setup (the New game shortcut) to Home, asked to start a new game', () => {
    expect(appStart('/app/setup', '')).toBe('/app?start=new')
    expect(appStart('/setup', '?x=1')).toBe('/app?x=1&start=new')
  })
})

describe('landingRedirect', () => {
  it('leaves a browser visitor on the page they opened', () => {
    expect(landingRedirect('/', '', false)).toBeNull()
    expect(landingRedirect('/privacy', '', false)).toBeNull()
  })

  it('sends an installed app on / straight to the app', () => {
    expect(landingRedirect('/', '?a=1', true)).toBe('/app?a=1')
  })

  it('shows an installed app the other public pages, such as Privacy', () => {
    expect(landingRedirect('/privacy', '', true)).toBeNull()
  })
})
