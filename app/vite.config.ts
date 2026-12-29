/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process'
import { rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { prerender } from './prerender.ts'
import { APP_NAME, TAGLINE } from './src/appName.ts'
import { APP_PATHS } from './src/boot.ts'
import { BRAND } from './src/brand/mark.ts'

// Lets onnxruntime-web's WASM use several threads (it needs
// SharedArrayBuffer, which needs a cross-origin isolated page).
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// The models a build ships (src/scan/models.ts): the big one alone, which
// the app always runs, precached with the runtime. The phone build, whose
// test options can still try the small one and the fallback to it, ships
// both (and has no service worker).
const scannerModels = (phone: boolean) => (phone ? ['banked-nano', 'banked-small'] : ['banked-nano'])
// The small model's files, in public/models/ for the phone build only: left
// out of every other build's output.
const PHONE_ONLY_FILES = ['models/banked-small.onnx', 'models/banked-small.json']

// The sizes of the scanner's files, for its download's progress bar
// (src/scan/download.ts): the runtime as onnxruntime-web ships it (its copy
// in the build is the same file under a hashed name) and each shipped
// model's .onnx and .json. A file the build cannot find has no size, and its
// download is counted without one.
function scannerBytes(models: readonly string[]) {
  const size = (path: string) => {
    try {
      return statSync(path).size
    } catch {
      return null
    }
  }
  const wasm = createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm')
  const files: Record<string, number> = {}
  for (const name of models) {
    for (const ext of ['onnx', 'json']) {
      const bytes = size(join(import.meta.dirname, 'public', 'models', `${name}.${ext}`))
      if (bytes !== null) files[`models/${name}.${ext}`] = bytes
    }
  }
  return { runtime: size(wasm), files }
}

// The build's stamp (src/build.ts): when, and from which commit. Cloudflare
// builds from a shallow clone, where git still answers; where there is no
// git at all, Workers Builds' WORKERS_CI_COMMIT_SHA (or Pages'
// CF_PAGES_COMMIT_SHA) names the commit.
function buildStamp(mode: string) {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: import.meta.dirname, encoding: 'utf8' }).trim()
  let commit = (process.env.WORKERS_CI_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA)?.slice(0, 7) || 'unknown'
  try {
    commit = git('rev-parse', '--short', 'HEAD')
    if (git('status', '--porcelain', '--', '.')) commit += '-dirty'
  } catch {
    // Not a git checkout.
  }
  return { time: new Date().toISOString(), commit, mode }
}

// Writes the stamp to build.json beside the page, for the phone server to
// print and for checking which build a server has.
function stampFile(stamp: ReturnType<typeof buildStamp>): Plugin {
  return {
    name: 'banked-build-stamp',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build.json', source: `${JSON.stringify(stamp)}\n` })
    },
  }
}

// Vite copies public/ whole into the output; this takes back out the files
// only the phone build ships (PHONE_ONLY_FILES), so no other build serves
// them.
function dropPhoneOnlyFiles(phone: boolean): Plugin {
  let outDir = ''
  return {
    name: 'banked-drop-phone-only-files',
    apply: (_config, env) => env.command === 'build' && !phone,
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    writeBundle() {
      for (const file of PHONE_ONLY_FILES) rmSync(join(outDir, file), { force: true })
    },
  }
}

// Preloads the font files a first view needs (src/fonts/): Inter 400 for
// text and Space Grotesk 600 and 700 for titles, so they arrive with the page.
// Each public page keeps the one weight its title uses (prerender.ts). The
// other weights load when text uses them, their fallbacks sized to match
// meanwhile.
function preloadFonts(): Plugin {
  const first = [/\/inter-400-[^/]*\.woff2$/, /\/space-grotesk-(600|700)-[^/]*\.woff2$/]
  return {
    name: 'banked-preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (_html, ctx) =>
        Object.keys(ctx.bundle ?? {})
          .filter((file) => first.some((re) => re.test(file)))
          .map((file) => ({
            tag: 'link',
            attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head' as const,
          })),
    },
  }
}

// Puts the app's name and tagline (src/appName.ts) into the HTML templates.
function appName(): Plugin {
  return {
    name: 'banked-app-name',
    transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME).replaceAll('%TAGLINE%', TAGLINE),
  }
}

// The dev and preview servers serve the app's shell (app.html) for the app's
// addresses, as public/_redirects has the Worker do; the preview server also
// serves each prerendered page for its address.
function appShell(): Plugin {
  const rewrite = (req: { url?: string }) => {
    const [path = '/', query] = (req.url ?? '/').split('?')
    if (APP_PATHS.test(path)) req.url = `/app.html${query ? `?${query}` : ''}`
  }
  return {
    name: 'banked-app-shell',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        rewrite(req)
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => {
        rewrite(req)
        next()
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const stamp = buildStamp(mode)
  // The phone test server (scripts/serve-phone.mjs) builds in this mode: the
  // page must always run the build the server has, so no service worker is
  // registered, and the one an earlier build left is replaced by a worker
  // that removes itself and its caches and reloads the page (see
  // src/serviceWorker.ts). Every other build is the installable offline app.
  const phone = mode === 'phone'
  const models = scannerModels(phone)
  const define = { __BANKED_BUILD__: JSON.stringify(stamp), __SCANNER_BYTES__: JSON.stringify(scannerBytes(models)) }
  return {
    // onnxruntime-web then loads its WASM glue as a separate file from the app
    // (set in src/scan/detector.worker.ts) instead of a copy inlined in its
    // bundle, which its worker threads could not load.
    resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
    optimizeDeps: { exclude: ['onnxruntime-web'] },
    worker: { format: 'es' },
    server: { headers: isolation },
    preview: { headers: isolation },
    define,
    // Two pages: the public pages' template (index.html, which the prerender
    // fills for each) and the app's shell.
    build: {
      rolldownOptions: {
        input: { index: join(import.meta.dirname, 'index.html'), app: join(import.meta.dirname, 'app.html') },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      appName(),
      appShell(),
      preloadFonts(),
      stampFile(stamp),
      dropPhoneOnlyFiles(phone),
      prerender({ mode, define }),
      VitePWA({
        // A new version waits until Home's "A new version is ready" row is
        // pressed (src/app/update.ts registers the worker), so a game is
        // never reloaded under the players.
        registerType: 'prompt',
        // The glob below already precaches the icons.
        includeManifestIcons: false,
        injectRegister: false,
        selfDestroying: phone,
        manifest: {
          name: APP_NAME,
          short_name: APP_NAME,
          description: TAGLINE,
          lang: 'en',
          // '/' is the landing page; the installed app opens the app itself
          // (and src/boot.ts sends it there should it land on '/'). The id is
          // what the start URL used to resolve to, so an app installed
          // before the move stays the same app.
          id: '/',
          start_url: '/app',
          scope: '/',
          // Lets the page ask whether it is installed (getInstalledRelatedApps).
          related_applications: [{ platform: 'webapp', url: '/manifest.webmanifest' }],
          display: 'standalone',
          // Phones, tablets and computers in any orientation.
          orientation: 'any',
          // The theme's bg token (src/index.css), as the brand has it.
          theme_color: BRAND.bg,
          background_color: BRAND.bg,
          categories: ['games', 'utilities'],
          // From the home screen icon's menu; src/boot.ts takes it to Home,
          // which starts a new game as its own button does (asking first if
          // one is in progress).
          shortcuts: [
            {
              name: 'New game',
              short_name: 'New game',
              url: '/app/setup',
              icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
          // For the richer install sheet: the app on a phone (sample data),
          // and the landing page wide.
          screenshots: [
            {
              src: 'screenshots/home.webp',
              sizes: '780x1688',
              type: 'image/webp',
              form_factor: 'narrow',
              label: 'Home: past games and figures',
            },
            {
              src: 'screenshots/round.webp',
              sizes: '780x1688',
              type: 'image/webp',
              form_factor: 'narrow',
              label: 'The round: every player, who leads and who is still to score',
            },
            {
              src: 'screenshots/entry.webp',
              sizes: '780x1688',
              type: 'image/webp',
              form_factor: 'narrow',
              label: 'Entering a hand on the keypad',
            },
            {
              src: 'screenshots/game-over.webp',
              sizes: '780x1688',
              type: 'image/webp',
              form_factor: 'narrow',
              label: 'Game over with the chart of the game',
            },
            {
              src: 'screenshots/wide.webp',
              sizes: '1280x800',
              type: 'image/webp',
              form_factor: 'wide',
              label: 'Banked: show it the hand, it does the sums',
            },
          ],
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // The app's shell and every public page, every chunk, the fonts
          // (bundled, so nothing is fetched from elsewhere), the icons and
          // the landing page's pictures: after one visit the app and the
          // public pages open with no network. A page's address finds its
          // file ('/faq', faq.html) as the Worker's does.
          //
          // The scanner too: its runtime (the .wasm, 15 MB, 3.8 MB
          // compressed) and the big model with its config (src/scan/models.ts,
          // 10.2 MB), so the scan works offline from install. The small model
          // is not shipped (scannerModels: the phone build alone has it, and
          // no service worker). (Nor are the fp32 and portrait exports.) A new
          // model comes with a new version, as any file does.
          //
          // On a first visit the page is not yet the worker's: a scan screen
          // opened while the install is still fetching these follows its
          // progress and then takes them from the cache, rather than fetching
          // them a second time (public/sw-progress.js, src/scan/precache.ts).
          globPatterns: [
            '**/*.{js,mjs,css,html,svg,png,webp,woff2}',
            'assets/*.wasm',
            ...models.map((name) => `models/${name}.{onnx,json}`),
          ],
          // Not needed offline: the manifest's screenshots, the link preview,
          // the brand files and the on-demand demos.
          globIgnores: [
            'screenshots/**',
            'social-preview.png',
            'brand/**',
            'landing/clips/**',
            'assets/{TryHand,Preview}-*.js',
          ],
          // The runtime is the largest file (workbox skips anything over 2 MB
          // unless told).
          maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
          // Any address in the app gets its shell; other addresses not
          // precached go to the network (a 404 there).
          navigateFallback: 'app.html',
          navigateFallbackAllowlist: [APP_PATHS],
          cleanupOutdatedCaches: true,
          // The first install takes charge of the page it was installed from
          // (and any other open), so that page's scan then reads the
          // scanner's files from the cache. Only the first: a new version
          // still waits for Home's Reload.
          clientsClaim: true,
          // Deletes the caches older builds filled with the runtime and model
          // when the camera was first used (public/sw-cleanup.js), and tells
          // a waiting page how far the install has fetched the scanner's
          // files (public/sw-progress.js).
          importScripts: ['sw-cleanup.js', 'sw-progress.js'],
        },
      }),
    ],
    test: {
      environment: 'jsdom',
    },
  }
})
