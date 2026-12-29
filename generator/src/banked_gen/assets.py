"""Loading card cut-outs, backgrounds and occluders from the assets folders.

Real files always win. For any class folder or background folder that is empty, the
placeholder art under assets/placeholder/ is used instead, so photos can be dropped in
class by class without touching code.
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES
from .external import EXTERNAL_DIR, ExternalLibrary, load_external
from .fakes import fake_bank
from .occluders import HAND_PALM_FRACTION, synthetic_bank
from .paths import ASSETS_DIR
from .placeholder import write_placeholders
from .sprites import Sprite, make_sprite, rounded_rect_alpha

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
# Cards are stored at most this tall; enough for a card filling a 640x384 frame.
CARD_MAX_HEIGHT = 512
BACKGROUND_MAX_SIDE = 1600
# Corner radius applied to card photos that come without an alpha channel.
CARD_CORNER_FRACTION = 0.05
DEFAULT_CLUTTER_MM = 100.0


class AssetError(RuntimeError):
    pass


@dataclass
class AssetLibrary:
    cards: dict[int, list[Sprite]]
    backgrounds: list[np.ndarray]
    hands: list[Sprite]
    clutter: list[Sprite]
    synthetic_hands: list[Sprite]
    synthetic_clutter: list[Sprite]
    fakes: list[Sprite] = field(default_factory=list)
    # Public photos (COCO, web) for backgrounds and distractors; None when not prepared.
    external: ExternalLibrary | None = None
    # Where each class and the backgrounds came from: "real" or "placeholder".
    sources: dict[str, str] = field(default_factory=dict)


def _images_in(folder: Path) -> list[Path]:
    if not folder.is_dir():
        return []
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_SUFFIXES and not p.name.startswith("."))


def _read_bgra(path: Path) -> np.ndarray:
    img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise AssetError(f"could not read image {path}")
    if img.dtype == np.uint16:
        img = (img // 257).astype(np.uint8)
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    return img


def load_card(path: Path) -> Sprite:
    img = _read_bgra(path)
    if img.shape[2] == 3:
        h, w = img.shape[:2]
        alpha = rounded_rect_alpha(h, w, CARD_CORNER_FRACTION * w)
        img = np.dstack([img, np.clip(alpha * 255 + 0.5, 0, 255).astype(np.uint8)])
    else:
        # Trim fully transparent margins so the card fills its rectangle.
        ys, xs = np.nonzero(img[..., 3] > 8)
        if len(xs) == 0:
            raise AssetError(f"card image {path} is fully transparent")
        img = img[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    if img.shape[1] > img.shape[0]:
        raise AssetError(f"card image {path} is landscape; save cards upright (portrait)")
    if img.shape[0] > CARD_MAX_HEIGHT:
        scale = CARD_MAX_HEIGHT / img.shape[0]
        img = cv2.resize(img, (round(img.shape[1] * scale), CARD_MAX_HEIGHT), interpolation=cv2.INTER_AREA)
    return make_sprite(img, name=str(path))


def _load_background(path: Path) -> np.ndarray:
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        raise AssetError(f"could not read background {path}")
    scale = BACKGROUND_MAX_SIDE / max(img.shape[:2])
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return img


def _load_cutout(path: Path) -> np.ndarray:
    img = _read_bgra(path)
    if img.shape[2] != 4:
        raise AssetError(f"occluder {path} needs an alpha channel (a PNG cut-out)")
    return img


def load_assets(assets_dir: Path = ASSETS_DIR, placeholders: bool = True,
                external_dir: Path | None = EXTERNAL_DIR) -> AssetLibrary:
    """Load everything. With placeholders=False, any class without real photos is an error.

    external_dir is where `banked-gen external` prepared the public photos; None, or a
    folder without a prepared index, means none are used.
    """
    placeholder_dir = assets_dir / "placeholder"
    if placeholders:
        write_placeholders(placeholder_dir)

    cards: dict[int, list[Sprite]] = {}
    sources: dict[str, str] = {}
    missing = []
    for class_id, name in enumerate(CLASS_NAMES):
        real = _images_in(assets_dir / "cards" / name)
        if real:
            cards[class_id] = [load_card(p) for p in real]
            sources[name] = "real"
        elif placeholders:
            cards[class_id] = [load_card(p) for p in _images_in(placeholder_dir / "cards" / name)]
            sources[name] = "placeholder"
        else:
            missing.append(name)
    if missing:
        raise AssetError(f"no card images for: {', '.join(missing)} (in {assets_dir / 'cards'})")

    bg_paths = _images_in(assets_dir / "backgrounds")
    sources["backgrounds"] = "real"
    if not bg_paths:
        if not placeholders:
            raise AssetError(f"no background images in {assets_dir / 'backgrounds'}")
        bg_paths = _images_in(placeholder_dir / "backgrounds")
        sources["backgrounds"] = "placeholder"
    backgrounds = [_load_background(p) for p in bg_paths]

    hands = []
    for p in _images_in(assets_dir / "occluders" / "hands"):
        img = _load_cutout(p)
        sprite = make_sprite(img, name=str(p))
        # Fingers point up: the tip is the topmost opaque point.
        ys, xs = np.nonzero(img[..., 3] > 128)
        top = ys.min()
        sprite.extra["tip"] = (float(xs[ys <= top + 2].mean() / img.shape[1]), float(top / img.shape[0]))
        sprite.extra["palm_fraction"] = HAND_PALM_FRACTION
        hands.append(sprite)
    clutter = []
    for p in _images_in(assets_dir / "occluders" / "clutter"):
        img = _load_cutout(p)
        m = re.search(r"(\d+(?:\.\d+)?)mm", p.stem)
        long_mm = float(m.group(1)) if m else DEFAULT_CLUTTER_MM
        h, w = img.shape[:2]
        size = (long_mm * w / max(h, w), long_mm * h / max(h, w))
        clutter.append(make_sprite(img, size_mm=size, name=str(p)))

    synthetic_hands, synthetic_clutter = synthetic_bank()
    external = load_external(external_dir)
    return AssetLibrary(
        cards=cards,
        backgrounds=backgrounds,
        hands=hands,
        clutter=clutter,
        synthetic_hands=synthetic_hands,
        synthetic_clutter=synthetic_clutter,
        fakes=fake_bank(),
        external=external,
        sources=sources,
    )
