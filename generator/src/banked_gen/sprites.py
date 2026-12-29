"""Sprites: BGRA images with a mip pyramid, plus shared drawing helpers."""

from dataclasses import dataclass, field

import cv2
import numpy as np


@dataclass
class Sprite:
    """A BGRA uint8 image, pre-shrunk into a pyramid so small warps do not alias.

    `fill` is the fraction of the bounding rectangle the alpha covers (rounded corners
    make a card slightly less than 1); it turns a projected quad's area into the
    sprite's real area. `size_mm` is the physical size for table-plane objects.
    """

    pyramid: list[np.ndarray]
    fill: float
    size_mm: tuple[float, float] | None = None
    name: str = ""
    extra: dict = field(default_factory=dict)

    @property
    def width(self) -> int:
        return self.pyramid[0].shape[1]

    @property
    def height(self) -> int:
        return self.pyramid[0].shape[0]

    @property
    def aspect(self) -> float:
        """Height over width."""
        return self.height / self.width

    def level_for(self, width_px: float, height_px: float) -> np.ndarray:
        """The smallest pyramid level still at least as large as the target size."""
        chosen = self.pyramid[0]
        for level in self.pyramid[1:]:
            if level.shape[1] >= width_px and level.shape[0] >= height_px:
                chosen = level
            else:
                break
        return chosen


def make_sprite(bgra: np.ndarray, size_mm=None, name: str = "", min_side: int = 24) -> Sprite:
    if bgra.ndim != 3 or bgra.shape[2] != 4:
        raise ValueError(f"sprite {name!r} must be BGRA, got shape {bgra.shape}")
    pyramid = [bgra]
    while min(pyramid[-1].shape[:2]) // 2 >= min_side:
        pyramid.append(cv2.pyrDown(pyramid[-1]))
    fill = float(bgra[..., 3].mean() / 255.0)
    return Sprite(pyramid=pyramid, fill=fill, size_mm=size_mm, name=name)


def rounded_rect_alpha(height: int, width: int, radius: float) -> np.ndarray:
    """Anti-aliased rounded-rectangle alpha in [0, 1], via a signed distance field."""
    ys = np.arange(height, dtype=np.float32)[:, None] + 0.5
    xs = np.arange(width, dtype=np.float32)[None, :] + 0.5
    half_w, half_h = width / 2.0, height / 2.0
    qx = np.abs(xs - half_w) - (half_w - radius)
    qy = np.abs(ys - half_h) - (half_h - radius)
    outside = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0))
    inside = np.minimum(np.maximum(qx, qy), 0)
    sdf = outside + inside - radius
    return np.clip(0.5 - sdf, 0.0, 1.0)


def to_bgra(bgr: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Join a BGR image and a [0, 1] float alpha into BGRA uint8."""
    a = np.clip(alpha * 255.0 + 0.5, 0, 255).astype(np.uint8)
    return np.dstack([bgr.astype(np.uint8), a])
