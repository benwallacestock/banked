import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeScore, scoreHand } from '../scoring'
import { memoryStorage } from '../test/helpers'
import Calculator from './Calculator'
import { jsonLd } from './document'
import Faq, { QUESTIONS } from './Faq'
import { Landing } from './Landing'
import { FAQ, SHEET } from './pages'
import { renderPage } from './render'
import ScoreSheet, { PLAYERS_KEY } from './ScoreSheet'
import Scoring, { EXAMPLES } from './Scoring'
import { DEFAULT_PLAYERS, sheetLayout } from './sheetLayout'

afterEach(cleanup)

const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ')

describe('How scoring works', () => {
  it('shows each worked hand as scoring.ts scores it', () => {
    render(<Scoring />)
    for (const example of EXAMPLES) {
      const result = scoreHand(example.cards)
      const line = result.bust ? 'Bust: 0' : `${describeScore(result)} = ${result.score}`
      expect(text(), example.title).toContain(line)
    }
  })

  it('gets the classic hands right, and names the classic mistakes', () => {
    // Worked by hand from docs/classes.md: 12+9+6+4; (11+8+5)×2+6;
    // (10+9+7+5+3+2+0)×2+15; a pair of 10s.
    expect(EXAMPLES.map((e) => scoreHand(e.cards).score)).toEqual([31, 54, 87, 0])
    expect(EXAMPLES.map((e) => e.mistake?.score(scoreHand(e.cards).breakdown))).toEqual([undefined, 60, 102, undefined])
    render(<Scoring />)
    expect(text()).toContain('Not 60, which is doubling the +6 as well.')
    expect(text()).toContain('Not 102, which is doubling the bonus as well.')
  })

  it('shows the cards as text a screen reader can read', () => {
    render(<Scoring />)
    const lists = screen.getAllByRole('list', { name: 'The cards' })
    expect(
      within(lists[1]!)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['11', '8', '5', '×2', '+6'])
  })
})

describe('the score calculator', () => {
  const key = (name: string) => screen.getByRole('button', { name })
  const score = () => screen.getByRole('status').textContent

  it('scores the hand as it is tapped in, with the working', () => {
    render(<Calculator />)
    expect(score()).toContain('0No cards picked yet')
    for (const k of ['12', '9', '×2', '+4']) fireEvent.click(key(k))
    expect(score()).toContain('46')
    expect(score()).toContain('21 ×2, +4 · 2 of 7 numbers')
  })

  it('makes a second copy of a number a bust, and clears', () => {
    render(<Calculator />)
    fireEvent.click(key('12'))
    fireEvent.click(key('9'))
    fireEvent.click(key('9'))
    expect(score()).toContain('Bust')
    expect(score()).toContain('Two 9s · scores 0')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(score()).toContain('No cards picked yet')
  })

  it('adds the 15 for seven numbers', () => {
    render(<Calculator />)
    for (const k of ['1', '2', '3', '4', '5', '6', '7']) fireEvent.click(key(k))
    expect(score()).toContain('43')
    expect(score()).toContain('28, +15 bonus · 7 of 7 numbers')
  })

  it('lets a Second chance cover a pair, as the app does', () => {
    render(<Calculator />)
    fireEvent.click(key('12'))
    fireEvent.click(key('12'))
    fireEvent.click(key('9'))
    expect(score()).toContain('Two 12s · scores 0')
    fireEvent.click(key('Second chance'))
    expect(score()).toContain('21')
    expect(score()).toContain('Second chance covers the second 12 · 21 · 2 of 7 numbers')
    expect(key('12, two, covered by Second chance')).toBeTruthy()
  })

  it('keeps nothing: no storage, no scanner', () => {
    const source = readFileSync('src/landing/Calculator.tsx', 'utf8')
    expect(source).not.toMatch(/localStorage|storage'|scan\//)
  })
})

describe('the score sheet', () => {
  const tables = () => screen.getAllByRole('table')
  const columns = (table: HTMLElement) =>
    within(within(table).getAllByRole('row')[1]!)
      .getAllByRole('columnheader')
      .map((h) => h.textContent)
  const pageSize = () => document.querySelector('section[aria-label="The score sheet"] style')?.textContent

  it('lays out the default players as sheetLayout says: a table per game, a hand and total column each', () => {
    render(<ScoreSheet storage={memoryStorage()} />)
    const layout = sheetLayout(DEFAULT_PLAYERS)
    expect(tables()).toHaveLength(layout.games)
    for (const table of tables()) {
      expect(within(table).getAllByRole('row')).toHaveLength(2 + layout.rounds)
      expect(columns(table)).toEqual(Array.from({ length: DEFAULT_PLAYERS }, () => ['Hand', 'Total']).flat())
    }
    expect(pageSize()).toContain(`size: ${layout.orientation}`)
  })

  it('changes with the number of players, from 2 to 12, and keeps the choice on the device', () => {
    const storage = memoryStorage()
    render(<ScoreSheet storage={storage} />)
    const more = screen.getByRole('button', { name: 'One player more' })
    for (let i = DEFAULT_PLAYERS; i < 8; i++) fireEvent.click(more)
    expect(screen.getByRole('group', { name: 'Players' }).querySelector('output')?.textContent).toBe('8')
    expect(tables()).toHaveLength(1)
    expect(within(tables()[0]!).getAllByRole('row')[2]!.querySelectorAll('td')).toHaveLength(16)
    expect(pageSize()).toContain('size: landscape')
    expect(storage.getItem(PLAYERS_KEY)).toBe('8')
    for (let i = 8; i < 14; i++) fireEvent.click(more)
    expect(more).toHaveProperty('disabled', true)
    expect(columns(tables()[0]!)).toHaveLength(24)
    const fewer = screen.getByRole('button', { name: 'One player fewer' })
    for (let i = 0; i < 12; i++) fireEvent.click(fewer)
    expect(fewer).toHaveProperty('disabled', true)
    expect(tables()).toHaveLength(sheetLayout(2).games)
  })

  it('opens on the last choice', () => {
    const storage = memoryStorage()
    storage.setItem(PLAYERS_KEY, '6')
    render(<ScoreSheet storage={storage} />)
    expect(columns(tables()[0]!)).toHaveLength(12)
    expect(text()).toContain('6 players: one game of 15 rounds on a portrait page.')
  })

  it('is prerendered with the default sheet and its page turned, so it prints without JavaScript', () => {
    const { head, body } = renderPage(SHEET)
    const layout = sheetLayout(DEFAULT_PLAYERS)
    expect(body.match(/<table/g)).toHaveLength(layout.games)
    expect(body).toContain(`@page { size: ${layout.orientation}; }`)
    expect(head).toContain('2 to 12 players')
  })

  it('prints from its button, and offers the app instead', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    render(<ScoreSheet storage={memoryStorage()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Print the sheet' }))
    expect(print).toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Or let Banked add it up' })).toBeTruthy()
  })
})

describe('the questions', () => {
  it('gives every question as a heading with its answer', () => {
    render(<Faq />)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      ...QUESTIONS.map((q) => q.question),
      'Try it on your next game.',
    ])
  })

  it('answers honestly: the original game only, no import yet', () => {
    render(<Faq />)
    expect(text()).toContain('Flip 7 With a Vengeance is not supported yet.')
    expect(text()).toContain('cannot read that file back in yet')
    expect(text()).toContain('11, 8, 5, ×2 and +6 is (11 + 8 + 5) ×2 = 48, +6: 54.')
  })

  it('has FAQPage structured data with the same questions and answers', () => {
    const data = jsonLd(renderPage(FAQ).head).map((j) => JSON.parse(j))
    const faq = data.find((d) => d['@type'] === 'FAQPage')
    expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(QUESTIONS.map((q) => q.question))
    const camera = faq.mainEntity.find((q: { name: string }) => q.name === 'Does the camera upload anything?')
    expect(camera.acceptedAnswer.text).toContain('nothing is recorded, kept or uploaded')
    expect(camera.acceptedAnswer.text).toContain('href="https://banked.bnjmn.ws/privacy"')
  })
})

describe('the home page', () => {
  it('says it scores the original game, and links every guide', () => {
    render(<Landing storage={memoryStorage()} />)
    expect(text()).toContain('Banked scores the original Flip 7')
    for (const href of ['/flip-7-scoring', '/flip-7-score-calculator', '/flip-7-score-sheet', '/faq'])
      expect(document.querySelector(`main a[href="${href}"]`), href).not.toBeNull()
  })
})
