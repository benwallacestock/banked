import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialState, reducer } from '../game'
import { renderApp } from '../test/helpers'
import { resetKeepScores } from './persist'
import { resetUpdate, updateReady } from './update'

afterEach(() => {
  cleanup()
  resetUpdate()
  resetKeepScores()
  vi.unstubAllGlobals()
})

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const playing = () => reducer(initialState(), { type: 'begin', players, camera: false, target: 200, id: 'g1', at: 1 })

describe('a new version', () => {
  it('is offered on Home and applied only when Reload is pressed', async () => {
    renderApp('/')
    expect(screen.queryByRole('region', { name: 'Update' })).toBeNull()
    const apply = vi.fn(async () => {})
    act(() => updateReady(apply))
    expect(screen.getByRole('region', { name: 'Update' }).textContent).toMatch(/A new version is ready/)
    expect(apply).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reload' })))
    expect(apply).toHaveBeenCalledOnce()
  })

  it('is not offered in the middle of a game', () => {
    renderApp('/hand', playing())
    act(() => updateReady(async () => {}))
    expect(screen.queryByRole('region', { name: 'Update' })).toBeNull()
  })
})

describe('the New game shortcut', () => {
  it('opens Setup when no game is in progress', async () => {
    const view = renderApp('/?start=new')
    await screen.findByRole('heading', { name: /New game|Players|Setup/ })
    expect(view.router.state.location.pathname).toBe('/setup')
  })

  it('asks first when a game is in progress', async () => {
    const view = renderApp('/?start=new', playing())
    expect(await screen.findByRole('alertdialog', { name: 'Start a new game?' })).toBeTruthy()
    expect(view.router.state.location.pathname).toBe('/')
    expect(view.router.state.location.search).toBe('')
  })
})

describe('keeping the scores', () => {
  it('asks the browser to keep storage once, when the first hand is saved', async () => {
    const persist = vi.fn(async () => true)
    const persisted = vi.fn(async () => false)
    vi.stubGlobal('navigator', { ...navigator, storage: { persist, persisted } })
    const view = renderApp('/hand?player=a', playing())
    await view.user.click(await screen.findByRole('button', { name: '12' }))
    expect(persisted).not.toHaveBeenCalled()
    await view.user.click(screen.getByRole('button', { name: /^Save/ }))
    await vi.waitFor(() => expect(persist).toHaveBeenCalledOnce())
    await view.user.click(await screen.findByRole('button', { name: /^Ben, to enter/ }))
    await view.user.click(await screen.findByRole('button', { name: '9' }))
    await view.user.click(screen.getByRole('button', { name: /^Save/ }))
    expect(persist).toHaveBeenCalledOnce()
  })
})
