import re

from banked_gen.classes import CLASS_NAMES
from banked_gen.dataset import categories
from banked_gen.paths import GENERATOR_ROOT


def test_class_list_matches_docs():
    """The class table in docs/classes.md is the source of truth; ids are list positions."""
    doc = (GENERATOR_ROOT.parent / "docs" / "classes.md").read_text()
    expected: dict[int, str] = {}
    for line in doc.splitlines():
        m = re.match(r"\|\s*(\d+)(?:–(\d+))?\s*\|\s*`(\w+)`(?:\s*…\s*`(\w+)`)?", line)
        if not m:
            continue
        first, last, name = int(m.group(1)), m.group(2), m.group(3)
        if last:  # the "0–12 | n0 … n12" row
            for i in range(first, int(last) + 1):
                expected[i] = f"n{i}"
        else:
            expected[first] = name
    assert expected == dict(enumerate(CLASS_NAMES))
    assert len(CLASS_NAMES) == 23


def test_coco_categories_use_class_ids():
    cats = categories()
    assert [c["id"] for c in cats] == list(range(23))
    assert [c["name"] for c in cats] == CLASS_NAMES
