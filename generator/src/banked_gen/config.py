"""Every knob of the generator in one place. The CLI sets the common ones; edit the rest here."""

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Config:
    width: int = 640
    height: int = 384
    # A card whose visible fraction (after occlusion and frame cropping) is below this
    # gets no label. Fraction of the card's full area.
    min_visible: float = 0.2
    # A visible box narrower or shorter than this, in pixels, gets no label either.
    min_box_px: float = 4.0
    # Nor does a card a person could not read: one narrower than this in the image
    # (the numerals blur into the border below about 16 px), one blurred by more than
    # this fraction of its width (Gaussian sigma; the numerals go at about 0.06), or one
    # whose value region is not visible enough (see READABLE_REGIONS in render.py).
    min_card_px: float = 16.0
    max_blur_fraction: float = 0.06

    # Physical card width; height comes from each card image's aspect ratio.
    card_width_mm: float = 63.0

    # Hand contents. Number cards per hand, with weights (a banked hand holds 1-7).
    number_counts: tuple[int, ...] = (1, 2, 3, 4, 5, 6, 7)
    number_weights: tuple[float, ...] = (0.04, 0.08, 0.16, 0.22, 0.22, 0.16, 0.12)
    # Modifiers (plus cards, x2) come up far more often than in the deck: they are the
    # hardest to read on the real captures, and a strip of one is usually unreadable, so
    # they need more cards placed to get as many labels as a number card.
    modifier_counts: tuple[int, ...] = (0, 1, 2, 3, 4)
    modifier_weights: tuple[float, ...] = (0.02, 0.08, 0.25, 0.35, 0.30)
    # How often a hand's modifiers include one of LOOKALIKE_GROUPS (layout.py): two or
    # three modifiers that differ only by a sign or a digit, so the model must tell them
    # apart in one image.
    lookalike_modifier_prob: float = 0.8
    action_counts: tuple[int, ...] = (0, 1, 2)
    action_weights: tuple[float, ...] = (0.60, 0.30, 0.10)

    # Hand layouts and their weights. Everything but "row" overlaps. "column", a neat
    # line of strips with the last card whole, is how players keep a banked hand.
    layouts: tuple[str, ...] = ("column", "overlap", "cascade", "fan", "messy", "row")
    layout_weights: tuple[float, ...] = (0.35, 0.22, 0.06, 0.13, 0.12, 0.12)
    # Cards in a column (hands of other sizes are redrawn).
    column_cards: tuple[int, int] = (4, 10)

    # Other cards on the table, outside the no-duplicate rule.
    stray_counts: tuple[int, ...] = (0, 1, 2, 3)
    stray_weights: tuple[float, ...] = (0.50, 0.25, 0.15, 0.10)
    stray_on_top_prob: float = 0.15
    # A face-up stray is a modifier this many times as often as any other face.
    stray_modifier_weight: float = 3.0
    pile_prob: float = 0.35
    pile_size: tuple[int, int] = (3, 15)
    pile_face_up_top_prob: float = 0.25

    # Camera. Tilt is the angle between the optical axis and the table normal.
    tilt_deg: tuple[float, float] = (0.0, 45.0)
    roll_deg: float = 8.0
    # Which way up the whole table is in the picture: a quarter turn, with these weights
    # for 0, 90, 180 and 270 degrees, plus jitter of this many degrees, or now and then
    # any angle at all. The app turns a portrait frame a quarter turn into the landscape
    # model, so its cards come mostly upright or upside down: these are synth-v2's
    # turns. Equal weights (synth-v3) put half the cards sideways and lost on the real
    # turned captures.
    quarter_turn_weights: tuple[float, float, float, float] = (0.55, 0.0, 0.20, 0.0)
    quarter_turn_jitter_deg: float = 12.0
    any_angle_prob: float = 0.25
    distance_mm: tuple[float, float] = (250.0, 650.0)
    # Framing. "guide": the hand roughly centred and filling much of the frame, as a user
    # lines it up in the app's guide box. "loose": smaller and anywhere in the frame.
    # "partial": larger than the frame and pushed off an edge. Fill is the fraction of the
    # frame the hand's larger side fills; guide_offset the spread of its centre, as a
    # fraction of the frame size.
    framings: tuple[str, ...] = ("guide", "loose", "partial")
    framing_weights: tuple[float, ...] = (0.72, 0.16, 0.12)
    guide_fill: tuple[float, float] = (0.62, 0.92)
    guide_offset: float = 0.05
    loose_fill: tuple[float, float] = (0.35, 0.7)
    partial_fill: tuple[float, float] = (0.85, 1.5)

    # Images with no cards at all, only table, distractors and hands: no labels.
    card_free_share: float = 0.05

    # Occluders.
    hand_occluder_prob: float = 0.35
    # Objects on the table (all unlabelled), near and around the hand, under or over it.
    clutter_counts: tuple[int, ...] = (0, 1, 2, 3, 4, 5, 6)
    clutter_weights: tuple[float, ...] = (0.12, 0.20, 0.22, 0.18, 0.13, 0.09, 0.06)
    clutter_on_top_prob: float = 0.45
    # Objects longer than this (laptops, keyboards, plates) go over the cards less often.
    big_clutter_mm: float = 220.0
    big_clutter_on_top_prob: float = 0.15
    # Where each object comes from, by weight: drawn shapes, real cut-outs in
    # assets/occluders/clutter/ (the game box), COCO instances, web photo cut-outs, and
    # drawn card-like fakes. Sources with nothing loaded drop out and the rest renormalise.
    clutter_sources: tuple[str, ...] = ("synthetic", "real", "coco", "web", "fake")
    clutter_source_weights: tuple[float, ...] = (0.15, 0.12, 0.43, 0.10, 0.20)
    # A fake picked as clutter is now and then a small overlapping row of fakes, like
    # another game's hand.
    fake_row_prob: float = 0.3
    # When real hand photos exist, how often to use them instead of synthetic hands.
    real_occluder_prob: float = 0.6

    # Backgrounds: the share of images on a public photo (COCO or web) instead of one of
    # the table photos in assets/backgrounds/, and of those the share from the web set.
    external_background_share: float = 0.25
    web_background_share: float = 0.5

    # Each card's own colour: a gain on all channels, a gain per channel (white balance
    # and print differences; the orange cut-outs were shot pale and yellow, the real
    # cards look deep orange under warm light), and saturation.
    card_gain: tuple[float, float] = (0.85, 1.1)
    card_tint: float = 0.06
    card_saturation: tuple[float, float] = (0.85, 1.9)

    # Lighting.
    brightness: tuple[float, float] = (0.55, 1.3)
    contrast: tuple[float, float] = (0.75, 1.2)
    gamma: tuple[float, float] = (0.8, 1.25)
    colour_cast: float = 0.12
    shadow_prob: float = 0.35
    glare_prob: float = 0.35
    vignette_prob: float = 0.3
    # A lamp's specular hot spot on the glossy card faces (clipped white at its core,
    # falling off around it, the matte table barely lit), and the hard-edged shadow of
    # a phone or an arm held over the table. Both were on most of the real frames of
    # 18 Dec, under one ceiling lamp.
    hot_spot_prob: float = 0.45
    hot_spot_radius: tuple[float, float] = (0.15, 0.45)  # in card widths
    hard_shadow_prob: float = 0.3
    hard_shadow_darken: tuple[float, float] = (0.3, 0.6)

    # Blur and camera degradation.
    focus_blur_prob: float = 0.35
    focus_sigma: tuple[float, float] = (0.4, 2.2)
    depth_blur_prob: float = 0.15
    depth_sigma: tuple[float, float] = (1.5, 3.5)
    motion_blur_prob: float = 0.25
    motion_length_px: tuple[float, float] = (3.0, 14.0)
    downscale_prob: float = 0.35
    downscale: tuple[float, float] = (0.35, 0.9)

    # A dim room (the captures of 19 Dec): the phone's long exposure leaves the frame
    # about half as bright as under 18 Dec's lamp, noisy and warm, and the hand moving
    # smears it. Drawn together as one condition, which the cap on strong effects counts
    # once and always keeps. The gain is in linear light (0.2 gives 19 Dec's mean grey
    # of 46 from 18 Dec's 98); the smear is in pixels at 640 wide (19 Dec's lock frames
    # measure like 8 to 12, its samples up to 20). The phone smooths its sensor noise, so
    # the grain stays fine. Off unless asked for (--low-light).
    low_light_prob: float = 0.0
    low_light_gain: tuple[float, float] = (0.12, 0.4)
    low_light_noise: tuple[float, float] = (0.012, 0.035)
    low_light_motion_prob: float = 0.85
    low_light_motion_px: tuple[float, float] = (5.0, 25.0)
    low_light_warmth: tuple[float, float] = (0.04, 0.2)
    # Rainbow glare off the cards' holographic foil: bands of shifting hue across the
    # card faces, under a lamp or a phone's torch. Off unless asked for (--foil).
    foil_prob: float = 0.0
    foil_strength: tuple[float, float] = (0.2, 0.55)
    noise_prob: float = 0.7
    noise_sigma: tuple[float, float] = (0.0, 0.035)
    jpeg_quality: tuple[int, int] = (40, 95)

    # Strong degradations, and how many one image may have. Past these thresholds an
    # effect counts as strong: blur sigma (focus or depth) or motion length in pixels,
    # noise sigma, colour cast (largest channel gain away from 1), JPEG quality,
    # downscale factor, brightness (dim), and the hand's cards narrower than small_card_px.
    # Effects over the cap are redrawn in their mild range.
    max_strong_effects: int = 1
    strong_blur_sigma: float = 1.6
    strong_motion_px: float = 8.0
    strong_noise_sigma: float = 0.026
    strong_cast: float = 0.15
    strong_jpeg_quality: int = 50
    strong_downscale: float = 0.55
    strong_dim: float = 0.65
    small_card_px: float = 32.0

    def to_dict(self) -> dict:
        return asdict(self)
