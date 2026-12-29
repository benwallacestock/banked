"""Checkpoints: the pretrained COCO weights and banked's own self-describing files."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path

import torch
from loguru import logger

from .classes import CLASS_NAMES
from .dataset import TRAINING_ROOT
from .exp import MODELS, build_model

RUNS_DIR = TRAINING_ROOT / "runs"


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def pretrained_weights(model: str = "nano") -> Path:
    """Download the COCO-trained YOLOX weights of this size once, and check their hash."""
    url, sha = MODELS[model]["url"], MODELS[model]["sha256"]
    path = RUNS_DIR / "pretrained" / f"yolox_{model}.pth"
    if not path.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        logger.info(f"downloading {url}")
        tmp = path.with_suffix(".part")
        urllib.request.urlretrieve(url, tmp)
        tmp.rename(path)
    digest = _sha256(path)
    if digest != sha:
        raise SystemExit(f"{path} has sha256 {digest}, expected {sha}; delete it and retry")
    return path


def load_pretrained(model: torch.nn.Module, path: Path) -> None:
    """Load COCO weights, skipping the class layers whose shape differs (80 vs 23 classes)."""
    # The official file also holds optimizer state, so it needs the full
    # unpickler. Only pass files you trust (the COCO file is hash-checked).
    ckpt = torch.load(path, map_location="cpu", weights_only=False)
    weights = ckpt.get("model", ckpt)
    own = model.state_dict()
    keep = {k: v for k, v in weights.items() if k in own and own[k].shape == v.shape}
    skipped = sorted(k for k in own if k not in keep)
    model.load_state_dict(keep, strict=False)
    logger.info(f"loaded {len(keep)} tensors from {path.name}; kept initial values for {len(skipped)}: {', '.join(skipped)}")


def save_checkpoint(path: Path, model: torch.nn.Module, meta: dict, extra: dict | None = None) -> None:
    state = {
        "model": {k: v.detach().cpu() for k, v in model.state_dict().items()},
        "meta": {"class_names": list(CLASS_NAMES), **meta},
    }
    if extra:
        state.update(extra)
    tmp = path.with_suffix(".tmp")
    torch.save(state, tmp)
    tmp.rename(path)


def load_checkpoint(path: str | Path, device: torch.device | str = "cpu") -> tuple[torch.nn.Module, dict]:
    """Load a banked checkpoint for inference. Returns (model in eval mode, meta)."""
    ckpt = torch.load(path, map_location="cpu", weights_only=True)
    meta = ckpt["meta"]
    if list(meta["class_names"]) != list(CLASS_NAMES):
        raise SystemExit(f"{path}: its class list differs from docs/classes.md")
    # Checkpoints from before Tiny have no "model": they are all Nano.
    model = build_model(len(CLASS_NAMES), meta.get("model", "nano"))
    model.load_state_dict(ckpt["model"])
    model.to(device).eval()
    model.head.decode_in_inference = True
    return model, meta
