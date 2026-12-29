"""Hands and layouts: no class twice in a hand, columns, and which way up the table is."""

from collections import Counter

import numpy as np

from banked_gen.camera import sample_camera
from banked_gen.classes import MODIFIER_IDS, NUMBER_IDS
from banked_gen.config import Config
from banked_gen.layout import CARD_ASPECT, LOOKALIKE_GROUPS, layout_hand, layout_table, sample_hand


def test_sampled_hands_have_no_duplicates():
    rng = np.random.default_rng(0)
    cfg = Config()
    sizes = set()
    for _ in range(5000):
        hand = sample_hand(rng, cfg)
        assert len(hand) == len(set(hand))
        assert 1 <= sum(c in NUMBER_IDS for c in hand) <= 7
        sizes.add(len(hand))
    assert max(sizes) >= 10  # the big hands do come up


def test_table_layout_hand_matches_placements_and_others_may_repeat():
    rng = np.random.default_rng(1)
    cfg = Config()
    repeats_outside_hand = 0
    for _ in range(2000):
        layout, hand, placements = layout_table(rng, cfg)
        in_hand = [p.class_id for p in placements if p.role == "hand"]
        assert sorted(in_hand) == sorted(hand)
        assert len(in_hand) == len(set(in_hand))
        others = [p.class_id for p in placements if p.role != "hand"]
        repeats_outside_hand += any(c in hand for c in others) or len(others) != len(set(others))
    # Strays and piles are free to repeat classes (piles are all backs).
    assert repeats_outside_hand > 0


def test_modifiers_are_frequent_and_lookalikes_come_together():
    rng = np.random.default_rng(2)
    cfg = Config()
    n = 4000
    per_class, groups = Counter(), 0
    for _ in range(n):
        hand = sample_hand(rng, cfg)
        assert len(hand) == len(set(hand))  # several plus cards, never two of one
        per_class.update(c for c in hand if c in MODIFIER_IDS)
        groups += any(all(c in hand for c in g) for g in LOOKALIKE_GROUPS)
    numbers_per_class = 4.5 / 13  # a number card's chance of being in a hand, about
    for m in MODIFIER_IDS:
        assert per_class[m] / n > 1.1 * numbers_per_class
    assert groups / n > cfg.lookalike_modifier_prob


def test_no_lookalikes_without_the_option():
    rng = np.random.default_rng(3)
    cfg = Config(lookalike_modifier_prob=0.0, modifier_counts=(2,), modifier_weights=(1.0,))
    pairs = sum(any(all(c in h for c in g) for g in LOOKALIKE_GROUPS[:4])
                for h in (sample_hand(rng, cfg) for _ in range(2000)))
    assert abs(pairs / 2000 - 4 / 15) < 0.05  # only by chance: 4 of the 15 pairs of 6 modifiers


def test_column_is_a_line_of_strips_with_the_last_card_whole():
    rng = np.random.default_rng(3)
    card_w = 63.0
    card_h = card_w * CARD_ASPECT
    for _ in range(300):
        n = int(rng.integers(4, 11))
        centres, angles = layout_hand(rng, n, "column", card_w)
        pts = np.array(centres)
        axis = 0 if np.ptp(pts[:, 0]) > np.ptp(pts[:, 1]) else 1
        along, side = pts[:, axis], pts[:, 1 - axis]
        steps = np.abs(np.diff(along))
        # Pitch 0.28 to 0.5 of a card's length (with jitter); one pair may be swapped.
        assert np.all(steps >= 0.28 * 0.8 * card_h - 1e-6)
        assert np.all(steps <= 2 * 0.5 * 1.2 * card_h + 1e-6)
        assert np.ptp(side) < 0.5 * card_w and np.all(np.abs(angles) < 25)
        # Drawn last, the last card is the line's far end: nothing lies over it.
        order = np.sign(along[-1] - along[0])
        assert np.all(order * (along[-1] - along[:-1]) > 0)


def test_column_hands_have_4_to_10_cards():
    rng = np.random.default_rng(4)
    cfg = Config(layouts=("column",), layout_weights=(1.0,))
    sizes = [len(layout_table(rng, cfg)[1]) for _ in range(500)]
    assert min(sizes) >= 4 and max(sizes) <= 10


def test_whole_table_is_mostly_upright_or_upside_down():
    rng = np.random.default_rng(5)
    cfg = Config()
    pts = np.array([[-60.0, -45.0], [60.0, -45.0], [60.0, 45.0], [-60.0, 45.0]])
    turns = Counter()
    for _ in range(4000):
        _, info = sample_camera(rng, cfg, pts)
        turns[int(round(info["azimuth"] / 90)) % 4] += 1
    # 55% upright and 20% upside down, plus a quarter at any angle spread over all four.
    assert 0.57 < turns[0] / 4000 < 0.66
    assert 0.22 < turns[2] / 4000 < 0.30
    for q in (1, 3):
        assert 0.04 < turns[q] / 4000 < 0.09


def test_quarter_turn_weights_can_be_equal():
    rng = np.random.default_rng(5)
    cfg = Config(quarter_turn_weights=(1, 1, 1, 1), any_angle_prob=0.15)
    pts = np.array([[-60.0, -45.0], [60.0, -45.0], [60.0, 45.0], [-60.0, 45.0]])
    turns = Counter(int(round(sample_camera(rng, cfg, pts)[1]["azimuth"] / 90)) % 4 for _ in range(4000))
    for q in range(4):
        assert 0.22 < turns[q] / 4000 < 0.28
