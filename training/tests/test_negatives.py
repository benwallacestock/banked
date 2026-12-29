from banked_train.eval_negatives import NegativeResult, format_report, source_of, summarise


def results():
    return [
        NegativeResult("coco_1.jpg", "coco", {"freeze": 0.8, "n3": 0.35}),
        NegativeResult("coco_2.jpg", "coco", {}),
        NegativeResult("box_a.jpg", "box", {"freeze": 0.54, "back": 0.62}),
        NegativeResult("web_x.jpg", "web", {"n7": 0.45}),
    ]


def test_counts_at_threshold():
    s = summarise(results(), 0.5)
    assert s["photos"] == 4
    assert s["flagged"] == 2
    assert s["detections"] == 3
    assert s["per_photo"] == 0.75
    assert s["per_class"] == {"freeze": 2, "back": 1}
    assert s["per_source"] == {"coco": [2, 1], "box": [1, 1], "web": [1, 0]}


def test_lower_threshold_counts_more():
    s = summarise(results(), 0.3)
    assert s["flagged"] == 3 and s["detections"] == 5


def test_empty_folder_summary():
    s = summarise([], 0.5)
    assert s["photos"] == 0 and s["per_photo"] == 0.0


def test_source_from_csv_then_prefix():
    assert source_of("coco_1.jpg", {}) == "coco"
    assert source_of("box_a.jpg", {"box_a.jpg": "web"}) == "web"
    assert source_of("IMG_1.jpg", {}) == "other"


def test_report_lists_worst_first():
    text = "\n".join(format_report(results(), 0.5))
    assert "2 of 4 photos have a detection" in text
    worst = text.split("Worst")[1].splitlines()
    assert "coco_1.jpg" in worst[1] and "box_a.jpg" in worst[2]
