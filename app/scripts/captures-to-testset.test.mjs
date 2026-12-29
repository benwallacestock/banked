import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { labelsCsv, readCaptures, testsetRows } from './captures-to-testset.mjs'

function capture(id, fields) {
  return { meta: { id, verdict: null, corrected: false, label: null, ...fields }, photo: `/captures/${id}.jpg` }
}

describe('testsetRows', () => {
  it('labels captures marked right or corrected, with the cards as the player left them', () => {
    const { rows, skipped } = testsetRows([
      capture('a', { verdict: 'right', label: { cards: ['n4', 'n7', 'x2'], bust: false } }),
      capture('b', { corrected: true, verdict: 'wrong', label: { cards: ['n4', 'n5', 'n7', 'n10'], bust: false } }),
      capture('c', {}),
      capture('d', { verdict: 'wrong' }),
    ])
    expect(rows.map((r) => [r.photo, r.layout, r.cards.join(' ')])).toEqual([
      ['a.jpg', 'overlapped', 'n4 n7 x2'],
      ['b.jpg', 'overlapped', 'n4 n5 n7 n10'],
    ])
    expect(skipped).toEqual([
      { id: 'c', reason: 'no verdict' },
      { id: 'd', reason: 'marked wrong, not corrected' },
    ])
  })

  it('labels captures whose hand the entry screen saved, changed or not', () => {
    const { rows } = testsetRows([
      capture('a', { saved: true, label: { cards: ['n3', 'n9'], bust: false } }),
      capture('b', { saved: true, corrected: true, label: { cards: ['n3', 'n8'], bust: false } }),
    ])
    expect(rows.map((r) => r.cards)).toEqual([
      ['n3', 'n9'],
      ['n3', 'n8'],
    ])
  })

  it('skips busts, missing photos and unreadable metadata, and leaves out card backs', () => {
    const { rows, skipped } = testsetRows([
      capture('a', { verdict: 'right', label: { cards: ['n5', 'n5'], bust: true } }),
      { ...capture('b', { verdict: 'right', label: { cards: ['n1'], bust: false } }), photo: null },
      { meta: { id: 'c' }, photo: null, unreadable: true },
      capture('d', { verdict: 'right', label: { cards: ['n1', 'back'], bust: false } }),
    ])
    expect(rows.map((r) => r.cards)).toEqual([['n1']])
    expect(skipped.map((s) => s.reason)).toEqual(['a bust', 'no photo', 'unreadable metadata'])
  })

  it('takes a layout, and only one training accepts', () => {
    expect(
      testsetRows([capture('a', { verdict: 'right', label: { cards: [], bust: false } })], 'spread').rows[0].layout,
    ).toBe('spread')
    expect(() => testsetRows([], 'fanned')).toThrow(/spread or overlapped/)
  })
})

describe('labelsCsv', () => {
  it('writes the header, one row per photo, and - for an empty hand', () => {
    expect(
      labelsCsv([
        { photo: 'a.jpg', layout: 'overlapped', cards: ['n3', 'plus4', 'freeze'] },
        { photo: 'b.jpg', layout: 'spread', cards: [] },
      ]),
    ).toBe('photo,layout,cards\na.jpg,overlapped,n3 plus4 freeze\nb.jpg,spread,-\n')
  })
})

describe('readCaptures', () => {
  it('finds metadata in day folders and pairs it with its photo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'captures-'))
    mkdirSync(join(dir, '2026-12-14'))
    writeFileSync(join(dir, '2026-12-14', '20261214-1.json'), JSON.stringify({ id: '20261214-1', verdict: 'right' }))
    writeFileSync(join(dir, '2026-12-14', '20261214-1.jpg'), 'jpeg')
    writeFileSync(join(dir, '2026-12-14', '20261214-2.json'), '{ broken')
    const found = readCaptures(dir)
    expect(found.map((c) => [c.meta.id, Boolean(c.photo), Boolean(c.unreadable)])).toEqual([
      ['20261214-1', true, false],
      ['20261214-2', false, true],
    ])
  })
})
