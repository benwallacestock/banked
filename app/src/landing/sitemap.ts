import { absolute, PAGES } from './pages'

// sitemap.xml, written at build time (prerender.ts): every public page on
// the one host, with the date its content last changed. The app is not in
// it (it is noindex).
export function sitemap(): string {
  const urls = PAGES.map(
    (p) => `  <url>\n    <loc>${absolute(p.path)}</loc>\n    <lastmod>${p.updated}</lastmod>\n  </url>`,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
