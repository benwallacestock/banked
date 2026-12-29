"""The picture measures match the page's (app/src/scan/quality.ts)."""

import numpy as np

from banked_train.captures import picture_quality


def stripes(smear: int, level: float) -> np.ndarray:
    row = (np.arange(640) // 16 % 2).astype(float)
    if smear:
        row = np.convolve(row, np.ones(smear) / smear, mode="same")
    img = 30 + row[None, :, None] * level
    return np.repeat(np.repeat(img, 384, axis=0), 3, axis=2).astype(np.uint8)


def test_smear_lowers_sharpness_and_darkness_does_not():
    sharp, dark, smeared = picture_quality(stripes(0, 160)), picture_quality(stripes(0, 40)), picture_quality(stripes(48, 160))
    assert sharp["sharpness"] > 0.6
    assert abs(dark["sharpness"] - sharp["sharpness"]) < 0.05
    assert smeared["sharpness"] < sharp["sharpness"] / 2
    assert dark["brightness"] < 65 < sharp["brightness"]


def test_flat_picture_has_no_sharpness():
    assert picture_quality(np.full((384, 640, 3), 90, np.uint8)) == {"brightness": 90.0, "sharpness": 0.0}
