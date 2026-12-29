"""What is on the table: the hand being scanned, stray cards and a draw pile, in mm.

The table plane has x to the right and y down (towards the camera's bottom edge when
the camera is not rotated). Placements are listed bottom to top: later ones cover
earlier ones.
"""

from dataclasses import dataclass

import numpy as np

from .classes import ACTION_IDS, BACK_ID, FACE_IDS, MODIFIER_IDS, NUMBER_IDS, PLUS_IDS, X2_ID
from .config import Config

CARD_ASPECT = 88.0 / 63.0  # used for spacing; each card is drawn at its own image aspect
_PLUS = dict(zip((2, 4, 6, 8, 10), PLUS_IDS))
# Modifiers that differ only by the sign or by one digit, often held together, with
# weights: the groups holding +2 and x2 come up most, as a strip of either is the most
# often unreadable and they were the weakest on the real captures.
LOOKALIKE_GROUPS: tuple[tuple[int, ...], ...] = (
    (_PLUS[2], X2_ID),
    (_PLUS[2], _PLUS[4]),
    (_PLUS[6], _PLUS[8]),
    (_PLUS[8], _PLUS[10]),
    (_PLUS[2], X2_ID, _PLUS[4]),
    (_PLUS[6], _PLUS[8], _PLUS[10]),
)
LOOKALIKE_WEIGHTS: tuple[float, ...] = (3.5, 2.5, 1.0, 0.5, 1.0, 2.5)

@dataclass
class Placement:
    class_id: int
    role: str  # "hand", "stray" or "pile"
    centre: tuple[float, float]  # mm
    angle: float  # degrees, clockwise in the table plane


def _pick(rng: np.random.Generator, values, weights) -> int:
    p = np.asarray(weights, float)
    return int(rng.choice(np.asarray(values), p=p / p.sum()))


def sample_hand(rng: np.random.Generator, cfg: Config) -> list[int]:
    """The class ids of one banked hand. No class appears twice.

    Modifiers are frequent (cfg.modifier_weights), and with cfg.lookalike_modifier_prob
    they include one of LOOKALIKE_GROUPS, besides any others drawn.
    """
    n_num = _pick(rng, cfg.number_counts, cfg.number_weights)
    n_mod = _pick(rng, cfg.modifier_counts, cfg.modifier_weights)
    n_act = _pick(rng, cfg.action_counts, cfg.action_weights)
    numbers = rng.choice(NUMBER_IDS, size=n_num, replace=False)
    if rng.random() < cfg.lookalike_modifier_prob:
        w = np.asarray(LOOKALIKE_WEIGHTS)
        group = LOOKALIKE_GROUPS[int(rng.choice(len(w), p=w / w.sum()))]
        rest = [m for m in MODIFIER_IDS if m not in group]
        extra = rng.choice(rest, size=max(n_mod - len(group), 0), replace=False)
        modifiers = np.array([*group, *extra])
    else:
        modifiers = rng.choice(MODIFIER_IDS, size=n_mod, replace=False)
    actions = rng.choice(ACTION_IDS, size=n_act, replace=False)
    if rng.random() < 0.3:
        # Laid out in the usual order: numbers ascending, then the rest.
        cards = [*sorted(numbers), *modifiers, *actions]
    else:
        cards = [*numbers, *modifiers, *actions]
        rng.shuffle(cards)
    return [int(c) for c in cards]


def _row_positions(n: int, pitch: float, rng, jitter_mm: float, jitter_deg: float):
    xs = np.arange(n) * pitch
    ys = rng.normal(0, jitter_mm, n)
    angles = rng.normal(0, jitter_deg, n)
    return list(zip(xs, ys)), list(angles)


def layout_hand(rng: np.random.Generator, n: int, kind: str, card_w: float) -> tuple[list, list]:
    """Centres and angles for n hand cards, bottom to top."""
    card_h = card_w * CARD_ASPECT
    if kind == "row":
        pitch = card_w * rng.uniform(1.03, 1.3)
        if n > 6 and rng.random() < 0.5:
            first = (n + 1) // 2
            c1, a1 = _row_positions(first, pitch, rng, 2.0, 2.5)
            c2, a2 = _row_positions(n - first, pitch, rng, 2.0, 2.5)
            dy = card_h * rng.uniform(1.04, 1.2)
            return c1 + [(x, y + dy) for x, y in c2], a1 + a2
        return _row_positions(n, pitch, rng, 2.0, 2.5)
    if kind == "overlap":
        # Each card covers most of the one before; at the low end only a corner strip shows.
        pitch = card_w * rng.uniform(0.22, 0.75)
        if n >= 5 and rng.random() < 0.35:
            first = (n + 1) // 2
            c1, a1 = _row_positions(first, pitch, rng, 1.5, 4.0)
            c2, a2 = _row_positions(n - first, pitch, rng, 1.5, 4.0)
            dy = card_h * rng.uniform(0.22, 1.0)
            dx = rng.uniform(-0.5, 0.5) * card_w
            centres, angles = c1 + [(x + dx, y + dy) for x, y in c2], a1 + a2
        else:
            centres, angles = _row_positions(n, pitch, rng, 1.5, 4.0)
        return centres, angles
    if kind == "column":
        # How players keep a banked hand: a neat line where each card covers most of the
        # one before, leaving a strip of it showing, and the last card whole. Stacked
        # across the cards (side strips, as in the real captures, where the cards lie
        # sideways in the line) or along them (top strips); stacking runs either way, so
        # the strips show the left or right side, or the top or the bottom with the banner.
        across = rng.random() < 0.5
        sign = 1.0 if rng.random() < 0.5 else -1.0
        # Pitch 0.28 to 0.5 of a card's length: side strips of 40% to 70% of its width,
        # top strips of 28% to 50% of its height. Ragged lines wander and turn more.
        pitch = card_h * rng.uniform(0.28, 0.5)
        ragged = rng.random() < 0.35
        side_mm, turn_deg = (3.5, 4.5) if ragged else (1.2, 1.5)
        steps = pitch * np.clip(rng.normal(1.0, 0.08, n), 0.8, 1.2)
        steps[0] = 0.0
        along = sign * np.cumsum(steps)
        side = rng.normal(0, side_mm, n)
        centres = list(zip(along, side)) if across else list(zip(side, along))
        angles = list(rng.normal(0, turn_deg, n))
        if n >= 4 and rng.random() < 0.3:
            # One card laid before its neighbour, so it lies over that card's near edge
            # and the neighbour shows a band from its middle. Neither end card is moved,
            # so the last card stays whole whichever way the stack runs.
            i = 1 + int(rng.integers(n - 3))
            centres[i], centres[i + 1] = centres[i + 1], centres[i]
            angles[i], angles[i + 1] = angles[i + 1], angles[i]
        return centres, angles
    if kind == "cascade":
        # A column where each card covers the lower part of the one before.
        pitch = card_h * rng.uniform(0.2, 0.5)
        per_col = n if n <= 6 or rng.random() < 0.5 else (n + 1) // 2
        col_pitch = card_w * rng.uniform(0.5, 1.2)
        centres = [((i // per_col) * col_pitch + rng.normal(0, 2), (i % per_col) * pitch) for i in range(n)]
        return centres, list(rng.normal(0, 3, n))
    if kind == "fan":
        total = min(rng.uniform(8, 16) * n, 110) if n > 1 else 0.0
        radius = card_h * rng.uniform(0.6, 1.6)
        angles = np.linspace(-total / 2, total / 2, n) + rng.normal(0, 1.5, n)
        centres = [(radius * np.sin(np.radians(a)), -radius * np.cos(np.radians(a))) for a in angles]
        return centres, list(angles)
    if kind == "messy":
        span_x = max(card_w, n * card_w * rng.uniform(0.3, 0.6))
        span_y = card_h * rng.uniform(0.3, 1.2)
        centres = [(rng.uniform(0, span_x), rng.uniform(0, span_y)) for _ in range(n)]
        return centres, list(rng.uniform(-35, 35, n))
    raise ValueError(f"unknown layout {kind}")


def hand_radius(placements: list[Placement], card_w: float) -> float:
    pts = np.array([p.centre for p in placements])
    return float(np.max(np.linalg.norm(pts, axis=1)) + card_w * CARD_ASPECT / 2)


def layout_table(rng: np.random.Generator, cfg: Config) -> tuple[str, list[int], list[Placement]]:
    """The whole table: returns the layout name, the hand's class ids, and all placements."""
    card_w = cfg.card_width_mm
    kind = str(rng.choice(cfg.layouts, p=np.asarray(cfg.layout_weights) / sum(cfg.layout_weights)))
    hand = sample_hand(rng, cfg)
    if kind == "column":
        lo, hi = cfg.column_cards
        for _ in range(50):
            if lo <= len(hand) <= hi:
                break
            hand = sample_hand(rng, cfg)
    centres, angles = layout_hand(rng, len(hand), kind, card_w)
    if rng.random() < 0.3:
        # Stack the other way, so the later card is underneath and other corners show.
        hand, centres, angles = hand[::-1], centres[::-1], angles[::-1]
    mean = np.mean(np.array(centres), axis=0)
    hand_cards = [
        Placement(c, "hand", (float(x - mean[0]), float(y - mean[1])), float(a))
        for c, (x, y), a in zip(hand, centres, angles)
    ]
    r_hand = hand_radius(hand_cards, card_w)
    card_h = card_w * CARD_ASPECT

    below: list[Placement] = []
    above: list[Placement] = []

    if rng.random() < cfg.pile_prob:
        n = int(rng.integers(cfg.pile_size[0], cfg.pile_size[1] + 1))
        direction = rng.uniform(0, 2 * np.pi)
        dist = r_hand + card_h * rng.uniform(0.4, 1.1)
        px, py = dist * np.cos(direction), dist * np.sin(direction)
        base_angle = rng.uniform(0, 360)
        messy = rng.random() < 0.3
        spread_mm, spread_deg = (5.0, 12.0) if messy else (1.2, 3.0)
        for i in range(n):
            class_id = BACK_ID
            if i == n - 1 and rng.random() < cfg.pile_face_up_top_prob:
                class_id = int(rng.choice(FACE_IDS))
            below.append(
                Placement(
                    class_id,
                    "pile",
                    (float(px + rng.normal(0, spread_mm)), float(py + rng.normal(0, spread_mm))),
                    float(base_angle + rng.normal(0, spread_deg)),
                )
            )

    n_stray = _pick(rng, cfg.stray_counts, cfg.stray_weights)
    for _ in range(n_stray):
        face_p = np.array([cfg.stray_modifier_weight if c in MODIFIER_IDS else 1.0 for c in FACE_IDS])
        class_id = BACK_ID if rng.random() < 0.1 else int(rng.choice(FACE_IDS, p=face_p / face_p.sum()))
        direction = rng.uniform(0, 2 * np.pi)
        dist = r_hand + card_h * rng.uniform(0.1, 1.3)
        p = Placement(class_id, "stray", (float(dist * np.cos(direction)), float(dist * np.sin(direction))), float(rng.uniform(0, 360)))
        (above if rng.random() < cfg.stray_on_top_prob else below).append(p)

    return kind, hand, below + hand_cards + above
