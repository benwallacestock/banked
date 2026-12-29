import { APP_NAME } from '../appName'
import { absolute, type PageInfo, SITE_URL } from './pages'

// A public page's own <head> tags, written into its HTML at build time
// (prerender.ts): the title and description, the canonical address on the
// one host, and the link preview (Open Graph and Twitter's card, absolute
// URLs throughout).

const PREVIEW = { src: '/social-preview.png', width: 1280, height: 640, alt: `${APP_NAME}: an unofficial score keeper` }

export function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function headTags(page: PageInfo): string {
  const url = absolute(page.path)
  const tag = (name: string, attrs: Record<string, string | number>) =>
    `<${name} ${Object.entries(attrs)
      .map(([k, v]) => `${k}="${escapeHtml(String(v))}"`)
      .join(' ')} />`
  const meta = (key: 'name' | 'property', id: string, content: string | number) => tag('meta', { [key]: id, content })
  return [
    `<title>${escapeHtml(page.title)}</title>`,
    meta('name', 'description', page.description),
    tag('link', { rel: 'canonical', href: url }),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', APP_NAME),
    meta('property', 'og:url', url),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', page.description),
    meta('property', 'og:image', `${SITE_URL}${PREVIEW.src}`),
    meta('property', 'og:image:width', PREVIEW.width),
    meta('property', 'og:image:height', PREVIEW.height),
    meta('property', 'og:image:alt', PREVIEW.alt),
    meta('property', 'og:locale', 'en_GB'),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', page.title),
    meta('name', 'twitter:description', page.description),
    meta('name', 'twitter:image', `${SITE_URL}${PREVIEW.src}`),
    meta('name', 'twitter:image:alt', PREVIEW.alt),
  ].join('\n    ')
}
