"""A contact sheet of generated images with their label boxes drawn on, for checking by eye.

It reads the written dataset (the COCO file and scenes.jsonl), not the generator's
memory, so it shows exactly what training will see. Coloured boxes are labels; thin
grey outlines are cards that were placed but left unlabelled as too hidden.
"""

import json
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES
from .dataset import SPLIT_DIRS, annotation_file


def class_colour(class_id: int) -> tuple[int, int, int]:
    hue = int(class_id * 180 / len(CLASS_NAMES) * 7) % 180
    b, g, r = cv2.cvtColor(np.uint8([[[hue, 230, 255]]]), cv2.COLOR_HSV2BGR)[0, 0]
    return int(b), int(g), int(r)


def _label(img, text, x, y, colour):
    font, scale = cv2.FONT_HERSHEY_SIMPLEX, 0.4
    (tw, th), _ = cv2.getTextSize(text, font, scale, 1)
    x = int(np.clip(x, 0, img.shape[1] - tw - 2))
    y = int(np.clip(y, th + 2, img.shape[0]))
    cv2.rectangle(img, (x, y - th - 3), (x + tw + 2, y), colour, -1)
    cv2.putText(img, text, (x + 1, y - 2), font, scale, (0, 0, 0), 1, cv2.LINE_AA)


def contact_sheet(data: Path, out: Path, split: str = "train", count: int = 24, cols: int = 4, seed: int = 0) -> Path:
    data = Path(data)
    coco = json.loads(annotation_file(data, split).read_text())
    by_image: dict[int, list[dict]] = {}
    for ann in coco["annotations"]:
        by_image.setdefault(ann["image_id"], []).append(ann)
    scenes = {}
    scenes_path = data / "scenes.jsonl"
    if scenes_path.exists():
        for line in scenes_path.read_text().splitlines():
            rec = json.loads(line)
            scenes[rec["image_id"]] = rec

    images = coco["images"]
    pick = np.random.default_rng(seed).choice(len(images), size=min(count, len(images)), replace=False)
    tiles = []
    for i in sorted(pick):
        info = images[i]
        img = cv2.imread(str(data / SPLIT_DIRS[split] / info["file_name"]))
        if img is None:
            raise FileNotFoundError(f"missing image {info['file_name']}")
        scene = scenes.get(info["id"])
        if scene:
            for card in scene["cards"]:
                if not card["labelled"]:
                    quad = np.array(card["quad"], np.float32).round().astype(np.int32)
                    cv2.polylines(img, [quad], True, (150, 150, 150), 1, cv2.LINE_AA)
        anns = by_image.get(info["id"], [])
        for ann in anns:
            x, y, w, h = ann["bbox"]
            colour = class_colour(ann["category_id"])
            cv2.rectangle(img, (int(x), int(y)), (int(round(x + w)) - 1, int(round(y + h)) - 1), colour, 2)
            _label(img, f"{CLASS_NAMES[ann['category_id']]} {ann.get('visible_fraction', 1):.0%}", x, y, colour)
        caption = f"{info['file_name']}  {info.get('layout', '')}  {len(anns)} labels"
        cv2.rectangle(img, (0, img.shape[0] - 16), (img.shape[1], img.shape[0]), (0, 0, 0), -1)
        cv2.putText(img, caption, (4, img.shape[0] - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1, cv2.LINE_AA)
        tiles.append(cv2.copyMakeBorder(img, 2, 2, 2, 2, cv2.BORDER_CONSTANT, value=(255, 255, 255)))

    while len(tiles) % cols:
        tiles.append(np.full_like(tiles[0], 255))
    rows = [np.hstack(tiles[r : r + cols]) for r in range(0, len(tiles), cols)]
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 90])
    return out
