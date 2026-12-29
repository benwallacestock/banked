import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { type Hand, initialState, reducer } from '../game'
import { HISTORY_KEY as APP_HISTORY_KEY, recordGame } from '../history'
import { STORAGE_KEY, save } from '../storage'
import { memoryStorage } from '../test/helpers'
import { GAME_KEY, HISTORY_KEY, hasData } from './hasData'
import { Landing } from './Landing'
import { LOADERS } from './loaders'
import Preview from './Preview'
import { CONTACT_EMAIL, OWNER, Privacy } from './Privacy'
import { PAGES } from './pages'

afterEach(cleanup)

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })

function playing() {
  return reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1', at: 1 })
}

function finished() {
  let state = playing()
  state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
  return reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n1') })
}

// The ways into the app.
const primary = () =>
  screen
    .getAllByRole('link')
    .filter((a) => a.getAttribute('href') === '/app')
    .map((a) => a.textContent)

describe('Landing', () => {
  it('opens the app for a first visit', () => {
    render(<Landing storage={memoryStorage()} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Show it the hand.It does the sums.')
    expect(primary()).toEqual(['Open the app', 'Open the app', 'Open the app'])
    for (const link of screen.getAllByRole('link', { name: 'Open the app' }))
      expect(link.getAttribute('href')).toBe('/app')
  })

  it('says Continue to the app to a visitor with a game in progress', () => {
    const storage = memoryStorage()
    save(playing(), storage)
    render(<Landing storage={storage} />)
    expect(primary()).toEqual(['Open the app', 'Continue to the app', 'Continue to the app'])
  })

  it('says Continue to the app to a visitor with history', () => {
    const storage = memoryStorage()
    recordGame(storage, finished().game, 2)
    render(<Landing storage={storage} />)
    expect(primary()).toEqual(['Open the app', 'Continue to the app', 'Continue to the app'])
  })

  it('says Open the app once on a phone: the header leaves its button out under 800px, on the home page only', () => {
    const header = () => document.querySelector('header a[href="/app"]')!
    render(<Landing storage={memoryStorage()} />)
    expect(header().className).toContain('max-[800px]:invisible')
    cleanup()
    render(<Privacy />)
    expect(header().className).not.toContain('max-[800px]:invisible')
  })

  it('has the buttons, then the clip, then the worked hand, in the order a phone shows them', () => {
    render(<Landing storage={memoryStorage()} />)
    const hero = screen.getByRole('region', { name: /Show it the hand/ })
    const install = within(hero).getByRole('button', { name: 'Install on your phone' })
    const clip = within(hero).getByRole('img', { name: 'Four cards locked at 31 for Tom' })
    const hand = within(hero).getByText('A worked hand: 12, 9, 6 and +4 make 31, banked.')
    const tryHand = within(hero).getByRole('link', { name: 'Try a hand' })
    const follows = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(install, clip)).toBe(true)
    expect(follows(clip, hand)).toBe(true)
    expect(follows(screen.getByText(/^27, \+4/), tryHand)).toBe(true)
  })

  it('shows how to install when the browser offers no prompt', async () => {
    render(<Landing storage={memoryStorage()} />)
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Install on your phone' })[0]!))
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('shows the worked hand banked', () => {
    render(<Landing storage={memoryStorage()} />)
    expect(screen.getByText('A worked hand: 12, 9, 6 and +4 make 31, banked.')).toBeTruthy()
    expect(screen.getByText('31').className).toMatch(/text-ok/)
  })

  it('opens the example on demand and scores the multiplier, seven numbers and a pair', async () => {
    render(<Landing storage={memoryStorage()} />)
    expect(screen.queryByRole('button', { name: '×2' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: 'Try a hand' }))
    const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    const score = await screen.findByRole('status')
    expect(score.textContent).toContain('31')
    tap('×2')
    expect(score.textContent).toContain('58')
    for (const card of ['3', '5', '8', '11']) tap(card)
    expect(score.textContent).toContain('127')
    expect(score.textContent).toContain('+15 bonus')
    tap('9')
    expect(score.textContent).toContain('Two 9s · scores 0')
    tap('Clear')
    expect(score.textContent).toContain('No cards picked yet')
  })

  it('offers just the two ways to enter a hand, with a poster and both video formats', () => {
    const { container } = render(<Preview visible={false} />)
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => button.hasAttribute('aria-pressed'))
        .map((button) => button.textContent),
    ).toEqual(['Scan', 'Tap'])
    for (const name of ['Scan', 'Tap']) {
      fireEvent.click(screen.getByRole('button', { name }))
      const video = container.querySelector('video')!
      const path = `/landing/clips/${name.toLowerCase()}`
      expect(video.getAttribute('poster')).toBe(`${path}.webp`)
      expect([...video.querySelectorAll('source')].map((source) => source.getAttribute('src'))).toEqual([
        `${path}.webm`,
        `${path}.mp4`,
      ])
      for (const ext of ['webp', 'webm', 'mp4']) expect(existsSync(`public${path}.${ext}`)).toBe(true)
    }
  })

  it('lets the keyboard reach the strip of screens', () => {
    render(<Landing storage={memoryStorage()} />)
    const strip = screen.getByRole('region', { name: 'Screens from the app' })
    expect(strip.tabIndex).toBe(0)
    for (const img of strip.querySelectorAll('img')) {
      expect(img.getAttribute('width')).toBeTruthy()
      expect(img.getAttribute('loading')).toBe('lazy')
    }
  })

  it('tours the app in the order a game goes, the round first, each picture in public/', () => {
    render(<Landing storage={memoryStorage()} />)
    const strip = screen.getByRole('region', { name: 'Screens from the app' })
    const srcs = [...strip.querySelectorAll('img')].map((img) => img.getAttribute('src'))
    expect(srcs).toEqual([
      '/landing/round.webp',
      '/landing/scan.webp',
      '/landing/game-over.webp',
      '/landing/player.webp',
    ])
    for (const src of srcs) expect(existsSync(`public${src}`), String(src)).toBe(true)
    expect(strip.querySelectorAll('figcaption')).toHaveLength(srcs.length)
  })

  it('gives every picture alt text', () => {
    render(<Landing storage={memoryStorage()} />)
    for (const img of screen.getAllByRole('img')) {
      expect(img.getAttribute('alt') ?? img.getAttribute('aria-label')).toBeTruthy()
    }
  })
})

describe('privacy', () => {
  it('promises nothing leaves the device, and links the privacy page', () => {
    render(<Landing storage={memoryStorage()} />)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/Nothing leaves your device\./)
    expect(text).toMatch(/nothing is uploaded, and there is no server/)
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('/privacy')
  })

  it('has a short privacy page: nothing collected, Cloudflare as host, who runs it', () => {
    render(<Privacy />)
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeTruthy()
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/Everything stays on your device/)
    expect(text).toMatch(/No picture leaves it/)
    expect(text).toMatch(/No accounts, no analytics, no cookies and no ads/)
    expect(text).toMatch(/served by Cloudflare/)
    expect(text).toContain(OWNER)
    expect(screen.getByRole('link', { name: CONTACT_EMAIL }).getAttribute('href')).toBe(`mailto:${CONTACT_EMAIL}`)
    expect(text).not.toMatch(/shar|retention|R2|months/i)
  })
})

describe('hasData', () => {
  it('reads the keys the app writes', () => {
    expect(GAME_KEY).toBe(STORAGE_KEY)
    expect(HISTORY_KEY).toBe(APP_HISTORY_KEY)
  })

  it('is false for nothing, an unstarted game or unreadable data', () => {
    expect(hasData(undefined)).toBe(false)
    const storage = memoryStorage()
    expect(hasData(storage)).toBe(false)
    save(initialState(), storage)
    expect(hasData(storage)).toBe(false)
    storage.setItem(HISTORY_KEY, '{not json')
    expect(hasData(storage)).toBe(false)
  })
})

// Every module a file pulls in through static imports (dynamic import() is
// a separate chunk and not followed; import type is erased, and not either).
function staticImports(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  const source = readFileSync(file, 'utf8')
  for (const [, spec = ''] of source.matchAll(/^\s*(?:import|export)\s(?!type\s)[^'"]*?from\s+'([^']+)'/gm)) {
    if (!spec.startsWith('.')) {
      seen.add(spec)
      continue
    }
    const base = join(dirname(file), spec)
    // A file, not a folder: on a case-insensitive disk './App' finds src/app/.
    const found = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find(
      (f) => existsSync(f) && statSync(f).isFile(),
    )
    if (found && /\.tsx?$/.test(found)) staticImports(found, seen)
  }
  return seen
}

const FORBIDDEN = (m: string) =>
  m.startsWith('scan/') ||
  m.startsWith('screens/') ||
  m.startsWith('onnxruntime') ||
  ['storage.ts', 'history.ts', 'game.ts', 'names.ts', 'App.tsx', 'app/GameContext.tsx'].includes(m)

const modulesOf = (file: string) => [...staticImports(file)].map((m) => (m.startsWith('src') ? relative('src', m) : m))

describe('the public pages’ chunks', () => {
  it('import none of the scanner, the app screens or its storage', () => {
    for (const file of ['src/landing/main.tsx', ...PAGES.map((p) => `src/landing/${p.module}.tsx`)])
      expect(modulesOf(file).filter(FORBIDDEN), file).toEqual([])
  })

  it('load each page on its own, not every page from the entry', () => {
    const entry = modulesOf('src/landing/main.tsx')
    for (const page of PAGES) expect(entry).not.toContain(`landing/${page.module}.tsx`)
    expect(Object.keys(LOADERS).sort()).toEqual(PAGES.map((p) => p.module).sort())
  })

  it('are not in the app’s entry, and the app is not in theirs', () => {
    const app = modulesOf('src/main.tsx')
    expect(app).toContain('App.tsx')
    expect(app.filter((m) => m.startsWith('landing/'))).toEqual([])
  })
})
