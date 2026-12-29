import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fillTemplate, jsonLd, problems } from './document'
import { absolute, HOME, PAGES } from './pages'
import { renderAll } from './render'
import { sitemap } from './sitemap'

// The public pages as the build writes them (prerender.ts runs the same
// render and template), read back as a crawler would.

const template = readFileSync('index.html', 'utf8')
const pages = renderAll().map((r) => ({ ...r, html: fillTemplate(template, r) }))

function parse(html: string) {
  return new DOMParser().parseFromString(html, 'text/html')
}

describe('the prerendered pages', () => {
  it('pass the checks the build makes', () => {
    for (const { page, html } of pages) expect(problems(html), page.path).toEqual([])
  })

  it('have their content in the HTML, one h1 and a title and description of a useful length', () => {
    for (const { page, html } of pages) {
      const doc = parse(html)
      expect(doc.querySelectorAll('h1'), page.path).toHaveLength(1)
      expect(doc.querySelector('main')?.textContent?.length ?? 0, page.path).toBeGreaterThan(300)
      expect(doc.title, page.path).toBe(page.title)
      expect(page.title.length, page.title).toBeGreaterThanOrEqual(40)
      expect(page.title.length, page.title).toBeLessThanOrEqual(62)
      expect(page.description.length, page.description).toBeGreaterThanOrEqual(120)
      expect(page.description.length, page.description).toBeLessThanOrEqual(160)
    }
  })

  it('each have their own title and description', () => {
    expect(new Set(PAGES.map((p) => p.title)).size).toBe(PAGES.length)
    expect(new Set(PAGES.map((p) => p.description)).size).toBe(PAGES.length)
  })

  it('give their canonical address and link preview on the one host, absolute', () => {
    for (const { page, html } of pages) {
      const doc = parse(html)
      const url = absolute(page.path)
      expect(url).toMatch(/^https:\/\/banked\.bnjmn\.ws\//)
      expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe(url)
      expect(doc.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(url)
      expect(doc.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
        'https://banked.bnjmn.ws/social-preview.png',
      )
      expect(doc.querySelector('meta[name="twitter:card"]')?.getAttribute('content')).toBe('summary_large_image')
      expect(doc.documentElement.lang).toBe('en')
    }
  })

  it('link to each other', () => {
    for (const { page, html } of pages) {
      const links = new Set([...parse(html).querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')))
      for (const other of PAGES)
        if (other !== page) expect(links, `${page.path} to ${other.path}`).toContain(other.path)
    }
  })

  it('are indexed, and the app is not', () => {
    for (const { html } of pages) expect(html).not.toMatch(/noindex/)
    expect(readFileSync('app.html', 'utf8')).toMatch(/<meta name="robots" content="noindex" \/>/)
    expect(readFileSync('public/404.html', 'utf8')).toMatch(/<meta name="robots" content="noindex" \/>/)
  })
})

describe('structured data', () => {
  const data = (html: string) => jsonLd(html).map((json) => JSON.parse(json) as Record<string, unknown>)

  it('parses on every page, in schema.org, with no ratings or reviews', () => {
    for (const { page, html } of pages) {
      const items = data(html)
      expect(items.length, page.path).toBeGreaterThan(0)
      for (const item of items) expect(item['@context']).toBe('https://schema.org')
      expect(html).not.toMatch(/aggregateRating|"review"|ratingValue/)
    }
  })

  it('says on the home page what the site and the app are: free, any system', () => {
    const items = data(pages.find((p) => p.page === HOME)!.html)
    expect(items.map((i) => i['@type'])).toEqual(['WebSite', 'WebApplication'])
    const app = items[1]!
    expect(app).toMatchObject({
      name: 'Banked',
      url: 'https://banked.bnjmn.ws/',
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
    })
    for (const shot of app.screenshot as string[]) expect(shot).toMatch(/^https:\/\/banked\.bnjmn\.ws\/screenshots\//)
  })

  it('gives every other page its breadcrumbs, as shown on it', () => {
    for (const { page, html } of pages.filter((p) => p.page !== HOME)) {
      const crumbs = data(html).find((i) => i['@type'] === 'BreadcrumbList')
      expect(crumbs, page.path).toMatchObject({
        itemListElement: [
          { position: 1, name: 'Banked', item: 'https://banked.bnjmn.ws/' },
          { position: 2, name: page.name, item: absolute(page.path) },
        ],
      })
      expect(parse(html).querySelector('nav[aria-label=Breadcrumb]')?.textContent).toContain(page.name)
    }
  })
})

describe('indexing', () => {
  it('lists every public page in the sitemap, with its date, and not the app', () => {
    const xml = sitemap()
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toEqual(PAGES.map((p) => absolute(p.path)))
    expect([...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1])).toEqual(PAGES.map((p) => p.updated))
    for (const p of PAGES) expect(p.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(xml).not.toMatch(/\/app/)
  })

  it('lets everything be crawled and names the sitemap', () => {
    const robots = readFileSync('public/robots.txt', 'utf8')
    expect(robots).toMatch(/^User-agent: \*$/m)
    expect(robots).not.toMatch(/Disallow/)
    expect(robots).toMatch(/^Sitemap: https:\/\/banked\.bnjmn\.ws\/sitemap\.xml$/m)
  })

  it('says noindex for the app and the workers.dev address, not for the public pages', () => {
    const rules = new Map<string, string[]>()
    let current = ''
    for (const line of readFileSync('public/_headers', 'utf8').split('\n')) {
      if (!line.trim() || line.trim().startsWith('#')) continue
      // A path may have more than one block: they add up.
      if (/^\S/.test(line)) {
        current = line.trim()
        rules.set(current, rules.get(current) ?? [])
      } else rules.get(current)?.push(line.trim())
    }
    const noindex = [...rules].filter(([, headers]) => headers.includes('X-Robots-Tag: noindex')).map(([path]) => path)
    expect(noindex).toContain('/app')
    expect(noindex).toContain('/app/*')
    expect(noindex).toContain('https://banked.b-wallacestock.workers.dev/*')
    expect(noindex).not.toContain('/*')
    for (const path of noindex) expect(PAGES.map((p) => p.path)).not.toContain(path)
  })
})
