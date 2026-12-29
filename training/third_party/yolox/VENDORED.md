# Vendored YOLOX

- Upstream: https://github.com/Megvii-BaseDetection/YOLOX
- Commit: `6ddff4824372906469a7fae2dc3206c7aa4bbaee` (8 June 2025, the latest on `main` when vendored)
- Licence: Apache 2.0, see `LICENSE`
- Copied: the `yolox/` package directory, with one small patch (`mps.patch`, below)

## Why it is vendored

Neither upstream install route works on Apple silicon with a current Python:

- `pip install yolox` (PyPI 0.3.0, 2022) pins `onnxruntime==1.8.0`, which has no wheels for Python 3.10 or later.
- Installing from git runs upstream's `setup.py`, which asserts that torch is importable at build time (to compile a C++ COCO-eval extension). uv and pip build in an isolated environment without torch, so the build fails.

`pyproject.toml` here packages the same Python source without the extension. Nothing in banked uses the extension or upstream's `Trainer`, which is CUDA-only (CUDA streams, `torch.cuda.amp`, `.cuda()` calls). banked has its own training loop in `banked_train/train.py` that uses YOLOX's model, losses, data augmentation, LR schedule and EMA, and runs on MPS or CPU.

## Patch for Apple silicon (`mps.patch`)

Upstream casts tensors with `x.type(y.type())`, passing a type string such as `torch.cuda.FloatTensor`. On MPS that string is `torch.mps.FloatTensor`, which `Tensor.type()` rejects (`ValueError: invalid type`), so the first training step fails. The patch changes those four casts to `x.to(y)`, which keeps the same dtype and device on every backend:

- `yolox/models/yolo_head.py`: the anchor grids in `get_output_and_grid` and `decode_outputs`
- `yolox/models/losses.py` and `yolox/utils/boxes.py`: the overlap mask in the IoU calculations

The patch also adds a one-line notice under the copyright line of each of those three files saying it was modified from upstream for Banked, as the Apache 2.0 licence asks of changed files.

No CPU fallback (`PYTORCH_ENABLE_MPS_FALLBACK`) is needed: with the patch, every op in training, evaluation and export runs on MPS.

To update: replace `yolox/` with a newer upstream copy, update the commit above and the version in `pyproject.toml`, re-apply `mps.patch` (`patch -p1 < mps.patch` from this folder), then `uv lock`.
