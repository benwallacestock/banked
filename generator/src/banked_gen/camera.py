"""A pinhole camera over the table plane, reduced to a homography from mm to pixels."""

import numpy as np

from .config import Config


def _rx(deg: float) -> np.ndarray:
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def _rz(deg: float) -> np.ndarray:
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def look_at_homography(tilt: float, azimuth: float, roll: float, distance: float, focal: float = 500.0) -> np.ndarray:
    """Homography from table mm (origin at the look-at point) to image pixels around (0, 0).

    The table is z = 0 with z pointing into it; a camera with no tilt looks straight
    down from z = -distance. Tilt turns the camera about its own x axis, azimuth turns
    the table under it and roll turns the picture.
    """
    r = _rz(roll) @ _rx(tilt) @ _rz(azimuth)
    optical_axis = r[2, :]  # camera z axis, in table coordinates
    centre = -distance * optical_axis
    t = -r @ centre
    k = np.diag([focal, focal, 1.0])
    return k @ np.column_stack([r[:, 0], r[:, 1], t])


def project(h: np.ndarray, pts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Project Nx2 table points; returns Nx2 pixels and the N homogeneous depths."""
    p = np.column_stack([pts, np.ones(len(pts))]) @ h.T
    return p[:, :2] / p[:, 2:3], p[:, 2]


def sample_camera(rng: np.random.Generator, cfg: Config, hand_pts: np.ndarray) -> tuple[np.ndarray, dict]:
    """A random camera that frames the hand (Nx2 corner points, mm) in a cfg.width x cfg.height image."""
    # Tilt: mostly moderate, sometimes steep.
    tilt = float(cfg.tilt_deg[0] + (cfg.tilt_deg[1] - cfg.tilt_deg[0]) * rng.beta(1.6, 2.0))
    if rng.random() < cfg.any_angle_prob:
        azimuth = rng.uniform(0, 360)
    else:
        w = np.asarray(cfg.quarter_turn_weights, float)
        azimuth = 90 * int(rng.choice(4, p=w / w.sum())) + rng.normal(0, cfg.quarter_turn_jitter_deg)
    roll = float(rng.normal(0, cfg.roll_deg))
    distance = float(rng.uniform(*cfg.distance_mm))
    h0 = look_at_homography(tilt, float(azimuth), roll, distance)

    px, depth = project(h0, hand_pts)
    if np.any(depth <= 0):
        raise ValueError("hand behind the camera")
    lo, hi = px.min(axis=0), px.max(axis=0)
    size = hi - lo
    p = np.asarray(cfg.framing_weights, float)
    framing = str(rng.choice(cfg.framings, p=p / p.sum()))
    fill = rng.uniform(*{"guide": cfg.guide_fill, "loose": cfg.loose_fill, "partial": cfg.partial_fill}[framing])
    # Zoom (a focal change, like cropping a phone frame) so the hand fills `fill` of the frame.
    s = fill / max(size[0] / cfg.width, size[1] / cfg.height)
    span = size * s
    frame = np.array([cfg.width, cfg.height])
    slack = np.maximum(frame - span, 0) / 2
    if framing == "partial":
        # Push the hand towards an edge so some cards leave the frame.
        offset = rng.uniform(-0.5, 0.5, 2) * frame * rng.uniform(0.2, 0.8)
    elif framing == "guide":
        offset = np.clip(rng.normal(0, cfg.guide_offset, 2) * frame, -slack, slack)
    else:
        offset = rng.uniform(-1, 1, 2) * slack * 0.9
    target = frame / 2 + offset
    shift = target - (lo + hi) / 2 * s
    a = np.array([[s, 0, shift[0]], [0, s, shift[1]], [0, 0, 1]])
    info = {"tilt": round(tilt, 1), "azimuth": round(float(azimuth) % 360, 1), "roll": round(roll, 1),
            "distance_mm": round(distance, 0), "focal_px": round(500.0 * s, 1), "framing": framing}
    return a @ h0, info
