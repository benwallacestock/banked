"""Card-like fakes: unlabelled rounded rectangles of card proportions in card-like colours.

They carry other numbers (13 to 99), letters, playing-card indices and pips, words,
icons or patterns, so the detector cannot learn "a cream or orange rounded rectangle
with a big glyph is a card": it has to read the face. None draws a lone 0 to 12 in the
game's outlined style.
"""

import cv2
import numpy as np

from .sprites import Sprite, make_sprite, rounded_rect_alpha, to_bgra

PX_PER_MM = 3.0
# Card sizes in mm (w, h) with weights: this game's, poker, bridge, tarot, mini.
SIZES = ((63, 88), (63.5, 89), (57, 89), (70, 120), (44, 67))
SIZE_WEIGHTS = (0.45, 0.2, 0.15, 0.1, 0.1)
# BGR, near the game's faces (cream, gold, orange, sky blue, red, lemon) and others.
FACE_COLOURS = (
    (215, 232, 238), (60, 175, 235), (40, 140, 240), (235, 200, 140), (60, 60, 205), (70, 225, 240),
    (245, 245, 245), (200, 210, 190), (120, 190, 120), (180, 120, 200), (40, 40, 40), (150, 80, 30),
)
INK = ((90, 40, 140), (140, 60, 40), (40, 40, 160), (30, 30, 30), (150, 110, 50), (60, 120, 200))
WORDS = ("SKIP", "DRAW", "WILD", "BONUS", "STOP", "SWAP", "PASS", "LUCKY", "DOUBLE", "STEAL", "BLOCK", "JOKER")
GLYPHS = ("A", "K", "Q", "J", "X", "Z", "R", "W", "?", "!", "%", "#", "&", "*")
KINDS = ("number", "letter", "playing", "word", "icons", "pattern")
KIND_WEIGHTS = (0.25, 0.15, 0.2, 0.15, 0.1, 0.15)
FONTS = (cv2.FONT_HERSHEY_SIMPLEX, cv2.FONT_HERSHEY_DUPLEX, cv2.FONT_HERSHEY_TRIPLEX, cv2.FONT_HERSHEY_COMPLEX)


def _colour(rng, palette) -> tuple[float, float, float]:
    c = np.array(palette[int(rng.integers(len(palette)))], float) * rng.uniform(0.9, 1.08, 3)
    return tuple(float(v) for v in np.clip(c, 0, 255))


def _centred_text(img, text, centre, height_px, colour, outline, rng, font=None):
    """Text of a given cap height centred on a point, with an optional outline."""
    font = FONTS[int(rng.integers(len(FONTS)))] if font is None else font
    (tw, th), _ = cv2.getTextSize(text, font, 1.0, 2)
    scale = height_px / max(th, 1)
    thick = max(2, int(scale * rng.uniform(1.5, 3.5)))
    (tw, th), _ = cv2.getTextSize(text, font, scale, thick)
    if tw > img.shape[1] * 0.85:  # keep wide text inside the card
        scale *= img.shape[1] * 0.85 / tw
        thick = max(2, int(thick * img.shape[1] * 0.85 / tw))
        (tw, th), _ = cv2.getTextSize(text, font, scale, thick)
    org = (int(centre[0] - tw / 2), int(centre[1] + th / 2))
    if outline is not None:
        cv2.putText(img, text, org, font, scale, outline, thick + max(4, thick), cv2.LINE_AA)
    cv2.putText(img, text, org, font, scale, colour, thick, cv2.LINE_AA)


def _pips(img, n, colour, rng):
    """Playing-card style: suit-like marks in a grid, corner indices."""
    h, w = img.shape[:2]
    shape = int(rng.integers(3))
    cols = 2 if n > 3 else 1
    rows = int(np.ceil(n / cols))
    r = int(w * 0.07)
    for k in range(n):
        cx = int(w * (0.5 if cols == 1 else (0.32 if k % cols == 0 else 0.68)))
        cy = int(h * (0.22 + 0.56 * ((k // cols) + 0.5) / rows))
        if shape == 0:
            cv2.circle(img, (cx, cy), r, colour, -1, cv2.LINE_AA)
        elif shape == 1:
            pts = np.array([[cx, cy - r * 1.3], [cx + r, cy], [cx, cy + r * 1.3], [cx - r, cy]], np.int32)
            cv2.fillConvexPoly(img, pts, colour, cv2.LINE_AA)
        else:
            cv2.circle(img, (cx - r // 2, cy - r // 3), r // 2 + 1, colour, -1, cv2.LINE_AA)
            cv2.circle(img, (cx + r // 2, cy - r // 3), r // 2 + 1, colour, -1, cv2.LINE_AA)
            cv2.fillConvexPoly(img, np.array([[cx - r, cy - r // 4], [cx + r, cy - r // 4], [cx, cy + r]], np.int32),
                               colour, cv2.LINE_AA)


def draw_fake(rng: np.random.Generator) -> tuple[np.ndarray, tuple[float, float]]:
    """One card-like fake as BGRA, with its size in mm (w, h)."""
    w_mm, h_mm = SIZES[int(rng.choice(len(SIZES), p=np.asarray(SIZE_WEIGHTS) / sum(SIZE_WEIGHTS)))]
    w, h = int(w_mm * PX_PER_MM), int(h_mm * PX_PER_MM)
    kind = KINDS[int(rng.choice(len(KINDS), p=np.asarray(KIND_WEIGHTS) / sum(KIND_WEIGHTS)))]
    face = _colour(rng, FACE_COLOURS) if kind != "playing" else (240, 243, 245)
    ink = _colour(rng, INK) if kind != "playing" else ((40, 40, 200) if rng.random() < 0.5 else (30, 30, 30))
    img = np.zeros((h, w, 3), np.float32) + np.array(face, np.float32)
    # A soft radial glow, as on the game's plus cards.
    if rng.random() < 0.4:
        ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
        glow = np.exp(-(((xs - w / 2) / (0.4 * w)) ** 2 + ((ys - h / 2) / (0.35 * h)) ** 2))
        img += (rng.uniform(15, 40) * glow)[..., None]
    img = np.clip(img, 0, 255).astype(np.uint8)

    # Border: a frame inset from the edge, sometimes double, sometimes with tabs.
    if kind != "playing" or rng.random() < 0.3:
        m = int(w * rng.uniform(0.05, 0.1))
        frame = _colour(rng, INK + FACE_COLOURS)
        cv2.rectangle(img, (m, m), (w - m, h - m), frame, max(2, int(w * 0.015)), cv2.LINE_AA)
        if rng.random() < 0.4:
            m2 = m + int(w * 0.03)
            cv2.rectangle(img, (m2, m2), (w - m2, h - m2), frame, 2, cv2.LINE_AA)
        if rng.random() < 0.5:  # tabs at the top and bottom centre
            for y in (0, h):
                cv2.ellipse(img, (w // 2, y), (int(w * 0.17), int(w * 0.1)), 0, 0, 360, _colour(rng, FACE_COLOURS), -1,
                            cv2.LINE_AA)

    if kind == "number":
        text = str(int(rng.integers(13, 100)))
        outline = _colour(rng, FACE_COLOURS) if rng.random() < 0.6 else None
        _centred_text(img, text, (w / 2, h * rng.uniform(0.38, 0.5)), h * rng.uniform(0.22, 0.38), ink, outline, rng)
        if rng.random() < 0.5:  # a word banner under it
            cv2.rectangle(img, (int(w * 0.1), int(h * 0.74)), (int(w * 0.9), int(h * 0.85)), (235, 235, 235), -1)
            _centred_text(img, WORDS[int(rng.integers(len(WORDS)))], (w / 2, h * 0.795), h * 0.05, ink, None, rng)
    elif kind == "letter":
        glyph = GLYPHS[int(rng.integers(len(GLYPHS)))]
        if rng.random() < 0.4:
            glyph = ("+" if rng.random() < 0.5 else "x") + glyph
        _centred_text(img, glyph, (w / 2, h * 0.47), h * rng.uniform(0.25, 0.4), ink,
                      _colour(rng, FACE_COLOURS) if rng.random() < 0.5 else None, rng)
    elif kind == "playing":
        rank = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"][int(rng.integers(13))]
        n = {"A": 1, "J": 1, "Q": 1, "K": 1}.get(rank) or int(rank)
        _pips(img, n, ink, rng)
        for corner, flip in (((w * 0.13, h * 0.09), False), ((w * 0.87, h * 0.91), True)):
            _centred_text(img, rank, corner, h * 0.06, ink, None, rng, font=cv2.FONT_HERSHEY_SIMPLEX)
    elif kind == "word":
        band = _colour(rng, FACE_COLOURS)
        y0 = int(h * rng.uniform(0.35, 0.5))
        pts = np.array([[0, y0], [w, y0 - int(h * 0.08)], [w, y0 + int(h * 0.08)], [0, y0 + int(h * 0.16)]], np.int32)
        cv2.fillConvexPoly(img, pts, band, cv2.LINE_AA)
        _centred_text(img, WORDS[int(rng.integers(len(WORDS)))], (w / 2, y0 + h * 0.04), h * 0.08, ink, None, rng)
    elif kind == "icons":
        for _ in range(int(rng.integers(2, 5))):
            c = (int(rng.uniform(0.2, 0.8) * w), int(rng.uniform(0.15, 0.85) * h))
            r = int(w * rng.uniform(0.08, 0.16))
            col = _colour(rng, INK + FACE_COLOURS)
            if rng.random() < 0.5:
                cv2.circle(img, c, r, col, -1, cv2.LINE_AA)
            else:
                star = [(c[0] + r * np.cos(a) * (1 if k % 2 == 0 else 0.45), c[1] + r * np.sin(a) * (1 if k % 2 == 0 else 0.45))
                        for k, a in enumerate(np.linspace(-np.pi / 2, 1.5 * np.pi, 10, endpoint=False))]
                cv2.fillPoly(img, [np.array(star, np.int32)], col, cv2.LINE_AA)
    else:  # pattern, like the back of another deck
        col = _colour(rng, INK + FACE_COLOURS)
        step = int(w * rng.uniform(0.06, 0.14))
        style = int(rng.integers(3))
        for k in range(-h, w + h, step):
            if style == 0:
                cv2.line(img, (k, 0), (k + h, h), col, max(2, step // 4), cv2.LINE_AA)
            elif style == 1:
                cv2.line(img, (k, 0), (k + h, h), col, 2, cv2.LINE_AA)
                cv2.line(img, (k + h, 0), (k, h), col, 2, cv2.LINE_AA)
            else:
                for y in range(step // 2, h, step):
                    if 0 <= k < w:
                        cv2.circle(img, (k, y), max(2, step // 4), col, -1, cv2.LINE_AA)

    alpha = rounded_rect_alpha(h, w, w * rng.uniform(0.04, 0.08))
    return to_bgra(img, alpha), (w_mm, h_mm)


def fake_bank(seed: int = 9876, count: int = 96) -> list[Sprite]:
    """A fixed bank of fakes; fixed seed so every worker builds the same one."""
    rng = np.random.default_rng(seed)
    sprites = []
    for i in range(count):
        img, size = draw_fake(rng)
        sprites.append(make_sprite(img, size_mm=size, name=f"fake-{i}"))
    return sprites
