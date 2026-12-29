"""YOLOX-Nano (or -Tiny) experiment for the 23 banked card classes."""

from __future__ import annotations

import random

import torch
import torch.nn as nn
from yolox.exp import Exp

from .classes import NUM_CLASSES

# Each size: depth, width, depthwise convolutions, and the COCO weights to start from.
MODELS = {
    "nano": dict(depth=0.33, width=0.25, depthwise=True,
                 url="https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.pth",
                 sha256="cd28f55fbbc1829f99d9ac9b38a16d259a22889739c8728ea877610201feff7b"),
    "tiny": dict(depth=0.33, width=0.375, depthwise=False,
                 url="https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.pth",
                 sha256="9de513de589ac98bb92d3bca53b5af7b9acfa9b0bacb831f7999d0f7afaee8f0"),
}
PRETRAINED_URL = MODELS["nano"]["url"]
PRETRAINED_SHA256 = MODELS["nano"]["sha256"]


def parse_size(text: str) -> tuple[int, int]:
    """'640x384' (width x height) or '640' (square) -> (height, width)."""
    parts = text.lower().replace("×", "x").split("x")
    if len(parts) == 1:
        w = h = int(parts[0])
    elif len(parts) == 2:
        w, h = int(parts[0]), int(parts[1])
    else:
        raise ValueError(f"size {text!r} should look like 640x384 or 640")
    if w % 32 or h % 32:
        raise ValueError(f"size {text!r}: width and height must be multiples of 32")
    return h, w


def build_model(num_classes: int = NUM_CLASSES, model: str = "nano") -> nn.Module:
    """YOLOX-Nano (depth 0.33, width 0.25, depthwise convolutions) or YOLOX-Tiny
    (depth 0.33, width 0.375, ordinary convolutions)."""
    from yolox.models import YOLOPAFPN, YOLOX, YOLOXHead

    m = MODELS[model]
    in_channels = [256, 512, 1024]
    backbone = YOLOPAFPN(m["depth"], m["width"], in_channels=in_channels, act="silu", depthwise=m["depthwise"])
    head = YOLOXHead(num_classes, m["width"], in_channels=in_channels, act="silu", depthwise=m["depthwise"])
    model = YOLOX(backbone, head)
    for m in model.modules():
        if isinstance(m, nn.BatchNorm2d):
            m.eps = 1e-3
            m.momentum = 0.03
    model.head.initialize_biases(1e-2)
    return model


class BankedNanoExp(Exp):
    """Fine-tuning defaults. Each attribute is a YOLOX Exp setting."""

    def __init__(self, data_dir, input_size=(384, 640), max_epoch=60, multiscale=2, model="nano"):
        super().__init__()
        self.num_classes = NUM_CLASSES
        self.model_name = model
        self.depth, self.width = MODELS[model]["depth"], MODELS[model]["width"]
        self.data_dir = str(data_dir)
        self.input_size = tuple(input_size)  # (height, width)
        self.test_size = tuple(input_size)
        self.multiscale_range = multiscale  # +-N steps of 32 px on the height, 0 = off

        # Augmentation. Cards are never seen mirrored, so no flips. The
        # generator already varies layout, camera and lighting; mosaic adds
        # scale variety, mixup (blended images) does not suit a nano model.
        self.mosaic_prob = 0.5
        self.mosaic_scale = (0.5, 1.5)
        self.enable_mixup = False
        self.mixup_prob = 0.0
        self.flip_prob = 0.0
        self.hsv_prob = 1.0
        self.degrees = 10.0
        self.translate = 0.1
        self.shear = 2.0

        # Schedule. lr = basic_lr_per_img * batch size (0.005 at batch 32).
        self.max_epoch = max_epoch
        self.warmup_epochs = 3
        self.no_aug_epochs = 10
        self.basic_lr_per_img = 0.01 / 64.0
        self.min_lr_ratio = 0.05
        self.weight_decay = 5e-4
        self.momentum = 0.9
        self.ema = True

        self.test_conf = 0.001
        self.nmsthre = 0.65

    def fit_schedule(self) -> None:
        """Shrink warm-up and no-augmentation epochs so short runs still work."""
        self.warmup_epochs = max(1, min(self.warmup_epochs, self.max_epoch // 4 or 1))
        self.no_aug_epochs = min(self.no_aug_epochs, max(0, (self.max_epoch - self.warmup_epochs) // 2))

    def get_model(self):
        if getattr(self, "model", None) is None:
            self.model = build_model(self.num_classes, self.model_name)
        return self.model

    def get_dataset(self, cache: bool = False, cache_type: str = "ram"):
        from yolox.data import TrainTransform

        from .dataset import BankedDataset

        return BankedDataset(
            self.data_dir, "train", self.input_size,
            preproc=TrainTransform(max_labels=50, flip_prob=self.flip_prob, hsv_prob=self.hsv_prob),
        )

    def get_data_loader(self, batch_size, num_workers, seed=0):
        from yolox.data import (
            DataLoader,
            InfiniteSampler,
            MosaicDetection,
            TrainTransform,
            YoloBatchSampler,
            worker_init_reset_seed,
        )

        dataset = MosaicDetection(
            dataset=self.get_dataset(),
            mosaic=True,
            img_size=self.input_size,
            preproc=TrainTransform(max_labels=120, flip_prob=self.flip_prob, hsv_prob=self.hsv_prob),
            degrees=self.degrees,
            translate=self.translate,
            mosaic_scale=self.mosaic_scale,
            mixup_scale=self.mixup_scale,
            shear=self.shear,
            enable_mixup=self.enable_mixup,
            mosaic_prob=self.mosaic_prob,
            mixup_prob=self.mixup_prob,
        )
        sampler = InfiniteSampler(len(dataset), seed=seed)
        batch_sampler = YoloBatchSampler(sampler=sampler, batch_size=batch_size, drop_last=False, mosaic=True)
        loader = DataLoader(
            dataset,
            batch_sampler=batch_sampler,
            num_workers=num_workers,
            pin_memory=False,
            worker_init_fn=worker_init_reset_seed,
            persistent_workers=num_workers > 0,
        )
        return loader, len(dataset)

    def random_resize(self) -> tuple[int, int]:
        """A random training size near input_size, keeping its aspect ratio."""
        h, w = self.input_size
        if not self.multiscale_range:
            return h, w
        step = random.randint(h // 32 - self.multiscale_range, h // 32 + self.multiscale_range)
        return 32 * step, 32 * int(step * w / h)

    def get_eval_dataset(self, **kwargs):
        from yolox.data import ValTransform

        from .dataset import BankedDataset

        return BankedDataset(self.data_dir, "val", self.test_size, preproc=ValTransform(legacy=False))


def lr_scheduler(exp: BankedNanoExp, lr: float, iters_per_epoch: int):
    from yolox.utils import LRScheduler

    return LRScheduler(
        exp.scheduler,
        lr,
        iters_per_epoch,
        exp.max_epoch,
        warmup_epochs=exp.warmup_epochs,
        warmup_lr_start=exp.warmup_lr,
        no_aug_epochs=exp.no_aug_epochs,
        min_lr_ratio=exp.min_lr_ratio,
    )


def select_device(name: str = "auto") -> torch.device:
    if name == "auto":
        name = "mps" if torch.backends.mps.is_available() else "cpu"
    if name == "mps" and not torch.backends.mps.is_available():
        raise SystemExit("MPS is not available on this machine; use --device cpu")
    return torch.device(name)
