"""Public photos as backgrounds and unlabelled distractors: COCO val2017 and a web set.

Neither is committed (data/ is gitignored). `banked-gen external` reads them from
data/external/ and writes data/external/prepared/: object cut-outs made from COCO's
instance masks, and index.json listing every background, every cut-out and the images
held back for training/testset-negative/. The generator reads only index.json and loads
each image when it draws it, so workers stay small. Without index.json the generator
runs as before, on the table photos and drawn clutter alone.

    data/external/
      coco/val2017/*.jpg                   COCO val2017 images
      coco/annotations/instances_val2017.json
      web/images/*.jpg                     openly licensed photos (manifest.csv)
      web/cutouts/*_<mm>mm.png             objects cut from them, alpha PNG
      web/manifest.csv                     file, use, licence, author, URL per photo
      prepared/index.json                  written by `banked-gen external`
      prepared/coco/*.png                  COCO instance cut-outs
"""

import csv
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

from .paths import GENERATOR_ROOT
from .sprites import Sprite, make_sprite

EXTERNAL_DIR = GENERATOR_ROOT.parent / "data" / "external"
INDEX_VERSION = 1

# Cut-outs are stored at most this large on their long side.
CUTOUT_MAX_SIDE = 256
# COCO instances that are skipped: smaller than this in the photo (px area), cut by the
# photo's edge (bbox within EDGE_PX of it), crowds, and those split into several polygons
# (usually by something in front of them).
MIN_INSTANCE_AREA = 48 * 48
EDGE_PX = 2
# At most this many cut-outs per category; the common ones (people, cars) would swamp
# the rest otherwise.
MAX_PER_CATEGORY = 150
MAX_PER_TABLE_CATEGORY = 400
# COCO images held back for the negative test set, never used by the generator.
COCO_HOLDOUT = 60

# Things found on tables, and their typical longest side in mm. These are drawn more
# often; the flat rectangular ones, which look most like a card, most often.
TABLE_OBJECTS_MM = {
    "book": 220, "cell phone": 150, "laptop": 330, "remote": 180, "keyboard": 440, "mouse": 110,
    "cup": 95, "bowl": 160, "bottle": 240, "wine glass": 180, "fork": 190, "knife": 220, "spoon": 170,
    "scissors": 180, "clock": 250, "vase": 220, "banana": 190, "apple": 80, "orange": 80, "sandwich": 130,
    "broccoli": 130, "carrot": 160, "hot dog": 160, "pizza": 300, "donut": 95, "cake": 220, "teddy bear": 250,
}
CARD_LIKE = {"book", "cell phone", "laptop", "remote", "keyboard"}
CATEGORY_WEIGHT = {"card_like": 6.0, "table": 3.0, "other": 1.0}
# Everything else is drawn at a random size in this range (mm, longest side).
OTHER_MM = (80.0, 300.0)
# Whole scenes, not objects: never cut out.
SKIP_CATEGORIES = {"dining table", "bed", "couch", "train", "airplane", "bus", "truck", "boat"}


def category_group(name: str) -> str:
    if name in CARD_LIKE:
        return "card_like"
    if name in TABLE_OBJECTS_MM:
        return "table"
    return "other"


@dataclass
class Cutout:
    path: Path
    category: str
    long_mm: float | None  # None: draw at a random size in OTHER_MM


@dataclass
class ExternalLibrary:
    """What index.json lists; images are read on demand."""

    root: Path
    coco_backgrounds: list[Path] = field(default_factory=list)
    web_backgrounds: list[Path] = field(default_factory=list)
    coco_cutouts: list[Cutout] = field(default_factory=list)
    coco_weights: np.ndarray | None = None  # per cut-out, normalised
    web_cutouts: list[Cutout] = field(default_factory=list)

    def summary(self) -> dict:
        return {
            "root": str(self.root),
            "coco_backgrounds": len(self.coco_backgrounds),
            "web_backgrounds": len(self.web_backgrounds),
            "coco_cutouts": len(self.coco_cutouts),
            "web_cutouts": len(self.web_cutouts),
        }

    def background(self, rng: np.random.Generator, source: str) -> np.ndarray:
        paths = self.coco_backgrounds if source == "coco" else self.web_backgrounds
        path = paths[int(rng.integers(len(paths)))]
        img = cv2.imread(str(path), cv2.IMREAD_COLOR)
        if img is None:
            raise RuntimeError(f"could not read background {path}")
        return img

    def cutout(self, rng: np.random.Generator, source: str) -> Sprite:
        if source == "coco":
            c = self.coco_cutouts[int(rng.choice(len(self.coco_cutouts), p=self.coco_weights))]
        else:
            c = self.web_cutouts[int(rng.integers(len(self.web_cutouts)))]
        img = cv2.imread(str(c.path), cv2.IMREAD_UNCHANGED)
        if img is None or img.ndim != 3 or img.shape[2] != 4:
            raise RuntimeError(f"could not read cut-out {c.path} as BGRA")
        long_mm = (c.long_mm or rng.uniform(*OTHER_MM)) * rng.uniform(0.8, 1.2)
        h, w = img.shape[:2]
        size = (long_mm * w / max(h, w), long_mm * h / max(h, w))
        return make_sprite(img, size_mm=size, name=f"{source}:{c.path.name}:{c.category}")


def load_external(root: Path | None = EXTERNAL_DIR) -> ExternalLibrary | None:
    """The prepared index under root, or None if it has not been prepared."""
    if root is None:
        return None
    index_path = Path(root) / "prepared" / "index.json"
    if not index_path.is_file():
        return None
    index = json.loads(index_path.read_text())
    if index.get("version") != INDEX_VERSION:
        raise RuntimeError(f"{index_path} is from another version; rerun `banked-gen external`")
    root = Path(root)
    lib = ExternalLibrary(
        root=root,
        coco_backgrounds=[root / p for p in index["coco_backgrounds"]],
        web_backgrounds=[root / p for p in index["web_backgrounds"]],
        coco_cutouts=[Cutout(root / c["path"], c["category"], c["long_mm"]) for c in index["coco_cutouts"]],
        web_cutouts=[Cutout(root / c["path"], c["category"], c["long_mm"]) for c in index["web_cutouts"]],
    )
    if lib.coco_cutouts:
        w = np.array([c["weight"] for c in index["coco_cutouts"]], float)
        lib.coco_weights = w / w.sum()
    return lib


# --- Preparing the index ---------------------------------------------------------------


def coco_holdout(image_ids: list[int], count: int = COCO_HOLDOUT) -> set[int]:
    """COCO images kept for the negative test set: a fixed pick, the same on every run."""
    order = np.random.default_rng(0xC0C0).permutation(sorted(image_ids))
    return {int(i) for i in order[:count]}


def keep_instance(ann: dict, img_w: int, img_h: int) -> bool:
    """Whether a COCO instance is worth cutting out (see the constants above)."""
    if ann.get("iscrowd") or not isinstance(ann.get("segmentation"), list):
        return False
    if len(ann["segmentation"]) != 1 or ann["area"] < MIN_INSTANCE_AREA:
        return False
    x, y, w, h = ann["bbox"]
    return x > EDGE_PX and y > EDGE_PX and x + w < img_w - EDGE_PX and y + h < img_h - EDGE_PX


def cut_instance(img: np.ndarray, ann: dict) -> np.ndarray:
    """The instance as BGRA, cropped to its mask, long side at most CUTOUT_MAX_SIDE."""
    poly = np.array(ann["segmentation"][0], np.float32).reshape(-1, 2)
    x0, y0 = np.floor(poly.min(axis=0)).astype(int)
    x1, y1 = np.ceil(poly.max(axis=0)).astype(int) + 1
    crop = img[y0:y1, x0:x1]
    s = 4  # supersampled mask for a smooth edge
    mask = np.zeros(((y1 - y0) * s, (x1 - x0) * s), np.uint8)
    cv2.fillPoly(mask, [np.round((poly - [x0, y0]) * s).astype(np.int32)], 255, cv2.LINE_AA)
    alpha = cv2.resize(mask, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA)
    out = np.dstack([crop, alpha])
    scale = CUTOUT_MAX_SIDE / max(out.shape[:2])
    if scale < 1:
        out = cv2.resize(out, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return out


MM_IN_NAME = re.compile(r"(\d+(?:\.\d+)?)mm")


def read_web_manifest(path: Path) -> list[dict]:
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def prepare_external(root: Path = EXTERNAL_DIR, log=print, holdout: int = COCO_HOLDOUT) -> dict:
    """Write prepared/index.json (and the COCO cut-outs) from whatever is under root."""
    root = Path(root)
    prepared = root / "prepared"
    index = {"version": INDEX_VERSION, "coco_backgrounds": [], "web_backgrounds": [], "coco_cutouts": [],
             "web_cutouts": [], "holdout": {"coco": [], "web": []}}

    ann_path = root / "coco" / "annotations" / "instances_val2017.json"
    if ann_path.is_file():
        coco = json.loads(ann_path.read_text())
        cats = {c["id"]: c["name"] for c in coco["categories"]}
        images = {im["id"]: im for im in coco["images"]}
        held = coco_holdout(list(images), holdout)
        index["holdout"]["coco"] = [f"coco/val2017/{images[i]['file_name']}" for i in sorted(held)]
        index["coco_backgrounds"] = [f"coco/val2017/{im['file_name']}" for i, im in sorted(images.items())
                                     if i not in held]

        by_cat: dict[str, list[dict]] = {}
        for ann in coco["annotations"]:
            name = cats[ann["category_id"]]
            im = images[ann["image_id"]]
            if name in SKIP_CATEGORIES or ann["image_id"] in held or not keep_instance(ann, im["width"], im["height"]):
                continue
            by_cat.setdefault(name, []).append(ann)
        out_dir = prepared / "coco"
        out_dir.mkdir(parents=True, exist_ok=True)
        rng = np.random.default_rng(0xC07)
        chosen = []
        counts = {}
        for name, anns in sorted(by_cat.items()):
            cap = MAX_PER_CATEGORY if category_group(name) == "other" else MAX_PER_TABLE_CATEGORY
            picks = sorted(rng.permutation(len(anns))[:cap])
            chosen += [anns[i] for i in picks]
            counts[name] = len(picks)
            log(f"  coco {name}: {len(picks)} of {len(anns)} instances")
        chosen.sort(key=lambda a: a["image_id"])
        img, img_id = None, None
        for n, ann in enumerate(chosen):
            if ann["image_id"] != img_id:
                img_id = ann["image_id"]
                img = cv2.imread(str(root / "coco" / "val2017" / images[img_id]["file_name"]), cv2.IMREAD_COLOR)
            name = cats[ann["category_id"]]
            rel = f"prepared/coco/{ann['image_id']:012d}_{ann['id']}.png"
            if not (root / rel).is_file():
                cv2.imwrite(str(root / rel), cut_instance(img, ann))
            group = category_group(name)
            # Each category gets its group's weight in total, shared among its cut-outs.
            index["coco_cutouts"].append({"path": rel, "category": name, "long_mm": TABLE_OBJECTS_MM.get(name),
                                          "weight": CATEGORY_WEIGHT[group] / counts[name]})
            if log and (n + 1) % 1000 == 0:
                log(f"  {n + 1}/{len(chosen)} cut-outs")
        # Cut-outs left from an earlier run with other settings (or images since held out).
        listed = {Path(c["path"]).name for c in index["coco_cutouts"]}
        for stale in out_dir.glob("*.png"):
            if stale.name not in listed:
                stale.unlink()
    else:
        log(f"no COCO annotations at {ann_path}; skipping COCO")

    manifest = root / "web" / "manifest.csv"
    if manifest.is_file():
        for row in read_web_manifest(manifest):
            rel = f"web/images/{row['file']}"
            if row["use"] == "background":
                index["web_backgrounds"].append(rel)
            elif row["use"] == "holdout":
                index["holdout"]["web"].append(rel)
        for p in sorted((root / "web" / "cutouts").glob("*.png")):
            m = MM_IN_NAME.search(p.stem)
            index["web_cutouts"].append({"path": f"web/cutouts/{p.name}", "category": p.stem.split("_")[0],
                                         "long_mm": float(m.group(1)) if m else None})
    else:
        log(f"no web manifest at {manifest}; skipping the web set")

    prepared.mkdir(parents=True, exist_ok=True)
    (prepared / "index.json").write_text(json.dumps(index, indent=1))
    return {k: len(v) for k, v in index.items() if isinstance(v, list)} | {
        "holdout_coco": len(index["holdout"]["coco"]), "holdout_web": len(index["holdout"]["web"])}
