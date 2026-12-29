import { type ComponentType, StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import Calculator from './Calculator'
import Faq from './Faq'
import { headTags } from './head'
import Landing from './Landing'
import Privacy from './Privacy'
import { PAGES, type PageInfo } from './pages'
import ScoreSheet from './ScoreSheet'
import Scoring from './Scoring'
import { jsonLdScript, structuredData } from './structuredData'

// The build-time render of the public pages (prerender.ts builds this for
// Node and calls it): each page's body as HTML, which the browser hydrates
// with the same components (src/landing/main.tsx), its head tags and
// structured data; and the sitemap.

const COMPONENTS: Record<string, ComponentType> = { Landing, Scoring, Calculator, ScoreSheet, Faq, Privacy }

export interface Rendered {
  page: PageInfo
  head: string
  body: string
}

export function renderPage(page: PageInfo): Rendered {
  const Page = COMPONENTS[page.module]
  if (!Page) throw new Error(`No component for ${page.path} (${page.module})`)
  const body = renderToString(
    <StrictMode>
      <Page />
    </StrictMode>,
  )
  const head = [headTags(page), ...structuredData(page).map(jsonLdScript)].join('\n    ')
  return { page, head, body }
}

export function renderAll(): Rendered[] {
  return PAGES.map(renderPage)
}

export { sitemap } from './sitemap'
