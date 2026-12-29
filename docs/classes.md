# Card classes

The detector, the generator and the app all use this list, in this order. The index is the class id.

| id | name | kind |
| --- | --- | --- |
| 0–12 | `n0` … `n12` | number card, worth its face value |
| 13 | `plus2` | plus card, +2 |
| 14 | `plus4` | plus card, +4 |
| 15 | `plus6` | plus card, +6 |
| 16 | `plus8` | plus card, +8 |
| 17 | `plus10` | plus card, +10 |
| 18 | `x2` | doubles the number-card total |
| 19 | `freeze` | action card, no score |
| 20 | `flip_three` | action card, no score |
| 21 | `second_chance` | action card, no score |
| 22 | `back` | card back, no score |

## Scoring a banked hand

1. Add the number cards.
2. If the hand holds `x2`, double that total.
3. Add the plus cards.
4. If the hand holds seven different number cards, add 15.

A bust scores 0 for the round. A banked hand never holds two of the same number card, except when a Second chance covered the second copy: in the game both are discarded, but a hand scanned before they are cleared away still shows them. The app scores such a hand as not a bust, counting the number once. Each Second chance covers one extra copy (a pair is one, three of a number two); a hand with more extra copies than Second chances is a bust. A hand marked bust with the Bust button is a bust whatever it holds. First player to 200 or more at the end of a round wins; highest total wins if several pass 200.
