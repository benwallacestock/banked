# Training

Fine-tunes YOLOX-Nano on the generator's synthetic images, exports it for the browser, and scores it on real photos by whole hands. Classes and their order are fixed by `docs/classes.md`.

Everything runs on a Mac with Apple silicon: training on the GPU through PyTorch's MPS backend, falling back to the CPU when MPS is not available.

## From a fresh clone to a scored model

[uv](https://docs.astral.sh/uv/) installs Python 3.12 and the pinned dependencies (`uv.lock`) on first use.

```sh
# 1. Synthetic dataset (stage 2): writes generator/out/synth/
cd generator
uv run banked-gen generate --count 8000 --seed 0

# 2. Fine-tune. Downloads the COCO YOLOX-Nano weights once (checked by sha256).
cd ../training
uv sync
uv run banked-train                       # runs/nano-640x384-<date-time>/

# 3. Sanity check: COCO mAP on the synthetic val split (also logged during training)
uv run banked-map runs/<run>/best.pth

# 4. Export for the browser, with the ONNX-versus-PyTorch check
uv run banked-export runs/<run>/best.pth  # runs/<run>/export/banked-nano.onnx

# 5. Score on real photos by whole hands (see "Real test set" below)
uv run banked-eval-hands runs/<run>/export/banked-nano.onnx testset/

# 6. False positives on photos with no cards (see "Card-free test set" below)
uv run banked-eval-negatives runs/<run>/export/banked-nano.onnx testset-negative/
```

The real card photos are not in the repo (they show the publisher's artwork). In a fresh clone, step 1 draws every card from the generator's committed placeholder art, which is enough to run every step here but not to train a detector that reads real cards: for that, make cut-outs of your own cards first (`generator/README.md`, "Photographing cards" and "Cutting out card photos"). The test sets in steps 5 and 6 are gitignored too (they include photos of a home); build your own as described below.

`best.pth` holds the EMA weights from the epoch with the best val AP50:95. Step 5 can take the checkpoint instead of the ONNX file; scoring the ONNX file scores exactly what the browser will run.

To try the square input the plan mentions against the 640×384 strip, train a second run with `--size 640` and score both runs on the same photos.

### Without the generator

`banked-standin` draws a crude stand-in dataset in the same layout, plus a dozen stand-in "photos" with a `labels.csv`, so every command can be tried:

```sh
uv run banked-standin                     # runs/standin/
uv run banked-train --data runs/standin --epochs 30 --name standin-model
uv run banked-export runs/standin-model/best.pth
uv run banked-eval-hands runs/standin-model/export/banked-nano.onnx runs/standin/photos
```

## Commands

### `banked-train`

| option | default | |
| --- | --- | --- |
| `--data` | `../generator/out/synth` | dataset folder (layout below) |
| `--epochs` | 60 | |
| `--batch` | 32 | learning rate scales with it (0.01 per 64 images) |
| `--size` | `640x384` | input width×height, multiples of 32; `640` for square |
| `--out`, `--name` | `runs/`, `<model>-<size>-<date-time>` | run folder is `<out>/<name>/` |
| `--model` | `nano` | `nano` (YOLOX-Nano: depth 0.33, width 0.25, depthwise, 0.9M parameters) or `tiny` (YOLOX-Tiny: width 0.375, ordinary convolutions, 5.0M); checkpoints record it, and those without it load as Nano |
| `--weights` | `coco` | `coco` (pretrained YOLOX of `--model`'s size, downloaded once and checked by sha256), `none`, or a `.pth` |
| `--resume` | | continue from a run's `latest.pth` |
| `--device` | `auto` | MPS if available, else CPU; or `mps`, `cpu` |
| `--workers` | CPU count − 2, at most 8 | data-loading processes |
| `--eval-every` | 5 | epochs between val mAP checks (always after the last) |
| `--warmup-epochs`, `--no-aug-epochs` | 3, 10 | shrunk automatically for short runs |
| `--mosaic-prob` | 0.5 | |
| `--multiscale` | 2 | vary the training height by up to ±2×32 px; 0 turns it off |
| `--max-iters` | | cap iterations per epoch, for quick tests |

Each run folder holds `train.log`, `metrics.csv` (losses, seconds per epoch, images per second, val AP per epoch), `args.json`, `latest.pth` and `best.pth`. `runs/` is gitignored.

Fine-tuning defaults (in `banked_train/exp.py`): SGD with Nesterov momentum 0.9, weight decay 5e-4, cosine schedule with warm-up, EMA of the weights, mosaic on half the images, small rotation and shear, HSV jitter, no horizontal flips (cards are never seen mirrored) and no mixup. The last 10 epochs drop mosaic and add the L1 box loss, as YOLOX does.

### `banked-map CHECKPOINT [--data DIR]`

COCO AP50:95, AP50 and AP per class on the val split. Synthetic mAP only shows that training worked; the gate is the whole-hand score on real photos.

### `banked-export CHECKPOINT [--out DIR] [--images DIR]`

Writes to `export/` beside the checkpoint:

- `banked-nano.onnx`: float16 weights and arithmetic, float32 input and output. About 1.96 MB for Nano (Tiny's is larger; the file keeps this name whatever the size, so the app loads it unchanged). This is the browser file.
- `banked-nano.fp32.onnx`: the same in float32 (about 3.7 MB), for reference or if a backend rejects float16.
- `banked-nano.json`: input size, channel order, padding, output layout and class list, for the web app.

It then runs both ONNX files in onnxruntime (CPU) and the checkpoint in PyTorch on eight val images (or `--images`), compares the best detection per class at threshold 0.5, and prints `MATCH` or `MISMATCH` with the largest score difference and the smallest box IoU. Detections within 0.03 of the threshold may fall either side after float16 rounding, so only firmer ones must agree, with box IoU 0.9 or more. It exits non-zero on a mismatch.

Both files also load and run in onnxruntime-web 1.31 (WASM backend, checked in Node).

### `banked-eval-hands MODEL PHOTOS [--conf 0.5] [--include-back] [--out DIR]`

`MODEL` is a `.pth` checkpoint or an `.onnx` export. `PHOTOS` is a folder of photos with `labels.csv`. Writes `report.txt`, `results.csv` (one row per photo, with every class's best score) and `wrong/` (annotated copies of the wrong photos) to `eval-<photos folder>/` beside the model.

The report gives:

- accuracy for spread and overlapped hands, each against its gate (95% spread, 85% overlapped), PASS or FAIL
- a score-only accuracy alongside (see below)
- per class: hands it was in, found, missed, and hands it was invented in
- missed and invented classes from the same photo, counted in pairs (likely misreads, such as `n6 -> n9`)
- every wrong hand with what was missed and what was invented
- accuracy at thresholds 0.3 to 0.7, to help pick the app's threshold

In the annotated photos, a green box is a class that is in the hand, red is a class that is not, grey is the card back. The banner lists what was missed and invented.

### `banked-eval-negatives MODEL PHOTOS [--conf 0.5] [--out DIR]`

Scores a model on photos that contain none of the cards, so every detection is a false positive. `MODEL` is a `.pth` checkpoint or an `.onnx` export; `PHOTOS` is a folder of images, usually `testset-negative/` (below). Each photo is read and letterboxed the same way as in `banked-eval-hands`, and the best detection of each class is kept (the app's rule), card backs included. Writes `report.txt`, `results.csv` (one row per photo: detections at `--conf`, the worst score, every class's best score) and `flagged/` (annotated copies of every photo with a detection at `--conf` or above, red boxes) to `eval-<photos folder>/` beside the model.

The report gives:

- photos with any detection at the threshold, the number of detections and detections per photo
- the same by source (`coco`, `web`, `box`; from `negatives.csv`, else the file-name prefix)
- per class, how many photos it was detected in
- the worst 15 photos, by their highest score, with their top three classes
- photos flagged and detections per photo at thresholds 0.3 to 0.7

### `banked-bench-frames [--testsets DIR] [--model ID=PATH] [--out DIR]`

Writes the fixed frames the phone build's Run benchmark reads (`app/README.md`, "Benchmark") to `data/benchmark-frames/` (or `BANKED_BENCHMARK_FRAMES`, or `--out`; the folder is replaced whole): 24 region frames chosen evenly from `testset-game-1218` (8), `testset-game-1219` (4), the evening's `testset-lowlight-1219` (6) and `testset-captures/turned` (6), each at every input size the models take (640×384, 576×352), scaled as the letterbox scales it and turned a quarter turn anticlockwise, as PNG; and `manifest.json` with each frame's expected hand and the laptop's reads of it with each model (onnxruntime on the CPU, the best box per class from 0.05). The models default to the app's `public/models/banked-nano.onnx` (big) and `banked-small.onnx` (small) and `data/phone-models/tiny-v1-576/` (`BANKED_PHONE_MODELS`); a missing one is passed over. It reads the test sets and writes only the frames folder.

## How a hand is judged

- Each photo is read once (EXIF rotation applied), scaled to fit the model input without cropping and padded (letterbox), and run once: one frame, no averaging.
- Each anchor votes for its single most likely class, scored as objectness × that class's probability. For each class, the best-scoring box is kept if it scores at least `--conf`. No NMS is needed, as only one box per class survives. This is the rule the test page should use too (`best_per_class` in `banked_train/detect.py`).
- A hand is **right** only when the set of classes kept equals the set in the label exactly. A missed card or an invented card makes it wrong.
- **Card back**: left out on both sides. It never scores, and backs in shot are usually the draw pile, not the hand. Backs listed in the labels and backs detected are both ignored. `--include-back` counts them.
- **Action cards** (`freeze`, `flip_three`, `second_chance`): compared like any other card, so the gated accuracy needs them right. The test page shows them as ticks, so a misread action card is a visible error even though it does not change the score. The **score-only** column ignores action cards and counts a hand right when its numbers, plus cards and x2 are right: the cards that change the score.
- A hand cannot hold two of the same number, plus or x2 card, and the detector keeps one box per class, so the comparison is on sets.

## Real test set (stage 1 of the plan)

### Photographing

- 50 to 100 hands at real tables, about half of them overlapped. One photo per hand.
- **Spread**: every card fully visible. **Overlapped**: any card covers part of another, as players hold or lay them.
- Hold the phone as the app will be held: over the hand, landscape, the hand filling most of the frame width. The model sees a 640×384 strip (5:3), and a 4:3 photo is shrunk to fit inside it with grey bars, so keep the cards large in the frame.
- Frame one player's hand. Keep other players' cards out of shot; any face-up card in shot that is not in the label counts as invented. A draw pile or face-down cards may be in shot (card backs are ignored).
- Vary what real games vary: tables, lighting (daylight, warm lamps, dim), angle, distance, glare, a hand or a mug at the edge. Keep the slightly blurred photos; real scans will be blurred too. Skip only photos a person could not read.
- iPhone photos are HEIC by default, which OpenCV cannot read. Either set Settings › Camera › Formats › Most Compatible before shooting, or convert on the Mac: `mkdir jpg && sips -s format jpeg *.HEIC --out jpg/`.

Keep the photos and labels in `training/testset/` (gitignored, as they are photos of your home), or anywhere else and pass the folder.

`training/testset-single/` (also gitignored) is a second, smaller set written by the generator's `banked-gen cutout`: one angled photo of a single card per class, each labelled as a spread hand of that card. Those photos are kept out of the generator's cut-outs. It is a sanity check that the detector reads real photos of every face, not part of the gate:

```sh
uv run banked-eval-hands runs/<run>/export/banked-nano.onnx testset-single/
```

### Card-free test set

`training/testset-negative/` (gitignored) holds about 100 photos with none of this game's cards, written by the generator's `banked-gen negatives` (see `generator/README.md`, "Card-free test photos"): 60 COCO images, 24 openly licensed web photos (tables, coasters, board games, other card games) and 17 crops of the game box from raw photos. The generator never draws from any of them. `negatives.csv` lists each photo's source and licence. Score a model with `banked-eval-negatives` (above); a good model flags none at the app's threshold. It checks the false positives that broke the first model, such as the game box read as `freeze`.

### Phone captures test set

`training/testset-captures/` (gitignored) holds 38 frames from the live scan page's captures of 2026-12-14 (`data/captures/2026-12-14/`, 1080×1920 portrait), in 9 scenes of 2 to 12 near-duplicate frames: loose piles, the same 5 cards twice, and a tight column of 8 cards lying sideways (each covering most of the one before), with the game box at the frame edge in many. Frames were chosen by eye: kept only with the whole hand in view and the phone still. `frames.csv` lists all 63 captures with the scene, kept or dropped, and why; `scenes.csv` each scene's hand and how many frames were kept and dropped. Each photo's name starts with its scene (`s9-column_…`), so `results.csv` can be grouped by scene. All are labelled `overlapped` with the true hand; a hand with two 10s lists 10 once, as the comparison is of sets.

The page does not letterbox a portrait frame into the landscape model: it crops its region (in each capture's JSON) and turns it a quarter turn clockwise, so the model sees every card sideways. `banked-eval-hands` letterboxes, so the set comes twice: the full frames in `testset-captures/`, and the regions turned as the page turns them in `testset-captures/turned/` (same names, same `labels.csv`). Score the turned set for what the phone sees:

```sh
uv run banked-eval-hands runs/<run>/export/banked-nano.onnx testset-captures/turned/
```

### Training on the phone captures

`banked-captures` (`banked_train/captures.py`) turns the phone server's captures (`data/captures/<day>/`, a frame, the region the model read and every box it returned, with the cards saved for the hand) into box labels, a train and test split by whole hands, and a dataset that mixes them with a synthetic set:

```sh
W=../data/labels/captures                              # gitignored, like everything under data/
uv run banked-captures prepare ../data/captures/2026-12-14 ../data/captures/2026-12-18 --out $W
uv run banked-captures sheet $W <capture id>... --all-scores   # $W/review/<id>.jpg, boxes and a pixel ruler
# fix by hand in $W/fixes.csv (format in the module's docstring), then:
uv run banked-captures split $W --day 2026-12-18 --every 5 --exclude <ids of other test sets' scenes>
uv run banked-captures build $W --synth ../generator/out/synth-v2 --repeat 8 \
    --out ../data/datasets/synth-v2-real-1218 --testset testset-game-1218
uv run banked-train --data ../data/datasets/synth-v2-real-1218 --weights runs/real-v2/best.pth --epochs 30
```

- **Images and boxes** are in the model's orientation: the region cropped and, for a portrait frame, turned a quarter turn clockwise, as the page does (`turnBox` in `app/src/scan/framing.ts`).
- **A frame is labelled** when the boxes the model kept (0.5 or more) match the saved cards one to one, or when it has a line in `fixes.csv` (promote a weaker box, relabel, delete, add a box drawn by hand, drop the frame, or ok as is). The saved cards are the hand, not the frame, and can be stale (a later Change a hand does not reach the capture) or edited round an old app rule, so the picture decides.
- **The split** holds out whole hands: a saved lock closes a hand, the captures before it belong to it, and neighbouring hands with near the same cards stay together. Only lock frames go into the test set; samples are labelled only when the model already read them right, so as tests they would flatter every model.
- **Never train on a test set.** Leave out any capture in another test set's scenes, and any capture of the same hand photographed again (`--exclude`).
- `--repeat` lists each real training frame several times, so a few hundred real frames weigh against thousands of synthetic ones.
- **Choosing the epoch on real frames.** `holdout` moves every Nth train hand group of a day to val (the test split is untouched); `build --valset DIR` writes the val lock frames as a photos folder; `banked-train --keep-evals` saves the weights at every val check as `epoch-NN.pth`. Score each with `banked-eval-hands` on the val folder and pick on that together with the synthetic AP, rather than on synthetic AP alone:

  ```sh
  uv run banked-captures holdout $W --day 2026-12-18 --every 6 --offset 3
  uv run banked-captures build $W --synth ../generator/out/synth-v5 --repeat 4 --turned-share 0.5 \
      --out ../data/datasets/synth-v5-real-1219 --valset ../data/labels/valset-1218
  uv run banked-train --data ../data/datasets/synth-v5-real-1219 --weights runs/real-v2/best.pth \
      --epochs 30 --eval-every 3 --keep-evals --name real-v5
  ```

- `--turned-share` writes that share of each real frame's repeats turned half a turn (`$W/images-180/`), the other way up the app reads a hand, so a card seen only one way up in the real frames is seen both ways.

**The low-light test set** (`training/testset-lowlight-1219/`, gitignored): 35 lock frames from the dim pub of 2026-12-19, written by `build`'s test-set writer. 12 are the afternoon's (`testset-game-1219`, unchanged), 14 the evening's at 640×480 (build c9c1b7d) and 9 at 1920×1080 (bc4a226). No saved label was trusted: each frame was read by an independent reader one frame at a time, every frame where the label, the model and the reader disagreed was checked by eye, and a card cut by the frame's edge is left out of the truth, with any lock where a model could read such a card kept out of the set. The matching replay truth is `data/labels/harness-1219b.json`, with picture measures in `data/labels/quality-1219eve.json`.

### `labels.csv`

One line per photo: file name, layout, then the cards.

```csv
photo,layout,cards
IMG_0412.jpg,spread,3 7 12 +4 x2
IMG_0413.jpg,overlapped,0 5 9 freeze
IMG_0414.jpg,overlapped,1,2,6,10,flip3
IMG_0415.jpg,spread,-
```

- **photo**: file name, relative to the photos folder.
- **layout**: `spread` or `overlapped` (`overlap` also accepted).
- **cards**: the face-up cards of the hand, in any order, separated by spaces or by commas (both work, so no quoting is needed). `-` or nothing for an empty hand.
- Card spellings, any case:

  | card | write |
  | --- | --- |
  | number cards | `0` … `12` (or `n0` … `n12`) |
  | plus cards | `+2` `+4` `+6` `+8` `+10` (or `plus2` …) |
  | x2 | `x2` |
  | Freeze | `freeze` or `frz` |
  | Flip Three | `flip3` or `flip_three` |
  | Second Chance | `2nd`, `second` or `second_chance` |
  | card back | `back` (ignored unless `--include-back`) |

- The header line is optional. Blank lines and lines starting with `#` are skipped.
- Errors are reported all at once, with line numbers: unknown cards, unknown layouts, a photo listed twice, or the same number, plus or x2 card twice in one hand.

## Dataset layout

The generator writes YOLOX's default COCO layout, which `banked-train` and `banked-map` read:

```
generator/out/synth/
  annotations/instances_train2017.json
  annotations/instances_val2017.json
  train2017/*.jpg
  val2017/*.jpg
```

Category ids must be the class ids of `docs/classes.md` (0 to 22); categories are matched by name and remapped with a warning if their ids differ. A simpler `<data>/train/annotations.json` plus images (and the same for `val/`) is also accepted. Annotation ids are renumbered from 1 on loading, because pycocotools treats id 0 as "unmatched".

## Model contract for the browser

`banked-nano.json` holds this too.

- Input `images`: float32 `[1, 3, 384, 640]` (height, width), BGR channel order, values 0 to 255, no normalisation. Scale the frame by `r = min(384 / h, 640 / w)`, draw it at the top left, and fill the rest with grey 114.
- Output `output`: float32 `[1, 5040, 28]` for 640×384. Per anchor: centre x, centre y, width, height in input pixels (divide by `r` for frame pixels), objectness, then the 23 class probabilities in `docs/classes.md` order. Sigmoids are already applied and boxes decoded.

## Speed

Measured on an Apple M5 Pro (15 cores), PyTorch 2.15 on MPS, 640×384 input, batch 32, 8 loader workers:

| dataset | train images | boxes per image | seconds per epoch | images per second |
| --- | --- | --- | --- | --- |
| generator (`banked-gen`, placeholder art) | 576 | about 6 | 9.3 | 62 |
| stand-in (`banked-standin`) | 400 (416 seen per epoch) | about 5 | 5.9 | 70 |

- Data loading is not the bottleneck (under 0.1 s waiting per epoch). The first epoch is about a second slower while MPS compiles its kernels; a val mAP check adds about a second per 100 val images.
- On the CPU the same training step is about 15 times slower.
- Estimate for a full run: 8,000 generated images (7,200 train) take about 2 minutes an epoch, so 60 epochs about 2 hours; 10,000 images about 2.5 hours.

## Installation notes

- **YOLOX is vendored** in `third_party/yolox/` (Apache 2.0, upstream commit `6ddff48`), installed as a local package. Neither `pip install yolox` (pins onnxruntime 1.8.0, no wheels for Python 3.10+) nor installing from git (its `setup.py` needs torch at build time) works with uv on a current Python. Upstream's CUDA-only `Trainer` is not used; `banked_train/train.py` is a small training loop around YOLOX's model, losses, augmentation, LR schedule and EMA. See `third_party/yolox/VENDORED.md`.
- **MPS patch**: four `x.type(y.type())` casts in YOLOX fail on MPS; `third_party/yolox/mps.patch` changes them to `x.to(y)`. With it, every training op runs on MPS. `PYTORCH_ENABLE_MPS_FALLBACK=1` is set anyway, so an op without an MPS kernel in a future PyTorch runs on the CPU with a warning instead of failing.
- **Float16 export**: YOLOX builds its anchor grid at run time and casts it to float, and the float16 converter (onnxconverter-common) mishandles that Cast. The export therefore bakes the grid in as a constant for the fixed input size (`FixedSizeDecode` in `banked_train/export.py`); the output is identical.

## Tests

```sh
uv run pytest
```

Covers the labels-file parsing, the whole-hand comparison and summary, the best-detection-per-class rule, and the card-free summary.
