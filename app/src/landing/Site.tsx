import { type ReactNode, useSyncExternalStore } from 'react'
import { APP_NAME, TAGLINE } from '../appName'
import { APP_BASE } from '../boot'
import { Lockup } from '../brand/Logo'
import { BUILD, describeBuild } from '../build'
import { buttonClass } from '../components/Button'
import { InstallButton } from '../components/Install'
import { hasData } from './hasData'
import { HOME, PAGES, type PageInfo } from './pages'

// What every public page shares: the header with the way into the app, the
// footer with the other pages and what Banked is (unofficial, not
// affiliated), and the pieces the guides are written with, in the landing
// page's type scale and 12-column grid.

// The public repository, linked from the footer.
const SOURCE_URL: string | null = 'https://github.com/benwallacestock/banked'

export function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    // Storage blocked: a first visit, as far as the page can tell.
    return undefined
  }
}

// Whether this browser has used the app. The prerendered page says "Open the
// app" (a first visit); a returning visitor's page changes to "Continue to
// the app" once it has hydrated, so the two never mismatch.
export function useReturning(storage?: Storage): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => hasData(storage ?? browserStorage()),
    () => false,
  )
}

function noSubscribe() {
  return () => {}
}

// The page's frame. Inner pages get a breadcrumb back to the home page
// (the BreadcrumbList in their structured data says the same).
export function PageShell({ page, children }: { page: PageInfo; children: ReactNode }) {
  const home = page === HOME
  return (
    // An installed app opening the home page goes to the app before it shows.
    <div className={`flex min-h-dvh flex-col print:min-h-0 ${home ? 'hide-standalone' : ''}`}>
      <header className="mx-auto flex w-full max-w-[1080px] items-center justify-between gap-4 px-safe pt-safe pb-2 print:hidden">
        {home ? (
          <Lockup height={30} />
        ) : (
          <a href="/" aria-label={`${APP_NAME} home`}>
            <Lockup height={30} />
          </a>
        )}
        {/* Under 800px the home page's own buttons are just below, so the
            header leaves this one out rather than say it twice. It keeps its
            room, and the wordmark sits where it does on every page. */}
        <a
          href={APP_BASE}
          className={`${buttonClass('secondary', 'sm')} inline-flex items-center ${home ? 'max-[800px]:invisible' : ''}`}
        >
          Open the app
        </a>
      </header>
      {!home && (
        <nav aria-label="Breadcrumb" className="mx-auto w-full max-w-[1080px] px-safe pt-6 print:hidden">
          <ol className="m-0 flex list-none flex-wrap gap-2 p-0 text-caption text-muted">
            <li>
              <a href="/" className="text-text underline">
                {APP_NAME}
              </a>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page">{page.name}</li>
          </ol>
        </nav>
      )}
      <main className="mx-auto w-full max-w-[1080px] px-safe print:max-w-none print:p-0">{children}</main>
      <SiteFooter current={page} />
    </div>
  )
}

function SiteFooter({ current }: { current: PageInfo }) {
  return (
    <footer className="mt-auto border-t border-track print:hidden">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-4 px-safe pt-6 pb-safe text-caption leading-[1.45] text-muted">
        <nav aria-label="Pages">
          <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0">
            {PAGES.filter((p) => p !== HOME).map((p) => (
              <li key={p.path}>
                {p === current ? (
                  <span aria-current="page">{p.name}</span>
                ) : (
                  <a href={p.path} className="text-text underline">
                    {p.name}
                  </a>
                )}
              </li>
            ))}
            {SOURCE_URL && (
              <li>
                <a href={SOURCE_URL} className="text-text underline">
                  Source
                </a>
              </li>
            )}
          </ul>
        </nav>
        <p className="m-0 max-w-[60ch]">{TAGLINE}, the original game. Not affiliated with or endorsed by its makers.</p>
        {import.meta.env.MODE === 'phone' && <p className="m-0">Build {describeBuild(BUILD)}</p>}
      </div>
    </footer>
  )
}

// Open the app (or carry on), and installing (src/components/Install.tsx).
export function Actions({ storage }: { storage?: Storage }) {
  const returning = useReturning(storage)
  return (
    <div className="flex flex-col gap-2 min-[480px]:flex-row">
      <a
        href={APP_BASE}
        className={`${buttonClass('primary')} inline-flex items-center justify-center px-6 min-[480px]:w-auto`}
      >
        {returning ? 'Continue to the app' : 'Open the app'}
      </a>
      <InstallButton className="px-6" />
    </div>
  )
}

// The end of a guide: the way into the app, under a rule.
export function OpenApp({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-6 border-t border-track py-14 min-[800px]:py-20 print:hidden"
    >
      <h2 className="m-0 max-w-[24ch] font-display text-statement leading-[1.12] font-semibold">{title}</h2>
      <div className="max-w-[60ch] text-lede leading-[1.5] text-soft [&_a]:text-text [&_a]:underline [&_p]:m-0">
        {children}
      </div>
      <Actions />
    </section>
  )
}

// A guide's title and opening paragraph.
export function Intro({ title, children }: { title: string; children: ReactNode }) {
  return (
    // The title has room to spare on a desktop, so it is one line in the
    // fallback font as in the web font, and nothing moves when that arrives.
    <div className="flex max-w-[760px] flex-col gap-3 pt-8 pb-12 min-[800px]:pt-14 min-[800px]:pb-16 print:hidden">
      <h1 className="m-0 font-display text-statement leading-[1.12] font-semibold text-balance">{title}</h1>
      <div className="flex max-w-[60ch] flex-col gap-3 text-lede leading-[1.5] text-soft [&_a]:text-text [&_a]:underline [&_p]:m-0">
        {children}
      </div>
    </div>
  )
}

// A part of a page under a thin rule, its title beside it on a desktop. Its
// own paragraphs and lists are set as prose; anything drawn inside keeps its
// own layout.
export function Part({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section
      id={id}
      className="grid gap-4 border-t border-track py-8 min-[800px]:grid-cols-12 min-[800px]:gap-x-8 min-[800px]:py-12 print:hidden"
    >
      <h2 className="m-0 text-body leading-[1.4] font-semibold min-[800px]:col-span-3">{title}</h2>
      <div className="flex max-w-[60ch] flex-col gap-3 text-body leading-[1.55] text-soft min-[800px]:col-span-9 [&_a]:text-text [&_a]:underline [&_p]:m-0 [&_strong]:font-semibold [&_strong]:text-text [&>ol]:m-0 [&>ol]:flex [&>ol]:list-decimal [&>ol]:flex-col [&>ol]:gap-2 [&>ol]:pl-5 [&>ol>li]:pl-1 [&>ul]:m-0 [&>ul]:flex [&>ul]:list-disc [&>ul]:flex-col [&>ul]:gap-2 [&>ul]:pl-5 [&>ul>li]:pl-1">
        {children}
      </div>
    </section>
  )
}

// A card as the hero draws it: our own blank card, the value only, none of
// the game's artwork. Small enough for a row of eight on a phone.
export function CardChip({ label, size = 'md' }: { label: string; size?: 'md' | 'sm' }) {
  return (
    <span
      className={`flex aspect-[5/7] shrink-0 items-center justify-center rounded-card bg-card font-display font-semibold text-bg ${
        size === 'md' ? 'w-[clamp(34px,9vw,56px)] text-[clamp(15px,4vw,22px)]' : 'w-9 text-[15px]'
      }`}
    >
      {label}
    </span>
  )
}
