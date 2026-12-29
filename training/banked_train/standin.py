"""Stand-in dataset: crude drawn cards in the generator's output format.

This exists only to exercise the training, export and evaluation commands
before the real generator is ready. It writes:

    <out>/annotations/instances_train2017.json, <out>/train2017/*.jpg
    <out>/annotations/instances_val2017.json,   <out>/val2017/*.jpg
                                             (the layout generator/ writes)
    <out>/photos/labels.csv + larger images  (stand-in "real photos" for banked-eval-hands)

Usage: uv run banked-standin --out runs/standin
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES, NUMBER_CARDS, PLUS_CARDS
from .dataset import TRAINING_ROOT

CARD_W, CARD_H = 100, 150
FACE_CLASSES = [c for c in CLASS_NAMES if c != "back"]
LABEL_TEXT = {"x2": "x2", "freeze": "FRZ", "flip_three": "F3", "second_chance": "2nd"}


def card_face(name: str) -> np.ndarray:
    img = np.full((CARD_H, CARD_W, 3), 245, dtype=np.uint8)
    if name == "back":
        img[:] = (120, 40, 20)
        for i in range(-CARD_H, CARD_W, 12):
            cv2.line(img, (i, 0), (i + CARD_H, CARD_H), (200, 150, 60), 2)
        cv2.rectangle(img, (0, 0), (CARD_W - 1, CARD_H - 1), (40, 20, 10), 3)
        return img
    if name in NUMBER_CARDS:
        n = int(name[1:])
        colour = tuple(int(v) for v in cv2.cvtColor(np.uint8([[[n * 13, 200, 190]]]), cv2.COLOR_HSV2BGR)[0, 0])
        text = str(n)
    elif name in PLUS_CARDS:
        colour, text = (30, 140, 230), "+" + name[4:]
    else:
        colour, text = (60, 60, 200) if name == "x2" else (160, 60, 160), LABEL_TEXT[name]
    cv2.rectangle(img, (0, 0), (CARD_W - 1, CARD_H - 1), colour, 8)
    # Index in the top-left corner (stays visible when overlapped) and in the middle.
    cv2.putText(img, text, (10, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.9, colour, 3, cv2.LINE_AA)
    scale = 1.6 if len(text) <= 2 else 1.1
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_DUPLEX, scale, 3)
    cv2.putText(img, text, ((CARD_W - tw) // 2, (CARD_H + th) // 2 + 10), cv2.FONT_HERSHEY_DUPLEX, scale, colour, 3, cv2.LINE_AA)
    return img


FACES = {name: card_face(name) for name in CLASS_NAMES}


def background(rng: random.Random, w: int, h: int) -> np.ndarray:
    base = np.array([rng.randint(30, 200) for _ in range(3)], dtype=np.float32)
    img = np.tile(base, (h, w, 1))
    img += np.random.default_rng(rng.randint(0, 2**31)).normal(0, 12, (h, w, 3))
    for _ in range(rng.randint(0, 6)):  # clutter
        c = tuple(rng.randint(0, 255) for _ in range(3))
        p1 = (rng.randint(0, w), rng.randint(0, h))
        p2 = (p1[0] + rng.randint(-w // 3, w // 3), p1[1] + rng.randint(-h // 3, h // 3))
        cv2.rectangle(img, p1, p2, c, -1)
    return np.clip(img, 0, 255).astype(np.uint8)


def pick_hand(rng: random.Random) -> list[str]:
    numbers = rng.sample(sorted(NUMBER_CARDS), rng.randint(2, 7))
    others = rng.sample(FACE_CLASSES[13:], rng.choice([0, 0, 1, 1, 2, 3]))
    hand = numbers + others
    rng.shuffle(hand)
    return hand


def render(rng: random.Random, w: int, h: int, overlapped: bool, with_back: bool):
    """Draw one scene. Returns (image, [(class, x, y, bw, bh)], hand classes labelled)."""
    img = background(rng, w, h)
    owner = np.full((h, w), -1, dtype=np.int32)
    hand = pick_hand(rng)
    scale = rng.uniform(0.55, 0.85) * h / CARD_H * (0.75 if len(hand) > 6 else 1.0)
    cw = CARD_W * scale
    step = cw * (rng.uniform(0.35, 0.55) if overlapped else rng.uniform(1.05, 1.3))
    total = step * (len(hand) - 1) + cw
    x0 = rng.uniform(0, max(1, w - total)) if total < w else 0
    y0 = rng.uniform(0.05, 0.95) * (h - CARD_H * scale)
    tilt = rng.uniform(-8, 8)

    placed = []
    if with_back:
        placed.append(("back", rng.uniform(0, w - cw), rng.uniform(0, h - CARD_H * scale), rng.uniform(-30, 30)))
    for i, name in enumerate(hand):
        jitter = rng.uniform(-6, 6) if not overlapped else rng.uniform(-3, 3)
        placed.append((name, x0 + i * step, y0 + i * step * np.tan(np.radians(tilt)), tilt + jitter))

    full_area = []
    for idx, (name, x, y, angle) in enumerate(placed):
        m = cv2.getRotationMatrix2D((CARD_W / 2, CARD_H / 2), angle, scale)
        m[:, 2] += (x + CARD_W * scale / 2 - CARD_W / 2, y + CARD_H * scale / 2 - CARD_H / 2)
        face = cv2.warpAffine(FACES[name], m, (w, h))
        mask = cv2.warpAffine(np.full((CARD_H, CARD_W), 255, np.uint8), m, (w, h)) > 127
        img[mask] = face[mask]
        owner[mask] = idx
        full_area.append(mask.sum())

    boxes, labelled = [], set()
    for idx, (name, *_rest) in enumerate(placed):
        ys, xs = np.nonzero(owner == idx)
        if full_area[idx] == 0 or len(xs) < 0.25 * full_area[idx]:
            continue  # nearly hidden or off-frame: no label
        x1, y1, x2, y2 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
        boxes.append((name, int(x1), int(y1), int(x2 - x1), int(y2 - y1)))
        labelled.add(name)

    img = cv2.GaussianBlur(img, (3, 3), rng.uniform(0.1, 1.2))
    return img, boxes, labelled


def write_split(out: Path, split: str, n: int, w: int, h: int, rng: random.Random) -> None:
    folder = out / f"{split}2017"
    folder.mkdir(parents=True, exist_ok=True)
    (out / "annotations").mkdir(exist_ok=True)
    images, annotations = [], []
    for i in range(n):
        img, boxes, _ = render(rng, w, h, overlapped=rng.random() < 0.5, with_back=rng.random() < 0.3)
        name = f"{i:06d}.jpg"
        cv2.imwrite(str(folder / name), img, [cv2.IMWRITE_JPEG_QUALITY, 90])
        images.append({"id": i, "file_name": name, "width": w, "height": h})
        for cls, x, y, bw, bh in boxes:
            annotations.append({
                "id": len(annotations), "image_id": i, "category_id": CLASS_NAMES.index(cls),
                "bbox": [x, y, bw, bh], "area": bw * bh, "iscrowd": 0,
            })
    coco = {
        "images": images,
        "annotations": annotations,
        "categories": [{"id": i, "name": c} for i, c in enumerate(CLASS_NAMES)],
    }
    (out / "annotations" / f"instances_{split}2017.json").write_text(json.dumps(coco))
    print(f"{split}: {n} images, {len(annotations)} boxes -> {folder}")


def write_photos(out: Path, n: int, rng: random.Random) -> None:
    folder = out / "photos"
    folder.mkdir(parents=True, exist_ok=True)
    rows = ["photo,layout,cards"]
    for i in range(n):
        layout = "overlapped" if i % 2 else "spread"
        img, _, labelled = render(rng, 1600, 960, overlapped=layout == "overlapped", with_back=i % 3 == 0)
        name = f"photo_{i:03d}.jpg"
        cv2.imwrite(str(folder / name), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
        cards = " ".join(sorted(labelled - {"back"}, key=CLASS_NAMES.index))
        rows.append(f"{name},{layout},{cards}")
    (folder / "labels.csv").write_text("\n".join(rows) + "\n")
    print(f"photos: {n} -> {folder} (labels.csv)")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", type=Path, default=TRAINING_ROOT / "runs" / "standin")
    p.add_argument("--train", type=int, default=400, help="training images")
    p.add_argument("--val", type=int, default=80, help="validation images")
    p.add_argument("--photos", type=int, default=12, help="stand-in real photos with a labels.csv")
    p.add_argument("--size", default="640x384", help="image width x height")
    p.add_argument("--seed", type=int, default=0)
    args = p.parse_args(argv)

    w, h = (int(v) for v in args.size.lower().split("x"))
    rng = random.Random(args.seed)
    write_split(args.out, "train", args.train, w, h, rng)
    write_split(args.out, "val", args.val, w, h, rng)
    write_photos(args.out, args.photos, rng)


if __name__ == "__main__":
    main()
