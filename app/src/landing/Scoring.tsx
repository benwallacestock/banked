import { APP_NAME } from '../appName'
import type { CardName } from '../cards'
import { keyLabel } from '../entry'
import { describeScore, type ScoreBreakdown, SEVEN_CARD_BONUS, scoreHand } from '../scoring'
import { CALCULATOR, SCORING, SHEET } from './pages'
import { CardChip, Intro, OpenApp, PageShell, Part } from './Site'

// How a hand scores, from docs/classes.md and src/scoring.ts. The worked
// hands are scored by scoreHand as the page is drawn (at build time, and
// again when it hydrates), so the figures on the page are the app's own and
// cannot drift from it.

export interface Example {
  title: string
  cards: CardName[]
  // What the hand shows, in a sentence.
  note: string
  // The usual wrong answer, worked the wrong way from the same cards.
  mistake?: { score: (b: ScoreBreakdown) => number; why: string }
}

export const EXAMPLES: Example[] = [
  {
    title: 'Number cards and a plus card',
    cards: ['n12', 'n9', 'n6', 'plus4'],
    note: 'Add the numbers, then the plus card.',
  },
  {
    title: 'The ×2 with a plus card',
    cards: ['n11', 'n8', 'n5', 'x2', 'plus6'],
    note: 'The ×2 doubles the number cards. The +6 is added after.',
    mistake: {
      score: (b) => (b.numberTotal + b.plusTotal) * 2,
      why: 'doubling the +6 as well',
    },
  },
  {
    title: 'Seven numbers with the ×2',
    cards: ['n10', 'n9', 'n7', 'n5', 'n3', 'n2', 'n0', 'x2'],
    note: 'Seven different numbers, the 0 among them. Double the numbers, then add the 15: the bonus is not doubled.',
    mistake: {
      score: (b) => (b.numberTotal + b.sevenCardBonus) * 2,
      why: 'doubling the bonus as well',
    },
  },
  {
    title: 'A bust',
    cards: ['n10', 'n10', 'n7', 'x2', 'plus8'],
    note: 'Two 10s. The hand scores nothing, the ×2 and the +8 included.',
  },
]

export function Scoring() {
  return (
    <PageShell page={SCORING}>
      <Intro title="How scoring works in Flip 7">
        <p>
          A hand you bank scores in four steps, always in this order. The order matters as soon as the hand holds the
          ×2.
        </p>
      </Intro>

      <Part title="The four steps">
        <ol>
          <li>
            <strong>Add up your number cards.</strong> Each is worth what it shows, from 0 to 12.
          </li>
          <li>
            <strong>If you have the ×2, double that total.</strong> It doubles the number cards and nothing else.
          </li>
          <li>
            <strong>Add your plus cards:</strong> +2, +4, +6, +8 and +10.
          </li>
          <li>
            <strong>If you have seven different number cards, add {SEVEN_CARD_BONUS}.</strong> Seven numbers ends the
            round.
          </li>
        </ol>
        <p>
          That is your score for the round, added to your total. The first player on 200 or more at the end of a round
          wins; if more than one gets there, the highest total wins.
        </p>
      </Part>

      <Part title="Busts">
        <p>
          Turn over a number you already have and you bust: the hand scores 0 for the round, whatever else is in it, the
          ×2 and plus cards included. Your total from earlier rounds stays as it was.
        </p>
      </Part>

      <Part title="Cards that score nothing">
        <p>Freeze, Flip Three and Second Chance change how a round plays, but add no points to a hand.</p>
        <p>
          A Second Chance saves you from one bust: you discard it together with the second copy of the number, and that
          second copy adds nothing to your total. If both are still on the table when you score the hand, {APP_NAME}{' '}
          counts the number once and does not call it a bust.
        </p>
      </Part>

      <Part title="Worked hands">
        <p>Each scored by the same code {APP_NAME} uses, so the figures here are the ones the app gives.</p>
        <div className="flex flex-col">
          {EXAMPLES.map((example) => (
            <WorkedExample key={example.title} example={example} />
          ))}
        </div>
      </Part>

      <Part title="Keeping score">
        <p>
          To check one hand, tap it into the <a href={CALCULATOR.path}>score calculator</a>. For paper, there is a{' '}
          <a href={SHEET.path}>printable score sheet</a> with these steps in the corner.
        </p>
      </Part>

      <OpenApp title="Let it do the sums">
        <p>
          {APP_NAME} scores every hand this way: show the camera the cards or tap them in, and it keeps everyone's total
          to 200.
        </p>
      </OpenApp>
    </PageShell>
  )
}

export default Scoring

function WorkedExample({ example }: { example: Example }) {
  const result = scoreHand(example.cards)
  const wrong = example.mistake?.score(result.breakdown)
  return (
    <article className="flex flex-col gap-3 border-t border-track py-6 first:border-t-0 first:pt-2">
      <h3 className="m-0 text-body font-semibold text-text">{example.title}</h3>
      <ul className="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="The cards">
        {example.cards.map((card, i) => (
          <li key={`${card}-${i}`}>
            <CardChip label={keyLabel(card)} />
          </li>
        ))}
      </ul>
      <p className="font-display text-text">{result.bust ? 'Bust: 0' : `${describeScore(result)} = ${result.score}`}</p>
      <p>{example.note}</p>
      {wrong !== undefined && (
        <p className="text-secondary text-muted">
          Not {wrong}, which is {example.mistake?.why}.
        </p>
      )}
    </article>
  )
}
