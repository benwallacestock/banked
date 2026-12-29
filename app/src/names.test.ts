import { describe, expect, it } from 'vitest'
import { forgetName, loadNames, matchNames, NAMES_KEY, rememberNames } from './names'
import { memoryStorage } from './test/helpers'

describe('remembered names', () => {
  it('keeps the most recent first, once each, without placeholders', () => {
    const storage = memoryStorage()
    rememberNames(storage, ['Ana', 'Ben', 'Player 3'], 1)
    rememberNames(storage, ['Cy', ' ana '], 2)
    expect(loadNames(storage)).toEqual(['Cy', 'ana', 'Ben'])
  })

  it('forgets a name, whatever its case', () => {
    const storage = memoryStorage()
    rememberNames(storage, ['Ana', 'Ben'])
    forgetName(storage, 'ANA')
    expect(loadNames(storage)).toEqual(['Ben'])
  })

  it('matches a seat: the five most recent when empty, then by prefix before substring, none seated', () => {
    const known = ['Tom', 'Maya', 'Emma', 'Mark', 'Sam', 'Amir', 'Moe', 'Mia']
    expect(matchNames(known, '', [])).toEqual(['Tom', 'Maya', 'Emma', 'Mark', 'Sam'])
    expect(matchNames(known, '', ['tom', ''])).toEqual(['Maya', 'Emma', 'Mark', 'Sam', 'Amir'])
    expect(matchNames(known, 'ma', [])).toEqual(['Maya', 'Mark', 'Emma'])
    expect(matchNames(known, ' MA', ['Mark'])).toEqual(['Maya', 'Emma'])
  })

  it('reads nothing from missing or broken data', () => {
    const storage = memoryStorage()
    expect(loadNames(storage)).toEqual([])
    storage.setItem(NAMES_KEY, '{broken')
    expect(loadNames(storage)).toEqual([])
    storage.setItem(NAMES_KEY, JSON.stringify({ version: 9, names: [] }))
    expect(loadNames(storage)).toEqual([])
  })
})
