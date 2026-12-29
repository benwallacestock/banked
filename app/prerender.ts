import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import react from '@vitejs/plugin-react'
import { build, type Plugin, type Rollup } from 'vite'
import { fillTemplate, problems } from './src/landing/document.ts'
import type { Rendered } from './src/landing/render.tsx'

// Prerenders the public pages (src/landing/pages.ts) at build time, so each
// is real HTML with its content and its own head, served as its own file:
// the client build's index.html is the template, and src/landing/render.tsx,
// built for Node first, draws each page into it. The pages hydrate in the
// browser with the same components. It writes sitemap.xml from the same
// list. Runs in the bundle step, before the service worker's precache list
// is made from the files written.

const root = import.meta.dirname
const ssrDir = join(root, 'node_modules', '.banked-prerender')

export function prerender({ mode, define }: { mode: string; define: Record<string, string> }): Plugin {
  return {
    name: 'banked-prerender',
    apply: (config, env) => env.command === 'build' && !config.build?.ssr,
    enforce: 'post',
    async generateBundle(_options, bundle) {
      const template = bundle['index.html']
      if (template?.type !== 'asset') return this.error('No index.html in the bundle to prerender into')
      await build({
        configFile: false,
        root,
        mode,
        define,
        logLevel: 'warn',
        publicDir: false,
        plugins: [react()],
        build: {
          ssr: 'src/landing/render.tsx',
          outDir: ssrDir,
          emptyOutDir: true,
          rolldownOptions: { output: { entryFileNames: 'render.mjs' } },
        },
      })
      const { renderAll, sitemap } = (await import(
        `${pathToFileURL(join(ssrDir, 'render.mjs')).href}?t=${Date.now()}`
      )) as { renderAll: () => Rendered[]; sitemap: () => string }
      const source = String(template.source)
      for (const { page, head, body } of renderAll()) {
        // Only the title's weight of Space Grotesk is preloaded.
        const other = page.titleWeight === 700 ? 600 : 700
        const fonts = source.replace(
          new RegExp(`\\s*<link rel="preload" href="[^"]*space-grotesk-${other}-[^"]*"[^>]*>`),
          '',
        )
        // Request the render-blocking stylesheet before the hydration chunks.
        const templateHtml = fonts.replace(/(<!--page-head-->[\s\S]*?)(<link rel="stylesheet"[^>]*>)/, '$2\n    $1')
        const html = fillTemplate(templateHtml, { head, body }, preloads(bundle, page.module, source))
        const found = problems(html)
        if (found.length > 0) return this.error(`${page.path}: ${found.join('; ')}`)
        if (page.file === 'index.html') template.source = html
        else this.emitFile({ type: 'asset', fileName: page.file, source: html })
      }
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap() })
    },
  }
}

// The chunks a page's component needs that the template does not already
// load: its own chunk and what that imports, fetched with the entry instead
// of after it.
function preloads(bundle: Rollup.OutputBundle, module: string, template: string): string[] {
  const id = join(root, 'src', 'landing', `${module}.tsx`)
  const chunks = Object.values(bundle).filter((c): c is Rollup.OutputChunk => c.type === 'chunk')
  const start = chunks.find((c) => c.facadeModuleId === id)
  if (!start) throw new Error(`No chunk for ${module}`)
  const files = new Set<string>()
  const visit = (file: string) => {
    if (files.has(file)) return
    files.add(file)
    for (const next of chunks.find((c) => c.fileName === file)?.imports ?? []) visit(next)
  }
  visit(start.fileName)
  return [...files].filter((file) => !template.includes(file)).map((file) => `/${file}`)
}
