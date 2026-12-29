# Card scanner: UI spec (direction D)

The design record for Banked's screens. The artboards are in `screens/`, one static HTML file per screen named by its number below (D1 to D13); open one in a browser. D14 (the round) has no artboard and is described here in words. Code comments refer to these numbers.

Sample data in the mockups (player names, scores, date) is invented. The artboards show `[APP NAME]` where the name goes; the app is called Banked.

## Product constraints

- Free, no ads, no accounts, no game branding, never described as AI.
- Mobile portrait first. Installable, works offline, game state saved on the device.
- Scoring only. One player's hand at a time.
- Scanning is optional. Tap entry must work fully without a camera.
- Base game only. No expansion-specific cards in this version.

## Stack and style rules

- Base UI primitives styled with Tailwind.
- Solid surfaces, 1px borders, no gradients, no glass, no glow, no shadows on UI chrome.
- Radius 8px on controls and panels (6px on drawn cards). No pill buttons.
- No transform, scale, bounce or spring effects. State changes are colour and border changes, eased over about 150ms.
- No emoji. Icons are 1.8px-stroke line icons.
- Dark theme only for now.

## Tokens

| Token | Value | Use |
|---|---|---|
| bg | `#0F1110` | Screen background, text on primary button |
| surface | `#1A1D1B` | Keys, inputs, panels |
| track | `#333935` | Hairlines, progress track |
| border | `#4A514C` | Control borders |
| border-dashed | `#6B736E` | "Add player" dashed border |
| text | `#F2F4F2` | Primary text, primary button fill, selected key fill |
| muted | `#A9AFAB` | Secondary text (never smaller than 13px) |
| neutral | `#8E9590` | Secondary marks |
| ok | `#3DDC84` | Settled or locked |
| warn | `#F5B83D` | Still settling (always paired with a dashed border) |
| action | `#9AA09C` | Outline on action cards in the camera view |
| danger | `#FF9C8A` | Bust text |
| camera-bg | `#262A27` | Camera strip placeholder before video starts |

Type: Inter (400, 500, 600) for text. Space Grotesk (600, 700) for headings and every number. Use tabular numerals for scores.

| Role | Size / weight |
|---|---|
| Screen title | 30px / 700, Space Grotesk |
| Live hand score | 44px / 700, Space Grotesk |
| Player total in lists | 24px / 600, Space Grotesk |
| Header total | 20px / 600, Space Grotesk |
| Key label | 17 to 18px / 600, Space Grotesk |
| Body, buttons | 15 to 16px / 500 or 600 |
| Secondary | 14px |
| Caption, section label | 13px / 600 |

Spacing: 4, 6, 8, 10, 12, 16, 20, 24. Screen side padding 20px. Top padding is the safe-area inset plus about 8px; bottom padding 24px plus the safe-area inset. Do not draw a status bar.

Touch targets are at least 44px. Primary and bottom-bar buttons are 48px tall.

## Components

**Player header** (D1, D2, D7 to D10). One row: a back button to the round (D14), the centred name and total with a caption ("Total 80 · round 3 · 2 of 4 scored", or "changing a saved hand"), and a list button opening that player's hands round by round (D12, "All of Tom's hands"), shown once a round is done and not on a hand opened from that list (its room kept, so the name stays centred). No next or previous: players are picked on the round screen, in the order they go out.

**Camera strip** (D1, D2). 220px tall, full width, directly under the header. Live video with an outline on each detected card: solid ok = settled, dashed warn = settling, solid action-grey = action card. A status chip sits top-left ("Checking the 3, hold steady" / "Locked · 7 cards"). Hidden entirely when the camera is off.

**Keypad** (every entry screen). Three groups with 13px labels:
- Numbers: 0 to 12, five columns.
- Bonus: +2, +4, +6, +8, +10, ×2, six columns.
- Action cards, no points: Freeze, Flip three, Second chance, three columns.

Keys are toggle buttons with `aria-pressed`. Key height is 44px when the camera strip is showing and 56px (48px for action keys) when it is not. States:
- Off: surface fill, border.
- On: text-colour fill, dark label, action keys too.
- Unsure (scan only): 2px dashed warn border and warn label.
- Disabled (after a bust): 35% opacity.

A hand cannot hold two of the same card, so each key is a simple on/off.

**Bottom bar** (every entry screen). Top line: live score on the left; on the right the working ("31 ×2, +4 · 4 of 7 numbers") and "Total would be 184". Button row: camera toggle (48px square), Bust, and the primary "Save, next: {name}". The primary is disabled until at least one card is picked.

**List row** (D12, Player stats). Name with a 13px caption beneath, total on the right, 1px divider. About 56px tall, 68px with a chevron.

## Screens

| Artboard | Screen | Notes |
|---|---|---|
| D5 | Home | Shown on launch. Saved game panel with "Continue game" if one exists; "Start a new game"; "Add to home screen" only when the install prompt is available. |
| D6 | Setup | Editable player list in seating order, add and remove. Radio choice "Camera scan" or "Tapping cards" sets whether the camera starts on. Target is 200. Keep screen on as a checkbox row with its line ("The phone stays awake while a game is on. It uses more battery."), where a new player first meets it; the round has the same setting as an icon. |
| D1 | Entry, camera on, settling | Detected cards turn keys on. A doubtful card shows as unsure. Tapping any key overrides the scan for that card. |
| D2 | Entry, locked | All keys settled, the picture frozen with its ticks. A row under the picture reads "Locked: +{score} for {name}" with "Rescan". Bottom bar shows the score, new total, distance to 200 and "Save" ("Save, finish round" for the round's last hand), the one tap that saves. Nothing saves by itself. |
| D7 | Entry, camera off | Same screen without the strip; larger keys. This is the whole of manual mode. |
| D8 | Seven-number bonus | When seven number keys are on, show the green banner and include +15 in the score. |
| D9 | Bust | After tapping Bust: keypad disabled, score area reads "Bust", buttons become "Undo bust" and "Done" (back to the round; "Finish round" for its last hand). With the camera on, the strip keeps its place and size, reading "Bust" with the camera paused until "Undo bust", so nothing on the screen moves. |
| D10 | Camera blocked | Strip replaced by a message with "Try again" and "Use tap only". Keypad stays usable. |
| D14 | Round | The game's own screen while it is played. Every player in seating order as a 64px tile: still to score a raised tile (surface, border) with "To scan" (or "To enter") in warn and a chevron; scored flat, "+66" in ok with a tick or "Bust" in danger, the cards small beside it; the running total on the right. The game's one list of players: seating order kept (players find themselves by seat), and the leader marked rather than the list ranked, their total in ok with "Leads" in ok beside the name (shared leads mark each; nobody leads on 0). The subtitle says "3 of 5 scored · first to 200", or before anyone has a point "Tap a player when they are out of the round to scan their hand", and under it, on the totals so far, "Maya leads Tom by 30 and is 97 short of 200" ("past 200" once over it; "with 3 rounds to play" in a fixed number of rounds). A tile opens that player's hand (Entry); a scored one opens it to change; earlier rounds are the hand's list button (D12). Under the list, quiet (the bust button's outline, never the primary's fill), whenever someone is still to score: "Bust everyone" before anyone is scored, "Bust the rest" once someone is (either asks "Bust Tom, Lena and Sam?", naming every player still to score, then busts each with no cards and ends the round, or goes to the result if it leaves someone on the target, one step for undo). After a round where everyone bust, Round done names no leader while nobody has a point ("Nobody has a point yet"). At the app bar's right, Keep screen on as an icon toggle (48px, `aria-pressed`): a sun (a solid disc and eight rays, in ok) while the screen is kept on, a crescent moon (an outline, in text) while it may sleep, each the icon's full size, so the two differ in shape and fill as well as colour; a tap says "Screen stays on" or "Screen can sleep", announced and in muted caption text that fades, over the bar so nothing moves: beside the button, level with the icon, or, where the title leaves less than 16px for it (a big text size on a narrow phone), in a small chip under the button, over the subtitle; disabled, the moon at reduced opacity, where the browser has no wake lock. Not on D3. "Undo last" and "End game" at the foot. Scrolls past about eight players. |
| D11 | Standings | Retired. D14 is the one list of players: what Standings had lives there (the leader and the lead line, this round's state, Undo last, Keep screen on), on D12 (each player's earlier rounds, opened from the hand's list button), on D3 (Undo last) and on Game over's "Change a hand" (below). `/standings` goes to the round, or the result once the game is over. |
| D3 | Round done | Shown when the last hand of a round is saved: D14's tiles with this round's hands, each opening its hand to change it, and the leader line ("Nobody has a point yet" while nobody has one). "Start round {n}", "Undo last" (undoing the round's last hand reopens the round), "End game". Once the game is over, the same screen titled "Change a hand" is Game over's "Change a hand": the last round's tiles (no leader mark), each opening that player's hands (D12); "See the result" and "Undo last" (undoing the winning hand goes back to its round). |
| D12 | Change a hand | One player's rounds with the cards in each, from the list button on their hand or a tile of Game over's "Change a hand"; back returns there. Tapping a round reopens it on the entry screen; totals recalculate on save. |
| D4 | Game over | Shown when a round ends with someone on 200 or more. Winner, running-totals chart for every player (each line solid, in its own colour and end marker, the winner green; beyond eight players the rest faint grey; past twelve the scores are the key), biggest round, busts, lead changes, final scores. "Share result as an image", "Rematch", "New game". |
| D13 | Share image | 1080×1350 image rendered for the share button. No app branding. |

## Flow

1. Launch → Home (D5). Continue → the round (D14). New game → Setup (D6) → the round (D14).
2. Hands are scored as players go out of the round (bust, stay or frozen), in any order: the round (D14) → tap a player → Entry (D1 or D7) → Save → back to the round. The camera runs only on Entry.
3. With the camera on, a lock (D2) waits: the player checks the keys (fixing any) and taps "Save". The next hand opened from the round does not lock on the saved cards while they stay in view (until the view holds no cards, or a card the saved hand did not have, or only part of the saved hand steadily for a second, or "Scan them" is tapped). The chip says what to do: "Last hand’s cards: clear them or Scan them", with "Same hand for {name}?" and Scan them under the picture; while only part of the saved hand is in view it reads "Fewer cards than the last hand, hold steady".
4. After the last player of a round → Round done (D3) → next round, or Game over (D4) if anyone has 200 or more. A round that ends with seven numbers still needs everyone scored: the others bank what they hold.
5. A player's earlier hands (D12) open from the list button on their hand; Game over's "Change a hand" opens the last round's players, each opening their hands. Entry's back button returns to the round without saving, the keys kept for the round.

## Behaviour rules

- **Scoring:** add the number cards; double that if ×2 is on; add the plus cards; then add 15 if seven number cards are on. Action cards score nothing. Bust scores 0.
- **Lock (camera on):** lock when the same set of cards holds for about one second, every card is confident, none touches the frame edge, and the hand is legal (no duplicates). Keep only the best detection per card type.
- **Manual override wins:** once the user taps a key during a scan, the scanner must not change that key again for this hand.
- **Camera toggle:** switches the strip on or off for the current hand and remembers the choice for the rest of the game. The setup choice only sets the starting state.
- **Camera warm-up:** load the model during setup and keep the camera stream warm between players.
- **Undo:** "Undo last" on the round, Round done and Game over's "Change a hand" reverts the most recent saved hand. "Undo bust" reverts a bust before moving on.
- **Persistence:** save after every hand. Reloading the app returns to Home with "Continue game".
- **Colour is never the only signal:** settled vs settling also differs by solid vs dashed; bust is always a word.

## Accessibility

- Real `button`, `input`, `label` and radio elements. Icon-only buttons have an `aria-label`.
- Text contrast at least 4.5:1. Muted text on bg passes; do not use muted text on the track colour for anything but disabled controls.
- Announce lock, save and bust through a polite live region.
- Honour `prefers-reduced-motion`: drop the easing, and the lock's gesture (the frame round the strip simply appears, the score shows without counting up).

## Open decisions

- Camera strip height: 220px keeps the keypad visible but may be small for a spread-out hand. Make it a single constant so it is easy to tune after the detector test.
- No auto-advance after a lock: at the table, players missed that it had moved on and scanned one hand for two players. One tap saves.
- Whether "Start a new game" with a saved game in progress asks for confirmation.
