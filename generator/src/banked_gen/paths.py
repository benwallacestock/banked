"""Default locations, all relative to the generator/ folder."""

from pathlib import Path

GENERATOR_ROOT = Path(__file__).resolve().parents[2]
ASSETS_DIR = GENERATOR_ROOT / "assets"
PLACEHOLDER_DIR = ASSETS_DIR / "placeholder"
OUT_DIR = GENERATOR_ROOT / "out"
DEFAULT_DATASET = OUT_DIR / "synth"
