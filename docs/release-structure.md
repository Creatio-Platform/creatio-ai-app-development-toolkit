# Release Structure

V1 ships as a single root-level plugin. All CAADT skills belong to the root plugin package. The repository keeps
the sources in two layers, `portable/` (portable skills) and `toolkit/` (Toolkit-only skills, engines, drivers, hooks
and MCP servers); the release and every install read one flat plugin tree built from them.

The canonical list of files that ship in the release zip is defined in [`.release-manifest.json`](../.release-manifest.json) at the repository root. Four sections:

- `plugin_runtime[]` — paths bundled into the release zip and copied into the agent's plugin destination by the **local-install path** (Cursor, and the Codex plugin cache) via `copy_plugin_runtime_surface`, which reads this list directly. Claude Code and GitHub Copilot CLI install from the remote marketplace (`<cli> plugin marketplace add` + `plugin install`) and do not use this copy step — but they still rely on the bundled tree for the required-reference preflight. There is no parallel hardcoded list in the installer.
- `release_extras[]` — additional paths bundled into the release zip but not installed into agent homes (currently `installer/`).
- `sources` — maps an installed path to the source path it is built from (for example `skills/creatio-schema-naming` ← `portable/wrappers/creatio-schema-naming`). An installed path without an entry is copied from the same path in the repository. The built tree carries the manifest without `sources` and `release_branch_extras`.
- `release_branch_extras[]` — paths added only to the tree committed to the `release` branch (`.gitattributes`, the contributor documents and `docs/`), so links from the shipped README resolve there; the zip leaves them out.

[`installer/build_plugin.py`](../installer/build_plugin.py) builds the flat tree. From the repository root:

```bash
python3 installer/build_plugin.py --out dist/plugin
```

`--runtime-only` leaves the release extras out. `installer/install.py` run from a source checkout builds the same tree
into a temporary directory and installs from it, so a checkout and a release install the same files. A host that
loads a plugin from a folder (for example `claude --plugin-dir`) needs the built tree, not the checkout.

The release workflow (`.github/workflows/release.yml`) builds this tree, zips it as `creatio-ai-app-development-toolkit-<version>.zip` and attaches it to the GitHub Release in a single `gh release create` call (draft → upload → publish). The installation wizard downloads this asset. The tag `X.Y.Z` stays on the `main` commit; the `release` branch gets a build commit with the zip's tree plus `release_branch_extras`, a child of the previous `release` commit, because hosts install from that branch.

Included release files (full list lives in `.release-manifest.json`):

- `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` for Claude Code.
- `.codex-plugin/plugin.json` for Codex CLI plugin metadata.
- `.cursor-plugin/plugin.json` for Cursor plugin installation.
- `.github/plugin/plugin.json` and `.github/plugin/marketplace.json` for GitHub Copilot CLI.
- `.agents/plugins/marketplace.json` for the Codex CLI marketplace catalog (pins the plugin payload to the `release` branch).
- `.mcp.json` for global clio MCP server configuration.
- `rules/creatio-app-orchestrator.mdc` for Cursor plugin rule support.
- `AGENTS.md`, `context/`, `runbooks/`, `runtime/`, and `skills/` for the installed CAADT orchestration runtime.
- `LICENSE`, `README.md`, and `SECURITY.md` for license compliance, in-zip product overview, and the vulnerability-reporting channel.
- `installer/` so the extracted release zip can install itself.

Not included in the release asset:

- `.version-bump.json` and `scripts/bump-version.js` are repository release-preparation tooling, not installed runtime files.
- `.github/workflows/` is repository CI/release automation, not part of the installable plugin asset.
- `RELEASE-NOTES.md` is consumed by the release workflow before packaging and becomes the GitHub Release body; it is not needed inside the installable zip.
- `docs/` and `tests/` are development artifacts and stay out of the runtime release.

Deferred from v1:

- MCP registry discovery through `server.json`.
- Custom CAADT MCP server package.
- `gh skill install` packaging.
- Multi-plugin `plugins/<name>/plugin.yaml` packaging.
- Registry/tarball marketplace and a CAADT-owned auto-updater. (Claude Code plugin auto-update is enabled via Claude's own marketplace settings — `extraKnownMarketplaces.creatio.autoUpdate` — not a CAADT-owned mechanism.)
