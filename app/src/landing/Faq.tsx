import type { ReactNode } from 'react'
import { APP_NAME } from '../appName'
import { describeScore, SEVEN_CARD_BONUS, scoreHand } from '../scoring'
import { CALCULATOR, FAQ, PRIVACY, SCORING } from './pages'
import { Intro, OpenApp, PageShell } from './Site'

// Real questions, short answers. The page is questions and answers and
// nothing else, so its structured data is a FAQPage built from this same
// list (src/landing/structuredData.ts).

// The ×2 answer's hand, scored by the app's own code.
const DOUBLED = scoreHand(['n11', 'n8', 'n5', 'x2', 'plus6'])

export interface Question {
  id: string
  question: string
  answer: ReactNode
}

export const QUESTIONS: Question[] = [
  {
    id: 'free',
    question: `Is ${APP_NAME} free?`,
    answer: <p>Yes. No ads, no account and nothing to buy.</p>,
  },
  {
    id: 'version',
    question: 'Which version of Flip 7 does it score?',
    answer: (
      <p>
        The original game: number cards from 0 to 12, the plus cards, the ×2, and Freeze, Flip Three and Second Chance.
        A hand holding a Second Chance and two of a number is not a bust: the number counts once, and the second copy
        adds nothing. Flip 7 With a Vengeance is not supported yet.
      </p>
    ),
  },
  {
    id: 'offline',
    question: 'Does it work offline?',
    answer: (
      <p>
        Yes. Once it has loaded on your phone it opens and keeps score with no connection, best added to your home
        screen. The camera scan downloads in the background on your first visit; after that it works offline too.
      </p>
    ),
  },
  {
    id: 'iphone',
    question: 'How do I put it on an iPhone’s home screen?',
    answer: (
      <p>
        In Safari, tap Share at the bottom of the screen, scroll down and tap Add to Home Screen, then Add. Other
        browsers on an iPhone have Add to Home Screen in their Share menu too; if yours does not, open the page in
        Safari and add it from there.
      </p>
    ),
  },
  {
    id: 'android',
    question: 'And on Android?',
    answer: (
      <p>
        In Chrome, tap the menu (⋮), then Add to Home screen or Install app, then Install. In Samsung Internet, tap the
        menu (≡), then Add page to, then Home screen. Where the browser allows it, the Install on your phone button on
        the home page does this for you.
      </p>
    ),
  },
  {
    id: 'camera',
    question: 'Does the camera upload anything?',
    answer: (
      <p>
        No. The scanner runs in your browser, on your phone. No picture leaves it: nothing is recorded, kept or
        uploaded, and {APP_NAME} has no server to send it to. See <a href={PRIVACY.path}>privacy</a>.
      </p>
    ),
  },
  {
    id: 'stored',
    question: 'Where are my games kept?',
    answer: (
      <p>
        On your phone, in the browser’s storage, and nowhere else. Clearing the site’s data in the browser, or removing
        the app, deletes them.
      </p>
    ),
  },
  {
    id: 'double',
    question: 'How do the ×2 and the bonus for seven numbers score?',
    answer: (
      <p>
        The ×2 doubles your number cards only; the plus cards are added after it. Seven different number cards add{' '}
        {SEVEN_CARD_BONUS}, which is not doubled. So 11, 8, 5, ×2 and +6 is {describeScore(DOUBLED)}: {DOUBLED.score}.
        There is more in <a href={SCORING.path}>how scoring works</a>, and the{' '}
        <a href={CALCULATOR.path}>score calculator</a> works out any hand.
      </p>
    ),
  },
  {
    id: 'wrong-scan',
    question: 'The scan read a card wrong. How do I fix it?',
    answer: (
      <p>
        Tap the right cards under the picture: a card you tap stays as you set it, and the scan does not change it
        again. A hand that locks waits for you: fix any card it misread, or tap Rescan, then tap Save. Holding a card
        for half a second takes it off. To change a hand already saved, tap the player on the round screen; for an
        earlier round, tap the list button at the top of their hand and choose the round. The camera button there scans
        the cards again.
      </p>
    ),
  },
  {
    id: 'new-phone',
    question: 'How do I move my games to a new phone?',
    answer: (
      <p>
        Not fully, yet. On the old phone, open Player stats from Home and tap Export all data at the end of the list: it
        saves a file with every game and player. {APP_NAME} cannot read that file back in yet, so keep it until it can.
      </p>
    ),
  },
  {
    id: 'official',
    question: 'Is it from the makers of Flip 7?',
    answer: (
      <p>
        No. {APP_NAME} is an unofficial score keeper, not affiliated with or endorsed by the game’s makers, and uses
        none of the game’s artwork.
      </p>
    ),
  },
]

export function Faq() {
  return (
    <PageShell page={FAQ}>
      <Intro title="Questions">
        <p>About {APP_NAME}, the free score keeper for the original Flip 7, and about scoring the game.</p>
      </Intro>

      <div className="flex flex-col">
        {QUESTIONS.map((q) => (
          <section
            key={q.id}
            id={q.id}
            aria-labelledby={`${q.id}-q`}
            className="grid gap-3 border-t border-track py-7 min-[800px]:grid-cols-12 min-[800px]:gap-x-8 min-[800px]:py-9"
          >
            <h2 id={`${q.id}-q`} className="m-0 text-body leading-[1.4] font-semibold min-[800px]:col-span-4">
              {q.question}
            </h2>
            <div className="max-w-[60ch] text-body leading-[1.55] text-soft min-[800px]:col-span-8 [&_a]:text-text [&_a]:underline [&_p]:m-0">
              {q.answer}
            </div>
          </section>
        ))}
      </div>

      <OpenApp title="Try it on your next game.">
        <p>Free, no account, and nothing leaves your phone.</p>
      </OpenApp>
    </PageShell>
  )
}

export default Faq
