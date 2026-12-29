"""Command line: `uv run banked-gen {generate,preview,external,negatives,placeholders,cutout}`."""

import argparse
import sys
from dataclasses import replace
from pathlib import Path

from .config import Config
from .external import EXTERNAL_DIR
from .paths import ASSETS_DIR, DEFAULT_DATASET, GENERATOR_ROOT, OUT_DIR


RAW_DIR = GENERATOR_ROOT.parent / "data" / "raw"
TESTSET_SINGLE = GENERATOR_ROOT.parent / "training" / "testset-single"
TESTSET_NEGATIVE = GENERATOR_ROOT.parent / "training" / "testset-negative"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="banked-gen", description="Synthetic card-hand images for the banked detector.")
    sub = parser.add_subparsers(dest="command", required=True)

    gen = sub.add_parser("generate", help="write a labelled dataset")
    gen.add_argument("--count", type=int, default=8000, help="number of images (default 8000)")
    gen.add_argument("--seed", type=int, default=0, help="same seed, same images (default 0)")
    gen.add_argument("--out", type=Path, default=DEFAULT_DATASET, help=f"output folder (default {DEFAULT_DATASET})")
    gen.add_argument("--width", type=int, default=Config.width)
    gen.add_argument("--height", type=int, default=Config.height)
    gen.add_argument("--val-fraction", type=float, default=0.1, help="share of images in val (default 0.1)")
    gen.add_argument("--min-visible", type=float, default=Config.min_visible,
                     help=f"cards less visible than this fraction get no label (default {Config.min_visible})")
    gen.add_argument("--external", type=Path, default=EXTERNAL_DIR,
                     help=f"public photos prepared by `banked-gen external` (default {EXTERNAL_DIR})")
    gen.add_argument("--no-external", action="store_true", help="use no public photos, even if prepared")
    gen.add_argument("--external-share", type=float, default=Config.external_background_share,
                     help=f"share of backgrounds that are public photos (default {Config.external_background_share})")
    gen.add_argument("--card-free-share", type=float, default=Config.card_free_share,
                     help=f"share of images with no cards and no labels (default {Config.card_free_share})")
    gen.add_argument("--max-strong-effects", type=int, default=Config.max_strong_effects,
                     help=f"strong degradations allowed per image (default {Config.max_strong_effects})")
    gen.add_argument("--low-light", type=float, default=Config.low_light_prob,
                     help="share of images in a dim room: dark, noisy, warm and smeared (default 0)")
    gen.add_argument("--foil", type=float, default=Config.foil_prob,
                     help="share of images with rainbow foil glare on the cards (default 0)")
    gen.add_argument("--workers", type=int, default=None, help="processes (default: CPU count - 2)")
    gen.add_argument("--assets", type=Path, default=ASSETS_DIR, help=f"assets folder (default {ASSETS_DIR})")
    gen.add_argument("--no-placeholders", action="store_true",
                     help="fail instead of falling back to placeholder art for classes without photos")
    gen.add_argument("--overwrite", action="store_true", help="replace an existing dataset in --out")

    prev = sub.add_parser("preview", help="contact sheet of a dataset with its labels drawn on")
    prev.add_argument("--data", type=Path, default=DEFAULT_DATASET, help=f"dataset folder (default {DEFAULT_DATASET})")
    prev.add_argument("--split", choices=["train", "val"], default="train")
    prev.add_argument("--count", type=int, default=24)
    prev.add_argument("--cols", type=int, default=4)
    prev.add_argument("--seed", type=int, default=0, help="which images to pick")
    prev.add_argument("--out", type=Path, default=None, help="sheet path (default <data>/preview_<split>.jpg)")

    ext = sub.add_parser("external", help="index public photos (COCO, web) and cut out COCO objects")
    ext.add_argument("--dir", type=Path, default=EXTERNAL_DIR, help=f"default {EXTERNAL_DIR}")

    neg = sub.add_parser("negatives", help="fill the card-free test folder with images the generator never uses")
    neg.add_argument("--external", type=Path, default=EXTERNAL_DIR)
    neg.add_argument("--raw", type=Path, default=RAW_DIR)
    neg.add_argument("--box-crops", type=Path, default=ASSETS_DIR / "negatives" / "box_crops.csv")
    neg.add_argument("--out", type=Path, default=TESTSET_NEGATIVE, help=f"default {TESTSET_NEGATIVE}")

    ph = sub.add_parser("placeholders", help="(re)draw the placeholder cards and backgrounds")
    ph.add_argument("--assets", type=Path, default=ASSETS_DIR)

    cut = sub.add_parser("cutout", help="cut card photos out into assets, and set aside held-out test photos")
    cut.add_argument("--raw", type=Path, default=RAW_DIR, help=f"photos and manifest.csv (default {RAW_DIR})")
    cut.add_argument("--assets", type=Path, default=ASSETS_DIR)
    cut.add_argument("--holdout", type=Path, default=ASSETS_DIR / "cards" / "holdout.csv",
                     help="held-out photo per class; classes missing from it get one picked and added")
    cut.add_argument("--testset-single", type=Path, default=TESTSET_SINGLE,
                     help=f"where the held-out photos and their labels.csv go (default {TESTSET_SINGLE})")
    cut.add_argument("--sheet", type=Path, default=OUT_DIR / "cutouts.jpg", help="contact sheet of every crop")

    args = parser.parse_args(argv)

    if args.command == "generate":
        from .dataset import generate_dataset

        cfg = replace(Config(), width=args.width, height=args.height, min_visible=args.min_visible,
                      external_background_share=args.external_share, card_free_share=args.card_free_share,
                      max_strong_effects=args.max_strong_effects, low_light_prob=args.low_light,
                      foil_prob=args.foil)
        print(f"Generating {args.count} images ({cfg.width}x{cfg.height}, seed {args.seed}) into {args.out}", file=sys.stderr)
        stats = generate_dataset(args.out, args.count, seed=args.seed, cfg=cfg, val_fraction=args.val_fraction,
                                 workers=args.workers, assets_dir=args.assets,
                                 placeholders=not args.no_placeholders,
                                 external_dir=None if args.no_external else args.external, overwrite=args.overwrite)
        placeholder = sorted(k for k, v in stats["sources"].items() if v == "placeholder")
        if placeholder:
            print(f"Placeholder art used for: {', '.join(placeholder)}", file=sys.stderr)
        ext = stats["external"]
        if ext["used"]:
            print(f"Public photos: {ext['coco_backgrounds']} COCO and {ext['web_backgrounds']} web backgrounds, "
                  f"{ext['coco_cutouts']} COCO and {ext['web_cutouts']} web cut-outs", file=sys.stderr)
        else:
            print(f"No public photos: {ext['reason']}", file=sys.stderr)
        print(f"Wrote {stats['train']} train and {stats['val']} val images, {stats['labels']} labels, "
              f"in {stats['seconds']} s ({stats['images_per_second']} images/s on {stats['workers']} workers)")
    elif args.command == "preview":
        from .preview import contact_sheet

        out = args.out or args.data / f"preview_{args.split}.jpg"
        path = contact_sheet(args.data, out, split=args.split, count=args.count, cols=args.cols, seed=args.seed)
        print(f"Wrote {path}")
    elif args.command == "external":
        from .external import prepare_external

        counts = prepare_external(args.dir, log=lambda m: print(m, file=sys.stderr))
        print(f"Wrote {args.dir / 'prepared' / 'index.json'}: " + ", ".join(f"{v} {k}" for k, v in counts.items()))
    elif args.command == "negatives":
        from .negatives import write_negatives

        report = write_negatives(args.external, args.raw, args.box_crops, args.out)
        total = sum(report.written.values())
        print(f"Wrote {total} card-free images to {args.out}: "
              + ", ".join(f"{v} {k}" for k, v in sorted(report.written.items())))
        for m in report.missing:
            print(f"  missing: {m}", file=sys.stderr)
    elif args.command == "placeholders":
        from .placeholder import write_placeholders

        path = write_placeholders(args.assets / "placeholder", force=True)
        print(f"Wrote placeholder art to {path}")
    elif args.command == "cutout":
        from .cutout import run_cutout

        report = run_cutout(args.raw, args.assets, args.holdout, args.testset_single, sheet=args.sheet)
        print(f"Wrote {len(report.written)} cut-outs and {len(report.backgrounds)} backgrounds, "
              f"held out {len(report.held_out)} photos to {args.testset_single}; contact sheet {args.sheet}")
        if report.errors:
            print(f"{len(report.errors)} photos failed, nothing written for them:", file=sys.stderr)
            for p, err in report.errors:
                print(f"  {p.photo} ({p.cls}): {err}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
