"""Lighting and camera degradation, applied to the finished float BGR frame in [0, 1].

None of these move anything, so the labels measured before them still hold. Every
random setting is drawn up front into an Effects record, so the strong ones can be
counted and capped before anything is applied, and so the scene can work out how
blurred each card ends up.
"""

from dataclasses import dataclass, field, replace

import cv2
import numpy as np

from .config import Config

# The names strong_effects() reports, in the order they are checked.
STRONG_KINDS = ("small", "low_light", "blur", "noise", "cast", "jpeg", "downscale", "dim")
# Strong effects that are part of a low-light frame, counted as that one condition.
LOW_LIGHT_PARTS = ("blur", "noise", "cast", "dim")


@dataclass(frozen=True)
class Effects:
    brightness: float = 1.0
    contrast: float = 1.0
    gamma: float = 1.0
    cast: tuple[float, float, float] = (1.0, 1.0, 1.0)  # BGR gains, warm light included
    shadow: bool = False
    glare: bool = False
    hot_spot: bool = False
    hard_shadow: bool = False
    vignette: bool = False
    focus_sigma: float = 0.0  # px; 0 for none
    depth_sigma: float = 0.0  # px at the blurred side of the frame; 0 for none
    depth_angle: float = 0.0  # direction the depth blur grows in, radians
    depth_start: float = 0.5  # where along that direction it starts, 0 to 1
    motion_px: float = 0.0  # streak length; 0 for none
    downscale: float = 1.0  # resolution factor; 1 for none
    noise_sigma: float = 0.0
    jpeg_quality: int = 95
    small: bool = False  # the hand's cards are small in the frame; set by the scene, never redrawn
    low_light: bool = False  # dark, noisy, warm and smeared (config low_light_*); never redrawn
    foil: bool = False  # rainbow glare on the card faces
    redrawn: tuple[str, ...] = field(default=())  # strong effects made mild by cap_effects


def sample_effects(rng: np.random.Generator, cfg: Config) -> Effects:
    """Draw every photometric setting of one image."""
    cast = 1.0 + rng.uniform(-cfg.colour_cast, cfg.colour_cast, 3)
    if rng.random() < 0.5:  # warm indoor light: more red, less blue
        warm = rng.uniform(0, 0.15)
        cast *= np.array([1 - warm, 1.0, 1 + warm * 0.7])
    e = dict(
        brightness=rng.uniform(*cfg.brightness), contrast=rng.uniform(*cfg.contrast), gamma=rng.uniform(*cfg.gamma),
        cast=tuple(float(c) for c in cast),
        shadow=bool(rng.random() < cfg.shadow_prob), glare=bool(rng.random() < cfg.glare_prob),
        hot_spot=bool(rng.random() < cfg.hot_spot_prob), hard_shadow=bool(rng.random() < cfg.hard_shadow_prob),
        vignette=bool(rng.random() < cfg.vignette_prob),
    )
    if rng.random() < cfg.focus_blur_prob:
        e["focus_sigma"] = rng.uniform(*cfg.focus_sigma)
    elif rng.random() < cfg.depth_blur_prob:
        e.update(depth_sigma=rng.uniform(*cfg.depth_sigma), depth_angle=rng.uniform(0, 2 * np.pi),
                 depth_start=rng.uniform(0.3, 0.7))
    if rng.random() < cfg.motion_blur_prob:
        e["motion_px"] = rng.uniform(*cfg.motion_length_px)
    if rng.random() < cfg.downscale_prob:
        e["downscale"] = rng.uniform(*cfg.downscale)
    if rng.random() < cfg.noise_prob:
        e["noise_sigma"] = rng.uniform(*cfg.noise_sigma)
    e["jpeg_quality"] = int(rng.integers(cfg.jpeg_quality[0], cfg.jpeg_quality[1] + 1))
    # Drawn only when switched on, so a config without them makes the same images as before.
    if cfg.low_light_prob and rng.random() < cfg.low_light_prob:
        warm = rng.uniform(*cfg.low_light_warmth)
        e.update(low_light=True, brightness=float(rng.uniform(*cfg.low_light_gain) ** (1 / 2.2)),
                 noise_sigma=rng.uniform(*cfg.low_light_noise),
                 cast=tuple(float(c) for c in np.array(e["cast"]) * np.array([1 - warm, 1.0, 1 + warm * 0.7])),
                 motion_px=rng.uniform(*cfg.low_light_motion_px) if rng.random() < cfg.low_light_motion_prob else 0.0)
    if cfg.foil_prob:
        e["foil"] = bool(rng.random() < cfg.foil_prob)
    return Effects(**{k: float(v) if isinstance(v, np.floating) else v for k, v in e.items()})


def strong_effects(e: Effects, cfg: Config) -> list[str]:
    """Which of STRONG_KINDS this image has past its threshold."""
    found = {
        "small": e.small,
        "low_light": e.low_light,
        "blur": max(e.focus_sigma, e.depth_sigma) > cfg.strong_blur_sigma or e.motion_px > cfg.strong_motion_px,
        "noise": e.noise_sigma > cfg.strong_noise_sigma,
        "cast": max(abs(c - 1.0) for c in e.cast) > cfg.strong_cast,
        "jpeg": e.jpeg_quality < cfg.strong_jpeg_quality,
        "downscale": e.downscale < cfg.strong_downscale,
        "dim": e.brightness < cfg.strong_dim,
    }
    if e.low_light:
        for k in LOW_LIGHT_PARTS:
            found[k] = False
    return [k for k in STRONG_KINDS if found[k]]


def _mild(e: Effects, kind: str, rng: np.random.Generator, cfg: Config) -> Effects:
    """The same effect redrawn within its mild range."""
    if kind == "blur":
        return replace(
            e,
            focus_sigma=rng.uniform(cfg.focus_sigma[0], cfg.strong_blur_sigma) if e.focus_sigma else 0.0,
            depth_sigma=rng.uniform(0.5 * cfg.strong_blur_sigma, cfg.strong_blur_sigma) if e.depth_sigma else 0.0,
            motion_px=rng.uniform(cfg.motion_length_px[0], cfg.strong_motion_px) if e.motion_px else 0.0,
        )
    if kind == "noise":
        return replace(e, noise_sigma=rng.uniform(0, cfg.strong_noise_sigma))
    if kind == "cast":
        dev = np.array(e.cast) - 1.0
        scale = rng.uniform(0.3, 1.0) * cfg.strong_cast / np.abs(dev).max()
        return replace(e, cast=tuple(float(c) for c in 1.0 + dev * scale))
    if kind == "jpeg":
        return replace(e, jpeg_quality=int(rng.integers(cfg.strong_jpeg_quality, cfg.jpeg_quality[1] + 1)))
    if kind == "downscale":
        return replace(e, downscale=rng.uniform(cfg.strong_downscale, cfg.downscale[1]))
    if kind == "dim":
        return replace(e, brightness=rng.uniform(cfg.strong_dim, cfg.brightness[1]))
    raise ValueError(f"cannot redraw {kind}")


def cap_effects(e: Effects, rng: np.random.Generator, cfg: Config) -> Effects:
    """Keep at most cfg.max_strong_effects strong effects; redraw the rest mild.

    Which ones stay is random, except that a small hand (fixed by the camera) and a
    low-light frame (its parts drawn together) always count first.
    """
    strong = strong_effects(e, cfg)
    fixed = [k for k in strong if k in ("small", "low_light")]
    free = [k for k in strong if k not in fixed]
    keep = max(0, cfg.max_strong_effects - len(fixed))
    if len(free) <= keep:
        return e
    order = rng.permutation(len(free))
    redraw = [free[i] for i in order[keep:]]
    for kind in redraw:
        e = _mild(e, kind, rng, cfg)
    return replace(e, redrawn=tuple(sorted(redraw, key=STRONG_KINDS.index)))


def depth_weight(e: Effects, x: float, y: float, width: int, height: int) -> float:
    """How much of the depth blur reaches the point (x, y), 0 to 1."""
    t = (x / width - 0.5) * np.cos(e.depth_angle) + (y / height - 0.5) * np.sin(e.depth_angle) + 0.5
    return float(np.clip((t - e.depth_start) * 2.5, 0, 1))


def blur_sigma(e: Effects, depth: float = 0.0) -> float:
    """The Gaussian sigma, in pixels, that the blur effects add up to at a point.

    `depth` is depth_weight() there. A motion streak of length L blurs like a box of
    width L (sigma L / sqrt 12), and downscaling by f like a box of 1 / f pixels.
    """
    parts = [e.focus_sigma, depth * e.depth_sigma, e.motion_px / np.sqrt(12)]
    if e.downscale < 1:
        parts.append(1.0 / (e.downscale * np.sqrt(12)))
    return float(np.sqrt(sum(p * p for p in parts)))


def _soft_blob(h, w, centre, axes, angle, sigma) -> np.ndarray:
    mask = np.zeros((h, w), np.float32)
    cv2.ellipse(mask, (int(centre[0]), int(centre[1])), (max(1, int(axes[0])), max(1, int(axes[1]))),
                float(angle), 0, 360, 1.0, -1, cv2.LINE_AA)
    return cv2.GaussianBlur(mask, (0, 0), sigma)


def cast_shadow(img, rng):
    """A large soft shadow, as from a head, phone or arm, coming in from outside the frame."""
    h, w = img.shape[:2]
    mask = np.zeros((h, w), np.float32)
    n = int(rng.integers(3, 7))
    cx, cy = rng.uniform(-0.3, 1.3) * w, rng.uniform(-0.3, 1.3) * h
    r = rng.uniform(0.3, 0.9) * max(h, w)
    angles = np.sort(rng.uniform(0, 2 * np.pi, n))
    pts = np.stack([cx + r * rng.uniform(0.5, 1.0, n) * np.cos(angles), cy + r * rng.uniform(0.5, 1.0, n) * np.sin(angles)], 1)
    cv2.fillPoly(mask, [pts.astype(np.int32)], 1.0, cv2.LINE_AA)
    mask = cv2.GaussianBlur(mask, (0, 0), rng.uniform(8, 40))
    return img * (1.0 - rng.uniform(0.2, 0.6) * mask)[..., None]


def add_glare(img, rng):
    """Bright soft patches, as from a ceiling light on glossy cards."""
    h, w = img.shape[:2]
    for _ in range(int(rng.integers(1, 3))):
        size = rng.uniform(0.04, 0.18) * w
        blob = _soft_blob(h, w, (rng.uniform(0, w), rng.uniform(0, h)),
                          (size, size * rng.uniform(0.3, 1.0)), rng.uniform(0, 180), size * rng.uniform(0.2, 0.6))
        strength = rng.uniform(0.4, 0.95)
        img = img + (1.0 - img) * (strength * blob)[..., None]
    return img


def hot_spot(img, rng, cards: np.ndarray, card_px: float, radius: tuple[float, float]):
    """A lamp's reflection on the glossy cards: a white core with a soft falloff,
    centred on a card, on the card faces only (the table is matte and barely lit).
    `cards` is 1 where a card is on top."""
    ys, xs = np.nonzero(cards)
    if len(xs) == 0:
        return img
    h, w = img.shape[:2]
    i = int(rng.integers(len(xs)))
    r = card_px * rng.uniform(*radius)
    blob = _soft_blob(h, w, (xs[i], ys[i]), (r, r * rng.uniform(0.5, 1.0)), rng.uniform(0, 180), r * rng.uniform(0.3, 0.6))
    blob /= max(float(blob.max()), 1e-6)
    face = cv2.GaussianBlur(cards.astype(np.float32), (0, 0), 1.0)
    # Past 1 the core clips to white; the rim fades into the card's own colours.
    weight = np.clip(blob * rng.uniform(1.3, 2.2), 0, 1) * (face + 0.1 * (1 - face))
    return img + (1.0 - img) * weight[..., None]


def foil_glare(img, rng, cards: np.ndarray, card_px: float, strength: tuple[float, float]):
    """Rainbow glare off the holographic foil: one to three bands of shifting hue
    across the card faces, each centred on a card (the table is matte). The hue
    runs through the spectrum across the band, as light splits on the foil.
    `cards` is 1 where a card is on top."""
    ys, xs = np.nonzero(cards)
    if len(xs) == 0:
        return img
    h, w = img.shape[:2]
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    face = cv2.GaussianBlur(cards.astype(np.float32), (0, 0), 1.0)
    for _ in range(int(rng.integers(1, 4))):
        i = int(rng.integers(len(xs)))
        angle = rng.uniform(0, np.pi)
        t = (gx - xs[i]) * np.cos(angle) + (gy - ys[i]) * np.sin(angle)
        band = np.exp(-((t / (card_px * rng.uniform(0.04, 0.15))) ** 2))
        hue = (t / (card_px * rng.uniform(0.1, 0.35)) + rng.uniform(0, 1)) % 1.0
        hsv = np.stack([hue * 179, np.full_like(hue, rng.uniform(170, 255)), np.full_like(hue, 255)], -1)
        rainbow = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32) / 255
        weight = (band * face * rng.uniform(*strength))[..., None]
        img = img + (1.0 - img) * rainbow * weight
    return img


def hard_shadow(img, rng, darken: tuple[float, float]):
    """The sharp shadow of a phone or a forearm held over the table, coming in
    from one edge of the frame."""
    h, w = img.shape[:2]
    side = int(rng.integers(4))
    # Where it enters, and the direction it points into the frame.
    along = rng.uniform(0.15, 0.85)
    entry, inward = {
        0: ((along * w, 0.0), (0.0, 1.0)), 1: ((along * w, float(h)), (0.0, -1.0)),
        2: ((0.0, along * h), (1.0, 0.0)), 3: ((float(w), along * h), (-1.0, 0.0)),
    }[side]
    turn = np.radians(rng.normal(0, 25))
    d = np.array([inward[0] * np.cos(turn) - inward[1] * np.sin(turn), inward[0] * np.sin(turn) + inward[1] * np.cos(turn)])
    n = np.array([-d[1], d[0]])
    size = min(h, w)
    reach = rng.uniform(0.3, 0.8) * (h if side < 2 else w)
    start = np.array(entry) - d * size * 0.3
    tip = np.array(entry) + d * reach
    mask = np.zeros((h, w), np.float32)
    if rng.random() < 0.5:  # a phone: a rounded rectangle
        half = size * rng.uniform(0.12, 0.25)
        corner = half * 0.3
        core = [start + n * half, tip - d * corner + n * half, tip - d * corner - n * half, start - n * half]
        cv2.fillPoly(mask, [np.int32(core)], 1.0, cv2.LINE_AA)
        for s in (1, -1):
            c = tip - d * corner + n * s * (half - corner)
            cv2.circle(mask, (int(c[0]), int(c[1])), int(corner), 1.0, -1, cv2.LINE_AA)
        m = half - corner
        cv2.fillPoly(mask, [np.int32([tip - d * corner + n * m, tip + n * m, tip - n * m, tip - d * corner - n * m])], 1.0, cv2.LINE_AA)
    else:  # a forearm: wider towards the edge, a rounded hand at the tip
        wide, narrow = size * rng.uniform(0.14, 0.24), size * rng.uniform(0.08, 0.14)
        cv2.fillPoly(mask, [np.int32([start + n * wide, tip + n * narrow, tip - n * narrow, start - n * wide])], 1.0, cv2.LINE_AA)
        cv2.circle(mask, (int(tip[0]), int(tip[1])), int(narrow * 1.2), 1.0, -1, cv2.LINE_AA)
    mask = cv2.GaussianBlur(mask, (0, 0), rng.uniform(1.0, 4.0))
    return img * (1.0 - rng.uniform(*darken) * mask)[..., None]


def lighting(img, e: Effects):
    img = img * e.brightness
    mean = img.mean()
    img = (img - mean) * e.contrast + mean
    img = img * np.array(e.cast, np.float32)
    img = np.clip(img, 0, 1)
    return np.power(img, e.gamma).astype(np.float32)


def vignette(img, rng):
    h, w = img.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    r2 = ((xs - w / 2) / (w / 2)) ** 2 + ((ys - h / 2) / (h / 2)) ** 2
    return img * (1.0 - rng.uniform(0.1, 0.4) * np.clip(r2 / 2, 0, 1))[..., None]


def depth_blur(img, e: Effects):
    """Blur that grows across the frame, as when a tilted table runs out of focus."""
    h, w = img.shape[:2]
    blurred = cv2.GaussianBlur(img, (0, 0), e.depth_sigma)
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    t = ((xs / w - 0.5) * np.cos(e.depth_angle) + (ys / h - 0.5) * np.sin(e.depth_angle)) + 0.5
    t = np.clip((t - e.depth_start) * 2.5, 0, 1)[..., None]
    return img * (1 - t) + blurred * t


def motion_blur(img, rng, length: float):
    size = int(np.ceil(length)) | 1
    kernel = np.zeros((size, size), np.float32)
    angle = rng.uniform(0, np.pi)
    c = size // 2
    dx, dy = np.cos(angle) * length / 2, np.sin(angle) * length / 2
    cv2.line(kernel, (int(round(c - dx)), int(round(c - dy))), (int(round(c + dx)), int(round(c + dy))), 1.0, 1, cv2.LINE_AA)
    kernel /= kernel.sum()
    return cv2.filter2D(img, -1, kernel)


def downscale(img, f: float):
    h, w = img.shape[:2]
    small = cv2.resize(img, (max(8, int(w * f)), max(8, int(h * f))), interpolation=cv2.INTER_AREA)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)


def noise(img, rng, sigma: float):
    luma = rng.normal(0, sigma, img.shape[:2]).astype(np.float32)[..., None]
    chroma = rng.normal(0, sigma * 0.5, img.shape).astype(np.float32)
    # Sensor noise is stronger in the dark.
    return img + (luma + chroma) * (1.3 - 0.6 * img)


def degrade(img: np.ndarray, rng: np.random.Generator, e: Effects, cards: np.ndarray | None = None,
            card_px: float = 60.0, cfg: Config | None = None) -> np.ndarray:
    """All photometric steps, in the order light and a phone camera apply them.

    `cards` (1 where a card face is on top) places the hot spot; without it there is none.
    """
    cfg = cfg or Config()
    if e.shadow:
        img = cast_shadow(img, rng)
    if e.hard_shadow:
        img = hard_shadow(img, rng, cfg.hard_shadow_darken)
    if e.glare:
        img = add_glare(img, rng)
    img = lighting(img, e)
    # After the exposure, so its core stays clipped white however dim the frame.
    if e.hot_spot and cards is not None:
        img = hot_spot(img, rng, cards, card_px, cfg.hot_spot_radius)
    # Before the blur, so a smeared frame smears the glare with the card.
    if e.foil and cards is not None:
        img = foil_glare(img, rng, cards, card_px, cfg.foil_strength)
    if e.vignette:
        img = vignette(img, rng)
    if e.focus_sigma:
        img = cv2.GaussianBlur(img, (0, 0), e.focus_sigma)
    elif e.depth_sigma:
        img = depth_blur(img, e)
    if e.motion_px:
        img = motion_blur(img, rng, e.motion_px)
    if e.downscale < 1:
        img = downscale(img, e.downscale)
    if e.noise_sigma:
        img = noise(img, rng, e.noise_sigma)
    return np.clip(img, 0, 1)
