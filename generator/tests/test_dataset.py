"""COCO output schema and seed reproducibility, on small real runs."""

import json

import cv2
import pytest
from pycocotools.coco import COCO

from banked_gen.classes import CLASS_NAMES
from banked_gen.config import Config
from banked_gen.dataset import SPLIT_DIRS, annotation_file, generate_dataset


def _files(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in sorted(root.rglob("*"))
            if p.is_file() and p.name != "dataset.json"}


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    out = tmp_path_factory.mktemp("ds")
    stats = generate_dataset(out, 20, seed=3, val_fraction=0.25, workers=1, log=None)
    return out, stats


def test_coco_schema(dataset):
    out, stats = dataset
    assert stats["train"] == 15 and stats["val"] == 5
    total_images = 0
    for split in SPLIT_DIRS:
        path = annotation_file(out, split)
        raw = json.loads(path.read_text())
        assert raw["categories"] == [
            {"id": i, "name": n, "supercategory": raw["categories"][i]["supercategory"]}
            for i, n in enumerate(CLASS_NAMES)
        ]
        coco = COCO(str(path))  # loads the way YOLOX does
        assert sorted(coco.getCatIds()) == list(range(23))
        ids = [img["id"] for img in raw["images"]]
        assert len(ids) == len(set(ids))
        ann_ids = [a["id"] for a in raw["annotations"]]
        assert len(ann_ids) == len(set(ann_ids))
        for img in raw["images"]:
            pic = cv2.imread(str(out / SPLIT_DIRS[split] / img["file_name"]))
            assert pic.shape == (img["height"], img["width"], 3) == (384, 640, 3)
            hand = img["hand"]
            assert len(hand) == len(set(hand))
        for ann in raw["annotations"]:
            assert ann["image_id"] in ids
            assert 0 <= ann["category_id"] < 23
            x, y, w, h = ann["bbox"]
            assert w >= 4 and h >= 4
            assert x >= 0 and y >= 0 and x + w <= 640 and y + h <= 384
            assert ann["iscrowd"] == 0 and ann["area"] > 0
            assert ann["visible_fraction"] >= Config().min_visible
        total_images += len(ids)
    assert total_images == 20
    assert stats["labels"] > 20


def test_scene_log_matches_labels(dataset):
    out, _ = dataset
    scenes = [json.loads(line) for line in (out / "scenes.jsonl").read_text().splitlines()]
    assert len(scenes) == 20
    n_labelled = sum(c["labelled"] for s in scenes for c in s["cards"])
    n_anns = sum(len(json.loads(annotation_file(out, sp).read_text())["annotations"]) for sp in SPLIT_DIRS)
    assert n_labelled == n_anns
    hidden = [c for s in scenes for c in s["cards"] if not c["labelled"]]
    assert all(c["visible_fraction"] < Config().min_visible or c["visible_fraction"] > 0 for c in hidden)


def test_same_seed_same_dataset_whatever_the_workers(tmp_path, dataset):
    out, _ = dataset
    again = tmp_path / "again"
    generate_dataset(again, 20, seed=3, val_fraction=0.25, workers=2, log=None)
    assert _files(again) == _files(out)


def test_different_seed_different_dataset(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    generate_dataset(a, 4, seed=1, workers=1, log=None)
    generate_dataset(b, 4, seed=2, workers=1, log=None)
    assert _files(a) != _files(b)


def test_custom_size_and_refuses_to_overwrite(tmp_path):
    from dataclasses import replace

    out = tmp_path / "small"
    generate_dataset(out, 3, seed=0, cfg=replace(Config(), width=320, height=192), workers=1, log=None)
    raw = json.loads(annotation_file(out, "train").read_text())
    assert all((img["width"], img["height"]) == (320, 192) for img in raw["images"])
    with pytest.raises(FileExistsError):
        generate_dataset(out, 3, seed=0, workers=1, log=None)
