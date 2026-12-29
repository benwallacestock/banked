import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallButton } from '../components/Install'
import { type Hand, initialState, reducer } from '../game'
import { recordGame } from '../history'
import { INSTALL_ROW_KEY } from '../screens/Home'
import { renderApp } from '../test/helpers'
import { installHelp, resetInstall } from './install'

afterEach(() => {
  cleanup()
  resetInstall()
})

// The browser's install offer, answered with `outcome`.
function offer(outcome: 'accepted' | 'dismissed') {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => {}),
    userChoice: Promise.resolve({ outcome }),
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

const install = () => screen.getByRole('button', { name: 'Install on your phone' })

describe('InstallButton', () => {
  it('shows the browser install sheet, and goes once it is installed', async () => {
    render(<InstallButton />)
    const event = offer('accepted')
    expect(event.defaultPrevented).toBe(true)
    await act(async () => fireEvent.click(install()))
    expect(event.prompt).toHaveBeenCalledOnce()
    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(screen.queryByRole('button', { name: 'Install on your phone' })).toBeNull()
  })

  it('stays after a dismissed sheet, and then says what to do by hand', async () => {
    render(<InstallButton />)
    const event = offer('dismissed')
    await act(async () => fireEvent.click(install()))
    expect(event.prompt).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
    // The offer is spent: the next press shows the steps.
    await act(async () => fireEvent.click(install()))
    expect(event.prompt).toHaveBeenCalledOnce()
    expect(await screen.findByRole('dialog')).toBeTruthy()
  })

  it('says what this browser can do when it has no install sheet', async () => {
    render(<InstallButton />)
    await act(async () => fireEvent.click(install()))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.querySelectorAll('li').length).toBeGreaterThan(0)
    expect(dialog.querySelectorAll('li').length).toBeLessThanOrEqual(3)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Done' })))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('installHelp', () => {
  const ua = {
    iphoneSafari:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    iphoneChrome:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
    ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    androidFirefox: 'Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
    androidChrome:
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
    macSafari:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    macChrome:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
  }

  it('gives each browser its own steps, three at most', () => {
    expect(installHelp(ua.iphoneSafari).steps.join(' ')).toMatch(/Share.*Add to Home Screen/)
    expect(installHelp(ua.iphoneChrome).steps.join(' ')).toMatch(/open this page in Safari/)
    expect(installHelp(ua.ipad, 5).steps.join(' ')).toMatch(/Add to Home Screen/)
    expect(installHelp(ua.androidFirefox).steps.join(' ')).toMatch(/Add app to Home screen/)
    expect(installHelp(ua.androidChrome).steps.join(' ')).toMatch(/Install app/)
    expect(installHelp(ua.macSafari).steps.join(' ')).toMatch(/File, then Add to Dock/)
    expect(installHelp(ua.macChrome).steps.join(' ')).toMatch(/Install page as app/)
    expect(installHelp(ua.edge).steps.join(' ')).toMatch(/Install this site as an app/)
    for (const agent of Object.values(ua)) expect(installHelp(agent).steps.length).toBeLessThanOrEqual(3)
  })

  it('sends desktop Firefox to the phone, with the address', () => {
    const help = installHelp(ua.macFirefox)
    expect(help.steps.join(' ')).toMatch(/cannot install/)
    expect(help.address).toBe(true)
  })
})

describe("Home's install row", () => {
  const players = [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Ben' },
  ]
  const hand = (...cards: Hand['cards']): Hand => ({ cards, bust: false })
  function finished() {
    let state = reducer(initialState(), { type: 'begin', players, camera: false, target: 30, id: 'g1', at: 1 })
    state = reducer(state, { type: 'saveHand', playerId: 'a', hand: hand('n12', 'n11', 'n10') })
    return reducer(state, { type: 'saveHand', playerId: 'b', hand: hand('n1') }).game
  }
  const row = () => screen.queryByRole('region', { name: 'Install' })

  async function home(before?: (storage: Storage) => void) {
    const view = renderApp('/history/players')
    recordGame(view.storage, finished(), 2)
    before?.(view.storage)
    await act(() => view.router.navigate('/'))
    await screen.findByText('Works offline. Scores are saved on this device only.')
    return view
  }

  it('is not offered before a game has finished', () => {
    renderApp('/')
    expect(row()).toBeNull()
  })

  it('is offered after the first finished game, and never again once dismissed', async () => {
    const view = await home()
    expect(row()?.textContent).toMatch(/Install Banked for quicker starts and offline play/)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Not now' })))
    expect(row()).toBeNull()
    expect(view.storage.getItem(INSTALL_ROW_KEY)).toBe('dismissed')
  })

  it('is not offered once dismissed before', async () => {
    await home((storage) => storage.setItem(INSTALL_ROW_KEY, 'dismissed'))
    expect(row()).toBeNull()
  })

  it('goes, and stays gone, once the app is installed', async () => {
    const view = await home()
    expect(row()).toBeTruthy()
    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(row()).toBeNull()
    expect(view.storage.getItem(INSTALL_ROW_KEY)).toBe('installed')
  })
})
