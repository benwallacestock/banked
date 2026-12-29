// A public page's whole HTML file from the built template (index.html) and
// its prerendered parts, and the checks every page must pass before the
// build writes it (prerender.ts). No Node or browser APIs, so the tests run
// the same code.

export interface PageParts {
  head: string
  body: string
}

const ROOT = '<div id="root"></div>'
const HEAD = '<!--page-head-->'

export function fillTemplate(template: string, parts: PageParts, preloads: string[] = []): string {
  if (!template.includes(ROOT) || !template.includes(HEAD)) throw new Error('index.html has lost its placeholders')
  return template
    .replace(/^<!--[\s\S]*?-->\n/m, '')
    .replace(/<title>[^<]*<\/title>\s*/, '')
    .replace(
      HEAD,
      [parts.head, ...preloads.map((href) => `<link rel="modulepreload" crossorigin href="${href}">`)].join('\n    '),
    )
    .replace(ROOT, `<div id="root">${parts.body}</div>`)
}

// What is wrong with a page's HTML for search, or nothing.
export function problems(html: string): string[] {
  const found: string[] = []
  const count = (re: RegExp) => html.match(re)?.length ?? 0
  if (count(/<title>[^<]+<\/title>/g) !== 1) found.push('not exactly one <title>')
  if (count(/<meta name="description" content="[^"]+"/g) !== 1) found.push('not exactly one description')
  if (count(/<link rel="canonical" href="https:\/\/[^"]+"/g) !== 1) found.push('not exactly one canonical link')
  if (count(/<h1[\s>]/g) !== 1) found.push('not exactly one <h1>')
  if (!/<html lang="en"/.test(html)) found.push('no lang')
  if (/<img(?![^>]*\balt=)[^>]*>/.test(html)) found.push('an image without alt text')
  if (jsonLd(html).length === 0) found.push('no structured data')
  for (const json of jsonLd(html)) {
    try {
      JSON.parse(json)
    } catch {
      found.push(`structured data that does not parse: ${json.slice(0, 60)}`)
    }
  }
  return found
}

export function jsonLd(html: string): string[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '')
}
