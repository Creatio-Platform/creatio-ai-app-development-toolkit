"""Assemble the installable plugin tree from the layered source tree.

The repository keeps skills in two layers, ``portable/`` and ``toolkit/``, while
every host and the installer read one flat plugin tree: ``skills/<name>/``,
``hooks/``, ``modules/rca/``, ``runtime/`` and the plugin manifests at the root.
``.release-manifest.json`` names that tree. ``plugin_runtime`` and
``release_extras`` list the installed paths, and ``sources`` maps an installed
path to the source path it is built from. An installed path without an entry is
copied from the same path in the repository.

The assembled tree carries a ``.release-manifest.json`` without ``sources``, so
an installer run from that tree copies it as it is.

Usage: ``python3 installer/build_plugin.py --out <dir>`` builds the release
tree (plugin runtime and release extras). ``--runtime-only`` leaves the release
extras out.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

RELEASE_MANIFEST_FILENAME = ".release-manifest.json"
SOURCES_KEY = "sources"
IGNORED = shutil.ignore_patterns("__pycache__", "*.pyc", "node_modules")


def read_manifest(repo_root: Path) -> dict:
    return json.loads((repo_root / RELEASE_MANIFEST_FILENAME).read_text(encoding="utf-8"))


def is_layered(repo_root: Path) -> bool:
    """True for a source checkout, whose manifest maps installed paths to sources."""
    path = repo_root / RELEASE_MANIFEST_FILENAME
    if not path.is_file():
        return False
    try:
        return bool(read_manifest(repo_root).get(SOURCES_KEY))
    except (OSError, ValueError):
        return False


def _safe(relative: str) -> str:
    parts = Path(relative).parts
    if not relative or Path(relative).is_absolute() or ".." in parts:
        raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} contains an unsafe path: {relative!r}")
    return relative


def _copy(source: Path, target: Path) -> None:
    if source.is_dir():
        shutil.copytree(source, target, ignore=IGNORED, dirs_exist_ok=True)
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)


def _under(path: str, parent: str) -> bool:
    return path == parent or path.startswith(parent + "/")


def assemble_paths(repo_root: Path, installed_paths: list[str], out: Path) -> None:
    """Copy each installed path into *out*, built from its sources.

    An installed path is the repository path of the same name when it exists,
    with every mapped source under it laid over it, the shorter installed path
    first. An installed path with neither is an error, so a stale manifest
    cannot ship a tree with a hole in it.
    """
    sources = {_safe(k): _safe(v) for k, v in (read_manifest(repo_root).get(SOURCES_KEY) or {}).items()}
    for installed in installed_paths:
        _safe(installed)
        own = repo_root / installed
        mapped = sorted((k for k in sources if _under(k, installed)), key=lambda k: (k.count("/"), k))
        if not own.exists() and not mapped:
            raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} references missing path: {installed}")
        if own.exists():
            _copy(own, out / installed)
        for key in mapped:
            source = repo_root / sources[key]
            if not source.exists():
                raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} maps {key} to missing source {sources[key]}")
            _copy(source, out / key)


def assemble(repo_root: Path, out: Path, runtime_only: bool = False) -> Path:
    """Build the flat plugin tree of *repo_root* into *out* and return *out*."""
    manifest = read_manifest(repo_root)
    paths = list(manifest.get("plugin_runtime") or [])
    if not runtime_only:
        paths += list(manifest.get("release_extras") or [])
    out.mkdir(parents=True, exist_ok=True)
    assemble_paths(repo_root, paths, out)
    flat = {k: v for k, v in manifest.items() if k != SOURCES_KEY}
    (out / RELEASE_MANIFEST_FILENAME).write_text(json.dumps(flat, indent=2) + "\n", encoding="utf-8")
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble the flat plugin tree from the layered source tree.")
    parser.add_argument("--out", required=True, type=Path, help="Empty or missing directory to build into.")
    parser.add_argument("--runtime-only", action="store_true", help="Leave the release extras out.")
    args = parser.parse_args(argv)
    out = args.out.resolve()
    if out.exists() and any(out.iterdir()):
        print(f"ERROR: {out} is not empty", file=sys.stderr)
        return 1
    try:
        assemble(Path(__file__).resolve().parents[1], out, runtime_only=args.runtime_only)
    except RuntimeError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
