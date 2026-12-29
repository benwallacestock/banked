"""COCO mAP on the synthetic val split: a sanity check that training worked.

Usage: uv run banked-map runs/<name>/best.pth [--data ../generator/out]
"""

from __future__ import annotations

import argparse
import contextlib
import io
from pathlib import Path

import torch
from loguru import logger
from pycocotools.cocoeval import COCOeval

from .classes import CLASS_NAMES
from .dataset import DEFAULT_DATA


@torch.no_grad()
def evaluate_map(model, dataset, device, batch_size=32, conf=0.001, nms=0.65) -> dict:
    """Run the model over a BankedDataset (with ValTransform) and score it with pycocotools."""
    from yolox.utils import postprocess

    was_training = model.training
    model.eval()
    model.head.decode_in_inference = True
    loader = torch.utils.data.DataLoader(dataset, batch_size=batch_size, shuffle=False, num_workers=0)
    test_h, test_w = dataset.img_size
    dets = []
    for imgs, _, info_imgs, ids in loader:
        out = model(imgs.to(device)).float().cpu()
        out = postprocess(out, len(CLASS_NAMES), conf, nms)
        for o, h, w, img_id in zip(out, info_imgs[0], info_imgs[1], ids):
            if o is None:
                continue
            r = min(test_h / float(h), test_w / float(w))
            boxes = o[:, :4].numpy() / r
            scores = (o[:, 4] * o[:, 5]).numpy()
            for (x1, y1, x2, y2), s, c in zip(boxes, scores, o[:, 6].int().tolist()):
                dets.append({
                    "image_id": int(img_id), "category_id": c,
                    "bbox": [float(x1), float(y1), float(x2 - x1), float(y2 - y1)], "score": float(s),
                })
    model.train(was_training)

    result = {"ap50_95": 0.0, "ap50": 0.0, "per_class": {}, "text": "no detections"}
    if not dets:
        return result
    gt = dataset.coco
    with contextlib.redirect_stdout(io.StringIO()) as buf:
        ev = COCOeval(gt, gt.loadRes(dets), "bbox")
        ev.evaluate()
        ev.accumulate()
        ev.summarize()
    result["text"] = "\n".join(line for line in buf.getvalue().splitlines() if "Average" in line)
    result["ap50_95"], result["ap50"] = float(ev.stats[0]), float(ev.stats[1])
    precision = ev.eval["precision"]  # [iou, recall, class, area, maxdets]
    for k, cat_id in enumerate(ev.params.catIds):
        p = precision[:, :, k, 0, -1]
        if (p > -1).any():
            result["per_class"][CLASS_NAMES[cat_id]] = float(p[p > -1].mean())
    return result


def format_map(result: dict) -> str:
    lines = [result["text"], "", "AP50:95 per class:"]
    row = []
    for name in CLASS_NAMES:
        ap = result["per_class"].get(name)
        row.append(f"{name:>13} {'  n/a' if ap is None else f'{ap:5.3f}'}")
        if len(row) == 4:
            lines.append("  ".join(row))
            row = []
    if row:
        lines.append("  ".join(row))
    return "\n".join(lines)


def main(argv=None):
    from .dataset import BankedDataset
    from .exp import select_device
    from .model_io import load_checkpoint
    from yolox.data import ValTransform

    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("checkpoint", type=Path)
    p.add_argument("--data", type=Path, default=DEFAULT_DATA, help="dataset folder holding val/")
    p.add_argument("--split", default="val")
    p.add_argument("--device", default="auto", help="auto, mps or cpu")
    p.add_argument("--batch", type=int, default=32)
    args = p.parse_args(argv)

    device = select_device(args.device)
    model, meta = load_checkpoint(args.checkpoint, device)
    dataset = BankedDataset(args.data, args.split, tuple(meta["input_size"]), preproc=ValTransform(legacy=False))
    result = evaluate_map(model, dataset, device, args.batch)
    logger.info(f"{args.split}: AP50:95 {result['ap50_95']:.3f}, AP50 {result['ap50']:.3f}")
    print(format_map(result))


if __name__ == "__main__":
    main()
