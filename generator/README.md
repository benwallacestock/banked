# Generator

Synthetic training images for the banked card detector: hands of cards on table backgrounds, labelled in COCO format for fine-tuning YOLOX-Nano.

**The real card photos are not in the repo.** The card cut-outs and the game box are photos of the publisher's artwork, and the table photos are of a home, so `assets/cards/`, `assets/backgrounds/` and `assets/occluders/` are gitignored apart from their READMEs. What is committed is the drawn placeholder art in `assets/placeholder/`: a stand-in for every card face and the back, and seven drawn table textures. A fresh clone generates and passes its tests on that art alone; the `generate` output lists every class that used it. Placeholder cards do not look like the real ones, so a detector trained on them alone is not expected to read real cards.

To use real cards, photograph your own and cut them out with `banked-gen cutout` (see "Photographing cards" and "Cutting out card photos"). Each class switches to real photos as soon as its folder has one; no code changes. The card back has no photo in any checkout yet and always uses placeholder art.

Public photos (COCO and an openly licensed web set, not committed) add backgrounds and unlabelled distractors when they are present; see "Public photos". Without them the generator runs on the local assets alone and says so.

## Commands

Run from `generator/`. [uv](https://docs.astral.sh/uv/) installs Python 3.12 and the dependencies on first use.

```sh
uv run banked-gen generate --count 8000 --seed 0   # writes out/synth/
uv run banked-gen preview                          # writes out/synth/preview_train.jpg
uv run banked-gen cutout                           # raw card photos -> assets (see "Cutting out card photos")
uv run banked-gen external                         # index public photos in ../data/external (see "Public photos")
uv run banked-gen negatives                        # card-free test photos -> ../training/testset-negative/
uv run pytest
```

`generate` options:

| option | default | |
| --- | --- | --- |
| `--count` | 8000 | number of images |
| `--seed` | 0 | the same seed gives byte-identical images and labels, whatever `--workers` is |
| `--out` | `out/synth` | output folder; refuses to replace a dataset unless `--overwrite` |
| `--width`, `--height` | 640, 384 | image size |
| `--val-fraction` | 0.1 | share of images in the val split |
| `--min-visible` | 0.2 | cards with less of their area visible get no label (see "Which cards get a label") |
| `--external` | `../data/external` | public photos prepared by `banked-gen external` |
| `--no-external` | off | use no public photos, even if prepared |
| `--external-share` | 0.25 | share of backgrounds that are public photos; the rest are `assets/backgrounds/` |
| `--card-free-share` | 0.05 | share of images with no cards and no labels |
| `--max-strong-effects` | 1 | strong degradations allowed in one image |
| `--workers` | CPU count − 2 | processes |
| `--assets` | `assets/` | assets folder |
| `--no-placeholders` | off | fail if any class has no real photos, instead of using placeholder art |

`preview` options: `--data`, `--split train|val`, `--count 24`, `--cols 4`, `--seed` (which images), `--out`. Coloured boxes are the labels, with the class name and visible fraction. Thin grey outlines are cards that were placed but left unlabelled because too little showed.

Everything else (layout mix, framing, camera ranges, blur, lighting, distractor sources and probabilities, what counts as a strong effect) is in `src/banked_gen/config.py`.

`generate` prints whether public photos were used, and how many; `dataset.json` records the same under `external`, with the reason when they were not.

## Output

```
out/synth/
  train2017/000000.jpg …
  val2017/000007.jpg …
  annotations/instances_train2017.json
  annotations/instances_val2017.json
  scenes.jsonl     every card placed in each image: class, role, corner points, visible fraction, labelled or
                   why not; the background source, distractor sources, framing and strong effects
  dataset.json     settings, which classes used placeholder art, public photos used, label counts, timing
  preview_train.jpg
```

The folder and file names are YOLOX's defaults, so a YOLOX exp only needs `data_dir` pointed at `generator/out/synth` and `num_classes = 23`.

COCO details:

- Category ids are the class ids of `docs/classes.md` (0 to 22, `n0` to `back`), in that order.
- `bbox` is `[x, y, w, h]` in pixels and covers only the visible part of the card: after other cards, hands and clutter on top, and after the frame edge. `area` is the visible pixel count.
- A card gets no annotation when a person could not read it (next section). Card backs (`back`) are labelled like any other class.
- Card-free images (5%) have an image record and no annotations.
- Each image record also carries `layout` and `hand` (the class ids of the hand being scanned), and each annotation its `visible_fraction`. YOLOX ignores these extra keys.

## Which cards get a label

Only cards a person could read. A card is left unlabelled, and `scenes.jsonl` gives the reason in `dropped`, when:

- **hidden**: less than 20% of its area shows (`min_visible`), or its visible box is under 4 px a side;
- **unreadable**: the part that says what it is is covered. The cards have no corner indices: a number card reads from its big numeral or the word banner under it, a plus card or x2 from its glyph. `READABLE_REGIONS` in `render.py` lists these regions per class, and a card needs enough of one of them showing:
  - a number: 40% of its numeral (a strip of about 44% down the side or 32% along the top; each number has its own colour) or 85% of its word banner (25% along the bottom). The 1 card's narrow numeral is measured on its own, so a sliver of its stem is not enough. 10, 11 and 12 also read from most of either digit: the coloured 1 standing left of centre, or the 0, 1 or 2 on the right;
  - +2: its sign and the left of its 2 together, since a lone 2 could be x2 and a lone + any plus card; +4 to +10: that, or most of their digit alone from any side, as no other card has a 4, 6, 8 or 10 on orange (+10 also from "+1" or its 0); x2: its x alone, the only card with one;
  - an action card or back: a quarter of it, which reads from colour and icons;
- **small**: narrower than 16 px in the image (`min_card_px`), where the numerals merge into the border;
- **blurred**: blurred by more than 6% of its width (`max_blur_fraction`, a Gaussian sigma adding up focus, depth, motion and downscaling blur at the card), where numerals stop being legible.

The thresholds were set by looking at strips, sizes and blurs of the real cut-outs (a 72 to 90 px wide card cut to 25% to 60% from each side; whole cards 12 to 36 px wide; blur sigma 0.03 to 0.1 of the card width), and checked against the strips in real photos of a stacked hand (the phone captures of 2026-12-14). With the default mix, 64% of hand cards are labelled: columns 72%, overlapped rows 62%, rows 85%, messy hands and cascades 52%, fans 37%. The rest are edge strips showing shells, border or a sliver of a numeral, or a strip of a plus card or x2 that does not say which. Cards drawn with layouts and overlaps that make them unreadable stay in the images, unlabelled.

## What goes into an image

- **The hand**: 1 to 7 number cards, 0 to 4 modifiers (`plus*`, `x2`; 2.8 on average, far more than in the deck, because a strip of a modifier is usually unreadable and they were the weakest classes on the real captures) and 0 to 2 action cards. No class appears twice in a hand. In 80% of hands the modifiers include a look-alike group (`LOOKALIKE_GROUPS` in `layout.py`: +2 with x2, +2 with +4, +6 with +8, +8 with +10, +2 with x2 and +4, +6 with +8 and +10), so the model must tell them apart in one image. A face-up stray card is a modifier three times as often as any other face. With this, every modifier class gets about as many labels as a number card (407 to 490 per 2,000 images, against 380 to 471 for numbers).
- **Layout** of the hand: `column` (35%: the way players keep a banked hand, a straight or slightly ragged line of 4 to 10 cards, each covering most of the one before so a strip of it shows, the last card whole; pitch 0.28 to 0.5 of a card's length; stacked across the cards, showing side strips as in the real captures where the cards lie sideways in the line, or along them, showing top strips or bottom strips with the banner; now and then one card laid before its neighbour, so the neighbour shows a band from its middle; ), `overlap` (a row where each card covers 25% to 78% of the one before, sometimes two rows), `cascade` (a column, each card covering the lower part of the one before, 20% to 50% of each showing), `fan`, `messy` (scattered, overlapping, turned up to 35°), and `row` (spread, no overlap). About 85% of images have overlapping cards, often down to a strip. Stacking runs either way.
- **Other cards**, which may repeat classes: up to 3 stray cards around the hand (now and then on top of it), and in about a third of images a draw pile of 3 to 15 card backs, sometimes with a face-up card on top.
- **Camera**: tilt 0° to 45°, distance 25 to 65 cm. The whole table (hand, other cards, distractors) is upright in 55% of images and upside down in 20%, with 12° of jitter, or at any angle in 25% (`quarter_turn_weights`, `any_angle_prob`). The app turns a portrait frame a quarter turn into the landscape model, so the cards it reads are mostly upright or upside down; all four quarter turns equally (synth-v3) put half the cards sideways and lost on the real turned captures. **Framing**, as the app sees a hand lined up in its guide box: in 72% of images the hand is roughly centred (offset spread 5% of the frame) and fills 62% to 92% of it; in 16% it is smaller (35% to 70%) and anywhere in the frame; in 12% it fills more than the frame and is pushed off an edge.
- **Card-free images**: 5% have table, distractors and sometimes hands but no cards at all, and no labels.
- **Occluders**: a hand reaching over the cards in a third of images.
- **Distractors**, all unlabelled: up to 6 objects on the table around the hand, sometimes under and sometimes over the cards (large ones, over 22 cm, mostly under). Each comes from one of: drawn clutter (mug, phone, coin, pen, score pad, die; weight 0.15), real cut-outs in `assets/occluders/clutter/`, which are the game box (0.12), COCO objects (0.43), web photo cut-outs (0.10) and drawn card-like fakes (0.20). Sources with nothing loaded drop out. A fake is a rounded rectangle of card proportions in card-like colours with another number (13 to 99), letter, playing-card index and pips, word, icons or a back pattern, sometimes in a short overlapping row like another game's hand; shape and colour alone do not make a card. All cast soft shadows.
- **Backgrounds**: three quarters of images use the table photos in `assets/backgrounds/`, a quarter public photos (half COCO, half the web set) when they are prepared.
- **Card colour**: each card gets its own gain (0.85 to 1.1), white-balance tint (6% per channel) and saturation (0.85 to 1.9). The orange cut-outs were shot pale and yellow; under warm light the real cards look deep orange, close to the wood.
- **Light and camera**: brightness, contrast, gamma, colour cast and warm light; cast shadows, glare patches and vignetting; a lamp's specular hot spot on the glossy card faces (white at its core, falling off around it, the table matte; 45% of images) and the hard-edged shadow of a phone or a forearm coming in from an edge, darkening 30 to 60% (30%); focus blur, blur growing across the frame, motion blur; downscaling, sensor noise, JPEG quality 40 to 95.
- **No stacking of strong effects**: one image has at most one strong degradation (`max_strong_effects`). Strong means focus or depth blur over 1.6 px sigma or motion over 8 px, noise sigma over 0.026, a colour cast over 15% on a channel, JPEG quality under 50, downscaling below 0.55, brightness under 0.65, or the hand's cards under 32 px wide. All are drawn first; any over the cap are redrawn in their mild range, at random except that a small hand always counts first. About 70% of images keep one strong effect and 30% none; without the cap, 29% would have two or more.

Image *i* uses its own random generator seeded with `(seed, i)`, so the first 1,000 images of a 10,000 run equal a 1,000 run with the same seed.

## Assets

```
assets/
  cards/<class name>/*.png        card cut-outs, any number per class                      (local only)
  cards/holdout.csv               which photo per class `cutout` keeps back as a test photo (local only)
  cards/sources.csv               what `cutout` made of each card photo                    (local only)
  backgrounds/*.jpg               table photos                                             (local only)
  occluders/hands/*.png           hand cut-outs (optional)                                 (local only)
  occluders/clutter/*.png         table-object cut-outs: the game box (optional)           (local only)
  negatives/box_crops.csv         where `negatives` crops the game box from raw photos
  placeholder/                    drawn stand-ins, used where the folders above are empty
```

"Local only" files are gitignored: a clone has none of them until you make your own.

Class folder names are exactly the names in `docs/classes.md`: `n0` … `n12`, `plus2`, `plus4`, `plus6`, `plus8`, `plus10`, `x2`, `freeze`, `flip_three`, `second_chance`, `back`. PNG, JPEG and WebP are read.

A class with any file in `assets/cards/<name>/` uses only those files; a class whose folder is empty uses its placeholder. The same goes for backgrounds as a whole. The `generate` output lists which classes still used placeholder art, and `dataset.json` records it. `banked-gen placeholders` redraws the placeholder art.

### Photographing cards

You need every face once (13 numbers, 5 plus cards, `x2`, 3 actions) and the card back. Several photos per class under different light and angles make the detector more robust.

The maintainer's cut-outs (not committed) came from about five phone photos per class on one wooden table: one or two shot straight down with the card upright in the frame, the rest at an angle, turned and in perspective. `banked-gen cutout` (next section) flattens them. For new photos:

1. One face-up card per photo, near the centre of the frame, on a plain surface that differs in colour from the card (brown wood works for every face). Other things at the frame edge (the game box, a pile of cards) are fine as long as they do not touch the card.
2. Fill a good part of the frame (the card 15% to 40% of the frame width), soft light, no glare spot across the card.
3. In each class, shoot at least one photo straight down with the card upright in the frame (its value reads the right way up, portrait). That photo is the class's reference for orientation; the rest can be at any angle and rotation.
4. Shoot JPEG (on an iPhone, Settings › Camera › Formats › Most Compatible), copy the photos to `data/raw/` at the repo root and list them in `data/raw/manifest.csv` (below), then run `banked-gen cutout`.

Hand-made cut-outs also work: crop to the card's edges, straighten it upright (portrait) and rectangular, and save it as `assets/cards/<class name>/<anything>.jpg` or `.png`, 400 to 600 pixels tall (larger is shrunk on load). Without an alpha channel the generator rounds the corners itself (radius 5% of the width); a PNG with alpha keeps its own outline, with transparent margins trimmed. `cutout` replaces every image in the class folders it writes, so keep hand-made ones out of a class you also cut out.

Card size is taken as 63 mm wide, the height following the image's proportions (`card_width_mm` in `config.py`).

### Cutting out card photos

```sh
uv run banked-gen cutout          # reads ../data/raw/, writes assets/cards/, assets/backgrounds/, ../training/testset-single/
```

`data/raw/` (gitignored: photos of your home) holds the photos and a `manifest.csv`:

```csv
index,photo,kind,class
0,20261214_130242.jpg,card,n10
117,20261214_130834.jpg,background,
123,20261214_130949.jpg,hand,
```

- **kind** `card`: one face-up card of **class** (a name from `docs/classes.md`). `background`: no cards. `hand`: several cards, ignored here (label them for `training/testset/` by hand). `skip`: ignored, for a photo that should not be used; give the reason in an extra column if you like.

For each card photo it:

1. Finds the card: the table is the photo's dominant colour, every pixel gets a distance from it (Mahalanobis distance in Lab), and the far-off region nearest the centre is the card. Foil patches that happen to match the table are filled in by taking the region's convex hull.
2. Fits a straight line to each side and takes the corners where they meet, first on a shrunk photo, then again on a full-resolution window around the card. Each side is pulled in by 0.4% of the card's width so no table shows along the edges; table shows only outside the rounded corners, which the generator's own corner rounding removes.
3. Warps the card flat to 367 × 512 (63 × 88 mm).
4. Turns it upright. In each class the photo whose card is most square-on, axis-aligned and portrait in the frame is the reference, and it is taken to be upright as shot (step 3 of the list above). Every other photo is warped all four ways round, and the way whose SIFT features land on the same spots as the reference's wins.
5. Saves it as `assets/cards/<class>/<photo name>.jpg` (JPEG quality 92, no alpha), replacing what was there.

A photo is refused, with nothing written for it, when there is no card-sized region near the centre, the region is not a clean quadrilateral, it touches the frame edge, or the orientation is not clear: at least 40 matching features and 1.8 times as many as the same crop turned half way round. The command lists every refused photo and exits with status 1. Fix the photo or mark it `skip`.

**Held-out photos.** One angled photo per class is not cut out. Instead it is copied to `training/testset-single/` with a `labels.csv` that labels it a spread hand of that one card, as a real-photo sanity check kept apart from the gate test set. `assets/cards/holdout.csv` records the choice so reruns give the same split. A class missing from it gets the photo whose card is seen at the steepest angle, and the file is updated.

**Backgrounds.** Every `background` photo is copied to `assets/backgrounds/` shrunk to 1600 px on the long side. Twelve more `table_*.jpg` are cut from card photos: from the half whose card is smallest in frame, spread through the session for varied light, the largest 4:3 rectangle of table at least a quarter of a card width from the card and from anything else that is not table (the game box, card piles, the floor past the table edge).

**Check by eye.** `out/cutouts.jpg` is a contact sheet of every crop, a row per class, each with its photo name and the number of matching features (held-out and refused photos marked). Look at it after every run: every crop the right class, upright, tight to the edge and not skewed. A misclassified photo is fixed in the manifest. The plus cards differ only in the number, and a 6 turned over looks like a 9, though the shell colours differ per number.

`assets/cards/sources.csv` lists what became of each card photo: cut-out, held out, skipped or failed.

### Backgrounds

The maintainer's local set (not committed) is six `background` photos (the wooden table, carpet, rug, sofa fabric, wall, slate) and twelve crops of the wooden table from the card photos, made by `cutout`. More are wanted: thirty or more photos of real table tops, without cards on them: wood, laminate, cloth, felt, glass, in different rooms and light. Shoot roughly straight down from 40 to 80 cm. Any size; they are shrunk to 1600 px on the long side and randomly cropped, flipped and turned. Some clutter at the edges (a coaster, a glass) is fine and helps.

### Occluders

Optional. Without them, the generator draws simple synthetic hands and objects. When there are real ones it uses them 60% of the time (`real_occluder_prob`).

- **Hands**: PNG with alpha, photographed from above, cut out, fingers pointing up and the wrist or forearm reaching the bottom edge of the image. They are placed in the image (not on the table), fingertips over the cards, arm running off the nearest frame edge, sized from the cards.
- **Clutter**: PNG with alpha of things seen from above (mugs, phones, glasses, score pads, pens). Put the object's longest side in the file name in millimetres, for example `mug_95mm.png` or `phone_150mm.png`, so it is drawn at the right size next to the cards; without it, 100 mm is assumed.

The five `gamebox_<photo index>_130mm.png` are the game's box, which stands at the frame edge in about twenty of the card photos and which the first model read as a `freeze` card. They were cut out of photos 64, 91, 95, 110 and 116 of `data/raw/manifest.csv` (GrabCut from a rectangle, the belt beside the box trimmed), as the photos show it: the open tray from an angle. 130 mm is the box's long side; the photos have no card at the same distance to measure against exactly, but the front panel is about 3.8 times as long as it is tall, which fits a 130 × 35 mm side. The box art is the publisher's, like the card cut-outs, so these files are not committed either. The other box photos are kept for the negative test set (below).

## Public photos

COCO and a small web set give backgrounds and distractors the table photos lack. Neither is committed: they live in `data/external/` at the repo root (gitignored, shared by worktrees of the main checkout via `--external`).

```
data/external/
  coco/val2017/*.jpg, coco/annotations/instances_val2017.json
  web/images/*.jpg, web/cutouts/*_<mm>mm.png, web/manifest.csv
  prepared/index.json, prepared/coco/*.png     written by `banked-gen external`
```

**COCO val2017** (5,000 images, 815 MB, and `instances_val2017.json` from `annotations_trainval2017.zip`, 253 MB; annotations CC BY 4.0, images under the Flickr licences listed per image):

```sh
mkdir -p ../data/external/coco && cd ../data/external/coco
curl -LO http://images.cocodataset.org/zips/val2017.zip                  # md5 442b8da7639aecaf257c1dceb8ba8c80
curl -LO http://images.cocodataset.org/annotations/annotations_trainval2017.zip  # md5 f4bbac642086de4f52a3fdda2de5fa2c
unzip -q val2017.zip && unzip -q -j annotations_trainval2017.zip annotations/instances_val2017.json -d annotations
```

**Web set**: photos from Openverse (mostly Flickr), licensed CC0, CC BY or CC BY-SA, searched for game and dinner tables, placemats, tablecloths, coasters, board game pieces, score pads and other card games (playing cards, Uno, tarot, trading cards). `web/manifest.csv` gives each file's URL, landing page, author, licence and use: `background`, `holdout` (for the negative test set), `cutout` (an object on a plain background or a flat scan, cut out into `web/cutouts/` with its size in the name) or `drop`. Every photo was checked by eye on contact sheets for this game's cards; none showed them. Off-topic results (portraits, streets, landscapes) were dropped.

`banked-gen external` then writes `prepared/index.json`:

- **Backgrounds**: every COCO image except 60 held out, and the web photos marked `background`. They are cropped less hard than table photos so what is in them stays recognisable.
- **COCO cut-outs**: instances cut out with their polygon masks, at most 256 px. Skipped: crowds, instances under 48 × 48 px of area, those touching the photo edge, those split into several polygons (usually by something in front), and whole-scene classes (dining table, bed, couch, vehicles). At most 150 per class, 400 for table things. Each class is drawn with a weight shared by its cut-outs: 6 for flat card-like things (book, cell phone, laptop, remote, keyboard), 3 for other table things (cup, bowl, bottle, wine glass, cutlery, scissors, clock, vase, food, teddy bear), 1 for everything else. Table things are drawn at their usual size (a cup 95 mm, a laptop 330 mm), the rest at 80 to 300 mm, each ±20%.
- **Holdout**: the 60 COCO images and the web photos marked `holdout`, which the generator never uses.

Rerun it after changing the web manifest or cut-outs. A missing COCO folder or manifest is skipped with a message.

## Card-free test photos

`banked-gen negatives` fills `training/testset-negative/` (gitignored) with about 100 photos that contain none of the cards and that the generator never draws from: the 60 held-out COCO images, the held-out web photos, and 17 crops of the game box from the raw photos not used for the box cut-outs (rectangles in `assets/negatives/box_crops.csv`, chosen by eye to leave out every card; some show the edges of cards stored upright inside the box, unreadable). `negatives.csv` lists each with its source and licence. `training/README.md` describes scoring a model on them.

## Code

| file | |
| --- | --- |
| `src/banked_gen/classes.py` | the 23 classes, in the order of `docs/classes.md` |
| `src/banked_gen/config.py` | every probability and range |
| `src/banked_gen/assets.py` | loading assets, with placeholder fallback |
| `src/banked_gen/placeholder.py` | drawing the placeholder cards and backgrounds |
| `src/banked_gen/occluders.py` | drawing synthetic hands and clutter |
| `src/banked_gen/fakes.py` | drawing card-like fakes |
| `src/banked_gen/external.py` | public photos: preparing the index and COCO cut-outs, loading them on demand |
| `src/banked_gen/negatives.py` | `banked-gen negatives`: the card-free test folder |
| `src/banked_gen/layout.py` | hand contents and table layouts, in mm |
| `src/banked_gen/camera.py` | the camera, as a homography from table mm to pixels |
| `src/banked_gen/render.py` | compositing, and measuring each card's visible part from an id buffer |
| `src/banked_gen/augment.py` | light, blur, noise and resolution effects, drawn up front and capped |
| `src/banked_gen/scene.py` | one image, end to end |
| `src/banked_gen/dataset.py` | the multiprocess run, COCO and scene log |
| `src/banked_gen/preview.py` | the contact sheet |
| `src/banked_gen/cutout.py` | `banked-gen cutout`: card photos to flat upright cut-outs, held-out test photos and table crops |

How labels are computed: every card, hand and object is warped onto the frame in drawing order, and an id buffer records which card (if any) is on top at each pixel. A card's visible fraction is the number of pixels still showing its id divided by the area of its projected outline, which includes any part outside the frame. Its box is the extent of those pixels, ignoring strips thinner than 6% of the card's width (slivers along the edge of a covering card). Each readable region is projected the same way and counted against the id buffer.

## Simplifications

- Cards are flat: no bending, thickness or edge highlights beyond a small drop shadow.
- Backgrounds are cropped flat images, not warped into the table's perspective.
- Glare and shadows are 2D: soft patches over the whole frame, a hot spot placed on the card faces, and hard phone or arm shapes; none is modelled from a light's position or the cards' surface.
- Synthetic hands and clutter are simple shapes; real cut-outs will look much better.
- COCO and web cut-outs are pasted flat on the table, as seen in their photo (often from the side), and COCO masks are coarse polygons.
- Blur depth follows a straight gradient across the frame, not the actual distance of each card.
