"""banked-bench-frames: the fixed frames the phone build's benchmark reads.

The phone build's Run benchmark (app/src/scan/benchmark.ts) times every model
at 1, 2 and 4 threads on the same frames, fetched from the phone server
(app/scripts/benchmark-server.mjs), so runs on different days and phones
compare. This writes that folder from the labelled test sets:

- 24 frames, chosen evenly from each set in turn (8 of testset-game-1218, 4 of
  testset-game-1219, 6 of the evening's testset-lowlight-1219 frames, 6 of
  testset-captures/turned), all region frames in the model's orientation.
- Each frame at every input size the models take (640x384, 576x352), as the
  laptop's letterbox scales it (cv2 INTER_LINEAR) and turned a quarter turn
  anticlockwise to the portrait region the phone reads: the worker turns it
  back, so the model sees exactly the pixels banked-eval-hands gives it. PNG,
  so the browser decodes the same pixels.
- manifest.json: each frame's expected hand (labels.csv, card backs left
  out), its files, and the laptop's own reads of it with each model
  (onnxruntime on the CPU, the best box of each class from 0.05, boxes in
  the landscape frame's model pixels), so a phone's reads can be checked
  against the laptop's (app/scripts/benchmark-table.mjs).

The folder is data (photos of home): it stays under data/, gitignored, and
never goes into the build. The phone server serves it from
BANKED_BENCHMARK_FRAMES (default: data/benchmark-frames/), read afresh on
every request.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

from .classes import BACK, CLASS_NAMES
from .detect import OnnxDetector, best_per_class, read_image
from .hands import load_labels

ROOT = Path(__file__).resolve().parents[2]
FLOOR = 0.05
PAD = 114

# (folder under the test sets, frames to take, a short prefix for the names).
# The low-light set holds game-1219's frames too; frames of an earlier set
# are passed over, so its share comes from the evening.
SETS = (
    ("testset-game-1218", 8, "g1218"),
    ("testset-game-1219", 4, "g1219"),
    ("testset-lowlight-1219", 6, "low1219"),
    ("testset-captures/turned", 6, "cap1214"),
)


def default_models() -> dict[str, Path]:
    phone_models = Path(os.environ.get("BANKED_PHONE_MODELS", ROOT / "data" / "phone-models"))
    return {
        "big": ROOT / "app" / "public" / "models" / "banked-nano.onnx",
        "small": ROOT / "app" / "public" / "models" / "banked-small.onnx",
        "tiny-v1-576": phone_models / "tiny-v1-576" / "banked-nano.onnx",
    }


def evenly(items: list, count: int) -> list:
    """count items spread evenly over the list, first and last included."""
    if count >= len(items):
        return list(items)
    if count == 1:
        return [items[0]]
    return [items[round(i * (len(items) - 1) / (count - 1))] for i in range(count)]


def choose(testsets: Path, sets=SETS) -> list[dict]:
    """The frames, in a fixed order: the same folder gives the same choice."""
    chosen: list[dict] = []
    seen: set[str] = set()
    for folder, count, prefix in sets:
        labels = load_labels(testsets / folder / "labels.csv")
        fresh = sorted((lb for lb in labels if lb.photo not in seen), key=lambda lb: lb.photo)
        seen |= {lb.photo for lb in labels}
        for lb in evenly(fresh, count):
            chosen.append({
                "name": f"{prefix}_{Path(lb.photo).stem}",
                "set": folder,
                "source": lb.photo,
                "layout": lb.layout,
                "expected": sorted(lb.cards - {BACK}, key=CLASS_NAMES.index),
            })
    return chosen


def fit(img: np.ndarray, size_wh: tuple[int, int]) -> np.ndarray | None:
    """The frame scaled as detect.letterbox scales it, without the padding;
    None when the scaled frame fills neither side (it would be scaled again)."""
    w, h = size_wh
    r = min(h / img.shape[0], w / img.shape[1])
    nh, nw = int(img.shape[0] * r), int(img.shape[1] * r)
    if nh != h and nw != w:
        return None
    return cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)


def model_input(scaled: np.ndarray, size_wh: tuple[int, int]) -> np.ndarray:
    """The scaled frame at the top left of the model's input, grey beyond, as
    the app's letterboxTensor copies a frame already at the input's scale."""
    w, h = size_wh
    canvas = np.full((h, w, 3), PAD, dtype=np.uint8)
    canvas[: scaled.shape[0], : scaled.shape[1]] = scaled
    return np.ascontiguousarray(canvas.transpose(2, 0, 1)[None], dtype=np.float32)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--testsets", type=Path, default=ROOT / "training", help="folder holding the test sets (default: %(default)s)")
    p.add_argument(
        "--model", action="append", default=[], metavar="ID=PATH",
        help="a model the phone runs, by the app's id (default: big, small and tiny-v1-576 from app/public/models and data/phone-models)",
    )
    default_out = Path(os.environ.get("BANKED_BENCHMARK_FRAMES", ROOT / "data" / "benchmark-frames"))
    p.add_argument("--out", type=Path, default=default_out, help="folder to write, replaced whole (default: %(default)s)")
    args = p.parse_args(argv)

    models = default_models()
    for item in args.model:
        mid, _, path = item.partition("=")
        if not path:
            raise SystemExit(f"--model wants ID=PATH, got {item!r}")
        models[mid] = Path(path)
    detectors: dict[str, tuple[OnnxDetector, Path]] = {}
    for mid, path in models.items():
        if path.is_file():
            detectors[mid] = (OnnxDetector(path), path)
        else:
            print(f"{mid}: no model at {path}; its laptop reads are left out")
    if not detectors:
        raise SystemExit("no model found: nothing to size the frames for")
    sizes = sorted({(d.size_hw[1], d.size_hw[0]) for d, _ in detectors.values()}, reverse=True)

    frames = choose(args.testsets)
    if args.out.exists():
        shutil.rmtree(args.out)
    laptop = {
        mid: {
            "file": str(path),
            "sha256": sha256(path),
            "inputW": d.size_hw[1],
            "inputH": d.size_hw[0],
            "threshold": 0.5,
            "reads": {},
        }
        for mid, (d, path) in detectors.items()
    }
    kept = []
    for frame in frames:
        img = read_image(args.testsets / frame["set"] / frame["source"])
        scaled = {size: fit(img, size) for size in sizes}
        if any(s is None for s in scaled.values()):
            print(f"{frame['name']}: {img.shape[1]}x{img.shape[0]} does not fill a model input; left out")
            continue
        frame["files"] = {}
        for (w, h), s in scaled.items():
            rel = f"{w}x{h}/{frame['name']}.png"
            (args.out / rel).parent.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(args.out / rel), cv2.rotate(s, cv2.ROTATE_90_COUNTERCLOCKWISE))
            frame["files"][f"{w}x{h}"] = rel
        for mid, (d, _) in detectors.items():
            size = (d.size_hw[1], d.size_hw[0])
            dets = best_per_class(d.raw(model_input(scaled[size], size))[0], 1.0, FLOOR)
            laptop[mid]["reads"][frame["name"]] = [
                {"cls": c, "score": round(det.score, 4), "box": [round(float(v), 1) for v in det.box]}
                for c, det in sorted(dets.items(), key=lambda kv: CLASS_NAMES.index(kv[0]))
            ]
        kept.append(frame)

    manifest = {
        "kind": "banked-benchmark-frames",
        "version": 1,
        "builtAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "testsets": str(args.testsets),
        "sizes": [f"{w}x{h}" for w, h in sizes],
        "frames": kept,
        "laptop": laptop,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    for mid, entry in laptop.items():
        right = sum(
            {r["cls"] for r in entry["reads"][f["name"]] if r["score"] >= entry["threshold"]} - {BACK} == set(f["expected"])
            for f in kept
        )
        print(f"{mid}: {right}/{len(kept)} hands right on the laptop")
    print(f"{len(kept)} frames at {', '.join(manifest['sizes'])} in {args.out}")


if __name__ == "__main__":
    main()
