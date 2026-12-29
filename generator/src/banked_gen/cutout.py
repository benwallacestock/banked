"""Turning raw card photos into generator assets: `banked-gen cutout`.

Input is a folder of phone photos with a `manifest.csv` (index, photo, kind, class), where
kind is `card` (one face-up card near the centre), `background` (no cards), `hand` (left
for the test set) or `skip`. For each card photo the card is segmented from the table,
its four corners are fitted, and it is warped to a flat upright portrait JPEG in
`assets/cards/<class>/`. One angled photo per class is held out as a real-photo test
instead. Background photos, and card-free crops of the table taken from the card photos,
go to `assets/backgrounds/`.

Segmentation: the table is the dominant colour of each photo. A robust Gaussian fitted
to the photo's Lab pixels gives every pixel a Mahalanobis distance from the table; the
cards (cream, orange, red, yellow or blue, with a foil border) all sit far from brown
wood. The connected region nearest the centre is the card. Its outline is fitted with
four straight lines, first on a downscaled photo and then again on a full-resolution
window around the card, and the corners are the lines' intersections.

Orientation: the warp fixes the card up to a quarter turn. In each class the photo whose
card is most square-on is the reference and is taken as shot upright; every other photo
is warped all four ways, and the way whose SIFT features land on the same spots of the
card as the reference's wins.

Anything that does not look like one clean card (no region, a region that is not a
quadrilateral, corners at the frame edge, an orientation too close to call) is an error
for that photo: nothing is written for it, it is listed, and the command exits non-zero.
"""

import csv
import shutil
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES

# Output card size: 512 tall (the loader's cap) at the physical 63 x 88 mm.
CARD_HEIGHT = 512
CARD_WIDTH = round(CARD_HEIGHT * 63 / 88)
CARD_JPEG_QUALITY = 92
BACKGROUND_MAX_SIDE = 1600
BACKGROUND_JPEG_QUALITY = 88

# Segmentation, on a photo shrunk to this long side.
DETECT_SIDE = 1000
# The refit window around the card is shrunk to this long side.
REFINE_SIDE = 1400
# Pixels this many standard deviations from the table colour are not table.
TABLE_DISTANCE = 5.0
# The card region must cover between these shares of the (shrunk) photo or window.
MIN_CARD_SHARE, MAX_CARD_SHARE = 0.01, 0.35
# Pull each fitted edge in by this share of the card's width, so no table shows.
EDGE_INSET = 0.004
# A crop is accepted only when its best orientation has this many feature matches with
# the reference, and this many times as many as the same crop turned half way round.
MIN_ORIENTATION_MATCHES = 40
MIN_ORIENTATION_MARGIN = 1.8

# Table crops for backgrounds: this many, each at least this share of the photo's short
# side, kept this far (in card widths) from the card.
TABLE_CROPS = 12
TABLE_CROP_MIN_SHARE = 0.35
TABLE_CROP_CLEARANCE = 0.25


class CutoutError(RuntimeError):
    pass


@dataclass
class Photo:
    index: int
    photo: str
    kind: str
    cls: str


@dataclass
class Card:
    photo: Photo
    quad: np.ndarray  # 4x2 corners in `image` pixels, clockwise from image top-left
    image: np.ndarray  # a window of the photo around the card (EXIF rotation applied)
    offset: np.ndarray  # (x, y, scale): photo pixels = image pixels / scale + (x, y)
    squareness: float  # 0 for a card seen square-on and axis-aligned
    crop: np.ndarray | None = None  # upright warp, once oriented
    margin: float = 0.0
    matches: int = 0
    turns: int = 0  # quarter turns from the image-upright warp


@dataclass
class Report:
    written: list[tuple[Photo, str]] = field(default_factory=list)
    held_out: list[Photo] = field(default_factory=list)
    errors: list[tuple[Photo, str]] = field(default_factory=list)
    backgrounds: list[str] = field(default_factory=list)


def read_manifest(raw_dir: Path) -> list[Photo]:
    path = raw_dir / "manifest.csv"
    photos = []
    problems = []
    with path.open(newline="") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            kind = row["kind"].strip()
            cls = (row.get("class") or "").strip()
            p = Photo(int(row["index"]), row["photo"].strip(), kind, cls)
            if kind not in {"card", "background", "hand", "skip"}:
                problems.append(f"line {line}: unknown kind {kind!r}")
            elif kind == "card" and cls not in CLASS_NAMES:
                problems.append(f"line {line}: unknown class {cls!r}")
            elif not (raw_dir / p.photo).is_file():
                problems.append(f"line {line}: no file {p.photo}")
            photos.append(p)
    if problems:
        raise CutoutError(f"{path}:\n  " + "\n  ".join(problems))
    return photos


def read_photo(path: Path) -> np.ndarray:
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)  # applies EXIF rotation
    if img is None:
        raise CutoutError(f"could not read {path}")
    return img


def _shrink(img: np.ndarray, long_side: int) -> tuple[np.ndarray, float]:
    scale = min(1.0, long_side / max(img.shape[:2]))
    if scale < 1:
        img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return img, scale


def table_distance(img: np.ndarray, sample: np.ndarray | None = None) -> np.ndarray:
    """Per-pixel Mahalanobis distance in Lab from the dominant (table) colour of the
    photo, or of the pixels where `sample` is set."""
    lab = cv2.cvtColor(cv2.medianBlur(img, 5), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float64)
    inliers = np.ones(len(lab), bool) if sample is None else sample.ravel() > 0
    for _ in range(4):
        mu = lab[inliers].mean(0)
        inv = np.linalg.inv(np.cov(lab[inliers].T) + np.eye(3))
        diff = lab - mu
        d = np.sqrt(np.einsum("ij,jk,ik->i", diff, inv, diff))
        inliers = (d < 2.5) if sample is None else (d < 2.5) & (sample.ravel() > 0)
    return d.reshape(img.shape[:2]).astype(np.float32)


def _card_region(img: np.ndarray, centre=None, sample: np.ndarray | None = None,
                 limit: np.ndarray | None = None) -> np.ndarray:
    """Filled mask of the non-table region nearest the centre (or `centre`), as uint8.
    `sample` marks the pixels to learn the table colour from (default: all); outside
    `limit`, when given, nothing counts as card."""
    h, w = img.shape[:2]
    mask = (table_distance(img, sample) > TABLE_DISTANCE).astype(np.uint8)
    if limit is not None:
        mask &= limit
    k = max(3, round(max(h, w) / 250)) | 1
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3 * k, 3 * k), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cx, cy = centre if centre is not None else (w / 2, h / 2)
    best, best_score = None, None
    for c in contours:
        area = cv2.contourArea(c)
        if area < MIN_CARD_SHARE * h * w or area > MAX_CARD_SHARE * h * w:
            continue
        # Distance from the centre to the region (0 when inside), in short sides.
        dist = max(0.0, -cv2.pointPolygonTest(c, (cx, cy), True)) / min(h, w)
        if dist > 0.25:
            continue
        score = dist - 0.1 * area / (h * w)
        if best_score is None or score < best_score:
            best, best_score = c, score
    if best is None:
        raise CutoutError("no card-sized region near the centre")
    filled = np.zeros_like(mask)
    cv2.drawContours(filled, [best], -1, 1, thickness=cv2.FILLED)
    return filled


def _order_clockwise(pts: np.ndarray) -> np.ndarray:
    """Clockwise (in image coordinates) starting from the corner nearest the top left."""
    c = pts.mean(0)
    ang = np.arctan2(pts[:, 1] - c[1], pts[:, 0] - c[0])
    pts = pts[np.argsort(ang)]
    start = int(np.argmin(pts.sum(1)))
    return np.roll(pts, -start, axis=0)


def _intersect(l1, l2) -> np.ndarray:
    (vx1, vy1, x1, y1), (vx2, vy2, x2, y2) = l1, l2
    a = np.array([[vx1, -vx2], [vy1, -vy2]])
    t = np.linalg.solve(a, np.array([x2 - x1, y2 - y1]))
    return np.array([x1 + t[0] * vx1, y1 + t[0] * vy1])


def _fit_quad(mask: np.ndarray) -> np.ndarray:
    """Four corners of a filled card mask: straight-line fits to each side of its outline."""
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    hull = cv2.convexHull(max(contours, key=cv2.contourArea))
    # Foil patches along a card's edge can read as table and notch the region; the card
    # is convex, so its hull is the outline to fit. Too much missing means it is not one card.
    hull_mask = np.zeros_like(mask)
    cv2.fillConvexPoly(hull_mask, hull, 1)
    solidity = mask.sum() / max(hull_mask.sum(), 1)
    if solidity < 0.8:
        raise CutoutError(f"card region is only {solidity:.0%} solid")
    contours, _ = cv2.findContours(hull_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    outline = contours[0]
    peri = cv2.arcLength(hull, True)
    approx = None
    for eps in np.linspace(0.01, 0.1, 46):
        a = cv2.approxPolyDP(hull, eps * peri, True)
        if len(a) == 4:
            approx = a.reshape(4, 2).astype(np.float64)
            break
        if len(a) < 4:
            break
    if approx is None:
        raise CutoutError("card outline is not a quadrilateral")
    corners = _order_clockwise(approx)
    pts = outline.reshape(-1, 2).astype(np.float64)
    lines = []
    for i in range(4):
        p, q = corners[i], corners[(i + 1) % 4]
        seg = q - p
        length = np.linalg.norm(seg)
        u = seg / length
        n = np.array([-u[1], u[0]])
        t = (pts - p) @ u
        off = (pts - p) @ n
        # The middle of the side only: rounded corners bend away from the line.
        near = (t > 0.12 * length) & (t < 0.88 * length) & (np.abs(off) < 0.04 * length)
        if near.sum() < 20:
            raise CutoutError("too few outline points along a card side")
        side = pts[near].astype(np.float32)
        line = cv2.fitLine(side, cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        resid = np.abs((side - line[2:]) @ np.array([-line[1], line[0]]))
        if np.percentile(resid, 90) > 0.02 * length:
            raise CutoutError("a card side is not straight (something touches the card?)")
        lines.append(line)
    quad = np.array([_intersect(lines[i - 1], lines[i]) for i in range(4)])
    # Every side line was fitted from p_i to p_{i+1}; intersections of consecutive lines
    # give the corners in the same clockwise order.
    quad = _order_clockwise(quad)
    # The fitted corners must account for the region: a card fills its quad except for
    # its rounded corners.
    quad_area = cv2.contourArea(quad.astype(np.float32))
    fill = hull_mask.sum() / max(quad_area, 1)
    if not 0.95 < fill < 1.02:
        raise CutoutError(f"card region fills {fill:.0%} of its fitted corners")
    return quad


def _angles(quad: np.ndarray) -> np.ndarray:
    out = []
    for i in range(4):
        a, b = quad[i - 1] - quad[i], quad[(i + 1) % 4] - quad[i]
        out.append(np.degrees(np.arccos(np.clip(a @ b / np.linalg.norm(a) / np.linalg.norm(b), -1, 1))))
    return np.array(out)


def find_card(img: np.ndarray) -> np.ndarray:
    """Corners of the card nearest the photo's centre, in full-resolution pixels."""
    small, s = _shrink(img, DETECT_SIDE)
    quad = _fit_quad(_card_region(small)) / s
    # Refit on a full-resolution window around the card.
    h, w = img.shape[:2]
    side = np.linalg.norm(quad[1] - quad[0]) + np.linalg.norm(quad[2] - quad[1])
    pad = 0.25 * side
    x0, y0 = np.maximum(quad.min(0) - pad, 0).astype(int)
    x1, y1 = np.minimum(quad.max(0) + pad, [w, h]).astype(int)
    window, ws = _shrink(img[y0:y1, x0:x1], REFINE_SIDE)
    local = (quad - [x0, y0]) * ws
    # Learn the table colour away from the card: it can fill much of the window.
    # Only refit within the coarse outline grown a little, so that a bright patch of
    # table or another object touching the card cannot join it.
    c = local.mean(0)
    sample = np.ones(window.shape[:2], np.uint8)
    cv2.fillConvexPoly(sample, (c + (local - c) * 1.15).astype(np.int32), 0)
    limit = np.zeros(window.shape[:2], np.uint8)
    cv2.fillConvexPoly(limit, (c + (local - c) * 1.06).astype(np.int32), 1)
    quad = _fit_quad(_card_region(window, tuple(c), sample, limit)) / ws + [x0, y0]
    margin = 0.01 * min(h, w)
    if (quad.min(0) < margin).any() or (quad[:, 0] > w - margin).any() or (quad[:, 1] > h - margin).any():
        raise CutoutError("card touches the frame edge")
    angles = _angles(quad)
    if (np.abs(angles - 90) > 40).any():
        raise CutoutError(f"implausible corner angles {np.round(angles).astype(int).tolist()}")
    # Pull every side in a little, towards the centre.
    c = quad.mean(0)
    width = min(np.linalg.norm(quad[i] - quad[(i + 1) % 4]) for i in range(4))
    for i in range(4):
        v = quad[i] - c
        quad[i] = quad[i] - v / np.linalg.norm(v) * EDGE_INSET * width * np.sqrt(2)
    return quad


def squareness(quad: np.ndarray) -> float:
    """How far a quad is from a square-on, axis-aligned portrait card (0 is perfect)."""
    angles = np.abs(_angles(quad) - 90).max()
    tl, tr, br, bl = quad
    tilt = np.degrees(abs(np.arctan2(tr[1] - tl[1], tr[0] - tl[0])))
    tilt = min(tilt, abs(90 - tilt))
    widths = np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)
    heights = np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)
    aspect_err = abs(heights / widths - CARD_HEIGHT / CARD_WIDTH) * 50
    return float(angles + tilt + aspect_err)


def warp(img: np.ndarray, quad: np.ndarray, turns: int = 0) -> np.ndarray:
    """Warp the quad to a portrait card; `turns` rotates which corner becomes top-left."""
    src = np.roll(quad, -turns, axis=0).astype(np.float32)
    dst = np.array([[0, 0], [CARD_WIDTH, 0], [CARD_WIDTH, CARD_HEIGHT], [0, CARD_HEIGHT]], np.float32)
    m = cv2.getPerspectiveTransform(src, dst)
    return cv2.warpPerspective(img, m, (CARD_WIDTH, CARD_HEIGHT), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)


_SIFT = None


def _features(crop: np.ndarray):
    global _SIFT
    if _SIFT is None:
        _SIFT = cv2.SIFT_create(nfeatures=1500)
    gray = cv2.createCLAHE(2.0, (8, 8)).apply(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY))
    return _SIFT.detectAndCompute(gray, None)


def _agreement(reference, crop: np.ndarray) -> int:
    """SIFT matches between two warped crops that land on the same spot of the card."""
    ref_kp, ref_desc = reference
    kp, desc = _features(crop)
    if desc is None or ref_desc is None:
        return 0
    count = 0
    for m in cv2.BFMatcher().knnMatch(desc, ref_desc, k=2):
        if len(m) < 2 or m[0].distance > 0.8 * m[1].distance:
            continue
        if np.hypot(*np.subtract(kp[m[0].queryIdx].pt, ref_kp[m[0].trainIdx].pt)) < 0.04 * CARD_HEIGHT:
            count += 1
    return count


def orient(card: Card, reference) -> None:
    """Pick the quarter turn whose warp agrees best with the reference's features."""
    scores = [_agreement(reference, warp(card.image, card.quad, t)) for t in range(4)]
    card.turns = int(np.argmax(scores))
    # The doubt a warp leaves is a half turn; quarter turns squash the card and lose.
    card.matches = scores[card.turns]
    card.margin = card.matches / max(scores[(card.turns + 2) % 4], 1)
    card.crop = warp(card.image, card.quad, card.turns)


def _table_crops(raw_dir: Path, cards: list[Card], count: int) -> list[tuple[Photo, np.ndarray]]:
    """Card-free crops of the table, from photos spread across the run."""
    if not cards:
        return []
    # Photos where the card is small leave the most table; of those, ones spread through
    # the session, for varied light.
    far = sorted(cards, key=lambda c: cv2.contourArea((c.quad / c.offset[2]).astype(np.float32)))
    far = sorted(far[: max(count, len(far) // 2)], key=lambda c: c.photo.index)
    step = len(far) / count
    spread = [far[int(i * step)] for i in range(min(count, len(far)))]
    out = []
    # Photos with no clear stretch of table are passed over for the next ones.
    for card in spread + [c for c in far if c not in spread]:
        if len(out) == count:
            break
        img = read_photo(raw_dir / card.photo.photo)
        small, s = _shrink(img, DETECT_SIDE)
        h, w = small.shape[:2]
        # Obstacles: the card, and any sizeable non-table region (the game box, card
        # piles, the floor or wall past the table's edge). Knots and grain stay.
        other = (table_distance(small) > TABLE_DISTANCE).astype(np.uint8)
        other = cv2.morphologyEx(other, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
        n, labels, stats, _ = cv2.connectedComponentsWithStats(other)
        big = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] > 0.002 * h * w]
        table = np.where(np.isin(labels, big), 0, 1).astype(np.uint8)
        x, y, ws = card.offset
        quad = (card.quad / ws + [x, y]) * s
        width = min(np.linalg.norm(quad[i] - quad[(i + 1) % 4]) for i in range(4))
        cv2.fillConvexPoly(table, quad.astype(np.int32), 0)
        dist = cv2.distanceTransform(table, cv2.DIST_L2, 5)
        clear = (dist > TABLE_CROP_CLEARANCE * width).astype(np.uint8)
        # The largest 4:3 rectangle (either way round) of clear table, by brute force on a grid.
        integral = cv2.integral(1 - clear)
        best = None
        for aspect in (4 / 3, 3 / 4):
            for size in np.linspace(min(h, w), TABLE_CROP_MIN_SHARE * min(h, w), 12):
                cw, ch = (size * aspect, size) if aspect > 1 else (size, size / aspect)
                cw, ch = int(cw), int(ch)
                if cw > w or ch > h:
                    continue
                bad = (integral[ch:, cw:] - integral[:-ch, cw:] - integral[ch:, :-cw] + integral[:-ch, :-cw])
                ys, xs = np.nonzero(bad == 0)
                if len(xs):
                    # Prefer the window nearest the photo's centre among the clear ones.
                    k = int(np.argmin((xs + cw / 2 - w / 2) ** 2 + (ys + ch / 2 - h / 2) ** 2))
                    if best is None or cw * ch > best[2] * best[3]:
                        best = (xs[k], ys[k], cw, ch)
                    break
        if best is None:
            continue
        x, y, cw, ch = (np.array(best) / s).astype(int)
        crop, _ = _shrink(img[y : y + ch, x : x + cw], BACKGROUND_MAX_SIDE)
        out.append((card.photo, crop))
    return out


def read_holdout(path: Path) -> dict[str, str]:
    if not path.is_file():
        return {}
    with path.open(newline="") as f:
        return {row["class"]: row["photo"] for row in csv.DictReader(f)}


def write_holdout(path: Path, holdout: dict[str, str]) -> None:
    with path.open("w", newline="") as f:
        out = csv.writer(f)
        out.writerow(["class", "photo"])
        for name in CLASS_NAMES:
            if name in holdout:
                out.writerow([name, holdout[name]])


def _card(photo: Photo, img: np.ndarray, quad: np.ndarray) -> Card:
    """Keep only a window around the card, at no more than twice the output resolution."""
    h, w = img.shape[:2]
    x0, y0 = np.maximum(quad.min(0) - 20, 0).astype(int)
    x1, y1 = np.minimum(quad.max(0) + 20, [w, h]).astype(int)
    longest = max(np.linalg.norm(quad[i] - quad[(i + 1) % 4]) for i in range(4))
    window, s = _shrink(img[y0:y1, x0:x1], int(max(x1 - x0, y1 - y0) * 2 * CARD_HEIGHT / longest))
    local = (quad - [x0, y0]) * s
    return Card(photo, local, window.copy(), np.array([x0, y0, s]), squareness(quad))


def run_cutout(
    raw_dir: Path,
    assets_dir: Path,
    holdout_file: Path,
    testset_single: Path,
    sheet: Path | None = None,
    log=print,
) -> Report:
    photos = read_manifest(raw_dir)
    report = Report()
    by_class: dict[str, list[Card]] = {}
    for p in photos:
        if p.kind != "card":
            continue
        img = read_photo(raw_dir / p.photo)
        try:
            quad = find_card(img)
        except CutoutError as e:
            report.errors.append((p, str(e)))
            log(f"  {p.photo} ({p.cls}): FAILED, {e}")
            continue
        by_class.setdefault(p.cls, []).append(_card(p, img, quad))
        log(f"  {p.photo} ({p.cls}): card found")

    # Hold-out choice: kept from the holdout file; for a class not in it, the photo whose
    # card is seen at the steepest angle (never the reference).
    holdout = read_holdout(holdout_file)
    for name, cards in by_class.items():
        cards.sort(key=lambda c: c.squareness)
        if name not in holdout and len(cards) > 1:
            holdout[name] = cards[-1].photo.photo
    write_holdout(holdout_file, holdout)

    for name in CLASS_NAMES:
        cards = by_class.get(name, [])
        if not cards:
            continue
        ref = cards[0]
        # Image-upright warp: the corner nearest the photo's top left becomes the card's.
        ref.turns, ref.margin, ref.matches = 0, np.inf, 0
        ref.crop = warp(ref.image, ref.quad)
        ref_features = _features(ref.crop)
        folder = assets_dir / "cards" / name
        if folder.is_dir():
            for old in folder.iterdir():
                if old.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}:
                    old.unlink()
        folder.mkdir(parents=True, exist_ok=True)
        for card in cards:
            if card is not ref:
                orient(card, ref_features)
            if card.photo.photo == holdout.get(name):
                report.held_out.append(card.photo)
                continue
            if card is not ref and (card.matches < MIN_ORIENTATION_MATCHES or card.margin < MIN_ORIENTATION_MARGIN):
                msg = f"orientation unclear ({card.matches} matches, {card.margin:.1f}x the half turn)"
                report.errors.append((card.photo, msg))
                log(f"  {card.photo.photo} ({name}): FAILED, {msg}")
                continue
            out = folder / f"{Path(card.photo.photo).stem}.jpg"
            cv2.imwrite(str(out), card.crop, [cv2.IMWRITE_JPEG_QUALITY, CARD_JPEG_QUALITY])
            report.written.append((card.photo, str(out.relative_to(assets_dir))))
        log(f"  {name}: {sum(1 for p, _ in report.written if p.cls == name)} cut-outs, "
            f"reference {ref.photo.photo}")

    # Held-out originals, as a spread hand of that one card each.
    testset_single.mkdir(parents=True, exist_ok=True)
    # Photos held out by an earlier run, but not this one, go; anything else stays.
    held = {p.photo for p in report.held_out}
    for p in photos:
        if p.photo not in held and (testset_single / p.photo).is_file():
            (testset_single / p.photo).unlink()
    with (testset_single / "labels.csv").open("w", newline="") as f:
        out = csv.writer(f)
        out.writerow(["photo", "layout", "cards"])
        for p in sorted(report.held_out, key=lambda p: CLASS_NAMES.index(p.cls)):
            shutil.copy2(raw_dir / p.photo, testset_single / p.photo)
            out.writerow([p.photo, "spread", p.cls])

    # Backgrounds: the background photos, then table crops from the kept card photos.
    bg_dir = assets_dir / "backgrounds"
    bg_dir.mkdir(parents=True, exist_ok=True)
    for old in bg_dir.iterdir():
        if old.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}:
            old.unlink()
    for p in photos:
        if p.kind == "background":
            img, _ = _shrink(read_photo(raw_dir / p.photo), BACKGROUND_MAX_SIDE)
            out = bg_dir / f"{Path(p.photo).stem}.jpg"
            cv2.imwrite(str(out), img, [cv2.IMWRITE_JPEG_QUALITY, BACKGROUND_JPEG_QUALITY])
            report.backgrounds.append(out.name)
    kept = [c for name in CLASS_NAMES for c in by_class.get(name, []) if c.photo.photo != holdout.get(name)]
    kept.sort(key=lambda c: c.photo.index)
    for photo, crop in _table_crops(raw_dir, kept, TABLE_CROPS):
        out = bg_dir / f"table_{Path(photo.photo).stem}.jpg"
        cv2.imwrite(str(out), crop, [cv2.IMWRITE_JPEG_QUALITY, BACKGROUND_JPEG_QUALITY])
        report.backgrounds.append(out.name)

    write_sources(assets_dir / "cards" / "sources.csv", photos, report)
    if sheet is not None:
        contact_sheet(by_class, holdout, report, sheet)
    return report


def write_sources(path: Path, photos: list[Photo], report: Report) -> None:
    """One row per card photo: what became of it, so a run can be checked against the last."""
    written = {p.photo: f for p, f in report.written}
    errors = {p.photo: e for p, e in report.errors}
    held = {p.photo for p in report.held_out}
    with path.open("w", newline="") as f:
        out = csv.writer(f)
        out.writerow(["photo", "class", "result", "detail"])
        for p in photos:
            if p.kind not in {"card", "skip"}:
                continue
            if p.kind == "skip":
                out.writerow([p.photo, p.cls, "skipped", ""])
            elif p.photo in written:
                out.writerow([p.photo, p.cls, "cut-out", written[p.photo]])
            elif p.photo in held:
                out.writerow([p.photo, p.cls, "held out", "training/testset-single/"])
            else:
                out.writerow([p.photo, p.cls, "failed", errors.get(p.photo, "")])


def contact_sheet(by_class: dict[str, list[Card]], holdout: dict[str, str], report: Report, path: Path) -> None:
    """Every crop, a row per class, labelled with its photo; held-out and failed ones marked."""
    failed = {p.photo for p, _ in report.errors}
    tw, th = CARD_WIDTH // 2, CARD_HEIGHT // 2
    label_w = 200
    cols = max((len(v) for v in by_class.values()), default=1)
    rows = []
    for name in CLASS_NAMES:
        cards = by_class.get(name)
        if not cards:
            continue
        row = np.full((th + 40, label_w + cols * (tw + 6), 3), 255, np.uint8)
        cv2.putText(row, name, (6, th // 2), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 2)
        for i, card in enumerate(cards):
            x = label_w + i * (tw + 6)
            crop = card.crop if card.crop is not None else warp(card.image, card.quad)
            row[:th, x : x + tw] = cv2.resize(crop, (tw, th), interpolation=cv2.INTER_AREA)
            status, colour = f"{card.matches} matches, {card.margin:.0f}x", (0, 0, 0)
            if i == 0:
                status = "reference"
            if card.photo.photo == holdout.get(name):
                status, colour = "HELD OUT", (200, 100, 0)
            elif card.photo.photo in failed:
                status, colour = "FAILED", (0, 0, 220)
            cv2.putText(row, Path(card.photo.photo).stem, (x, th + 16), cv2.FONT_HERSHEY_SIMPLEX, 0.4, colour, 1)
            cv2.putText(row, status, (x, th + 33), cv2.FONT_HERSHEY_SIMPLEX, 0.4, colour, 1)
        rows.append(row)
    path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(path), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 90])
