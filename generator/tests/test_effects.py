"""The cap on strong photometric effects, and how blur unlabels cards."""

from dataclasses import replace

import numpy as np

from banked_gen.augment import Effects, blur_sigma, cap_effects, sample_effects, strong_effects
from banked_gen.config import Config
from banked_gen.render import CardLabel
from banked_gen.scene import drop_blurred

CFG = Config()
EVERYTHING = Effects(brightness=0.6, cast=(1.2, 1.0, 0.88), focus_sigma=2.0, motion_px=12.0, downscale=0.4,
                     noise_sigma=0.03, jpeg_quality=42)


def test_strong_effects_named():
    assert strong_effects(Effects(), CFG) == []
    assert strong_effects(EVERYTHING, CFG) == ["blur", "noise", "cast", "jpeg", "downscale", "dim"]
    assert strong_effects(replace(Effects(), small=True), CFG) == ["small"]


def test_cap_keeps_one_and_redraws_the_rest_mild():
    for seed in range(50):
        capped = cap_effects(EVERYTHING, np.random.default_rng(seed), CFG)
        assert len(strong_effects(capped, CFG)) == 1
        assert len(capped.redrawn) == 5
        # A redrawn effect stays on, only milder.
        assert capped.focus_sigma > 0 and capped.noise_sigma > 0 and capped.downscale < 1


def test_cap_redraws_each_kind_at_some_seed():
    kept = {strong_effects(cap_effects(EVERYTHING, np.random.default_rng(s), CFG), CFG)[0] for s in range(200)}
    assert kept == {"blur", "noise", "cast", "jpeg", "downscale", "dim"}


def test_small_hand_uses_up_the_cap():
    capped = cap_effects(replace(EVERYTHING, small=True), np.random.default_rng(0), CFG)
    assert strong_effects(capped, CFG) == ["small"]


def test_cap_of_zero_and_of_two():
    none = cap_effects(EVERYTHING, np.random.default_rng(1), replace(CFG, max_strong_effects=0))
    assert strong_effects(none, CFG) == []
    two = cap_effects(EVERYTHING, np.random.default_rng(1), replace(CFG, max_strong_effects=2))
    assert len(strong_effects(two, CFG)) == 2


def test_within_cap_is_untouched():
    mild = replace(Effects(), noise_sigma=0.03)
    assert cap_effects(mild, np.random.default_rng(0), CFG) is mild


def test_sampled_images_never_exceed_the_cap():
    rng = np.random.default_rng(7)
    counts = [len(strong_effects(cap_effects(sample_effects(rng, CFG), rng, CFG), CFG)) for _ in range(2000)]
    assert max(counts) == 1
    assert 0.2 < np.mean(counts) < 0.9  # strong effects still happen, one at a time


def test_blur_sigma_adds_in_quadrature():
    assert blur_sigma(Effects()) == 0
    assert np.isclose(blur_sigma(Effects(focus_sigma=3.0, motion_px=4 * np.sqrt(12))), 5.0)
    assert np.isclose(blur_sigma(Effects(depth_sigma=2.0), depth=0.5), 1.0)


def label(width_px):
    return CardLabel(0, 100, 100.0, 1.0, (0, 0, 10, 10), True, width_px=width_px)


def test_blurred_cards_lose_their_labels():
    quad = np.array([[100, 100], [160, 100], [160, 184], [100, 184]], float)
    effects = Effects(focus_sigma=3.0)  # 0.06 of a card 50 px wide
    small, large = label(40.0), label(60.0)
    drop_blurred([small, large], [quad, quad], effects, CFG)
    assert not small.labelled and small.dropped == "blurred"
    assert large.labelled and large.dropped is None


def test_hot_spot_whitens_card_faces_not_the_table():
    from banked_gen.augment import hot_spot

    img = np.full((120, 200, 3), 0.4, np.float32)
    cards = np.zeros((120, 200), np.uint8)
    cards[30:90, 40:100] = 1
    out = hot_spot(img, np.random.default_rng(1), cards, card_px=60.0, radius=(0.6, 0.7))
    lift = out - img
    assert out[cards == 1].max() > 0.99  # its core clips to white
    assert lift[cards == 1].mean() > 4 * lift[:, 150:].mean()  # the table barely lit
    assert hot_spot(img, np.random.default_rng(1), np.zeros_like(cards), 60.0, (0.2, 0.7)) is img


def test_hard_shadow_is_sharp_and_darkens_by_its_range():
    from banked_gen.augment import hard_shadow

    img = np.full((384, 640, 3), 0.8, np.float32)
    for seed in range(20):
        out = hard_shadow(img, np.random.default_rng(seed), (0.3, 0.6))
        ratio = out[..., 0] / 0.8
        dark = ratio < 0.95
        assert 0.02 < dark.mean() < 0.7  # a shape, not the whole frame
        assert 0.38 <= ratio.min() <= 0.71
        # Sharp: most of the frame is either fully shaded or untouched.
        assert ((ratio > 0.99) | (ratio < ratio.min() + 0.02)).mean() > 0.85


def test_new_lighting_effects_are_drawn_at_their_rates():
    cfg = Config()
    rng = np.random.default_rng(3)
    effects = [sample_effects(rng, cfg) for _ in range(2000)]
    assert abs(np.mean([e.hot_spot for e in effects]) - cfg.hot_spot_prob) < 0.04
    assert abs(np.mean([e.hard_shadow for e in effects]) - cfg.hard_shadow_prob) < 0.04


LOW = replace(CFG, low_light_prob=1.0)


def test_low_light_is_dark_noisy_warm_and_mostly_smeared():
    rng = np.random.default_rng(5)
    effects = [sample_effects(rng, LOW) for _ in range(500)]
    assert all(e.low_light for e in effects)
    lo, hi = (g ** (1 / 2.2) for g in LOW.low_light_gain)
    assert all(lo <= e.brightness <= hi for e in effects)
    assert all(LOW.low_light_noise[0] <= e.noise_sigma <= LOW.low_light_noise[1] for e in effects)
    # Warmer on the whole: red (BGR's last) up against blue, past the cast drawn for any image.
    assert np.mean([e.cast[2] / e.cast[0] for e in effects]) > 1.12
    smeared = [e.motion_px for e in effects if e.motion_px]
    assert abs(len(smeared) / 500 - LOW.low_light_motion_prob) < 0.06
    assert min(smeared) >= 5 and max(smeared) <= 25


def test_low_light_counts_once_and_is_never_redrawn():
    dark = replace(EVERYTHING, low_light=True, jpeg_quality=95, downscale=1.0)
    assert strong_effects(dark, CFG) == ["low_light"]
    for seed in range(20):
        capped = cap_effects(replace(dark, downscale=0.4), np.random.default_rng(seed), CFG)
        assert strong_effects(capped, CFG) == ["low_light"]
        assert capped.motion_px == 12.0 and capped.brightness == 0.6  # its parts untouched
        assert capped.downscale >= CFG.strong_downscale  # the other strong one made mild
    rng = np.random.default_rng(9)
    assert all(len(strong_effects(cap_effects(sample_effects(rng, LOW), rng, LOW), LOW)) <= 2 for _ in range(300))


def test_without_low_light_or_foil_the_draws_are_as_before():
    a, b = np.random.default_rng(11), np.random.default_rng(11)
    plain = [sample_effects(a, CFG) for _ in range(50)]
    assert not any(e.low_light or e.foil for e in plain)
    # Switched off, they take nothing from the random stream.
    off = replace(CFG, low_light_prob=0.0, foil_prob=0.0)
    assert [sample_effects(b, off) for _ in range(50)] == plain


def test_foil_glare_colours_card_faces_not_the_table():
    from banked_gen.augment import foil_glare

    img = np.full((120, 200, 3), 0.4, np.float32)
    cards = np.zeros((120, 200), np.uint8)
    cards[30:90, 40:100] = 1
    out = foil_glare(img, np.random.default_rng(2), cards, card_px=60.0, strength=(0.6, 0.7))
    lift = out - img
    assert lift[cards == 1].mean() > 10 * max(lift[:, 150:].mean(), 1e-4)
    # A rainbow: the lift differs between channels across the band.
    face = lift[cards == 1]
    assert np.abs(face[:, 0] - face[:, 2]).max() > 0.1
    assert foil_glare(img, np.random.default_rng(2), np.zeros_like(cards), 60.0, (0.3, 0.7)) is img
