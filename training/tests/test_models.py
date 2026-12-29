import torch

from banked_train.exp import MODELS, build_model
from banked_train.model_io import load_checkpoint, save_checkpoint


def test_tiny_is_wider_without_depthwise_convolutions():
    nano, tiny = build_model(23, "nano"), build_model(23, "tiny")
    assert sum(p.numel() for p in tiny.parameters()) > 5 * sum(p.numel() for p in nano.parameters())
    assert MODELS["tiny"]["width"] == 0.375 and not MODELS["tiny"]["depthwise"]


def test_checkpoints_say_their_size_and_old_ones_load_as_nano(tmp_path):
    tiny = build_model(23, "tiny")
    save_checkpoint(tmp_path / "t.pth", tiny, {"input_size": [384, 640], "model": "tiny"})
    loaded, meta = load_checkpoint(tmp_path / "t.pth")
    assert meta["model"] == "tiny"
    assert sum(p.numel() for p in loaded.parameters()) == sum(p.numel() for p in tiny.parameters())
    save_checkpoint(tmp_path / "n.pth", build_model(23), {"input_size": [384, 640]})
    nano, _ = load_checkpoint(tmp_path / "n.pth")
    with torch.no_grad():
        assert nano(torch.zeros(1, 3, 384, 640)).shape == (1, 5040, 28)


def test_sidecar_names_the_checkpoint_from_the_repo_root(tmp_path):
    import json

    from banked_train.dataset import REPO_ROOT
    from banked_train.export import write_sidecar

    meta = {"model": "nano", "ap50_95": 0.5, "epoch": 3}
    write_sidecar(tmp_path / "a.json", REPO_ROOT / "training" / "runs" / "r1" / "best.pth", 384, 640, meta)
    assert json.loads((tmp_path / "a.json").read_text())["checkpoint"] == "training/runs/r1/best.pth"
    write_sidecar(tmp_path / "b.json", tmp_path / "elsewhere" / "best.pth", 384, 640, meta)
    assert json.loads((tmp_path / "b.json").read_text())["checkpoint"] == "best.pth"
