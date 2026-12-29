"""Synthetic hands and table clutter, drawn as simple shapes until real cut-outs exist.

Hands are drawn fingers up with the forearm running off the bottom edge, the same
convention real hand cut-outs must follow (see README). Clutter is drawn from above at
a known physical size so it sits on the table plane like the cards.
"""

import cv2
import numpy as np

from .sprites import Sprite, make_sprite, rounded_rect_alpha, to_bgra

SKIN_TONES = [(185, 205, 240), (150, 180, 225), (120, 155, 205), (95, 130, 180), (60, 90, 140), (45, 65, 105)]
SLEEVES = [(40, 40, 40), (150, 60, 30), (50, 50, 160), (200, 200, 200), (60, 110, 60), (30, 100, 180)]

# Where the fingertips sit in a synthetic hand sprite, as a fraction of its size.
HAND_TIP = (0.5, 0.06)
# Palm width over sprite width; the renderer scales hands to the card size with it.
HAND_PALM_FRACTION = 0.6


def _shade(mask: np.ndarray, colour, rng, depth: float = 25.0) -> np.ndarray:
    """Fill a mask with a colour, darker towards its edges so it reads as rounded."""
    m = (mask > 127).astype(np.uint8)
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    shade = 0.72 + 0.28 * np.clip(dist / depth, 0, 1)
    h, w = mask.shape
    small = rng.standard_normal((max(2, h // 40), max(2, w // 40))).astype(np.float32)
    shade *= 1 + 0.04 * cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)
    return np.clip(np.array(colour, np.float32) * shade[..., None], 0, 255)


def draw_hand(rng: np.random.Generator) -> np.ndarray:
    """A hand reaching in from the bottom edge, fingers up, BGRA."""
    s = 2  # supersample
    w, h = 200 * s, 600 * s
    mask = np.zeros((h, w), np.uint8)
    palm_c = (w // 2, int(h * 0.33))
    cv2.ellipse(mask, palm_c, (int(w * 0.30), int(h * 0.11)), 0, 0, 360, 255, -1, cv2.LINE_AA)
    # Forearm to the bottom edge.
    arm_w = int(w * rng.uniform(0.42, 0.52))
    cv2.rectangle(mask, (w // 2 - arm_w // 2, palm_c[1]), (w // 2 + arm_w // 2, h), 255, -1)
    # Four fingers, with small gaps between them, some curled shorter.
    finger_w = int(w * 0.11)
    spread = rng.uniform(-6, 10)
    for k in range(4):
        x0 = int(w * (0.30 + 0.135 * k))
        base = (x0, palm_c[1] - int(h * 0.05))
        length = h * rng.uniform(0.17, 0.25) * (0.85 if k in (0, 3) else 1.0)
        if rng.random() < 0.25:
            length *= rng.uniform(0.45, 0.7)
        angle = np.radians((k - 1.5) * spread)
        tip = (int(base[0] + np.sin(angle) * length), int(base[1] - np.cos(angle) * length))
        cv2.line(mask, base, tip, 255, finger_w, cv2.LINE_AA)
    # Thumb, out to one side.
    side = 1 if rng.random() < 0.5 else -1
    t0 = (w // 2 + side * int(w * 0.22), palm_c[1] + int(h * 0.03))
    t1 = (w // 2 + side * int(w * rng.uniform(0.36, 0.44)), palm_c[1] - int(h * rng.uniform(0.06, 0.12)))
    cv2.line(mask, t0, t1, 255, int(finger_w * 1.15), cv2.LINE_AA)

    skin = SKIN_TONES[rng.integers(len(SKIN_TONES))]
    skin = tuple(np.clip(np.array(skin) * rng.uniform(0.9, 1.1, 3), 0, 255))
    colour = _shade(mask, skin, rng, depth=22.0 * s)
    if rng.random() < 0.6:
        cuff = int(h * rng.uniform(0.5, 0.75))
        sleeve = _shade(mask, SLEEVES[rng.integers(len(SLEEVES))], rng, depth=30.0 * s)
        colour[cuff:] = sleeve[cuff:]
    small = cv2.resize(colour, (w // s, h // s), interpolation=cv2.INTER_AREA)
    alpha = cv2.resize(mask, (w // s, h // s), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return to_bgra(small, alpha)


def _circle_alpha(size: int, radius: float, centre=None) -> np.ndarray:
    c = centre if centre is not None else (size / 2, size / 2)
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32) + 0.5
    return np.clip(radius - np.hypot(xs - c[0], ys - c[1]) + 0.5, 0, 1)


def draw_clutter(kind: str, rng: np.random.Generator) -> tuple[np.ndarray, tuple[float, float]]:
    """One table object seen from above, as BGRA, with its physical size in mm (w, h)."""
    px = 3.0  # pixels per mm
    if kind == "mug":
        d = rng.uniform(78, 95)
        n = int(d * 1.45 * px)
        r = d / 2 * px
        c = (n * 0.4, n / 2)
        outer = _circle_alpha(n, r, c)
        handle = np.zeros((n, n), np.uint8)
        cv2.line(handle, (int(c[0] + r * 0.8), int(c[1])), (int(c[0] + r * 1.35), int(c[1])), 255, int(r * 0.32), cv2.LINE_AA)
        alpha = np.maximum(outer, handle / 255.0)
        body = np.array([rng.integers(30, 255) for _ in range(3)], np.float32)
        img = np.ones((n, n, 3), np.float32) * body
        ring = _circle_alpha(n, r * 0.86, c)
        inside = np.array([30, 50, 80], np.float32) if rng.random() < 0.6 else body * 0.7
        img = img * (1 - ring[..., None]) + inside * ring[..., None]
        img *= (0.85 + 0.15 * _circle_alpha(n, r * 1.05, (c[0] - r * 0.2, c[1] - r * 0.2)))[..., None]
        return to_bgra(img, alpha), (n / px, n / px)
    if kind == "phone":
        w_mm, h_mm = rng.uniform(68, 78), rng.uniform(140, 160)
        w, h = int(w_mm * px), int(h_mm * px)
        alpha = rounded_rect_alpha(h, w, 9 * px)
        img = np.zeros((h, w, 3), np.float32) + rng.uniform(15, 45)
        if rng.random() < 0.4:  # screen on
            m = int(3 * px)
            screen = rng.uniform(60, 230, 3)
            img[m:-m, m:-m] = screen
            for _ in range(6):
                y = rng.integers(m, h - m - 20)
                cv2.rectangle(img, (m + 8, int(y)), (w - m - 8, int(y) + 12), tuple(float(v) for v in rng.uniform(0, 255, 3)), -1)
        else:
            ys = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
            img += 25 * ys
            cv2.circle(img, (int(w * 0.25), int(h * 0.1)), int(7 * px), (70, 70, 70), -1, cv2.LINE_AA)
        return to_bgra(img, alpha), (w_mm, h_mm)
    if kind == "coin":
        d = rng.uniform(18, 28)
        n = int(d * px * 2) | 1
        r = n / 2 - 1
        alpha = _circle_alpha(n, r)
        tone = np.array([80, 170, 210] if rng.random() < 0.5 else [180, 180, 175], np.float32)
        light = 0.75 + 0.35 * _circle_alpha(n, r * 0.9, (n * 0.4, n * 0.4))
        img = tone * light[..., None]
        cv2.circle(img, (n // 2, n // 2), int(r * 0.8), tuple(float(v) for v in tone * 0.75), 2, cv2.LINE_AA)
        return to_bgra(img, alpha), (d, d)
    if kind == "pen":
        l_mm, d_mm = rng.uniform(120, 150), rng.uniform(8, 11)
        w, h = int(d_mm * px * 1.6), int(l_mm * px)
        mask = np.zeros((h, w), np.uint8)
        cv2.line(mask, (w // 2, int(d_mm * px)), (w // 2, h - int(d_mm * px)), 255, int(d_mm * px), cv2.LINE_AA)
        colour = tuple(float(v) for v in rng.uniform(20, 230, 3))
        img = _shade(mask, colour, rng, depth=d_mm * px / 2)
        img[: int(h * 0.12)] = _shade(mask, (40, 40, 40), rng, depth=d_mm * px / 2)[: int(h * 0.12)]
        return to_bgra(img, mask / 255.0), (w / px, l_mm)
    if kind == "pad":
        w_mm, h_mm = rng.uniform(90, 110), rng.uniform(130, 150)
        w, h = int(w_mm * px), int(h_mm * px)
        paper = (235, 240, 245) if rng.random() < 0.6 else (160, 240, 250)
        img = np.zeros((h, w, 3), np.uint8) + np.array(paper, np.uint8)
        for y in range(int(18 * px), h, int(8 * px)):
            cv2.line(img, (0, y), (w, y), (200, 160, 130), 1, cv2.LINE_AA)
        ink = (120, 40, 20) if rng.random() < 0.5 else (30, 30, 30)
        for row, y in enumerate(range(int(26 * px), h - 10, int(8 * px))):
            if rng.random() < 0.3:
                continue
            text = str(int(rng.integers(0, 200)))
            x = int(rng.uniform(4, w * 0.5))
            cv2.putText(img, text, (x, y - 3), cv2.FONT_HERSHEY_SCRIPT_SIMPLEX, rng.uniform(0.6, 0.9), ink, 1, cv2.LINE_AA)
        return to_bgra(img, np.ones((h, w), np.float32)), (w_mm, h_mm)
    if kind == "die":
        d = rng.uniform(14, 18)
        n = int(d * px * 2)
        alpha = rounded_rect_alpha(n, n, n * 0.15)
        img = np.zeros((n, n, 3), np.float32) + (np.array([240, 240, 240]) if rng.random() < 0.6 else rng.uniform(30, 200, 3))
        pip = (30, 30, 30) if img[0, 0].mean() > 128 else (240, 240, 240)
        k = int(rng.integers(1, 7))
        spots = {1: [(1, 1)], 2: [(0, 0), (2, 2)], 3: [(0, 0), (1, 1), (2, 2)], 4: [(0, 0), (0, 2), (2, 0), (2, 2)],
                 5: [(0, 0), (0, 2), (1, 1), (2, 0), (2, 2)], 6: [(0, 0), (0, 2), (1, 0), (1, 2), (2, 0), (2, 2)]}[k]
        for sx, sy in spots:
            cv2.circle(img, (int(n * (0.25 + 0.25 * sx)), int(n * (0.25 + 0.25 * sy))), max(2, n // 12), pip, -1, cv2.LINE_AA)
        return to_bgra(img, alpha), (d, d)
    raise ValueError(f"unknown clutter kind {kind}")


CLUTTER_KINDS = ("mug", "phone", "coin", "pen", "pad", "die")


def synthetic_bank(seed: int = 4321, hands: int = 24, per_kind: int = 6) -> tuple[list[Sprite], list[Sprite]]:
    """A fixed bank of synthetic occluders; fixed seed so every worker builds the same one."""
    rng = np.random.default_rng(seed)
    hand_sprites = [make_sprite(draw_hand(rng), name=f"synthetic-hand-{i}") for i in range(hands)]
    clutter = []
    for kind in CLUTTER_KINDS:
        for i in range(per_kind):
            img, size = draw_clutter(kind, rng)
            clutter.append(make_sprite(img, size_mm=size, name=f"synthetic-{kind}-{i}"))
    for s in hand_sprites:
        s.extra["tip"] = HAND_TIP
        s.extra["palm_fraction"] = HAND_PALM_FRACTION
    return hand_sprites, clutter
