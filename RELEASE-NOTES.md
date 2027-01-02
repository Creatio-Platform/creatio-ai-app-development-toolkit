# Creatio AI App Development Toolkit — Release Notes

Releases are listed in reverse chronological order. Each release has a `## X.Y.Z (YYYY-MM-DD)` header. Subsections (`###`) under each release are free-form — pick what reflects the actual scope (Features, Bug Fixes, Breaking Changes, Migration Notes, Documentation, etc.).

**Write each section as an announcement, not a changelog.** Open the section body with a one-sentence **bold hook** that says what the release unlocks and why it matters — the release workflow uses that leading `**bold**` sentence as the GitHub Release *title* (`X.Y.Z — <hook>`), so a section without one publishes under the bare version number. Then group the changes under short `###` sections, lead each bullet with the user-facing value (not the internal mechanism), and link the PR (`#NN`) so external readers can follow it. Emoji section headers (✨ / 🔒 / 🛠️) are welcome. See the most recent release below for the house style.

To cut a release: open a release preparation PR that adds a new `## X.Y.Z (date)` section at the top of this file and runs `node scripts/bump-version.js X.Y.Z`, and turn on auto-merge for it (`gh pr merge <N> --auto --merge`). Once it is approved and green it merges itself, and the merge starts the `Release` GitHub Actions workflow: a push to `main` that moves `.claude-plugin/plugin.json` to a version with no tag releases that version. The workflow validates the merged commit, tags it, and uses this section as the body of the GitHub Release. Running `Release` by hand with the version still works, and its `dry_run` rehearses a release from any branch.

---

## 2.0.1 (2027-01-04)

![On Windows, the Toolkit finds clio.cmd first on PATH and starts it through cmd.exe for migration checks](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-2.0.1-banner.png)

**Migration checks can now start clio on Windows when a batch launcher comes first on PATH.**

### 🔁 Classic → Freedom migration

- **clio checks can run through a Windows batch launcher** ([#420](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/420)). When a host such as the AI Accelerator puts `clio.cmd` first on PATH, `migrate.mjs --verify` can start it for page and C# checks. Run diagnostics use the same launcher. A global install with `dotnet tool install clio -g` normally provides `clio.exe` and was unaffected.
- **The migration connects the record preview page itself** ([#429](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/429)). When a migration builds the card that opens on hover, the skill now binds it to the object with clio and confirms the binding with a new read. Before, it reported this step as blocked. This needs clio 8.1.0.182 or later. Creatio shows the card only with the feature `RecordPreviewOnHover` on. The feature is off by default, and the skill turns it on only with your yes.
- **The plan keeps page-close requests off completing buttons** ([#419](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/419)). If a Classic button completes some steps and only closes the page in others, the plan uses a separate exit. `--verify` flags a close request on a completing button, including one in a list of requests.

### 🎨 Page design

- **The naming check stands on its own** ([#418](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/418)). Item N-03 in `creatio-ui-guidelines` drops the reference to another skill and keeps the same rule for the primary display column. The portable set gets the fix too.

### 🛠️ Developer tooling (CI and tests only)

- **PyYAML 6.0.5** for CI and tests ([#406](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/406)).

## 2.0.0 (2026-12-29)

![One repository with a portable layer and a Toolkit layer; two packages built from it, a portable set of four skills with a SHA-512 and the full Toolkit with seventeen skills; and where each one goes: hosts that load skills on their own, and Claude Code, Codex, Cursor and GitHub Copilot CLI](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-2.0.0-banner.png)

**The Toolkit now comes in two packages: a portable set of four skills for hosts that load skills on their own, and the full Toolkit with every skill you have today plus a new one that reviews and improves Freedom UI pages.** Both are built from the same sources and published in the same release. The full Toolkit keeps its skill names and its install commands. The major version is there because files moved inside the package and the Python fallback for clio MCP is gone, so read "Upgrading from 1.18.0" at the end before you update.

### 🧳 Portable skill set

- **Four skills that work without the rest of the Toolkit** ([#368](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/368), [#372](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/372), [#380](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/380)). `creatio-branding-orchestrator`, `creatio-mobile-page-conversion`, `creatio-schema-naming` and `creatio-ui-guidelines` read only their own folder and clio's guidance articles, so the AI Accelerator and other hosts can load them as they are. Creating an app, the Classic → Freedom migration and the RCA agent are in the full Toolkit only.
- **An archive you can pin and check** ([#386](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/386)). The set is published as `creatio-toolkit-portable-2.0.0.zip` with a `.sha512` file and a build provenance attestation of its own. Building the same commit on Linux gives the same bytes, so a host can rebuild the archive and compare the checksum.
- **Each skill states what it needs** ([#369](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/369)). A `skill.json` in every portable skill gives its version, the first clio release it works with and the clio-knowledge articles it reads. The set needs clio 8.1.0.153 or later for branding, 8.1.0.141 for mobile pages and 8.1.0.119 for the other two. Its articles are checked against clio-knowledge 1.15.372.
- **Your approvals are named, and the host decides how to ask** ([#373](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/373)). Where the branding and mobile skills need your decision, such as approving a conversion plan or a change that everyone on the environment will see, `skill.json` lists the question and its options as a decision point. A host can show it in its own interface. The format of this list is provisional and may change.

### 🧩 Full Toolkit

- **All 16 skills stay, under the same names** ([#368](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/368), [#391](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/391)). The four portable skills are part of the full Toolkit too. Every pull request now builds the full package and checks that it, and an install from it, still carries every skill of 1.18.0.
- **The app workflow lives in its own skill** ([#365](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/365), [#372](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/372), [#392](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/392)). The Business Plan contract, the stage playbooks and the checklist ship inside `creatio-app-orchestrator`, and platform facts come from clio's guidance instead of copies in the Toolkit. The Business Plan format and its two approvals have not changed.
- **Planning reads clio's list of what an agent cannot do** ([#395](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/395)). Before the plan promises a feature, the workflow tells the agent to check it against clio's `agent-limits` article, which names an alternative or the step a person does by hand. The article is in clio-knowledge 1.15.369 and later.
- **First step to smaller plugins** ([#370](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/370)). The `release` branch now also holds the Toolkit cut into three plugins by domain: app development, migration and RCA. They are not in the marketplace files yet, so the marketplace and the installer still give you the full Toolkit.

### 🎨 Page design

These changes are in `creatio-ui-guidelines`, so the portable set gets them too.

- **The review looks at the rendered page** ([#382](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/382)). The checklist covers defects that a page schema does not show: rating colors that read alike, a short list above empty space, counters that do not follow a change, repeated axis labels, and empty numbers shown as 0.
- **One source for layout rules** ([#393](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/393), [#394](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/394)). Where clio's page design articles own a rule, the skill points to the article instead of keeping its own copy. It keeps the method, the checks and the rules clio does not cover.
- **Tab panels follow the native look** ([#398](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/398)). A field group or a related list on a record page tab is a plain panel, without the border and padding of an island.
- **Existing components change only with your yes** ([#415](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/415)). The skill asks before it changes a component you did not name or adds custom CSS, and it keeps a "no code" limit. In a review it reports what was on the page before the task instead of fixing it. The rule itself is in clio-knowledge 1.15.407 and later.

### 🔎 Freedom UI page optimizer

The new skill `freedom-page-optimizer` is in the full Toolkit only.

- **Find out what is wrong with a page you already have** ([#383](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/383)). Ask to review one Freedom UI page or every page of a package. The skill reads the pages through clio and reports what it finds in handlers, validators, converters and modules, each with a severity and the lines it is about. The analysis changes nothing in Creatio.
- **Approve each fix as a diff** ([#383](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/383)). Where it can, the skill offers the fix as a diff and writes only the diffs you approve. After a write it reads the page back and checks it, and it rolls the change back if a check fails. Writing needs clio 8.1.0.165 or later.
- **Some findings are only reported for now** ([#383](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/383)). The skill does not write list pages, new client modules, or a page that has no editable layer in your package yet. For those you get the finding, or a brief to follow by hand.

### 🔁 Classic → Freedom migration

The migration is in the full Toolkit only.

- **A section goes into the app's current package** ([#351](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/351)). The plan accepts an app whose current package is your target, even when the app has no primary package, so the section no longer has to be registered by hand. This needs clio 8.1.0.167 or later.
- **clio checks the page code** ([#357](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/357), [#374](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/374), [#376](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/376)). `--verify` reads the findings of `clio lint-page` instead of the Toolkit's own copies of those rules. It needs clio 8.1.0.167 for pages and 8.1.0.168 for C# schemas. With an older clio those rows stay `⚠ verify`; they never pass silently.
- **Access conditions of an inherited detail are your decision** ([#375](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/375)). When a Classic template shows a detail only to some users, by a right, a system setting, a feature or a service answer, the plan names the condition and asks whether to keep it.
- **Buttons of a process page end the step as they did** ([#412](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/412)). The skill reads from the page's code which buttons complete the process step, and whether each one validates and saves the record first. The plan gives every such button a Freedom button. When the code does not settle it, the plan asks you.
- **More process steps move to the new page** ([#413](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/413)). A step whose process branches on the pressed button can now move: the plan pairs the old and new buttons and asks for your consent, because the new process version becomes active at once. Steps that have to stay manual are listed with the reason and a recipe. Finding the steps by itself needs clio 8.1.0.179 or later; with an older clio the skill asks you about them.
- **You decide before *Open edit page* steps switch** ([#414](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/414), [#416](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/416)). Creating a Freedom section for an object also switches every process and case step that opens its record, including steps that already wait. The plan lists these steps, says which page each record type opens and asks first. If you say no, nothing is created for that object.
- **Fewer false blockers in the result** ([#354](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/354), [#355](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/355), [#356](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/356), [#361](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/361), [#362](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/362), [#364](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/364), [#381](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/381)). The run's own schemas, page business rules, renamed detail grids, the C# schema prefix and notes about rows you already closed no longer hold a finished run at NOT COMPLETE.
- **More problems stop the plan, not the build** ([#349](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/349), [#358](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/358), [#377](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/377)). Malformed input, a behaviour whose code was not read and a constants module missing from the project conventions are blocked before approval. An import that clio cannot return is recorded for your check, so the build has no reason to replace it with a pasted value.
- **The hover card of a Classic mini page is no longer dropped silently** ([#352](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/352)). The plan shows the card and asks whether to build it. For now, answer `skip`: the Freedom UI preview page it needs is not in a released Creatio version yet, and clio cannot connect that page to its object yet. A run that builds the card reports this step as blocked.

### 🔌 Installation and hosts

- **clio starts in Codex when .NET is installed for one user** ([#399](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/399)). The installer writes `DOTNET_ROOT` into the clio entry it adds to the Codex configuration. An entry that is already there is not changed.
- **Claude Code accepts the plugin's MCP configuration** ([#379](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/379)). The root `.mcp.json` held the RCA servers in a format that Claude Code rejects. Now each host has its own file.
- **Planning an app no longer needs Python** ([#366](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/366), [#378](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/378)). The Business Plan validator runs on Node.js. The installer and the updater still use Python.

### 🛠️ Developer tooling (not part of the installable packages)

- **Two source layers with checked rules** ([#360](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/360), [#368](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/368), [#371](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/371), [#396](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/396), [#397](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/397)). Sources live in `portable/` and `toolkit/`, and the build stops when a portable skill depends on the Toolkit.
- **Security and dependencies** ([#300](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/300), [#342](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/342), [#401](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/401), [#402](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/402), [#403](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/403), [#404](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/404)). CodeQL runs on every pull request again, security-sensitive paths have a third reviewer, and dependency alerts are resolved.
- **Node 24 baseline and staleness checks** ([#359](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/359), [#390](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/390)). Weekly jobs report an outdated parser or component index, and the macOS engine tests run after a merge.

### ⚠️ Upgrading from 1.18.0

- **Install and update as before.** The plugin name, the skill names, the marketplace and the installer commands are the same ([#391](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/391)).
- **Update clio and its articles.** Run `dotnet tool update clio -g`, then `clio update-knowledge`. We recommend clio 8.1.0.176 or later: with an older version, `clio install-toolkit` copies the plugin folders to Cursor empty ([clio#2157](https://github.com/Advance-Technologies-Foundation/clio/pull/2157)). Platform facts that were in `context/` are now in clio-knowledge 1.15.372 and later ([#380](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/380)).
- **Connect clio as a native MCP server** ([#366](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/366)). The Python wrapper `mcp_client.py` is removed. When the host does not show clio's MCP tools, the agent stops and lists what to set up; there is no other path. `CLIO_CMD` is not read any more: to use a custom clio, set it in the host's MCP server entry.
- **Codex keeps your clio entry** ([#399](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/399)). An update does not change `[mcp_servers.clio]` in `~/.codex/config.toml`. If clio does not start in Codex because .NET is installed only for your user, remove that entry and run the installer again. It writes a new entry with `DOTNET_ROOT`.
- **Have Node.js in `PATH`** ([#366](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/366), [#359](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/359)). The plan validator, the hooks and the migration engine run on it. The migration engine's baseline is Node 24.
- **Check your links to Toolkit files** ([#372](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/372)). The app workflow moved from `AGENTS.md`, `runbooks/` and `context/` to `skills/creatio-app-orchestrator/references/`. `runbooks/03-app-implementation.md`, the Python files under `runtime/` and five `context/` files are gone. `context/INDEX.md` and `runbooks/01` and `02` remain as short pointers. If you registered the telemetry hook in Codex by hand, change the version in its path from `1.18.0` to `2.0.0`.
- **Set the RCA server address again in Codex and Copilot CLI** ([#379](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/379)). An update replaces the plugin files, as before. For Copilot CLI the address is now in `modules/rca/mcp/copilot.json`, not in `.mcp.json`.
- **Take the zip or the `release` branch, not the tag** ([#368](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/368), [#386](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/386)). The tag now holds the layered sources, which a host cannot load. The release has two zip files, so scripts should pick one by its full name.
- **Finish a running migration before you update, if you can** ([#351](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/351), [#377](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/377), [#380](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/380)). A migration started on 1.18.0 may ask for new facts, such as the app's current package, and for a new plan approval. A behaviour analysis that was interrupted on 1.18.0 stops with a message about the missing `roleSkills` input and has to be started again. An update can also start by itself: the installer sets `autoUpdate` to `true` for the marketplace in `~/.claude/settings.json`, and clio updates the Toolkit when `autoupdate.toolkit.enabled` is `true` in its `appsettings.json` (the default is `false`). To stay on 1.18.0, set both to `false`.

## 1.18.0 (2026-12-04)

![A migration plan whose questions are answered before approval and whose Classic features are all built, asked or recorded; a Classic page rebuilt as a Freedom page that passes --verify on conventions, handler chain, code quality and server code; and a migration result with nothing blocking that reports ◐ PARTIAL with two checks left for a person](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.18.0-banner.png)

**A Classic → Freedom migration now writes code that follows your project's conventions, asks every behaviour question before the build, never drops a Classic feature silently, and ends with an honest verdict.** This release brings the fixes from a customer PO's migration feedback and two blind retests ([#330](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/330)). The migration plans more, asks earlier, builds cleaner page code, and checks it harder before it calls a run complete. The repository also gets the security controls required to publish it.

### 🧱 Code the migration builds

- **Your project's conventions are carried into every build** ([#288](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/288), [#289](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/289)). The run detects how the project names and structures its code and passes that to every build task, so the new pages read like the rest of the package.
- **One owner per page, one module per page** ([#290](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/290), [#292](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/292), [#309](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/309), [#310](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/310), [#316](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/316), [#348](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/348)). Each page has its own module, shared values live in one module, and unused exports are not left behind. Near-copies of a helper in another module, and repeated blocks in one module, are caught.
- **Client modules keep the handler chain and show failures** ([#302](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/302), [#314](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/314)). A handler passes the request on unless it stops it on purpose, and an error reaches the user instead of disappearing.
- **Code quality is measured, including server code** ([#298](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/298), [#308](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/308), [#326](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/326), [#337](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/337)). `--verify` lints the built pages and the modules they import. It flags catch blocks that drop the error, rights read one at a time, Classic APIs in Freedom code, fixed waits before a read, and a field change that saves the record. The C# schemas a run creates are checked too: project prefix, .NET Framework–only APIs, hard-coded record ids, a second listener on the same object, and counters kept in process memory.
- **Clean build briefs** ([#287](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/287)). No plan codes end up in the code, and lock flags fail closed.

### 📋 Plan and decisions

- **Questions are asked at plan time, not during the build** ([#320](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/320), [#338](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/338)). Behaviour and cross-package questions, card-embedded dashboards and who may see them are settled before you approve. Independent questions come together in one batch.
- **No silent drops** ([#319](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/319)). Every Classic feature is built, asked about or recorded as a decision, and the facts a question states about the Classic page are checked.
- **Every detail is an explicit decision** ([#299](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/299), [#305](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/305)). Detail row actions, links and sort are plan rows that verify checks.
- **Object-wide side effects are asked first** ([#294](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/294), [#322](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/322)). A change that affects every page of an object is approved before the build, flagged when it was not, and listed in the result.
- **Your directives and who decided are kept** ([#291](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/291), [#311](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/311), [#345](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/345)). `decisions.md` records user directives and the source of each decision. An answer given by a stand-in is marked as such and approves nothing.
- **A plan that is easier to read** ([#329](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/329)). Technical details move to the end, detail features sit in each detail's block, and "Won't do" is stated plainly.

### 🧩 Page kinds

- **Process pages** ([#297](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/297), [#303](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/303), [#317](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/317), [#323](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/323)). Buttons are mapped by what they do to the process step, the page is bound to the process parameters instead of an object, the processes a page starts are followed to their user-task pages, and a list edited in place keeps its edits.
- **Pages that write data when opened** ([#304](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/304), [#318](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/318)). A page that writes on open, such as one that takes a number, is found and named in the plan, and checks no longer use up data without your consent.
- **Section runs** ([#325](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/325), [#346](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/346), [#347](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/347)). The Classic section actions become plan rows, an existing Freedom card is reused, and the section is registered as its own task. A section record of an unknown owner is never taken over.
- **Dashboard widgets** ([#327](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/327)). No record ids are pinned in filters, ids are stable, access rights are kept, and one decision applies across runs.

### ✅ An honest verdict

- **◐ PARTIAL when only your check is left** ([#328](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/328), [#334](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/334)). A run with nothing blocking that only waits for a person's check says so, instead of NOT COMPLETE.
- **No false ⛔** ([#307](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/307), [#312](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/312), [#321](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/321), [#324](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/324), [#335](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/335), [#346](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/346)). A finished run is no longer kept NOT COMPLETE by a placeholder package, list review routing, caption keys, the engine's own bookkeeping, a re-asked question, or an existence check.
- **Verify credits the real port** ([#296](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/296), [#306](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/306), [#313](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/313), [#315](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/315), [#339](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/339)). It follows the modules a page imports and their re-exports, and it confirms validators, converters, widget dashboards and renamed grids.
- **One browser-check consent, and no COMPLETE without a check** ([#295](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/295), [#301](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/301)).
- **The result lists every stand and configuration change** ([#336](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/336)), including the data the run changed and restored.

### 🛠️ More

- **A synthetic Classic test package for migration benchmarks** ([#293](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/293)).
- **Page-building guidance places inserts correctly** ([#284](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/284), [#286](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/286)). An insert's index counts the children the parent template already has, and a new row can sit between template rows.
- **The RCA agent answers follow-up questions** ([#285](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/285)). A follow-up question in the same conversation goes through the investigation again.
- **Security review for publishing** ([#343](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/343), [#340](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/340), [#344](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/344)). The repository gets CODEOWNERS for security-sensitive paths, a review checklist and a PR template. Internal host names are removed, so an environment is registered without a confirmation only on `localhost`. A Dependabot alert is resolved.

### ⚠️ Upgrade note

- A migration started on an older toolkit and resumed on this one may ask you to approve its plan again, because the plan version now covers decisions that close tasks ([#324](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/324)).

## 1.17.0 (2026-11-16)

![An app plan with a portal section, roles and users; a Classic radio group and "Connected to" detail rebuilt as crt.RadioGroup and crt.Connections; and the read-only root-cause analysis agent](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.17.0-banner.png)

**Plan portal access, roles and users together with the app, find the root cause of a configuration incident with the new RCA agent, and migrate Classic radio groups and "Connected to" details to their Freedom components.** The app orchestrator now decides external access in the plan and applies it in the build. A read-only Root-Cause Analysis agent ships inside the plugin. The Classic → Freedom migration builds radio groups and record connections as the Freedom components made for them, and branding writes a background as part of the theme.

### 🏗️ App building

- **Portal access, roles and users are planned, then built** ([#208](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/208)). When the app serves customers, partners or other external users, the agent asks about it in the first discovery batch, and the plan gets a `## 8. Portal section`: the external surface per section, the operations granted to `All external users` and the record scope. `## 2. Roles and Permissions` lists the roles to create and, only on request, the user accounts. The build creates the roles and users first, then opens the sections to external users through clio's `portal-sections` guide, which still previews and confirms each write. A password is never part of the plan.
- **Step-by-step pages** ([#281](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/281)). `creatio-ui-guidelines` says when a stepper fits and how to lay it out: one `crt.StepperIndicator` and one set of navigation buttons for the whole stepper, the indicator in its own island under the page header, a step header that says what to do and what comes next, and short step captions.
- **Record connections are one `crt.Connections`** ([#271](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/271)). The agent no longer adds a `crt.ComboBox` per link: it places one Connections element in a "Connections" panel in the side column and changes which lookups it shows on the object, with clio's `get-entity-connections` / `update-entity-connections` (clio 8.1.0.142 or later).

### 🔎 Root-Cause Analysis agent

- **A new agent investigates Creatio configuration incidents** ([#278](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/278)). Start from a Configuration Activity Log record or a pasted error: `rca-orchestration` classifies the incident against the domain playbooks in `rca-knowledge-base`, reads the evidence, separates the root cause from its consequences and writes a diagnosis with recommendations. It works read-only: `rca-safety-and-access` allows reads and forbids any write, delete or execution. The setup guide (MCP servers, sign-in, troubleshooting) is linked from the README's "RCA Agent" section.

### 🔄 Classic → Freedom migration

- **Radio groups become `crt.RadioGroup`** ([#274](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/274), [#276](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/276), [#277](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/277)). A Classic `RADIO_GROUP` keeps its choices, captions and stored values, bound to the original column or attribute. Groups that share one attribute show nothing selected when the value belongs to another group, an option enabled by a Boolean column or page attribute stays bound to it, and a field on a Classic page attribute becomes an editable control instead of a read-only value.
- **"Connected to" becomes `crt.Connections`** ([#270](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/270), [#273](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/273)). The Classic detail is rebuilt as one Connections element in its tab, instead of a list of the object's connection settings. It is built only when the target is known to carry the component; otherwise the plan asks, and the block keeps its row in the plan's Layout so a decision to build it anyway is carried through.

### 🎨 Branding and 📱 mobile

- **A theme carries its own background** ([#280](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/280)). The branding skill asks whether a background is for the whole site or for a theme, puts a generated background into the theme the run builds, and can give an existing theme a background or remove it. A theme the run creates is applied to you unless you ask otherwise. It needs clio 8.1.0.153 and Creatio 10.2.96 or later; on an older Creatio the theme is created without a background and the agent says so.
- **The tablet is a supported canvas** ([#266](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/266)). The mobile page conversion plan names Mobile and Tablet as supported and states the one tablet limit: rows in neighbouring columns do not line up on the device. It needs clio 8.1.0.141 or later.

### 🐛 Fixes

- **Copilot CLI loads the app orchestrator again** ([#263](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/263)). Invalid YAML in the `creatio-app-orchestrator` frontmatter made Copilot CLI skip the entry-point skill; Cursor's rule had the same text and is fixed too.
- **Guide lookups use `get-guidance name=list`** ([#264](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/264)). The mobile conversion skill and the build runbook follow clio's guide catalog instead of the removed `availableGuides` field, and still work with older clio.

## 1.16.0 (2026-10-12)

![A customized Classic section reconciled onto its existing Freedom page in two ways, overlay and Classic layout, next to a build that starts only on an approved plan version](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.16.0-banner.png)

**A customized out-of-the-box Classic section now migrates onto its existing Freedom page — on top of its layout or in the Classic one — and the build no longer starts on a plan you have not approved.** You pick at the start of the build whether the client's Classic changes are added into the Freedom page as it is, or the page is re-laid so fields and details sit where they were in Classic. The standard Freedom Feed, Attachments, Connected to and Timeline stay as they are. The engine itself now refuses to cut, split, start, add or route build tasks until the exact plan version is approved, and keeps the task ledger intact when a run is killed or two runs start at once.

### 🧩 Customized out-of-the-box sections

- **Two ways to reconcile onto the existing Freedom page** ([#238](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/238)). On the first task cut, `--reconcile-mode overlay` (the default) keeps the Freedom layout and adds the client's Classic delta into it; `--reconcile-mode classic-layout` moves base fields and details to their Classic positions, inserts the planned ones and removes base layout controls that are not in the plan, while keeping Freedom-only additions. The plan is the same for both modes; the choice is frozen in the task folder and stamped on every task, and verify flags any leftover element in `classic-layout`.
- **Standard Freedom components are kept, not migrated again** ([#238](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/238)). When the Freedom page already has Feed, Attachments, Connected to or Timeline, their Classic counterparts close as "standard Freedom component kept" instead of being rebuilt next to them.
- **Verify reads a reconciled page correctly** ([#238](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/238)). Fields match by their bound column, so moved base fields no longer show as missing; the form-template row closes on a reconcile; and an already registered section is not registered again while its list page stays a real deliverable.

### 🔒 A build you approved, and a ledger that survives

- **No build tasks before the plan is approved** ([#261](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/261)). `--tasks`, `--split`, `--start`, `--add` and `--route` refuse to write anything unless `decisions.md` approves the exact plan version the manifest renders. The refusal names the expected version and every version that is approved, so a stale approval is easy to spot.
- **A killed or parallel run no longer tears the task ledger** ([#260](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/260)). Task files, `index.md`, the split file and `timings.json` are written atomically, and `timings.json` is updated under a lock, so two concurrent `--start` calls cannot put two sub-agents on the same artifact. A busy ledger stops with a clear `timings-locked` or `ledger-busy` message that says to re-run.

## 1.15.0 (2026-10-06)

![A Classic section with stacked layers, a migration plan that records the decisions taken, and a Freedom section whose child pages are wired to their related lists](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.15.0-banner.png)

**A Classic → Freedom migration now gets through real customer layer chains to an approvable plan, and builds only what is left to build.** Removes and merges of elements no layer defines no longer block the plan, a section that already has a Freedom UI version asks you once whether to extend it, and every decision you take while planning is applied before the first build task starts. The built pages carry the Classic texts in every culture, child pages open from their related lists, and verify closes a row only on an element that proves it.

### 🧭 Plans that reach approval

- **Leftover removes and merges no longer block the plan** ([#221](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/221), [#244](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/244)). A `remove` or `merge` of an element that no layer and no seed defines has no effect in Classic, so it becomes a closable note instead of a hard block. Children placed in a lower layer under a container a later layer removes are removed with it, as Classic does, instead of surfacing as unresolved parents. Mini, typed and child pages no longer report their own structure as incomplete.
- **An existing Freedom section is extended or kept, by your choice** ([#247](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/247)). When the Classic section already has a Freedom UI section for the same object, the agent asks once before the plan: extend the existing pages (the default) or build a parallel section. Extending creates a new package with clio's `create-package`, available from clio 8.1.0.137.
- **More detail add mechanisms are recognised** ([#241](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/241), [#253](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/253)). Details that add records through `openProductLookupToLink` or `openLookupWithMultiSelect` are planned as "add by picking from a lookup", not as plain related lists. Detecting such an add declared only in a detail's base layer needs the `detailSchemas.<detail>.bodies` field from [clio#1743](https://github.com/Advance-Technologies-Foundation/clio/pull/1743), which is merged but not in a published clio release yet.
- **Removed row actions of a detail are migrated** ([#229](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/229)). When a Classic detail removes Copy, Edit or Delete from its row menu, the plan says to build the list without them and keep open-on-click; an override the engine cannot read is reported for a manual check instead of as "nothing removed". The read-only list rule in `creatio-ui-guidelines` now includes the Open-only row menu recipe ([#246](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/246)).
- **Each run says which skill build, clio and stand it used** ([#218](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/218), [#235](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/235)). The run starts by printing the skill version with its branch and commit (read from the plugin registry when the install has no `.git`), the clio version and the stand's Creatio version and database. The same block appears in `worklog.md` and in `plan.md`, so a failed run can be reproduced without asking what was installed.

### 🧱 A build that starts from your decisions

- **Decisions taken during planning are applied before the first task** ([#228](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/228), [#237](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/237)). Every deliverable has a stable id and a status. A deliverable you dropped, or one the engine already found nothing to build for (such as a Print button with no printables on the stand), reaches its task closed, so no sub-agent spends time on it. A planning decision that no deliverable accounts for stops the task cut with the exact fix, before anything is dispatched.
- **A "build it" answer reopens the row through the engine** ([#231](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/231)). `--decide D<N> --build` reopens a row that waited on a decision, without hand edits that set off drift warnings; `--route` names the rows still waiting on a decision.
- **You choose where the build runs** ([#240](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/240), [#251](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/251)). After approval the agent asks once: start a new session from the printed resume prompt (recommended, every build step starts small), continue in this session, or compress this session and continue. The choice is recorded in `worklog.md`.
- **The build works on Claude Code, Codex and Copilot CLI** ([#215](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/215)). Step 7 settles how it dispatches build sub-agents on the current host before the first task, and asks once when the session does not allow sub-agents.
- **Rebuilt child pages open from their related lists** ([#254](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/254)). Each rebuilt child page gets its own wiring task that binds it to the related list that opens it, and verify checks the binding on the stand.
- **Agents carry less and read only what they need** ([#213](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/213), [#216](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/216), [#236](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/236), [#239](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/239), [#245](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/245), [#250](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/250)). The migration `SKILL.md` is split by who reads it and when, from 185 KB to under 95 KB at the start of a run. Each build and review sub-agent gets a brief with the facts it needs, documents are read in parts instead of whole, and a build task runs one bounded browser check.
- **Quality-gates records exist from the first task** ([#249](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/249)). The record files are created when the plan is cut into tasks, and each page's last build task files its own quality-gates record.
- **A split that would build in the wrong order is refused** ([#212](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/212)). A split that places a virtual attribute after a handler that writes it is refused before anything is written.

### ✅ Verify that matches what was built

- **Texts come from Classic in every culture** ([#242](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/242)). Related-list titles follow the Classic order (page caption, then the detail caption on the page, then the detail's own caption), detail messages are taken word for word, and every Classic culture is carried and verified. This needs `resourceStrings` from clio 8.1.0.137 ([clio#1723](https://github.com/Advance-Technologies-Foundation/clio/pull/1723)); with an older clio the plan says translations are not migrated.
- **Card-action rows close only on an element that performs the action** ([#217](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/217), [#234](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/234)). Print and Process need a button that sends the matching request, each custom card action gets its own row, and a `*Visa` detail is verified as Approvals.
- **Built elements are matched by name and type, not by type alone** ([#220](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/220), [#186](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/186)). An unrelated button no longer closes a row that expects a specific one, and fields and rules bound with an agent-style `$PDS_<Column>` binding are recognised.
- **A large manifest piped on macOS is read in full** ([#219](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/219)). `migrate.mjs - <mode>` no longer fails with "cannot read manifest from stdin", and the verify report is no longer cut short when written to a pipe.

### 📜 Instructions for every host

- **The attribution policy no longer assumes Claude Code hooks** ([#256](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/256)). The shipped instructions ask for change attribution only when the host has an attribution integration installed; a public install uses the normal Git workflow with no invented markers or commit trailers.

## 1.14.0 (2026-10-02)

![A Freedom UI web page converted into a mobile page, with the feature flag crossed out](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.14.0-banner.png)

**Converting a Freedom UI web page to mobile no longer needs a feature flag.** The Web→Mobile page converter is generally available from clio 8.1.0.137: the toolkit stops asking you to run `clio experimental --name mobile-page-converter --enable` and simply checks that your clio has the converter. The same release makes the conversion report say what each missing target page really is, and keeps branding previews out of the chat unless you ask for them.

### 📱 Mobile conversion without the flag

- **The converter works by default** ([#243](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/243)). The preflight checks whether the converter is available instead of whether a flag is on. If your clio does not have the converter yet (it ships ungated in clio 8.1.0.137), the skill tells you to update with `dotnet tool update clio -g` and re-run the request. The engine side is [clio#1725](https://github.com/Advance-Technologies-Foundation/clio/pull/1725). If you enabled the Beta flag on an older clio, the converter keeps working there; once you update to 8.1.0.137 or later, the leftover `"mobile-page-converter"` key in clio's `appsettings.json` is an orphan that nothing reads — harmless, and safe to delete.
- **Supported scope is the Mobile canvas** ([#243](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/243)). Tablet layout is still generated, but it stays experimental and outside the supported scope, so the plan asks you to check the page on a tablet before relying on it.
- **Each missing target page says what kind it is** ([#222](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/222)). Instead of the same "no Freedom UI mobile page found" on every row, the report tells a web page whose button binding was blanked apart from an object whose default mobile page was not found, so you can see which buttons are already dead and which only need a page registered.

### 🎨 Branding

- **Logo and background previews are no longer rendered by default** ([#69](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/69)). The agent describes them in words and draws a preview only when you ask to see one.
- **You see which package the branding goes into** ([#65](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/65)). The recap before applying names the target package, and the closing summary repeats the package the theme actually landed in.

### 🔧 Install and update

- **A failed update prints the hint that matches its error** ([#232](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/232)). When updating one agent fails, the message follows that agent's actual error, such as a deleted branch or a locked file, instead of one generic hint for all of them.

### 🛠️ Developer tooling

Repository tooling only — not part of the installable release asset.

- **Merging a release preparation PR releases it** ([#226](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/226)), and the `toolkit-release` repository skill cuts a release end to end ([#227](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/227)).
- **The migration engine has coverage and lint** ([#223](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/223)), its `npm test` runs from the engine folder ([#230](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/230)), and the zero-runtime-dependency rule is written down, with the SRI check accepting only sha256/sha384/sha512 ([#233](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/233)).

## 1.13.0 (2026-09-28)

![An approved plan cut into tasks, each built by its own sub-agent, and the Freedom page verified](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.13.0-banner.png)

**Building an approved Classic → Freedom migration plan no longer depends on one long agent session.** Step 7 now cuts the plan into a folder of task files and walks it one task at a time, each in its own build sub-agent: progress survives a killed session, the chat shows what is running and how long it should take, and "done" is decided by the engine's verify table instead of by the agent that did the work. The same release teaches mobile conversion to handle pages a converted page opens that do not exist on mobile yet.

### 🗂️ Migration build as a task folder

- **The approved plan becomes a folder of tasks** ([#175](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/175)). `migrate.mjs --tasks <dir>` writes one file per task plus a derived `index.md`, built from the same rows `--checklist` and `--verify` use. Each task names the artifact it writes (`writesTo:`) and the tasks it waits for (`dependsOn:`), so two sub-agents never write the same page body. A small run is one build task and one separate review.
- **You see progress while the work runs.** `--start <id>` marks a task in progress before it is dispatched, and every run prints a `--- progress ---` block with the running task, its elapsed time, a measured time range and what is left. Durations are kept in `timings.json` and replace the default estimate once four tasks have closed. `--next` names every task that can start right now with the exact `--start` command, and says what holds the rest ([#194](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/194)).
- **Repair is a task, not an improvised loop.** `--verify --built b.json --tasks <dir>` prints the step 8 table and writes the open rows back as repair tasks, grouped by page and cause. A cause that fails three repair rounds is parked instead of retried again, and a row whose inputs have not changed since the last round is reported as DISPUTED or STALLED instead of spending a round ([#205](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/205)).
- **A run ends on one migration result report** ([#190](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/190), [#192](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/192)). `--verify --tasks <dir>` writes a report whose verdict needs both the task ledger and the built pages to agree: every task closed, nothing left not built without a decision, every machine-checked item present. It is written for the person who owns the migration — what needs a decision comes first — and a run that is not complete exits 2 with `⛔ RUN NOT COMPLETE`.
- **The engine composes the verify payload itself** ([#191](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/191)). `--verify --from <migration-folder>` builds `built.json` from the reads each task recorded, so the orchestrator no longer types it by hand; `--built <file>` stays as the offline replay path.
- **Your scope decisions go through the engine** ([#197](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/197), [#207](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/207), [#209](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/209)). `--decide` / `--revoke` record `wont-do` or `postponed` on a row instead of hand-editing task files, and decided deliverables are listed before the first dispatch. A task waiting on another task's open decision is held back by `--next` and refused by `--start` with the source row named.
- **Each deliverable reaches exactly one sub-agent** ([#175](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/175), [#207](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/207)). Every task carries an `agentNonce:`; the engine reports a nonce repeated across tasks and a `done` task without one. A task with nothing left to build is not dispatched. A task closed with no dispatch record fails the run ([#184](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/184)), and so does a plan row no task claims ([#198](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/198)).

### ✅ A green verify means the page works

- **A page that cannot render no longer passes** ([#175](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/175)). `crt.FileList` and `crt.DataGrid` are checked for `columns` and `items`, not only for their type.
- **A review verdict closes a row only when its write-up is reachable and belongs to that row** ([#202](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/202)).
- **Correctly built pages are no longer reported as missing** ([#203](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/203)). Five verify-side false negatives from a live run are fixed, among them decisions written as a table, controls nested under menus, and phone and email inputs.
- **The list page gets the form page's treatment, and nothing in the plan misses a task** ([#188](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/188)). Work written only into `plan.md` now reaches the build tasks too, and a section's dashboards are emitted once, not once per child page.
- **Feed and Attachments use the canonical settings on any page template** ([#182](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/182)).
- **Virtual attributes are declared before the handlers that write them** ([#206](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/206)), and Feed / Attachments merge-vs-insert is left to the builder, which sees the page ([#200](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/200)).
- **Every refusal exits non-zero** across `--tasks`, `--next`, `--route` and `--start` ([#199](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/199)), and the CLI refuses an unknown flag instead of ignoring it.
- **A new app is placed on an existing object in one `create-app` call** ([#175](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/175)) through `optional-template-data-json`, instead of `create-app` plus `create-app-section` leaving duplicate pages.

### 📱 Mobile conversion: pages that do not exist on mobile yet

- **Missing target pages are reported and can be converted** ([#183](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/183)). Before converting, the skill checks for an existing mobile page to reuse. Pages a converted page opens but that have no mobile version are listed in the plan and the final report; the skill offers once to convert them, one page at a time, each through its own gate, then points the blanked binding at the new page. The engine side is [clio#1562](https://github.com/Advance-Technologies-Foundation/clio/pull/1562). No published clio carries it yet (the newest is 8.1.0.134): the flow works from the first clio release after 8.1.0.134, and until then the skill leaves the section out of the plan and the report.

### 🛠️ Developer tooling

- **Sonar gate, the Sonar exclusion check and gitleaks run on pull requests into any branch**, not only into `main` ([#210](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/210)). Repository CI only — not part of the installable release asset.
- **A comment-hygiene check fails the build** on comments and test titles that record review history instead of the rule ([#196](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/196), [#204](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/204)).

## 1.12.0 (2026-09-17)

**Your Classic section's dashboards now reach Freedom UI instead of quietly disappearing.** A section's dashboards live in stand data, not in schema code, so migration never saw them and dropped them without a word. The toolkit now discovers them, puts them in the plan you approve, installs the Dashboards Migrator through clio, hands the migration over and verifies the result. The same release stops a section's own declared elements from being dropped, rewrites the migration plan for the human who approves it, and repairs mobile conversion against the converter's new response shape.

### 📊 Classic dashboards migrate instead of disappearing

- **A section's dashboards are found and shown in the plan** ([#153](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/153)). Discovery resolves them from stand data and records each dashboard's delivery mode — packaged or stand-only — so `--plan` stays non-zero until the question is answered; `present:false` is a valid answer.
- **The Dashboards Migrator is installed for you** ([#178](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/178)). When a section has dashboards and the stand carries no migrator, the skill installs it with `clio install-dashboards-migrator` after confirming the environment with you, and leaves running the migration to you in System Designer. A clio too old to carry the verb records a gap instead of blocking the migration.

### 🧩 A section's own elements reach the plan

- **The section schema's `diff` is read, not ignored** ([#176](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/176)). Classic→Freedom `diff` handling existed for page schemas only, so any element a section declared reached nothing — the same button migrates from a page and was dropped from a section. The section's own diff is now folded and mapped into the list ChangeSet.

### 📝 A migration plan a human can read

- **Worklists carry What-it-does and Use-case columns** ([#179](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/179)). Custom methods and other declared logic are described in human terms instead of mechanical Trigger / Body-does / Reads→writes columns, and the ⚠ Confirm block is leaner. Rendering only — what gets built did not change.

### 📱 Mobile conversion follows the converter

- **The skill reads the fields the converter actually ships** ([#180](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/180)). The build step iterated `guide.elementMap`, which the converter no longer returns, so it produced an empty page body — and validation passed on it. The skill now names `guide.viewConfigDiff` and `guide.droppedElements`.

### 🧭 Page and app creation guidance

- **Fields that are not finished alone get their companion** ([#174](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/174)). Amounts and totals ask for the analytics that make them useful, via new mandatory rules, reference sections and checklist items in the guidelines skill, plus a supporting tweak to app-orchestrator. Guidance only — no tooling changes.

## 1.11.0 (2026-09-15)

**Installing the toolkit into Codex CLI now actually gives you the skills.** The Codex install step called a `codex plugin add` subcommand that does not exist, so every Codex install failed silently and no CAADT skill was ever available in a Codex session — this release fixes that end to end, install and update. It also teaches Classic → Freedom migration to convert classic card widgets through the migrator instead of asking you to hand-build a chart substitute.

### 🔒 Codex CLI install fixed

- **`--target codex` installs a working plugin** ([#168](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/168)). The installer no longer calls the non-existent `codex plugin add`. Instead it does what Codex itself needs: copies the plugin runtime into Codex's install cache (`<codex_home>/plugins/cache/<marketplace>/<plugin>/<version>/`) and appends `enabled = true` for the plugin in `config.toml` — the same two things the interactive `/plugins` browser writes. Verified on Codex 0.153.4: all seven toolkit skills show up in a session.
- **Updating Codex no longer leaves a stale cache.** Codex is updated by reinstalling from the release source, so an old cached version is removed rather than sitting beside the new one. Running the update twice changes nothing the second time, and a stale cache with a missing plugin block ends up with exactly one version and one block.
- **The docs stopped advertising a command that never worked.** README and `docs/install.md` now describe the installer path and the `/plugins` browser instead of `codex plugin add`.
- Claude Code, Copilot CLI and Cursor install and update exactly as before.

### 🗺️ Classic → Freedom migration

- **Classic card widgets are migrated, not re-invented** ([#149](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/149)). A classic `CardWidgetModule` used to come out of analysis as a vague generic `component`, which left you hand-building a chart or list substitute. Each card widget that carries both of its coordinates is now recognized as its own `card-widget` decision with its widget key, record id and resolved region, so the plan converts it through the migrator's `ConvertCardWidgetsProcess` and places what the process returns. Widgets missing a coordinate still degrade to a generic component rather than guessing, and a conversion that fails stays blocked instead of being replaced by a fabricated stand-in.
- The plan carries each widget through to the layout, the confirmation step and the verification checklist, so nothing is converted without showing up for review.

### 🛠️ Developer tooling

- **The clio dev-toolchain build can target a single .NET framework.** A new `TFM` config key for `build-dev-toolchain` (e.g. `net10.0`) uses a two-pass restore so the override does not leak into `netstandard2.0` project references ([#150](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/150)). This is repository build tooling — it is not part of the installable release asset.

---

## 1.10.0 (2026-09-04)

![Classic pages read from their source, mapped, and planned into Freedom UI](https://raw.githubusercontent.com/Creatio-Platform/creatio-ai-app-development-toolkit/main/docs/assets/release-1.10.0-banner.png)

**Your Classic pages are now read from their real source before a migration plan is written.** A plan run can also no longer report a partial surface as complete. This release sharpens the analysis and planning side of Classic → Freedom migration: a new `classic-ui-expert` skill that describes every customization on a Classic surface with the source that proves it, a shared Freedom mapping table the whole engine agrees on, and a behaviour-analysis workflow that runs the same way on Claude and Codex. Building the Freedom pages themselves is unchanged in this release.

### 🔍 Classic behaviour analysis

- **A new `classic-ui-expert` skill** ([#147](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/147)). Ask what a Classic section, record page, mini page or detail actually does, and you get every customization with what it does, why it exists in business terms, and the exact source that proves it. It reads the stand only, and it declines instead of guessing when a source is unreachable.
- **The analysis runs as a workflow, not as a single long prompt.** `classic-behaviour-analysis.workflow.js` and its host-neutral core (`skills/_workflow-core/`) split the surface into work items with their own run state, so a long analysis survives a dead call and replays identically instead of starting over. Claude and Codex adapters run the same core; a CI drift gate fails the build if the generated workflow stops matching its source.
- **A run that can only see part of the surface stops instead of announcing full coverage** ([#147](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/147)). On a measured run the analysis returned 1 of 18 declared scopes and still logged `547/547` after 1h51m. It now stops with a named cause before spending a single description.
- **Method names are counted per schema.** Six schemas each having an `onSaved` used to collapse into one row, so 413 rows were counted as 399 and one description closed six of them. Keys are qualified at one point, and an answer that cannot be attributed is named rather than dropped.
- **The merge phase is retried** — it was the only phase whose death left full coverage and no deliverable — and **a page reachable from several parents is handed off once**, not two or three times.

### 🗺️ Migration planning

- **One mapping table for Classic → Freedom, checked against a registry** ([#147](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/147)). Element recognition, target selection and the generated component index come from the same source, so the plan and the engine can no longer disagree about what a Classic element becomes.
- **The plan says what it could not place.** A coverage gate, imperative-logic and imperative-members worklists, section boundary resolution and a placement gate all run at plan time, so unplaceable behaviour is listed for you instead of quietly disappearing between plan and build.
- **List pages are planned as their own change set**, and the `--stubs` handoff folds analysis results back into the plan.

### 🛠️ Developer tooling

- Bundled workflows are mirrored by the installer, generated output is excluded from Sonar analysis, and `.gitattributes` pins the generated files to LF so a Windows checkout runs them unchanged.

---

## 1.9.0 (2026-09-03)

**Every toolkit workflow now reports product telemetry, not only app creation, and a host-side hook makes sure a session is counted even when the agent forgets to.** Edit, migration, mobile-conversion and branding runs were invisible to usage analytics; this release makes them countable with the same opt-in consent, the same privacy rules and no change to how you work. It requires clio **8.1.0.119** or newer (`dotnet tool update clio -g`).

### 📊 Telemetry for every flow

- **One stage vocabulary for all workflows** ([#96](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/96)). Agents report the same stages for every flow (`workflow_started`, `plan_approved`, `build_started`, `work_item_completed`, `workflow_completed`, ...) plus a `workflow` field naming the flow, so app maintenance, Classic to Freedom migration, mobile page conversion and branding land in the same funnel as app creation. The vocabulary is owned by clio (`get-guidance name=product-telemetry`); the toolkit only says where each flow emits and what counts as a unit of work.
- **A guaranteed floor on Claude Code.** A small hook runs after the first clio MCP call of a session, records one session-start event and reminds the agent which session id and toolkit version to report. It is also registered for the prompt and response events, which Claude Code fires in every project; in a session that never calls clio it returns at once and writes nothing. Cursor gets the same rules through an always-applied rule the installer writes, Codex through `AGENTS.md`; Copilot CLI has the skills only.
- **Session cost is reported from the host's own transcript**, once per response, as the real total rather than a guess made inside the run.
- **Consent and privacy are unchanged.** Nothing is sent before you grant telemetry consent, the hook never answers that question for you, events carry no prompts, generated content or credentials, and `withdraw-telemetry-consent` turns everything off at any time.

### 🛠️ Fixes

- **clio installed under `C:\Program Files` is found again** ([#96](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/96)). A `CLIO_CMD` path with spaces was split at the space and clio was reported as missing on the default Windows install location.
- **An older clio degrades quietly.** If the installed clio does not accept the new vocabulary, the toolkit reports nothing for that run and writes one diagnostic line naming the cause; upgrading clio restores reporting.

---

## 1.8.0 (2026-09-03)

**Your Freedom UI web pages can now become mobile pages — in beta, if you opt in.** The Web → Mobile page converter is open for beta testing behind a clio feature flag that stays off until you turn it on, so nothing changes for anyone who does not ask for it. The same release lands a long reliability pass on Classic → Freedom migration: the plan is checked against the real stand before a build starts, `--verify` no longer reports success it cannot back up, and the whole workflow now runs the same way on Claude, Codex and Copilot.

### 📱 Mobile page conversion — beta, opt-in

- **Convert a Freedom UI web page into a Freedom UI mobile page.** The `creatio-mobile-page-conversion` skill drives a gated flow: it asks clio for a conversion guide, shows you a plain-language plan, and writes nothing until you approve it (Gate M) — and registers nothing as a mobile section until you approve that separately (Gate S).
- **You must turn it on, and you need a recent clio.** The converter is gated behind clio's `mobile-page-converter` feature flag, which is **off by default**:

  ```
  clio experimental --name mobile-page-converter --enable
  ```

  **Requires clio 8.1.0.118 or newer** (`dotnet tool update clio -g`). On an older clio the skill stops with an enable message even after you flip the flag, because the underlying MCP tool is not there yet. The toolkit deliberately pins no clio version — the compatibility boundary is the MCP tool contract, checked at runtime.
- **The plan tells you it is a beta.** Every conversion plan opens with a plain-text Beta notice, so the state of the feature is visible at the moment you are asked to approve a write ([#106](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/106), [#141](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/141), [#142](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/142)).
- **What is in scope:** Freedom UI **web** form pages and list pages/sections. Classic pages must be migrated to Freedom UI web first; already-mobile pages are rejected. The converter is advisory — it returns a guide and the page body is built and validated through `create-page` / `validate-page` / `update-page`, not generated blindly.
- **What still needs you afterwards:** mobile manifest and wizard wiring, plus anything the guide flags as `requiresManualDecision`, `droppedRequests` or `flaggedActions`. Do not enable the flag on a production environment.
- **The engine's mechanics are documented once, in one place** ([#87](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/87)), so the skill's process description and the engine description can no longer drift apart.

### 🔬 Classic → Freedom migration: fewer confident wrong answers

- **A plan is validated against the real stand before the build starts** ([#102](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/102), [#133](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/133)) — including asserting the plan's identifiers against what actually exists, so a build no longer discovers halfway through that it was planned against something else.
- **`--verify` is trustworthy** ([#109](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/109), [#124](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/124)) — business rules, component role matching and list columns are actually checked, an inconclusive live check no longer outranks the run's own record ([#123](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/123)), and a verifier reads back only the round it ran ([#134](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/134)).
- **The gates say what they mean.** A correctness gate blocks on correctness rather than severity ([#121](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/121)); a completeness gate runs in context before a unit closes ([#111](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/111)) and no longer treats a short build as an incomplete one ([#131](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/131)); UI-guidelines evidence is recorded before a unit closes ([#108](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/108)) and a page that is already diffed-and-compliant can file it ([#122](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/122)).
- **Your answers reach the builder.** A decision you gave on a ⚠ Confirm item is carried through to the build action, or the run says why it could not be ([#104](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/104), [#119](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/119)), and the worklist asks one question at a time instead of bundling several into one ([#97](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/97), [#98](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/98)).
- **Recognition and mapping are registry-backed** — one shared Freedom mapping table ([#114](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/114)), component targets resolved by kind with typed `{kind, id}` identifiers ([#116](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/116), [#136](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/136)), generator-mirrored Classic element identification ([#105](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/105), [#125](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/125)), and per-output deprecation carried through the registry index ([#127](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/127)).
- **Build execution is faster and easier to follow** — each build unit gets its own row of the queue and its own built file ([#107](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/107), [#138](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/138)), and the Freedom build executor's phases were optimized ([#112](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/112)).
- **Reconcile respects both size caps** — the schema definition and the runtime output — and retries a bounded number of times with repeated-rejection triage ([#137](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/137), [#140](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/140)).
- **Reading the stand survives a wedged MCP path** by falling back to the clio CLI ([#93](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/93), [#103](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/103)), list pages are emitted as a ChangeSet gated off the built page ([#100](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/100)), resolved Classic list columns are used in plans ([#91](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/91)), and the on-save duplicate check is surfaced as a fourth on-stand signal ([#113](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/113)).

### 🧩 One workflow, three hosts

- **The orchestration core is host-neutral** ([#115](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/115), [#139](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/139)) — Claude, Codex and Copilot run the same workflow instead of three drifting copies. Bare subagents are counted rather than passed off as a verified workflow ([#144](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/144)).

### 💰 Cost reporting you can reconcile

- Cache tokens are reported and cost is split by agent ([#101](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/101)), usage is de-duplicated by `message.id` rather than by JSONL record so a retried message is not billed twice ([#126](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/126)), and transcripts are classified against the run record ([#135](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/135)).

### 🎨 Branding

- **A favicon is applied whenever the logos are** ([#92](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/92)), so a branded app no longer keeps the stock browser-tab icon.

### 🛠️ Developer tooling

- A local `build-dev-toolchain` rebuild script ([#143](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/143)), now cross-platform for Windows, macOS and Linux ([#146](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/146)).
- Workflow scripts are pinned to LF so a Windows checkout can run them ([#83](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/83)).

---

## 1.7.0 (2026-08-07)

**Your new app now lands where users can actually find it.** Until this release the toolkit could build a complete Creatio app that nobody but an administrator could open — `create-app` drops every new section into the `My applications` workplace, which is granted to `System administrators` only, and nothing ever asked where the app really belonged. Navigation placement is now a required discovery question, asked in the first batch alongside the business questions and carried through the plan, the runbooks and the completion criteria. The same release fixes the reason the orchestrator was often skipped entirely, and sharpens what the Classic and mobile migration skills tell you they could not convert.

### ✨ What's new

- **Navigation placement and audience are settled before anything is built.** The first discovery batch now asks which workplace your section — and its home page — belongs to, and which roles should see it, offering a new workplace named for the app, `My applications`, or one you name. Asking later was never a smaller version of the same thing: it made you re-decide work that was already finished. When a section is added to an app that already exists, the recommendation is refined during requirements gathering by reading where that app's sections actually live — and deliberately never recommends `My applications` back to you, because an app sitting there is the very problem this question exists to catch. ([#77](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/77))
- **The orchestrator is selectable from a plain request.** Its description named only the toolkit's own artifacts — "Business Plans", "implementation handoffs" — so "create a Todo app" or "add an Orders section" could miss it entirely and fall through to raw clio MCP with none of the toolkit's gates applied. All three trigger surfaces — the Claude skill, the Cursor rule and the OpenAI manifest — now carry the same user-intent wording, and a test keeps them from drifting apart again. ([#77](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/77))
- **Embedded profile cards migrate to the Freedom side profile.** A Classic page that carried an embedded profile card now maps onto the Freedom side profile instead of being flattened into the main layout. ([#71](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/71))

### 🛠️ Straighter answers about what did not convert

- **Mobile conversion names the whole containers it dropped.** It reported only per-element drops, so a web container removed up front never appeared in "what was dropped" — you found out by noticing something missing. ([#78](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/78))
- **Mobile page conversion emits targeted diff operations** instead of one root merge, so a converted page changes what it needs to and leaves the rest of the mobile template alone. ([#73](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/73))
- **Classic → Freedom migration reads sources from the runtime only.** The hybrid runtime-plus-repository model is gone, so a migration can no longer be planned from a local checkout that disagrees with the environment it will be applied to. ([#66](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/66))
- **A Flow & Engine explainer for the migration skill now lives in the repository**, so the documentation can be read and edited alongside the code it describes. ([#67](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/67))

### 🔒 Fewer surprises in what gets applied

- **Custom CSS is a last resort, and you are asked first.** Freedom UI guidance now tries native component properties before reaching for CSS, and warns and confirms before applying any. ([#57](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/57))
- **A missing guidance topic stops the run instead of improvising.** Navigation writes depend on clio's `workplaces` guidance, which ships with the clio knowledge library from `1.13.0` onward. If it is unavailable the run stops and tells you, rather than guessing the write — a workplace bound with the wrong columns installs on the next environment as an unreachable entry and cannot be repaired by re-installing. ([#77](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/77))

---

## 1.6.0 (2026-07-29)

**Beta — your Classic pages finally have a map to Freedom.** Migrating a Creatio Classic UI page to Freedom UI has always been archaeology — hunt down the client schema, work out which base template it inherits from, rebuild the merged tree by hand, then guess the Freedom equivalent and hope nothing got dropped. This first release hands that job to an agent skill backed by a deterministic engine: the mechanical work is reconstructed for you and only the real judgment calls come back for review. It ships as an early **Beta** with deliberately limited migration coverage — **layout, components, and business rules** — so treat its output as a reviewed draft to build from, not a finished migration (see *Beta scope* below).

### ✨ What's new

- **`classic-to-freedom-migration` — Classic → Freedom UI, planned before it's built.** Point it at a Classic section/page (or a whole package/application) and it reconstructs the *effective* Classic page from its full schema inheritance chain — correct dependency order, with the parent-template seed folded in — then emits a Freedom **ChangeSet** and a ready-to-present **design spec / migration plan** you approve before anything is written. Anything it can't decide deterministically is surfaced as an explicit **worklist**, and a hard correctness gate refuses to hand you a plan built on parse errors, an unresolved parent chain, or a skeletal seed — so a page is never silently half-migrated. ([#46](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/46))

### 🧪 Beta scope

- This Beta migrates the three areas that carry the most manual toil, and **only** those:
  - **Layout** — profile islands, tab & group nesting, the 24-column grid, wide-header detection.
  - **Components** — fields and their controls, standard features (Approvals / Attachments / Activities / Emails / Feed) recognised instead of flattened to generic lists, and the page **tree** (child, typed, and mini pages — cycle- and diamond-safe), plus section concerns (add-record mini page, section actions, quick filters, list columns).
  - **Business rules** — the declarative page/entity rules carried over from the Classic page.
- Everything outside those three — imperative handler logic, custom modules/widgets, process launches, and other page behaviour — is **surfaced for you to port manually**, not auto-migrated. Coverage will expand in later releases.

### 🔒 Safe by construction

- The engine reads **untrusted** Classic schema bodies through a vendored, integrity-pinned **acorn** parser and *statically evaluates* them — it never executes them, so a hostile page body can't reach `process`, `require`, or the filesystem. The vendored parser is tamper-evidenced against its recorded hash and independently anchored to its real npm release in CI (plus a weekly vulnerability audit), and hostile input is contained end-to-end: bounded name extraction (no catastrophic regex backtracking), clamped grid spans, null-safe merging, and path-traversal guards on file inputs. ([#46](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/46))

### 🛠️ Under the hood

- New-code quality is now enforced in CI — merges are blocked on newly introduced SonarCloud issues, keeping the engine reference-quality as it grows. ([#59](https://github.com/Creatio-Platform/creatio-ai-app-development-toolkit/pull/59))

---

## 1.5.0 (2026-07-27)

### Features

- Add the `creatio-branding-orchestrator` skill — brand or theme an app to match a brandbook, company site, or chosen colors and fonts: guided palette conversation, logo intake and application (with a white-logo preference for dark top panels), and a palette-matched app background. SVG assets are sanitized before upload, and background/branding upload mechanics are delegated to clio. (ENG-92981)
- Apply a newly generated theme to the current user's profile by default, aligned with `clio set-user-theme` becoming a confirmed write. (ENG-93302)
- Add the `creatio-mobile-page-conversion` skill — convert a Freedom UI web page into a Freedom UI mobile page, toggle-aware via a feature-flag preflight gate, with a preflight recovery message and a form-page guard. (ENG-91228)
- Business Plan and UI guidelines now cover related lists (expanded lists / details). (ENG-92614)

### Bug Fixes / Guidance

- Clarify lookup/enum seeding guidance to prevent a runtime-insert fallback. (ENG-93865)
- Add a transient section-creation failure playbook runbook. (ENG-93376)

### CI

- Bump `actions/checkout` from 7.0.0 to 7.0.1. (#54)
- Bump `actions/setup-node` from 6.4.0 to 7.0.0. (#45)
- Exclude engine fixtures and the vendored parser from SonarCloud analysis. (#50)

---

## 1.4.0 (2026-07-09)

### Features

- Auto-register a Creatio environment directly from its URL and create the app without an extra confirmation prompt, streamlining first-run onboarding. Host matching and auto-registration are hardened against unsafe or ambiguous hosts. (ENG-91558)
- Reconcile the "prefer native tool-calls" guidance with the resident/clio-run rule so orchestration guidance is consistent. (ENG-92762)

### Bug Fixes

- Fix the `creatio-schema-naming` and `creatio-ui-guidelines` skills failing to load in GitHub Copilot. Their `SKILL.md` YAML frontmatter was invalid (an unquoted `description` containing `': '`), and the `creatio-ui-guidelines` description also exceeded Copilot's description-length cap. Descriptions are now valid, spec-compliant YAML and within the cap, with CI guards to prevent recurrence. (ENG-92957)

### CI

- Bump `actions/checkout` from 6.0.3 to 7.0.0. (#33)

---

## 1.3.0 (2026-06-25)

### Features

- Add the `creatio-schema-naming` skill — a Creatio data-model naming assistant for object schemas, object/column titles, lookup objects, Guid/UId references, and relation objects, backed by a detailed naming-standard reference. The orchestrator now invokes it before naming any data-model element.
- Add the `creatio-ui-guidelines` skill — Freedom UI page design, layout, and review guidance, including a concept→component workflow built on `get-component-info`, layout/gap mechanics, and a WCAG 2.2 AA no-code accessibility checklist with audit templates. The orchestrator now invokes it before authoring or reviewing Freedom UI pages.
- Orchestrator handoffs: `creatio-app-orchestrator` mandates `creatio-ui-guidelines` before Freedom UI page work and `creatio-schema-naming` before naming data-model elements.

### Documentation

- `skills/README.md` updated for the multi-skill model: the orchestrator remains the single entrypoint, with reusable domain-expertise skills it hands off to mid-workflow (gate-ordered stages still must not become standalone skills).

---

## 1.2.0 (2026-06-22)

### Features

- Add the CAADT product telemetry contract (`context/product-telemetry.md`): consent handling, required event mapping, telemetry payload shape, and emission checkpoints. The contract is referenced from `AGENTS.md` and the `creatio-app-orchestrator` skill + Cursor rule, and registered as a required installer reference.
- Install a `## Analytics Context` block (`coding_agent`, `skill_version`, `plugin_version`): concrete values are rendered into the Cursor rule at install time, while the committed `SKILL.md` and orchestrator Cursor rule carry derived values for the marketplace-based install path.

---

## 1.1.0 (2026-06-17)

### Features

- Prefer the native `clio` MCP server, operate within a single context, and treat the package context as writable, streamlining implementation through clio.
- Execution UX & effort-budget contract: reasoning-latency expectations, progress signals during long-running work, and recovered-error reframing so transient failures are reported as recovered rather than fatal.
- Orchestrator now generates business rules and applies improved business-plan object-model naming.
- Generated UI text must use localizable strings, so produced apps are translation-ready by default.

### Bug Fixes

- Orchestrator skill path resolution now works when the toolkit is invoked from outside the toolkit folder.

---

## 1.0.1 (2026-06-09)

### Features

- Unified updater (`installer/update.py`) that updates every detected agent in a single run, including Claude Code, through each agent's native plugin update command; Cursor is reinstalled from the latest release.

### Bug Fixes

- More resilient installer: per-target failures are isolated, and agents whose CLI is not on `PATH` are skipped instead of triggering a failed install.

### Documentation

- Documented the native per-agent update commands, linked the contributing and security guides, and added guidance to resolve web vs mobile (default web) before any page edit.

### Security & CI

- Hardened CI and supply chain: added SAST, secret, and dependency scanning, enabled CodeQL, pinned actions to commit SHAs, and locked the release branch to the release pipeline.

---

## 1.0.0 (2026-06-03)

### Initial public release

First public release of the Creatio AI App Development Toolkit on github.com. The toolkit installs as a plugin or skill surface for AI coding agents (Codex CLI/Desktop, Claude Code, Cursor, GitHub Copilot CLI) and drives a business-first workflow: natural-language app request → BA-style Business Plan → Technical Implementation Handoff → implementation through the clio MCP server.

### Highlights

- BA-style Business Plan and Technical Implementation Handoff as the user-facing deliverables, with explicit business approval before implementation.
- Installer (`installer/install.py`) for Codex, Claude Code, Cursor, and GitHub Copilot CLI; remote-marketplace install for Claude, Codex, and Copilot; local file-copy install for Cursor.
- clio MCP integration as the executable contract for implementation; tool parameter and response shapes are sourced from `get-tool-contract` rather than duplicated in the repository.
- Repository docs by responsibility: `AGENTS.md` (orchestration policy), `runbooks/` (stage-specific workflow), `context/` (navigation hub for reference content), `runtime/` (helper scripts).
- MIT licensed; security policy and contribution guide included.
