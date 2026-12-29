"""Score the detector on photos that hold none of the cards: every detection is false.

Usage: uv run banked-eval-negatives MODEL PHOTOS [--conf 0.5]

MODEL is a checkpoint (.pth) or an export (.onnx). PHOTOS is a folder of images with
none of this game's cards in them, such as testset-negative/ (filled by the
generator's `banked-gen negatives`); its negatives.csv, if present, gives each photo's
source (coco, web, box). Each photo is read once and letterboxed, and the best
detection of each class is kept, the same rule as banked-eval-hands and the app.

Writes report.txt, results.csv and flagged/ (annotated copies of every photo with a
detection at --conf or above) to --out, by default eval-<photos folder>/ beside the
model.
"""

from __future__ import annotations

import argparse
import csv
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES
from .detect import Detection, best_per_class, load_detector, read_image

SWEEP = (0.3, 0.4, 0.5, 0.6, 0.7)
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
WORST = 15


@dataclass(frozen=True)
class NegativeResult:
    photo: str
    source: str
    scores: dict[str, float]  # best score per class, at the lowest threshold swept

    def found(self, conf: float) -> dict[str, float]:
        return {c: s for c, s in self.scores.items() if s >= conf}

    @property
    def worst(self) -> float:
        return max(self.scores.values(), default=0.0)


def source_of(photo: str, sources: dict[str, str]) -> str:
    """negatives.csv's source, else the file-name prefix the generator gives (coco_, web_, box_)."""
    if photo in sources:
        return sources[photo]
    prefix = photo.split("_", 1)[0]
    return prefix if prefix in ("coco", "web", "box") else "other"


def summarise(results: list[NegativeResult], conf: float) -> dict:
    """Counts at one threshold: photos flagged, detections, per class and per source."""
    per_class: Counter = Counter()
    per_source: dict[str, list[int]] = {}
    detections = 0
    flagged = 0
    for r in results:
        found = r.found(conf)
        detections += len(found)
        flagged += bool(found)
        per_class.update(found.keys())
        photos, hits = per_source.setdefault(r.source, [0, 0])
        per_source[r.source] = [photos + 1, hits + bool(found)]
    n = len(results)
    return {
        "photos": n,
        "flagged": flagged,
        "detections": detections,
        "per_photo": detections / n if n else 0.0,
        "per_class": dict(per_class.most_common()),
        "per_source": per_source,
    }


def format_report(results: list[NegativeResult], conf: float) -> list[str]:
    s = summarise(results, conf)
    lines = [
        f"At threshold {conf}: {s['flagged']} of {s['photos']} photos have a detection "
        f"({100 * s['flagged'] / max(s['photos'], 1):.1f}%), {s['detections']} detections, "
        f"{s['per_photo']:.3f} per photo",
        "",
        "By source (photos flagged / photos)",
    ]
    for src, (photos, hits) in sorted(s["per_source"].items()):
        lines.append(f"  {src:<8}{hits:>4} / {photos}")
    lines += ["", "By class (photos it was detected in)"]
    lines += [f"  {c:<14}{n:>4}" for c, n in s["per_class"].items()] or ["  none"]
    lines += ["", f"Worst {WORST} photos (highest score of any class)"]
    for r in sorted(results, key=lambda r: -r.worst)[:WORST]:
        if r.worst <= 0:
            break
        top = sorted(r.scores.items(), key=lambda kv: -kv[1])[:3]
        lines.append(f"  {r.worst:.2f}  {r.photo} ({r.source}): " + ", ".join(f"{c} {v:.2f}" for c, v in top))
    lines += ["", "By threshold", f"  {'threshold':<10}{'flagged':>10}{'per photo':>11}"]
    for t in SWEEP:
        st = summarise(results, t)
        lines.append(f"  {t:<10}{st['flagged']:>10}{st['per_photo']:>11.3f}")
    return lines


def annotate(img: np.ndarray, dets: dict[str, Detection], photo: str) -> np.ndarray:
    out = img.copy()
    s = max(1.0, max(img.shape[:2]) / 1000)
    thick = max(2, int(2 * s))
    for d in sorted(dets.values(), key=lambda d: d.score):
        x1, y1, x2, y2 = (int(round(v)) for v in d.box)
        cv2.rectangle(out, (x1, y1), (x2, y2), (40, 40, 230), thick)
        text = f"{d.cls} {d.score:.2f}"
        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.6 * s, thick)
        cv2.rectangle(out, (x1, max(0, y1 - th - 8)), (x1 + tw + 6, max(th + 8, y1)), (40, 40, 230), -1)
        cv2.putText(out, text, (x1 + 3, max(th + 4, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.6 * s, (255, 255, 255), thick)
    banner = np.full((int(44 * s), out.shape[1], 3), 255, dtype=np.uint8)
    cv2.putText(banner, photo, (int(10 * s), int(32 * s)), cv2.FONT_HERSHEY_SIMPLEX, 0.9 * s, (30, 30, 30), thick)
    return np.vstack([banner, out])


def read_sources(folder: Path) -> dict[str, str]:
    path = folder / "negatives.csv"
    if not path.is_file():
        return {}
    with path.open(newline="") as f:
        return {row["photo"]: row["source"] for row in csv.DictReader(f)}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("model", type=Path, help="best.pth or banked-nano.onnx")
    p.add_argument("photos", type=Path, help="folder of photos with none of the cards in them")
    p.add_argument("--conf", type=float, default=0.5, help="confidence threshold (default: %(default)s)")
    p.add_argument("--out", type=Path, help="output folder (default: eval-<photos>/ beside the model)")
    p.add_argument("--device", default="cpu", help="for .pth models: cpu or mps (default: %(default)s)")
    args = p.parse_args(argv)

    photos = sorted(q.name for q in args.photos.iterdir() if q.suffix.lower() in IMAGE_SUFFIXES)
    if not photos:
        raise SystemExit(f"no images in {args.photos}")
    sources = read_sources(args.photos)
    out = args.out or args.model.parent / f"eval-{args.photos.resolve().name}"
    flagged_dir = out / "flagged"
    flagged_dir.mkdir(parents=True, exist_ok=True)
    for old in flagged_dir.iterdir():
        old.unlink()

    detector = load_detector(args.model, args.device)
    low = min(min(SWEEP), args.conf)
    results, rows, times = [], [], []
    for photo in photos:
        img = read_image(args.photos / photo)
        t = time.perf_counter()
        pred, r = detector(img)
        times.append(time.perf_counter() - t)
        dets = best_per_class(pred, r, low)
        result = NegativeResult(photo, source_of(photo, sources), {c: d.score for c, d in dets.items()})
        results.append(result)
        found = {c: d for c, d in dets.items() if d.score >= args.conf}
        if found:
            cv2.imwrite(str(flagged_dir / (Path(photo).stem + ".jpg")), annotate(img, found, photo))
        rows.append({
            "photo": photo, "source": result.source, "detections": len(found), "worst": f"{result.worst:.3f}",
            "found": " ".join(sorted(found, key=CLASS_NAMES.index)),
            "scores": " ".join(f"{c}:{s:.2f}" for c, s in sorted(result.scores.items(), key=lambda kv: CLASS_NAMES.index(kv[0]))),
        })

    report = [
        f"model {args.model}, photos {args.photos} ({len(photos)} photos, none with cards), threshold {args.conf}",
        f"input {detector.size_hw[1]}x{detector.size_hw[0]}, {1000 * float(np.mean(times)):.0f} ms per photo",
        "",
        *format_report(results, args.conf),
        "",
        f"annotated photos with a detection: {flagged_dir}",
    ]
    text = "\n".join(report)
    print(text)
    (out / "report.txt").write_text(text + "\n")
    with (out / "results.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]))
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
