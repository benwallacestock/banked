import type { ComponentType } from 'react'

// Each public page's component, in its own chunk, by its module name
// (src/landing/pages.ts): the page's script loads only its own.
export const LOADERS: Record<string, () => Promise<{ default: ComponentType }>> = {
  Landing: () => import('./Landing'),
  Scoring: () => import('./Scoring'),
  Calculator: () => import('./Calculator'),
  ScoreSheet: () => import('./ScoreSheet'),
  Faq: () => import('./Faq'),
  Privacy: () => import('./Privacy'),
}
