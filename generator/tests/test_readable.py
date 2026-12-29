"""Labels only for cards a person could read: value regions, size."""

import numpy as np

from banked_gen.classes import CLASS_NAMES
from banked_gen.render import READABLE_REGIONS, Item, compose, measure_cards
from banked_gen.sprites import make_sprite, to_bgra

W, H = 640, 384
CARD = np.array([[200, 100], [263, 100], [263, 188], [200, 188]], float)  # 63 x 88 px, upright


def sprite():
    return make_sprite(to_bgra(np.full((88, 63, 3), 200, np.uint8), np.ones((88, 63), np.float32)))


def cover(name, x0=None, x1=None, y0=None, y1=None, quad=CARD, min_card_px=16.0):
    """One card of class `name`, with an occluder over the given part of it (fractions of the card)."""
    s = sprite()
    items = [Item(s, quad, card_index=0)]
    lo, hi = quad.min(axis=0), quad.max(axis=0)
    size = hi - lo
    if any(v is not None for v in (x0, x1, y0, y1)):
        ox0, ox1 = lo[0] + size[0] * (x0 or 0), lo[0] + size[0] * (1 if x1 is None else x1)
        oy0, oy1 = lo[1] + size[1] * (y0 or 0), lo[1] + size[1] * (1 if y1 is None else y1)
        items.append(Item(s, np.array([[ox0, oy0], [ox1, oy0], [ox1, oy1], [ox0, oy1]], float)))
    _, ids = compose(np.zeros((H, W, 3), np.float32), items)
    (lab,) = measure_cards(ids, [quad], [s.fill], 0.2, 4.0, [READABLE_REGIONS[name]], min_card_px)
    return lab


def test_uncovered_card_is_labelled():
    lab = cover("n5")
    assert lab.labelled and lab.dropped is None


def test_number_side_strip():
    # A strip down the left side: 30% shows only the border and shells, 55% half the numeral.
    assert cover("n5", x0=0.30).dropped == "unreadable"
    assert cover("n5", x0=0.55).labelled


def test_number_bottom_banner():
    # Only the bottom 25% shows: the word banner, readable. 22% cuts into it.
    assert cover("n5", y1=0.75).labelled
    assert cover("n5", y1=0.78).dropped == "unreadable"


def test_number_top_strip():
    assert cover("n5", y0=0.25).dropped == "unreadable"
    assert cover("n5", y0=0.4).labelled


def test_plus2_needs_its_sign_and_its_digit():
    assert cover("plus2", x0=0.5).dropped == "unreadable"  # the + alone: any plus card
    assert cover("plus2", x1=0.45).dropped == "unreadable"  # the 2 alone: +2 or x2
    assert cover("plus2", x0=0.62).labelled  # + and most of the 2


def test_plus2_band_from_the_middle():
    # As in the real column at 17:33:39: the card before lies over its left edge.
    s = sprite()
    lo, size = CARD.min(axis=0), CARD.max(axis=0) - CARD.min(axis=0)

    def band(a, b):
        left = np.array([[lo[0] - 1, lo[1] - 1], [lo[0] + size[0] * a, lo[1] - 1], [lo[0] + size[0] * a, lo[1] + size[1] + 1], [lo[0] - 1, lo[1] + size[1] + 1]])
        right = left + [size[0] * b + 1, 0]
        _, ids = compose(np.zeros((H, W, 3), np.float32), [Item(s, CARD, card_index=0), Item(s, left), Item(s, right)])
        return measure_cards(ids, [CARD], [s.fill], 0.2, 4.0, [READABLE_REGIONS["plus2"]], 16.0)[0]

    assert band(0.27, 0.69).labelled
    assert band(0.45, 0.85).dropped == "unreadable"


def test_other_plus_cards_read_from_their_digit_alone():
    # No x4, x6, x8 or x10 exists: the digit without the sign says which card it is.
    for name in ("plus4", "plus6", "plus8"):
        assert cover(name, x1=0.5).labelled  # right strip: the digit, no sign
        assert cover(name, x1=0.6).dropped == "unreadable"  # only part of the digit
        assert cover(name, x0=0.5).dropped == "unreadable"  # the + alone
        assert cover(name, y0=0.64).labelled  # top strip down to near the digit's foot
    assert cover("plus10", x1=0.45).labelled  # "10"
    assert cover("plus10", x1=0.6).labelled  # the 0 alone is only ever +10
    assert cover("plus10", x0=0.52).labelled  # "+1" is only ever +10


def test_plus2_never_reads_from_its_digit_alone():
    # The same strips that label +4 to +10 leave +2 out: a lone 2 could be x2.
    assert cover("plus2", x1=0.55).dropped == "unreadable"
    assert cover("plus2", x1=0.45).dropped == "unreadable"


def test_x2_reads_from_its_sign_alone():
    assert cover("x2", x0=0.46).labelled  # the x: no other card has one
    assert cover("x2", x1=0.45).dropped == "unreadable"  # the 2 alone could be +2


def test_two_digit_numbers_read_from_either_digit():
    # The 1 of 10 alone, as in the tight real column at 17:33:27.
    assert cover("n10", x0=0.42).labelled
    assert cover("n12", x1=0.48).labelled  # the 2 on the right
    # A single-digit card gives nothing away in the same strip.
    assert cover("n7", x0=0.42).dropped == "unreadable"


def test_one_needs_more_than_a_sliver_of_its_stem():
    assert cover("n1", x1=0.55).dropped == "unreadable"
    assert cover("n1", x0=0.5).labelled  # flag and most of the stem


def test_every_class_has_regions():
    assert set(READABLE_REGIONS) == set(CLASS_NAMES)


def test_action_card_reads_from_a_quarter():
    assert cover("freeze", x0=0.3).labelled
    assert cover("freeze", x0=0.22).dropped == "unreadable"
    assert cover("freeze", x0=0.15).dropped == "hidden"  # below min_visible


def test_small_card_is_dropped():
    tiny = CARD * 0.2 + [100, 100]  # 12.6 px wide
    assert cover("n5", quad=tiny).dropped == "small"
    assert cover("n5", quad=tiny, min_card_px=10).labelled


def test_turned_card_uses_card_coordinates():
    # Upside down (corners listed from the far side): the banner is now at the top of the image.
    flipped = CARD[[2, 3, 0, 1]]
    assert cover("n5", y0=0.25, quad=flipped).labelled


def test_plus2_reads_from_half_its_sign_and_half_its_2():
    # A strip down the middle, as under the next card in a column: both glyphs in part.
    assert cover("plus2", x0=0.65).labelled  # the + whole and the 2's left half and more
    assert cover("plus2", x1=0.3).labelled  # over half the +, the 2 whole
    assert cover("plus2", x1=0.4).dropped == "unreadable"  # a sliver of the +: the 2 is all that reads
