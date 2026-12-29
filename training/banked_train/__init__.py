"""Training, export and evaluation for the banked card detector."""

import os

# If an op has no MPS kernel, run it on the CPU (PyTorch prints a warning)
# instead of failing. Must be set before torch is imported.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
