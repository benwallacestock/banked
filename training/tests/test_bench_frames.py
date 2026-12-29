import numpy as np

from banked_train.bench_frames import choose, evenly, fit, model_input


def test_evenly_spreads_over_the_list_first_and_last_included():
    assert evenly(list(range(10)), 4) == [0, 3, 6, 9]
    assert evenly([1, 2], 5) == [1, 2]
    assert evenly([7, 8, 9], 1) == [7]


def test_choose_passes_over_frames_of_an_earlier_set(tmp_path):
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    (tmp_path / "a" / "labels.csv").write_text("photo,layout,cards\nx.jpg,overlapped,5 back\ny.jpg,spread,7 +4\n")
    (tmp_path / "b" / "labels.csv").write_text("photo,layout,cards\nx.jpg,overlapped,5\nz.jpg,overlapped,x2 12\n")
    frames = choose(tmp_path, sets=(("a", 1, "A"), ("b", 5, "B")))
    assert [f["name"] for f in frames] == ["A_x", "B_z"]
    # Card backs are left out; classes in class order.
    assert frames[0]["expected"] == ["n5"]
    assert frames[1]["expected"] == ["n12", "x2"]


def test_fit_scales_as_the_letterbox_and_leaves_the_padding_to_the_app():
    img = np.zeros((1080, 1800, 3), np.uint8)
    assert fit(img, (640, 384)).shape == (384, 640, 3)
    assert fit(img, (576, 352)).shape == (345, 576, 3)
    x = model_input(fit(img, (576, 352)), (576, 352))
    assert x.shape == (1, 3, 352, 576)
    assert (x[0, :, 345:, :] == 114).all() and (x[0, :, :345, :] == 0).all()
