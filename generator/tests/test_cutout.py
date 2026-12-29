"""Cutting a card out of a photo: corners, orientation, and refusing photos with no card."""

import cv2
import numpy as np
import pytest

from banked_gen.cutout import CARD_HEIGHT, Card, CutoutError, Photo, _features, find_card, orient, warp
from banked_gen.sprites import rounded_rect_alpha


def _wood(h=2000, w=1500, seed=0):
    """Brown boards with grain, light falling off to one side."""
    rng = np.random.default_rng(seed)
    y = np.arange(h, dtype=np.float32)[:, None]
    x = np.arange(w, dtype=np.float32)[None, :]
    grain = 12 * np.sin(x / 9 + 3 * np.sin(y / 150)) + 8 * np.sin(x / 41)
    shade = 1.0 - 0.25 * x / w
    base = np.array([45, 75, 125], np.float32)
    img = (base + grain[..., None]) * shade[..., None] + rng.normal(0, 4, (h, w, 3))
    return np.clip(img, 0, 255).astype(np.uint8)


def _card_art():
    """A cream card with a 6 and scattered shapes, so it has features to match."""
    rng = np.random.default_rng(7)
    h, w = 704, 504
    art = np.zeros((h, w, 3), np.uint8)
    art[:] = (190, 225, 235)
    for _ in range(40):
        colour = tuple(int(c) for c in rng.integers(0, 200, 3))
        x, y = int(rng.integers(30, w - 30)), int(rng.integers(30, h - 30))
        if rng.random() < 0.5:
            cv2.circle(art, (x, y), int(rng.integers(6, 30)), colour, -1)
        else:
            cv2.rectangle(art, (x, y), (x + int(rng.integers(8, 40)), y + int(rng.integers(8, 40))), colour, -1)
    cv2.putText(art, "6", (150, 470), cv2.FONT_HERSHEY_SIMPLEX, 10, (120, 30, 150), 30)
    cv2.putText(art, "SIX", (170, 620), cv2.FONT_HERSHEY_SIMPLEX, 2, (90, 60, 40), 5)
    alpha = (rounded_rect_alpha(h, w, 0.05 * w) * 255).astype(np.uint8)
    return np.dstack([art, alpha])


def _photo(quad, seed=0):
    """The card art warped onto wood so its top-left, top-right, bottom-right and
    bottom-left corners land on `quad`."""
    art = _card_art()
    h, w = art.shape[:2]
    img = _wood(seed=seed)
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    m = cv2.getPerspectiveTransform(src, np.asarray(quad, np.float32))
    size = (img.shape[1], img.shape[0])
    card = cv2.warpPerspective(art[..., :3], m, size, flags=cv2.INTER_AREA)
    alpha = cv2.warpPerspective(art[..., 3], m, size, flags=cv2.INTER_AREA)[..., None] / 255.0
    return (img * (1 - alpha) + card * alpha).astype(np.uint8)


# Seen at an angle and turned almost upside down: the card's top-left corner is at the
# bottom right of the photo.
TURNED = [[1010, 1390], [520, 1420], [470, 700], [930, 650]]


def test_find_card_corners():
    found = find_card(_photo(TURNED))
    # Found corners run clockwise from the photo's top left; the card's corners in that
    # order are its bottom-right, bottom-left, top-left and top-right.
    truth = np.array([TURNED[2], TURNED[3], TURNED[0], TURNED[1]], np.float64)
    err = np.linalg.norm(found - truth, axis=1).max()
    assert err < 0.015 * 740, err  # within 1.5% of the card's height in the photo


def test_orientation_follows_the_reference():
    upright = [[500, 600], [1000, 600], [1000, 1300], [500, 1300]]
    ref_img = _photo(upright, seed=1)
    ref_crop = warp(ref_img, find_card(ref_img))
    assert ref_crop.shape[:2] == (CARD_HEIGHT, ref_crop.shape[1])

    img = _photo(TURNED, seed=2)
    card = Card(Photo(0, "turned.jpg", "card", "n6"), find_card(img), img, np.array([0, 0, 1.0]), 0.0)
    orient(card, _features(ref_crop))
    assert card.turns == 2
    assert card.margin > 3
    diff = np.abs(card.crop.astype(np.float32) - ref_crop.astype(np.float32)).mean()
    assert diff < 25, diff


def test_no_card_is_an_error():
    with pytest.raises(CutoutError):
        find_card(_wood())
