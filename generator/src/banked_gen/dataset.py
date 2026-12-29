"""Writing a dataset: images, COCO annotations for YOLOX, and a per-image scene log.

Layout of the output folder, matching what YOLOX's COCODataset expects by default:

    <out>/train2017/000000.jpg ...
    <out>/val2017/000123.jpg ...
    <out>/annotations/instances_train2017.json
    <out>/annotations/instances_val2017.json
    <out>/scenes.jsonl     every card placed, with its quad and visible fraction, labelled or not
    <out>/dataset.json     run settings, asset sources and timing

Image i is drawn from its own generator seeded with (seed, i), so a run is reproducible
whatever the number of workers, and the first N images of a bigger run match a run of N.
"""

import json
import multiprocessing as mp
import os
import shutil
import sys
import time
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

from .assets import load_assets
from .classes import CLASS_NAMES, kind
from .config import Config
from .external import EXTERNAL_DIR
from .paths import ASSETS_DIR
from .scene import make_scene

SPLIT_DIRS = {"train": "train2017", "val": "val2017"}
OUTPUT_ENTRIES = [*SPLIT_DIRS.values(), "annotations", "scenes.jsonl", "dataset.json"]


def categories() -> list[dict]:
    return [{"id": i, "name": name, "supercategory": kind(i)} for i, name in enumerate(CLASS_NAMES)]


def annotation_file(out: Path, split: str) -> Path:
    return out / "annotations" / f"instances_{SPLIT_DIRS[split]}.json"


def external_status(external, external_dir: Path | None) -> dict:
    """What dataset.json and the CLI say about the public photos."""
    if external is not None:
        return {"used": True, **external.summary()}
    if external_dir is None:
        return {"used": False, "reason": "turned off (--no-external)"}
    return {"used": False, "reason": f"nothing prepared in {external_dir} (run `banked-gen external`); "
                                     "table photos and drawn clutter only"}


def val_indices(count: int, seed: int, val_fraction: float) -> set[int]:
    n_val = int(round(count * val_fraction))
    order = np.random.default_rng([seed, 0x5917]).permutation(count)
    return {int(i) for i in order[:n_val]}


_worker: dict = {}


def _init_worker(assets_dir: str, placeholders: bool, external_dir: str | None, cfg: Config, out: str, seed: int) -> None:
    cv2.setNumThreads(1)
    assets = load_assets(Path(assets_dir), placeholders, Path(external_dir) if external_dir else None)
    _worker.update(assets=assets, cfg=cfg, out=Path(out), seed=seed)


def render_one(task: tuple[int, str]) -> dict:
    """Render image `index` into its split folder and return its labels."""
    index, split = task
    cfg: Config = _worker["cfg"]
    rng = np.random.default_rng([_worker["seed"], index])
    scene = make_scene(rng, _worker["assets"], cfg)
    quality = scene.effects.jpeg_quality
    ok, buf = cv2.imencode(".jpg", scene.image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise RuntimeError(f"JPEG encoding failed for image {index}")
    file_name = f"{index:06d}.jpg"
    (_worker["out"] / SPLIT_DIRS[split] / file_name).write_bytes(buf.tobytes())

    annotations, cards = [], []
    for c in scene.cards:
        lab = c.label
        cards.append({
            "class_id": c.class_id,
            "role": c.role,
            "quad": [[round(float(x), 1), round(float(y), 1)] for x, y in c.quad],
            "visible_fraction": round(lab.visible_fraction, 4),
            "labelled": lab.labelled,
            "dropped": lab.dropped,
        })
        if lab.labelled:
            x, y, w, h = lab.box
            annotations.append({
                "category_id": c.class_id,
                "bbox": [x, y, w, h],
                "area": float(lab.visible_px),
                "iscrowd": 0,
                "visible_fraction": round(lab.visible_fraction, 4),
            })
    return {
        "index": index,
        "split": split,
        "file_name": file_name,
        "annotations": annotations,
        "scene": {"layout": scene.layout, "hand": scene.hand, "camera": scene.camera,
                  "jpeg_quality": quality, "cards": cards},
    }


def _prepare_output(out: Path, overwrite: bool) -> None:
    existing = [out / name for name in OUTPUT_ENTRIES if (out / name).exists()]
    if existing and not overwrite:
        raise FileExistsError(f"{out} already holds a dataset; pass --overwrite to replace it")
    for path in existing:
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
    for d in [*SPLIT_DIRS.values(), "annotations"]:
        (out / d).mkdir(parents=True, exist_ok=True)


def generate_dataset(
    out: Path,
    count: int,
    seed: int = 0,
    cfg: Config = Config(),
    val_fraction: float = 0.1,
    workers: int | None = None,
    assets_dir: Path = ASSETS_DIR,
    placeholders: bool = True,
    external_dir: Path | None = EXTERNAL_DIR,
    overwrite: bool = False,
    log=sys.stderr,
) -> dict:
    out = Path(out)
    # Load once here: fails fast on bad assets and writes the placeholder art if missing.
    assets = load_assets(assets_dir, placeholders, external_dir)
    _prepare_output(out, overwrite)
    workers = workers or max(1, (os.cpu_count() or 2) - 2)
    val = val_indices(count, seed, val_fraction)
    tasks = [(i, "val" if i in val else "train") for i in range(count)]

    start = time.perf_counter()
    records: list[dict] = []

    def progress():
        done = len(records)
        if log and (done % 500 == 0 or done == count):
            rate = done / max(time.perf_counter() - start, 1e-9)
            print(f"  {done}/{count} images, {rate:.0f}/s", file=log, flush=True)

    init_args = (str(assets_dir), placeholders, str(external_dir) if external_dir else None, cfg, str(out), seed)
    if workers == 1:
        _init_worker(*init_args)
        for t in tasks:
            records.append(render_one(t))
            progress()
    else:
        ctx = mp.get_context("spawn")
        with ctx.Pool(workers, initializer=_init_worker, initargs=init_args) as pool:
            for rec in pool.imap_unordered(render_one, tasks, chunksize=8):
                records.append(rec)
                progress()
    seconds = time.perf_counter() - start
    records.sort(key=lambda r: r["index"])

    for split in SPLIT_DIRS:
        images, annotations = [], []
        for rec in records:
            if rec["split"] != split:
                continue
            image_id = rec["index"] + 1
            images.append({"id": image_id, "file_name": rec["file_name"], "width": cfg.width, "height": cfg.height,
                           "layout": rec["scene"]["layout"], "hand": rec["scene"]["hand"]})
            for ann in rec["annotations"]:
                annotations.append({"id": len(annotations) + 1, "image_id": image_id, **ann})
        coco = {
            "info": {"description": "banked synthetic card hands", "seed": seed},
            "licenses": [],
            "images": images,
            "annotations": annotations,
            "categories": categories(),
        }
        annotation_file(out, split).write_text(json.dumps(coco))

    with open(out / "scenes.jsonl", "w") as f:
        for rec in records:
            line = {"image_id": rec["index"] + 1, "split": rec["split"],
                    "file_name": f"{SPLIT_DIRS[rec['split']]}/{rec['file_name']}", **rec["scene"]}
            f.write(json.dumps(line) + "\n")

    stats = {
        "count": count,
        "train": count - len(val),
        "val": len(val),
        "seed": seed,
        "workers": workers,
        "seconds": round(seconds, 2),
        "images_per_second": round(count / seconds, 1),
        "labels": sum(len(r["annotations"]) for r in records),
        "card_free_images": sum(1 for r in records if r["scene"]["layout"] == "card_free"),
        "unlabelled_cards": dict(sorted(Counter(c["dropped"] for r in records for c in r["scene"]["cards"]
                                                if c["dropped"]).items())),
        "backgrounds": dict(sorted(Counter(r["scene"]["camera"]["background"] for r in records).items())),
        "external": external_status(assets.external, external_dir),
        "sources": assets.sources,
        "config": cfg.to_dict(),
    }
    (out / "dataset.json").write_text(json.dumps(stats, indent=2))
    return stats
