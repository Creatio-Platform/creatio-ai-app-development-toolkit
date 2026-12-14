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

The full tree is the full Toolkit plugin. The ``plugins`` map of the manifest
splits it into plugins by domain: each domain lists the installed paths it
takes from the full tree, and ``plugins/<domain>/`` holds its own host
manifests, laid over them. ``--release-branch`` adds the domain plugins under
``plugins/<domain>/`` and points their marketplace entries at those folders by
relative path: hosts resolve a relative path in the clone they read the
marketplace from, and only the ``release`` branch holds the built plugins.
``--plugins`` builds the domain plugins alone, one folder each.
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path, PurePosixPath

RELEASE_MANIFEST_FILENAME = ".release-manifest.json"
SOURCES_KEY = "sources"
PLUGINS_KEY = "plugins"
PLUGIN_SOURCES = "plugins"
# The full plugin and the release tree describe themselves; these keys only say how to build them.
BUILD_KEYS = (SOURCES_KEY, "release_branch_extras", PLUGINS_KEY)
MARKETPLACE_FILES = (
    ".claude-plugin/marketplace.json",
    ".agents/plugins/marketplace.json",
    ".github/plugin/marketplace.json",
)
NAME_MANIFEST = ".claude-plugin/plugin.json"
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


def _is_within(path, root):
    try:
        path.relative_to(root)
    except ValueError:
        return False
    return True


def _inside(repo_root: Path, source: Path) -> None:
    """A source resolves inside the repository: a link in a parent folder cannot point the build outside it."""
    if not _is_within(source.resolve(), repo_root.resolve()):
        raise RuntimeError(f"plugin source resolves outside the repository: {source}")


def _merge_tree(source: Path, target: Path) -> None:
    """Copy *source* over *target*, keeping what is there; the layers of a plugin overlay one another.

    Written out by hand because dirs_exist_ok needs Python 3.8, and the dev toolchain accepts 3.7.
    """
    target.mkdir(parents=True, exist_ok=True)
    names = [entry.name for entry in source.iterdir()]
    skipped = IGNORED(str(source), names)
    for name in names:
        if name in skipped:
            continue
        if (source / name).is_dir():
            _merge_tree(source / name, target / name)
        else:
            shutil.copy2(str(source / name), str(target / name))


def _copy(source: Path, target: Path) -> None:
    _refuse_links(source)
    if source.is_dir():
        _merge_tree(source, target)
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
    if release_branch and not is_layered(repo_root):
        raise RuntimeError("the release branch is built from a source checkout, not from a built tree")
    paths = list(manifest.get("plugin_runtime") or [])
    if not runtime_only:
        paths += list(manifest.get("release_extras") or [])
    if release_branch:
        paths += list(manifest.get("release_branch_extras") or [])
    out.mkdir(parents=True, exist_ok=True)
    assemble_paths(repo_root, paths, out)
    # The built tree is flat and final: the build keys say nothing about it.
    flat = {k: v for k, v in manifest.items() if k not in BUILD_KEYS}
    # Bytes, not text mode: the manifest keeps LF line endings on Windows too.
    (out / RELEASE_MANIFEST_FILENAME).write_bytes((json.dumps(flat, indent=2) + "\n").encode("utf-8"))
    if release_branch:
        assemble_plugins(repo_root, out, out / PLUGIN_SOURCES)
        point_marketplaces_at_plugins(repo_root, out)
    return out


def plugin_domains(repo_root: Path) -> dict[str, list[str]]:
    """Each domain plugin with the installed paths it takes from the full plugin."""
    domains = read_manifest(repo_root).get(PLUGINS_KEY) or {}
    for domain, paths in domains.items():
        _safe(domain)
        if "/" in domain or not paths:
            raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} has a bad plugin entry: {domain!r}")
        for path in paths:
            _safe(path)
    return domains


def plugin_name(repo_root: Path, domain: str) -> str:
    path = repo_root / PLUGIN_SOURCES / domain / NAME_MANIFEST
    try:
        name = json.loads(path.read_text(encoding="utf-8"))["name"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise RuntimeError(f"plugin {domain} has no readable {NAME_MANIFEST}: {error}") from error
    if not isinstance(name, str) or not name:
        raise RuntimeError(f"plugin {domain} has no name in {NAME_MANIFEST}")
    return name


def assemble_plugins(repo_root: Path, full: Path, out: Path) -> list[Path]:
    """Cut each domain plugin out of the full plugin tree *full* into ``out/<domain>/``.

    A domain plugin is the installed paths its entry lists, copied from the full
    tree as they are, with the files of ``plugins/<domain>/`` laid over them.
    """
    built = []
    for domain, paths in plugin_domains(repo_root).items():
        own = repo_root / PLUGIN_SOURCES / domain
        if not own.is_dir():
            raise RuntimeError(f"plugin {domain} has no folder {PLUGIN_SOURCES}/{domain}")
        # A linked folder on the way would copy files from outside the repository into a published plugin.
        if own.resolve() != repo_root.resolve() / PLUGIN_SOURCES / domain:
            raise RuntimeError(f"{PLUGIN_SOURCES}/{domain} leads outside the repository")
        plugin_name(repo_root, domain)
        target = out / domain
        for path in paths:
            if not (full / path).exists():
                raise RuntimeError(f"plugin {domain} takes {path}, which the full plugin does not have")
            _copy(full / path, target / path)
        _copy(own, target)
        built.append(target)
    return built


# Domain plugins whose marketplace entries wait for the first release that carries their folder (the release hold
# of APD-19467). Until then no marketplace file lists them; an entry that is listed is still pointed at its folder.
PLUGINS_PENDING_RELEASE = frozenset({"app-dev", "migration", "rca"})


def point_marketplaces_at_plugins(repo_root: Path, tree: Path) -> None:
    """Point each domain plugin's marketplace entry in *tree* at ``./plugins/<domain>``."""
    domains = plugin_domains(repo_root)
    paths = {plugin_name(repo_root, d): f"./{PLUGIN_SOURCES}/{d}" for d in domains}
    pending = {plugin_name(repo_root, d) for d in domains if d in PLUGINS_PENDING_RELEASE}
    if len(paths) != len(domains):
        raise RuntimeError("two plugins by domain share a name")
    for relative in MARKETPLACE_FILES:
        path = tree / relative
        try:
            catalog = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as error:
            raise RuntimeError(f"{relative} has no readable marketplace catalog: {error}") from error
        listed = [e for e in catalog.get("plugins", []) if isinstance(e, dict)]
        entries = {e.get("name"): e for e in listed}
        if len(entries) != len(listed):
            raise RuntimeError(f"{relative} lists a plugin name twice")
        for name, source in paths.items():
            if name not in entries:
                if name in pending:
                    continue
                raise RuntimeError(f"{relative} has no entry for the plugin {name}")
            entries[name]["source"] = source
        path.write_bytes((json.dumps(catalog, indent=2) + "\n").encode("utf-8"))


def build_plugins(repo_root: Path, out: Path) -> list[Path]:
    """Build the domain plugins of *repo_root* into ``out/<domain>/``."""
    if not plugin_domains(repo_root):
        raise RuntimeError(f"{RELEASE_MANIFEST_FILENAME} lists no plugins: run it from a source checkout")
    with tempfile.TemporaryDirectory() as tmp:
        full = assemble(repo_root, Path(tmp) / "full", runtime_only=True)
        return assemble_plugins(repo_root, full, out)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Assemble the flat plugin tree from the layered source tree.")
    parser.add_argument("--out", required=True, type=Path, help="Empty or missing directory to build into.")
    parser.add_argument("--runtime-only", action="store_true", help="Leave the release extras out.")
    parser.add_argument(
        "--release-branch", action="store_true",
        help="Add the release branch extras and the domain plugins under plugins/.",
    )
    parser.add_argument(
        "--plugins", action="store_true", help="Build only the domain plugins, one folder each.",
    )
    args = parser.parse_args(argv)
    out = args.out.resolve()
    if out.exists() and not out.is_dir():
        print(f"ERROR: {out} is not a directory", file=sys.stderr)
        return 1
    if out.exists() and any(out.iterdir()):
        print(f"ERROR: {out} is not empty", file=sys.stderr)
        return 1
    repo_root = Path(__file__).resolve().parents[1]
    try:
        if args.plugins:
            if args.runtime_only or args.release_branch:
                parser.error("--plugins takes no other build option")
            build_plugins(repo_root, out)
        else:
            assemble(repo_root, out, runtime_only=args.runtime_only, release_branch=args.release_branch)
    except RuntimeError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
