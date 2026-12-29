"""Export a checkpoint to ONNX for onnxruntime-web, in half precision, and check it.

Usage: uv run banked-export runs/<name>/best.pth [--images DIR] [--out DIR]

Writes, next to the checkpoint unless --out is given:

    banked-nano.onnx        float16 weights and maths, float32 input and output (the browser file)
    banked-nano.fp32.onnx   the same model in float32, for reference
    banked-nano.json        what the browser needs: input size, channel order, classes, output layout

Then runs both ONNX files with onnxruntime (CPU) and the checkpoint with
PyTorch on a few images, and compares their detections.
"""

from __future__ import annotations

import argparse
import json
import warnings
from pathlib import Path

import numpy as np
import onnx
import torch
from loguru import logger

from .classes import CLASS_NAMES
from .dataset import DEFAULT_DATA, REPO_ROOT
from .detect import OnnxDetector, TorchDetector, best_per_class, letterbox, read_image
from .model_io import load_checkpoint

IMAGE_SUFFIXES = (".jpg", ".jpeg", ".png", ".webp", ".bmp")


class FixedSizeDecode(torch.nn.Module):
    """The model with YOLOX's box decoding, its anchor grid baked in for one input size.

    YOLOX builds the grid at run time from the feature map shapes and casts it
    to float. That Cast breaks the float16 conversion (the converter retypes
    its output but not its target type, and onnxruntime refuses the model), so
    the exported graph uses a precomputed constant grid instead. The output is
    the same as the checkpoint's own decode.
    """

    def __init__(self, model: torch.nn.Module, h: int, w: int):
        super().__init__()
        self.model = model
        model.head.decode_in_inference = False
        grids, strides = [], []
        for stride in model.head.strides:
            ys, xs = torch.meshgrid(torch.arange(h // stride), torch.arange(w // stride), indexing="ij")
            grids.append(torch.stack((xs, ys), 2).reshape(1, -1, 2))
            strides.append(torch.full((1, grids[-1].shape[1], 1), stride))
        self.register_buffer("grids", torch.cat(grids, 1).float())
        self.register_buffer("strides", torch.cat(strides, 1).float())

    def forward(self, x):
        out = self.model(x)
        return torch.cat(
            [(out[..., :2] + self.grids) * self.strides, torch.exp(out[..., 2:4]) * self.strides, out[..., 4:]],
            dim=-1,
        )


def export_fp32(ckpt: Path, path: Path, opset: int, size: tuple[int, int] | None = None) -> tuple[int, int]:
    model, meta = load_checkpoint(ckpt, "cpu")
    h, w = size or meta["input_size"]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        torch.onnx.export(
            FixedSizeDecode(model, h, w).eval(), torch.zeros(1, 3, h, w), str(path), opset_version=opset,
            input_names=["images"], output_names=["output"], dynamo=False,
        )
    onnx.checker.check_model(onnx.load(str(path)))
    return h, w


def convert_fp16(src: Path, dst: Path) -> None:
    from onnxconverter_common import float16

    warnings.filterwarnings("ignore", message=".*will be truncated to.*")
    model = float16.convert_float_to_float16(onnx.load(str(src)), keep_io_types=True)
    onnx.checker.check_model(model)
    onnx.save(model, str(dst))


def repo_relative(p: Path) -> str:
    """The path from the repo root when inside it, so the sidecar names no home folder."""
    p = Path(p).resolve()
    return p.relative_to(REPO_ROOT).as_posix() if p.is_relative_to(REPO_ROOT) else p.name


def write_sidecar(path: Path, ckpt: Path, h: int, w: int, meta: dict) -> None:
    info = {
        "model": f"YOLOX-{meta.get('model', 'nano').title()}",
        "file": path.with_suffix(".onnx").name,
        "input": {
            "name": "images", "shape": [1, 3, h, w], "dtype": "float32",
            "channels": "BGR", "range": "0-255, no normalisation",
            "resize": "scale by r = min(H/h, W/w), place top-left, pad with 114",
        },
        "output": {
            "name": "output", "shape": [1, "anchors", 5 + len(CLASS_NAMES)], "dtype": "float32",
            "layout": "cx, cy, w, h (input pixels; divide by r), objectness, 23 class probabilities (sigmoids applied)",
            "score": "objectness x probability of the anchor's top class",
        },
        "classes": list(CLASS_NAMES),
        "checkpoint": repo_relative(ckpt),
        "val_ap50_95": meta.get("ap50_95"),
        "epoch": meta.get("epoch"),
    }
    path.write_text(json.dumps(info, indent=2) + "\n")


def sample_images(folder: Path | None, data: Path, n: int) -> list[Path]:
    if folder is None:
        for candidate in (data / "val2017", data / "val"):
            if candidate.is_dir():
                folder = candidate
                break
        else:
            return []
    files = sorted(p for p in folder.iterdir() if p.suffix.lower() in IMAGE_SUFFIXES)
    return files[:: max(1, len(files) // n)][:n]


def _iou(a, b) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def compare(name: str, ref: TorchDetector, other: OnnxDetector, images: list[Path], conf: float) -> bool:
    """Compare raw outputs and best-per-class detections. Returns True when they agree."""
    # A detection within this margin of the threshold may fall either side of
    # it after float16 rounding, so only firm detections must agree. Their
    # boxes must overlap with IoU 0.9 or more.
    margin = 0.03
    ok = True
    max_score_diff, min_iou, max_box_diff = 0.0, 1.0, 0.0
    for path in images:
        img = read_image(path)
        x, r = letterbox(img, ref.size_hw)
        a, b = ref.raw(x)[0], other.raw(x)[0]
        scores_a = a[:, 4:5] * a[:, 5:]
        scores_b = b[:, 4:5] * b[:, 5:]
        max_score_diff = max(max_score_diff, float(np.abs(scores_a - scores_b).max()))
        confident = scores_a.max(axis=1) >= 0.1  # ignore boxes of empty background anchors
        if confident.any():
            max_box_diff = max(max_box_diff, float(np.abs(a[confident, :4] - b[confident, :4]).max()))
        da, db = best_per_class(a, r, conf), best_per_class(b, r, conf)
        firm_a = {c for c, d in da.items() if d.score >= conf + margin}
        firm_b = {c for c, d in db.items() if d.score >= conf + margin}
        if not firm_a <= set(db) or not firm_b <= set(da):
            ok = False
            logger.warning(f"{name} {path.name}: PyTorch {sorted(da)} vs ONNX {sorted(db)}")
        for c in firm_a & firm_b:
            iou = _iou(da[c].box, db[c].box)
            min_iou = min(min_iou, iou)
            if iou < 0.9:
                ok = False
                logger.warning(
                    f"{name} {path.name}: {c} boxes differ (IoU {iou:.2f}, scores {da[c].score:.2f} / {db[c].score:.2f})"
                )
        n_same = len(set(da) & set(db))
        logger.info(f"{name} {path.name}: {len(da)} cards (PyTorch) / {len(db)} (ONNX), {n_same} in common")
    logger.info(
        f"{name} vs PyTorch on {len(images)} images: max score difference {max_score_diff:.4f}, "
        f"max box difference (anchors scoring 0.1+) {max_box_diff:.2f} px, min IoU of firm detections {min_iou:.3f} "
        f"-> {'MATCH' if ok else 'MISMATCH'}"
    )
    return ok


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("checkpoint", type=Path)
    p.add_argument("--out", type=Path, help="output folder (default: export/ beside the checkpoint)")
    p.add_argument("--images", type=Path, help="images for the check (default: val images of the dataset it was trained on)")
    p.add_argument("--check-images", type=int, default=8)
    p.add_argument("--conf", type=float, default=0.5, help="threshold for the detection comparison")
    p.add_argument("--opset", type=int, default=17)
    p.add_argument(
        "--size", help="input WxH other than the trained size, multiples of 32 (the network is fully convolutional); "
        "the PyTorch check is skipped, so score the export on the test sets",
    )
    args = p.parse_args(argv)
    size = None
    if args.size:
        w, h = (int(v) for v in args.size.lower().split("x"))
        if w % 32 or h % 32:
            raise SystemExit("--size: width and height must be multiples of 32")
        size = (h, w)

    out = args.out or args.checkpoint.parent / "export"
    out.mkdir(parents=True, exist_ok=True)
    fp32, fp16 = out / "banked-nano.fp32.onnx", out / "banked-nano.onnx"

    h, w = export_fp32(args.checkpoint, fp32, args.opset, size)
    convert_fp16(fp32, fp16)
    _, meta = load_checkpoint(args.checkpoint)
    write_sidecar(out / "banked-nano.json", args.checkpoint, h, w, meta)
    for f in (fp16, fp32):
        logger.info(f"{f}: {f.stat().st_size / 1e6:.2f} MB ({f.stat().st_size:,} bytes)")

    if size:
        logger.info(f"exported at {w}x{h}, not the trained size: no PyTorch check")
        return
    images = sample_images(args.images, Path(meta.get("data", DEFAULT_DATA)), args.check_images)
    if not images:
        logger.warning("no images for the ONNX check; pass --images")
        return
    ref = TorchDetector(args.checkpoint, "cpu")
    ok32 = compare("fp32 ONNX", ref, OnnxDetector(fp32), images, args.conf)
    ok16 = compare("fp16 ONNX", ref, OnnxDetector(fp16), images, args.conf)
    logger.info(f"check: fp32 {'MATCH' if ok32 else 'MISMATCH'}, fp16 {'MATCH' if ok16 else 'MISMATCH'}")
    if not (ok32 and ok16):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
