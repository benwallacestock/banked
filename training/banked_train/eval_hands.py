"""Score the detector on real photos by whole hands.

Usage: uv run banked-eval-hands MODEL PHOTOS [--conf 0.5]

MODEL is a checkpoint (.pth, run in PyTorch) or an export (.onnx, run in
onnxruntime). PHOTOS is a folder holding the photos and labels.csv (see
training/README.md). Each photo is read once, letterboxed to the model's
input, and the best detection of each card class scoring at least --conf is
kept. A hand is right only if that set of cards equals the label exactly.

Writes report.txt, results.csv and wrong/ (annotated copies of the wrong
photos) to --out, by default eval-<photos folder>/ beside the model.
"""

from __future__ import annotations

import argparse
import csv
import time
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES
from .detect import Detection, best_per_class, load_detector, read_image
from .hands import LAYOUTS, HandResult, format_summary, judge_hand, load_labels, summarise

SWEEP = (0.3, 0.4, 0.5, 0.6, 0.7)


def _names(cards) -> str:
    return " ".join(sorted(cards, key=CLASS_NAMES.index))


def annotate(img: np.ndarray, dets: dict[str, Detection], result: HandResult) -> np.ndarray:
    out = img.copy()
    s = max(1.0, max(img.shape[:2]) / 1000)
    thick = max(2, int(2 * s))
    for d in sorted(dets.values(), key=lambda d: d.score):
        if d.cls in result.expected:
            colour = (60, 180, 60)  # right
        elif d.cls in result.invented:
            colour = (40, 40, 230)  # invented
        else:
            colour = (160, 160, 160)  # not compared (card back)
        x1, y1, x2, y2 = (int(round(v)) for v in d.box)
        cv2.rectangle(out, (x1, y1), (x2, y2), colour, thick)
        text = f"{d.cls} {d.score:.2f}"
        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.6 * s, thick)
        cv2.rectangle(out, (x1, max(0, y1 - th - 8)), (x1 + tw + 6, max(th + 8, y1)), colour, -1)
        cv2.putText(out, text, (x1 + 3, max(th + 4, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.6 * s, (255, 255, 255), thick)

    lines = [
        f"{result.photo} ({result.layout})",
        f"missed: {_names(result.missed) or '-'}",
        f"invented: {_names(result.invented) or '-'}",
    ]
    banner_h = int(34 * s) * len(lines) + int(10 * s)
    banner = np.full((banner_h, out.shape[1], 3), 255, dtype=np.uint8)
    for i, line in enumerate(lines):
        colour = (40, 40, 230) if i == 1 and result.missed or i == 2 and result.invented else (30, 30, 30)
        cv2.putText(banner, line, (int(10 * s), int(34 * s) * (i + 1)), cv2.FONT_HERSHEY_SIMPLEX, 0.9 * s, colour, thick)
    return np.vstack([banner, out])


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("model", type=Path, help="best.pth or banked-nano.onnx")
    p.add_argument("photos", type=Path, help="folder of photos with labels.csv")
    p.add_argument("--labels", type=Path, help="labels file (default: PHOTOS/labels.csv)")
    p.add_argument("--conf", type=float, default=0.5, help="confidence threshold (default: %(default)s)")
    p.add_argument("--include-back", action="store_true", help="count card backs in the comparison")
    p.add_argument("--out", type=Path, help="output folder (default: eval-<photos>/ beside the model)")
    p.add_argument("--device", default="cpu", help="for .pth models: cpu or mps (default: %(default)s)")
    args = p.parse_args(argv)

    labels = load_labels(args.labels or args.photos / "labels.csv")
    missing = [lb.photo for lb in labels if not (args.photos / lb.photo).is_file()]
    if missing:
        raise SystemExit(f"photos listed in the labels but not in {args.photos}: {', '.join(missing)}")
    out = args.out or args.model.parent / f"eval-{args.photos.resolve().name}"
    wrong_dir = out / "wrong"
    wrong_dir.mkdir(parents=True, exist_ok=True)
    for old in wrong_dir.iterdir():
        old.unlink()

    detector = load_detector(args.model, args.device)
    low = min(min(SWEEP), args.conf)
    rows, results, candidates, times = [], [], [], []
    for lb in labels:
        img = read_image(args.photos / lb.photo)
        t = time.perf_counter()
        pred, r = detector(img)
        times.append(time.perf_counter() - t)
        all_dets = best_per_class(pred, r, low)
        candidates.append((lb, all_dets))
        dets = {c: d for c, d in all_dets.items() if d.score >= args.conf}
        result = judge_hand(lb, set(dets), args.include_back)
        results.append(result)
        if not result.right:
            cv2.imwrite(str(wrong_dir / (Path(lb.photo).stem + ".jpg")), annotate(img, dets, result))
        rows.append({
            "photo": lb.photo, "layout": lb.layout, "right": int(result.right), "score_right": int(result.score_right),
            "expected": _names(result.expected), "found": _names(result.found),
            "missed": _names(result.missed), "invented": _names(result.invented),
            "scores": " ".join(f"{c}:{d.score:.2f}" for c, d in sorted(all_dets.items(), key=lambda kv: CLASS_NAMES.index(kv[0]))),
        })

    summary = summarise(results)
    report = [
        f"model {args.model}, photos {args.photos} ({len(labels)} hands), threshold {args.conf}, "
        f"card back {'counted' if args.include_back else 'ignored'}",
        f"input {detector.size_hw[1]}x{detector.size_hw[0]}, {1000 * float(np.mean(times)):.0f} ms per photo",
        "",
        format_summary(summary),
        "",
        "Accuracy by threshold (exact hands)",
        f"  {'threshold':<10}" + "".join(f"{name:>12}" for name in LAYOUTS),
    ]
    for t in SWEEP:
        sweep = summarise([
            judge_hand(lb, {c for c, d in dets.items() if d.score >= t}, args.include_back) for lb, dets in candidates
        ])
        cells = "".join(
            f"{'n/a' if s.accuracy is None else f'{100 * s.accuracy:.1f}%':>12}" for s in (sweep.layouts[n] for n in LAYOUTS)
        )
        report.append(f"  {t:<10}{cells}")
    report += ["", f"annotated wrong photos: {wrong_dir} (green right, red invented, grey card back)"]
    text = "\n".join(report)
    print(text)
    (out / "report.txt").write_text(text + "\n")
    with (out / "results.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, list(rows[0]))
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
