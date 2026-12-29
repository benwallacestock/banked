"""Whole-hand scoring: the real-photo labels file, and how a hand is judged.

The labels file is a CSV, one photo per line:

    photo,layout,cards
    IMG_0412.jpg,spread,3 7 12 +4 x2
    IMG_0413.jpg,overlapped,0,5,9,freeze

`layout` is `spread` or `overlapped`. The cards may be one space-separated
field or several comma-separated fields. See training/README.md for the full
format and card spellings.

A hand is right only when the set of cards found equals the labelled set.
The card back is left out of the comparison (it never scores, and a draw pile
or face-down card in shot is not part of the hand) unless include_back is set.
Action cards are compared like any other card; `score_right` additionally
reports whether the cards that change the score (numbers, plus cards, x2)
were right, ignoring action cards.
"""

from __future__ import annotations

import csv
import io
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from .classes import BACK, CLASS_NAMES, SCORING_CARDS, card_from_token

LAYOUTS = ("spread", "overlapped")
LAYOUT_ALIASES = {"spread": "spread", "overlapped": "overlapped", "overlap": "overlapped"}
GATES = {"spread": 0.95, "overlapped": 0.85}
EMPTY_HAND = "-"


@dataclass(frozen=True)
class HandLabel:
    photo: str
    layout: str
    cards: frozenset[str]
    line: int


def parse_labels(text: str, source: str = "labels") -> list[HandLabel]:
    """Parse a labels CSV. Raises ValueError listing every bad line at once."""
    labels: list[HandLabel] = []
    errors: list[str] = []
    seen: dict[str, int] = {}

    rows = csv.reader(io.StringIO(text))
    for line_no, row in enumerate(rows, start=1):
        cells = [c.strip() for c in row]
        if not any(cells) or cells[0].startswith("#"):
            continue
        if cells[0].lower() == "photo":
            continue  # header row
        if len(cells) < 2 or not cells[1]:
            errors.append(f"{source}:{line_no}: expected photo,layout,cards")
            continue

        photo, layout = cells[0], LAYOUT_ALIASES.get(cells[1].lower())
        if layout is None:
            errors.append(
                f"{source}:{line_no}: layout {cells[1]!r} must be spread or overlapped"
            )
        if photo in seen:
            errors.append(f"{source}:{line_no}: {photo} already labelled on line {seen[photo]}")
        seen.setdefault(photo, line_no)

        tokens = [t for cell in cells[2:] for t in cell.split() if t != EMPTY_HAND]
        cards: list[str] = []
        for token in tokens:
            try:
                cards.append(card_from_token(token))
            except ValueError as e:
                errors.append(f"{source}:{line_no}: {e}")
        repeated = sorted(c for c, n in Counter(cards).items() if n > 1 and c in SCORING_CARDS)
        if repeated:
            errors.append(
                f"{source}:{line_no}: {', '.join(repeated)} listed twice"
                " (a hand holds at most one of each number, plus and x2 card)"
            )
        if layout is not None:
            labels.append(HandLabel(photo, layout, frozenset(cards), line_no))

    if errors:
        raise ValueError("bad labels file:\n" + "\n".join(errors))
    if not labels:
        raise ValueError(f"{source}: no hands found")
    return labels


def load_labels(path: str | Path) -> list[HandLabel]:
    path = Path(path)
    return parse_labels(path.read_text(encoding="utf-8-sig"), source=path.name)


def compared(cards: frozenset[str], include_back: bool) -> frozenset[str]:
    return cards if include_back else cards - {BACK}


@dataclass(frozen=True)
class HandResult:
    photo: str
    layout: str
    expected: frozenset[str]
    found: frozenset[str]

    @property
    def missed(self) -> frozenset[str]:
        return self.expected - self.found

    @property
    def invented(self) -> frozenset[str]:
        return self.found - self.expected

    @property
    def right(self) -> bool:
        return self.expected == self.found

    @property
    def score_right(self) -> bool:
        return self.expected & SCORING_CARDS == self.found & SCORING_CARDS


def judge_hand(label: HandLabel, found: set[str] | frozenset[str], include_back: bool = False) -> HandResult:
    """Compare the classes found in one photo with its label."""
    return HandResult(
        photo=label.photo,
        layout=label.layout,
        expected=compared(label.cards, include_back),
        found=compared(frozenset(found), include_back),
    )


@dataclass
class LayoutScore:
    hands: int = 0
    right: int = 0
    score_right: int = 0

    @property
    def accuracy(self) -> float | None:
        return self.right / self.hands if self.hands else None

    @property
    def score_accuracy(self) -> float | None:
        return self.score_right / self.hands if self.hands else None


@dataclass
class ClassScore:
    present: int = 0  # hands whose label holds this card
    found: int = 0  # of those, hands where it was found
    invented: int = 0  # hands where it was found but not labelled


@dataclass
class Summary:
    layouts: dict[str, LayoutScore]
    classes: dict[str, ClassScore]
    # (missed, invented) pairs from the same photo: likely misreads.
    swaps: Counter = field(default_factory=Counter)
    wrong: list[HandResult] = field(default_factory=list)

    def passes(self, layout: str) -> bool | None:
        acc = self.layouts[layout].accuracy
        return None if acc is None else acc >= GATES[layout]


def summarise(results: list[HandResult]) -> Summary:
    layouts = {name: LayoutScore() for name in LAYOUTS}
    classes = {name: ClassScore() for name in CLASS_NAMES}
    summary = Summary(layouts, classes)
    for r in results:
        score = layouts[r.layout]
        score.hands += 1
        score.right += r.right
        score.score_right += r.score_right
        for c in r.expected:
            classes[c].present += 1
            classes[c].found += c in r.found
        for c in r.invented:
            classes[c].invented += 1
        for m in r.missed:
            for i in r.invented:
                summary.swaps[(m, i)] += 1
        if not r.right:
            summary.wrong.append(r)
    return summary


def _pct(x: float | None) -> str:
    return "  n/a" if x is None else f"{100 * x:5.1f}%"


def format_summary(summary: Summary) -> str:
    out = ["Whole hands (right = exact set of cards)"]
    out.append(f"  {'layout':<11}{'hands':>6}{'right':>7}{'accuracy':>10}{'gate':>7}  result   {'score-only':>10}")
    for name in LAYOUTS:
        s = summary.layouts[name]
        verdict = {True: "PASS", False: "FAIL", None: "-"}[summary.passes(name)]
        out.append(
            f"  {name:<11}{s.hands:>6}{s.right:>7}{_pct(s.accuracy):>10}"
            f"{_pct(GATES[name]):>7}  {verdict:<7}  {_pct(s.score_accuracy):>10}"
        )
    total = sum(s.hands for s in summary.layouts.values())
    right = sum(s.right for s in summary.layouts.values())
    out.append(f"  {'all':<11}{total:>6}{right:>7}{_pct(right / total if total else None):>10}")
    out.append("  (score-only: numbers, plus cards and x2 right, action cards ignored)")

    out.append("")
    out.append("Per class (hands)")
    out.append(f"  {'class':<15}{'labelled':>9}{'found':>7}{'missed':>8}{'invented':>10}")
    for name, c in summary.classes.items():
        if c.present == 0 and c.invented == 0:
            continue
        out.append(
            f"  {name:<15}{c.present:>9}{c.found:>7}{c.present - c.found:>8}{c.invented:>10}"
        )

    if summary.swaps:
        out.append("")
        out.append("Missed and invented in the same photo (likely misreads)")
        for (m, i), n in summary.swaps.most_common(15):
            out.append(f"  {m:>13} -> {i:<13} {n}")

    out.append("")
    out.append(f"Wrong hands: {len(summary.wrong)}")
    for r in summary.wrong:
        missed = " ".join(sorted(r.missed, key=CLASS_NAMES.index)) or "-"
        invented = " ".join(sorted(r.invented, key=CLASS_NAMES.index)) or "-"
        out.append(f"  {r.photo} ({r.layout}): missed {missed}; invented {invented}")
    return "\n".join(out)
