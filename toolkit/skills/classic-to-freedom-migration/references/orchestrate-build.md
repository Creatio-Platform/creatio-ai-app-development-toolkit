# Orchestrating the build — step 7 in full, and step 8's driver side

Read this ONCE, when the user has approved the plan (SKILL.md step 7). It is the orchestrator's side
of the build: how the plan is sliced, the contract you walk the task folder under, which briefs each
sub-agent is handed, the read-back and the judge, repair, and what the step-8 gate and its verdicts
mean. No sub-agent is handed this file — each gets the briefs its task kind names in 7.3.

<!-- read-discipline:start -->
**Read discipline — everything a command prints stays in your conversation for the rest of the task.**

- **Big output goes to a file, and only the lines you need come back.** A command whose output could
  run past ~200 lines or ~8 KB writes it to a file (a `>` redirect, a tool's `--output-file`); then
  `grep -n '<anchor>' <file>` finds the lines and `sed -n '<from>,<to>p' <file>` (or your file
  reader's offset and line limit) prints that window alone.
- **Paging through a whole file in chunks is a full read.** Five 200-line windows over a 1,000-line
  file cost what one whole read costs. Locate the section first, then read only it.
- **Query JSON, never print it whole.**
  `node -e "const j=require('./evidence.json'); console.log(JSON.stringify(j['<id>'], null, 1))"`
  prints the one record you need; `cat evidence.json` prints every record in the file.
- **Do not re-read what your conversation already holds.** A file you read earlier in this task is
  still there; read it again only when something has written to it since.
- **A good targeted read:** `grep -n '^#' plan.md` lists the headings with their line numbers, then
  `sed -n '120,178p' plan.md` prints your page's section and nothing else.
- **When a whole read is right:** your own task file, a brief you were handed, and a file your
  instructions tell you to read whole — read those in full, once.
- **A reference is not a brief — look it up by heading.** `classic-to-freedom-mapping.md`, the
  `creatio-ui-guidelines` references and the clio guidance articles (from `refs/` or `get-guidance`)
  are pointed at, not handed: `grep -n '^#'` lists their headings, then read each section that
  applies to your task. A file read with no offset or limit is a whole read, whichever tool reads it.
<!-- read-discipline:end -->

**Your own whole reads, each once:** `plan.md` at approval (7.1 records its version), `decisions.md`,
and the `--- progress ---` block the engine prints — you paste that block, you do not re-read it.
Everything else you open during the build is a targeted read. A resumed session's whole reads are
`resume.md` and this file instead, and nothing else — see *Resuming* below.

## Resuming — continue the build from `resume.md`

Once the plan is sliced, 7.1b asks the user where the build runs, because every build turn pays for
the whole conversation before it, and a driver that also carried discovery and planning pays for
them on every build turn. You enter this section from a new session — the user hands you a
migration folder that holds `resume.md` (the prompt 7.1b printed names it) — or from this same
session after `/compact` (the 7.1b line names `resume.md`). Either way:

1. **Skip steps 0-6.** Do not re-read `discovery.md`, `plan.md`, the manifest or the stand material
   behind them, and do not re-run `--plan`: the plan is approved and sliced, and the approval entry
   in `decisions.md` names the plan version `resume.md` records.
2. **Read `resume.md` whole, once, then this file** — the two are your only whole reads; `decisions.md`
   and `worklog.md` are targeted reads from here on, by heading, when a task needs an entry. Take
   the manifest path (the copy `resume-manifest.json` beside it), the task folder, the environment
   and the `Route:` from `resume.md`; the route
   stands for the rest of the run (7.0 — never switch mid-run; if this session's host withholds
   what the route needs, the 7.0 ROUTE GATE question is how you ask).
3. **Continue the 7.2 loop with the `--next` command `resume.md` ends on** —
   `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --next` — and carry
   on exactly as 7.2-7.5 and step 8 say. The engine answers from the folder; `resume.md` is not
   updated as you go, so trust `--next`, not the snapshot in it. The record files
   (`evidence.json`, `judge.json`, `recorded.json`) are already in the migration folder and every
   `--next` / `--start` keeps them current, so the builders you dispatch file their evidence into
   them during the build.
4. **Something you need is not in the folder?** A fact the build needs that lived only in the
   earlier conversation is a gap in `decisions.md` / `worklog.md`: ask the user and record the answer
   there. Do not widen what you read to find it.

## Step 7 — slice the plan, then orchestrate one task at a time

**Why it is not built in this context.** The build is hundreds of steps — the `⚠ Confirm` worklist,
a page tree built leaf-first, the `creatio-ui-guidelines` gate twice per page, the re-bind, every
ported handler — and held in one context it had one machine check, at the very end. A session that
hit a usage limit lost the progress, and "done" was prose written by the same agent that did the
work. Sliced, a lost session costs one task.

**7.0 The dispatch route — resolve it in ONE turn, before the first `--start`.** Every rule below
says "sub-agent"; this names what dispatches one on each host. Pick by what the host actually
allows, write it into `worklog.md` as a `Route:` line before the first dispatch (`Route: agent` ·
`codex` · `copilot` · `inline`), and name it again in the step-8 handoff — the `--verify` table does
not carry it.

1. **Claude Code — the `Agent` tool.** One call per task; its prompt carries the task's `--start`
   token and the 7.3 hand-off.
2. **Codex — its own sub-agent.** Ask Codex to spawn ONE agent for the task — the built-in `default`
   agent, or a custom one from `~/.codex/agents/*.toml` / `.codex/agents/` — with the same prompt. A
   skill instruction is one of the triggers Codex spawns on, so this step is the request.
3. **GitHub Copilot CLI — a sub-agent with its own context.** The built-in `general-purpose` agent,
   or a custom one from `~/.copilot/agents/` / `.github/agents/` (`*.agent.md`), with the same
   prompt. A custom agent does not read the repository's instructions unless its front matter sets
   `include-custom-instructions: true`, so hand it the 7.3 paths either way.
4. **Inline — this session builds the tasks itself.** Reachable ONLY through the route gate below,
   never a choice you make silently.

> **ROUTE GATE.** A Claude Code session can carry a host instruction ("do not call the Agent tool
> unless the user requested it") that sits ABOVE this file, and no sentence here can grant a
> permission it withholds. When it forbids `Agent`, do not dispatch against it and do not start
> building. Issue exactly ONE `AskUserQuestion` — *"The Agent tool is blocked by this session's
> settings. Grant `Agent` for this build (each task in its own fresh context), or build in this
> session (inline: every task in this one context — it costs this session's context and drops rule
> 2's independent-context guarantee)?"* — and stop until it is answered. A grant in chat is an
> explicit user request and satisfies the host rule. **Never mention the option in passing and keep
> going** — an aside is not a question.
> **The inline route covers the WHOLE run** — choose it before the first `--start`, never switch
> mid-run. Everything else in 7.1–7.6 holds unchanged: `--next` picks the task, `--start` opens each
> one and prints its token, the task file is the record, and the dispatch gate still fails a task
> closed without the token issued for it. The one difference: no sub-agent receives the token, so
> YOU copy it into that task's `agentNonce:` when you close it — the explicit exception to rules 2
> and 3 and to "never write it into the file yourself", valid only under `Route: inline`.
> Close one task, re-run `--tasks`, then `--start` the next; never hold two tasks open. The same
> holds for the non-building contexts of 7.4 (the read-back and the judge): they run here too, and
> the step-8 report says so.

**7.0b The browser question — ask it ONCE, before the first task that writes a page.** Every page a builder saves
owes a post-save check in a running browser (`./references/build-task-execution.md`), and a builder
cannot reach the user. clio `page-smoke` runs that check headless once the user has answered its
browser question on this machine, and it remembers the answer, so every later call, a builder's
included, runs without asking. So the question is yours, asked before the first `--start` of a task that
writes a page (the scaffolding, the reference cache and the child-page wiring start without it, since they owe no
post-save check):

1. Call `page-smoke` once on a Freedom form page that already exists on the target environment
   (`environment-name`, `page`, and `record-id` of one existing record of its object; read-only, no
   `click`). Never leave out `record-id`: without it `page-smoke` opens the page in ADD mode, and a page
   that assigns a number or a counter when it opens consumes one on the stand. Prefer a page the plan's
   **Pages that write data when opened** section does not list.
2. A reply with `code: browser-consent-required` (or `browser-not-found`) carries the question: put `browserConsent.question`
   to the user verbatim, with its `browserConsent.choices`, and add one sentence of your own: a
   "no" (`browser=none`) is remembered for the whole machine and turns `page-smoke` off for every
   later run until the user changes it: a later call that passes `browser=existing` or
   `browser=download` replaces it, and deleting `page-smoke-browser` from clio's settings brings the
   question back. Never answer it for them.
3. Call `page-smoke` again with the choice they picked (`browser`, and `browser-path` for
   `existing`). A reply with `success` means every builder's check will run.
4. Write the outcome into `worklog.md` as ONE line, the user's words quoted and the evidence
   beside them — the engine reads only this line, so the line says what backs it:
   - `Browser: page-smoke (user: "<their words>"; page-smoke: success)` — the call of step 3
     answered `success`;
   - `Browser: surface (user: "<their words>"; surface: <what answered>)` — the user wants the check
     driven in an agent browser surface instead (the Chrome extension; the in-app pane asks for
     approval on every action, which a builder cannot give). Establish the surface first: its tools
     must answer (the extension lists a connected browser). When none does, tell the user and ask
     again; never record `surface` on the wish alone;
   - `Browser: none (user: "<their words>")` — the user declined. The run still builds, and every
     page ends unexercised: the result report says so (step 8).

   A reply that already succeeds on the first call (the answer is remembered from an earlier run)
   is recorded as `Browser: page-smoke (remembered on this machine)`.

   A first reply with `code: browser-declined` means a "no" from an earlier run is stored on this
   machine. Tell the user that, and ask whether it stands for this run; never carry it into this run
   unannounced. If it stands, record `Browser: none (user: "<their words>"; stored on this machine)`.
   If they want the check, call `page-smoke` with `browser=existing` and no `browser-path`: an answer
   passed on the call skips the stored one, and the reply is `code: browser-not-found` with the
   `browserConsent` question, which nothing has been remembered for yet. Go on at step 2 with it.

   When the question cannot be put this way — the reply carries no `browserConsent` (a clio without
   it), it fails for another reason, or the environment has no Freedom form page to probe yet — tell
   the user what could not be established and ask them to choose `surface` or `none` themselves.
   Record their words as the line; never write `none` for them.

**7.0c Pages that write data when opened — ask with the browser question, before the first page task.** When the
plan has a **Pages that write data when opened** section, every browser check of the run opens those pages only
in EDIT mode on an existing record, and each task file of such a page says so. Opening one in add mode (or, for a
page listed as writing *every time it opens*, at all) consumes stand data — the benchmark Contracts page takes the
next `MbContractLastNumber` each time. The plan asked this already: each such page is a `data-on-open:<page key>`
row under **Questions before approval**, answered before the approval. Carry each page the user agreed to into
`worklog.md` from that answer; ask here, in the same message as the browser question, only about a page the plan
did not list. Record each page the user agrees to as ONE line in `worklog.md`, starting with the page KEY the
plan's list prints in backticks:

- `Add-mode check: <page key> (user: "<their words>")`.

The engine reads these lines on every sync and writes the consent into the task file of that page, so the builder
reads it in its own file; a line whose first word is not a page key of the list is not consent, and the result
report says so. When the section carries a **Build rule — a number taken on open**, ask in the same message whether
the user keeps that Classic counter in the browser; the rule (the number taken on save, on the server) holds unless
they say yes, recorded the same way as `Client counter kept: <page key> (user: "<their words>")`. No line means no consent: the builders keep to edit mode. An add-mode check you run yourself follows the builder's
rule: read each value the plan names for that page before it, and after it write
`Stand data changed: <what> <before> → <after> (<page>)` into `worklog.md`. Any other data a check of yours
changed — a `page-smoke` `click` that saved, its `click.created` records — is a `Stand data changed:` line too. The
builders write theirs as the `Stand data changed (row N):` marker of their notes. The
migration result report lists every such line, from `worklog.md` and from the task notes, under
**Stand data this run changed**.

A change to the stand or its configuration that you make yourself — a package install or update, a compile, a
restart, a schema import, a section-registration row (`SysModule`, `SysModuleEntity`, `SysModuleInWorkplace`), a
data binding, a schema or add-on written outside the plan's pages — is a
`Stand change: <kind>: <what> — D<N>` line in `worklog.md` (`no decision` when no answer covers it; the kinds are
`package`, `compile`, `restart`, `import`, `schema`, `section`, `binding`, `add-on`, and a `schema`, `section` or
`binding` line names `(new|existing, <package>)` right after its name); the builders write theirs as the
`Stand change (row N):` marker of their notes. The result lists every one under **Stand and configuration changes**,
and a `schema`, `section` or `binding` line not marked `(new, …)` right after its name is read as existing: unless its
closing `D<N>` is the user's own answer approving that write, one address per member it writes —
`` - Approves: `write:<kind>:<Name>@<Package>:<operation>:<Member>` `` (`write:schema:UsrJsConstants@UsrWork:add:OrderStatus.Signed`,
the operation `add`, `change`, `replace` or `remove`, which the line's change opens with, and the members it names after
it: `added OrderStatus.Signed`); an answer about something else, the same name in another package, another operation,
another member, or a refusal, approves nothing — it is a blocking verdict reason. A line about something the run
itself created — a `(new, <package>)` line of the same kind, name and package in the same or an earlier task or in
`worklog.md`, or one of the plan's built pages — is the run's own work: the result names where it was created and holds
no decision against it. A builder's note that drops a
Classic feature blocks the same way unless the `D<N>` it cites is the user's own answer carrying
`- Approves: omit:<feature>`, the feature written as the note names it (`omit:print button` for "The Classic print
button was dropped. See D30."); the entry's title, its question or other words of the answer approve no drop. A note
that only restates rows already closed `wont-do`, `postponed` or `not-applicable` in its task's own row table ("52 rows
built; row 8 stays won't-do (D44)") drops nothing, also when another sentence of it names built rows; one that drops a
built row ("row 8 stays won't-do; row 12 too"), or names a row with no outcome yet, blocks, and the result names that row. A note that Freedom has no equivalent needs a `Checked (row N)` line; when its task is closed, a later task
writes `Checked (row N of <task id>): …` with the closed task's row number and id, and names both again where it repeats the claim. The result also lists every read-only
binding a Freedom Designer edit would replace (*Manual checks after a Designer edit*) and gives a recipe for every
process step the run did not re-point (*Process steps to re-point by hand*).

The engine reads the LAST `Browser:` line: until it names one of `page-smoke` · `surface` · `none`,
`--next` withholds and `--start` refuses every task that writes a page, and `--handoff` refuses the
folder. A folder whose page work has already begun (a page task in progress or built) is not held:
the question belonged before its first page task, so ask it before the next one anyway; while that folder has no
`Browser:` line, `--next` and `resume.md` say the answer is still owed. **One answer about one check
is not this answer.** A user who says "I'll check this one myself" about one page has answered for
that page; never write it as `Browser: none`, and never tell builders "do not run browser checks",
unless the user confirms it holds for the whole run. A later change of mind is a new line.

**7.1 Record the approval, then slice the plan.**

**Before you cut — on a RECONCILE, choose the reconcile mode.** When the plan is an existing-Freedom
reconcile (`planMeta.freedomExists`), the developer picks the build-time reconcile mode NOW, at the
start of implementation — NOT at plan time (`--plan`/`--spec` are identical either way): **`overlay`**
(add the client's customization delta onto the existing Freedom layout, keeping base positions and
extras) or **`classic-layout`** (re-lay the page so its fields and details sit exactly where they were
in Classic — move base fields to their Classic positions, remove only loose base field controls not in
the plan from the regions the plan manages, keep Freedom-only value-add and the standard components Feed
/ Attachments / Connected to / Timeline). In BOTH modes the standard Freedom components are kept as-is
and their Classic counterparts are not migrated. **In BOTH modes native Freedom TABS and their content
(Products, Opportunity Insights, History, …) are KEPT** — `classic-layout` never auto-removes a tab;
because a Freedom tab can be a reimagined analog of a Classic tab (names differ), the build agent
enumerates every native tab from `get-page` and confirms keep/remove with the user, removing any only
via `--decide`. Ask the developer if they have not said; recommend `overlay` unless they want the page
to look as it did in Classic. Record the choice in `decisions.md`, then pass it on the FIRST `--tasks`
cut with `--reconcile-mode overlay|classic-layout`. The engine freezes it in the folder, reads it back
on every re-slice (you need not re-pass it), and stamps `reconcileMode:` on every task so the build
sub-agents apply it. The flag is rejected on `--plan`/`--spec` and on a rebuild (nothing to reconcile
onto). Per-mode placement procedure: `./references/existing-freedom-reconcile.md`.

1. Record the approval in `decisions.md`, naming the **plan version** string `plan.md` prints
   (`**Plan version:**`). Build only against the plan that entry names. The engine enforces it: an
   approval is a decisions.md entry holding both `Plan version: <the version>` and a non-empty
   `Approved by:` field, and without one for the version the manifest renders now, `--tasks`
   (with or without `--split`), `--tasks --start` and `--tasks --route` write nothing and **exit
   `2`** — the refusal names the version it expected and any earlier version `decisions.md`
   approves. A plan that changed after its approval is re-presented and re-approved; never record an
   approval the user did not give to get past the refusal.
2. **Decide where the seams go, ONCE.** Write `split.json` — the plan cut into work items, each
   claiming the plan rows it absorbs. This is a judgement and it is yours: put work that must be
   done together in one item (a related list and the handler that filters it; a folded handler chain
   and its helpers; the containers before what goes in them; a page's `[attribute-virtual] X` row in
   the same item as, or an item before, every handler that sets X — a handler writing an attribute
   that does not exist yet is inert; each page's FILED `Quality gates` rows — they come first, one
   for the design pass plus one per user directive on the page, so `@Quality gates[1+N]` claims them
   for N directives — in the LAST item that writes that page, and the judged rows in the read-only
   review), mark an item `"stopGate": true` when
   it could legitimately halt the run rather than finish (it is carried into the task's front matter
   and shown as `⏸ stop-gate` in `index.md`, so the orchestrator sees it before dispatching), and
   give an item `"writesTo": ""` when it only reads. Each item's `id` is a slug the engine turns
   into a filename — lower-case letters, digits and dashes, at most 49 characters — so a descriptive
   sentence as an id is refused along with the whole file. Then:
   `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --split split.json` (add
   `--reconcile-mode overlay|classic-layout` here on a reconcile — see the mode gate above)
   The engine REFUSES a split that claims a row twice, names a row the plan does not have, places a
   virtual attribute in a later item than a handler recorded as setting it, puts a page's filed
   `Quality gates` row anywhere but that page's last writer, places `Child page wiring` rows before
   an item writing a page they bind or the page holding the lists, or leaves a plan row in NO item; it writes nothing at all in that case and **exits `2`** — the same code
   every mode that reads the cut answers with, so `--tasks`, `--tasks --next` and `--tasks --route`
   cannot disagree about whether one folder state is approvable. An unclaimed row is work nobody is
   scheduled to do: the refusal names those rows and their pages, with the count still owed, and
   picks no owner for them, because which item a row belongs to is the judgement this file records —
   place them and re-run. Note that a row the plan carries twice — `Quality gates` emits one per
   page — needs naming twice, once per item that means it. Once the split resolves, the file is
   copied into the folder and every later run reads that copy, so a re-slice is a reconciliation and
   not a second opinion. Skip `--split` entirely and the engine cuts by its own row budget — fine
   for a plan small enough that the seams do not matter, and measured putting a related list and its
   filter in different tasks on one that was not.
3. `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks` (re-run after every
   status change) A plan that GAINS a row mid-build stops the folder: the frozen split no longer
   covers it, so `--next`, `--start`, this re-slice and the repair rounds all refuse until the new
   rows are placed in `split.json`. Nothing is written and no file is touched — every recorded
   status and `## Notes` survives — so the way forward is to place the rows (or delete `split.json`
   and fall back to the engine's own cut), not to rebuild.
4. A **plan-level gap writes nothing** and exits 2 — `gate` / `structure` / `coverage`. None of the
   three is buildable-out-of, so do not slice around it: fix the manifest or the stand, re-run
   `--plan`, re-approve if the plan changed, and slice then.
5. Present `build-tasks/index.md`. It is DERIVED — regenerated from the task files on every re-slice
   — so never hand-author a task list, a status table or a progress summary of your own beside it.
   It is what a **human** reads; it is **not** where you pick the next task from — that is `--next`,
   in rule 1 below.

**A task is one ARTIFACT, not one checklist group.** Every group that writes a page's `viewConfig` —
its layout, its coverage, its card actions, its rules, its handlers — writes the same thing, so the
folder buckets them into ONE `Page build` task per page rather than five tasks racing over one page
body. Each task publishes `writesTo:` (the artifact it writes, empty for a read-only task) and
`dependsOn:` (the tasks that must close first). A page big enough to outgrow one sitting is cut into
several `Page build` tasks that are chained to each other, so they are still never two writers at
once. The run's first task is the `Reference cache`, and the second is `Scaffolding`.

**A run small enough gets ONE build task and ONE review.** Below `TASK_BUDGET.run` the folder holds
exactly two files: everything that writes the stand (app, package, section, every page) as a single
`Whole migration` task, and the quality gates as a single read-only review that waits on it. There
is no `Reference cache` in such a run — it exists to stop several fresh contexts re-fetching the
same guidance, and here there is only one builder. A 31-row section came out as six tasks and five
sub-agents before this, one of them caching material nobody else read.

**7.1b The BUILD SESSION GATE — ask where the build runs.** Once the plan is approved and sliced,
and the run is **over `TASK_BUDGET.run`** (it has more than one task besides its review, not just
the `Whole migration` build), every build turn in this session would pay again for everything above
it (discovery, the plan, its approval) — so the user decides where the build runs. With the `Route:`
line written (7.0), run
`node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --handoff`
It writes `<migration-folder>/resume.md` — manifest path, folder, environment, the approved plan
version, the route, the progress block, the next task and one resume prompt — every value computed
from the folder, so **never write `resume.md` yourself** — and it copies the manifest beside it as
`resume-manifest.json`, which `resume.md` names, so a resumed session never needs your temporary
input folder. It refuses (exit **2**, nothing written), in stages, naming every cause of a stage at
once: a plan with gaps; a manifest path that does not exist, or a manifest on stdin; then together a
folder not sliced, no entry in `decisions.md` holding both `Plan version:` with exactly the
current version and a non-empty `Approved by:`, and no `worklog.md` `Route:` naming one of the 7.0
routes; then a `D<N>` in `decisions.md` nothing cites; then a `--next` answer of `ledger` or
`stuck`. Fix what it names and run it again.

Then issue exactly ONE `AskUserQuestion` that names the task count — *"The build has <N> tasks.
Where should it run?"* — with these options in plain words, each saying what the user does and what
it costs, and stop until it is answered:

1. **New session (Recommended)** — open a new chat and paste the one prompt `--handoff` printed;
   every build step then starts small instead of carrying discovery and planning (several times
   fewer tokens per build step on a long run).
2. **Continue here** — nothing to do; the build starts now in this session, but every build step
   carries the whole planning conversation.
3. **Compress here** — type `/compact`, then the one message you are given; same window,
   a smaller saving than a new session.

Offer option 3 only on a host that has `/compact` (Claude Code, Codex CLI); elsewhere
ask with options 1 and 2. **Never mention the choice in passing and keep going** — an aside is not a
question. A run within `TASK_BUDGET.run` is not asked: the `Whole migration` task and its review
continue in this session.

**Per answer — first record it, then act on it.** Write the answer into `worklog.md` as
`Build session: new | here | compact` (the one chosen) BEFORE anything below: a new or a compacted
session learns the choice only from that line.

- **New session** — give the user the resume prompt `--handoff` printed, to paste into a new chat,
  and **STOP**: no `--start` and no dispatch in this session.
- **Continue here** — continue the 7.2 loop in this session with `--next`; `resume.md` stays behind
  as a recovery point should this session be lost.
- **Compress here** — give the user two steps and end the turn: type `/compact` (where it takes a
  note, as in Claude Code: `/compact Keep only: migration folder <migration-folder>.`), then send
  `Continue the build from <migration-folder>/resume.md.` That second message is what brings the
  build back, whatever the summary kept; after it, continue as *Resuming* says.

Ask once per run: when a step-8 `--verify --tasks` opens repair tasks, that round follows the
recorded line without asking again. The user
may change it at any time by saying so — update the line first.

**7.2 The orchestrator contract.** Six rules; everything else in this step serves them.

1. **ASK THE ENGINE WHICH TASK TO START — do not pick one from `index.md`:**
   `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --next` It answers
   with **every task that is startable right now**, in queue order, each with the exact `--start`
   command that dispatches it — and it withholds every task that is not, naming what holds it. The
   answer is computed by the same predicate `--start` enforces, so a task it names is one that gate
   accepts and a task it withholds is one that gate refuses for the same reason. Nothing in it has
   to be parsed positionally.

   **Why not the index.** `index.md` is a DERIVED report: it is regenerated from the task files on
   every run, it carries no fact of its own, and its shape has already changed under callers who
   were reading it by column. Scheduling off it means re-deriving, in prose or in shell, a decision
   the engine already makes — and the two then disagree quietly. Ask; do not re-derive.

   **Its five answers, and what each one asks of you.** *N startable* → dispatch them (they are a
   set: no two write the same artifact, so they may run at once). *Nothing startable yet, work in
   flight* → wait for the running task(s), then ask again; this exits **0** and is not a failure
   (the ask refreshes the folder itself, so a separate `--tasks` run adds nothing). *Finished* →
   every task has settled; go to step 8. *Run halted* (exit **2**) → nothing is startable AND
   nothing is running: a task is `blocked` or carries a status nobody recognises, or waits on an
   open decision, and no re-run changes that — read its `## Notes` and decide, or `--decide` the
   source row it names (`--decide D<N> --build` if the answer is to build it). *Dispatch ledger broken*
   (exit **2**) → repair the ledger first; `--start` refuses every id until you do. A task withheld
   with **every open row waiting on a decision** names the source task and row that raised it:
   answer that decision with `--decide D<N> --wont-do|--postponed --row <task>:<n>` and the task is
   released. When the answer is to build the row, run `--decide D<N> --build --row <task>:<n>`: the
   engine clears the row, records the decision and puts its task back to `todo`; never edit the task
   file. `--decide D<N> --build` re-opens only a `not-built — needs-decision` row and names every
   other row it skipped. Do not dispatch the held task first.

   **A question the build stops on is counted.** The plan asked the questions discovery could list
   (`### Questions before approval`); every question you put to the user after the approval is one it
   did not. Record its answer with a `Plan question:` line (`missed` or `build-only — <what the build
   learned>`, `./migration-documentation.md` → *Directives and answers*); the migration result counts them
   under **Questions after plan approval**.

   **Build questions go out together, and only their rows wait.** A builder never stops its task on a
   question: it leaves that row `not-built — needs-decision` with its `Decision needed (row N)` line and
   builds the rest. Collect every open `Decision needed` line of the tasks that have returned and send
   them in ONE message — `AskUserQuestion` with up to 4 questions, or one numbered plain-text list —
   each naming its task and row; never one question per turn. While the answers are out, keep
   dispatching every task the queue offers: the engine holds back only a task whose every open row waits
   on a decision, so the rest of the build goes on. End the turn to wait only when nothing else can
   run, and say which rows wait on which question. Each answer goes back with `--decide D<N> … --row
   <task>:<n>`.

   **The queue order it answers in is leaf-first, and that is a build requirement, not a
   preference:** a related list's Add/Edit opens the child's own form, so the child page exists
   before the parent list that opens it, and the list page comes after the form page it is gated
   off. Three deliberate exceptions lead the queue: the `Reference cache` runs FIRST (one read-only
   sub-agent fetches the clio guidance articles and the design spec, and every other task depends on
   it — it does NOT cache tool contracts or component docs; each build task reads its own from the
   stand), then `Scaffolding` — the app, package, section and page shells that every other task
   needs to exist. When `Scaffolding` ran `create-app`, record the package it made in the manifest as
   `"createdApp": { "primaryPackage": "<the package name create-app returned>" }`: `--verify`
   compares every built page and RelatedPage add-on against that name, and the key stays out of the
   plan version, so recording it needs no re-approval. Within each page its `⚠ Confirm worklist` rows come first inside that page's own
   task, so a page is never built against an unanswered question. (A question that could change
   WHICH pages exist blocks the plan at the structure gate instead, so it never reaches a task.)

   **The record files exist from the first slice on.** Every `--tasks`, `--next`, `--start` and
   `--handoff` keeps `evidence.json`, `judge.json` and `recorded.json` in the migration folder current: each id
   the plan publishes is a key, an id the plan gains is added, and a value already filed is never
   changed or dropped. A file that does not parse is reported on stdout and left as it is — repair
   its JSON by hand, keeping every value, then re-run. So a builder files its evidence record during
   its own task — the page's LAST build task files the `<pageKey>#quality-gates` record — and the
   review judges it; `--reads` at 7.4 writes the read plan and merges the record files the same
   way, never overwriting a filed value.

   **Mark it started BEFORE you dispatch — EVERY task, the review included:**
   `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --start <task-id>`
   That sets the task `in-progress`, opens its clock in `timings.json` and regenerates `index.md` —
   so the index moves when the work BEGINS, not only when an agent finishes. The clock is in
   `timings.json`, never in the task file, which is the caller's to edit.

   **This is a GATE, not a warning.** A task recorded `done` that was never started this way FAILS
   the run: the next `--start` refuses and opens no clock, a plain `--tasks` exits 2, and so does
   `--verify --tasks`. The message names every such file and the `--start` that re-opens it. Re-open
   each one (clear its `Outcome` cells, then `status: todo`), start it, and hand it to its own
   sub-agent — the whole set, because `--start` refuses while any of it stands. `not-applicable` is
   the one closure that needs no sub-agent, and the REASON under `## Notes` is what earns it that:
   one with nothing written there fails too. It is the PLAN's own boundary, never yours to declare —
   a scope decision ("we will not build this", "not this phase") is the developer's, and it reaches
   the folder only through `migrate.mjs --tasks <dir> --decide D<N> --wont-do|--postponed`, which
   refuses unless `D<N>` already resolves as a heading in `decisions.md`. Never hand-edit a task
   file to close it. A task whose every row is decided settles on its own and `--next` never offers
   it. `--decide` writes only the rows it is given.

   **A planning decision is recorded only as a deliverable status.** A deliverable the user drops
   while approving the plan gets one `manifest.deliverableStatus` entry — `"<pageKey>#<id>": {
   "status": "wont-do", "decision": "D<N>" }`, the id as the plan's `### Won't do` list and
   `engine/README.md` spell it — and its own `D<N>` in `decisions.md`. It is never an `Adjustments`
   item, a chat answer, or part of a blanket "Plan approved". Re-run `--plan --out` into the migration
   folder: the plan prints **Won't do** on the deliverable's line (or in the end list), and the cut
   writes the row closed before any task is dispatched. The engine also closes what it proves has
   nothing to build (a Print / Run-process button with nothing behind it on the stand, standard
   actions on a child page, a child that keeps its Classic card or has no edit page, the rows a
   `pages-only-no-menu` run does not build). A plan is refused while a status names no deliverable,
   cites a `D<N>` decisions.md does not hold, or drops a deliverable whose behaviour card, confirm
   item or fold chain other deliverables share without a status of their own: give each its own
   (`wont-do`, or `"status": "build"`); nothing is closed on their behalf. A decision taken DURING
   the build still goes through `--decide`. An answer to a `feature-component-unavailable` item
   (a Classic block the engine does not build without registry evidence, e.g. "Connected to") decides
   a deliverable too: record it on `<pageKey>#feature:<Feature>` (or the confirm item's id) — `wont-do`
   + `D<N>` closes it on its Layout row, `build` + `D<N>` builds it as if the registry carried it —
   never in `decisionsWithoutDeliverable`.

   **A Classic method nothing starts is not ported.** A custom method with no declared trigger, no
   caller and no other occurrence of its name in the page's Classic schemas (its base chain and its own
   layers) is shown **Won't do — dormant**
   on its plan line and arrives closed. When the user knows the page does run it, record
   `"<pageKey>#method:<name>": { "status": "build" }` and re-run `--plan`: the row is a normal
   deliverable again.

   **A business rule the user accepted as built another way** (in a handler, as an entity rule) is
   recorded per target attribute: `"<pageKey>#business-rule:<Attribute>": { "status":
   "built-elsewhere", "decision": "D<N>" }`. It stands only on the user's own decision — the
   `D<N>` entry carries `Decided by: user` and the `Quote:` of their words; an entry the
   orchestrator decided is a plan gap. `--verify` then stops counting that attribute as missing and
   quotes the decision on the rule row, so no repair task asks it again.

   **After the approval, the same answer goes into `decisions.md`, not the manifest.** A
   `deliverableStatus` entry changes the plan version, so recording a mid-build answer there would
   send the whole plan back for re-approval. Give the user's `Kind: answer` entry a line
   `` - Closes: `<pageKey>#business-rule:<Attribute>`[, …] ``, naming only attributes the page's rule
   rows list; `--verify` reads it as the same `built-elsewhere` status, with the same quote.

   **An object-wide change the plan does not list needs the user's answer before it is built.** What
   counts as object-wide is defined once, in `./build-page.md` (*Object-wide changes are built only as
   approved*): an entity rule, an object column's setting, a RelatedPage add-on entry, a system
   setting. An entity rule reaches every page and list of its object, so a builder asking for one the plan has
   not got (the same filter "by analogy" on another lookup) is a new question for the user, never a
   wider reading of an earlier answer. Record the answer as a `Kind: answer` entry with the line
   `` - Approves: `entity-rule:<Entity>.<Attribute>`[, …] ``. `--verify` reads the object's rules and
   fails the run on a rule the plan does not list and no such line approves; the result report's
   **Object-wide changes** section lists every change, the plan's and the approved ones, with the
   decision behind each. Each `[mixed-navigation] <Entity>` ⚠ Confirm item is answered at plan
   approval like any other; the user's answer keeping the Classic card carries
   `` - Approves: `mixed-navigation:<Entity>` ``, and only that line closes it in the report — a
   decision merely cited in a row's text never does. An unanswered item leaves its binding row
   `not-built — needs-decision`.

   **Every planning decision is accounted for before the first dispatch.** A `D<N>` that drops no
   deliverable is listed in `manifest.decisionsWithoutDeliverable: ["D<N>", …]`; the plan does not
   repeat the list, since its Adjustments state each decision once. `--plan` checks this before the approval
   and prints `⛔ UNACCOUNTED DECISIONS` with each `D<N>`: settle them there, and the plan is
   approved once. A list item keeps the plan version; a `deliverableStatus` entry changes it, so
   record the statuses before the approval. Until a task is dispatched, `--tasks` (the
   cut, a re-sync, `--start`, `--next`) refuses with NOTHING WRITTEN and exit 2 while a `D<N>` in
   `decisions.md` is cited by no `deliverableStatus` entry, no task `decisions:` line and not that
   list; the refusal names each `D<N>`, its title and the open deliverable ids. Add the status or the
   list item and re-run `--plan`; ask for a new approval only if the plan version moved. `--decide` and `--revoke` are never
   refused by this check, and it does not apply once a task has been dispatched. A list item that
   decisions.md does not hold, or that a `wont-do` status also cites, is a plan gap.

   **`--start` also enforces the two scheduling rules, so neither is yours to remember.** It refuses
   a task whose `dependsOn` has not closed, naming each one and its status. And it refuses to issue
   a second token for an artifact a dispatched task is still writing, because two open tokens on one
   artifact is precisely what lets a single sub-agent hold both and sign each correctly. It also
   refuses a task every open row of which waits on an open decision on a subject another task
   shares. **Every reason it refuses exits `2`** — a broken ledger, a status that is a decision, an
   unclosed dependency, an open decision, an artifact already being written, a file the engine
   cannot parse, an id the folder does not hold. No clock was opened in any of them, so do not
   dispatch the task: the sub-agent would hold no token for it and its closure would fail the
   dispatch gate.

   **`--start` prints a DISPATCH TOKEN. Put it in the sub-agent's prompt.** It is issued to that one
   task, it is deliberately NOT written into the task file, and the sub-agent copies it into
   `agentNonce:` before it finishes. A task closed carrying a different token — or none — fails the
   same gate. Never write it into the file yourself: what the token establishes is that a context
   you dispatched closed the task, and you cannot attest to that on its behalf. (`Route: inline` is
   the one exception — 7.0.)

   The mode prints a `--- progress ---` block: **paste it into the chat verbatim** after every
   dispatch and every status change, so the user sees which task is running, how long it has been
   running, what it is expected to take, what is left, and `dispatched N of M`. Do not write a
   progress summary of your own — the block is rendered from the folder, and a hand-written one
   drifts from it within two tasks.
2. **One sub-agent per task, in a fresh context, and the sub-agent marks its own work.** Never run
   two build sub-agents at once — two tasks may overlap ONLY when their `writesTo` differ and
   neither lists the other in `dependsOn`, which in practice means a read-only task beside a build.
   The next task on the same page is a different sub-agent too, but it is not a guest: it takes the
   page over as its **owner**. Its task card tells it to read the page's code map before it writes,
   and it may refactor any code on the page so the `Page code` row passes. Only plan deliverables
   outside its own rows stay proposals. The page stays coherent through that ownership and the map,
   not through one context. **Changes after the build go to one task per page per round:** the
   decisions the user answered for one page in one round re-open that page's rows (`--decide D<N>
   --build`) and go out as ONE dispatch, never one sub-agent per decision. Each sub-agent echoes the dispatch token you
   handed it into `agentNonce:` before it finishes. You hand the token over and the engine checks
   it; you are the wrong party to prove this rule held, which is why the check is neither yours nor
   the sub-agent's to make. Which mechanism dispatches the sub-agent is 7.0's route; `Route: inline`
   is the one run this rule does not bind, and only the route gate opens it.
3. **The task file is the record — the sub-agent writes its own status into it.** You do not
   transcribe a status the sub-agent reported to you: the file is what survives your own session
   ending. A task whose sub-agent died without writing stays `todo`/`in-progress` and is
   re-dispatched.
4. **Re-run `--tasks` after every task.** It refreshes `index.md` from the files, keeps the
   deliverable rows in step with the plan, and fills the index's `Attention` section. Read that
   section — it is where an unrecognised status, a task recorded `done` whose deliverables have
   since changed, and a task that left the plan surface are listed.
5. **You may change the task LIST; you may not change the PLAN.** Split a task that turned out to
   hold two separate pieces of work, or add one the plan does not model, by DECLARING it and letting
   the engine write the file (it carries `origin: orchestrator`):
   `node engine/migrate.mjs <manifest> --tasks <migration-folder>/build-tasks --add <decl.json>`,
   where the declaration is
   `{ "id": "<slug>", "pageKey": "<a page key from the plan>", "group": "<title>", "order": <n>, "writesTo": "<the artifact it writes>" | "readOnly": true, "deliverables": ["<row>", ...], "dependsOn": ["<task id>", ...], "stopGate": true }`
   — the last two optional; a list of declarations is fine; one bad declaration refuses the whole
   set and writes nothing. The engine validates the `pageKey` against the plan, writes the file
   with its own `Outcome` table, and from then on the body is yours and is never re-authored. **Do
   not hand-write the file.** Its status is derived from that table like every other task's, and a
   hand-written body the engine cannot parse is a task whose status nothing can derive. Give it a
   `writesTo:` naming the artifact it writes (copy the value from the task whose page it touches) so
   the engine chains it behind the other writers of that page; a corrective task for a decision that
   changes an already-built page is exactly this case, and without the field it sits in the queue
   writing a page body with nothing sequencing it. **What you may NOT hand-write is a task that
   settles another task's `not-built` row.** A repair task is recognised by front matter the engine
   writes — `kind` / `cause` / `repairRound` / `covers`, whose row keys are hashed labels you cannot
   type — so one you author settles nothing however it is titled: the `partial` task stays
   `partial`, the run keeps failing over a row somebody has already rebuilt, and the next verify
   opens a second round for the same work. Route it instead: `--tasks <dir> --route`, which opens
   that round mid-run, with none of the `--built` payload `--verify` needs. You may NOT delete or
   edit an engine task, and a deviation from the plan itself is a proposal to the user, recorded in
   `decisions.md`, never an edit you make on their behalf.
6. **Report after every task, and never report completion yourself.** Tell the user which task
   closed, what the sub-agent recorded, what is still open, and anything under `Attention`. The
   run's completion report is step 8's `--verify` table — a hand-authored "all done" summary in its
   place is the same defect this step exists to remove.

**7.3 What each sub-agent is handed.** A fresh context knows nothing, and a workflow cannot go
looking for a file, so pass all of it explicitly: the **path to its own task file** (it carries the
contract, the deliverables, the artifact it writes and the tasks it waits on); the migration folder;
the environment name; the manifest path and the resolved path to `engine/migrate.mjs`; the approved
`plan.md` only to a task WITHOUT a `## Task card` (a page-writing task's card replaces it, so do not
hand it there); the `refs/` folder when the run has a `Reference cache` task (it holds the guidance
articles and the design spec; a collapsed run has none) — **paths, never pasted bodies**, because
inlining a cached file into every build prompt costs more than fetching it does. Tool contracts and
component docs are not cached: each builder reads them from the tools itself; the briefs its
task kind names in the table below; and for a task carrying imperative rows, the step-5.1 behaviour
cards with their acceptance criteria — a handler is ported against its card's AC, never from its
method name. A task with `dependsOn` also reads the `## Notes` of the tasks it names: what they
answered on the stand is recorded there and is not repeated in its own file. A task that writes a
page also gets the `Browser:` line of `worklog.md` (7.0b), quoted verbatim: it says which post-save
check the builder runs, and no other words about the browser go into its prompt.

| Task kind | How to recognise it in the task file | Hand it these briefs — read whole (paths) | And these references — look up by heading, never read whole (paths) |
| --- | --- | --- | --- |
| Reference cache — the run's first task | `group: Reference cache` (read-only, `writesTo:` empty) | `./references/reference-cache-brief.md` | — |
| Scaffolding — app, package, section, page shells | `group: Scaffolding`, `writesTo: scaffold` | `./references/build-task-execution.md`, `./references/build-scaffolding.md` | — |
| Page build — one page, or one chunk of it | `group: Page build…`, `writesTo: page:<…>` | `./references/build-task-execution.md`, `./references/build-page.md`, `./references/page-code-architecture.md` — and `./references/build-dashboards.md` when its deliverables carry the section-dashboard rows | `./references/classic-to-freedom-mapping.md`, `./references/freedom-ui-browser-check.md` |
| Child page wiring — the RelatedPage bindings for one page's related lists | `group: Child page wiring`, `writesTo: wiring:<…>` | `./references/build-task-execution.md`, `./references/build-page.md` | `./references/classic-to-freedom-mapping.md` |
| Repair round (7.5) | `kind: repair` in the front matter, any other `cause:` | `./references/build-task-execution.md`, `./references/build-page.md`, `./references/page-code-architecture.md` — and `./references/build-dashboards.md` when its deliverables carry the section-dashboard rows | `./references/classic-to-freedom-mapping.md`, `./references/freedom-ui-browser-check.md` |
| Whole migration — a run under `TASK_BUDGET.run` | `group: Whole migration`, `writesTo: whole` | `./references/build-task-execution.md`, `./references/build-scaffolding.md`, `./references/build-page.md`, `./references/page-code-architecture.md` — and `./references/build-dashboards.md` when the plan lists dashboards | `./references/classic-to-freedom-mapping.md`, `./references/freedom-ui-browser-check.md` |
| Section dashboards (7.7) — inside the list page's build task, never a task of their own | its deliverables carry the plan's section-dashboard rows (`Dashboards migrated — …`, `Dashboards element on the Freedom list page …`) | `./references/build-task-execution.md`, `./references/build-page.md`, `./references/page-code-architecture.md`, `./references/build-dashboards.md` | `./references/classic-to-freedom-mapping.md`, `./references/freedom-ui-browser-check.md` |
| Quality gates — the review that judges a page | `group: Quality gates` (read-only, `writesTo:` empty) | `./references/judge-brief.md` | — |
| Judge round — evidence records nobody judged | `kind: repair` with `cause: unverified:unjudged` (read-only, `writesTo:` empty) — a judge, never a builder of that page | `./references/judge-brief.md` | — |
| Read-back (7.4) — not a task file | the driver's own read-back pass over `--reads` | `./references/read-back-brief.md` | — |

**A brief is read whole; a reference is looked up by heading.** Say which is which in the hand-off:
the mapping reference is several times a brief's size and a builder needs a few of its sections, so
it is handed as a path to `grep -n '^#'`, never as a file to read: the builder lists its headings and
reads every section that applies to its page, not only the ones a pointer in its brief names.

**A task that matches several rows gets every brief those rows name.** The engine files the
section-dashboard rows into the list page's own build task, so that task is both a page build and
the dashboards migration: hand it `build-page.md` AND `build-dashboards.md`, and a repair round
over those rows the same.

A task the table does not recognise — an item your `split.json` named, or one declared with `--add`
— gets the row of the work it does: a page body is a page build, the app and section registration is
scaffolding.

**7.4 The reads are the ENGINE's list; the responses are yours to fetch and drop in whole.** Step
8's gate reads a payload keyed by page — `pages` (each page's `get-page` `bundle.viewConfig`
verbatim), `reachability`, `evidence`, `judge`. No task produces it, and a builder must not assemble
its own verdict, so:

- **The read plan first.** Run `node engine/migrate.mjs <manifest> --reads <migration-folder>`. It
  writes `reads/index.json` and prints one row per read the gate needs: two files per published page
  key (`meta.json` and `bundle.json` from `.clio-pages/<schema>/`), the rule reads for the pages
  whose rules are gated, and every on-stand check — each with the exact file it goes into — and asks
  for the source of every client module the built pages import, under `reads/modules/`, and of every C# schema a
  task named under `Schema created:` or `Schema compared:`, under `reads/schemas/`. Derive
  that list yourself and a page the checklist gates is a page nobody reads, which the gate then
  reports as "not checked" rather than as a gap.
- **The read-back** is one sub-agent with stand access but NO write access, handed
  `./references/read-back-brief.md` and the read plan's `reads/index.json`.
- **The judge's and the builder's records** — `evidence.json`, `judge.json`, `recorded.json` — are
  FILES the engine reads beside the read-back's. They exist from the first slice on (7.2) and hold
  what the builders and judges filed; `--reads` merges into them the same way and never overwrites
  a value. What each holds is in `./references/judge-brief.md`.
- **Then the engine composes the payload.**
  `node engine/migrate.mjs <manifest> --verify --from <migration-folder> --tasks <migration-folder>/build-tasks`
  opens those files, builds `built.json` out of them and runs the gate on it — `--tasks` still does
  what it always did, so the dispatch gate and the repair round are unaffected. **Do not hand-write
  that payload**: a key you do not copy is a check that never runs, and the table cannot tell that
  from a check that passed. `--built <file>` still works and is how you replay a run offline.
- **`findings` is what the pass found and settled; `findingsRaised` is what it did NOT fix.** Fixing
  a finding and raising it are both allowed, and they go in different lists. Anything in
  `findingsRaised` is work somebody still owns, so that row closes only when a decision in
  `decisions.md` / `findings.md` names the row's own evidence id — the decision claims the row, the
  record does not claim itself. `findings` carries no such demand: a pass that fixed what it found
  owes nobody a decision. A pass that found nothing leaves both lists empty.
- **The judge** is a THIRD context, handed `./references/judge-brief.md`: it rules on each
  `evidence[<id>]` record and must be able to say no. It also rules on every `premise:D<N>` row the
  verify table lists under **Decision premises** — a question that told the user a Classic fact —
  against the `Classic source:` the entry cites. No task carries those ids: hand them to the judge
  yourself, and ask a question again when its premise is ruled false, recording the answer with
  `Re-asks: D<N>` so the false premise reads superseded rather than missing.

Neither is a build task and neither writes to the stand. Run them once every task is closed or
parked, then step 8.

**7.5 Repair — the rows step 8 left open come back as tasks, not as a loop you run yourself.**
`node engine/migrate.mjs <manifest> --verify --from <migration-folder> --tasks <migration-folder>/build-tasks`
prints step 8's table AND writes that run's OPEN rows into the same folder as repair tasks. They are
handed to sub-agents exactly like build tasks — same contract, same one-sub-agent rule, and they
declare the page artifact they write, so the queue sequences them behind that page's build rather
than beside it.

- **Merged by (page, cause).** Sixteen handlers missing from one page is ONE task, not sixteen: a
  defect with many symptoms is one defect, and sixteen tasks is sixteen sub-agent startups to make
  one edit each. A merged task that outgrows the budget is cut like any other.
- **A repair task CLOSES like any other task** — its sub-agent fills the `Outcome` cell of every row
  and the engine computes the status from those cells. Every row accounted for reads `done` and
  closes the rows this round covers in the tasks they came from; a round that fixed some of them
  reads `partial`, and those rows alone go to the next round. A round nobody dispatched closes
  nothing, whatever its cells say.
- **A round is an ATTEMPT, not a verify run.** Re-verifying an unchanged page opens no second round
  — the rows are still the work of the round already in the folder. A new round opens only after the
  previous one was closed and the rows came back.
- **An unchanged row opens no round.** A row whose `What was recorded` and `Evidence behind it`
  cells come back identical to the round that last closed it is not handed out again: closed
  `built`, it is reported as a DISPUTED check (the verifier is in question, not the page); closed
  `not-built`, as STALLED. Neither counts as verified and the gate keeps failing; each is named on
  its own line of the round report. A row whose evidence changed opens a new round. A row routed
  from a build agent's `not-built` record (every `--route` round) is compared the same way, minus
  the engine's `recorded on <file>, row <n>` pointer, which names a different file each round; a
  match is STALLED. A STALLED row opens a round again once another task on its page, a repair task
  included, was dispatched and closed after the round that last closed it; a DISPUTED row does not.
- **Three rounds, then PARKED.** After three attempts at one KIND of row on one page the engine
  writes no fourth task and says so. The cap counts the kind, not the cause: a row `--verify` could
  not confirm comes back from the round that failed to fix it recorded as not built, and counting
  those separately is three more agents. Take it to the user: at that point the plan, the stand or
  the expectation is wrong, not the build. Do not hand-write a fourth task to get around this.
- **What is YOURS in repair** is only what no sub-agent can do: proposing a PLAN change (to the
  user, recorded in `decisions.md`), rolling back, and reporting. The rows themselves are the
  engine's to schedule.

**7.6 Whole-package scope.** Migrate one section at a time in the plan's dependency order
(entities/data sources → own sections → replacing/extension deltas → backend). Each section gets its
own slice, its own task folder and its own step 8 before the next one starts.

**7.7 Classic dashboards** are migrated inside the list page's build task — the one whose
deliverables carry the section-dashboard rows, handed `./references/build-dashboards.md` too (7.3);
the engine emits no separate dashboards task. The builder does it after the list page body, since it
writes into the built page. Two of its steps need the user, and a builder cannot reach the user, so
both are yours:

- **Before you `--start` that list-page task, confirm the target environment with the user** for
  `install-dashboards-migrator` — a destructive clio call that runs a configuration build and
  restarts the instance. Record the answer in `decisions.md` and put it in the sub-agent's prompt;
  without it the builder records the row `needs-decision` instead of installing. A builder that
  reports a clio too old for the verb (a `blocked` row) is yours to raise: ask the user to update
  clio. If they do not, the rest of the migration does not wait on it: record the gap in
  `worklog.md` and a decision in `decisions.md`, then close that row with
  `--decide D<N> --postponed --to <destination> --row <task>:<n>` (or `--wont-do`) — left open, it
  is re-filed as a repair task every round until the three-round cap parks it.
- **The System Designer Dashboards migration run is the user's.** Relay the hand-off the builder
  writes under `## Notes` (the section, the target list page, **Migrate**, the **Dashboards
  migration log**), and record the outcome the user reports in `worklog.md`.

## Step 8 — the driver's side

**A process page** (the plan has a `### Process page` section): after its build task closes, re-point each step the
user approved and run the stand check yourself — both act on the user's process, so no builder does them. Write
what `describe-business-process` returns for each re-pointed step — its active version, read after the activation, with
every way out that depends on the pressed button — and the outcome of every button you pressed into
`<migration-folder>/process.json`, as `./process-page.md` → *Verify* shows. Without it the process rows stay open.

**An object whose records process steps open** (the plan has a *Process steps that open a record* section): create nothing
for the object before the user agreed. After the pages are registered, read the object's settings again, open and save a
step of each mode, and write both into `process.json` as `openEditPage` (`./open-edit-page.md`).

**A page that starts a business process** (the plan has a `### Processes this page starts` section): each Classic
user-task page the user chose to migrate is its own migration run with the process-page profile. When it is done,
add it to `processPagesMigrated` in `process.json` (`./process-page.md` → *Processes a migrated page starts*). The
`[process start]` rows need a stand check that starts the process from its button, recorded as `processStartCheck` in
the same file (→ *Returning from the process page*).

**A page that imports a custom client module** (its `define()` deps name a module the build created, such as
`UsrX_FormPageModule`): the read-back files its source as `reads/modules/<module>.js` (see *The read plan first*), and
`--verify --from` reads that folder as `built.modules`. Besides the code rows, a module's source is followed for a
request a page handler hands to the module (a Run-process card action whose button's handler calls
`contractPage.startApproval(…)`, which sends `crt.RunBusinessProcessRequest`) and for a `Ported as` record that names
a function of a module the page does not import itself (`contractAmount.recalculateContractAmount(…)` called from
the page's own module). Only the module functions a handler calls count, then the functions they call in turn, in
their own module or in a module that module imports, page → module → module; an import cycle is walked once, and
a re-export (`applyNewNoteDate: shared.applyNewNoteDate`) is followed like a call.
Without a file on that path, the row stays open and names the file to add. A `Ported as` record that names a
function the page's handlers call directly needs no module file: the page's `deps` and `args` are enough.

**A folder of `done` task files is not a completion report — and neither is the machine table
alone.** The task statuses are how the step-7 orchestrator schedules work and how a killed session
resumes; they are recorded by the sub-agents that did the work, so a run closed on them alone would
be arithmetic over self-assertion. The `--verify` table reads only the built pages, so a run closed
on IT alone never sees what a build agent recorded as NOT BUILT (a handler that needs a decision, a
row closed `not-applicable` on the agent's own say-so) or which tasks never closed. A real run ended
exactly there: the table said "2 machine row(s) not confirmed", the ledger held 5 open tasks, 3
partial and three handlers recorded not built, and the table was what the user was shown.

**What the migration result report holds.** SKILL.md step 8 names the command that writes it —
`node engine/migrate.mjs <manifest> --verify --from <migration-folder> --tasks <migration-folder>/build-tasks`
— and says to present the report verbatim. With `--tasks` the engine writes ONE report computed from
the task ledger AND the built pages, in the language of the plan the user approved (a *plan item*, a
page named by its Freedom schema) — verdict first (`✅ COMPLETE` /
`⛔ NOT COMPLETE — <every reason>`), then a summary, then in the order a person acts on them: **1.**
plan items recorded not built that still need a decision — each with the `Decision needed (row N)`
line the build agent wrote, **2.** boundaries closed `not-applicable` — those citing a recorded
decision (`D<N>` in `decisions.md`, `Adjustment N` in the plan) as information, those citing none as
a question, then **Object-wide changes** (only when there are any) — every entity rule, RelatedPage
add-on entry and Classic edit card the run left on an object, each entity rule found on an object
that the plan does not list, and every `Object-wide (row N)` line a builder wrote, each with the
decision that approved it; one with none (an unanswered `[mixed-navigation]` item, an unapproved rule,
a line citing no `D<N>`) is a verdict reason, **3.** machine rows the engine could not confirm (only when there are any), **4.** the
task ledger with HOW each task was verified (machine / evidence + judge / by hand), **5.** per-task
details of what is still open, with each build agent's `Check on stand (row N)` line. The
plan-vs-built table is not written as a file — the report carries everything it says. The verdict is
the CONJUNCTION: COMPLETE only when every task is closed, nothing stands recorded not built without
a decision, no boundary was asserted without one, and every machine-checked plan item is present.
Each reason short of that is BLOCKING or NON-BLOCKING. Non-blocking means a person's check is all that
is left: a design-pass row (`quality:ran` / `quality:judged`) waiting for a browser check, a ⚠ row the
build agent marked `Verifier gap (row N)` next to its `Check on stand (row N)` line, and a task open only
for those rows. A `Verifier gap` line on a row a decision later closed (`wont-do`, `postponed`,
`not-applicable`) is superseded: it blocks nothing and is listed under *Nothing to do*. Everything else blocks: a ❌ MISSING item, a plan item recorded NOT BUILT (needs a
decision or blocked), a gate, a task with any other open row. One blocking reason reads
`⛔ NOT COMPLETE` and exits 2. With none, any non-blocking reason reads `◐ PARTIAL — <confirmed>/<total>
confirmed · <what is left, counted>` and **exits 0**: nothing is left for the machine, and an **Open
items** block under the verdict lists what a person checks (*Check manually*) and what is carried over
(*Nothing to do*). Present it as it is and never call it complete. Repair rounds still run for the other
open rows; a marked row gets none (the round report lists it under `CHECK ON STAND`), and stays
non-blocking through a round opened before it was marked and once its cause is parked.
A run that meets all of that but has a page with no `Browser checks: ≥1` after its LAST SAVE — the
last built task, in queue order, that saved the page body (a check an earlier chunk ran does not cover
a later save; a task that writes `Page saved: no` saved nothing, so the check before it still stands)
reads `🟠 BUILT, NOT EXERCISED` instead, and its *Not exercised in a browser* section lists those
pages with their `Check on stand` lines and the recorded `Browser:` answer: present it as it is — a
page nobody opened after a save is work for the user now, not a footnote. Its *Exercised in a browser*
section lists every page that does report a check, with the count and the build agent's own words for
what each check answered, quoted from the task that made the check after the page's last save. Tasks reporting more than
two checks are listed under *Browser checks over the cap*; that is a warning, not a red verdict. *Layout not confirmed*
lists the pages whose block heights nobody measured or that came back stretched; it does not change the verdict, so tell the user.
The engine copies `name` from each page's `bundle.json` into the payload as `schemaName` — that is
how the report names the pages. Where the ledger and the built page disagree — a task `done` while
the table names a MISSING row, or the reverse — the stand is right: re-open the task whose rows that
row belongs to (clear its `Outcome` cells, then `status: todo`) and re-slice.

The same command runs the dispatch gate over the folder — read-only, no re-slice — so the run cannot
close while a task stands closed with nobody dispatched for it. While it fails, **no repair task is
written**: a repair round would schedule more sub-agents on top of work nobody was dispatched for;
the report is still written and says so. Without `--tasks` the verify run prints the bare
plan-vs-built table, checks the built pages only and says so; it is not the gate for a run that used
a task folder.

**The task is NOT done until the VERIFIED gate passes (mandatory) — reality-checked, not
self-reported.** On an orchestrated run the gate is
`node engine/migrate.mjs <manifest> --verify --from <migration-folder> --tasks <migration-folder>/build-tasks`
(above); on a run with no task folder it is the same command without `--tasks` — **you do not write
the payload.** Step 7.4's `--reads` named every file; this composes
`built.json` out of them, writes it and `verify.md` into that folder, and gates on it.

**When that run opens repair tasks, follow the recorded `Build session:` (7.1b)
without asking again.** `--verify --tasks` writing a repair round means more build turns are coming, and the verify
reads that preceded them are the heaviest material this session holds.
- *new* → run `--tasks <migration-folder>/build-tasks --handoff`, give the user the resume prompt,
  and STOP; the new session dispatches the repair tasks through `--next`.
- *compact* → run `--handoff`, give the user the two 7.1b compress steps, and end the turn; after
  the compaction, continue as *Resuming* says.
- *here* → continue in this session with `--next`.
- *no `Build session:` line* (the run was within `TASK_BUDGET.run` at 7.1b, so nobody was asked) →
  continue in this session with `--next`.

A user who changes their mind says so; update the line first.

**`--verify --built <file>` is the REPLAY path** — the same gate against a payload already composed
(the `built.json` from an earlier run, or a recorded fixture). Use it to re-check a run offline,
never to author a payload by hand.

The shape below is what the engine COMPOSES — read it to understand the table, do not fill it in. It
is **keyed BY PAGE**, by the page keys the engine itself publishes: `main` · `list` (the section's
list page, when the plan gates one) · `child:<Entity>` · `typed:<Schema>` · `mini:<Schema>` (with an
`@<Via>`/`@<Schema>`/`#n` suffix where two distinct pages would otherwise share a key). A key the
engine did not publish is silently "not checked", not an error — which is why the read plan, not
you, decides the list.

```jsonc
{ "pages": { "main": { "viewConfig": <get-page bundle.viewConfig>, "packageName": "…", "parentSchemaName": "…", "schemaUId": "<page.schemaUId>", "schemaName": "<page.name — the result report names the page by it>", "handlers": <bundle.handlers — the handler rows are matched against it>, "viewModelConfig": <bundle.viewModelConfig — virtual-attribute rows are matched against its attributes>, "resources": <bundle.resources — a built tab's `#ResourceString(K)#` caption resolves through it> },
             "child:InternalRequest": false },     // false = genuinely not built; key omitted = not checked
  "reachability": { "sectionRegistered": { "workplaces": 1, "names": ["<Workplace>"] }, "reuseBindings": false },   // a COUNT, not a flag — a registration only ADDS, so the row closes at exactly 1
  // "reachability" also holds "relatedPage:<Entity>": the get-related-page-addon response, verbatim — never a flag
  "evidence": { "<id>": { "referencePage": "…", "components": ["…"], "findings": ["…"], "findingsRaised": ["…"] } },  // merged from evidence.json — the engine wrote every id as a key; you fill VALUES, never keys
  "judge":    { "<id>": { "convincing": true, "why": "…" } } }              // …and from judge.json, the same way
```

**Send `bundle.modelConfig` alongside it.** It is optional and nothing rejects a payload without it,
but it is the only way the gate can see the failure that costs the most to find by hand: a page
created from a template carries `#PrimaryDataSourceName()#` unexpanded (the Interface Designer
expands that macro, `create-page` does not, and `--entity-schema-name` only records a dependency),
so the page has no primary data source, `update-page` and `validate-page` both accept it, and the
card HANGS THE BROWSER. With `modelConfig` in the payload the template row reads ❌ MISSING and says
so.

**`viewConfig` is clio `get-page`'s `bundle.viewConfig` copied VERBATIM — the MERGED page, not
`ownBodySummary` and not the page's own body.** An element the TEMPLATE provides is touched with
`operation: "merge"` and carries no type, so a check fed the own body reads ❌ MISSING on a correctly
built page for Feed, FileList, ApprovalList, ContactCommunication and the DCM bar. The CLI
**rejects** a payload that is not keyed by page, or whose entry carries no `viewConfig`, at **exit
1** — that guard is what makes the gate impossible to hand-author. **The mini page is verified like
any other page**, from its own `pages["mini:<Schema>"]` entry: present with components ⇒ built ·
`false` ⇒ MISSING · omitted ⇒ not checked. There is no boolean to assert in its place. **The FIVE
reachability deliverables live in no page body** — `typedFormsBuilt`, `typedRouting`,
`miniPageWired`, **`reuseBindings`** (the RelatedPage binding for every related list whose child
reuses an existing Freedom form — an unbound list opens nothing) and `sectionRegistered` — because
they are config records the API's page read cannot see; each is `true` only once confirmed on-stand,
`false` when genuinely absent (`❌ MISSING`), and an OMITTED key is `⚠ verify`, so a
built-but-unreachable migration cannot pass. A preview page the user chose to build adds three keys of the same
kind — `previewTemplatePresent`, `previewPageBuilt` and `previewPageWired` (`./references/preview-page.md`). **`relatedPage:<Entity>`** — one per child entity
whose page the plan rebuilds — is a read of the same kind, but its file holds the
`get-related-page-addon` response copied WHOLE, never a flag: the engine itself matches the
add-on's default page (and its add page, when there is one) against the built child page — by
schema UId, or by `schemaName` when either side has no UId — so a related list bound to any other page is `❌ MISSING`. **`sectionRegistered` is
the exception and takes NO bare `true`:** a workplace registration only ADDS, so a flag cannot tell
one binding from two —
report the count you read on the stand, `{ "workplaces": <n>, "names": [...] }`, and the row closes
at exactly 1. **A section whose plan lists dashboards adds `built.dashboards` — a LIST, not a
flag.** The migration is a PROCESS run (`MigrateDashboardsProcess`), so no page read can see it; and
one boolean for the whole run is what lets eleven of twelve close the row while the twelfth is never
mentioned. Transcribe `DashboardMigrationLog` instead, one entry per dashboard the plan lists:
`[{ "id": "<the plan's id>", "status": "Success"|"Skipped"|"Failed"|"Partially migrated", "schemaName": "…", "package": "…", "acceptedByUser": <bool> }]`
— the gate matches on `id`, `status` and `package`; `schemaName` rides along for the audit trail.
**Statuses go in VERBATIM** — copy them, do not interpret them, so the list can be diffed against
the log by eye. `package` is the package the migrated schema landed in; **omit it for a user-level
one**. `Skipped` counts as settled (that is what an already-migrated dashboard returns).
`acceptedByUser` belongs only on a `Partially migrated` entry and records that the user was shown
what is missing and answered — never that nothing was missing. The engine matches this list against
the plan's own decisions and names any dashboard that failed, went unreported, or landed somewhere
other than the plan said. The `crt.Dashboards` element itself is ordinary page content and is
verified from the LIST page's own `pages["list"]` entry — or from `pages["main"]` in a sub-scope or
a `pages-only-no-menu` run, where no list page is built. It needs no evidence key, but **supply that
entry**: without it the row reads ⚠ "nobody showed me that page", which blocks just as a ❌ does. The
engine diffs the built pages against the expected deliverables and returns a Plan-vs-Done table with
Status auto-filled per page (✅ found / ❌ MISSING / ⚠ verify) plus a hard verdict — **exit 2 while
any deliverable is MISSING or unverified**. On an orchestrated run the migration result report
(`--tasks` above) carries only the machine rows it could NOT confirm — its own numbered "machine
checks the run could not confirm" section — not the full row-level table, and that REPORT is your
final report; the full VERIFIED table is a plain `--verify` with no task folder. Either way the
migration is **not complete while the verdict says ⛔** — fix the gaps on-stand and re-verify.
(`--checklist` is the same table's pre-build skeleton; the VERIFY run is what closes the task.)
**Pass `bundle.handlers` and `bundle.viewModelConfig` too** (verbatim, beside `viewConfig`): with
them the handler rows, the virtual-attribute rows, the per-tab layout rows and the native
card-actions row are machine-checked (a handler is matched by the build agent's `Ported as (row N)`
symbol when it wrote one — a request the page sends, a function a handler calls, a validator or converter
the page declares in `bundle.validators` / `bundle.converters` and binds on the Classic field, a widget (or a
panel of widgets) that reads an entity the Classic method queried — else by a CALL of
the method name or of the caller it was folded under, or a branch on its Classic trigger attribute;
a function that only carries the Classic name and is never called matches nothing. A related list's
row-action, row-link and sort rows find its grid by the build agent's `Grid for <ClassicDetail>: <GridName>`
line, filed under the detail's schema name or its Classic page name, else by either name (the schema name only
while one detail on the page uses that schema; two instances of a schema are told apart by their page names). A `Module.function`
symbol is checked against the page entry's optional `"deps"` and `"args"` (get-page's `bundle.deps` and
`bundle.args`: the page's `define()` dependencies and the names its factory gives them), and is reached by a call
of `Module.function` or of `<the module's name in args>.function`; a tab by the plan's caption words
against the built tab's caption/name — resolved through `bundle.resources` when the entry carries
them — or, when no caption matches, by holding exactly the fields the plan puts on that tab and no
other field — among containers whose type or name contains `Tab`, a `crt.TabContainer` or a direct
child of a `crt.TabPanel`; a tab row with no field names falls back to the one tab whose content
matches it exactly, and a tab row nothing matches reads ☐ confirm on-stand). Without them those rows
read ⚠ not checkable — never a false ✅. **Field and rule identity:** an expected field `Contact` is
satisfied by an element named `Contact`, `ContactField`, or one bound to `$Contact` /
`$PDS_Contact_<hash>`; an expected rule target is satisfied by a rule whose `condition`/`actions`
govern that column (`RejectReasonField` counts, a `caption` mentioning the column does not). Do not
rename built elements to satisfy the gate.

**`schemaUId` is the PROVENANCE field and the CLI rejects a payload without it (exit 1).** Copy it
verbatim from `get-page` (`page.schemaUId`). Nothing in the plan carries a GUID, so it cannot be
derived from the plan — only from a real read. The identities must also agree: the same `schemaUId`
may not appear under two keys, and one `packageName` may not carry two `packageUId` values. This
proves the payload is internally CONSISTENT, not that it came from the stand (the engine is offline
and cannot ask Creatio whether a GUID exists).

**Exit 2 is SEVEN different verdicts — do not treat them alike.** `⛔ NOTHING WRITTEN` (the repair
round words it `NO REPAIR TASKS WRITTEN`, `--start` words it `NOTHING WAS STARTED`) is a REFUSAL:
the engine declined to touch the folder, so nothing it names was cut, started or routed. Its cause
is on stdout under the banner — a plan-level gap, a plan version `decisions.md` does not approve,
a split that claims a row twice or names a row the plan does not have, a frozen cut that does not resolve against the plan, or one of the `--start`
holds above. Fix the cause named there and re-run; **every mode that prints it answers this same
code** (`--tasks`, `--tasks --next`, `--tasks --route`, `--tasks --start`, `--tasks --handoff`, `--verify --tasks`), so
the verdict does not depend on which command asked. `⛔ VERIFY INCOMPLETE — YOUR BUILD is incomplete`
is yours to repair: build the missing pieces, file the on-stand evidence, re-verify.
`⛔ GATE BLOCKED` / `STRUCTURE INCOMPLETE` / `COVERAGE INCOMPLETE` fire in **every** mode, including
`--verify`, and mean the PLAN has a gap — no build round closes one and re-running buys an identical
answer. Fix the manifest, re-run `--plan`, re-approve if the plan changed, then build.
`⛔ DISPATCH GATE` is about the RUN, not the plan or the build: tasks were closed with no sub-agent
dispatched for them, or signed with a token dispatch never issued for them. **The folder and
`index.md` WERE written and are current** — do not re-cut them. Re-open every file it names — clear
its `Outcome` cells AND set `status: todo`, since the cells are what hold a task closed — then
`--start` each and hand each to its own sub-agent. `⛔ NOT BUILT` is about a DELIVERABLE: a build
agent recorded a row of its task as not built, so its task computes `partial` and nothing is
scheduled to close that row. It fires in **every** `--tasks` run and keeps firing until the row is
routed — `--tasks <dir> --route` opens that round mid-run, with none of the `--built` payload
`--verify` needs. Do not answer it by writing a repair file yourself: a repair task is recognised by
front matter the engine writes, so a hand-written one settles no row and the same gate fires again
over work somebody already did. `⛔ EVIDENCE MIS-FILED` is about the FILING, not the build: a
design-pass record or a judge verdict is filed under an id this run does not publish, so nothing
reads it and the pass it records counts for nothing. The page is not short — building anything
repairs nothing. Re-file each record under the id its row names; where several tasks write one page,
the id they share is one slot and the collision is the user's call, never a suffix to invent.
`⛔ RUN HALTED` is about the RUN as well, and it is the one verdict no command repairs: open tasks
remain, NOTHING is startable, and nothing is in flight — so the folder cannot change until somebody
decides something, and re-running any mode returns the identical answer. The stdout block above it
names what holds each task. Open each blocked task in the folder it names, read its `## Notes` for
the hold, resolve that hold (a decision, a dependency, an artifact somebody else owns), set the file
back to `status: todo`, and only then `--start` it. A task held on an open decision is already
`todo`: record that decision with `--decide` on the source row the block names, or, if the answer is
to build that row, `--decide D<N> --build --row <task>:<n>`.

**Three non-negotiables that close the escape routes (a real run hit all three):**
1. **The engine's close artifact is the ONLY sanctioned completion/status report — the migration
   result report on an orchestrated run (`--verify --from … --tasks …`), the `--verify` table on a
   run with no task folder — present it as-is, and NEVER substitute a hand-authored "done" /
   "contract-validated" / "checkpoint" summary table of your own.** Hand-summaries are exactly where
   deliverables vanish: one run built the pages, wrote its own status table, and silently omitted
   the navigable-section registration — the user had to catch it. If you wrote a status table, you
   did it wrong; run `--verify` and present that. What the table does NOT contain — a plan deviation
   you propose, a plan-level gap — you surface in prose alongside it, never folded into the table.
2. **`--verify` reads the built page via clio `get-page` (an API call) — it does NOT use the
   browser.** A broken / SSO-blocked / permission-denied *render* on the stand is therefore **not**
   a reason to skip the gate: `get-page` still returns the built body over the API. Run `--verify`
   and present the engine's close artifact — the migration result report on an orchestrated run, the
   `--verify` table on a run with no task folder — even when you cannot visually open the page (the
   browser render is a separate, optional confirmation, not the gate).
3. **If you are BLOCKED — a deliverable you cannot finish, or a check you cannot run — your report
   is STILL that same engine close artifact (the migration result report on an orchestrated run, the
   `--verify` ⛔ table on a run with no task folder)** naming the exact unmet rows, never a prose
   "here's where things stand" checkpoint in its place. "Blocked" and "done" both come from the same
   machine-verified artifact.
