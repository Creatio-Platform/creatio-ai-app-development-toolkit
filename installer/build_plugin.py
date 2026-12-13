"""Assemble the installable plugin tree from the layered source tree.

The repository keeps skills in two layers, ``portable/`` and ``toolkit/``, while
every host and the installer read one flat plugin tree: ``skills/<name>/``,
``hooks/``, ``modules/rca/``, ``runtime/`` and the plugin manifests at the root.
``.release-manifest.json`` names that tree. ``plugin_runtime`` and
``release_extras`` list the installed paths, and ``sources`` maps an installed
path to the source path it is built from. An installed path without an entry is
copied from the same path in the repository.

The assembled tree carries a ``.release-manifest.json`` without ``sources`` and
``release_branch_extras``, so an installer run from that tree copies it as it is.

Usage: ``python3 installer/build_plugin.py --out <dir>`` builds the release
tree (plugin runtime and release extras). ``--runtime-only`` leaves the release
extras out. ``--release-branch`` adds ``release_branch_extras``: files the
``release`` branch carries for a git checkout of it (``.gitattributes`` keeps the
line endings hosts need) and for the links in its README, but the zip does not.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path, PurePosixPath

RELEASE_MANIFEST_FILENAME = ".release-manifest.json"
SOURCES_KEY = "sources"
SKIPPED_PARTS = frozenset({"__pycache__", "node_modules"})
IGNORED = shutil.ignore_patterns(*SKIPPED_PARTS, "*.pyc")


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
    """A manifest path is a relative POSIX path inside the repository, on every OS."""
    parts = PurePosixPath(relative).parts if isinstance(relative, str) else ()
    if (
        not parts
        or relative.startswith("/")
        or "\\" in relative
        or ":" in relative
        or any(part in ("..", ".") for part in parts)
    ):
        raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} contains an unsafe path: {relative!r}")
    return relative


def _refuse_links(source: Path) -> None:
    """A symbolic link is refused: the built tree is published, and a link could pull in a file from outside it."""
    paths = [source]
    if source.is_dir() and not source.is_symlink():
        paths += [p for p in source.rglob("*") if not SKIPPED_PARTS.intersection(p.relative_to(source).parts)]
    for path in paths:
        if path.is_symlink():
            raise RuntimeError(f"symbolic link in the plugin sources: {path}")


def _inside(repo_root: Path, source: Path) -> None:
    """A source resolves inside the repository: a link in a parent folder cannot point the build outside it."""
    if not source.resolve().is_relative_to(repo_root.resolve()):
        raise RuntimeError(f"plugin source resolves outside the repository: {source}")


def _copy(source: Path, target: Path) -> None:
    _refuse_links(source)
    if source.is_dir():
        shutil.copytree(source, target, ignore=IGNORED, dirs_exist_ok=True)
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)


def _under(path: str, parent: str) -> bool:
    return path == parent or path.startswith(parent + "/")


def _refuse_kept_installed(repo_root: Path, installed: str, mapped: list[str], sources: dict[str, str]) -> None:
    """A mapped path is built from its source alone: a folder kept at its installed path would ship
    files its source does not hold."""
    for key in mapped:
        if key != installed and (repo_root / key).exists():
            raise RuntimeError(f"{key} exists beside its source {sources[key]}; remove it")


def _copy_mapped(repo_root: Path, mapped: list[str], sources: dict[str, str], out: Path) -> None:
    for key in mapped:
        source = repo_root / sources[key]
        if not source.exists():
            raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} maps {key} to missing source {sources[key]}")
        _inside(repo_root, source)
        _copy(source, out / key)


def _assemble_one(repo_root: Path, installed: str, sources: dict[str, str], out: Path) -> None:
    _safe(installed)
    own = repo_root / installed
    mapped = sorted((k for k in sources if _under(k, installed)), key=lambda k: (k.count("/"), k))
    if not own.exists() and not mapped:
        raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} references missing path: {installed}")
    _refuse_kept_installed(repo_root, installed, mapped, sources)
    if own.exists():
        _inside(repo_root, own)
        _copy(own, out / installed)
    _copy_mapped(repo_root, mapped, sources, out)


def assemble_paths(repo_root: Path, installed_paths: list[str], out: Path) -> None:
    """Copy each installed path into *out*, built from its sources.

    An installed path is the repository path of the same name when it exists,
    with every mapped source under it laid over it, the shorter installed path
    first. An installed path with neither is an error, so a stale manifest
    cannot ship a tree with a hole in it.
    """
    sources = {_safe(k): _safe(v) for k, v in (read_manifest(repo_root).get(SOURCES_KEY) or {}).items()}
    for installed in installed_paths:
        _assemble_one(repo_root, installed, sources, out)


def assemble(repo_root: Path, out: Path, runtime_only: bool = False, release_branch: bool = False) -> Path:
    """Build the flat plugin tree of *repo_root* into *out* and return *out*."""
    manifest = read_manifest(repo_root)
    paths = list(manifest.get("plugin_runtime") or [])
    if not runtime_only:
        paths += list(manifest.get("release_extras") or [])
    if release_branch:
        paths += list(manifest.get("release_branch_extras") or [])
    out.mkdir(parents=True, exist_ok=True)
    assemble_paths(repo_root, paths, out)
    # The built tree is flat and final: the source map and the branch extras say nothing about it.
    flat = {k: v for k, v in manifest.items() if k not in (SOURCES_KEY, "release_branch_extras")}
    # Bytes, not text mode: the manifest keeps LF line endings on Windows too.
    (out / RELEASE_MANIFEST_FILENAME).write_bytes((json.dumps(flat, indent=2) + "\n").encode("utf-8"))
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble the flat plugin tree from the layered source tree.")
    parser.add_argument("--out", required=True, type=Path, help="Empty or missing directory to build into.")
    parser.add_argument("--runtime-only", action="store_true", help="Leave the release extras out.")
    parser.add_argument("--release-branch", action="store_true", help="Add the release branch extras.")
    args = parser.parse_args(argv)
    out = args.out.resolve()
    if out.exists() and any(out.iterdir()):
        print(f"ERROR: {out} is not empty", file=sys.stderr)
        return 1
    try:
        assemble(
            Path(__file__).resolve().parents[1], out,
            runtime_only=args.runtime_only, release_branch=args.release_branch,
        )
    except RuntimeError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
