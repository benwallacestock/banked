// The public pages: each is prerendered at build time to its own HTML file
// (prerender.ts) and hydrated in the browser (src/landing/main.tsx). The app
// itself, under /app, is a client app with its own shell (app.html).

import { MAX_PLAYERS, MIN_PLAYERS } from './sheetLayout'

// The one address the pages give as theirs (canonical, Open Graph, the
// sitemap); the workers.dev address serves the same files but is not indexed
// (public/_headers).
export const SITE_URL = 'https://banked.bnjmn.ws'

export interface PageInfo {
  path: string
  // The file in dist/ the Worker serves for the path.
  file: string
  // The module in src/landing/ that draws it (its default export).
  module: string
  // About 50 to 60 characters, what people search for first.
  title: string
  // About 150 characters.
  description: string
  // In the breadcrumbs and the footer.
  name: string
  // When its content last changed (the sitemap's lastmod): change it with
  // the words.
  updated: string
  // The weight of its title's face (Space Grotesk), preloaded with Inter 400
  // so the first view is drawn in its own fonts.
  titleWeight: 600 | 700
}

export const HOME: PageInfo = {
  path: '/',
  file: 'index.html',
  module: 'Landing',
  title: 'Banked: a free score keeper for Flip 7 on your phone',
  description:
    'Keep score for Flip 7 on your phone: show the camera each hand or tap the cards in, and Banked adds it up. Free, no ads, no account, works offline.',
  name: 'Home',
  updated: '2026-12-27',
  titleWeight: 700,
}

export const SCORING: PageInfo = {
  path: '/flip-7-scoring',
  file: 'flip-7-scoring.html',
  module: 'Scoring',
  title: 'How scoring works in Flip 7, with worked examples · Banked',
  description:
    'Flip 7 scoring step by step: add the number cards, ×2 doubles only those, add the plus cards, 15 more for seven numbers. Worked hands and common mistakes.',
  name: 'How scoring works',
  updated: '2026-12-15',
  titleWeight: 600,
}

export const CALCULATOR: PageInfo = {
  path: '/flip-7-score-calculator',
  file: 'flip-7-score-calculator.html',
  module: 'Calculator',
  title: 'Flip 7 score calculator: tap a hand, see the score · Banked',
  description:
    'Tap the cards in a Flip 7 hand and see its score with the working: the ×2, the plus cards, the 15 for seven numbers and busts. Free, nothing to install.',
  name: 'Score calculator',
  updated: '2026-12-15',
  titleWeight: 600,
}

export const SHEET: PageInfo = {
  path: '/flip-7-score-sheet',
  file: 'flip-7-score-sheet.html',
  module: 'ScoreSheet',
  title: `Printable Flip 7 score sheet for ${MIN_PLAYERS} to ${MAX_PLAYERS} players · Banked`,
  description: `A free printable Flip 7 score sheet for ${MIN_PLAYERS} to ${MAX_PLAYERS} players, laid out to fit as many games as it can on one page of A4 or US Letter, with the scoring in the corner.`,
  name: 'Printable score sheet',
  updated: '2026-12-16',
  titleWeight: 600,
}

export const FAQ: PageInfo = {
  path: '/faq',
  file: 'faq.html',
  module: 'Faq',
  title: 'Banked questions: a free, offline score keeper for Flip 7',
  description:
    'Is Banked free, does it work offline, does the camera upload anything? Installing on iPhone and Android, fixing a wrong scan, and how ×2 and the bonus score.',
  name: 'Questions',
  updated: '2026-12-20',
  titleWeight: 600,
}

export const PRIVACY: PageInfo = {
  path: '/privacy',
  file: 'privacy.html',
  module: 'Privacy',
  title: 'Privacy: nothing leaves your device · Banked',
  description:
    'Banked collects nothing: games, scores and names stay in your browser, and the camera picture never leaves your phone. No accounts, analytics, cookies or ads.',
  name: 'Privacy',
  updated: '2026-12-15',
  titleWeight: 600,
}

// In the footer's order.
export const PAGES: readonly PageInfo[] = [HOME, SCORING, CALCULATOR, SHEET, FAQ, PRIVACY]

export function pageAt(pathname: string): PageInfo | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  return PAGES.find((p) => p.path === path)
}

export function absolute(path: string): string {
  return `${SITE_URL}${path === '/' ? '/' : path}`
}
