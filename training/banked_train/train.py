"""Fine-tune YOLOX-Nano (COCO weights) on the generator's dataset.

Usage: uv run banked-train [--data ../generator/out] [--epochs 60] [--batch 32] [--size 640x384]

Writes runs/<name>/: train.log, metrics.csv, latest.pth (for --resume) and
best.pth (best val AP50:95, EMA weights; the file to export and evaluate).
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import random
import time
import warnings
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
from loguru import logger

from .classes import CLASS_NAMES
from .coco_eval import evaluate_map, format_map
from .dataset import DEFAULT_DATA
from .exp import BankedNanoExp, lr_scheduler, parse_size, select_device
from .model_io import RUNS_DIR, load_pretrained, pretrained_weights, save_checkpoint

LOSSES = ("total_loss", "iou_loss", "conf_loss", "cls_loss", "l1_loss", "num_fg")


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--data", type=Path, default=DEFAULT_DATA, help="folder holding train/ and val/ (default: %(default)s)")
    p.add_argument("--out", type=Path, default=RUNS_DIR, help="runs folder (default: %(default)s)")
    p.add_argument("--name", help="run name (default: nano-<size>-<date-time>)")
    p.add_argument("--epochs", type=int, default=60)
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--size", default="640x384", help="input width x height, or 640 for square (default: %(default)s)")
    p.add_argument("--model", choices=["nano", "tiny"], default="nano", help="YOLOX size (default: %(default)s)")
    p.add_argument("--weights", default="coco", help="'coco' (pretrained YOLOX of --model's size, downloaded once), 'none', or a .pth path")
    p.add_argument("--resume", type=Path, help="continue from a latest.pth")
    p.add_argument("--device", default="auto", help="auto (MPS if available, else CPU), mps or cpu")
    p.add_argument("--workers", type=int, default=min(8, max(0, (os.cpu_count() or 2) - 2)), help="data loader processes")
    p.add_argument("--eval-every", type=int, default=5, help="epochs between val mAP checks (always after the last)")
    p.add_argument("--keep-evals", action="store_true",
                   help="also save the weights at every val check as epoch-NN.pth, to choose one on real photos later")
    p.add_argument("--warmup-epochs", type=int, default=3)
    p.add_argument("--no-aug-epochs", type=int, default=10, help="final epochs without mosaic, with L1 loss")
    p.add_argument("--mosaic-prob", type=float, default=0.5)
    p.add_argument("--multiscale", type=int, default=2, help="vary the height by up to N x 32 px while training; 0 = off")
    p.add_argument("--max-iters", type=int, help="stop each epoch after this many iterations (for quick tests)")
    p.add_argument("--seed", type=int, default=0)
    return p.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    warnings.filterwarnings("ignore", message=".*torch.cuda.amp.autocast.*")
    size_hw = parse_size(args.size)
    name = args.name or f"{args.model}-{size_hw[1]}x{size_hw[0]}-{time.strftime('%Y%m%d-%H%M')}"
    run_dir = args.out / name
    run_dir.mkdir(parents=True, exist_ok=True)
    logger.add(run_dir / "train.log")
    (run_dir / "args.json").write_text(json.dumps({k: str(v) for k, v in vars(args).items()}, indent=2))

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = select_device(args.device)

    exp = BankedNanoExp(args.data, size_hw, args.epochs, args.multiscale, args.model)
    exp.warmup_epochs, exp.no_aug_epochs, exp.mosaic_prob = args.warmup_epochs, args.no_aug_epochs, args.mosaic_prob
    exp.fit_schedule()
    model = exp.get_model()

    start_epoch, resume = 0, None
    if args.resume:
        resume = torch.load(args.resume, map_location="cpu", weights_only=True)
        model.load_state_dict(resume["train_model"])
        start_epoch = resume["epoch"]
        logger.info(f"resuming {args.resume} after epoch {start_epoch}")
    elif args.weights == "coco":
        load_pretrained(model, pretrained_weights(args.model))
        logger.info(f"starting from COCO YOLOX-{args.model.title()} weights (class layers re-initialised for 23 classes)")
    elif args.weights != "none":
        load_pretrained(model, Path(args.weights))
    model.to(device).train()

    from yolox.utils import ModelEMA

    loader, n_images = exp.get_data_loader(args.batch, args.workers, args.seed)
    iters_per_epoch = math.ceil(n_images / args.batch)
    if args.max_iters:
        iters_per_epoch = min(iters_per_epoch, args.max_iters)
    optimizer = exp.get_optimizer(args.batch)
    base_lr = exp.basic_lr_per_img * args.batch
    scheduler = lr_scheduler(exp, base_lr, iters_per_epoch)
    ema = ModelEMA(model, 0.9998)
    ema.updates = iters_per_epoch * start_epoch
    best_ap = -1.0
    if resume:
        optimizer.load_state_dict(resume["optimizer"])
        ema.ema.load_state_dict(resume["model"])
        best_ap = resume["meta"].get("best_ap50_95", -1.0)
    val_dataset = exp.get_eval_dataset()

    logger.info(
        f"device {device}, {n_images} train images, batch {args.batch}, {iters_per_epoch} iters/epoch, "
        f"input {size_hw[1]}x{size_hw[0]} (w x h), epochs {exp.max_epoch} "
        f"(warm-up {exp.warmup_epochs}, last {exp.no_aug_epochs} without mosaic), lr {base_lr:g}, workers {args.workers}"
    )

    metrics_path = run_dir / "metrics.csv"
    fields = ["epoch", "lr", *LOSSES, "epoch_s", "data_wait_s", "img_per_s", "ap50_95", "ap50"]
    if not metrics_path.exists():
        with metrics_path.open("w", newline="") as f:
            csv.writer(f).writerow(fields)

    meta = {"input_size": list(size_hw), "data": str(args.data), "batch": args.batch, "epochs": exp.max_epoch,
            "model": args.model}
    data_iter = iter(loader)
    input_size = exp.input_size
    epoch_times = []
    t_start = time.perf_counter()

    for epoch in range(start_epoch, exp.max_epoch):
        if epoch >= exp.max_epoch - exp.no_aug_epochs and not model.head.use_l1:
            loader.close_mosaic()
            model.head.use_l1 = True
            logger.info("mosaic off, L1 loss on for the final epochs")

        sums: dict[str, float] = defaultdict(float)
        data_wait = 0.0
        t_epoch = time.perf_counter()
        lr = optimizer.param_groups[0]["lr"]
        for i in range(iters_per_epoch):
            t0 = time.perf_counter()
            inps, targets, _, _ = next(data_iter)
            data_wait += time.perf_counter() - t0

            inps, targets = inps.to(device), targets.to(device)
            targets.requires_grad = False
            inps, targets = exp.preprocess(inps, targets, input_size)
            outputs = model(inps, targets)

            optimizer.zero_grad()
            outputs["total_loss"].backward()
            optimizer.step()
            ema.update(model)

            progress = epoch * iters_per_epoch + i + 1
            lr = scheduler.update_lr(progress)
            for group in optimizer.param_groups:
                group["lr"] = lr
            losses = {k: float(outputs[k].detach()) if torch.is_tensor(outputs[k]) else float(outputs[k]) for k in LOSSES}
            for k in LOSSES:
                sums[k] += losses[k]
            if exp.multiscale_range and progress % 10 == 0:
                input_size = exp.random_resize()

            if (i + 1) % 10 == 0 or i + 1 == iters_per_epoch:
                elapsed = time.perf_counter() - t_epoch
                logger.info(
                    f"epoch {epoch + 1}/{exp.max_epoch} iter {i + 1}/{iters_per_epoch} "
                    f"loss {losses['total_loss']:.3f} (iou {losses['iou_loss']:.3f} "
                    f"obj {losses['conf_loss']:.3f} cls {losses['cls_loss']:.3f}) "
                    f"lr {lr:.2e} size {input_size[1]}x{input_size[0]} {(i + 1) * args.batch / elapsed:.1f} img/s"
                )

        if device.type == "mps":
            torch.mps.synchronize()
        epoch_s = time.perf_counter() - t_epoch
        epoch_times.append(epoch_s)
        n_seen = iters_per_epoch * args.batch
        row = {
            "epoch": epoch + 1, "lr": f"{lr:.3e}",
            **{k: f"{sums[k] / iters_per_epoch:.4f}" for k in LOSSES},
            "epoch_s": f"{epoch_s:.1f}", "data_wait_s": f"{data_wait:.1f}", "img_per_s": f"{n_seen / epoch_s:.1f}",
            "ap50_95": "", "ap50": "",
        }
        logger.info(
            f"epoch {epoch + 1} done in {epoch_s:.1f} s ({n_seen / epoch_s:.1f} img/s, "
            f"{data_wait:.1f} s waiting for data), mean loss {sums['total_loss'] / iters_per_epoch:.3f}"
        )

        last = epoch + 1 == exp.max_epoch
        is_best = False
        if (epoch + 1) % args.eval_every == 0 or last:
            result = evaluate_map(ema.ema, val_dataset, device, batch_size=args.batch)
            row["ap50_95"], row["ap50"] = f"{result['ap50_95']:.4f}", f"{result['ap50']:.4f}"
            logger.info(f"val AP50:95 {result['ap50_95']:.3f}, AP50 {result['ap50']:.3f}")
            if last:
                logger.info("val mAP after the last epoch:\n" + format_map(result))
            if result["ap50_95"] > best_ap:
                best_ap, is_best = result["ap50_95"], True
                meta.update(epoch=epoch + 1, ap50_95=result["ap50_95"], ap50=result["ap50"])

        epoch_meta = {**meta, "epoch": epoch + 1, "best_ap50_95": best_ap}
        save_checkpoint(
            run_dir / "latest.pth", ema.ema, epoch_meta,
            extra={"train_model": {k: v.detach().cpu() for k, v in model.state_dict().items()},
                   "optimizer": optimizer.state_dict(), "epoch": epoch + 1},
        )
        if args.keep_evals and row["ap50_95"]:
            save_checkpoint(run_dir / f"epoch-{epoch + 1:02d}.pth", ema.ema,
                            {**meta, "epoch": epoch + 1, "ap50_95": float(row["ap50_95"]), "ap50": float(row["ap50"])})
        if is_best:
            save_checkpoint(run_dir / "best.pth", ema.ema, meta)
            logger.info(f"new best -> {run_dir / 'best.pth'}")

        with metrics_path.open("a", newline="") as f:
            csv.DictWriter(f, fields).writerow(row)

    total = time.perf_counter() - t_start
    steady = epoch_times[1:] or epoch_times
    logger.info(
        f"finished {len(epoch_times)} epochs in {total:.0f} s. Per epoch: first {epoch_times[0]:.1f} s "
        f"(includes start-up), then mean {sum(steady) / len(steady):.1f} s for {iters_per_epoch * args.batch} images "
        f"at batch {args.batch} ({iters_per_epoch * args.batch * len(steady) / sum(steady):.1f} img/s). "
        f"Best val AP50:95 {best_ap:.3f}. Weights: {run_dir / 'best.pth'}"
    )
    logger.info(f"classes: {len(CLASS_NAMES)}, next: uv run banked-export {run_dir / 'best.pth'}")


if __name__ == "__main__":
    main()
