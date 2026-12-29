"""Read the generator's COCO-format dataset.

Layout expected (the contract with generator/, YOLOX's default COCO layout):

    <data>/annotations/instances_train2017.json   COCO JSON for the training split
    <data>/annotations/instances_val2017.json
    <data>/train2017/*.jpg                        images; file_name is relative to here
    <data>/val2017/*.jpg

<data> defaults to generator/out/synth. A simpler layout also works:
<data>/train/annotations.json with its images beside it (or exactly one other
.json file in that folder), and the same for val/. Categories are matched to
docs/classes.md by name; ids that disagree with the class list are remapped
with a warning.

pycocotools treats an annotation id of 0 as "unmatched", so annotation ids are
renumbered from 1, and missing iscrowd/area fields are filled in.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import cv2
import numpy as np
from loguru import logger
from pycocotools.coco import COCO
from yolox.data.datasets import COCODataset
from yolox.data.datasets.datasets_wrapper import CacheDataset

from .classes import CLASS_ID, CLASS_NAMES

TRAINING_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = TRAINING_ROOT.parent
DEFAULT_DATA = REPO_ROOT / "generator" / "out" / "synth"


def find_split(data_dir: Path, split: str) -> tuple[Path, list[Path]]:
    """Return (annotation file, folders to look for its images in)."""
    yolox_ann = data_dir / "annotations" / f"instances_{split}2017.json"
    if yolox_ann.is_file():
        return yolox_ann, [data_dir / f"{split}2017", data_dir]
    split_dir = data_dir / split
    preferred = split_dir / "annotations.json"
    found = [preferred] if preferred.is_file() else sorted(split_dir.glob("*.json"))
    if len(found) == 1:
        return found[0], [split_dir, data_dir]
    raise FileNotFoundError(
        f"no {split} split in {data_dir}: expected {yolox_ann.relative_to(data_dir)}"
        f" or {split}/annotations.json"
        + (f" (found several .json files in {split}/: {[p.name for p in found]})" if found else "")
    )


def _resolve_image(file_name: str, folders: list[Path]) -> Path:
    for base in folders:
        p = base / file_name
        if p.is_file():
            return p
    p = Path(file_name)
    if p.is_absolute() and p.is_file():
        return p
    raise FileNotFoundError(f"image {file_name!r} not found under {', '.join(map(str, folders))}")


def load_split(data_dir: str | Path, split: str) -> tuple[dict, list[Path]]:
    """Load and normalise one split. Returns (coco dict, image path per image id order)."""
    data_dir = Path(data_dir)
    ann_path, folders = find_split(data_dir, split)
    raw = json.loads(ann_path.read_text())

    remap: dict[int, int] = {}
    for cat in raw.get("categories", []):
        name = cat["name"]
        if name not in CLASS_ID:
            raise ValueError(f"{ann_path}: category {name!r} is not in docs/classes.md")
        remap[cat["id"]] = CLASS_ID[name]
    moved = {k: v for k, v in remap.items() if k != v}
    if moved:
        logger.warning(f"{ann_path.name}: category ids differ from docs/classes.md, remapped by name: {moved}")

    images, paths = [], []
    for img in raw["images"]:
        path = _resolve_image(img["file_name"], folders)
        img = dict(img)
        if "width" not in img or "height" not in img:
            h, w = cv2.imread(str(path)).shape[:2]
            img["width"], img["height"] = w, h
        images.append(img)
        paths.append(path)

    annotations = []
    for ann in raw.get("annotations", []):
        x, y, w, h = ann["bbox"]
        if w <= 0 or h <= 0:
            continue
        if ann["category_id"] not in remap:
            raise ValueError(f"{ann_path}: annotation uses unknown category id {ann['category_id']}")
        annotations.append(
            {
                "id": len(annotations) + 1,
                "image_id": ann["image_id"],
                "category_id": remap[ann["category_id"]],
                "bbox": [x, y, w, h],
                "area": ann.get("area") or w * h,
                "iscrowd": ann.get("iscrowd", 0),
            }
        )

    coco = {
        "images": images,
        "annotations": annotations,
        "categories": [{"id": i, "name": n} for i, n in enumerate(CLASS_NAMES)],
    }
    logger.info(f"{split}: {len(images)} images, {len(annotations)} boxes from {ann_path}")
    return coco, paths


def coco_from_dict(d: dict) -> COCO:
    coco = COCO()
    coco.dataset = copy.deepcopy(d)
    coco.createIndex()
    return coco


class BankedDataset(COCODataset):
    """YOLOX's COCODataset, fed from a normalised dict and explicit image paths."""

    def __init__(self, data_dir, split, img_size, preproc=None):
        coco_dict, paths = load_split(data_dir, split)
        self.data_dir = str(data_dir)
        self.json_file = None
        self.coco = coco_from_dict(coco_dict)
        self.ids = [img["id"] for img in coco_dict["images"]]
        self.image_paths = {img["id"]: p for img, p in zip(coco_dict["images"], paths)}
        self.num_imgs = len(self.ids)
        self.class_ids = list(range(len(CLASS_NAMES)))
        self.cats = coco_dict["categories"]
        self._classes = CLASS_NAMES
        self.name = split
        self.img_size = img_size
        self.preproc = preproc
        self.annotations = self._load_coco_annotations()
        CacheDataset.__init__(self, input_dimension=img_size, num_imgs=self.num_imgs)

    def load_image(self, index):
        path = self.image_paths[self.ids[index]]
        img = cv2.imread(str(path))
        assert img is not None, f"could not read {path}"
        return img

    def box_counts(self) -> np.ndarray:
        counts = np.zeros(len(CLASS_NAMES), dtype=int)
        for ann in self.coco.dataset["annotations"]:
            counts[ann["category_id"]] += 1
        return counts
