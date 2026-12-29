"""Compositing sprites into a frame, and measuring what is left visible of each card.

Every sprite is drawn by warping it onto a quad in image pixels. Alongside the colour
image the compositor keeps an id buffer: each pixel holds the index of the card on top
there, or TABLE / OCCLUDER. A card's visible part is then exactly the pixels still
holding its index once everything is drawn, and its full area is its projected quad's
area (which counts the part outside the frame too).
"""

from dataclasses import dataclass, field

import cv2
import numpy as np

from .sprites import Sprite

TABLE = -1
OCCLUDER = -2
# Visible strips thinner than this fraction of the card's width are ignored when boxing.
SLIVER_FRACTION = 0.06

# Where a card's value can be read, as (x0, y0, x1, y1, share) in card coordinates (0
# to 1, upright card, top left first). A card is readable when at least `share` of any
# one of its regions shows. Set by looking at strips of the real cut-outs, and checked
# against the strips in real photos of stacked hands. Each number has its own colour,
# so a fair part of the numeral is enough: 40% of it (a 44% strip down the side or a 32%
# strip along the top), or the whole word banner (a 25% strip along the bottom).
_BANNER = (0.1, 0.76, 0.9, 0.86, 0.85)
_NUMBER = ((0.2, 0.1, 0.8, 0.65, 0.4), _BANNER)
# The 1 card's numeral is narrow (x 0.33 to 0.6): its region is its own, so a sliver of
# the stem is not enough.
_ONE = ((0.3, 0.1, 0.63, 0.65, 0.45), _BANNER)
# 10, 11 and 12 also read from most of either digit: the 1 on the left (red, blue or
# brown, standing off-centre, unlike the 1 card's) or the 0, 1 or 2 on the right.
_TWO_DIGITS = _NUMBER + ((0.16, 0.14, 0.43, 0.68, 0.8), (0.5, 0.14, 0.84, 0.68, 0.8))
# Plus cards and x2 share their orange face. The sign is at x 0.2 to 0.43; the digit at
# x 0.52 to 0.75 and y 0.31 to 0.67 (+10's two digits from 0.4 to 0.8). A lone 2 could
# be +2 or x2 and a lone + any plus card, so +2 needs its sign and the left of its 2. No
# other card has a 4, 6, 8 or 10 on orange (there is no x4), so +4 to +10 also read from
# most of their digit alone, from any side; +10 also from "+1" or its 0. x2 reads from
# its sign alone, the only x.
_SIGN_AND_DIGIT = (0.25, 0.38, 0.64, 0.62, 0.85)
_PLUS = (_SIGN_AND_DIGIT, (0.5, 0.3, 0.78, 0.68, 0.8))
_PLUS10 = (_SIGN_AND_DIGIT, (0.4, 0.3, 0.82, 0.68, 0.8), (0.15, 0.38, 0.52, 0.62, 0.85), (0.6, 0.3, 0.82, 0.68, 0.85))
_WHOLE = ((0.0, 0.0, 1.0, 1.0, 0.25),)  # action cards and backs read from colour and icons
READABLE_REGIONS: dict[str, tuple[tuple[float, float, float, float, float], ...]] = {
    **{f"n{i}": _NUMBER for i in range(10)},
    "n1": _ONE,
    **{f"n{i}": _TWO_DIGITS for i in (10, 11, 12)},
    # Or half of the + and half of the 2 each: a strip of a +2 under the next card
    # still shows both (in synth-v5, 62% of +2s were left unlabelled under the
    # stricter rule alone, which taught the model to keep quiet on real +2 strips).
    "plus2": (_SIGN_AND_DIGIT, ((0.2, 0.38, 0.43, 0.62, 0.5), (0.52, 0.31, 0.75, 0.67, 0.5))),
    **{f"plus{i}": _PLUS for i in (4, 6, 8)},
    "plus10": _PLUS10,
    "x2": ((0.2, 0.4, 0.43, 0.6, 0.85),),
    **{name: _WHOLE for name in ("freeze", "flip_three", "second_chance", "back")},
}


@dataclass
class Item:
    sprite: Sprite
    quad: np.ndarray  # 4x2 image pixels: the sprite's top-left, top-right, bottom-right, bottom-left
    card_index: int | None = None  # set for cards; None for clutter and hands
    occludes: bool = True  # False for things lying under the cards
    shadow_offset: tuple[float, float] = (0.0, 0.0)
    shadow_sigma: float = 0.0
    shadow_strength: float = 0.0
    gain: np.ndarray = field(default_factory=lambda: np.ones(3, np.float32))
    saturation: float = 1.0  # 1 keeps the sprite's colours; above 1 deepens them


@dataclass
class CardLabel:
    card_index: int
    visible_px: int
    full_px: float
    visible_fraction: float
    box: tuple[float, float, float, float] | None  # x, y, w, h of the visible part; None if hidden
    labelled: bool
    # Why an unlabelled card got no label: "hidden" (too little of it shows), "unreadable"
    # (its value region is covered), "small" or "blurred". None when labelled.
    dropped: str | None = None
    width_px: float = 0.0  # the card's shorter projected side

    def drop(self, reason: str) -> None:
        if self.labelled:
            self.labelled = False
            self.dropped = reason


def readable(ids: np.ndarray, index: int, quad: np.ndarray, regions) -> bool:
    """Whether enough of any of the card's value regions still shows card `index`.

    An entry that is itself a tuple of regions reads only when all of them show enough.
    """
    for region in regions:
        if isinstance(region[0], tuple) and all(_shows(ids, index, quad, part) for part in region):
            return True
        if not isinstance(region[0], tuple) and _shows(ids, index, quad, region):
            return True
    return False


def _shows(ids: np.ndarray, index: int, quad: np.ndarray, region) -> bool:
    """Whether at least the region's share of it still shows card `index`."""
    x0, y0, x1, y1, share = region
    height, width = ids.shape
    to_quad = cv2.getPerspectiveTransform(np.float32([[0, 0], [1, 0], [1, 1], [0, 1]]), quad.astype(np.float32))
    corners = np.float32([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])[None]
    poly = cv2.perspectiveTransform(corners, to_quad)[0]
    # Rasterise the whole region, off-frame parts too, so the shown pixels and the
    # region's size are counted the same way (and off-frame counts as not shown).
    bx0, by0 = np.floor(poly.min(axis=0)).astype(int)
    bx1, by1 = np.ceil(poly.max(axis=0)).astype(int) + 1
    mask = np.zeros((by1 - by0, bx1 - bx0), np.uint8)
    cv2.fillConvexPoly(mask, np.round(poly - [bx0, by0]).astype(np.int32), 1)
    total = int(np.count_nonzero(mask))
    rx0, ry0, rx1, ry1 = max(bx0, 0), max(by0, 0), min(bx1, width), min(by1, height)
    if total == 0 or rx1 <= rx0 or ry1 <= ry0:
        return False
    inside = mask[ry0 - by0 : ry1 - by0, rx0 - bx0 : rx1 - bx0]
    return int(np.count_nonzero(inside & (ids[ry0:ry1, rx0:rx1] == index))) >= share * total

def polygon_area(quad: np.ndarray) -> float:
    x, y = quad[:, 0], quad[:, 1]
    return float(0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def _clip_rect(lo, hi, width, height):
    x0 = max(int(np.floor(lo[0])), 0)
    y0 = max(int(np.floor(lo[1])), 0)
    x1 = min(int(np.ceil(hi[0])) + 1, width)
    y1 = min(int(np.ceil(hi[1])) + 1, height)
    return x0, y0, x1, y1


def draw_item(canvas: np.ndarray, ids: np.ndarray, item: Item) -> None:
    """Composite one sprite (and its shadow) into the float canvas and the id buffer."""
    height, width = ids.shape
    quad = item.quad.astype(np.float64)
    margin = abs(item.shadow_offset[0]) + abs(item.shadow_offset[1]) + 3 * item.shadow_sigma + 2
    x0, y0, x1, y1 = _clip_rect(quad.min(axis=0) - margin, quad.max(axis=0) + margin, width, height)
    if x1 <= x0 or y1 <= y0:
        return
    edge_w = max(np.linalg.norm(quad[1] - quad[0]), np.linalg.norm(quad[2] - quad[3]))
    edge_h = max(np.linalg.norm(quad[3] - quad[0]), np.linalg.norm(quad[2] - quad[1]))
    src = item.sprite.level_for(edge_w, edge_h)
    sh, sw = src.shape[:2]
    m = cv2.getPerspectiveTransform(
        np.float32([[0, 0], [sw, 0], [sw, sh], [0, sh]]),
        (quad - [x0, y0]).astype(np.float32),
    )
    warped = cv2.warpPerspective(src, m, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR,
                                 borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    alpha = warped[..., 3].astype(np.float32) * (1.0 / 255.0)
    roi = canvas[y0:y1, x0:x1]

    dx, dy = int(round(item.shadow_offset[0])), int(round(item.shadow_offset[1]))
    rh, rw = alpha.shape
    if item.shadow_strength > 0 and abs(dx) < rw and abs(dy) < rh:
        shadow = np.zeros_like(alpha)
        shadow[max(dy, 0) : rh + min(dy, 0), max(dx, 0) : rw + min(dx, 0)] = \
            alpha[max(-dy, 0) : rh + min(-dy, 0), max(-dx, 0) : rw + min(-dx, 0)]
        if item.shadow_sigma > 0.3:
            shadow = cv2.GaussianBlur(shadow, (0, 0), item.shadow_sigma)
        roi *= (1.0 - item.shadow_strength * shadow)[..., None]

    colour = warped[..., :3].astype(np.float32) * (1.0 / 255.0)
    if item.saturation != 1.0:
        grey = colour.mean(axis=2, keepdims=True)
        colour = np.clip(grey + item.saturation * (colour - grey), 0.0, 1.0)
    colour *= item.gain
    a = alpha[..., None]
    roi *= 1.0 - a
    roi += colour * a
    if item.occludes:
        value = item.card_index if item.card_index is not None else OCCLUDER
        ids[y0:y1, x0:x1][alpha > 0.5] = value


def measure_cards(ids: np.ndarray, quads: list[np.ndarray], fills: list[float],
                  min_visible: float, min_box_px: float, regions: list | None = None,
                  min_card_px: float = 0.0) -> list[CardLabel]:
    """Visible fraction and visible box of each card, given the finished id buffer.

    `regions` gives each card's READABLE_REGIONS entry; None skips that check.
    """
    height, width = ids.shape
    labels = []
    for index, (quad, fill) in enumerate(zip(quads, fills)):
        short_side = min(np.linalg.norm(quad[1] - quad[0]), np.linalg.norm(quad[3] - quad[0]))
        full = polygon_area(quad) * fill
        x0, y0, x1, y1 = _clip_rect(quad.min(axis=0), quad.max(axis=0), width, height)
        box = None
        visible = 0
        if x1 > x0 and y1 > y0:
            mask = (ids[y0:y1, x0:x1] == index).astype(np.uint8)
            visible = int(mask.sum())
            if visible:
                # Drop thin slivers along the edges of covering cards before boxing: they
                # carry nothing recognisable and would stretch the box. Scaled to the card.
                k = max(3, int(round(SLIVER_FRACTION * short_side)))
                opened = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
                # Opening also rounds off sharp corners; take back raw pixels near what survived.
                keep = mask & cv2.dilate(opened, np.ones((2 * k + 1, 2 * k + 1), np.uint8))
                ys, xs = np.nonzero(keep)
                if len(xs):
                    box = (float(x0 + xs.min()), float(y0 + ys.min()),
                           float(xs.max() - xs.min() + 1), float(ys.max() - ys.min() + 1))
        fraction = min(1.0, visible / full) if full > 0 else 0.0
        lab = CardLabel(index, visible, full, fraction, box, True, width_px=float(short_side))
        if box is None or fraction < min_visible or box[2] < min_box_px or box[3] < min_box_px:
            lab.drop("hidden")
        elif regions is not None and not readable(ids, index, quad, regions[index]):
            lab.drop("unreadable")
        elif short_side < min_card_px:
            lab.drop("small")
        labels.append(lab)
    return labels


def compose(background: np.ndarray, items: list[Item]) -> tuple[np.ndarray, np.ndarray]:
    """Draw items in order over a float BGR background in [0, 1]. Returns (canvas, id buffer)."""
    canvas = background.astype(np.float32, copy=True)
    ids = np.full(background.shape[:2], TABLE, np.int16)
    for item in items:
        draw_item(canvas, ids, item)
    return canvas, ids
