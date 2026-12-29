import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initialState, reducer } from '../game'
import { load } from '../storage'
import { renderApp } from '../test/helpers'

// The real scanner against a stubbed camera: what a computer's browser gives.
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const players = [
  { id: 'a', name: 'Ana' },
  { id: 'b', name: 'Ben' },
]
const withCamera = () => reducer(initialState(), { type: 'begin', players, camera: true })

function camera(getUserMedia: () => Promise<MediaStream>) {
  const spy = vi.fn(getUserMedia)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia: spy } })
  return spy
}

describe('the camera on a computer', () => {
  it('asks for the back camera only as a preference, so a front webcam will do', async () => {
    const spy = camera(() => new Promise(() => {}))
    renderApp('/hand', withCamera())
    await vi.waitFor(() => expect(spy).toHaveBeenCalled())
    const video = (spy.mock.calls[0] as unknown as [MediaStreamConstraints])[0].video as MediaTrackConstraints
    expect(video.facingMode).toEqual({ ideal: 'environment' })
  })

  it('shows the picture as the camera gives it, not mirrored', () => {
    camera(() => new Promise(() => {}))
    renderApp('/hand', withCamera())
    const video = document.querySelector('video')!
    expect(video.className).not.toMatch(/scale|rotate|-x-/)
    expect(video.style.transform).toBe('')
  })

  it('says plainly when there is no camera, and tapping carries on', async () => {
    camera(() => Promise.reject(new DOMException('none', 'NotFoundError')))
    const view = renderApp('/hand', withCamera())
    expect(await screen.findByText('No camera found')).toBeTruthy()
    expect(screen.getByText(/Carry on by tapping the cards below/)).toBeTruthy()
    await view.user.click(screen.getByRole('button', { name: 'Use tap only' }))
    expect(load(view.storage).camera).toBe(false)
    await view.user.click(screen.getByRole('button', { name: '9' }))
    expect(screen.getByRole('button', { name: '9' }).getAttribute('aria-pressed')).toBe('true')
  })
})
