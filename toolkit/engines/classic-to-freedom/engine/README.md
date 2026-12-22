# Classic → Freedom migration engine

Deterministic, offline Node module. It reconstructs the *effective* Classic page from N `ClientUnitSchema`
layers (base → top) and maps it to a Freedom **ChangeSet** + plan/design-spec. No Creatio/stand dependency:
the skill fetches the schema bodies (via clio) and passes them in a manifest; the engine only transforms.

## Usage

Invoked by the skill as a CLI — see `../SKILL.md` step 4:

```
node migrate.mjs <manifest.json>          # full JSON: effective page + ChangeSet + needsDecision[] + gates
node migrate.mjs <manifest.json> --plan   # render the migration plan (Markdown)
node migrate.mjs <manifest.json> --spec   # render just the per-page design spec (Markdown)
node migrate.mjs <manifest.json> --stubs  # the step-5.1 behaviour-analysis handoff digest (JSON)
node migrate.mjs <manifest.json> --tasks <dir>          # WRITE the build-task folder: one file per task + a derived index.md
node migrate.mjs <manifest.json> --tasks <dir> --split s.json  # …cutting it where s.json says, then freezing that cut into <dir>
node migrate.mjs <manifest.json> --tasks <dir> --next   # ANSWER which task(s) are startable right now, each with the exact --start command — ask this instead of picking off index.md
node migrate.mjs <manifest.json> --tasks <dir> --handoff  # WRITE <dir>/../resume.md so the build loop continues in a FRESH session (orchestrate-build.md 7.1b)
node migrate.mjs <manifest.json> --tasks <dir> --start <task-id>  # …first marking that task in-progress, stamping its clock and printing its dispatch token (call it BEFORE dispatching)
node migrate.mjs <manifest.json> --tasks <dir> --route  # …opening a repair round over the rows a build agent recorded as NOT BUILT — mid-run, with no --built payload
node migrate.mjs <manifest.json> --tasks <dir> --decide D13 --wont-do --pages typed:Service  # RECORD a person's scope decision into the Outcome cell of every row it covers (also --task <id> / --row <id>:<n>, which may repeat: one call answers every row it names, and refuses as a whole when one does not resolve; --postponed additionally needs --to <destination>). REFUSES unless D13 already resolves in decisions.md (a `## D13 — …` heading, a `| D13 | … |` table row, or a plain `D13 — …` line in a file with neither) — it never creates a decision, and that refusal IS the safeguard. It writes only the addressed rows
node migrate.mjs <manifest.json> --tasks <dir> --decide D13 --build --row <id>:<n>  # …or answer a `not-built — needs-decision` row "build it": clears its Outcome, records D13 in the task's `decisions:` (`<n>:D13!`), and puts the task back to `todo` so `--next` offers it. Same D<N> guard; built, plan-boundary, already-decided and non-needs-decision rows, and rows of a task still `todo` or `in-progress`, are skipped with a reason; a task `todo` only because a build-it answer re-opened it stays answerable until a builder is dispatched onto it. No `--decide` writes into an `in-progress` task. No task file is edited
node migrate.mjs <manifest.json> --tasks <dir> --revoke D13  # …and reverse one, clearing only the cells that decision wrote and nothing else (a build-it entry is withdrawn: a still-blank row is `needs-decision` again, a row a builder recorded keeps its record; a row of an `in-progress` task stays blank for its builder; a cell whose `manifest.deliverableStatus` entry still cites D13 is skipped: remove the entry or set it to `build`, then re-run `--tasks`)
node migrate.mjs <manifest.json> --checklist            # the Plan-vs-Done control table, AFTER implementing (Markdown)
node migrate.mjs <manifest.json> --reads <dir>         # WRITE the read plan the verify gate needs into <dir>/reads/ (which reads, and the file each response goes into)
node migrate.mjs <manifest.json> --verify --from <dir>  # …COMPOSING the payload from the files --reads named, and writing it to <dir>/built.json
node migrate.mjs <manifest.json> --verify --from <dir> --tasks <dir>/build-tasks  # the MIGRATION RESULT REPORT: ledger + built pages, one verdict (plus the dispatch gate over the task folder, and this run's OPEN rows written there as repair tasks)
node migrate.mjs <manifest.json> --verify --built b.json # REPLAY: the same gate against a payload already composed (a recorded built.json or fixture); add --tasks <dir> to replay the result report
node migrate.mjs <manifest.json> --plan --out plan.md   # WRITE the artifact to a file (present that file, not stdout)
```

`--verify --tasks <dir>` is the one legal pairing: `--verify` is still the MODE (the table is printed as always)
and the folder is where its OPEN rows are written as repair tasks. It also runs the DISPATCH GATE over that
folder, read-only — and while that gate fails no repair task is written, because a repair round would schedule
more sub-agents on top of work nobody was dispatched for. Without `--tasks`, `--verify` checks the built pages
only and says on stdout that the dispatch gate did not run. Repair tasks are merged by (page, cause) — sixteen
handlers missing from one page is ONE task, because sixteen tasks is sixteen sub-agent startups to make one edit
each. A ROUND IS AN ATTEMPT, not a verify run: re-verifying an unchanged page opens no second round, since the rows
are still the work of the round already in the folder, and a new round opens only once the previous one was CLOSED
and the rows came back. A row whose recorded and evidence cells are identical to the round that last closed it
opens no round at all: closed `built` it is reported DISPUTED (the check is in question), closed `not-built`
STALLED; neither is verified, and a changed row opens a new round. A row routed from a build agent's `not-built`
record (every `--route` round) is compared without the engine's `recorded on <file>, row <n>` pointer; a match is
STALLED. A STALLED row opens a round again once another task on its page, a repair task included, is dispatched and
closed after that round; a DISPUTED row does not. The cap is spent per row: a row that `REPAIR_ROUND_CAP` (3) attempted rounds of its page and row kind already
covered is PARKED and gets no further task — three sub-agents have failed at it, so the plan, the stand or the
expectation is wrong, not the build; rows of the same kind no round covered still get a round. A round file with no
`covers` counts against every row of its kind. A repair file
is engine-authored but NOT derived from the plan, so a later plain `--tasks` re-slice adopts it: never rewritten,
never reported stale.

**`--reads <dir>` — WHICH reads the verify gate needs, and WHERE each response goes (step 7.4, `../references/orchestrate-build.md`).** The
list is DERIVED from the same `checklistGroups` walk `--checklist` and `--verify` use, so a page key the checklist
gates can never be a key nobody was told to read. Four kinds: **two files per published page key** (`meta.json`
for identity, `bundle.json` for the merged view), a **business-rules** read for the keys carrying a gated rule row
only, one **reachability** read per distinct on-stand key (for `relatedPage:<Entity>` the file is the `get-related-page-addon`
response copied whole, matched by the engine against the built child page), and — only when the plan moves any — one **dashboards**
read per run, since `DashboardMigrationLog` is a stand table no page read can reach. An on-stand key the BUILD
agent records rather than reads (a card widget the converter placed) is listed as the builder's, not handed to the
read-only read-back agent as a read it cannot perform.

It fixes WHICH KEYS get read and nothing beyond that: no plan publishes the Freedom schema a key was built as, so
the agent still resolves that itself, and a key read against the wrong page comes back looking complete.

`<dir>` is the MIGRATION FOLDER — the one holding `build-tasks/` — so the raw responses stay beside the run. The
engine writes `reads/index.json` and owns every filename in it; page keys carry `:`, `@` and `#`, so the key is
slugged and the mapping recorded, and nothing downstream parses a filename. It also keeps the `evidence.json` /
`judge.json` / `recorded.json` record files current with every published id already a key, the same merge every
`--tasks` / `--next` / `--start` / `--handoff` runs: an id a file lacks is added, a value already filed is never changed or
dropped, and a file that does not parse as a JSON object on two reads in a row is reported and left as it is. The
file is replaced with a temp file renamed over it, and the merge re-reads it immediately before the rename, merging
again onto anything a builder filed in the meantime. That narrows the window in which a builder's write can be lost
to the gap between that re-read and the rename; it does not remove it, since a builder writes with plain file tools
and takes no lock. A file that keeps changing, or that another process holds so the rename is refused after a few
short retries, is reported and left to that writer. A failure to write them is a warning on a task-folder mode's
answer, never a crash of that mode. Like
`--tasks`, it WRITES rather than prints, so it refuses a second mode flag instead of losing to it.

**`--verify --from <dir>` — the payload COMPOSED, not handed over.** The other half of that contract: it reads
`reads/index.json`, opens every file the plan named, and builds the payload — identity from `meta.json`, the
merged view from `bundle.json`, rules and reachability from their own files. `entitySchemaName` is the one DERIVED
value, read off the primary data source rather than retyped. `evidence.json` / `judge.json` are merged when
present, and `recorded.json` carries the on-stand keys the BUILD agent records rather than reads (a card widget
the converter placed) — a key still `null` there is left unset, so its row stays unconfirmed. `reads/schemas/<Schema>.cs` files (the C# schemas the tasks named under `Schema created:` and `Schema compared:`) become `built.serverSchemas`, linted for the Server code rows. `reads/modules/<Module>.js`
files (each client module a built page imports, its get-page `body.js` copied whole) become `built.modules`: linted
for the code rows, and followed for a request a page handler hands to the module or a `Ported as` function the
page does not call itself — through the module functions the handler calls and the functions they call, in their
own module or in the modules it imports (page → module → module, each function walked once, so an import cycle
ends). A re-export (`fn: shared.fn`, `const fn = shared.fn`, `const { fn } = shared`) counts as a call of the
function it hands on, where the module hands it on at its top level (a declaration or the object it returns), not
from inside a function. A folder or file there that cannot be read is a read
problem. The payload is written to `<dir>/built.json`, and the artifact beside it is `verify.md` for a bare `--from` or
`migration-result.md` under `--tasks`, where the report replaces the table. Either way the run replays offline
with `--verify --built <that file>`.

Three answers a slot can carry, and they never read alike: a **file written** is the answer; an **unwritten** file
leaves the key out, is named on stderr and in a banner atop `verify.md`, and fails at exit 2 as NOT CHECKED (a
re-read, not a repair); the literal **`false`** means "I asked and there is no such schema" and composes to the
payload's `false` — a hard ❌ MISSING that opens a repair. A literal `null` is none of the three and is reported.

The index is checked against the plan being verified twice: the `planVersion` stamp says the plan moved between
the two commands (re-cut it, rather than re-run every read), and a file-set comparison catches what the stamp
cannot — `computePlanVersion` hashes the whole manifest, so one stamp means one read list, and a set that still
differs was hand-edited or written by a different engine build.

`--from` composes with `--tasks <dir>` exactly as `--built` does. `--built <file>` is unchanged and stays for
offline replay; the two together are refused, being two sources for one payload.

Mode flags take no value and only ONE is honoured per run (the CLI picks the first it matches, so a second mode
flag is silently ignored) — pass exactly one. `--out <file>` works with all of them, except `--tasks`, which names
its own destination. With `--reads` it names where the printed plan goes; the index it writes is not an `--out`
artifact and always lands in `<dir>/reads/`, because the assembly half reads it from there by path. `--tasks` is also the one mode that REFUSES a second mode flag instead of losing to it: it
writes a folder rather than printing, so silent precedence would report a plan while slicing nothing.

**The plan version.** `--plan` prints `**Plan version:** \`plan-<hash>\`` as the first line of the Overview. It is a
deterministic short hash over EVERY key the manifest carries — `entity`, `schemas` (package + body CONTENT, in
order), `planMeta`, and equally `seed`, `detailSchemas`, `childPageSchemas`, `profileSchemas`, `section`,
`signals` and `behaviourIndex` — except `runDiagnostics`, which describes the machine the plan was made on, so a
plugin or clio update does not force re-approval. It also covers the user directives read from `decisions.md` (each
one's id, quote, expectation and scope): a directive added or rewritten after approval is a new version to approve.
Every `deliverableStatus` entry is in it, with its deliverable key and its `D<N>`: a deliverable dropped after the
approval is a plan the user has not approved. `decisionsWithoutDeliverable` stays out of it, since a decision listed
there closes nothing. An approval of the version an earlier engine computed with that list in it is accepted as
well (the cut, `--handoff`, a frozen split and the read plan), so an engine update asks for no re-approval of an
unchanged plan.
Who recorded an entry and the approval entry itself stay out of it, and a plan with no directive hashes as the
manifest alone does. No wall-clock, no random source, and no filesystem path (a `{ file: … }` entry
contributes its CONTENT wherever it sits), so the same manifest always yields the same version and re-planning is
not a new version to approve. An earlier version hashed an ALLOWLIST of three keys, and that is what this replaced:
the unit set could change materially (a detail marked `editPage:false` drops a whole child page) while the version
stayed identical, so an approval authorised a plan nobody approved. The version confirms that the approved and
built plans were computed from the same manifest — it is not a checksum of the rendered artifact. It is the string the
`decisions.md` approval entry names. `plan.md` is engine-WRITTEN, so nothing else can put a version in it and
survive the next `--plan --out`.

**The approval gate.** `--tasks <dir>` (with or without `--split`), `--tasks <dir> --start <id>` and
`--tasks <dir> --route` write nothing unless `decisions.md` in the migration folder (the folder above `<dir>`) holds
an entry (`parseDecisionLog` in `directives.mjs`: a heading up to the next heading of the same or a higher level, or
the next `D<N>` heading) with both `Plan version: <the version this manifest renders>` and a non-empty `Approved by:` —
`planApprovalLine` in `tasks.mjs`, the same rule `--handoff` applies. The refusal exits 2 after the plan-gap check
and before the folder is read, and names the expected version plus every version `decisions.md` does approve
(`approvedPlanVersions`), so a plan that changed after its approval reads as exactly that.

**`--tasks <dir>` — the plan as a FOLDER of one-task files (SKILL.md step 7).** Same rows as `--checklist`, cut one
task per ARTIFACT so a caller can dispatch one sub-agent per task instead of holding every deliverable in one
context. The properties that decide its behaviour are stated in full in `tasks.mjs`:

- **`--split <file>` decides WHERE the seams go; the engine decides whether that answer is admissible.** Cutting a
  plan is a judgement about the work — that a related list and the handler filtering it are one piece, that the tab
  containers precede what goes in them, that an unresolved child entity is a reason to stop rather than a row to
  report. A row budget cannot see any of it, and measured against a real plan it split a folded handler chain across
  two sub-agents. So the cut is made once, written down, validated and FROZEN into the folder: a row claimed twice,
  a row the plan does not have, or an item `id` that is not a slug of lower-case letters, digits and dashes within
  49 characters, or a plan row left in no item, is refused with nothing written — and an unclaimed row is named by
  page, with no owner picked for it. The mechanical cut answers to the same rule against its own output, where a
  dropped row is a defect in the slicer rather than a file anybody can correct. Items sharing a `writesTo` are
  chained automatically. Six seams are checked rather than
  trusted. The plan writes `(ported with <caller>)` into a folded helper's own row, so a split that separates a helper
  from its caller is refused — that is machine-readable, and it is the seam the budget slicer actually got wrong
  (9 of 12 chains on one real plan). And an item carrying the per-type ROUTING row may not sit before the items
  that build the typed pages: routing binds each Type form by the Type column, so a form that is not built yet
  cannot be bound — a 94-item split of a real plan put it second, ahead of both. And an item carrying a page's
  judged `Quality gates` row may not precede an item that still writes that page: a verdict filed on a page that is
  still being built is not a verdict. The page's FILED `Quality gates` row (`quality:ran`) goes in the page's last
  writer, never in a read-only item or an earlier writer: the design-pass record is filed on the finished page. When
  an item's `writesTo` names the page, the last such item is that writer, and an item writing another page is
  refused. When no item declares the page as
  its `writesTo`, its rows are built inside writers of other pages, and the filed row goes in the last writing item
  that carries the page's rows. That review also WAITS on every writer of its page, which matters precisely
  because a review is correctly read-only — with no `writesTo` it joins no chain, so nothing else would hold it.
  And a page's `[attribute-virtual] X` row may not sit in a later item than a handler row on that page whose method
  sets X: each handler row carries the attributes its own body sets (`writesAttrs`, beside the `vk`, so the row
  digest is untouched), and a handler built before the attribute it writes is inert. The rule follows those
  recorded writes, not every handler of the page, so an earlier item holding an unrelated handler resolves; a
  write made any other way than `this.set("X", …)` in the handler's own body is not recorded and not checked.
  And an item carrying `Child page wiring` rows may not sit before an item that writes a child page those rows bind
  or the page holding the related lists: a list cannot be bound to a page that is not built yet. An item holding
  only such rows writes `wiring:<page>`, the artifact the budget cut gives them, so nothing writing the page body
  waits behind it, and the two `Quality gates` rules do not count it as a writer of the page.
  An item may claim a whole group (`@Form — Custom methods`) or the next N rows of one
  (`@Form — Custom methods[50]`), taken in plan order — one real plan carries 282 custom methods on one typed form and 188 on another, and a file naming several
  hundred rows verbatim is one nobody authors; naming a row explicitly still wins over a later group claim. Row
  matching masks COUNTS but not identifiers (a digit inside a code span is part of a name), so a plan that gains a
  field does not force a re-cut while `ASPPricing2Page` stays distinct from its sibling. With no split file the
  budget slicer below stays as the degenerate path.
- **A task is one ARTIFACT, not one checklist group.** Every group that writes a page's `viewConfig` — layout,
  coverage, card actions, rules, handlers, the page's `⚠ Confirm` questions — writes the same thing, so they are
  ONE task rather than five sub-agents doing `get-page → merge → update-page` over each other. Each task publishes
  `writesTo:` (empty = read-only) and `dependsOn:`, so the orchestrator's parallelism rule is a field comparison
  rather than a judgement: two tasks may overlap only when their `writesTo` differ and neither depends on the other.
- **`--start <id>` moves the index when the work BEGINS.** Every `--tasks` run regenerates `index.md`, but until
  this flag existed the only thing that ever changed it was a sub-agent finishing, so a run in flight read exactly
  like a run that had not begun. `--start` marks the task `in-progress` and opens its clock in
  `timings.json`; the first regeneration that sees the task closed turns that clock into a
  `{id, artifact, weight, minutes}` sample — once, so a later re-slice neither moves nor duplicates it. The times
  are NOT in the task file: they were, next to `status` and `agentNonce`, and the first live builder to meet them
  wrote `endedAt` itself with a value rounded to the minute, so the engine recorded nothing and the progress block
  went on citing the cold-start rate over `done 1`. A task that reaches `done` with no clock ever opened is
  reported by name in the index's Attention section — nobody dispatched a sub-agent for it through the engine, and
  for a review task that is the failure the task exists to prevent. Every run of the
  mode then prints a `--- progress ---` block for the chat: the running task, its elapsed time, its expected range
  and what is left. The FORECAST is a range because the measurement is: one live run put five sub-agents between
  0.49 and 1.00 minutes per weight unit, so `TASK_BUDGET.minutesPerWeight` (0.79, that run's median) is the cold
  start and this run's own closed tasks replace it as soon as there are four. The clock lives in the task files
  and the progress block, never in `index.md` — the index is derived and compared byte for byte.
- **A ledger write is atomic, and the clocks have one writer at a time.** Every file `tasks.mjs` writes into the
  folder (task files, `index.md`, the frozen split, `timings.json`) is written to a temp file beside it and renamed
  over it (`fsatomic.mjs`), so a killed process leaves the previous file whole rather than an empty or half-written
  one. Each read-modify-write of `timings.json` (closing finished clocks on every sync; reading the clocks, checking
  the one-writer rule and opening a clock on `--start`) holds `timings.json.lock`, created exclusively: a second
  engine process waits up to 2 s and then refuses (`timings-locked`, exit 2, nothing written) instead of writing the
  clocks it read and dropping the first one's. A lock older than 30 s was left by a killed run and is taken over;
  a lock whose token could not be written is removed at once and the write's own error reported. A sync closes only
  the clocks that were already open when it read the task files, so a task re-started by another process after
  that read keeps its new clock.
  A ledger file another program holds open (an antivirus scan, an editor) is waited on for about 1.6 s, far
  longer than the opportunistic record-file merge waits; still busy after that, the command refuses
  (`ledger-busy`, exit 2) naming the file instead of throwing, and a re-run completes the write. `--add` under a
  held lock or a busy file removes the task files it minted, so it writes nothing and can be re-run as it is.
- **Under the budget a bucket is ONE task; over it, it is cut on a structural seam.** The monolithic case is one
  chunk of the same contract, not a second code path. Chunks pack greedily along the seams the plan already
  publishes (a tab, a region, a related list, a named handler) and a structural unit is never split, so a row
  heavier than the whole budget gets a chunk to itself. Same-artifact chunks are chained through `dependsOn`.
  The weights and the chunk size are declared in `TASK_BUDGET` and overridable per run with `opts.taskBudget`.
- **The cut packs units, not rows.** A unit is a fold chain (a handler and the helpers folded under it through
  `vk.parent`) joined with every row of the bucket that cites the same primary card (`card`, the id `Described in`
  cites; a body card joins no rows). A unit sits at its first member's position and is never split; a unit heavier
  than the budget gets a chunk to itself. A unit holding a handler sits no earlier than just after the bucket's last
  standalone virtual attribute (an `[attribute-virtual]` row of a unit with no handler), and its own members keep
  the phase order, attributes before handlers. A bucket that fits one chunk keeps the plan's row order.
- **A task whose open rows all wait on an open decision is held (`HOLD_DECISION`).** Each row carries a decision
  subject: its primary card, else its confirm evidence id, else its fold-chain root. A `not-built — needs-decision`
  row with no `decisions:` entry opens its subject; a `todo` task every open row of which has an opened subject that
  another task also cites is withheld by `--next` and refused by `--start`, naming the source task and row. The
  task's own undecided rows count as sources, so deciding one task's row on a shared subject does not release
  another task whose row on it is still undecided. `--decide` on the source row releases it — `--decide D<N> --build`
  re-opens the row for a builder — and so does a repair round that builds it. A row with no
  subject never waits, a plan-boundary row is never open, and a subject no other task cites holds nothing.
- **A run under `TASK_BUDGET.run` is ONE build task plus ONE review, not one task per artifact.** The artifact rule
  exists so two sub-agents never write one page body; on a run this small there is only ever one builder, so the
  rule protects nothing while every extra task pays a fresh context that re-reads what the last one read. Measured
  on a 31-row section: six tasks, five sub-agents, 4.5M weighted tokens, of which the reference cache alone was
  0.78M for work no second builder read. The collapsed build writes one artifact (`whole`), so the parallelism rule
  still reads off `writesTo` unchanged; the review keeps its own read-only task, because a verdict filed by the
  agent that just built the page is not a verdict at any size. No reference cache is written for such a run.
- **Above it, the run's FIRST task is the reference cache.** One read-only sub-agent fetches the clio guidance
  articles and the design spec into `refs/`, and every later task is handed PATHS. It writes no stand artifact and
  blocks everything — which is why a dependency is published separately from the write target rather than inferred
  from it. It does NOT cache tool contracts or component docs: one `get-tool-contract` call for eight tools returns
  about 55KB, so a copy every builder can afford to read is a summary — and summarising is what dropped
  `create-app`'s `optional-template-data-json` to a bare name and kept "the file list needs its own data source"
  while losing the `columns` the platform throws without. Each build task asks for its own two or three tools and
  its own handful of components instead, and gets the authoritative answer.
- **`agentNonce` is the dispatch token, echoed back.** `--start` mints a token for that one task and prints it for
  the orchestrator to put in the sub-agent's prompt; it is never written into the task file, which an agent
  holding several files could read. The sub-agent copies it into `agentNonce:`. A closed task carrying a
  different token, or none, fails the gate — and one signed with the token of a task it names in `dependsOn` is
  named as a review closed by a builder of the work it judges. The orchestrator composes the prompt and reads the
  reply, so it cannot also be the evidence that it dispatched one sub-agent per task.
- **A closure with no dispatch record FAILS, in every mode that can see the folder.** `dispatchAudit` is one
  read-only predicate over the task files plus `timings.json`: `--start` refuses to open a new clock while it
  fails, plain `--tasks` exits 2 with the folder still written, and `--verify --tasks` exits 2 and writes no
  repair round. It separates a task that was never dispatched (re-open and rebuild) from one whose clock is still
  open (re-run the mode) from one signed with the wrong token. `not-applicable` is the one closure that needs no
  sub-agent — it is the PLAN's own boundary, never a word an agent may assert — and the reason under `## Notes` is
  what earns it that: one with nothing written there fails, because otherwise flipping every open task to it
  writes off a run in one edit. A PERSON's scope decision is a different thing and does not go here: it reaches
  the cells only through `--decide` (or the cut, from a `deliverableStatus` entry), which refuses unless its `D<N>`
  already resolves. A task whose every row is such a decision or a plan boundary closes with no builder and is never
  counted as undispatched. A plan task's front matter lists its plan-boundary rows (`boundary: 3 24`), so the audit
  reads them as the plan's on the task files alone too; a `not-applicable` typed on any other row is not one. A
  plan-boundary row whose cell is still blank (the engine fills it when it writes the file) is never listed as NOT
  BUILT. A sample whose duration rounds
  to zero is still a dispatch record — only the forecast filters it out.
- **`--next` ANSWERS what `--start` would accept, instead of making the caller find out by being refused.** The
  folder already published everything the answer needs (`status`, `dependsOn`, `writesTo`, the clocks) and
  `--start` already enforced it — but only by refusing, so every orchestrator that wanted the answer in advance
  re-derived it in shell over `index.md`, a DERIVED report whose columns then moved under them. Both callers now
  go through ONE predicate (`startBlocker`): the gate refuses through it and this mode reports through it, so an
  answer that disagrees with the gate is not a thing that can be written. Agreement produced by one predicate is
  structural; agreement produced by two rules kept in step by hand is a coincidence that decays.
  The answer is a SET, in queue order, and it is mutually exclusive with itself on `writesTo` — the parallelism
  rule is distinct artifacts, so an orchestrator fans out from one call, and a set that named two writers of one
  page body would advertise a dispatch `--start` refuses one call later. Each member carries the exact `--start`
  command, quoted, so nothing in the output is parsed positionally.
  Five verdicts, because their remedies share nothing: `startable` (dispatch), `waiting` (work in flight and the
  rest behind it — exit **0**, this is the commonest empty answer and it is not an error), `finished` (every task
  settled — go to the result report), `stuck` (nothing startable AND nothing in flight — exit **2**) and `ledger`
  (a closure with no dispatch record — exit **2**; `--start` refuses every id until it is repaired, so no task is
  advertised while it stands).
  ⚠ **Work in flight is a STATUS, never a raw clock.** A task recorded `blocked` KEEPS its clock — only a SETTLED
  task's clock is closed — so a mode that read `timings.json` to decide "something is running" reports a halted
  run as `waiting`, at a passing exit code, forever. That is why `stuck` is a failing verdict.
  It REFRESHES the folder exactly as a plain `--tasks` run does — replacing that call, not adding one. A strictly
  read-only answer would be wrong at the commonest moment of all: immediately after a sub-agent closes a task,
  whose clock the refresh is what closes, so the un-refreshed folder reads as a dispatch-ledger failure. For the
  same reason it refuses to combine with `--start`, `--route`, `--verify` or `--split`: each writes the folder
  before the answer would print, so one call could only describe a state the reader cannot place.
- **`--handoff` moves the build loop to a FRESH SESSION.** Every build turn pays for the whole conversation before
  it, so a driver that planned and built in one session carries discovery and planning into each build turn. The
  mode writes `resume.md` into the migration folder (the parent of `<dir>`) and copies the manifest beside it as
  `resume-manifest.json` — the fresh session re-opens the copy, never the planning session's temporary original,
  and the step-4.2 clean-up deletes it with the other stand-sourced inputs. `resume.md` holds the absolute path of
  that copy, the migration folder, the environment (`planMeta.environment`), the approved plan version with the
  `decisions.md` line that approves it, the `Route:` line from `worklog.md`, the `--- progress ---` block, the next
  task `--next` would name, and ONE copyable resume prompt ending in that `--next` command. Every value is computed
  from the folder — none is typed by the driver, because a hand-written hand-off note is a prose-only rule. It
  refreshes the folder as `--next` does, starts nothing and issues no token. Run again from the copy (a resumed
  session handing off after a repair round) it leaves the copy as it is.
  It REFUSES — exit **2**, `NOTHING WRITTEN`, no `resume.md` or manifest copy written or changed — in stages, each
  stage naming every cause it finds, with its fix, before the next one runs:
  1. the plan has plan-level gaps (the refusal every task-folder mode gives);
  2. the manifest path does not exist, or the manifest came in on stdin (the copy needs a path to copy from);
  3. together: the folder was never sliced (no `index.md`; the folder is not created), no entry of
     `decisions.md` holds both a `Plan version:` field whose value is exactly the current plan version and a
     non-empty `Approved by:` field, or the last `Route:` line of `worklog.md` names none of `agent` · `codex` ·
     `copilot` · `inline` (`Route: TBD` is no route);
  4. the folder refresh `--next` would refuse — before the first dispatch, a `D<N>` in `decisions.md` that no
     deliverable status, task `decisions:` entry, `decisionsWithoutDeliverable` item, plan question's `answer` or
     directive row cites;
  5. `--next` would answer `ledger` or `stuck` (it exits 2 on both): the same answer follows the header, and the
     same stderr gate is raised.

  Like `--next` it refuses to combine with any flag that moves the folder or answers about it (`--next`, `--start`,
  `--route`, `--verify`, `--split`, `--add`, `--decide`, `--revoke`).
- **`--start` enforces the queue, not just the ledger.** It refuses a task whose `dependsOn` has not closed, and
  refuses a second token for an artifact a dispatched task is still writing. Both are field comparisons the engine
  makes rather than rules the caller is asked to honour. The second one matters most: with
  several tokens open on one artifact, a single sub-agent can hold them all and close each with a valid
  signature, and every other check passes. The check compares `writesTo`, so a read-only task never conflicts.
  It also holds every task that writes a page (`page:<id>`, `whole`) until `worklog.md` of the migration folder
  records the browser answer as `Browser: page-smoke | surface | none` (`worklogBrowser`, the last line wins):
  a builder cannot ask the user, so the question its post-save check depends on is asked before its dispatch.
  `--next` and `--handoff` withhold those tasks through the same predicate (`browser`).
- **A page that writes data when it opens is named, not guessed at.** `engine.mjs` records each data-writing call
  of a method body (`dataWrites`: `postSysSettingsValue`, an insert / update / delete query, `getIncrement*`) and
  `writesOnOpen` in `mapper.mjs` follows `this.<method>` calls from the open hooks (`init`, `onEntityInitialized`,
  `onRender`) to them, and from a body that calls `this.callParent` into the client layer below it (each method keeps
  its override stack's facts as `layers`). A write in code the bundle does not carry, a mixin body, reaches it as the
  bundle's `openWrites` declaration. A page that takes a number on open (`postSysSettingsValue`, `getIncrement*`)
  gets a build rule: the number is taken on save, on the server, unless a `Client counter kept:` line of `worklog.md`
  records the user keeping the Classic counter (`keptCounters` in `tasks.mjs`). The plan lists such pages under *Pages that write data when opened*, each page's task file
  tells its builder to open it in edit mode (`page-smoke` with `record-id`) unless an `Add-mode check:` line in
  `worklog.md` names its page key (`addModeChecks` in `tasks.mjs` reads it on every sync and writes the consent into
  the file), and the result report lists every `Stand data changed:` line of `worklog.md` and every
  `Stand data changed (row N):` marker of the task notes. Changes to the stand's configuration — package installs,
  compiles, restarts, schema imports, section-registration rows, data bindings, schemas and add-ons outside the
  plan's pages — are `Stand change:` lines and
  `Stand change (row N):` markers read by `stand-changes.mjs`; the result lists them under *Stand and configuration
  changes*, an add-on line joins *Object-wide changes* (page business rules on a page the run built or created stay on that page and do not), and an `existing` schema line without a decision is a
  blocking verdict reason — unless the run itself created that schema: a `(new, <package>)` line of the same kind,
  name and package in the same or an earlier task (or `worklog.md`), or one of the plan's built pages (schema name and
  package), makes the write the run's own, listed with where it was created and needing no decision. `manual-handover.mjs` adds what is left to a person by hand: every Designer-fragile
  read-only binding of a built page, and a re-point recipe for every process step the run did not re-point.

- **The task FILE is the record; `index.md` is DERIVED.** The index is regenerated from the files on every run and
  carries no fact of its own, so a write killed halfway costs one task's file rather than the run's state. Editing
  the index changes nothing.
- **The engine owns the deliverable rows AND `status:`; the caller owns the `Outcome` column, `declared:` and
  `## Notes`.** `status` is derived from the cells on every pass and written back; `declared` holds the caller's two
  word, `blocked` — the only status an agent may assert. A re-run rewrites the rows from the current plan (they are the plan's) and never
  touches the caller's three. An adopted file — a repair round's or one declared through `--tasks --add` — is
  neither rewritten nor removed: only its `status:` line moves.
- **Ids are content-derived — not positional, and not count-derived** — a short hash over (the page's
  `pageDedupeId`, the artifact, the chunk's structural anchor). The dedupe id and not the page KEY, because
  `claimPageKey` gives a base key to its first claimant: an inserted sibling can take `child:<Entity>` and push an
  already-built page to `child:<Entity>@<Via>`, and keyed on the key the never-built newcomer would inherit the
  built page's id — and its recorded `done`. The anchor is the chunk's first row with its DIGITS MASKED, because
  the digits are what a growing plan moves: `Side profile — 12 fields` and `— 13 fields` are one anchor, so adding
  a field does not renumber the chunks after it. `order` carries the build sequence and is the field that moves;
  the index calls it `Step`, which is the queue position and not the same fact as the `order` an
  orchestrator-authored file declares for itself. `rowsDigest` covers the verifier payload as well as the label, so
  a RENAMED field raises drift even though neither the caption nor the count moved.
- **The build order is leaf-first, with declared exceptions.** Sub-pages precede `main`, a grandchild precedes
  its parent, `list` follows `main`, a page's `⚠ Confirm` rows are the first rows of its own task, its filed
  `Quality gates` row (`quality:ran`) is the last row of its last build task, and its `Quality gates` review — the
  judged row — is its last task. Base-field overrides sit between the layout that creates the fields and
  the coverage that counts them: they are changes APPLIED ONTO the template's existing fields, so the fields must
  exist first and the counts must see the result. A page's `[attribute-virtual]` rows come before its business
  rules and `Custom methods` handlers, because a handler that writes an undeclared attribute does nothing; the rest
  of `Other declared logic worklist` stays after the handlers, since an `attribute-dependency` row wires an
  attribute to the method it triggers. Every `GROUP_PHASE` key has to be a title `checklistGroups` emits, and the
  goldens check that against designspec's source: a renamed group otherwise drops to the default phase without any
  warning. The run opens with the `Reference cache`, then `Scaffolding`
  (`main`'s `Pages` group) — not a layout but the app/section/package placement, the binding to the EXISTING entity
  and the page shells, the preconditions every other task needs.
- **Nothing is ever deleted, and nothing unreadable is ever written to.** A task that leaves the plan is reported as
  stale on the index. A file with no readable `id`, an unterminated front matter (a killed write, a hand edit), or an
  `id` two files claim is REFUSED: the engine cannot tell whose record it holds, so it is named on the index and on
  stderr and left byte for byte as it is — its task simply gets no file that run. Rewriting it would destroy the
  `## Notes` that may be the only record of work already done on a stand. An orchestrator file carrying an engine
  task's id (the natural result of copying a task file as a template) is refused for the same reason.
- Statuses are a checked vocabulary (`todo` / `in-progress` / `done` / `partial` / `blocked` / `not-applicable` /
  `wont-do` / `postponed`); an unrecognised one is reported, never read as "not done". Every word but `blocked` is
  COMPUTED from the `Outcome` column of the task's `## Deliverables` table and written into the front matter;
  `blocked` is the agent's ONLY status input. `wont-do` and `postponed` are a person's scope decision and reach
  the cells through `--decide` alone; `not-applicable` is the plan's own boundary. A `partial` task's unbuilt rows are routed into the SAME repair
  machinery a short `--verify` uses — grouped by (page, cause), one task per cause, one round per attempt — and
  the task computes `done` once that repair task closes. A row with no repair task open against it (none yet, or
  the round came back `blocked`) is what fails the run. **`--tasks <dir> --route` is how a run in flight routes
  them**: the same round, without the `--built` payload `--verify` needs, since mid-run most pages are not built
  yet. A repair task is recognised by front matter the ENGINE writes (`kind` / `cause` / `repairRound` / `covers`,
  whose row keys are hashed labels), so a repair file written by hand settles no row however it is titled — which
  is why routing is a mode and not a convention. A status recorded against an older row set keeps its held `rowsDigest`,
  so the drift warning survives every re-slice until the task is re-opened (`status: todo`) or that line is emptied.

A **plan-level gap writes NOTHING and exits 2** — `gate` / `structure` / `coverage`. Slicing a plan with a gap would
hand sub-agents write access to a stand against deliverables the plan cannot state, so this mode refuses before it
creates the folder rather than after a builder has run. `--out` is rejected here (exit 1): the mode writes the
folder itself, and silently ignoring `--out` would leave a caller believing the artifact went where it asked. So is
combining it with another mode flag: every other mode PRINTS while this one WRITES, so "first flag matched wins"
would answer `--plan --tasks ./d` with a plan and no folder.

**The build loop is `--checklist` → build → `--verify`.** `--checklist` renders one group per page the migration
creates — `main`, `list` (when the plan gates a list-page deliverable), `child:<Entity>`, `typed:<Schema>`,
`mini:<Schema>` — and one pre-seeded `☐ pending` row per deliverable. A key identifies exactly ONE physical page:
when two distinct pages would land on the same key (two related lists opening the same entity, or two same-entity
child pages on different branches) the engine appends a disambiguator — `@<Via>`, `@<Schema>`, `#2` — while one
page reached along two paths keeps a single key. The suffix is derived by the engine, so **read every key from
the checklist; never construct one.**

Those page keys are the ONLY valid keys of the `--built` payload:

```jsonc
{ "pages": { "main": { "viewConfig": <get-page bundle.viewConfig>, "packageName": "…", "parentSchemaName": "…", "schemaUId": "<page.schemaUId>" },
             "child:InternalRequest": false },      // false = genuinely not built; key omitted = not checked
  "reachability": { "sectionRegistered": { "workplaces": 1, "names": ["<Workplace>"] }, "reuseBindings": false },   // a COUNT, not a flag — a registration only ADDS, so the row closes at exactly 1
  // "reachability" also holds "relatedPage:<Entity>": the get-related-page-addon response, verbatim — never a flag
  "evidence": { "<id from --checklist>": { "referencePage": "…", "components": ["…"], "findings": ["…"], "findingsRaised": ["…"] } },
  "judge":    { "<id from --checklist>": { "convincing": true, "why": "…" } } }
```

`viewConfig` is clio `get-page`'s `bundle.viewConfig` **verbatim** — the MERGED page. Not the page's own body: an
element the template provides is touched with `operation: "merge"` and carries no type, so a check fed that source
could never confirm Feed, FileList, ApprovalList or the DCM bar. A payload that is not keyed by page is rejected
with exit 1, and an id or page key the engine did not publish is silently "not checked" — never invent one.

**The LIST page's OWN template is its own machine-checked row, the same mechanism the form page's
`Form template` row uses.** `pages["list"]` carries `parentSchemaName` exactly like every other page key, and when
the plan resolved at least one other list-page deliverable (columns, a quick filter, a command-bar action) a
`List template → <planned template>` row is added alongside them, resolved against `pages["list"].parentSchemaName`.
Before this, a plan/built template mismatch on the list page (e.g. the plan recommends `ListPageV2FreedomTemplate`
but the section was built on `ListPageV3Template`) surfaced only as free text — nothing machine-checked it, so a
run could close green while quietly ignoring it. The row is deliberately added ONLY when the list page is already
gated by another row: a plan with nothing else resolved for the list page must stay UNGATED (a `planMeta.listTemplate`
value alone must never publish an otherwise-unclosable `list` group).

**`schemaUId` is the PROVENANCE field and the CLI rejects a payload without it (exit 1).** Copy it verbatim from
`get-page` (`page.schemaUId`). Nothing in the plan carries a GUID, so it cannot be derived from the plan — only from
a real read. The identities must also agree: the same `schemaUId` may not appear under two keys, and one
`packageName` may not carry two `packageUId` values. This proves the payload is internally CONSISTENT, not that it
came from the stand (the engine is offline and cannot ask Creatio whether a GUID exists).

**The mini page is a page, so it is checked like one.** Its `Mini page` row resolves from
`pages["mini:<Schema>"]` — present with components ⇒ built · `false` ⇒ MISSING · key omitted ⇒ not checked. There
is no boolean to assert instead: `--built.miniPageBuilt` is read ONLY in the legacy flat payload (a payload with
no `pages` map at all, which the CLI rejects), never once a `pages` map is supplied.

**The inverse call graph.** `triggers[]` is read off DECLARATIONS (an attribute dependency, a bound control
property), so a method invoked from another method's BODY had none and its row printed `⚠ unresolved` — which reads
as "nobody knows what runs this" even though the parser had already recorded the call in `facts.calls`. Those calls
are now inverted into a caller index and walked upward until something answers what starts the chain: a caller with a
declared trigger (the row reports that declaration, reached `via` the chain), or a standard lifecycle method (the
platform calls it, which is the answer). Neither found → `internal call from X`, the honest partial answer. The index
is built from ALL methods including the standard ones the worklist filters out — a helper is very often invoked from
`init` / `onEntityInitialized`. Cycles are guarded, callers are sorted so the result is order-independent, a declared
trigger is never replaced by an internal one, and every caller travels along when there is more than one. Rows left
knowing only their caller are counted apart (`internalCallOnly`) from true orphans (`unresolvedTrigger`): both are
still behaviour-analysis work, and collapsing them would make the recovery look like work already done.

The plan then **folds** each such helper under the row that calls it: ordered directly beneath it, marked `↳`, with
its Freedom target replaced by `port with <caller>` so nobody builds a second artifact for half a behaviour. The
worklist header reports rows AND port units (63 rows that are 44 things to build read very differently). Nothing is
hidden — every row keeps its place and its own ported / dropped / blocked mark (Contract rule 7), and the
`--checklist` row for a folded helper says `(ported with <caller>)` so the two documents agree. Two deliberate
non-folds: a helper with SEVERAL callers (it is usually the row that becomes a shared converter) and one whose caller
is a standard method filtered out of the worklist (no parent row exists to fold under).

**The behaviour-analysis handoff (`--stubs` out, `manifest.behaviourIndex` back).** Four of the plan's imperative
rows cannot be answered from the page bodies this engine reads — a method whose trigger it could not trace, a method
assigned from another module, a `message`, a `mixin` — so step 5.1 accounts for them in the member ledger under
the Classic analysis contract. For each scope (main page · mini page · each child page), `--stubs` writes every
row's method name, traced trigger, `externalRef` and line span, the `<kind>:<name>` member rows, and the
standard-method names the worklist excluded (so "63 stubs vs 70 members" is a set difference, not a contradiction).
It is a digest, not the result JSON — `evidence` is dropped, because the analysis run reads bodies from the stand itself.

The answers come back as `manifest.behaviourIndex`: `{ "<method>" | "<schema>::<method>" | "<kind>:<name>":
{ trigger?, from?, card?, ac?: […], bodyCard?, bodyAc?: […], note? } }`. On the next run the engine folds each entry
into the GENERATED tables — a **Described in** cell naming the card + AC on the `⚠ Imperative logic` row, the same
reference on a described `⚠ Imperative members` row, and a reported trigger where the engine traced none (marked
`reported`; an engine-traced trigger is never overwritten).

**Deliverable status (`manifest.deliverableStatus`).** Every deliverable `checklistGroups` emits carries `deliverableId`,
its id on its page: the item's kind and name, never label text or a count. Ids: `page:list` · `page:entity` (`page:process-parameters` in its place on a process page) ·
`page:placement` · `page:form` · `page:typed:<schema>` · `page:typed-routing` · `page:mini` · `page:mini-wiring` ·
`page:reuse-bindings` · `page:reuse-reconcile` · `page:boundary` · `page:section` · `page:list-template` ·
`page:list-not-built` · `page:reuse` · `page:child` · `page:child-evidence` · `list-columns` ·
`list-<filter|action|rowaction>:<name>` · `layout:<region>` · `field-override:<field>` (a base-field override) ·
`template:form` · `field:<element name>` · `related-list:<detail>` · `images` · `tabs` · `element:<crt type>` ·
`card-widget:<recordId>:<widgetKey>` ·
`feature:<feature>[:<extra type>]` (also the second id of a withheld feature's confirm item, below) · `datasource:<name>` · `dcm:bar` · `dcm:next` · `business-rules` ·
`method:<name>` · `<kind>:<item>` (an imperative member, e.g. `attribute-virtual:Dept`) · `dashboards:<element|migrated|partials|delivery>` ·
`card-action:<name>` · `card-actions:native` · `confirm:<kind>:<item>` · `child-page:<detail>` (a child with no page of its
own) · `child-page-wiring:<detail>` (the related list that opens a rebuilt child page, on the page that holds the list) · `quality:ran` · `quality:judged`. The `<pageKey>#<deliverableId>` address is a stable manifest contract:
any manifest key that names one deliverable uses it.

**A withheld feature (`changeSet.withheldFeatures`).** A standard feature whose component needs registry evidence
(`crt.Connections`) and has none is not built, but keeps a Layout row in its Classic tab (`⚠ not built — no evidence
the stand carries …`) and the parsed settings a build needs (tab, title, element, `connections` tips). It publishes no
`feature:` row; its open deliverable is the `confirm:feature-component-unavailable:<detail>` row, which also answers
to `feature:<feature>`. One entry on either id decides it: `wont-do` + `D<N>` closes the confirm row and prints
**Won't do** on the Layout row; `build` is read before mapping, so the feature is mapped as if the registry carried it
— a normal Layout row, a `feature:<feature>` row gated by `--verify`, its strings registered and its tips carried —
and the confirm item asks for the on-stand check instead. A typed, mini or child page reads the entry on its own base
key (`typed:<Schema>`, `mini:<Schema>`, `child:<Entity>`), never a sibling's. Entries on both ids, or an entry read on a
base key another page claimed first (the page is published as `<base>@<alt>`), are `deliverableStatus` issues.

**One row per field and per related list.** Every page's coverage carries one "Field <name>" row per field and
one "Related list <detail>" row per related list (a rebuilt detail or a list-shaped standard feature). `--verify`
runs the aggregate checks once per page over the rows still open (not `na`, not won't-do): one one-to-one field match,
so a built element closes at most one field, and one `crt.DataGrid` count against the open lists. A built grid names
no list, so a count shortfall reads unverified on each open list row and says which one is missing cannot be told;
with no grid built, each row reads MISSING. A field whose Type
the plan prints as `(not migrated)` (a hashed or encrypted column) is closed by the engine with that label. Both kinds
weigh 0 in the task cut: the Layout row that places an item already carries its build weight, so a page's items pack
as one aggregate row did. A split that claims a `Fields — N expected` /
`Related lists — N expected` row names no row: it refuses and says to claim the per-item rows with
`@Form — Coverage (verified)` or by their own text. A task folder whose `Fields — N expected` /
`Related lists — N expected` row carries an Outcome cell or a `decisions:` entry is refused (`retired-aggregate`,
exit 2, nothing written) and each such row is named: empty the cell and its entry, re-run, then record each item on
its own row.

A planning decision is one entry: `{ "<pageKey>#<id>": { "status": "wont-do", "decision": "D<N>" } }`, or
`{ "status": "build" }` as the explicit answer a related deliverable needs. `pageGroup()` sets each row's status in
one place: the engine's own conclusion first (it becomes `na`, with the reason the plan cell prints), else the
manifest entry (it rides as `status` beside `vk`). The engine closes a standard Print / Run-process button when its
on-stand signal (`cardActionSignals()` in `mapping-table.mjs`) found nothing behind it, the standard card actions of
a child page, the `separate page?` row of a child that keeps its Classic card, is cyclic or has no edit page, and
the rows a `pages-only-no-menu` run does not build, and the section-registration, list-template and main form
page template rows of an `existing-section` run, whose section and pages already exist (a child or mini page keeps
its template row). `RunProcess` and custom actions are never closed by a signal.

A **dormant** method is the engine's one SOFT conclusion: a custom method with no declared trigger, no caller in the
call index and no other occurrence of its name in the fold's Classic sources — the page's base chain and its own
layers; a section schema or another page is not read — (code, strings or comments — so
`callback: this.onX` and `Ext.bind(this.onX)` keep it live) is closed `dormant: no trigger, no caller and no
reference in this page's Classic schemas`. A manifest entry decides instead (`build` reopens it), where a hard conclusion — a hashed
column — rejects an entry. An override of a lower layer's method, a body the parser could not read and a method
assigned from another module are never dormant.

One more status addresses a single business-rule target attribute rather than a deliverable:
`"<pageKey>#business-rule:<Attribute>": { "status": "built-elsewhere", "decision": "D<N>" }` records that the user
accepted that rule as built another way. It stands only when `D<N>` carries `Decided by: user` and a `Quote:`; the
rule row's `vk.decided` then carries the attribute with the decision and quote, and `--verify` stops counting it
missing. Any other status on such a key, an attribute the page's rules do not name, or an orchestrator's `D<N>` is
a plan gap.

The plan prints **Won't do** — `D<N>: <title>` or the engine's reason on the deliverable's own line (the card-action
Layout row, the method and member tables, the child-scope row) and lists every other closed deliverable under
`### Won't do` near its end, one plain-words line each — what is left out, then why, then its `<pageKey>#<id>` key in
parentheses; a cross-section boundary reads one line per child card that stays Classic. The plan closes with
`### Technical details` (Project conventions and the record ids), and the agent's `### Adjustments` sit right before it. A run reads one `decisions.md`: from the folder above the task folder when `--tasks` is
given, else from the `--out` folder. Only `--plan` and `--tasks` require it: any other mode (`--reads`, `--verify --built`,
`--checklist`, `--spec`, `--stubs`) checks a `D<N>` against decisions.md when it reads one and skips that check
when it does not. A plan gap (`deliverableStatus INVALID`, exit 2, `--tasks` writes nothing) is raised for an
id that names no deliverable (the page's valid ids are listed), a status other than `wont-do` / `build` (or
`built-elsewhere` on a rule attribute), a
`wont-do` whose `D<N>` decisions.md does not hold, an entry on a deliverable the engine already closed, and a
`wont-do` whose subject (behaviour card, confirm item, fold chain) other deliverables share without a status of
their own. The cut writes each `wont-do` through the `--decide` row writer — `wont-do — <title> (D<N>)` with a
`decisions:` entry marked `D<N>=` — and refuses (`deliverable-status`) when decisions.md does not hold its `D<N>`.
On every cut, a `D<N>=` cell whose entry is gone or reads `build` is cleared and its row reopens, and one whose
entry now cites another `D<N>` is rewritten; a `--decide` cell and an unmarked entry are never touched. A task
whose rows are all closed computes its word on the pass that cuts it — `wont-do` when every row is `wont-do`,
`not-applicable` when every row is `not-applicable`, `done` for any other closed mix; a `postponed` row keeps it
`partial` — needs no dispatch
record, and `--next` never offers it. `--revoke D<N>` skips a row whose status still cites `D<N>` and names the
`<pageKey>#<id>` entry: remove it from `manifest.deliverableStatus` (or set it to `build`) and re-run `--tasks`,
which clears the cell.

**Decisions that close no deliverable (`manifest.decisionsWithoutDeliverable`).** A list of `D<N>`:
`["D2", "D4"]`. The plan does not print it: the plan's Adjustments state each decision once. A plan gap (`decisionsWithoutDeliverable INVALID`, exit 2, `--tasks` writes nothing) is raised for a
value that is not a list, an item not shaped `D<N>`, an item decisions.md does not hold (when no decisions.md is read,
under the same rule as `deliverableStatus`), and an item a `wont-do` status also cites. Before the first dispatch —
no task with an `agentNonce` or a sub-agent outcome (`built`, `not-built`, or `not-applicable` on a row the plan did
not mark `na`), and no `timings.json` record (one that does not parse counts as a dispatch) — `--tasks` (the cut, a re-sync, `--start`, `--next`) refuses (`unaccounted-decisions`, exit 2, nothing
written) while a `D<N>` in decisions.md is cited by no `deliverableStatus` entry, no task `decisions:` entry, no
item of this list, no plan question's `answer` and no directive row (`directive:D<N>:…`, which a `Kind: directive`
entry puts on every page in its scope). The refusal names each `D<N>` with its title, the entry shape for each
remedy and the open deliverable ids per page. `Adjustment N` keys are not checked. `--decide` and `--revoke` never
run the check. `--plan` runs the same check before the approval, with the plan's rows standing in for the tasks and
the cells of `<migration-folder>/build-tasks` counted when it exists: it prints `⛔ UNACCOUNTED DECISIONS` in the plan
and on stderr and exits 2. Once a task of that folder has been dispatched it does not run the check.

**Questions before approval (`manifest.planQuestions`, `plan-questions.mjs`).** The questions only the user can
answer that the build will need: `[{ id, kind, question, pages?, answer? }]`, `kind` one of `behaviour` ·
`outside-package` · `object-wide` · `data-on-open` · `access-rights` · `earlier-run`, `answer` the `D<N>` of the
user's own answer (`Kind: answer`, `Decided by: user`, `Quote:`). The engine adds `data-on-open:<pageKey>` for every
page that writes data when it opens, `dashboard-rights:<id>` for every moved dashboard whose
`signals.dashboards.items[].rights` limit who sees it, and `earlier-run:<folder>@<key>` for every migration folder
beside the run's own that already built or decided one of its dashboards (`earlier-runs.mjs`: a built page's resource
string equal to the caption — a one-word caption only under a dashboard or tab key — or a `decisions.md` entry about
dashboards naming its id or caption); the manifest answers each with `{ id, answer }`. The `<key>` hashes that
folder's evidence (the dashboards, decisions and pages), and the keys are part of the plan version: when the folder
decides or builds more, the old answer is named stale and the question is asked again. An orchestrator entry in `decisions.md` whose title or `Decision:` changes access rights is a
provenance problem (`directives.mjs`), so dropping rights is never the orchestrator's own choice. The plan lists them under `### Questions before approval`.
The plan-time detectors (`plan-detectors.mjs`) raise the questions the Classic source already shows, from the page facts
the mapper records (`changeSet.planSignals`: dashboards modules a page loads, multi-currency mixins, copy hooks, the
messages `onSaved` sends, the fields a page's own rules make required, the related lists edited inline) and from the behaviour cards: `card-dashboards:<pageKey>` plus `dashboard-rights:<id>` for each
dashboard a page shows inside itself (read into `manifest.cardDashboards`; a page that loads a dashboards module with no
record is a plan gap, and the plan lists them under `### Dashboards shown inside pages`), `numbering:<pageKey>`,
`no-trigger:<pageKey>`, `multi-currency:<pageKey>`, `copy-values:<pageKey>`, `opener-refresh:<pageKey>`,
`reused-page:<pageKey>` and `inline-required:<pageKey>`.
In `--plan` and `--tasks` an open question is a plan gap (`N plan question(s) OPEN`, exit 2, stderr
`⛔ PLAN QUESTIONS`), and so is an entry that cannot stand (`planQuestions INVALID`: a kind outside the four, no
question, an id twice, an answer that is not a `D<N>`, that decisions.md does not hold, or that is not the user's
own, a `data-on-open:` id for a page that writes nothing); other modes list them without a gap. The plan version
reads the questions without their answers (`withoutAnswers`), so recording an answer leaves the approved version
as it was, while adding, removing or rewording a question moves it.

**Questions after approval (`Plan question:`).** Every `Kind: answer` entry of decisions.md that follows the first
entry with a non-empty `Approved by:` is a question the build stopped on (`questionsAfterApproval` in
`directives.mjs`). Its `Plan question:` line is `missed` or `build-only — <what the build learned>`; any other
value, or `build-only` with no reason, is a provenance problem. The migration result lists them under
`## Questions after plan approval (N)` with `Missed plan questions: M of N` (an answer without the line counts as
missed) and returns `counts.missedPlanQuestions` — null when no approval is recorded.

**Two cards, when the body lives elsewhere.** Any row whose behaviour is defined outside the scope that owns it is
described twice — a `mixin:` member or the method wiring one in, a method assigned from another module
(`externalRef`), a `message:` whose counterpart is in another schema, an aggregated `module-dep`, an override
implemented in the base chain. The owning scope's card says how this surface uses it (`card`/`ac`); the body's own
card, typically in the shared core, says what it does (`bodyCard`/`bodyAc`). Both render, as
`<card> <ACs> · body <card> <ACs>` — the criteria that gate a behaviour usually live in the body card, so a plan
that names only the wiring card reads as described while the guards are missing. Where that omission is
mechanically provable — a `mixin:` row or an `externalRef` method read from a custom `define()` dependency, carrying a wiring card alone — it is a
plan gap: `behaviourIndex.wiringOnly`, a ⛔ banner, an entry in `planGaps` and a non-zero exit. An `externalRef`
that names no dependency (an expression the engine cannot name, `this.x`, `Terrasoft.emptyFn`, a local) names no module to take a body card from, so it is listed in
`behaviourIndex.wiringOnlyUnresolved` under a ⚠ banner instead, and does not block. A key that matches no row anywhere becomes a plan banner rather than a
silent drop. A key addressing the SECTION scope raises no banner: the section's methods and imperative members are
the list page's own rows, so the answer folds onto them and renders like any page-scope one.
This is why the reference belongs in the manifest and not in the plan's hand-written `Adjustments`
section: `--plan --out` rewrites the file, so an appended index is lost on every regenerate.

`--out <file>` writes the `--plan`/`--spec` output to a file so the agent presents the file verbatim instead
of hand-pasting stdout (its Overview/Main-scope values come from `manifest.planMeta`).

**Exit codes & gates.** Bad input (missing/invalid manifest, unreadable schema `file`) → exit **1**. A
`decisions.md` or `plan.md` that exists but cannot be read is bad input too, except in the final report
(`--verify --tasks`): there the report is still printed with a ⚠ line naming the file, keeps what the readable
record holds, writes no repair round, and the run exits **2**. Otherwise
the run computes four gates — `gate.blocked` (correctness: parse errors / unresolved parents / merge warnings /
skeletal seed), `structure.complete` (input completeness: unresolved detail / child-page schemas),
`coverage.complete` (member coverage: every schema member accounted for) and `listGate.blocked` (the LIST
deliverable alone: the SECTION's evidence is incomplete — its body would not parse, its `diff` did not statically
resolve, its fold raised a correctness warning, or its parents did not resolve; scoped to the list page so a
section-side gap never blocks the form page) — plus, in
`--plan` mode only, a fourth **plan-completeness** check: required `manifest.planMeta` still `<FILL: …>`
(`planMetaMissing`) or unresolved on-stand `signals` (`signalsMissing`). If any of these is bad the CLI prints a
`⛔` banner to stderr and exits **2** (the artifact is still written/printed, with the banner at the top, so you
see *what* to fix). Exit **0** = all applicable gates clear = an approvable plan. (`--spec`/default runs need no
`planMeta`, so the plan check applies only to `--plan`.)

`--verify --built` applies the same exit-**2** done-gate whenever a deliverable is MISSING/unverified (or `planGaps`
is non-empty). The stderr line names which of the two it is: `⛔ VERIFY INCOMPLETE — YOUR BUILD is incomplete` is
repairable on-stand (build the missing pieces, file the evidence, re-verify); `⛔ GATE BLOCKED` / `STRUCTURE
INCOMPLETE` / `COVERAGE INCOMPLETE` / `LIST GATE BLOCKED` describe the PLAN and fire in every mode — no build
round closes one.

**The migration result report (`--verify --from <folder> --tasks <dir>`, or `--built <f>` to replay; `report.mjs`).** With a task folder the
verify run prints ONE artifact computed from the task LEDGER and the BUILT PAGES, and its verdict is their
conjunction — `✅ COMPLETE` only when every task is closed and dispatched, no deliverable stands recorded
`not-built`, and every machine-checked row is present; otherwise `⛔ NOT COMPLETE — <every reason>`, exit 2 with a
`⛔ RUN NOT COMPLETE` stderr line. Written in the plan's vocabulary (*plan item*, pages by `--built.pages[k].schemaName`),
sections in the order a person acts on them: summary → **1** plan items recorded not built that need a decision
(quoting the agent's `Decision needed (row N):` line from `## Notes`) → **2** boundaries closed `not-applicable`,
split by whether the reason cites a recorded decision (`## D<N> — …` in `decisions.md`, `N. **…**` under the plan's
Adjustments) → **Object-wide changes** (omitted when none: the entity rules, RelatedPage add-on entries and Classic
edit cards the run left on an object, each entity rule read on an object that the plan does not list, and each
builder's `Object-wide (row N):` line, each with the decision that approved it; one without is a verdict reason) →
**3** machine rows still open (omitted when none) → **4** the task ledger with per-task Machine /
Evidence + judge / By hand counts (the reference-cache task is not a plan task and is not listed; dispatch is not
reported — it stays an engine gate) → **5** per-task details quoting `Check on stand (row N):` lines. The plan-vs-built
table is not emitted with `--tasks` at all — nothing reads it as a file; the report carries what it says. `renderVerify` publishes
`rows` (every row with `pageKey`, `kind` `machine|confirm|na`, `vkType`, `status`, `outcome`) for it. Without
`--tasks` the bare table is printed as before.
**Identity matching:** an expected field name `Col` is satisfied by an element named `Col`, `ColField`, or bound
to `$Col` / `$PDS_Col_<hash>` (one built field per expected name); an expected rule target is satisfied by a rule
whose `condition`/`actions` carry it as a whole token in any of those forms — `caption`/`name` are never tokenized.
**Machine rows that would otherwise be confirm-on-stand:** with `--built.pages[k].handlers` and `.viewModelConfig`
(verbatim from get-page) the engine resolves `handler` rows (the build agent's `Ported as (row N): <symbol>` line
from the task's `## Notes`, which holds only when the page reaches the symbol — a request a handler or element
sends, a function a handler calls, a `Module.function` called from a module in the entry's optional `deps`, as
`Module.function(…)` or through the name the entry's `args` give the module (`contractPage.function(…)`), or one
reached from such a call through the filed module sources (`built.modules`, page → module → module) · else a
CALL of the method name or of its folded caller, a definition alone never counts · a branch on the method's Classic
trigger attribute/control — else ☐ confirm on-stand, never ❌; a `Ported as` symbol the page does not reach is ⚠), `vmattr` rows (virtual attribute present), `layout` rows
(side profile / tab found by caption words — a `#ResourceString(K)#` caption resolved through `.resources` when
the entry carries them — or, failing any caption match, by holding exactly the fields the row names and no other
field, among containers whose type or name contains `Tab` that are a `crt.TabContainer` or a direct child of a
`crt.TabPanel`, or for a row with no field names by the one tab whose content matches it exactly, else ☐ confirm on-stand /
header, measured
inside the container; a container-less payload is judged page-wide and says so) and the `cardnative` row (template control element names, each of the kind that control is: a reload is an
action carrier, a tag control is a `crt.TagSelect`; ViewOptions, which the plan builds nothing for, is not in it).
The standard `Card action — Print` / `— Process` / `— RunProcess` rows close on a built element whose `clicked.request`
is `crt.PrintablesRequest` / `crt.RunBusinessProcessRequest`, never on any `crt.Button`. A `[module-dep]` row is
informational (`info`, ℹ noted). The ungated `List page →` identity row is dropped when the gated `List template →`
row exists.

**The member ledger (`coverage`).** Every member of every merged layer — each `diff` operation, `methods` entry,
`attributes` entry, `messages` entry, `mixins` entry, `define()` dependency and `details` entry — carries a
disposition: `mapped` (the ChangeSet has a Freedom artifact for it), `decision` (it is on a `⚠` worklist),
`resolved` (the agent recorded one in `manifest.memberDispositions`), `chrome` (pure decoration — a **menu separator**, and only
that: recorded and COUNTED, never a `⚠` and never a block; a tooltip, a control's label and the grid-settings
editor each carry content or children and raise a normal ⚠ instead),
`context` (inherited base-template content, excluded by design but COUNTED) — or `unaccounted`, which blocks.
Precedence runs `mapped` > `decision` > `chrome` > `context`: a real artifact or a recorded answer is the stronger
statement, and base-template decoration counts as `chrome` rather than `context`. Kinds with no members are reported as counted
zeros, so "the plan says nothing about messages" cannot mean "nobody looked". Methods additionally carry body
evidence read from the AST (framework calls made, attributes read/written, messages published/subscribed, line
span, passthrough-vs-real, assigned-from-another-module) — the parser still never EXECUTES a body.

## Runtime

- **Node.js 24 or newer** — the `engines.node` floor in `package.json`. The repository's `.nvmrc` holds the same major
  and every CI workflow's `setup-node` reads it (`node-version-file`); a run-infra golden fails when a workflow names
  its own Node or the floor and `.nvmrc` disagree, so CI and the declared floor move together. Nothing checks the
  Node version at runtime; an older Node is simply untested.
- **Review by 2028-04-30**, the end of life of Node 24: move `.nvmrc` and the floor to the LTS line current then.
- **Pinned inputs are checked weekly** (`.github/workflows/vendor-audit.yml`): the vendored parser against npm's latest
  release (`scripts/check-vendor-freshness.mjs`) and against known CVEs (`scripts/audit-vendored-acorn.mjs`), and the
  component index against the CDN registries (`scripts/build-registry-index.mjs --check`). Each fails only on a
  confirmed stale or vulnerable input; an unreachable registry is a NOT CHECKED warning.

## Files

- `engine.mjs` — `parseSchema()` (AST parse of a classic `define(...)` body — reads the returned object, never executes it) + `mergeHierarchy()` (replay the layer chain into one effective page + provenance). It re-exports the parser layer of `ast.mjs`, so its importers read the same names from either.
- `ast.mjs` — the parser layer, with no knowledge of Classic: the vendored acorn parser behind the integrity gate (loaded lazily, only after `verify-vendor.mjs` passes), `parseDefineModule` / `parseJsExpression`, the bounded AST walker (`walkAstBounded`, `MAX_WALK_NODES`, `MAX_WALK_DEPTH`) and the node helpers (`staticPropKey`, `isFunction`, `lineOf`, `childNodesOf`). It is the first module of the **shared page-quality set** below.
- `vendor/acorn.cjs` — vendored **acorn 8.19.0** (MIT, the CommonJS build `dist/acorn.js`), the JS parser `parseSchema` uses; keeps the engine self-contained (no `npm install`). It is the CJS build so a plain synchronous `require()` loads it after the integrity check on ANY supported Node (no `require(esm)` >= 22.12 floor). **Not in `package.json` by design** (zero runtime deps), so it is outside `npm audit` / Dependabot — see the pin below.
  - **Integrity pin** — because this bundle is the one executable component that processes *untrusted* stand schema-body, its provenance is pinned in `vendor/provenance.json` (upstream package + version + SHA-256 of the LF-normalized bytes, which equals the published npm artifact's hash). `verify-vendor.mjs` recomputes the hash and exits non-zero on any mismatch; CI (`.github/workflows/pr.yml` → *Vendor integrity*) runs it, and `verify-vendor-upstream.mjs` additionally compares against the npm registry's own `dist.integrity`.
- `mapping-table.mjs` — the **shared mapping table**: one row per recognised Classic thing, carrying its role, its tier (A automatic / B view built + behaviour stubbed / C typed decision), its Freedom `target`/`verify` types and its notes. It absorbs the four hand catalogs that would otherwise live in `mapper.mjs` (`FEATURE_CATALOG`, `WIDGET_BY_MODULE`/`WIDGET_BY_CONTAINER`, `PROFILE_CARD_BY_MODULE`, `CARD_ACTION_BY_ITEM`) — `mapper.mjs` reads them back through views over the table, so there is ONE place a component target lives.
- `mapping-registry.mjs` — registry validation of that table: every `componentType` exists, every `propMap` key is a real `input`, every `events` key a real `output`, **per platform version**. Also `resolveRunIndex` (which registry a RUN validates against: the stand's export via `manifest.componentRegistry`, a version pinned by `manifest.platformVersion`, or the vendored union).
- `registry/component-index.json` — the **generated** component index (227 components × 9 platform versions; version membership as a bitmask). Regenerate with `node scripts/build-registry-index.mjs --cdn` (or `--src <static-files checkout>` offline); `--check` reports when the CDN registries moved past it; a recorded version the CDN answers 404 for is either restored on the CDN or dropped on purpose with `--cdn --retire <version>`. It is data, never hand-edited, and excluded from Sonar for that reason.
- `mapper.mjs` — `mapToFreedom()` (effective page → Freedom ChangeSet + `needsDecision[]`).
- `designspec.mjs` — render the plan / design spec / checklist / verify table as Markdown.
- `conventions.mjs` — the project conventions (`manifest.projectConventions`): the `--plan` gate, the constants-module GUID resolution over `manifest.constantsModules`, the plan section and the block every task file carries. It re-exports the readers of `bundle.mjs`, so the migration modules import them from either.
- `bundle.mjs` — the readers of a Freedom page bundle (`bundle.json`, as `get-page` writes it) and of the client modules it imports, as pure functions over plain objects: the `deps` / `args` / `handlers` / `validators` / `converters` readers, `moduleShape`, the request / validator / converter name prefixes, `memberKey`, and the GUID index over parsed constants modules (`Module.Path` per record id, read without executing the module).
- `sourcetext.mjs` — the source-text helpers the module readers share: `reEsc`, `codeOnly` (the code with comments and literals blanked) and `calledIn`.
- `modulewalk.mjs` — which module functions a page's calls reach, page → module → module (`walkModuleCalls`, `moduleCallsIn`), read from the source text of the filed modules; advisory, never a proof that a function runs.
- **The shared page-quality set** — `quality.mjs`, `nearcopy.mjs`, `runtime-rules.mjs`, `clio-lint.mjs`, `diagnostics.mjs`, `ast.mjs`, `bundle.mjs`, `modulewalk.mjs`, `sourcetext.mjs` and `verify-vendor.mjs` import only each other and `node:` built-ins, so a consumer other than the migration imports them by relative path. `quality.mjs` takes a trailing options object on `lintPageQuality`, `lintModuleQuality` and `lintRunQuality`: `planCodes: false` skips the plan-code check; `lintPage` is the entry for a page whose bundle carries no code section. `toolkit/engines/_page-quality/tests/run.mjs` holds the import-closure check and the entry points a consumer calls.
- `clio-lint.mjs` — clio's page lint (`clio lint-page`, clio 8.1.0.167 or later; update with `dotnet tool update clio -g`) over each built page's own body (`built.pages.<key>.body`, filed by the read-back as `reads/pages/<Schema>.js`) and the client modules it imports, once per page per run. clio detects; this module decides what a finding means for the run: `CLIO_RULES` lists the rule ids clio owns, and the policy table makes a record id in the page's configuration (or one no constants module holds) a note, ids typed in sequence a note, a read-only binding a manual check after a Designer edit, and every other finding blocking. A rule id the table does not know is a noted `clio-rule-not-in-policy` finding on its own row, never dropped; a file clio could not parse is unreadable, not clean: clio exits 0 on a page body it cannot parse and reports `syntax-error`, so the `Page code` row and the code map say the code was not checked. A page whose body was not filed leaves clio's rows a hand check that names the file to copy; no clio on PATH, a clio without `lint-page` or a failed run holds them `⚠ verify` with the update command. The goldens feed recorded reports (`toolkit/engines/classic-to-freedom/tests/fixtures/clio-lint/`) through `setClioLintRunner`.
- `quality.mjs` — the `--verify` **Code quality** rows of each built page: clio's page-lint findings (`clio-lint.mjs`) beside the rules this toolkit keeps, which read the bundle's `handlers` / `validators` / `converters` and the run as a whole (vendored acorn, nothing evaluated): plan codes in comments, unused resource strings, an SDK member outside the documented surface (noted, `runtime-rules.mjs`), a helper copied from another page, and across the run's client modules a page with handlers and no module of its own, a handler copied between pages, a function or record id declared in two modules, an export nothing uses, a call a module export wraps written out again, and a function that does what a shared export does. Function length, helpers declared twice on a page and requests nobody sends close the `Page code` row (through `codemap.mjs`); the rest are Code quality rows. A handler that ends the chain gets a `handler-without-next` row of its own, named by its request, so a decision accepting it closes that handler only. The client modules a page imports (directly or through another module; `built.modules`, filed by the read-back as `reads/modules/<Module>.js`) count for every page that imports them; a module not filed holds the rows its code can break `⚠ verify`, and the project's declared helper and constants modules are not followed. The limits are clio's; a manifest that still sets `qualityThresholds` gets a plan note and nothing else.
- `csharp.mjs` — the lint of the C# source-code schemas the run created. Three rules are clio's C# schema lint (`clio lint-page --schema`, the rules `create-schema` and `update-schema` run on save), read through `clio-lint.mjs`: the project prefix on the schema and every namespace-level type (`csharp-schema-prefix`), no `System.Web` or other .NET Framework-only API (`csharp-netframework-api`) and no number kept unique in-process (`csharp-in-process-counter`). clio reports each as a warning; a finding blocks unless clio marks it `advisory` (a guard it cannot tie to a counter). `lint-page --schema` ships in the first clio release after 8.1.0.167: a clio without it holds those three rows `⚠ verify` with the update command. Two rules compare a schema with the run's other schemas and stay here, on a token pass (comments dropped, strings kept apart): no record id a constants class (a schema named `…Consts`/`…Constants`) or a constants module holds (`csharp-guid-literal`; other ids are noted), and no entity event listener on an object another filed schema listens on (`csharp-duplicate-listener`, blocking for a decision; a listener with nothing to compare is noted). The schemas come from the tasks' `Schema created:` lines (`createdSchemaNames`), their sources from `reads/schemas/<Schema>.cs` (`built.serverSchemas`, with the schemas a task named under `Schema compared:`); `--verify` shows them as the **Server code** rows of the page whose task created them, and a created schema with no source filed holds those rows `⚠ verify`.
- `runtime-rules.mjs` — `undocumented-sdk-member`, noted on the Code quality rows: an `sdk.*` member or a method of an SDK object — typed through `new sdk.<Class>()` and the local helpers that return one — outside `registry/platform-surface.json`, the one list of the documented surface (generated by `scripts/build-platform-surface.mjs` from the CDN `RequestRegistry.json` of every version, the clio-knowledge request and `@creatio-devkit/common` guides, the requests the skill's own references instruct and the package exports not yet in the guides; never hand-edited). Noted, never blocking, since its SDK part may lag the package. A `crt.*` request outside the documented requests is clio's `undocumented-platform-api`.
- `reads.mjs` — `--reads`: which stand reads the verify gate needs and the file each raw response goes into, derived from the checklist walk. Writes `reads/index.json`; composes nothing.
- `assemble.mjs` — `--verify --from`: opens the files `reads/index.json` names and composes the `--built` payload out of them, writing `built.json` beside the run. Reports what it could not read; never fills a gap in.
- `fsatomic.mjs` — `writeFileAtomic` (temp file + rename, retried while Windows reports the target busy: about 1.6 s for a ledger write, about 150 ms for the `reads.mjs` merge; a ledger file still refused throws `FileBusyError`, carrying the last rename error's own code), shared by `reads.mjs` and `tasks.mjs`.
- `tasks.mjs` — `--tasks`: the same checklist rows cut into one file per task plus a derived index, and the merge that keeps a caller's recorded `status` and notes across a re-slice. No rendering of its own beyond those two files. A task that writes a page carries a `## Task card` (its brief, the code-map step, the decisions in force from `decisions.md`).
- `codemap.mjs` — `node codemap.mjs <saved get-page response | built.json> [--page <key>]`: the page code map a page writer reads before it writes (handlers and their length, the helpers each defines, functions over the length limit and helpers declared twice — both measured by `quality.mjs` — and requests declared but never sent; exit 2 on findings). The same analysis closes the `Page code` row of `--verify`.
- `directives.mjs` — the provenance lines of a `decisions.md` entry (`Kind:`, `Decided by:`, `Quote:`, `Asked:`, `Scope:`, `Expectation:`, and on a user's answer `Closes:` / `Approves: entity-rule:<Entity>.<Attribute>` | `mixed-navigation:<Entity>` — the object-wide changes the user approved; `--verify` flags any other rule on the object): the user's directives the plan turns into a filed + judged `<pageKey>#directive:D<N>` pair on each page in scope, and the provenance problems that make a plan incomplete (`decisions.md provenance INVALID`, exit 2, `--tasks` writes nothing). Read from the same `decisions.md` as the decision titles.
- `migrate.mjs` — CLI driver.
- `diagnostics.mjs` — `node diagnostics.mjs --environment <name> [--json]`: the `### Run diagnostics` block SKILL.md step 1.2a prints before any discovery — skill version (`plugin.json`, plus branch/commit: from git when the install is a checkout, else from the Claude Code registry — `installed_plugins.json` for the commit, the marketplace's `source.ref` for the branch), clio version (`clio info`), stand URL/Creatio version/product/DB/framework (`clio get-info`, 20 s limit). Every unreadable value is `unknown (<reason>)`; it always exits 0 and never prints the session's user or account. `--json` prints the same values as one object — `manifest.runDiagnostics`, which `--plan` renders as the plan's own `### Run diagnostics` block and leaves out of the plan version.

## Tests & internals

Golden runners, fixtures and the detailed engine-internals notes live **outside** the shipped skill, in
`toolkit/engines/classic-to-freedom/tests/` of the source repository (see its `README.md` and `engine-internals.md`), so this folder ships
runtime-only.
