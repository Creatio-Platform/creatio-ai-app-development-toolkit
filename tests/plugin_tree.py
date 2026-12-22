"""Assemble the host-facing plugin once for each test module that uses it."""

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "installer"))
try:
    import build_plugin
finally:
    sys.path.pop(0)


def assemble_for_module():
    directory = tempfile.TemporaryDirectory()
    unittest.addModuleCleanup(directory.cleanup)
    return build_plugin.assemble(ROOT, Path(directory.name).resolve())
