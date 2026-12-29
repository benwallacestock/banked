"""`banked-gen negatives`: photos with none of the cards in them, for a false-positive test.

Fills training/testset-negative/ with images the generator never draws from:

- the COCO images held back in prepared/index.json (`banked-gen external`),
- the web photos marked `holdout` in data/external/web/manifest.csv,
- crops of the game box from raw photos that were not cut out as clutter assets, by the
  rectangles in assets/negatives/box_crops.csv (chosen by eye to leave out every card
  in the photo).

negatives.csv lists each image with where it came from and its licence.
"""

import csv
import json
import shutil
from dataclasses import dataclass, field
from pathlib import Path

import cv2

from .external import read_web_manifest

FIELDS = ["photo", "source", "origin", "license", "creator", "url"]


@dataclass
class NegativesReport:
    written: dict[str, int] = field(default_factory=dict)
    missing: list[str] = field(default_factory=list)


def write_negatives(external_dir: Path, raw_dir: Path, box_crops: Path, out_dir: Path) -> NegativesReport:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.iterdir():
        if old.is_file() and (old.suffix.lower() == ".jpg" or old.name == "negatives.csv"):
            old.unlink()
    report = NegativesReport()
    rows = []

    index_path = Path(external_dir) / "prepared" / "index.json"
    if index_path.is_file():
        holdout = json.loads(index_path.read_text())["holdout"]
        for rel in holdout["coco"]:
            name = f"coco_{Path(rel).name}"
            shutil.copyfile(Path(external_dir) / rel, out_dir / name)
            rows.append({"photo": name, "source": "coco", "origin": rel, "license": "COCO val2017 (Flickr, per image)",
                         "creator": "", "url": ""})
        web = {f"web/images/{r['file']}": r for r in read_web_manifest(Path(external_dir) / "web" / "manifest.csv")}
        for rel in holdout["web"]:
            r = web[rel]
            name = f"web_{Path(rel).name}"
            shutil.copyfile(Path(external_dir) / rel, out_dir / name)
            licence = f"CC {r['license'].upper()} {r['license_version']}".replace("CC CC0", "CC0")
            rows.append({"photo": name, "source": "web", "origin": rel, "license": licence,
                         "creator": r["creator"], "url": r["landing"] or r["url"]})
    else:
        report.missing.append(f"{index_path} (run `banked-gen external`): no COCO or web images")

    if Path(box_crops).is_file():
        with open(box_crops, newline="") as f:
            crops = list(csv.DictReader(f))
        for c in crops:
            path = Path(raw_dir) / c["photo"]
            img = cv2.imread(str(path), cv2.IMREAD_COLOR)
            if img is None:
                report.missing.append(str(path))
                continue
            x0, y0, x1, y1 = (int(c[k]) for k in ("x0", "y0", "x1", "y1"))
            name = f"box_{Path(c['photo']).stem}.jpg"
            cv2.imwrite(str(out_dir / name), img[y0:y1, x0:x1], [cv2.IMWRITE_JPEG_QUALITY, 92])
            rows.append({"photo": name, "source": "box", "origin": f"data/raw/{c['photo']} [{x0}:{x1}, {y0}:{y1}]",
                         "license": "own photo", "creator": "", "url": ""})
    else:
        report.missing.append(str(box_crops))

    with open(out_dir / "negatives.csv", "w", newline="") as f:
        w = csv.DictWriter(f, FIELDS)
        w.writeheader()
        w.writerows(rows)
    for r in rows:
        report.written[r["source"]] = report.written.get(r["source"], 0) + 1
    return report
