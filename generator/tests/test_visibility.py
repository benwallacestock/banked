"""Visible fraction and visible box under occlusion and frame cropping."""

import numpy as np
import pytest

from banked_gen.render import SLIVER_FRACTION, Item, compose, measure_cards
from banked_gen.sprites import make_sprite, rounded_rect_alpha, to_bgra

W, H = 640, 384


def solid_sprite(w=63, h=88, radius=0.0):
    alpha = rounded_rect_alpha(h, w, radius) if radius else np.ones((h, w), np.float32)
    return make_sprite(to_bgra(np.full((h, w, 3), 200, np.uint8), alpha))


def rect(x0, y0, x1, y1):
    return np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], np.float64)


def run(cards, occluders=(), under=(), min_visible=0.15):
    """cards: list of quads (bottom to top). occluders drawn after; `under` before."""
    sprite = solid_sprite()
    items = [Item(sprite, q, occludes=False) for q in under]
    items += [Item(sprite, q, card_index=i) for i, q in enumerate(cards)]
    items += [Item(sprite, q) for q in occluders]
    _, ids = compose(np.zeros((H, W, 3), np.float32), items)
    return measure_cards(ids, list(cards), [sprite.fill] * len(cards), min_visible, 4.0)


def assert_box(box, expected, tol=1.5):
    assert box is not None
    assert np.allclose(box, expected, atol=tol), (box, expected)


def test_unoccluded_card_is_fully_visible():
    (lab,) = run([rect(100, 100, 200, 240)])
    assert lab.visible_fraction == pytest.approx(1.0, abs=0.02)
    assert_box(lab.box, (100, 100, 100, 140))
    assert lab.labelled


def test_card_half_covered_by_another_card():
    a, b = run([rect(100, 100, 200, 240), rect(150, 100, 250, 240)])
    assert a.visible_fraction == pytest.approx(0.5, abs=0.02)
    assert_box(a.box, (100, 100, 50, 140))
    assert b.visible_fraction == pytest.approx(1.0, abs=0.02)
    assert_box(b.box, (150, 100, 100, 140))


def test_card_covered_on_two_sides_keeps_box_of_what_shows():
    # Covered from the right and from below: only the top-left 40x60 shows.
    a, _, _ = run([rect(100, 100, 200, 240), rect(140, 80, 260, 260), rect(80, 160, 141, 300)])
    assert a.visible_fraction == pytest.approx(40 * 60 / (100 * 140), abs=0.02)
    assert_box(a.box, (100, 100, 40, 60))


def test_corner_strip_below_threshold_gets_no_label():
    # 10% of the card shows: a 10 px strip of a 100 px wide card.
    a, _ = run([rect(100, 100, 200, 240), rect(110, 100, 210, 240)])
    assert a.visible_fraction == pytest.approx(0.10, abs=0.02)
    assert not a.labelled
    (a2, _) = run([rect(100, 100, 200, 240), rect(110, 100, 210, 240)], min_visible=0.05)
    assert a2.labelled
    assert_box(a2.box, (100, 100, 10, 140))


def test_fully_covered_card_has_no_box():
    a, _ = run([rect(100, 100, 200, 240), rect(90, 90, 210, 250)])
    assert a.visible_fraction == 0
    assert a.box is None and not a.labelled


def test_frame_cropping_counts_the_part_outside_the_frame():
    (left,) = run([rect(-50, 100, 50, 240)])
    assert left.visible_fraction == pytest.approx(0.5, abs=0.02)
    assert_box(left.box, (0, 100, 50, 140))
    (corner,) = run([rect(W - 30, H - 35, W + 70, H + 105)])
    assert corner.visible_fraction == pytest.approx(30 * 35 / (100 * 140), abs=0.02)
    assert not corner.labelled
    assert_box(corner.box, (W - 30, H - 35, 30, 35))
    (gone,) = run([rect(W + 10, 100, W + 110, 240)])
    assert gone.visible_fraction == 0 and not gone.labelled


def test_occluder_hides_and_things_underneath_do_not():
    (a,) = run([rect(100, 100, 200, 240)], occluders=[rect(100, 170, 200, 300)])
    assert a.visible_fraction == pytest.approx(0.5, abs=0.02)
    assert_box(a.box, (100, 100, 100, 70))
    (b,) = run([rect(100, 100, 200, 240)], under=[rect(50, 50, 300, 300)])
    assert b.visible_fraction == pytest.approx(1.0, abs=0.02)


def test_rotated_and_rounded_cards_measure_fully_visible():
    c, s = np.cos(np.radians(30)), np.sin(np.radians(30))
    local = np.array([[-50, -70], [50, -70], [50, 70], [-50, 70]])
    quad = local @ np.array([[c, -s], [s, c]]).T + [300, 190]
    (lab,) = run([quad])
    assert lab.visible_fraction == pytest.approx(1.0, abs=0.03)
    x0, y0 = quad.min(axis=0)
    x1, y1 = quad.max(axis=0)
    assert_box(lab.box, (x0, y0, x1 - x0, y1 - y0), tol=2.0)

    sprite = solid_sprite(252, 352, radius=14)
    assert sprite.fill < 0.999  # the rounded corners
    _, ids = compose(np.zeros((H, W, 3), np.float32), [Item(sprite, rect(100, 100, 226, 276), card_index=0)])
    (lab,) = measure_cards(ids, [rect(100, 100, 226, 276)], [sprite.fill], 0.15, 4.0)
    assert lab.visible_fraction == pytest.approx(1.0, abs=0.03)


def test_thin_sliver_does_not_stretch_the_box():
    # The covering card is 2 px lower, leaving a 2 px sliver of A along its top edge.
    # Only the sliver's first few pixels (SLIVER_FRACTION of the width) may join the box.
    a, _ = run([rect(100, 100, 200, 240), rect(130, 102, 230, 242)])
    x, y, w, h = a.box
    assert (x, y, h) == (100, 100, 140)
    assert 30 <= w <= 30 + SLIVER_FRACTION * 100 + 2
