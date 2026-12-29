"""One synthetic image: table layout, camera, occluders, compositing, labels, degradation."""

from collections import Counter
from dataclasses import dataclass, replace

import cv2
import numpy as np

from .assets import AssetLibrary
from .augment import Effects, blur_sigma, cap_effects, degrade, depth_weight, sample_effects, strong_effects
from .camera import project, sample_camera
from .classes import CLASS_NAMES
from .config import Config
from .layout import Placement, hand_radius, layout_table
from .render import READABLE_REGIONS, CardLabel, Item, compose, measure_cards
from .sprites import Sprite


@dataclass
class SceneCard:
    class_id: int
    role: str
    quad: np.ndarray  # 4x2 image pixels; may extend outside the frame
    label: CardLabel


@dataclass
class Scene:
    image: np.ndarray  # BGR uint8
    layout: str
    hand: list[int]
    cards: list[SceneCard]
    camera: dict
    effects: Effects


def _rect(w: float, h: float, centre, angle_deg: float) -> np.ndarray:
    a = np.radians(angle_deg)
    rot = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
    local = np.array([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]])
    return local @ rot.T + np.asarray(centre)


def pick_background_source(rng: np.random.Generator, cfg: Config, has_coco: bool, has_web: bool) -> str:
    """"table" (assets/backgrounds), "coco" or "web" for one image.

    Public photos take cfg.external_background_share of images, split between the two
    sets by cfg.web_background_share; with neither loaded every image is "table".
    """
    if not (has_coco or has_web) or rng.random() >= cfg.external_background_share:
        return "table"
    if has_coco and has_web:
        return "web" if rng.random() < cfg.web_background_share else "coco"
    return "coco" if has_coco else "web"


def available_clutter_sources(assets: AssetLibrary) -> set[str]:
    ext = assets.external
    pools = {
        "synthetic": assets.synthetic_clutter,
        "real": assets.clutter,
        "fake": assets.fakes,
        "coco": ext.coco_cutouts if ext else [],
        "web": ext.web_cutouts if ext else [],
    }
    return {name for name, pool in pools.items() if pool}


def pick_clutter_source(rng: np.random.Generator, cfg: Config, available: set[str]) -> str:
    """Where one table object comes from, by cfg.clutter_source_weights among those available."""
    names = [n for n in cfg.clutter_sources if n in available]
    if not names:
        raise ValueError("no clutter source has anything loaded")
    w = np.array([cfg.clutter_source_weights[cfg.clutter_sources.index(n)] for n in names], float)
    return names[int(rng.choice(len(names), p=w / w.sum()))]


def _clutter_sprite(rng: np.random.Generator, assets: AssetLibrary, source: str) -> Sprite:
    if source in ("coco", "web"):
        return assets.external.cutout(rng, source)
    pool = {"synthetic": assets.synthetic_clutter, "real": assets.clutter, "fake": assets.fakes}[source]
    return pool[int(rng.integers(len(pool)))]


def _background(rng: np.random.Generator, assets: AssetLibrary, cfg: Config) -> tuple[np.ndarray, str]:
    ext = assets.external
    source = pick_background_source(rng, cfg, bool(ext and ext.coco_backgrounds), bool(ext and ext.web_backgrounds))
    if source == "table":
        bg = assets.backgrounds[int(rng.integers(len(assets.backgrounds)))]
    else:
        bg = ext.background(rng, source)
    width, height = cfg.width, cfg.height
    if rng.random() < 0.5:
        bg = cv2.rotate(bg, cv2.ROTATE_90_CLOCKWISE)
    hb, wb = bg.shape[:2]
    aspect = width / height
    # Table photos are cropped hard (any part is plain table); public photos less, so
    # what is in them stays recognisable.
    cw = wb * rng.uniform(0.35 if source == "table" else 0.6, 1.0)
    ch = cw / aspect
    if ch > hb:
        ch = hb * rng.uniform(0.6, 1.0)
        cw = ch * aspect
    x0 = rng.uniform(0, wb - cw)
    y0 = rng.uniform(0, hb - ch)
    crop = bg[int(y0) : int(y0 + ch), int(x0) : int(x0 + cw)]
    if rng.random() < 0.5:
        crop = crop[:, ::-1]
    if rng.random() < 0.5:
        crop = crop[::-1]
    interp = cv2.INTER_AREA if crop.shape[1] > width else cv2.INTER_LINEAR
    out = cv2.resize(np.ascontiguousarray(crop), (width, height), interpolation=interp)
    return out.astype(np.float32) * (1.0 / 255.0), source


def _pick_sprite(rng, real: list[Sprite], synthetic: list[Sprite], real_prob: float) -> Sprite:
    pool = real if real and (not synthetic or rng.random() < real_prob) else synthetic
    return pool[int(rng.integers(len(pool)))]


def _quad_ok(quad: np.ndarray, depth: np.ndarray, width: int, height: int) -> bool:
    """Reject quads behind or too near the camera's horizon to warp sensibly."""
    if np.any(depth <= 1e-3):
        return False
    span = quad.max(axis=0) - quad.min(axis=0)
    return bool(span.max() < 8 * max(width, height))


def drop_blurred(labels: list[CardLabel], quads: list[np.ndarray], effects: Effects, cfg: Config) -> None:
    """Unlabel cards blurred by more than cfg.max_blur_fraction of their width."""
    for quad, lab in zip(quads, labels):
        cx, cy = quad.mean(axis=0)
        depth = depth_weight(effects, cx, cy, cfg.width, cfg.height) if effects.depth_sigma else 0.0
        if blur_sigma(effects, depth) > cfg.max_blur_fraction * lab.width_px:
            lab.drop("blurred")


def make_scene(rng: np.random.Generator, assets: AssetLibrary, cfg: Config) -> Scene:
    W, H = cfg.width, cfg.height
    card_w = cfg.card_width_mm
    # A card-free image is laid out and framed like any other, then its cards are left out.
    card_free = bool(rng.random() < cfg.card_free_share)
    for _ in range(20):
        layout, hand, placements = layout_table(rng, cfg)
        sprites = [assets.cards[p.class_id][int(rng.integers(len(assets.cards[p.class_id])))] for p in placements]
        table_quads = [_rect(card_w, card_w * s.aspect, p.centre, p.angle) for p, s in zip(placements, sprites)]
        hand_pts = np.concatenate([q for q, p in zip(table_quads, placements) if p.role == "hand"])
        try:
            homography, camera = sample_camera(rng, cfg, hand_pts)
            break
        except ValueError:
            continue
    else:
        raise RuntimeError("could not place a camera over the hand")

    light = rng.uniform(0, 2 * np.pi)
    light_dir = np.array([np.cos(light), np.sin(light)])

    # Cards, projected into the frame.
    kept: list[tuple[Placement, Sprite, np.ndarray]] = []
    for p, s, tq in zip(placements, sprites, table_quads):
        quad, depth = project(homography, tq)
        if _quad_ok(quad, depth, W, H):
            kept.append((p, s, quad))
    hand_quads = [q for p, _, q in kept if p.role == "hand"]
    card_px = float(np.median([np.linalg.norm(q[1] - q[0]) for q in hand_quads])) if hand_quads else 60.0
    if card_free:
        kept, hand_quads, hand, layout = [], [], [], "card_free"

    card_items = []
    for index, (p, s, quad) in enumerate(kept):
        card_items.append(Item(
            sprite=s, quad=quad, card_index=index,
            shadow_offset=tuple(light_dir * rng.uniform(0.01, 0.04) * card_px),
            shadow_sigma=max(0.5, card_px * 0.02), shadow_strength=rng.uniform(0.2, 0.45),
            gain=(rng.uniform(*cfg.card_gain) * (1 + rng.normal(0, cfg.card_tint, 3))).astype(np.float32),
            saturation=float(rng.uniform(*cfg.card_saturation)),
        ))

    # Table clutter and distractors: lie on the table plane, under or over the cards.
    under, over = [], []
    sources: Counter = Counter()
    available = available_clutter_sources(assets)
    hand_places = [p for p in placements if p.role == "hand"]
    r_hand = hand_radius(hand_places, card_w)
    n_clutter = int(rng.choice(cfg.clutter_counts, p=np.asarray(cfg.clutter_weights) / sum(cfg.clutter_weights)))
    # With no cards, a few more things, some where the hand would have been.
    n_central = int(rng.integers(1, 4)) if card_free else 0
    for k in range(n_clutter + n_central):
        source = pick_clutter_source(rng, cfg, available)
        s = _clutter_sprite(rng, assets, source)
        direction = rng.uniform(0, 2 * np.pi)
        if k < n_central:
            dist = r_hand * rng.uniform(0.0, 0.8)
        else:
            # Near enough to the hand to overlap its edge now and then, not to bury it.
            dist = r_hand * rng.uniform(0.6, 1.6) + max(s.size_mm) * rng.uniform(0.0, 0.5)
        centre = np.array([dist * np.cos(direction), dist * np.sin(direction)])
        angle = rng.uniform(0, 360)
        group = [(s, centre, angle)]
        if source == "fake" and rng.random() < cfg.fake_row_prob:
            # Another game's hand: a short overlapping row of fakes.
            step = np.array([np.cos(np.radians(angle)), np.sin(np.radians(angle))]) * s.size_mm[0] * rng.uniform(0.25, 0.8)
            for j in range(1, int(rng.integers(2, 5))):
                group.append((_clutter_sprite(rng, assets, "fake"), centre + j * step, angle + rng.normal(0, 4)))
        big = max(s.size_mm) > cfg.big_clutter_mm
        on_top = rng.random() < (cfg.big_clutter_on_top_prob if big else cfg.clutter_on_top_prob)
        if source in ("coco", "web") or "mug" in s.name:
            height_factor = rng.uniform(0.03, 0.15)
        elif source == "fake":
            height_factor = rng.uniform(0.005, 0.015)
        else:
            height_factor = rng.uniform(0.01, 0.04)
        for sprite, c, a in group:
            quad, depth = project(homography, _rect(*sprite.size_mm, c, a))
            if not _quad_ok(quad, depth, W, H):
                continue
            item = Item(sprite=sprite, quad=quad, occludes=on_top,
                        shadow_offset=tuple(light_dir * height_factor * card_px),
                        shadow_sigma=max(1.0, card_px * 0.05), shadow_strength=rng.uniform(0.3, 0.5),
                        gain=(rng.uniform(0.85, 1.1) * (1 + rng.normal(0, 0.03, 3))).astype(np.float32))
            (over if on_top else under).append(item)
            sources[source] += 1

    # Hands reaching over the cards, in image space, arm running off the nearest edge.
    hands = []
    if hand_quads and rng.random() < cfg.hand_occluder_prob:
        for _ in range(1 if rng.random() < 0.8 else 2):
            s = _pick_sprite(rng, assets.hands, assets.synthetic_hands, cfg.real_occluder_prob)
            target_quad = hand_quads[int(rng.integers(len(hand_quads)))]
            target = target_quad.mean(axis=0) + rng.normal(0, 0.5 * card_px, 2)
            away = target - np.array([W / 2, H / 2])
            base = np.arctan2(away[1], away[0]) if np.linalg.norm(away) > 1 else rng.uniform(0, 2 * np.pi)
            ang = base + np.radians(rng.normal(0, 35))
            d = np.array([np.cos(ang), np.sin(ang)])  # from the fingertips towards the wrist
            rot = np.array([[d[1], d[0]], [-d[0], d[1]]])
            width_px = card_px * rng.uniform(1.0, 1.6) / s.extra["palm_fraction"]
            height_px = width_px * s.aspect
            tip = np.array(s.extra["tip"]) * [width_px, height_px]
            local = np.array([[0, 0], [width_px, 0], [width_px, height_px], [0, height_px]]) - tip
            quad = local @ rot.T + target
            hands.append(Item(sprite=s, quad=quad, occludes=True,
                              shadow_offset=tuple(light_dir * card_px * rng.uniform(0.15, 0.4)),
                              shadow_sigma=card_px * rng.uniform(0.08, 0.15), shadow_strength=rng.uniform(0.3, 0.5),
                              gain=(rng.uniform(0.85, 1.1) * (1 + rng.normal(0, 0.03, 3))).astype(np.float32)))

    background, bg_source = _background(rng, assets, cfg)
    canvas, ids = compose(background, under + card_items + over + hands)
    regions = [READABLE_REGIONS[CLASS_NAMES[p.class_id]] for p, _, _ in kept]
    labels = measure_cards(ids, [q for _, _, q in kept], [s.fill for _, s, _ in kept], cfg.min_visible,
                           cfg.min_box_px, regions, cfg.min_card_px)

    # Photometric effects, drawn up front so no image stacks too many strong ones.
    effects = sample_effects(rng, cfg)
    effects = cap_effects(replace(effects, small=bool(not card_free and card_px < cfg.small_card_px)), rng, cfg)
    drop_blurred(labels, [q for _, _, q in kept], effects, cfg)
    canvas = degrade(canvas, rng, effects, cards=(ids >= 0).astype(np.uint8), card_px=card_px, cfg=cfg)
    image = (canvas * 255.0 + 0.5).astype(np.uint8)
    cards = [SceneCard(p.class_id, p.role, q, lab) for (p, _, q), lab in zip(kept, labels)]
    camera["hand_occluders"] = len(hands)
    camera["clutter"] = len(under) + len(over)
    camera["clutter_sources"] = dict(sorted(sources.items()))
    camera["background"] = bg_source
    camera["strong_effects"] = strong_effects(effects, cfg)
    camera["redrawn_effects"] = list(effects.redrawn)
    return Scene(image=image, layout=layout, hand=hand, cards=cards, camera=camera, effects=effects)
