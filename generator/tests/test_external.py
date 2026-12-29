"""Public photos: background share, clutter sources, preparing COCO, and running without them."""

import json
from dataclasses import replace

import cv2
import numpy as np
import pytest

from banked_gen.assets import load_assets
from banked_gen.config import Config
from banked_gen.dataset import generate_dataset
from banked_gen.external import keep_instance, load_external, prepare_external
from banked_gen.scene import available_clutter_sources, pick_background_source, pick_clutter_source

CFG = Config()


def shares(n=20000, **available):
    rng = np.random.default_rng(0)
    picks = [pick_background_source(rng, CFG, **available) for _ in range(n)]
    return {k: picks.count(k) / n for k in ("table", "coco", "web")}


def test_external_backgrounds_take_their_share():
    s = shares(has_coco=True, has_web=True)
    assert s["table"] == pytest.approx(1 - CFG.external_background_share, abs=0.015)
    assert s["web"] == pytest.approx(CFG.external_background_share * CFG.web_background_share, abs=0.015)
    assert s["coco"] == pytest.approx(CFG.external_background_share * (1 - CFG.web_background_share), abs=0.015)


def test_one_external_set_takes_the_whole_share():
    s = shares(has_coco=True, has_web=False)
    assert s["web"] == 0 and s["coco"] == pytest.approx(CFG.external_background_share, abs=0.015)


def test_no_external_means_table_only():
    assert shares(n=2000, has_coco=False, has_web=False)["table"] == 1.0


def test_clutter_sources_renormalise_over_what_is_loaded():
    rng = np.random.default_rng(0)
    picks = [pick_clutter_source(rng, CFG, {"synthetic", "fake"}) for _ in range(5000)]
    assert set(picks) == {"synthetic", "fake"}
    w = dict(zip(CFG.clutter_sources, CFG.clutter_source_weights))
    expected = w["fake"] / (w["fake"] + w["synthetic"])
    assert picks.count("fake") / len(picks) == pytest.approx(expected, abs=0.03)
    with pytest.raises(ValueError):
        pick_clutter_source(rng, CFG, set())


def test_without_prepared_photos_nothing_external_is_used(tmp_path):
    assert load_external(None) is None
    assert load_external(tmp_path) is None
    assets = load_assets(external_dir=tmp_path)
    assert assets.external is None
    # "real" is the box cut-outs in assets/occluders/clutter/, which are not committed.
    local = {"real"} if assets.clutter else set()
    assert available_clutter_sources(assets) == {"synthetic", "fake"} | local


def test_dataset_runs_and_says_so_without_external(tmp_path):
    out = tmp_path / "ds"
    stats = generate_dataset(out, 6, seed=1, workers=1, external_dir=tmp_path / "missing", log=None)
    ext = json.loads((out / "dataset.json").read_text())["external"]
    assert ext["used"] is False and "banked-gen external" in ext["reason"]
    assert stats["backgrounds"] == {"table": 6}
    off = generate_dataset(tmp_path / "off", 2, workers=1, external_dir=None, log=None)
    assert off["external"] == {"used": False, "reason": "turned off (--no-external)"}


def test_card_free_images_have_no_labels(tmp_path):
    cfg = replace(CFG, card_free_share=1.0)
    stats = generate_dataset(tmp_path / "ds", 4, seed=2, cfg=cfg, workers=1, external_dir=None, log=None)
    assert stats["labels"] == 0 and stats["card_free_images"] == 4
    for line in (tmp_path / "ds" / "scenes.jsonl").read_text().splitlines():
        rec = json.loads(line)
        assert rec["layout"] == "card_free" and rec["hand"] == [] and rec["cards"] == []
        assert rec["camera"]["clutter"] >= 1


def square(x, y, s):
    return [[x, y, x + s, y, x + s, y + s, x, y + s]]


def test_keep_instance_filters():
    good = {"segmentation": square(100, 100, 80), "area": 6400, "bbox": [100, 100, 80, 80], "iscrowd": 0}
    assert keep_instance(good, 640, 480)
    assert not keep_instance({**good, "iscrowd": 1}, 640, 480)
    assert not keep_instance({**good, "area": 900}, 640, 480)  # tiny
    assert not keep_instance({**good, "bbox": [0, 100, 80, 80]}, 640, 480)  # cut by the photo edge
    assert not keep_instance({**good, "segmentation": square(100, 100, 40) + square(200, 100, 40)}, 640, 480)
    assert not keep_instance({**good, "segmentation": {"counts": "", "size": [480, 640]}}, 640, 480)  # RLE


def test_prepare_external_from_a_tiny_coco(tmp_path):
    (tmp_path / "coco" / "val2017").mkdir(parents=True)
    (tmp_path / "coco" / "annotations").mkdir()
    images, anns = [], []
    for i in range(1, 4):
        img = np.full((300, 400, 3), 40 * i, np.uint8)
        cv2.rectangle(img, (100, 100), (180, 180), (0, 0, 255), -1)
        cv2.imwrite(str(tmp_path / "coco" / "val2017" / f"{i:012d}.jpg"), img)
        images.append({"id": i, "file_name": f"{i:012d}.jpg", "width": 400, "height": 300})
        anns.append({"id": 10 * i, "image_id": i, "category_id": 1, "segmentation": square(100, 100, 80),
                     "area": 6400, "bbox": [100, 100, 80, 80], "iscrowd": 0})
        anns.append({"id": 10 * i + 1, "image_id": i, "category_id": 2, "segmentation": square(0, 0, 80),
                     "area": 6400, "bbox": [0, 0, 80, 80], "iscrowd": 0})  # at the edge: skipped
    cats = [{"id": 1, "name": "book"}, {"id": 2, "name": "cup"}]
    (tmp_path / "coco" / "annotations" / "instances_val2017.json").write_text(
        json.dumps({"images": images, "annotations": anns, "categories": cats}))

    counts = prepare_external(tmp_path, log=lambda m: None, holdout=1)
    assert counts["coco_backgrounds"] == 2 and counts["holdout_coco"] == 1 and counts["coco_cutouts"] == 2
    lib = load_external(tmp_path)
    held = json.loads((tmp_path / "prepared" / "index.json").read_text())["holdout"]["coco"]
    assert not {str(p.relative_to(tmp_path)) for p in lib.coco_backgrounds} & set(held)
    assert all(c.category == "book" and c.long_mm == 220 for c in lib.coco_cutouts)
    sprite = lib.cutout(np.random.default_rng(0), "coco")
    assert sprite.pyramid[0].shape[2] == 4 and 0.9 < sprite.fill <= 1.0
    assert 220 * 0.8 <= max(sprite.size_mm) <= 220 * 1.2
