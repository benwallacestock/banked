"""Single-frame inference, shared by the hand evaluation and the export check.

Model contract (the same for the PyTorch checkpoint and the ONNX export, and
what the browser must reproduce):

- input: float32 [1, 3, H, W], BGR channel order, values 0-255 (no
  normalisation). The photo is scaled by r = min(H / h, W / w), placed at the
  top left, and the rest padded with grey 114 ("letterbox").
- output: float32 [1, N, 5 + 23]. Per anchor: centre x, centre y, width,
  height (pixels of the model input), objectness, then 23 class
  probabilities. Sigmoids are already applied. Divide boxes by r to get photo
  pixels.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .classes import CLASS_NAMES


@dataclass(frozen=True)
class Detection:
    cls: str
    score: float
    box: tuple[float, float, float, float]  # x1, y1, x2, y2 in photo pixels


def read_image(path: str | Path) -> np.ndarray:
    """Read a photo as BGR, applying its EXIF rotation."""
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        hint = " (convert HEIC to JPEG first, see README)" if str(path).lower().endswith((".heic", ".heif")) else ""
        raise ValueError(f"could not read image {path}{hint}")
    return img


def letterbox(img: np.ndarray, size_hw: tuple[int, int]) -> tuple[np.ndarray, float]:
    """Photo -> model input [1, 3, H, W] float32, and the scale factor r."""
    h, w = size_hw
    r = min(h / img.shape[0], w / img.shape[1])
    nh, nw = int(img.shape[0] * r), int(img.shape[1] * r)
    canvas = np.full((h, w, 3), 114, dtype=np.uint8)
    canvas[:nh, :nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
    return np.ascontiguousarray(canvas.transpose(2, 0, 1)[None], dtype=np.float32), r


def best_per_class(pred: np.ndarray, ratio: float = 1.0, conf: float = 0.5) -> dict[str, Detection]:
    """Keep the single best detection of each card class scoring at least conf.

    Each anchor votes for its most likely class only (score = objectness x that
    class's probability), as in YOLOX's own post-processing, so one card cannot
    count as two classes. No NMS is needed: only one box per class survives.
    """
    pred = np.asarray(pred, dtype=np.float32).reshape(-1, 5 + len(CLASS_NAMES))
    cls_ids = pred[:, 5:].argmax(axis=1)
    scores = pred[:, 4] * pred[np.arange(len(pred)), 5 + cls_ids]
    best: dict[str, Detection] = {}
    for c in np.unique(cls_ids[scores >= conf]):
        idx = np.flatnonzero(cls_ids == c)
        i = idx[scores[idx].argmax()]
        cx, cy, bw, bh = pred[i, :4] / ratio
        best[CLASS_NAMES[c]] = Detection(
            CLASS_NAMES[c], float(scores[i]), (cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2)
        )
    return best


class TorchDetector:
    def __init__(self, ckpt_path: str | Path, device="cpu"):
        import torch

        from .model_io import load_checkpoint

        self.torch = torch
        self.device = device
        self.model, meta = load_checkpoint(ckpt_path, device)
        self.size_hw = tuple(meta["input_size"])

    def raw(self, x: np.ndarray) -> np.ndarray:
        with self.torch.no_grad():
            out = self.model(self.torch.from_numpy(x).to(self.device))
        return out.float().cpu().numpy()

    def __call__(self, img: np.ndarray) -> tuple[np.ndarray, float]:
        x, r = letterbox(img, self.size_hw)
        return self.raw(x)[0], r


class OnnxDetector:
    def __init__(self, onnx_path: str | Path):
        import onnxruntime as ort

        self.session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
        inp = self.session.get_inputs()[0]
        self.input_name = inp.name
        self.size_hw = tuple(inp.shape[2:4])

    def raw(self, x: np.ndarray) -> np.ndarray:
        return self.session.run(None, {self.input_name: x})[0].astype(np.float32)

    def __call__(self, img: np.ndarray) -> tuple[np.ndarray, float]:
        x, r = letterbox(img, self.size_hw)
        return self.raw(x)[0], r


def load_detector(path: str | Path, device="cpu"):
    """A .pth checkpoint runs in PyTorch, a .onnx file in onnxruntime (CPU)."""
    path = Path(path)
    if path.suffix == ".onnx":
        return OnnxDetector(path)
    return TorchDetector(path, device)
