import { type ComponentType, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { APP_NAME, TAGLINE } from '../appName'
import { CALCULATOR, FAQ, HOME, SCORING, SHEET } from './pages'
import { Actions, PageShell } from './Site'
import { MAX_PLAYERS, MIN_PLAYERS } from './sheetLayout'

// The page a browser visitor sees at '/': what Banked is, and the way into
// the app (an installed app never sees it; src/boot.ts). One idea carries
// it: a hand of cards becoming a banked score. Light on purpose: it loads
// none of the app's screens, its storage or the scanner, only a look at
// whether this browser has used the app.

// Real screens from the app, with sample data, in the order a game goes: the
// round, a hand scanned, the game over, a player's record. The scan is the
// real entry screen over drawn stand-in cards (plain shapes, our own
// numerals), read by the real scan code; no photo of a card. Each is the
// whole screen of a 390×720 phone, at 560px wide.
const SCREENS = [
  {
    src: '/landing/round.webp',
    alt: 'Round 4: Maya +28 with 103 and leading Tom by 30, Tom to scan with 73, Priya bust with 67, Jon to scan with 48',
    caption: 'Every player of the round on one screen. Tap a player as they go out.',
  },
  {
    src: '/landing/scan.webp',
    alt: "Scanning Tom's hand: four drawn cards, 12, 9, 6 and +4, each with a ticked badge; Locked · 4 cards; +31, Tom 73 to 104",
    caption: 'Show the camera their hand, or tap the cards in. It adds up the score.',
  },
  {
    src: '/landing/game-over.webp',
    alt: 'Game over: Maya wins with 207, a chart of every round, her 73-point hand and the 35-point comeback',
    caption: 'The whole game in one chart at the end, ready to share as a picture.',
  },
  {
    src: '/landing/player.webp',
    alt: "Maya's page: 7 games, 1 win, average hand 22, bust rate 24%, her best hand and her hands over time",
    caption: "Each player's record across every game on your device.",
  },
]
const SCREEN_SIZE = { width: 560, height: 1034 }

const HAND = ['12', '9', '6', '+4']

// A round as the app plays it (the round screen, D14, and Entry).
const STEPS = [
  'As each player goes out, scan their hand or tap the cards in.',
  'Check the score and save it, or mark them bust.',
  'The totals and who leads update with each hand, until the round is done.',
]

const GUIDES = [
  { page: SCORING, line: 'The four steps, worked hands, and the usual mistakes with the ×2.' },
  { page: CALCULATOR, line: 'Tap the cards in one hand and see its score, with the working.' },
  {
    page: SHEET,
    line: `A score sheet to print for ${MIN_PLAYERS} to ${MAX_PLAYERS} players, on A4 or Letter, if you would rather use paper.`,
  },
  { page: FAQ, line: 'Free, offline, installing it, the camera, and moving to a new phone.' },
]

export function Landing({ storage }: { storage?: Storage }) {
  return (
    <PageShell page={HOME}>
      {/* On a phone or a tablet, one column: the words and the two buttons,
          then the clip, then the worked hand. From 800px the clip has a
          column of its own beside the other two; the second row's 1fr takes
          whatever height the phone has to spare, so the worked hand sits
          straight under the buttons. */}
      <section
        aria-labelledby="hero"
        className="grid items-start gap-6 py-8 min-[800px]:grid-cols-[7fr_5fr] min-[800px]:grid-rows-[auto_1fr] min-[800px]:gap-x-10"
      >
        <div className="flex flex-col gap-6">
          <h1 id="hero" className="m-0 font-display text-hero leading-[0.98] font-bold tracking-[-0.03em]">
            <span className="block">Show it the hand.</span>
            <span className="block">It does the sums.</span>
          </h1>
          <p className="m-0 max-w-[46ch] text-lede leading-[1.5] text-soft">
            {TAGLINE}. Show the camera each player's hand, or tap the cards in, and {APP_NAME} keeps the totals and says
            who leads.
          </p>
          <Actions storage={storage} />
        </div>
        <Phone />
        <WorkedHand />
      </section>

      <Section label="How a round goes">
        <ol className="m-0 grid list-none gap-0 p-0 min-[800px]:grid-cols-3 min-[800px]:gap-8">
          {STEPS.map((step, i) => (
            <li
              key={step}
              className="flex gap-4 border-t border-track py-4 first:border-t-0 first:pt-0 last:pb-0 min-[800px]:flex-col min-[800px]:gap-3 min-[800px]:border-t-0 min-[800px]:py-0"
            >
              <span className="font-display text-panel-title leading-[1.2] font-semibold text-muted">{i + 1}</span>
              <span className="text-lede leading-[1.4] font-medium">{step}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section label="In the app" wide>
        <section
          aria-label="Screens from the app"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling strip must be reachable from the keyboard
          tabIndex={0}
          className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto px-5 pb-2 min-[1024px]:mx-0 min-[1024px]:grid min-[1024px]:grid-cols-4 min-[1024px]:gap-8 min-[1024px]:overflow-visible min-[1024px]:px-0"
        >
          {SCREENS.map((s) => (
            <Screen key={s.src} {...s} />
          ))}
        </section>
      </Section>

      <section aria-label="In short" className="border-t border-track py-8 min-[800px]:py-20">
        <p className="m-0 max-w-[22ch] font-display text-statement leading-[1.12] font-semibold tracking-[-0.01em]">
          Free. No ads. No account. Works offline. Nothing leaves your device.
        </p>
      </section>

      <Section label="How the scan works">
        <p className="m-0 max-w-[60ch] text-lede leading-[1.55] text-soft">
          The scanner runs in the browser on your phone and reads the cards in view. The picture never leaves your
          device: nothing is uploaded, and there is no server. When the same hand has held steady for a moment it locks
          and shows the score. Fix any card it misread, tap Save, and you are back at the round to pick whoever is out
          next.
        </p>
      </Section>

      <Section label="Rules and guides">
        <div className="flex flex-col gap-6">
          <p className="m-0 max-w-[60ch] text-lede leading-[1.55] text-soft">
            {APP_NAME} scores the original Flip 7: number cards, plus cards, the ×2, the 15 for seven numbers and busts.
            Flip 7 With a Vengeance is not supported yet.
          </p>
          <ul className="m-0 grid list-none gap-0 p-0 min-[800px]:grid-cols-2 min-[800px]:gap-x-8">
            {GUIDES.map((g) => (
              <li key={g.page.path} className="border-t border-track py-4 last:pb-0">
                <a href={g.page.path} className="text-lede leading-[1.4] font-medium text-text underline">
                  {g.page.name}
                </a>
                <p className="m-0 mt-1 text-secondary leading-[1.45] text-muted">{g.line}</p>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <section aria-labelledby="next-game" className="flex flex-col gap-6 border-t border-track py-8 min-[800px]:py-20">
        <h2 id="next-game" className="m-0 font-display text-statement leading-[1.12] font-semibold">
          Try it on your next game.
        </h2>
        <Actions storage={storage} />
      </section>
    </PageShell>
  )
}

export default Landing

// Keep one phone in the layout. The still from the tour works offline too.
// Beside the headline it is sized to the window's height as well (32svh, as
// on a phone, from 200px to 300px wide), so the whole hero fits a laptop's
// screen. The still keeps the room the clip's controls take, over the phone
// beside the headline and under it on a phone (Preview), so nothing moves
// when the clip arrives.
function Phone() {
  const frame = useRef<HTMLElement>(null)
  const [Player, setPlayer] = useState<ComponentType<{ visible: boolean }>>()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry!.isIntersecting))
    observer.observe(frame.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (visible && !Player)
      void import('./Preview').then(
        (module) => setPlayer(() => module.default),
        () => {
          // Offline. Leave the still in place.
        },
      )
  }, [visible, Player])
  return (
    <figure
      ref={frame}
      className="m-0 mx-auto flex w-full flex-col gap-3 min-[800px]:col-start-2 min-[800px]:row-span-2 min-[800px]:row-start-1 min-[800px]:max-w-[min(300px,max(200px,32svh))] min-[800px]:gap-6"
    >
      {Player ? (
        <Player visible={visible} />
      ) : (
        <div className="preview-frame mb-14 min-[800px]:mt-19 min-[800px]:mb-0">
          <img
            src="/landing/scan.webp"
            alt="Four cards locked at 31 for Tom"
            loading="lazy"
            width={624}
            height={1350}
            className="block aspect-[624/1350] w-full rounded-[18px] bg-bg object-contain"
          />
        </div>
      )}
    </figure>
  )
}

// The example is also the first hand in the demo. The full calculator is
// available offline if the optional demo chunk cannot be fetched. On a phone
// it is a block of its own under the clip: the cards and the total on one
// line, the working under them, then Try a hand as a button. Beside the clip
// it sits under the buttons, Try a hand a link at the right.
function WorkedHand() {
  const [Demo, setDemo] = useState<ComponentType>()
  return (
    <div className="pt-4 min-[800px]:col-start-1 min-[800px]:row-start-2 min-[800px]:mt-3 min-[800px]:border-t min-[800px]:border-track min-[800px]:pt-6">
      {Demo ? (
        <Demo />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <figure className="m-0 flex items-center gap-3">
            <figcaption className="sr-only">A worked hand: 12, 9, 6 and +4 make 31, banked.</figcaption>
            <ol className="m-0 flex list-none gap-1 p-0 min-[800px]:gap-1.5" aria-hidden="true">
              {HAND.map((card) => (
                <li
                  key={card}
                  className="flex aspect-[5/7] w-[clamp(32px,9vw,64px)] items-center justify-center rounded-card bg-card font-display text-card-value font-semibold text-bg"
                >
                  {card}
                </li>
              ))}
            </ol>
            <span className="flex flex-col font-display text-body font-semibold text-ok max-[800px]:flex-row max-[800px]:items-baseline max-[800px]:gap-2 min-[1000px]:flex-row min-[1000px]:items-baseline min-[1000px]:gap-2">
              <span className="text-banked leading-none font-bold tracking-[-0.03em] text-ok">31</span>
              <span>banked</span>
            </span>
          </figure>
          <p className="m-0 mt-1 basis-full text-secondary text-muted min-[800px]:order-last">
            27, +4 · 3 of 7 numbers · takes the lead with 104
          </p>
          <a
            href={CALCULATOR.path}
            className="inline-flex min-h-11 items-center text-button font-semibold text-text underline underline-offset-4 max-[800px]:mt-2 max-[800px]:rounded-lg max-[800px]:border max-[800px]:border-border max-[800px]:px-4 max-[800px]:font-medium max-[800px]:no-underline max-[800px]:transition-colors max-[800px]:duration-150 max-[800px]:hover:bg-surface"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              void import('./TryHand').then(
                (module) => setDemo(() => module.default),
                () => location.assign(CALCULATOR.path),
              )
            }}
          >
            Try a hand
          </a>
        </div>
      )}
    </div>
  )
}

// A section under a thin rule: its small label in the first three columns
// and the content beside it, or (wide) the label over content the full width.
function Section({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  const id = useId()
  return (
    <section
      aria-labelledby={id}
      className={`grid gap-5 border-t border-track py-8 min-[800px]:gap-6 min-[800px]:py-20 ${
        wide ? '' : 'min-[800px]:grid-cols-12 min-[800px]:gap-x-8'
      }`}
    >
      <h2 id={id} className="m-0 text-caption font-semibold text-muted min-[800px]:col-span-3">
        {label}
      </h2>
      <div className={`min-w-0 ${wide ? '' : 'min-[800px]:col-span-9'}`}>{children}</div>
    </section>
  )
}

// A phone screen from the app, framed alike: in the strip on a phone or a
// tablet, the next one showing, and four in a row on a desktop, every top and
// caption lined up.
function Screen({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="m-0 w-[min(64vw,280px)] shrink-0 snap-start min-[1024px]:w-auto">
      <img
        src={src}
        width={SCREEN_SIZE.width}
        height={SCREEN_SIZE.height}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="block h-auto w-full rounded-card border border-track"
      />
      <figcaption className="mt-3 max-w-[40ch] text-secondary leading-[1.45] text-muted">{caption}</figcaption>
    </figure>
  )
}
