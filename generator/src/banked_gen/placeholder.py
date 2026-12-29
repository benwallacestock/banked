"""Placeholder art: a simple face for each of the 23 classes, a card back and some tables.

The generator falls back to these for any class or folder that has no real photos yet,
so the whole pipeline runs before the capture evening. Drawing is deterministic.
"""

from pathlib import Path

import cv2
import numpy as np

from .classes import ACTION_IDS, BACK_ID, CLASS_NAMES, NUMBER_IDS, PLUS_IDS, X2_ID
from .sprites import rounded_rect_alpha, to_bgra

# 63 x 88 mm at 4 px/mm, close to a real card.
CARD_W, CARD_H = 252, 352
CORNER_RADIUS = 14
SS = 2  # draw at twice the size, then shrink, for smooth text edges

ACTION_TEXT = {19: ("FREEZE", "FZ"), 20: ("FLIP 3", "F3"), 21: ("2ND CHANCE", "2C")}
ACTION_COLOUR = {19: (230, 200, 140), 20: (120, 220, 250), 21: (170, 120, 230)}


def _number_colour(n: int) -> tuple[int, int, int]:
    hue = int((n * 180 / 13 + 7 * (n % 2) * 6) % 180)
    sat = 200 if n % 3 else 150
    hsv = np.uint8([[[hue, sat, 170]]])
    b, g, r = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)[0, 0]
    return int(b), int(g), int(r)


def _fit_text(text: str, max_w: float, max_h: float, thickness: int) -> float:
    font = cv2.FONT_HERSHEY_DUPLEX
    (w, h), _ = cv2.getTextSize(text, font, 1.0, thickness)
    return min(max_w / w, max_h / h)


def _put_centred(img, text, centre, max_w, max_h, colour, thickness, underline=False):
    font = cv2.FONT_HERSHEY_DUPLEX
    scale = _fit_text(text, max_w, max_h, thickness)
    (w, h), base = cv2.getTextSize(text, font, scale, thickness)
    x = int(centre[0] - w / 2)
    y = int(centre[1] + h / 2)
    cv2.putText(img, text, (x, y), font, scale, colour, thickness, cv2.LINE_AA)
    if underline:
        uy = y + max(4, base // 2 + 4)
        cv2.line(img, (x, uy), (x + w, uy), colour, max(2, thickness // 2), cv2.LINE_AA)


def _corner_labels(img, text, colour, underline=False):
    """Value in the top-left corner, and the same rotated 180 degrees in the bottom-right."""
    h, w = img.shape[:2]
    box_w, box_h = int(w * 0.24), int(h * 0.11)
    thickness = 3 * SS
    centre = (int(w * 0.04) + box_w // 2, int(h * 0.03) + box_h // 2 + 4 * SS)
    _put_centred(img, text, centre, box_w, box_h, colour, thickness, underline)
    rotated = cv2.rotate(img, cv2.ROTATE_180)
    _put_centred(rotated, text, centre, box_w, box_h, colour, thickness, underline)
    img[:] = cv2.rotate(rotated, cv2.ROTATE_180)


def draw_card(class_id: int) -> np.ndarray:
    """One placeholder card face (or the back) as BGRA uint8, CARD_W x CARD_H."""
    w, h = CARD_W * SS, CARD_H * SS
    img = np.zeros((h, w, 3), np.uint8)
    border = 9 * SS

    if class_id == BACK_ID:
        img[:] = (70, 35, 20)
        for k in range(-h, w + h, 22 * SS):
            cv2.line(img, (k, 0), (k + h, h), (120, 70, 40), 5 * SS, cv2.LINE_AA)
            cv2.line(img, (k + h, 0), (k, h), (120, 70, 40), 5 * SS, cv2.LINE_AA)
        cv2.rectangle(img, (border, border), (w - border, h - border), (40, 180, 230), 4 * SS, cv2.LINE_AA)
        cv2.ellipse(img, (w // 2, h // 2), (w // 3, h // 5), 0, 0, 360, (40, 180, 230), -1, cv2.LINE_AA)
        cv2.ellipse(img, (w // 2, h // 2), (w // 3, h // 5), 0, 0, 360, (70, 35, 20), 6 * SS, cv2.LINE_AA)
        cv2.circle(img, (w // 2, h // 2), w // 10, (70, 35, 20), -1, cv2.LINE_AA)
    elif class_id in NUMBER_IDS:
        colour = _number_colour(class_id)
        img[:] = (238, 242, 246)
        cv2.rectangle(img, (0, 0), (w - 1, h - 1), colour, border * 2)
        text = str(class_id)
        underline = class_id in (6, 9)
        _put_centred(img, text, (w / 2, h / 2), w * 0.62, h * 0.38, colour, 9 * SS, underline)
        _corner_labels(img, text, colour, underline)
    elif class_id in PLUS_IDS or class_id == X2_ID:
        is_x2 = class_id == X2_ID
        img[:] = (40, 40, 45) if is_x2 else (60, 150, 245)
        ink = (60, 215, 255) if is_x2 else (255, 255, 255)
        cv2.rectangle(img, (border, border), (w - border, h - border), ink, 3 * SS, cv2.LINE_AA)
        text = "x2" if is_x2 else "+" + CLASS_NAMES[class_id][4:]
        _put_centred(img, text, (w / 2, h / 2), w * 0.7, h * 0.3, ink, 9 * SS)
        _corner_labels(img, text, ink)
    elif class_id in ACTION_IDS:
        long_text, short_text = ACTION_TEXT[class_id]
        img[:] = ACTION_COLOUR[class_id]
        ink = (50, 30, 30)
        cv2.rectangle(img, (border, border), (w - border, h - border), ink, 3 * SS, cv2.LINE_AA)
        cx, cy = w // 2, int(h * 0.42)
        if class_id == 19:
            for a in range(0, 180, 30):
                dx, dy = np.cos(np.radians(a)) * w * 0.22, np.sin(np.radians(a)) * w * 0.22
                cv2.line(img, (int(cx - dx), int(cy - dy)), (int(cx + dx), int(cy + dy)), ink, 6 * SS, cv2.LINE_AA)
        elif class_id == 20:
            for k in range(3):
                cv2.rectangle(img, (cx - 50 * SS + k * 18 * SS, cy - 50 * SS + k * 12 * SS),
                              (cx + 10 * SS + k * 18 * SS, cy + 30 * SS + k * 12 * SS), ink, 4 * SS, cv2.LINE_AA)
        else:
            cv2.circle(img, (cx, cy), int(w * 0.2), ink, 6 * SS, cv2.LINE_AA)
            cv2.line(img, (cx, cy - int(w * 0.1)), (cx, cy + int(w * 0.05)), ink, 8 * SS, cv2.LINE_AA)
            cv2.circle(img, (cx, cy + int(w * 0.11)), 6 * SS, ink, -1, cv2.LINE_AA)
        _put_centred(img, long_text, (w / 2, h * 0.75), w * 0.78, h * 0.09, ink, 4 * SS)
        _corner_labels(img, short_text, ink)
    else:
        raise ValueError(f"unknown class id {class_id}")

    img = cv2.resize(img, (CARD_W, CARD_H), interpolation=cv2.INTER_AREA)
    return to_bgra(img, rounded_rect_alpha(CARD_H, CARD_W, CORNER_RADIUS))


def _smooth_noise(rng, h, w, scale, channels=1):
    small = rng.standard_normal((max(2, h // scale), max(2, w // scale), channels)).astype(np.float32)
    big = cv2.resize(small, (w, h), interpolation=cv2.INTER_CUBIC)
    return big.reshape(h, w, channels)


def draw_backgrounds(seed: int = 1234, size=(1024, 640)) -> dict[str, np.ndarray]:
    """A handful of plain and textured table tops, as BGR uint8."""
    rng = np.random.default_rng(seed)
    w, h = size
    out: dict[str, np.ndarray] = {}

    # Wood: stretched noise for grain, plus rings.
    grain = _smooth_noise(rng, h, w // 16, 6)[..., 0]
    grain = cv2.resize(grain, (w, h), interpolation=cv2.INTER_CUBIC)
    ys = np.arange(h, dtype=np.float32)[:, None]
    rings = np.sin(ys / 9.0 + grain * 3.0)
    base = np.array([45, 90, 150], np.float32)
    wood = base * (1.0 + 0.12 * rings[..., None] + 0.05 * _smooth_noise(rng, h, w, 3))
    out["wood"] = wood

    # Green felt.
    felt = np.array([60, 120, 40], np.float32) * (1.0 + 0.06 * _smooth_noise(rng, h, w, 2) + 0.04 * _smooth_noise(rng, h, w, 40))
    out["felt"] = felt

    # Grey stone.
    stone = 150 + 25 * _smooth_noise(rng, h, w, 25) + 10 * _smooth_noise(rng, h, w, 4)
    out["stone"] = np.repeat(stone, 3, axis=2) * np.array([1.0, 1.0, 0.97], np.float32)

    # Gingham tablecloth.
    xs = np.arange(w)[None, :]
    stripes = (xs // 40) % 2 + ((ys // 40) % 2).astype(int)
    cloth = np.where(stripes[..., None] == 2, (60, 60, 190), np.where(stripes[..., None] == 1, (150, 150, 225), (235, 235, 240)))
    cloth = cv2.GaussianBlur(cloth.astype(np.float32), (0, 0), 1.2)
    out["gingham"] = cloth + 6 * _smooth_noise(rng, h, w, 2)

    # Dark slate, light linen and plain white laminate.
    out["slate"] = np.array([55, 50, 45], np.float32) + 8 * _smooth_noise(rng, h, w, 12, 3)
    linen = np.array([190, 210, 220], np.float32) + 7 * _smooth_noise(rng, h, w, 1, 1) + 5 * _smooth_noise(rng, h, w, 60, 3)
    out["linen"] = linen
    out["white"] = np.array([228, 228, 225], np.float32) + 3 * _smooth_noise(rng, h, w, 80, 3)

    return {k: np.clip(v, 0, 255).astype(np.uint8) for k, v in out.items()}


def write_placeholders(target: Path, force: bool = False) -> Path:
    """Write the placeholder cards and backgrounds under `target`, unless already there."""
    cards_dir = target / "cards"
    bgs_dir = target / "backgrounds"
    marker = target / ".complete"
    if marker.exists() and not force:
        return target
    for class_id, name in enumerate(CLASS_NAMES):
        d = cards_dir / name
        d.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(d / "placeholder.png"), draw_card(class_id), [cv2.IMWRITE_PNG_COMPRESSION, 9])
    bgs_dir.mkdir(parents=True, exist_ok=True)
    for name, img in draw_backgrounds().items():
        cv2.imwrite(str(bgs_dir / f"{name}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 80])
    marker.write_text("placeholder art written by `banked-gen placeholders`\n")
    return target
