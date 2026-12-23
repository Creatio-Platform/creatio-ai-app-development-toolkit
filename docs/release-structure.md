# Release Structure

The full Toolkit ships as one root-level plugin, `creatio-ai-app-development-toolkit`, with every CAADT skill, and
from the first release that carries them, the same release also holds the Toolkit split into plugins by domain (see [Plugins by domain](#plugins-by-domain)).
The repository keeps
the sources in two layers, `portable/` (portable skills) and `toolkit/` (Toolkit-only skills, engines, drivers, hooks
and MCP servers); the release and every install read one flat plugin tree built from them.

The canonical list of files that ship in the release zip is defined in [`.release-manifest.json`](../.release-manifest.json) at the repository root. Four sections:

- `plugin_runtime[]` — paths bundled into the release zip and copied into the agent's plugin destination by the **local-install path** (Cursor, and the Codex plugin cache) via `copy_plugin_runtime_surface`, which reads this list directly. Claude Code and GitHub Copilot CLI install from the remote marketplace (`<cli> plugin marketplace add` + `plugin install`) and do not use this copy step — but they still rely on the bundled tree for the required-reference preflight. There is no parallel hardcoded list in the installer.
- `release_extras[]` — additional paths bundled into the release zip but not installed into agent homes (currently `installer/`).
- `plugins` — the plugins by domain: for each domain, the installed paths it takes from the full plugin.
- `sources` — maps an installed path to the source path it is built from (for example `skills/creatio-schema-naming` ← `portable/wrappers/creatio-schema-naming`). An installed path without an entry is copied from the same path in the repository. The built tree carries the manifest without `sources`, `release_branch_extras` and `plugins`.
- `release_branch_extras[]` — paths added only to the tree committed to the `release` branch (`.gitattributes`, the contributor documents and `docs/`), so links from the shipped README resolve there; the zip leaves them out.

[`installer/build_plugin.py`](../installer/build_plugin.py) builds the flat tree. From the repository root:

```bash
python3 installer/build_plugin.py --out dist/plugin
```

`--runtime-only` leaves the release extras out. `installer/install.py` run from a source checkout builds the same tree
into a temporary directory and installs from it, so a checkout and a release install the same files. A host that
loads a plugin from a folder (for example `claude --plugin-dir`) needs the built tree, not the checkout.

The full Toolkit keeps its skills and its install path whatever changes in the portable set.
[`tests/test_full_toolkit.py`](../tests/test_full_toolkit.py) holds the skills developers have (`FULL_TOOLKIT_SKILLS`),
checks that the release asset, the `release` branch tree and an install carry all of them and that every marketplace
file still names the full plugin at the `release` ref, and runs `installer/install.py` from the built tree and from a
checkout for Codex, Claude Code, Cursor and GitHub Copilot CLI at once, with stand-ins that record what is asked of
each agent's CLI. The pytest job runs it on every pull request. The `Full Toolkit (build + install)` job builds the
release asset and the `release` branch tree with the commands of the release workflow, runs the same checks on them
and uploads the asset as the `full-toolkit` artifact. The stand-ins accept any command, and Claude Code, Codex and
Copilot fetch the plugin from the `release` branch, so a change in an agent's CLI shows up only in a real install.

## Plugins by domain

Hosts and developers can install only the domain they need. Each plugin is a part of the full plugin, cut from it
file for file. Until the first release that carries these folders, the domain plugins are in no marketplace file:

| Plugin | Folder | Holds |
| --- | --- | --- |
| `creatio-toolkit-app-dev` | `plugins/app-dev/` | the portable skills, `creatio-app-orchestrator` with its contract, stage playbooks, Business Plan checklist and validator, `freedom-page-optimizer` with its engine and the shared page-quality engine, `AGENTS.md`, the Cursor rule, the telemetry reference and hook, and the clio MCP server |
| `creatio-toolkit-migration` | `plugins/migration/` | the portable skills, `classic-to-freedom-migration` with its engine, the shared page-quality engine and the workflow core, `classic-ui-expert`, `AGENTS.md`, the telemetry reference and hook, and the clio MCP server |
| `creatio-toolkit-rca` | `plugins/rca/` | the nine `rca-*` skills with their entry skill `rca-orchestration`, the RCA hooks and the RCA MCP servers, which ship in no other plugin; no clio server, so the plugin stays read-only |

`plugins/<domain>/` in the repository holds only the plugin's own files: its host manifests
(`.claude-plugin/plugin.json`, `.codex-plugin/plugin.json`, `.github/plugin/plugin.json`) and its MCP configuration
(`.mcp.json` with clio for app-dev and migration; in rca, `modules/rca/mcp/claude.json`, `copilot.json` and `codex.json` with the
RCA servers without clio, which replace the full plugin's files that also start clio; Codex loads `codex.json`, and the RCA read-only guard
reads its list of read tools from it).
`python3 installer/build_plugin.py --plugins --out dist/plugins` builds the plugins, one folder each, and
`--release-branch` adds them to the `release` branch under `plugins/<domain>/`.

Each marketplace file lists the full plugin and every domain plugin. On `main`, which hosts clone when the marketplace
is registered from the repository URL, a domain plugin's entry reads its sub-folder of the `release` branch: a
`git-subdir` source (`url`, `path`, `ref`) for Claude Code and Codex, a `github` source (`repo`, `path`, `ref`) for
GitHub Copilot CLI. The `release` branch build rewrites these entries to relative paths (`./plugins/<domain>`), so a
marketplace registered from the `release` branch reads the plugins of the same commit. Choosing a plugin in the
installer and in `clio install-toolkit` is not supported yet: both install the full plugin.

`python3 tests/test_architecture_rules.py` builds the plugins and checks them: every skill is in some plugin, a
plugin's skill folders are byte for byte the full plugin's, every plugin but rca ships every portable skill, every
skill a Toolkit-only skill names ships with it, every path a host manifest names exists, the RCA runtime ships only
in the RCA plugin and the RCA plugin ships it whole without clio, and every marketplace file lists every plugin once,
both ways.

## Portable skill set

The portable skill set is the second artifact: only the skills of `portable/`, for the Accelerator and other hosts
that take skills without the Toolkit. [`scripts/build-release.mjs`](../scripts/build-release.mjs) builds it:

```bash
node scripts/build-release.mjs --out dist/portable-skills --knowledge "$CLIO_KNOWLEDGE_MANIFEST"
```

The output is `skills/<name>/`, each folder byte for byte the folder the plugin tree gets, and `index.json`: the set
version, the clio-knowledge release the article ids were checked against (`CLIO_KNOWLEDGE_MANIFEST` is the
`manifest.json` of a `clio-knowledge-bundle.zip` release asset), and for each skill its name, kind,
version, minimum clio version, article ids, decision points, path and the SHA-256 of its folder: one line
`<path>\0<hex SHA-256 of the file's bytes>\n` per file, `<path>` relative to the skill folder with `/` separators,
the lines sorted by path in code-unit order and joined with nothing between them, and the SHA-256 taken of that text.

Every portable skill has a `skill.json` that matches
[`scripts/skill-manifest.schema.json`](../scripts/skill-manifest.schema.json). Its `version` is the Toolkit version,
kept in step by `scripts/bump-version.js`. Its `minClioVersion` is the first clio release with every tool and
telemetry stage the skill uses. Its `articles` are the clio-knowledge item ids the skill reads, and the build
refuses an id the skill never reads, one missing from the bundle, a `get-guidance` call to an article it does not
list, and a bundle article it reads without listing it. Its optional `decisionPoints` are the points where the
person decides before the procedure goes on (R13): each has a stable `id`, a `kind` (`approval` or `choice`), the
`question`, what the person sees (`shows`), two or more `options`, how often it comes up (`repeat`), and in `before`
the clio tools that run only after it is decided. The skill names each one in its text as decision point `<id>`,
and the build refuses an id the text does not name, a named id the manifest does not list, a repeated id and a point
with fewer than two options. The host decides how to ask; `index.json` carries the decision points so it can
render them without reading the skill. The ids, questions and options are a contract of the portable skill (R19).
The format is provisional until it is agreed with the Accelerator team (APD-19470). `node scripts/build-release.mjs --check-built <dir>` checks a built set, and
`python3 tests/test_architecture_rules.py --built <dir>` holds it to the same architecture rules as its sources.
The PR workflow and the release workflow build the set against one clio-knowledge release, pinned in
[`scripts/fetch-knowledge-manifest.sh`](../scripts/fetch-knowledge-manifest.sh). An article published after that
release fails the build until the pin moves: bump the tag and its sha256 there together. The PR workflow uploads the
set as the `portable-skills` artifact, and its archive with the `.sha512` as `portable-archive`.

### Portable archive

Each release publishes the set as `creatio-toolkit-portable-<version>.zip` with `creatio-toolkit-portable-<version>.zip.sha512`
(one `sha512sum` line), and a build provenance attestation of its own. The archive holds `index.json` and `skills/<name>/`
at its root. [`scripts/pack-portable-set.mjs`](../scripts/pack-portable-set.mjs) packs it so that its bytes depend only on
the files: files only, in code-unit order of their paths, stored rather than deflated, each dated 1980-01-01 00:00, with
Unix mode 0644 (0755 for an executable file) and no extra field. The same commit, built on Linux, therefore gives the
same archive and the same SHA-512, which is how a host that pins the set (the AI Accelerator, Contract 05) can rebuild
it and compare:

```bash
node scripts/build-release.mjs --knowledge "$(bash scripts/fetch-knowledge-manifest.sh "$PWD/dist")" --out dist/portable-skills
node scripts/pack-portable-set.mjs dist/portable-skills dist/creatio-toolkit-portable-X.Y.Z.zip
(cd dist && sha512sum -c creatio-toolkit-portable-X.Y.Z.zip.sha512)   # the .sha512 downloaded from the release
gh attestation verify dist/creatio-toolkit-portable-X.Y.Z.zip --repo Creatio-Platform/creatio-ai-app-development-toolkit
```

The files are the ones a Linux checkout gives: `.gitattributes` sets their line endings, and every file of `portable/`
is LF today. Only the full zip carries a file checked out with CRLF (`runtime/scripts/find_python.ps1`).

The release workflow appends a block to the GitHub Release notes: the archive, its SHA-512, the set version, the
clio-knowledge release, each skill with its kind, version and minimum clio version, and what changed against the
portable archive of the latest published release (a skill is new, unchanged, changed with the files that changed, or
removed; its `skill.json` is compared without the version every release moves).
[`scripts/portable-release-notes.mjs`](../scripts/portable-release-notes.mjs) writes it.

## Release workflow

The release workflow (`.github/workflows/release.yml`) builds this tree, zips it as `creatio-ai-app-development-toolkit-<version>.zip` and attaches it to the GitHub Release in a single `gh release create` call (draft → upload → publish), together with the portable archive and its `.sha512` (see [Portable archive](#portable-archive)). `installer/update.py` picks the full zip by its name. The Creatio setup wizard takes the first `.zip` asset the GitHub API lists, and the API lists a release's assets by name, so the full zip's name must keep sorting before `creatio-toolkit-portable-` (a test holds this). The tag `X.Y.Z` stays on the `main` commit; the `release` branch gets a build commit with the zip's tree plus `release_branch_extras` and the plugins by domain under `plugins/`, a child of the previous `release` commit, because hosts install from that branch.

A dry run (`dry_run: true`) builds, checks and packs the portable set as well, and uploads the archive, its `.sha512` and
its notes block as the `portable-release-candidate` artifact; it attests and publishes nothing.

Included release files (full list lives in `.release-manifest.json`):

- `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` for Claude Code.
- `.codex-plugin/plugin.json` for Codex CLI plugin metadata.
- `.cursor-plugin/plugin.json` for Cursor plugin installation.
- `.github/plugin/plugin.json` and `.github/plugin/marketplace.json` for GitHub Copilot CLI.
- `.agents/plugins/marketplace.json` for the Codex CLI marketplace catalog (pins the plugin payload to the `release` branch).
- `mcp-clio.json` for Cursor and installer registration of clio.
- `modules/rca/mcp/{claude,copilot,codex}.json` for clio and the read-only RCA servers.
  Keep the full plugin's root free of `.mcp.json`. Copilot CLI 1.0.83 loads that file ahead of
  the manifest configuration and then shows no RCA servers, and Claude Code rejects the Copilot-specific fields in it.
  The app-dev and migration plugins carry no RCA servers, so their clio-only `.mcp.json` is safe.
- `rules/creatio-app-orchestrator.mdc` for Cursor plugin rule support.
- `skills/` and `runtime/` for the installed workflow and runtime. The app workflow lives under `skills/creatio-app-orchestrator/references/`, with its validator at `skills/creatio-app-orchestrator/engine/plan-validator.mjs`.
- `AGENTS.md` for repository policy and `context/product-telemetry.md` for the telemetry reference.
- `context/INDEX.md`, `runbooks/01-environment-setup.md` and `runbooks/02-requirements-gathering.md`: short pointers into
  `skills/creatio-app-orchestrator/`, in the full plugin only. The Cursor rule that `clio install-toolkit` writes reads
  these paths, so a rule written by a clio version from before the move keeps working.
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
