import csv

from banked_train.captures import final_boxes, read_capture, turn_box


def write(path, rows):
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def test_turn_box_matches_the_app():
    # framing.ts turnBox: { x1: h - y2, y1: x1, x2: h - y1, y2: x2 } for a region h tall.
    assert turn_box({"x1": 10, "y1": 20, "x2": 110, "y2": 220}, 1800) == (1580, 10, 1780, 110)


def test_read_capture_turns_region_boxes():
    meta = {
        "region": {"x": 0, "y": 60, "w": 1080, "h": 1800},
        "readMode": "turned",
        "detections": [{"cls": "n6", "score": 0.97, "box": {"x1": 451, "y1": 693, "x2": 876, "y2": 1028}}],
    }
    boxes, size = read_capture(meta)
    assert size == (1800, 1080)
    # The region starts 60 down the frame; turned, y becomes x from the right.
    assert boxes[0]["box"] == (1800 - 968, 451, 1800 - 633, 876)


def test_final_boxes_applies_fixes_and_skips_unchecked(tmp_path):
    write(tmp_path / "review.csv", [
        {"id": "a", "status": "match"},
        {"id": "b", "status": "differ"},
        {"id": "c", "status": "differ"},
        {"id": "d", "status": "match"},
    ])
    box = {"x1": 0, "y1": 0, "x2": 10, "y2": 10}
    write(tmp_path / "candidates.csv", [
        {"id": "a", "ref": 0, "cls": "n3", "score": 0.9, **box},
        {"id": "b", "ref": 0, "cls": "n1", "score": 0.9, **box},
        {"id": "b", "ref": 1, "cls": "plus6", "score": 0.4, **box},
        {"id": "b", "ref": 2, "cls": "n12", "score": 0.95, **box},
        {"id": "c", "ref": 0, "cls": "n5", "score": 0.9, **box},
        {"id": "d", "ref": 0, "cls": "n7", "score": 0.9, **box},
    ])
    write(tmp_path / "fixes.csv", [
        {"id": "b", "action": "relabel", "ref": 0, "cls": "n12", "x1": "", "y1": "", "x2": "", "y2": "", "note": ""},
        {"id": "b", "action": "promote", "ref": 1, "cls": "", "x1": "", "y1": "", "x2": "", "y2": "", "note": ""},
        {"id": "b", "action": "delete", "ref": 2, "cls": "", "x1": "", "y1": "", "x2": "", "y2": "", "note": ""},
        {"id": "b", "action": "add", "ref": "", "cls": "plus4", "x1": 1, "y1": 2, "x2": 3, "y2": 4, "note": ""},
        {"id": "d", "action": "drop", "ref": "", "cls": "", "x1": "", "y1": "", "x2": "", "y2": "", "note": ""},
    ])
    boxes = final_boxes(tmp_path)
    assert [b["cls"] for b in boxes["a"]] == ["n3"]
    assert sorted(b["cls"] for b in boxes["b"]) == ["n12", "plus4", "plus6"]
    assert boxes["c"] is None  # differs and not checked by hand
    assert boxes["d"] is None  # dropped


def test_detect_cards_keeps_two_cards_of_a_class_and_collapses_one_seen_twice():
    import numpy as np

    from banked_train.captures import detect_cards
    from banked_train.classes import CLASS_ID

    def anchor(cx, cy, w, h, obj, cls, p):
        row = np.zeros(28, np.float32)
        row[:5] = (cx, cy, w, h, obj)
        row[5 + CLASS_ID[cls]] = p
        return row

    pred = np.stack([
        anchor(100, 100, 60, 90, 0.9, "n6", 0.9),
        anchor(104, 102, 60, 90, 0.8, "n6", 0.9),  # the same card again
        anchor(300, 100, 60, 90, 0.9, "n6", 0.8),  # a second 6
        anchor(500, 100, 60, 90, 0.9, "plus2", 0.03),  # under the floor
    ])
    found = detect_cards(pred, r=0.5, floor=0.05)
    assert [d["cls"] for d in found] == ["n6", "n6"]
    assert found[0]["box"] == (140.0, 110.0, 260.0, 290.0)  # divided by r


def test_holdout_moves_train_groups_of_the_day_to_val_and_leaves_test_alone(tmp_path):
    from argparse import Namespace

    from banked_train.captures import holdout, read_csv

    rows = [{"id": f"f{i}", "split": "train", "group": f"2026-12-18/{i}"} for i in range(12)]
    rows[3]["split"] = "test"
    rows.append({"id": "old", "split": "train", "group": "2026-12-14"})
    write(tmp_path / "split.csv", rows)
    holdout(Namespace(work=tmp_path, day="2026-12-18", every=4, offset=1))
    after = {r["id"]: r["split"] for r in read_csv(tmp_path / "split.csv")}
    assert after["f3"] == "test"
    assert after["old"] == "train"
    # The train groups, in order, are 0 1 2 4 5 6 ...: every 4th from the second.
    assert [k for k, v in after.items() if v == "val"] == ["f1", "f6", "f10"]


def test_build_turns_part_of_the_repeats_upside_down(tmp_path):
    import json
    from argparse import Namespace

    import cv2
    import numpy as np

    from banked_train.captures import build

    work, synth = tmp_path / "work", tmp_path / "synth"
    (work / "images").mkdir(parents=True)
    (synth / "annotations").mkdir(parents=True)
    for name in ("train", "val"):
        (synth / "annotations" / f"instances_{name}2017.json").write_text(json.dumps(
            {"images": [{"id": 1, "file_name": "0.jpg", "width": 64, "height": 32}], "annotations": [], "categories": []}))
    cv2.imwrite(str(work / "images" / "a.jpg"), np.zeros((32, 64, 3), np.uint8))
    write(work / "review.csv", [{"id": "a", "status": "match"}])
    write(work / "candidates.csv", [{"id": "a", "ref": 0, "cls": "n3", "score": 0.9, "x1": 4, "y1": 2, "x2": 14, "y2": 12}])
    write(work / "fixes.csv", [{"id": "x", "action": "ok", "ref": "", "cls": "", "x1": "", "y1": "", "x2": "", "y2": "", "note": ""}])
    write(work / "split.csv", [{"id": "a", "split": "train", "group": ""}])
    write(work / "frames.csv", [{"id": "a", "event": "lock", "w": 64, "h": 32}])
    out = tmp_path / "out"
    build(Namespace(work=work, synth=synth, repeat=4, turned_share=0.5, out=out, testset=None, valset=None))
    doc = json.loads((out / "annotations" / "instances_train2017.json").read_text())
    real = [im for im in doc["images"] if "work" in im["file_name"]]
    assert sum("images-180" in im["file_name"] for im in real) == 2
    boxes = sorted(tuple(a["bbox"]) for a in doc["annotations"])
    # Half a turn in a 64 x 32 frame: (4, 2)-(14, 12) becomes (50, 20)-(60, 30).
    assert boxes == [(4.0, 2.0, 10.0, 10.0)] * 2 + [(50.0, 20.0, 10.0, 10.0)] * 2
