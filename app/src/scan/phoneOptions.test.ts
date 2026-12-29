import { describe, expect, it } from 'vitest'
import { currentPhoneOptions, DEFAULT_THREADS, phoneOptions, setPhoneOption, threadsFor } from './phoneOptions'

function memory(): Storage {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as unknown as Storage
}

describe('the phone build’s experiments', () => {
  it('reads threads, exposure and model from the address and keeps them for the session', () => {
    const storage = memory()
    expect(phoneOptions(true, '?threads=2&exposure=fast&model=tiny-v1-576&slow=4', storage)).toEqual({
      threads: 2,
      exposure: 'fast',
      model: 'tiny-v1-576',
      slow: 4,
    })
    // A later page without them keeps the choice.
    expect(phoneOptions(true, '', storage)).toEqual({ threads: 2, exposure: 'fast', model: 'tiny-v1-576', slow: 4 })
    expect(phoneOptions(true, '?model=small', storage).model).toBe('small')
    expect(phoneOptions(true, '?slow=default', storage).slow).toBe(1)
    expect(phoneOptions(true, '?threads=default', storage).threads).toBeNull()
  })

  it('ignores values it does not know', () => {
    expect(phoneOptions(true, '?threads=3&exposure=slow&model=../x&slow=3', memory())).toEqual({
      threads: null,
      exposure: 'auto',
      model: null,
      slow: 1,
    })
  })

  it('does nothing in a production build: the model chosen by speed, no slow phone', () => {
    expect(phoneOptions(false, '?threads=1&exposure=fast&model=small&slow=4', memory())).toEqual({
      threads: null,
      exposure: 'auto',
      model: null,
      slow: 1,
    })
    expect(currentPhoneOptions()).toEqual({ threads: null, exposure: 'auto', model: null, slow: 1 })
  })

  it('keeps a choice tapped on the scan screen for the session, as the address’s are', () => {
    const storage = memory()
    expect(setPhoneOption('threads', 2, true, storage).threads).toBe(2)
    setPhoneOption('model', 'tiny-v1-576', true, storage)
    setPhoneOption('exposure', 'fast', true, storage)
    setPhoneOption('slow', 2, true, storage)
    expect(phoneOptions(true, '', storage)).toEqual({ threads: 2, exposure: 'fast', model: 'tiny-v1-576', slow: 2 })
    // The defaults forget the choice.
    setPhoneOption('threads', null, true, storage)
    setPhoneOption('exposure', 'auto', true, storage)
    setPhoneOption('slow', 1, true, storage)
    expect(phoneOptions(true, '', storage)).toEqual({ threads: null, exposure: 'auto', model: 'tiny-v1-576', slow: 1 })
    expect(storage.getItem('banked:phone:slow')).toBeNull()
  })

  it('keeps nothing tapped in a production build', () => {
    const storage = memory()
    expect(setPhoneOption('threads', 1, false, storage)).toEqual({
      threads: null,
      exposure: 'auto',
      model: null,
      slow: 1,
    })
    setPhoneOption('model', 'small', false, storage)
    setPhoneOption('slow', 4, false, storage)
    expect(storage.getItem('banked:phone:threads')).toBeNull()
    expect(storage.getItem('banked:phone:model')).toBeNull()
    expect(storage.getItem('banked:phone:slow')).toBeNull()
  })
})

describe('the scanner’s threads', () => {
  it('runs on 2 where the device has them, in every build', () => {
    expect(DEFAULT_THREADS).toBe(2)
    expect(threadsFor(undefined, 8, true)).toBe(2)
    expect(threadsFor(undefined, 2, true)).toBe(2)
  })

  it('leaves a device with fewer cores, or a page that is not isolated, to onnxruntime as before', () => {
    expect(threadsFor(undefined, 1, true)).toBeUndefined()
    expect(threadsFor(undefined, undefined, true)).toBeUndefined()
    expect(threadsFor(undefined, 8, false)).toBeUndefined()
  })

  it('takes the phone build’s Threads switch over the default', () => {
    expect(threadsFor(4, 8, true)).toBe(4)
    expect(threadsFor(1, 8, true)).toBe(1)
  })
})
