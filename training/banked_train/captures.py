"""Box labels for the phone's captures, for training and testing on real frames.

Usage:
    uv run banked-captures prepare CAPTURES... --out WORK
    uv run banked-captures sheet WORK ID... [--all-scores]
    uv run banked-captures build WORK --synth ../generator/out/synth-v2 --repeat 4 --out DATASET
    uv run banked-captures quality WORK --out QUALITY.json

A capture (data/captures/<day>/<id>.jpg and .json, written by the app's
phone server) is the full camera frame, the region the model read, how it
reached the model (turned: a quarter turn clockwise; landscape: as is), every
box the model returned (down to a debug floor, in frame pixels) and, once the
hand was saved, the cards saved for it (label). The label is the hand, not the
cards in the frame, and has no boxes.

prepare writes WORK/images/<id>.jpg, the region as the model saw it (so boxes
and training images are in the model's orientation), WORK/frames.csv (one row
per capture) and WORK/candidates.csv (every stored box, turned into the image's
pixels). It matches the boxes the model kept (score 0.5 or more) to the label's
cards, one to one by class, and writes WORK/review.csv: frames where they
match, and for the others what was missed and what was extra.

Hand fixes go in WORK/fixes.csv (edited by hand, never overwritten):

    id,action,ref,cls,x1,y1,x2,y2,note
    20261218-213834-..,drop,,,,,,,glare, cannot read the 4
    20261218-213834-..,add,,plus4,812,240,1010,560,under the 12
    20261218-213834-..,promote,17,,,,,,the +4 at 0.31
    20261218-213834-..,relabel,3,plus8,,,,,read as +6
    20261218-213834-..,delete,5,,,,,,the 1 is the box's edge
    20261218-213834-..,ok,,,,,,,checked: strays are real cards

ref is a candidate's index in candidates.csv for that frame. A frame's boxes
are its candidates at 0.5 or more, changed by its fixes. A frame is labelled
when it matched, or when it has a fix (ok included); drop leaves it out.

build writes a COCO dataset (the layout dataset.py reads) whose train split
lists the synthetic set's train images in place (absolute paths) and each real
training frame --repeat times, and whose val split is the synthetic val split
plus the real frames marked val. It also writes the test frames as a test set
for banked-eval-hands (labels.csv, sets of cards). WORK/split.csv assigns each
frame to train, val, test or out; holdout moves some train hand groups to
val. --turned-share writes part of each real frame's repeats turned half a
turn (WORK/images-180/), the other way up the app reads a hand.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

import cv2

from .classes import CLASS_ID, CLASS_NAMES

THRESHOLD = 0.5
# Label spellings in labels.csv (hands.py reads these back).
SPELLING = {f"n{i}": str(i) for i in range(13)} | {
    "plus2": "+2", "plus4": "+4", "plus6": "+6", "plus8": "+8", "plus10": "+10",
    "x2": "x2", "freeze": "freeze", "flip_three": "flip3", "second_chance": "second", "back": "back",
}


def turn_box(b: dict, h: float) -> tuple[float, float, float, float]:
    """A region box to the turned image's pixels: (x, y) to (h - y, x), as the app turns."""
    return h - b["y2"], b["x1"], h - b["y1"], b["x2"]


def read_capture(meta: dict) -> tuple[list[dict], tuple[int, int]]:
    """The capture's boxes in the model-oriented region's pixels, and that image's (w, h)."""
    reg = meta["region"]
    turned = meta.get("readMode") == "turned"
    boxes = []
    for d in meta["detections"]:
        b = {k: d["box"][k] - (reg["x"] if k[0] == "x" else reg["y"]) for k in ("x1", "y1", "x2", "y2")}
        x1, y1, x2, y2 = turn_box(b, reg["h"]) if turned else (b["x1"], b["y1"], b["x2"], b["y2"])
        boxes.append({"cls": d["cls"], "score": d["score"], "box": (x1, y1, x2, y2)})
    size = (reg["h"], reg["w"]) if turned else (reg["w"], reg["h"])
    return boxes, size


def region_image(photo: Path, meta: dict):
    img = cv2.imread(str(photo))
    reg = meta["region"]
    crop = img[int(reg["y"]) : int(reg["y"] + reg["h"]), int(reg["x"]) : int(reg["x"] + reg["w"])]
    return cv2.rotate(crop, cv2.ROTATE_90_CLOCKWISE) if meta.get("readMode") == "turned" else crop


def prepare(args) -> None:
    work: Path = args.out
    (work / "images").mkdir(parents=True, exist_ok=True)
    frames, cands, review = [], [], []
    for folder in args.captures:
        for path in sorted(Path(folder).glob("*.json")):
            meta = json.loads(path.read_text())
            photo = path.with_suffix(".jpg")
            if not photo.is_file() or not meta.get("region"):
                continue
            cid = meta["id"]
            boxes, (w, h) = read_capture(meta)
            out = work / "images" / f"{cid}.jpg"
            if not out.is_file():
                cv2.imwrite(str(out), region_image(photo, meta), [cv2.IMWRITE_JPEG_QUALITY, 95])
            label = meta.get("label") or {}
            frames.append({
                "id": cid, "day": path.parent.name, "event": meta["event"], "mode": meta.get("readMode"),
                "w": w, "h": h, "saved": int(bool(meta.get("saved"))), "corrected": int(bool(meta.get("corrected"))),
                "label": " ".join(label.get("cards", [])), "label_bust": int(bool(label.get("bust"))),
                "read": " ".join(meta.get("cards", [])),
            })
            for i, b in enumerate(boxes):
                cands.append({"id": cid, "ref": i, "cls": b["cls"], "score": f"{b['score']:.4f}",
                              **dict(zip(("x1", "y1", "x2", "y2"), (f"{v:.1f}" for v in b["box"])))})
            kept = Counter(b["cls"] for b in boxes if b["score"] >= THRESHOLD and b["cls"] != "back")
            if label.get("cards") is not None:
                want = Counter(c for c in label["cards"] if c != "back")
                missed, extra = want - kept, kept - want
                status = "match" if not missed and not extra else "differ"
            else:
                missed = extra = Counter()
                status = "unlabelled"
            review.append({"id": cid, "event": meta["event"], "status": status,
                           "missed": " ".join(sorted(missed.elements())), "extra": " ".join(sorted(extra.elements()))})
    write_csv(work / "frames.csv", frames)
    write_csv(work / "candidates.csv", cands)
    write_csv(work / "review.csv", review)
    counts = Counter((r["event"], r["status"]) for r in review)
    print(f"{len(frames)} frames, {len(cands)} boxes -> {work}")
    for k, v in sorted(counts.items()):
        print(f"  {k[0]:7} {k[1]:10} {v}")


def write_csv(path: Path, rows: list[dict]) -> None:
    if not rows:
        return
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def read_csv(path: Path) -> list[dict]:
    if not path.is_file():
        return []
    with path.open(newline="") as f:
        return [r for r in csv.DictReader(f) if r and not (r.get("id") or "").startswith("#")]


def final_boxes(work: Path) -> dict[str, list[dict] | None]:
    """Each frame's boxes after fixes; None for a frame dropped or left unchecked."""
    cands: dict[str, list[dict]] = {}
    for c in read_csv(work / "candidates.csv"):
        cands.setdefault(c["id"], []).append(c)
    fixes: dict[str, list[dict]] = {}
    for f in read_csv(work / "fixes.csv"):
        fixes.setdefault(f["id"], []).append(f)
    status = {r["id"]: r["status"] for r in read_csv(work / "review.csv")}
    out: dict[str, list[dict] | None] = {}
    for cid, st in status.items():
        fx = fixes.get(cid, [])
        if any(f["action"] == "drop" for f in fx) or (st != "match" and not fx):
            out[cid] = None
            continue
        rows = cands.get(cid, [])
        chosen = {int(c["ref"]): dict(c) for c in rows if float(c["score"]) >= THRESHOLD and c["cls"] != "back"}
        for f in fx:
            a = f["action"]
            if a == "promote":
                chosen[int(f["ref"])] = dict(rows[int(f["ref"])])
            elif a == "relabel":
                ref = int(f["ref"])
                chosen.setdefault(ref, dict(rows[ref]))["cls"] = f["cls"]
            elif a == "delete":
                chosen.pop(int(f["ref"]), None)
            elif a == "add":
                chosen[-1 - len(chosen)] = {"cls": f["cls"], **{k: f[k] for k in ("x1", "y1", "x2", "y2")}}
            elif a not in ("ok",):
                raise ValueError(f"fixes.csv: unknown action {a!r} for {cid}")
        out[cid] = [
            {"cls": b["cls"], "box": tuple(float(b[k]) for k in ("x1", "y1", "x2", "y2"))} for b in chosen.values()
        ]
    return out


def sheet(args) -> None:
    """Annotated copies of frames, for checking by eye: WORK/review/<id>.jpg."""
    work: Path = args.work
    (work / "review").mkdir(exist_ok=True)
    cands: dict[str, list[dict]] = {}
    for c in read_csv(work / "candidates.csv"):
        cands.setdefault(c["id"], []).append(c)
    frames = {f["id"]: f for f in read_csv(work / "frames.csv")}
    floor = 0.1 if args.all_scores else THRESHOLD
    for cid in args.ids:
        cid = next((k for k in frames if cid in k), cid)
        img = cv2.imread(str(work / "images" / f"{cid}.jpg"))
        for c in cands.get(cid, []):
            s = float(c["score"])
            if s < floor:
                continue
            x1, y1, x2, y2 = (int(float(c[k])) for k in ("x1", "y1", "x2", "y2"))
            colour = (60, 200, 60) if s >= THRESHOLD else (0, 160, 255)
            cv2.rectangle(img, (x1, y1), (x2, y2), colour, 3)
            cv2.putText(img, f"{c['ref']}:{c['cls']} {s:.2f}", (x1 + 4, y1 + 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, colour, 2)
        for x in range(0, img.shape[1], 100):
            cv2.line(img, (x, 0), (x, 12), (255, 255, 255), 2)
            cv2.putText(img, str(x), (x + 2, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        for y in range(0, img.shape[0], 100):
            cv2.line(img, (0, y), (12, y), (255, 255, 255), 2)
            cv2.putText(img, str(y), (14, y + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        f = frames[cid]
        cv2.putText(img, f"label: {f['label']}", (20, img.shape[0] - 20), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 0), 2)
        cv2.imwrite(str(work / "review" / f"{cid}.jpg"), img)
        print(work / "review" / f"{cid}.jpg")


def hand_groups(work: Path, day: str) -> list[list[str]]:
    """A day's captures in hands: each saved lock closes a hand, and the
    captures before it since the last saved lock belong to it. Neighbouring
    hands whose cards are near the same (a rescan, or the last hand still on
    the table) are one group, so no group's cards appear in another."""
    frames = sorted((f for f in read_csv(work / "frames.csv") if f["day"] == day), key=lambda f: f["id"])
    boxes = final_boxes(work)
    groups, current = [], []
    for f in frames:
        current.append(f["id"])
        if f["event"] == "lock" and f["saved"] == "1":
            groups.append(current)
            current = []
    if current:
        groups.append(current)

    def cards(group):
        c = Counter()
        for cid in group:
            if boxes.get(cid):
                c |= Counter(b["cls"] for b in boxes[cid])
        return c

    merged = [groups[0]] if groups else []
    for g in groups[1:]:
        a, b = cards(merged[-1]), cards(g)
        union = sum((a | b).values())
        if union and sum((a & b).values()) / union >= 0.6:
            merged[-1] = merged[-1] + g
        else:
            merged.append(g)
    return merged


def split(args) -> None:
    """WORK/split.csv: test every --every'th hand group of --day (from --offset),
    out for --exclude prefixes, train for the rest."""
    work: Path = args.work
    out = []
    for f in read_csv(work / "frames.csv"):
        if any(f["id"].startswith(p) for p in args.exclude):
            out.append({"id": f["id"], "split": "out", "group": ""})
    excluded = {r["id"] for r in out}
    groups = hand_groups(work, args.day)
    in_test = {i for i in range(len(groups)) if i % args.every == args.offset}
    in_test |= {i for i, g in enumerate(groups) if any(cid.startswith(p) for cid in g for p in args.test)}
    in_test -= {i for i, g in enumerate(groups) if any(cid.startswith(p) for cid in g for p in args.train)}
    for i, g in enumerate(groups):
        for cid in g:
            out.append({"id": cid, "split": "test" if i in in_test else "train", "group": f"{args.day}/{i}"})
    seen = {r["id"] for r in out}
    for f in read_csv(work / "frames.csv"):
        if f["id"] not in seen and f["id"] not in excluded:
            out.append({"id": f["id"], "split": "train", "group": f["day"]})
    write_csv(work / "split.csv", sorted(out, key=lambda r: r["id"]))
    print(f"{len(groups)} hand groups on {args.day}, {len(in_test)} held out")


def holdout(args) -> None:
    """Move every --every'th train hand group of --day (from --offset) to val,
    for choosing an epoch on real frames. Test frames and the groups' members
    stay as they are, so the test split is unchanged."""
    work: Path = args.work
    rows = read_csv(work / "split.csv")
    groups = sorted({r["group"] for r in rows if r["split"] == "train" and r["group"].startswith(f"{args.day}/")},
                    key=lambda g: int(g.split("/")[1]))
    chosen = {g for i, g in enumerate(groups) if i % args.every == args.offset}
    for r in rows:
        if r["group"] in chosen:
            r["split"] = "val"
    write_csv(work / "split.csv", rows)
    print(f"{len(chosen)} of {len(groups)} train hand groups on {args.day} moved to val")


# The page's detectCards (app/src/scan/detect.ts): each anchor votes for its
# top class, best first; boxes of a class that are the same card collapse into
# the best, at most MAX_PER_CLASS per class.
SAME_CARD_APART = 0.4
SAME_CARD_INSIDE = 0.8
MAX_PER_CLASS = 4


def _same_card(a, b) -> bool:
    unit = max(min(a[2] - a[0], a[3] - a[1]), min(b[2] - b[0], b[3] - b[1]))
    apart = ((a[0] + a[2] - b[0] - b[2]) ** 2 + (a[1] + a[3] - b[1] - b[3]) ** 2) ** 0.5 / 2 / unit if unit > 0 else 0
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    inside = ix * iy / small if small > 0 else 0
    return apart < SAME_CARD_APART or inside >= SAME_CARD_INSIDE


def detect_cards(pred, r: float, floor: float) -> list[dict]:
    import numpy as np

    cls = pred[:, 5:].argmax(1)
    score = (pred[:, 4] * pred[np.arange(len(pred)), 5 + cls]).astype(np.float32)
    order = [i for i in np.argsort(-score, kind="stable") if score[i] >= floor]
    kept: dict[int, list[dict]] = {}
    for i in order:
        same = kept.setdefault(int(cls[i]), [])
        if len(same) >= MAX_PER_CLASS:
            continue
        cx, cy, w, h = (float(v) / r for v in pred[i, :4])
        box = (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2)
        if any(_same_card(d["box"], box) for d in same):
            continue
        same.append({"cls": CLASS_NAMES[int(cls[i])], "score": float(score[i]), "box": box})
    return [d for c in sorted(kept) for d in kept[c]]


def redetect(args) -> None:
    """Copies of the captures with a model's detections, as the page would
    have stored them (frame pixels, down to the page's floor), for the app's
    replay tests (app/src/scan/replay.test.ts)."""
    from .detect import OnnxDetector

    det = OnnxDetector(args.model)
    work: Path = args.work
    n = 0
    for folder in args.captures:
        out = args.out / Path(folder).name
        out.mkdir(parents=True, exist_ok=True)
        for path in sorted(Path(folder).glob("*.json")):
            meta = json.loads(path.read_text())
            if args.events and meta.get("event") not in args.events:
                continue
            img_path = work / "images" / f"{meta['id']}.jpg"
            if not img_path.is_file():
                continue
            pred, r = det(cv2.imread(str(img_path)))
            reg = meta["region"]
            turned = meta.get("readMode") == "turned"
            dets = []
            for d in detect_cards(pred, r, args.floor):
                x1, y1, x2, y2 = d["box"]
                # The page's unturnBox: the turned image's pixels back to the region's.
                if turned:
                    x1, y1, x2, y2 = y1, reg["h"] - x2, y2, reg["h"] - x1
                box = {"x1": x1 + reg["x"], "y1": y1 + reg["y"], "x2": x2 + reg["x"], "y2": y2 + reg["y"]}
                dets.append({"cls": d["cls"], "score": round(d["score"], 4), "box": {k: round(v, 1) for k, v in box.items()}})
            meta["detections"] = dets
            meta["model"] = {**(meta.get("model") or {}), "file": str(args.model)}
            (out / path.name).write_text(json.dumps(meta))
            n += 1
    print(f"{n} captures re-read with {args.model} -> {args.out}")


# The page's picture measures (app/src/scan/quality.ts): the mean grey, and the
# Laplacian's variance against the picture's own variance on a copy BLOCK times
# smaller, of the region as the model reads it (fitted into its 640x384).
QUALITY_BLOCK = 4


def picture_quality(bgr) -> dict:
    import numpy as np

    h, w = bgr.shape[:2]
    s = min(384 / h, 640 / w)
    img = cv2.resize(bgr, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    g = img.astype(np.float64) @ np.array([0.114, 0.587, 0.299])
    h, w = g.shape
    bh, bw = h // QUALITY_BLOCK, w // QUALITY_BLOCK
    small = g[: bh * QUALITY_BLOCK, : bw * QUALITY_BLOCK].reshape(bh, QUALITY_BLOCK, bw, QUALITY_BLOCK).mean(axis=(1, 3))
    lap = 4 * small[1:-1, 1:-1] - small[:-2, 1:-1] - small[2:, 1:-1] - small[1:-1, :-2] - small[1:-1, 2:]
    v = small.var()
    return {"brightness": float(g.mean()), "sharpness": float(lap.var() / v) if v > 1 else 0.0}


def quality(args) -> None:
    """Every prepared frame's picture measures, by capture id, for the app's
    replay harness (BANKED_HARNESS_QUALITY)."""
    work: Path = args.work
    out = {f["id"]: picture_quality(cv2.imread(str(work / "images" / f"{f['id']}.jpg")))
           for f in read_csv(work / "frames.csv")}
    args.out.write_text(json.dumps(out))
    print(f"{len(out)} frames measured -> {args.out}")


def build(args) -> None:
    work: Path = args.work
    boxes = final_boxes(work)
    split = {r["id"]: r["split"] for r in read_csv(work / "split.csv")}
    frames = {f["id"]: f for f in read_csv(work / "frames.csv")}
    out: Path = args.out
    (out / "annotations").mkdir(parents=True, exist_ok=True)
    synth = args.synth.resolve()
    summary = Counter()
    for name in ("train", "val"):
        base = json.loads((synth / "annotations" / f"instances_{name}2017.json").read_text())
        images = [dict(im, file_name=str(synth / f"{name}2017" / im["file_name"])) for im in base["images"]]
        anns = list(base["annotations"])
        next_img = max(im["id"] for im in images) + 1
        next_ann = max((a["id"] for a in anns), default=0) + 1
        real = [cid for cid, s in split.items() if s == name and boxes.get(cid)]
        for cid in real:
            repeat = args.repeat if name == "train" else 1
            turned = round(repeat * args.turned_share) if name == "train" else 0
            for k in range(repeat):
                f = frames[cid]
                w, h = int(f["w"]), int(f["h"])
                path = work / "images" / f"{cid}.jpg"
                if k < turned:
                    path = upside_down(work, cid)
                images.append({"id": next_img, "file_name": str(path.resolve()), "width": w, "height": h})
                for b in boxes[cid]:
                    x1, y1, x2, y2 = b["box"]
                    if k < turned:
                        x1, y1, x2, y2 = w - x2, h - y2, w - x1, h - y1
                    x1, y1 = max(0.0, x1), max(0.0, y1)
                    x2, y2 = min(float(f["w"]), x2), min(float(f["h"]), y2)
                    if x2 - x1 < 2 or y2 - y1 < 2:
                        continue
                    anns.append({"id": next_ann, "image_id": next_img, "category_id": CLASS_ID[b["cls"]],
                                 "bbox": [x1, y1, x2 - x1, y2 - y1], "area": (x2 - x1) * (y2 - y1), "iscrowd": 0})
                    next_ann += 1
                next_img += 1
        summary[f"{name} real frames"] = len(real)
        summary[f"{name} images"] = len(images)
        doc = {"images": images, "annotations": anns,
               "categories": [{"id": i, "name": n} for i, n in enumerate(CLASS_NAMES)]}
        (out / "annotations" / f"instances_{name}2017.json").write_text(json.dumps(doc))
    # The held-out lock frames, as a test set for banked-eval-hands. Samples
    # are labelled only when the model's reading already matched the hand
    # (prepare), so as test frames they would flatter every model.
    test = [cid for cid, s in split.items() if s == "test" and boxes.get(cid) and frames[cid]["event"] == "lock"]
    if test and args.testset:
        write_testset(work, boxes, frames, test, args.testset)
        summary["test frames"] = len(test)
    if args.valset:
        write_testset(work, boxes, frames, [cid for cid, s in split.items() if s == "val"], args.valset)
        summary["val frames (lock)"] = sum(1 for _ in args.valset.glob("*.jpg"))
    for k, v in summary.items():
        print(f"{k}: {v}")


def upside_down(work: Path, cid: str) -> Path:
    """The frame turned half a turn (WORK/images-180/), as the app reads a
    hand photographed from the other side; written once."""
    path = work / "images-180" / f"{cid}.jpg"
    if not path.exists():
        path.parent.mkdir(exist_ok=True)
        img = cv2.imread(str(work / "images" / f"{cid}.jpg"))
        cv2.imwrite(str(path), cv2.rotate(img, cv2.ROTATE_180), [cv2.IMWRITE_JPEG_QUALITY, 95])
    return path


def write_testset(work: Path, boxes, frames, ids, tdir: Path) -> None:
    """Lock frames among ids as a photos folder with labels.csv, for banked-eval-hands."""
    tdir.mkdir(parents=True, exist_ok=True)
    with (tdir / "labels.csv").open("w") as fh:
        fh.write("photo,layout,cards\n")
        for cid in sorted(ids):
            if not boxes.get(cid) or frames[cid]["event"] != "lock":
                continue
            img = cv2.imread(str(work / "images" / f"{cid}.jpg"))
            cv2.imwrite(str(tdir / f"{cid}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 95])
            cards = sorted({b["cls"] for b in boxes[cid] if b["cls"] != "back"}, key=CLASS_ID.get)
            fh.write(f"{cid}.jpg,overlapped,{' '.join(SPELLING[c] for c in cards) or '-'}\n")


def main(argv=None) -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("prepare")
    a.add_argument("captures", nargs="+", type=Path)
    a.add_argument("--out", type=Path, required=True)
    a.set_defaults(fn=prepare)
    s = sub.add_parser("sheet")
    s.add_argument("work", type=Path)
    s.add_argument("ids", nargs="+")
    s.add_argument("--all-scores", action="store_true", help="draw boxes down to 0.1 (orange under 0.5)")
    s.set_defaults(fn=sheet)
    t = sub.add_parser("split")
    t.add_argument("work", type=Path)
    t.add_argument("--day", required=True, help="the day whose hands are held out, e.g. 2026-12-18")
    t.add_argument("--every", type=int, default=4)
    t.add_argument("--offset", type=int, default=0)
    t.add_argument("--test", nargs="*", default=[], help="capture id prefixes whose groups are held out too")
    t.add_argument("--train", nargs="*", default=[], help="capture id prefixes whose groups are never held out")
    t.add_argument("--exclude", nargs="*", default=[], help="capture id prefixes left out of everything")
    t.set_defaults(fn=split)
    v = sub.add_parser("holdout")
    v.add_argument("work", type=Path)
    v.add_argument("--day", required=True)
    v.add_argument("--every", type=int, default=6)
    v.add_argument("--offset", type=int, default=0)
    v.set_defaults(fn=holdout)
    d = sub.add_parser("redetect")
    d.add_argument("work", type=Path)
    d.add_argument("model", type=Path, help="an .onnx export")
    d.add_argument("captures", nargs="+", type=Path)
    d.add_argument("--out", type=Path, required=True)
    d.add_argument("--events", nargs="*", default=[], help="only these events (lock, sample)")
    d.add_argument("--floor", type=float, default=0.05, help="the page's candidate floor")
    d.set_defaults(fn=redetect)
    b = sub.add_parser("build")
    b.add_argument("work", type=Path)
    b.add_argument("--synth", type=Path, required=True)
    b.add_argument("--repeat", type=int, default=4, help="times each real training frame is listed")
    b.add_argument("--out", type=Path, required=True)
    b.add_argument("--testset", type=Path, help="write the test frames here as a test set")
    b.add_argument("--valset", type=Path, help="write the val lock frames here, to choose an epoch on")
    b.add_argument("--turned-share", type=float, default=0.0,
                   help="share of each real frame's repeats turned upside down (default: %(default)s)")
    b.set_defaults(fn=build)
    q = sub.add_parser("quality")
    q.add_argument("work", type=Path)
    q.add_argument("--out", type=Path, required=True)
    q.set_defaults(fn=quality)
    args = p.parse_args(argv)
    args.fn(args)


if __name__ == "__main__":
    main()
