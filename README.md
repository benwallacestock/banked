<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-github-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/lockup-github-light.svg">
    <img alt="Banked" src="docs/brand/lockup-github-light.svg" width="280">
  </picture>
</p>

<p align="center">An unofficial score keeper for Flip 7</p>

Banked adds up each round of the card game for you: point the phone's camera at a player's hand, or tap the cards in on a keypad. It keeps the game in progress, every finished game and each player's figures on your device. It is free, with no ads and no accounts, works offline and installs to the home screen.

> **Written by an AI.** All of Banked was written by Claude, with some parts by Codex, under human direction: nobody has read every line. It has a test suite and is used for real games, but it is young. Everything stays on your phone, so the worst it can do is add a hand up wrong: check the score before you save it.

<p align="center">
  <img src="docs/screens/scan.png" width="180" alt="The scan screen: the camera has read four drawn cards and locked the hand at 31 points.">
  <img src="docs/screens/entry.png" width="180" alt="The keypad for tapping a hand in, card by card.">
  <img src="docs/screens/round.png" width="180" alt="The round screen: each player's total and who leads.">
  <img src="docs/screens/game-over.png" width="180" alt="The end of a game: the winner and a chart of every round.">
</p>

## What it does

- Scores a hand from the camera or from a keypad of every card: numbers, plus cards, ×2 and action cards, with busts and the seven-number bonus.
- Keeps running totals to the target (200 unless changed, 50 to 1000) or for a fixed number of rounds, and says who leads, by how much and how far from the target: "Maya leads Tom by 30 and is 97 short of 200".
- Takes hands in any order, and any hand can be undone or changed later.
- Ends with the result, a chart of the game and a picture to share.
- Remembers players across games: past games, each player's stats, and renaming or merging players.
- Keeps everything in the browser's storage on the phone. There is no server.

## How the scan works

The scanner runs in the browser on the phone and reads the cards in view; the picture never leaves the device, nothing is uploaded and there is no server. When the same hand has held steady for a moment it locks and shows the score; fix any card it misread, then tap Save. The scan screenshot above and the [scan clip](docs/media/scan.gif) use drawn cards and simulated detections. The app tracks the cards, locks and scores the hand. The scanner's card detector is trained on generated pictures of cards (`generator/` and `training/`). The photos of the real cards those pictures are made from are not in this repo, as the card art belongs to the publisher; the repo has drawn placeholder cards instead, so the generator and training run from a fresh clone, and [`generator/README.md`](generator/README.md) explains how to cut out photos of your own cards.

## Run it

```sh
pnpm --dir app install
pnpm --dir app dev     # http://localhost:5173 (the landing page; the app is at /app)
```

To try the camera on a phone, `pnpm --dir app phone` serves the app over HTTPS on your network; see [On a phone](app/README.md#on-a-phone).

To remake the ad and README GIF, run `pnpm --dir app ad`. For the website clips, screenshots and full scan GIF, run `pnpm --dir app marketing` after [setting up the recording tools](app/README.md#recording-the-clips).

## Repo layout

- `docs/design/`: the UI spec and an artboard for each screen
- `docs/classes.md`: the card classes and scoring rules shared by every part
- `docs/brand/`, `docs/screens/`, `docs/media/`: the logo, screenshots, clips and social preview
- `generator/`: synthetic training images for the card detector (Python)
- `training/`: fine-tuning, export and whole-hand evaluation of the detector (Python)
- `app/`: the scoring app (web, installable, offline)

## Brand

The mark is a B made of two cards, the off-white one dealt over the green; green means banked, in the logo and in the app.
Its geometry, colours, sizes and rules are in the [Brand section of the app's README](app/README.md#brand), and `pnpm --dir app icons` draws every icon, the logos on this page and the social preview from them.

## Status

In testing. It works in Chrome and Firefox on Android; iPhone and Safari have not been tested yet. Banked is not affiliated with or endorsed by the makers of Flip 7.

## Contact

[mail@bnjmn.ws](mailto:mail@bnjmn.ws)

## Licence

Copyright Ben Wallace-Stock ([mail@bnjmn.ws](mailto:mail@bnjmn.ws)). The code is licensed under the GNU Affero General Public License, version 3 or any later version (AGPL-3.0-or-later); see [LICENSE](LICENSE).

The vendored YOLOX in `training/third_party/yolox/` keeps its own Apache 2.0 licence ([its LICENSE](training/third_party/yolox/LICENSE)). The game, its name and its card artwork belong to its publisher; they are not covered by this licence and are not included here.
