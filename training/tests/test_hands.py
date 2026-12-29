import numpy as np
import pytest

from banked_train.classes import CLASS_ID, CLASS_NAMES
from banked_train.detect import best_per_class
from banked_train.hands import HandLabel, format_summary, judge_hand, summarise


def label(cards, layout="spread", photo="p.jpg"):
    return HandLabel(photo, layout, frozenset(cards), 1)


def test_exact_match_is_right():
    r = judge_hand(label({"n3", "n7", "plus4"}), {"n3", "n7", "plus4"})
    assert r.right and r.score_right
    assert r.missed == set() and r.invented == set()


def test_missed_and_invented():
    r = judge_hand(label({"n3", "n7", "plus4"}), {"n3", "n8", "plus4", "x2"})
    assert not r.right
    assert r.missed == {"n7"}
    assert r.invented == {"n8", "x2"}


def test_back_ignored_by_default():
    r = judge_hand(label({"n1", "n2"}), {"n1", "n2", "back"})
    assert r.right
    r = judge_hand(label({"n1", "back"}), {"n1"})
    assert r.right


def test_back_counted_when_asked():
    r = judge_hand(label({"n1", "n2"}), {"n1", "n2", "back"}, include_back=True)
    assert not r.right and r.invented == {"back"}


def test_action_cards_count_for_right_but_not_score_right():
    r = judge_hand(label({"n1", "freeze"}), {"n1"})
    assert not r.right and r.score_right
    r = judge_hand(label({"n1"}), {"n1", "second_chance"})
    assert not r.right and r.score_right
    r = judge_hand(label({"n1", "x2"}), {"n1", "freeze"})
    assert not r.right and not r.score_right


def test_empty_hand():
    assert judge_hand(label(set()), set()).right
    assert not judge_hand(label(set()), {"n4"}).right


def test_summary_by_layout_with_gates():
    results = [judge_hand(label({"n1"}, "spread", f"s{i}"), {"n1"}) for i in range(19)]
    results.append(judge_hand(label({"n1"}, "spread", "s19"), {"n7"}))  # 19/20 = 95%
    results += [judge_hand(label({"n2", "n6"}, "overlapped", f"o{i}"), {"n2", "n6"}) for i in range(4)]
    results.append(judge_hand(label({"n2", "n6"}, "overlapped", "o4"), {"n2", "n9"}))  # 4/5 = 80%
    s = summarise(results)

    assert (s.layouts["spread"].hands, s.layouts["spread"].right) == (20, 19)
    assert s.layouts["spread"].accuracy == pytest.approx(0.95)
    assert s.passes("spread") is True
    assert s.layouts["overlapped"].accuracy == pytest.approx(0.8)
    assert s.passes("overlapped") is False

    assert (s.classes["n1"].present, s.classes["n1"].found) == (20, 19)
    assert s.classes["n7"].invented == 1
    assert (s.classes["n6"].present, s.classes["n6"].found) == (5, 4)
    assert s.swaps[("n1", "n7")] == 1 and s.swaps[("n6", "n9")] == 1
    assert [r.photo for r in s.wrong] == ["s19", "o4"]


def test_summary_with_no_overlapped_hands():
    s = summarise([judge_hand(label({"n1"}), {"n1"})])
    assert s.layouts["overlapped"].accuracy is None
    assert s.passes("overlapped") is None


def test_format_summary_lists_wrong_hands():
    s = summarise([
        judge_hand(label({"n3", "n7"}, photo="a.jpg"), {"n3", "n8"}),
        judge_hand(label({"n3"}, "overlapped", photo="b.jpg"), {"n3"}),
    ])
    text = format_summary(s)
    assert "a.jpg (spread): missed n7; invented n8" in text
    assert "FAIL" in text and "PASS" in text
    assert "n7 -> n8" in text


def anchors(*rows):
    """Rows of (class, objectness, class prob, cx, cy, w, h) -> model output array."""
    pred = np.zeros((len(rows), 5 + len(CLASS_NAMES)), dtype=np.float32)
    for i, (cls, obj, p, cx, cy, w, h) in enumerate(rows):
        pred[i, :5] = (cx, cy, w, h, obj)
        pred[i, 5 + CLASS_ID[cls]] = p
    return pred


def test_best_per_class_keeps_highest_scoring_box_of_each_class():
    pred = anchors(
        ("n7", 0.9, 0.9, 100, 50, 20, 40),
        ("n7", 0.95, 0.95, 110, 50, 20, 40),  # best n7
        ("n3", 0.8, 0.9, 200, 50, 20, 40),
        ("x2", 0.5, 0.5, 300, 50, 20, 40),  # 0.25, below threshold
    )
    best = best_per_class(pred, ratio=0.5, conf=0.5)
    assert set(best) == {"n7", "n3"}
    assert best["n7"].score == pytest.approx(0.9025)
    assert best["n7"].box == pytest.approx((200, 60, 240, 140))  # undone by ratio 0.5


def test_best_per_class_one_vote_per_anchor():
    # One anchor fairly sure of both n6 and n9: only its top class counts.
    pred = anchors(("n6", 0.95, 0.9, 100, 50, 20, 40))
    pred[0, 5 + CLASS_ID["n9"]] = 0.8
    assert set(best_per_class(pred, conf=0.5)) == {"n6"}


def test_best_per_class_empty():
    assert best_per_class(np.zeros((0, 28)), conf=0.5) == {}
