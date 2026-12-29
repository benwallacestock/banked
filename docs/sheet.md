# The printable score sheet

`/flip-7-score-sheet` lays out a sheet for 2 to 12 players. The visitor sets the number of players and the page chooses the rest. The rule is `sheetLayout` in `app/src/landing/sheetLayout.ts`, tested in `sheetLayout.test.ts`.

## Paper

The sheet is one page of A4 or US Letter. It fills the area both sizes share inside a 10mm margin: 190 by 259mm, upright or turned. The sheet sets the page's orientation itself with `@page { size: landscape | portrait }`, so the visitor does not have to change it in the print dialog.

| Browser | Turns the page from the CSS | How it was checked |
| --- | --- | --- |
| Chrome, Edge | Yes | PDF printed with the CSS page size preferred |
| Firefox | Yes | Silent print to PDF with the dialog set to portrait |
| Safari | Not reliably | On the Mac, a WebKit bug comment says Safari 18.2 supports `size`, but [bug 63575](https://bugs.webkit.org/show_bug.cgi?id=63575) (setting the dialog's orientation from it) is still open. iOS does not support it ([caniuse](https://caniuse.com/mdn-css_at-rules_page_size_landscape)). Not tested here: there is no Safari automation in this setup |

Landscape sheets carry a line beside the Print button: "If the print preview shows it upright, choose Landscape in the print dialog."

## The rule

Each layout is a grid of games: some across, some down. A layout counts only if every cell can be written in by hand:

- **Columns:** each Hand or Total column is at least 10mm wide. That fits a three-digit number, and a player's name box (two columns) fits a first name.
- **Rows:** each row is at least 9mm tall. Rows grow to 12mm when there is room.
- **Rounds:** each game has at least 12 rounds, and at most 15.

Among the layouts that count, the sheet with the most games wins. Ties go to the most comfortable cells: whichever of a 15mm column or a 12mm row is furthest off sets the score. Then ties go to the most rounds.

| Players | Page | Games | Rounds | Column | Row |
| --- | --- | --- | --- | --- | --- |
| 2 | landscape | 4 side by side | 15 | 12.8mm | 9.6mm |
| 3 | landscape | 3 side by side | 15 | 12.2mm | 9.6mm |
| 4 | landscape | 2 side by side | 15 | 14.7mm | 9.6mm |
| 5 | landscape | 2 side by side | 15 | 11.8mm | 9.6mm |
| 6 | portrait | 1 | 15 | 15.1mm | 12mm |
| 7 | portrait | 1 | 15 | 12.9mm | 12mm |
| 8 to 12 | landscape | 1 | 15 | 15.6 to 10.4mm | 9.6mm |

## Rounds in a game

`app/scripts/sheet-rounds.mjs` plays simulated games to 200 with the full deck. In it, each player draws until their hand reaches 20, 25 or 30.

- **Typical game:** the median game takes 8 to 10 rounds.
- **Long games:** 1 game in 10 takes at least 9 to 13 rounds, and 1 in 100 at least 10 to 15, depending on the player count and the stopping point.
- **Two players** make the longest games.

That is why 12 rounds is the floor. Every layout above in fact reaches 15.

## Not included

- **No typed player names.** The name boxes are left blank to write in by hand.
- **No paper size choice.** One layout prints on both A4 and Letter.
