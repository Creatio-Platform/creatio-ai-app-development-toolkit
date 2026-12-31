// engine/migrate.mjs — the CLI driver the SKILL invokes.
//
// Turns the raw Classic schema bodies (assembled by clio get-classic-page-sources, or the
// manual fallback) into one effective Classic page and a Freedom ChangeSet + needsDecision[]. This is the
// deterministic 80% of the work the skill would otherwise ask the agent to do by hand (enumerate chain → merge diff/details/
// businessRules by eye). A thin I/O wrapper over engine.mjs (mergeHierarchy) + mapper.mjs (mapToFreedom); the
// golden runners (toolkit/engines/classic-to-freedom/tests/run.mjs + run-mapper.mjs in the source repository) are the gate for the logic itself.
//
// Manifest shape (JSON):
//   {
//     "entity": "Case",                       // optional; else inferred from the schemas
//     "entityColumns": { "Col": "Lookup", … },// optional; from get-entity-schema-properties — sharpens control choice
//     "schemas": [ { "pkg": "Case", "body": "<define(...) source>" } | { "pkg": "Case", "file": "..." }, … ],
//     "seed":   [ { "pkg": "BaseModulePageV2/CrtUIPlatform7x", "body"|"file": … }, … ],  // parent template chain
//     "resources": { "SomeTabCaption": "Localized text", … }, // optional; localizable strings → tab/group/detail captions (#5/#13)
//     "resourceStrings": { "SomeTabCaption": { "en-US": "…", "fr-FR": "…" }, … }, // optional; the same strings in every Classic culture (get-classic-page-sources)
//     "columnTitles": { "MobilePhone": "Mobile phone", … }, // optional; entity column titles → field LABELS (#5/#13)
//     "detailSchemas": { "Schema1Detail": "<define(...) body>" | { "body"|"file", "title", "entity", "resourceStrings" }, … }, // optional; detail body → entity + list columns; resourceStrings → the detail's own strings in every culture (its Caption titles the related list); title = the schema's internal caption, never a display title
//        // per-detail CHILD-PAGE resolution (the structure gate accepts exactly these): `"editPage": false` (no Classic *Page exists) ·
//        // `"reuseFreedomPage": "<Freedom form page>"` (the child already ships one) · `"opensClassicPage": "<Classic page>" | true`
//        // + optional `"ownSection": "<Section>"` (the child entity owns ANOTHER SECTION: its Classic card stays
//        // Classic, this related list keeps opening it, the page is NEVER folded and publishes no deliverable)
//     "profileSchemas": { "AccountProfileSchema": "<define(...) body>" | { "body"|"file", "entity" }, … }, // REQUIRED once the page embeds a profile card: the embedded profile schema → profiled entity + the columns the card displayed. Fetch with `get-client-unit-schema --schema-name <SchemaName>`; the structure gate blocks until each recognised card's schema is supplied.
//     "section": [ { "pkg": "HRApplicant/…", "body"|"file": … }, … ], // optional; the *Section chain → add-record mini page, section actions (#8b), list columns (#2)
//     "childPageSchemas": { "<editPage or child entity>": { …a NESTED manifest (schemas/seed/…)… }, … }, // optional; each related list's child EDIT PAGE → the engine recursively maps it and nests its design spec in the plan
//     "planMeta": { scope, environment, package, approach, whatItDoes, sectionSchema, formTemplate }, // optional; fills the plan's Overview/Main-scope so `--plan --out plan.md` writes a COMPLETE plan (no hand-paste). `listTemplate` is NOT supplied — the engine fixes it to ListPageV3Template (see checklistOpts); pass one only to override.
//     "runDiagnostics": { skillVersion, git, clioVersion, gateVersion, environment, uri, stand }, // optional; the `diagnostics.mjs --json` object — `--plan` prints it as the plan's `### Run diagnostics` block (`unknown (not supplied)` when absent). Not part of the plan version.
//     "placement": { targetPackageEditable, application, primaryPackage, targetPackageInApplication, sectionHost }, // REQUIRED for `--plan`: can the target APP host the section? See PLACEMENT_KEYS / placementIssues — a writable package is not the same question as a registrable section
//     "projectConventions": { resolved, requestPrefix, validatorPrefix?, converterPrefix?, schemaNamePrefix?, helperModules, constantsModules, source, evidence, confirmedBy, conflict?, previous? }, // REQUIRED for `--plan`: the team's request namespace and modules (conventions.mjs); a verified `usr` fallback is a valid answer
//     "constantsModules": { "<Module>": { "body": "<define(...) source>" }, … }, // the bodies of projectConventions.constantsModules — the plan maps every GUID it shows to its `Module.Path`
//     "qualityThresholds": { … }, // ignored: clio's page lint sets its own limits; a manifest that still carries it gets a plan note

//     "openWrites": [ { via, hook?, writes?: [{ call, target? }], addModeOnly?, evidence? }, … ], // optional, per bundle (a child page's in its own nested manifest); a write the page runs while it opens from code the bundle does not carry (a mixin body, a called module) — the analysis declares it, and the plan lists the page under **Pages that write data when opened**
//     "behaviourIndex": { "<method>" | "<schema>::<method>" | "<kind>:<name>": { trigger?, from?, card?, ac?: […], bodyCard?, bodyAc?: […], note? }, … } // optional; the step-5.1 behaviour-analysis answers, folded back into the ⚠ Imperative logic / ⚠ Imperative members rows (see applyBehaviourIndex). `bodyCard`/`bodyAc` = the body's own card when it lives in another scope; both are rendered
//   }
//     "deliverableStatus": { "<pageKey>#<deliverable id>": { status: "wont-do" | "build", decision?: "D<N>" }, … } // optional; a planning decision on one deliverable (see deliverableStatusIssues). `wont-do` needs a D<N> in decisions.md; `build` is the explicit answer a related deliverable needs
//                        // `"<pageKey>#business-rule:<Attribute>": { status: "built-elsewhere", decision: "D<N>" }` closes one business-rule target attribute the user accepted as built another way; D<N> needs `Decided by: user` and a `Quote:`
//     "createdApp": { primaryPackage }, // optional; the package create-app made, recorded after scaffolding. `--verify` compares built pages and RelatedPage add-ons against it (`packageNameOf`); outside the plan version
//     "decisionsWithoutDeliverable": ["D<N>", …] // optional; the decisions.md entries that close no deliverable (see noDeliverableIssues). Before the first dispatch every D<N> must be cited by a status, a task `decisions:` entry, a plan question's answer or this list
//     "planQuestions": [{ id, kind, question, pages?, answer?: "D<N>" }, …] // optional; the questions only the user can answer that the build will need, asked before approval (see plan-questions.mjs). An open one is a plan gap in `--plan` and `--tasks`; the plan version reads the questions, not their answers
//     "previewPage": { schema, modes? } | false, // optional; the Classic mini page whose VIEW mode (the hover card) is migrated to a Freedom UI PreviewPage, its bundle in miniPageSchemas (preview-page.mjs); `false` = verified no hover card
//     "cardDashboards": { "<pageKey>": { items: [{ id, caption, rights }] } } // required for a page that loads a dashboards module (plan-detectors.mjs): which dashboards it shows and who may see each
// CLI: `--plan`/`--spec`/`--checklist` print the artifact; add `--out <file>` to WRITE it (the agent presents the
// file, not stdout). `--checklist` = the Plan-vs-Done control table, produced AFTER implementation (not in `--plan`).
// THE PLAN VERSION: `--plan` prints `**Plan version:** \`plan-<hash>\`` in its Overview — a deterministic hash over
// `entity` + the `schemas` bodies + `planMeta` and nothing else (never wall-clock, never random, never a filesystem
// path; see computePlanVersion for what is NOT covered), so the same manifest always yields the same version. It is
// what the approval entry in decisions.md names.
// `--stubs` = the step-5.1 handoff digest: the ⚠ Imperative logic rows per scope (method, traced trigger, externalRef,
// line span) plus the standard-method names the worklist excluded — the payload a behaviour-analysis run indexes
// its cards against. Pair it with `manifest.behaviourIndex` to fold that run's answers back into the plan.
// `--verify --built <file>` = the VERIFIED done-gate: diff the ACTUALLY BUILT pages against expected deliverables.
// `--built` is a JSON keyed BY PAGE — `{ pages: { "<page key>": { viewConfig, packageName,
// parentSchemaName } | false }, reachability, evidence, judge }` — where `viewConfig` is clio `get-page`'s
// `bundle.viewConfig` VERBATIM (the MERGED page; the page's own body/ownBodySummary cannot show a
// template-provided component such as Feed or the DCM bar, so a check fed that source reads ❌ on a correct page).
// Exit 2 if any deliverable is MISSING or unverified; a payload that is not keyed by page is exit 1.
// Prefer inline "body" (get-classic-page-sources writes bodies inline into the manifest) over "file" to avoid path fragility.
import fs from "node:fs";
import path from "node:path";
import { readTextIfPresent } from "./fsatomic.mjs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { parseSchema, mergeHierarchy, enumDriftIssues, VIEW_ITEM_TYPE } from "./engine.mjs";
import { mapToFreedom, isScaffoldingMethod, buildListChangeSet, isDecorationItem, mapSectionView, defaultCultureText,
  SECTION_VIEW_METHODS, INHERITED_ACTION_KIND, isPlatformPackage } from "./mapper.mjs";
import { resolveRunIndex, validateRun, carriesComponent } from "./mapping-registry.mjs";
import { GATE_KIND, featureVerifyType } from "./mapping-table.mjs";
import { renderDesignSpec, renderPlan, renderChecklist, renderVerify, countFormFields, HANDOFF_MEMBER_KINDS,
  checklistGroups, plannedGroups, childTemplateChoice, CHILD_TEMPLATE_SCHEMA, CHILD_PAGE_ANSWERS, reuseChildGroups, unresolvedChildGroups,
  planGaps, planQuestionGaps, isTabOp, IMPERATIVE_MEMBER_KINDS,
  boundaryChild, MEMBER_WORKLIST_KINDS, isNestedFold, withheldFeatureStatus, withheldPageKey, statusKey, STATUS_WONT_DO, STATUS_BUILD, STATUS_BUILT_ELSEWHERE, RULE_ATTR_PREFIX, ruleAttrId, STATUS_ISSUE, engineStatusReason,
  reconcilesExisting, EXISTING_SECTION_MODE, SECTION_HOST_MODE, reusesCard,
  freedomRowActionsToDrop, publishedPageKeys, reEsc, SUMMARIES_KIND, dataWritingPages, counterPages, counterTargets, subPageNodes, pageTree, isReusedChild, mixedNavigationDecisions,
  DETAIL_FEATURE_KIND, detailFeatureItem, detailFeatureQuestions, detailLabel, LIST_PAGE_KEY, detailFeatureBlocks, adjustmentsSection, planAdjustments, ADJUSTMENTS_HEADING, TECHNICAL_DETAILS_LINE } from "./designspec.mjs";
import { planQuestionsOf, dataOnOpenQuestion, dashboardRightsQuestions, sectionRecordQuestion, SECTION_RECORD_PREFIX, planQuestionAnswers, withoutAnswers } from "./plan-questions.mjs";
import { resolvePreviewPage, previewPageQuestion } from "./preview-page.mjs";
import { detectorQuestions, detectorPages, cardDashboardsOf, dashboardAudienceIssues, listedDashboards } from "./plan-detectors.mjs";
import { readEarlierRuns, earlierRunQuestions, unreadEarlierRunQuestions } from "./earlier-runs.mjs";
import { blank, directivesOf, provenanceIssues, provenanceById, userDecision, directiveCovers, closedRuleAttributes, decisionRefProblem, approvedObjectWide, premisesOf } from "./directives.mjs";
import { syncTaskDir, syncRepairDir, freezeSplit, startTask, addTasks, DECL_SHAPE, renderProgress,
  REPAIR_ROUND_CAP, TASK_INDEX_FILE, attentionSummary, dispatchAudit, readTaskDir, notBuiltOpenItems,
  readMergedTaskDir, refreshTaskIndex, startableTasks, HOLD_DEPS, HOLD_OVERLAP, HOLD_SEQUENCED, HOLD_LEDGER, HOLD_DECISION, HOLD_BROWSER,
  NEXT_LEDGER, NEXT_FINISHED, NEXT_WAITING, NEXT_STUCK,
  applyDecision, revokeDecision, decidedRowKeys, stepOf, portedRowSymbols, builtGridNames, adjustmentRecords, adjustmentRecordsAsked, createdModuleNames, createdSchemaNames, unreadableImports, rowSubjects, REFUSED_STATUS, REFUSED_DECISIONS, decisionWaitingRows, decisionPendingRows, BUILD_MODE,
  RESUME_FILE, RESUME_MANIFEST_FILE, DISPATCH_ROUTES, planApprovalLine, approvedPlanVersions, worklogRoute, readWorklogBrowser, BROWSER_ANSWERS, browserAnswerOwed, browserAnswerUngated, readTimingsFile, renderResume,
  REFUSED_UNREADABLE, REFUSED_UNRESOLVED, REFUSED_COVERAGE, REFUSED_CUT, REFUSED_TIMINGS, REFUSED_TIMINGS_LOCKED, REFUSED_LEDGER_BUSY, TIMINGS_LOCK, REFUSED_RETIRED, TIMINGS_FILE, SPLIT_HANDED,
  RECONCILE_MODES, RECONCILE_MODE_LIST, RECONCILE_MODE_CLASSIC, readFrozenModeState, effectiveFrozenMode, stampedModes, rawStampedValues,
  uncitedDecisions, firstDispatchPending, REFS_DIR } from "./tasks.mjs";
import { parseSplit, SPLIT_FILE, SPLIT_SHAPE } from "./split.mjs";
import { readPlan, renderReadPlan, writeReadIndex, ensureRecordFiles, recordFilesWarning, READS_DIR as READS_DIR_NAME } from "./reads.mjs";
import { assembleBuilt, writeBuilt, problemLines, problemBanner, BUILT_FILE, VERIFY_FILE, REPORT_FILE, GUID_RE } from "./assemble.mjs";
import { renderFinalReport, readDecisionFolder, unexercisedNote, partialNote, ledgerBlocksExit, browserAnswerUnreadNote } from "./report.mjs";
import { conventionFacts, recordIdsUsed, unlistedConstantsModules } from "./conventions.mjs";
import { bindToPageRecord, boundParametersOf, byRecordAttribute, isProcessOnly, pageRecordsOf, processKindOf, processKindOfManifest, processTemplateOf, recordProcessPage, processPageInfo, processButtonMap, processStepsIssues, withEditableLists } from "./process-page.mjs";
import { classicStepsOf } from "./process-steps.mjs";
import { pageCodeOf } from "./process-completion.mjs";
import { columnGuards, startGuardsOf } from "./start-guards.mjs";
import { openEditPageInfo, declinesObject, STEPS_NOT_SEARCHED } from "./open-edit-page.mjs";
import { launchedProcessesInfo } from "./launched-processes.mjs";

// The structure issue (if any) a single child page contributes to the STRUCTURE VALIDATOR: a real Classic
// edit page that was not mapped, or a not-yet-verified child, is a gap; a mapped / verified-none / reuse
// child is fine. Returns the issue string, or null when the child page raises no structure issue.
function childPageIssue(c) {
  // A CYCLE (this page is reachable from itself — e.g. Contract→Order→Contract) is NOT a gap: the target page
  // is already being mapped higher on the SAME plan branch, so it is resolved-elsewhere. Without this a cyclic
  // child with a real `editPage` fell into the "REAL edit page NOT mapped" branch below and `structure.complete`
  // could never become true for a mutually-referencing graph — the only escape being a FALSE editPage/editable
  // assertion, exactly the dodge the contract forbids. (The renderer marks the row "already mapped above (cycle)".)
  if (c.cyclic) return null;
  // The child entity ALREADY has a shipped Freedom form page (e.g. a related Contact list opens
  // `Contacts_FormPage`). Nothing is rebuilt — the Freedom related list opens the page that exists — so this is a
  // RESOLVED "Reuse", not a gap. Without it the only escapes were `editPage:false` ("no Classic page exists") and
  // `editable:false` ("view/attach-only"), both FALSE for such a child, so the honest answer could not be recorded
  // and the gate forced folding the child's whole Classic tree (on a base entity: effectively the whole product).
  // Positive evidence required: the agent supplies the Freedom page NAME, verified with list-entity-client-schemas
  // (a `kind: "freedom"` section/edit page for the CHILD entity) — the absence of a working fold is NOT a reason.
  if (typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage) return null;
  // THE SECTION BOUNDARY. The child entity owns ANOTHER SECTION, and the user drew that line: on Freedom
  // this related list keeps opening the child's CLASSIC card, which the platform handles, so the child is RESOLVED —
  // not a gap, and not the self-declared skip the rule above forbids (that rule stops an AGENT dropping a child
  // because it looks big or shared; a boundary is the USER's scope decision, recorded in the manifest).
  // This is the resolution that keeps the fold from happening at all (`foldOneChildPage` returns early), so a warning
  // inside a page NOBODY IS MIGRATING must not block the parent's gate — the whole cost of the run this prevents.
  if (boundaryChild(c)) return null;
  if (c.spec) return c.childStructIncomplete
    ? `child page '${c.resolvedFrom || c.editPage}' (${c.entity}) was mapped but its OWN structure is incomplete — supply its nested detail/child-page schemas; there is no "out of scope"`
    : null;
  // A REAL Classic edit page must be mapped REGARDLESS of the add-record button — hiding Add stops NEW records,
  // not editing EXISTING ones, so the edit page still governs the record UI. Checked FIRST, so a hidden-Add
  // heuristic can never waive a real child page.
  if (typeof c.editPage === "string" && c.editPage)
    return `child page '${c.editPage}' (${c.entity}, opened by detail "${c.via}"): a REAL Classic edit page is NOT mapped — add its schema to manifest.childPageSchemas. There is no "out of scope".`;
  if (c.editPage === false) return null;                       // agent verified: no Classic *Page exists
  // `editable: false` is NOT an answer here — it says Add is hidden, not that no page exists, and the rule above
  // only fires once `editPage` is a string, so accepting it would waive an unnamed page. Read-only TAGS the row
  // view/attach-only; the page-existence answer is still owed.
  return `child '${c.entity}' (opened by detail "${c.via}"): child page NOT verified — run \`list-pages\` by the CHILD entity, then ${CHILD_PAGE_ANSWERS}`;
}

// One token per resolved registry OBJECT: every run resolves its registry once, so object identity is exactly
// "the same registry", and two exports that happen to share a version string stay distinct.
const REGISTRY_TOKENS = new WeakMap();
let registryTokenSeq = 0;
function registryToken(reg) {
  if (!reg) return "";
  if (!REGISTRY_TOKENS.has(reg)) REGISTRY_TOKENS.set(reg, `reg${++registryTokenSeq}`);
  return REGISTRY_TOKENS.get(reg);
}
// ONE resolve → cycle-check → memo → recurse → cache sequence for folding a nested sub-page (child / typed /
// mini), so the three call sites cannot drift on cycle or memo semantics (a change to one is easy to
// miss in the other two). Callers pass the resolved `key` + its schema map + the shared fold context, and only
// differ in how they map the returned `res` (a runMigration result) onto their OWN record shape. Returns:
//   { status: "cycle" }        — key is an ancestor on THIS branch → resolved-elsewhere; do not recurse.
//   { status: "error", error } — the sub-page bundle threw (malformed manifest).
//   { status: "ok", res }      — mapped, fresh or reused from the run-global memo (diamond reuse).
// Ordering matters: the branch-local `visited` cycle check runs BEFORE the memo, so a cyclic node is never served
// a (context-independent) cache entry; only acyclic subtrees are memoized (a cyclic subtree is branch-dependent).
// `extra` = per-call-site render flags forwarded into the sub-run (isChildPage → few-fields modal nudge + no
// section-level Print/Process; isMiniPage → "Mini page (quick-add)" heading). Since these change the rendered
// designSpec, they are folded into the MEMO KEY so a page folded as a child is never served from a non-child (or
// mini) cache entry, and vice versa — the diamond memo stays correct per render flavor.
function foldSubPage(key, schemasMap, ctx, extra = {}) {
  if (ctx.visited.has(key)) return { status: "cycle" };
  // Derive the memo key from ALL render flags as sorted key=VALUE pairs (not just names): any future render-affecting
  // flag in `extra` participates automatically AND two truthy VALUES of the same flag (e.g. `{mode:"mini"}` vs
  // `{mode:"full"}`) get DISTINCT keys — a name-only key collided them onto one cache entry and could serve the
  // wrong-flavor spec. (The sub-run receives the full `...extra`, so the key must reflect all of it.)
  // `statusPageKey` (the fold's base page key, which the mapper reads withheld-feature decisions on) stays out of the
  // memo key: one physical page reached from two lists carries two base keys but is ONE page under ONE final key, and
  // a decision read on a key the page is not finally published under is reported (`withheldStatusIssues`).
  const flagKey = Object.entries(extra).filter(([k, v]) => k !== "statusPageKey" && v !== undefined && v !== false && v !== null)
    .sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join(",");
  // The registry a fold inherits decides which components it builds, and two branches can hand the same page
  // different registries (one bundle pins its own platform version), so the registry is part of the identity.
  const memoKey = [key, flagKey, registryToken(ctx.runRegistry)].filter(Boolean).join("::");
  if (ctx.memo.has(memoKey)) { ctx.memoStats.hits++; return { status: "ok", res: ctx.memo.get(memoKey) }; }
  try {
    ctx.memoStats.misses++;
    // `inheritedBehaviourIndex` + `scopeSchema`: one behaviour report covers the whole surface, so its answers are
    // supplied ONCE on the root manifest and must reach every folded scope. The sub-run's own
    // `manifest.behaviourIndex` still wins, and `scopeSchema` is what lets a `"<schema>::<method>"` key address
    // this scope specifically. Neither needs a memo-key entry: `scopeSchema` IS the memo key's `key`, and the
    // inherited map is one per run, so two folds of the same key always see the same answers.
    // `runTargetPackage` is the RUN-level target package (D5 `placement`), threaded explicitly and separately from
    // the fold's `checklistOpts`: a nested run rebuilds `checklistOpts` from the CHILD bundle's manifest, which
    // carries no `targetPackage`, so at depth >= 2 the placement row silently vanished and the checklist published
    // `targetPackage: null` for every grandchild. Deliberately NOT part of `extra` (it must not enter the memo key:
    // one run has exactly one target package, so it cannot vary between two folds of the same key).
    // `inheritedSignals` rides along for the same reason and with the same memo rule: the on-stand answers are
    // recorded ONCE on the ROOT manifest, so a child bundle (which has none) would see `{}` and every
    // signal-driven row — the DCM widget gate, and the on-save duplicate check — would silently vanish
    // below the root. Deliberately NOT part of `extra`: a run has exactly ONE signals object, so it cannot vary
    // between two folds of the same key and must not enter the memo key.
    // `inheritedRunRegistry` follows the same rule: the stand's registry (or its platform version) is supplied once
    // on the ROOT manifest, and without it a child bundle would resolve the vendored union and build no component
    // newer than the vendored index. A child bundle that names its own registry or version still resolves its own.
    const res = runMigration(schemasMap[key], { baseDir: ctx.baseDir, visited: new Set([...ctx.visited, key]), memo: ctx.memo, memoStats: ctx.memoStats, inheritedBehaviourIndex: ctx.behaviourIndexInput, scopeSchema: key, runTargetPackage: ctx.targetPackage, inheritedSignals: ctx.signals, inheritedConventions: ctx.conventions, inheritedRunRegistry: ctx.runRegistry, inheritedDeliverableStatus: ctx.checklistOpts?.deliverableStatus, decisions: ctx.checklistOpts?.decisions, decisionProvenance: ctx.checklistOpts?.decisionProvenance, inheritedDirectives: ctx.directives, ...extra });
    if (!res.treeCyclic) ctx.memo.set(memoKey, res); // cache only context-independent (acyclic) subtrees
    return { status: "ok", res };
  } catch (e) { return { status: "error", error: e.message }; }
}

// Pure core — no process/argv, so it is unit-testable and the golden runner can call it directly.
// Does an AST diagnostic sit on a STRUCTURAL position (the whole diff/details/… built via an unresolved var/call
// → an empty effective page) rather than a resolved-leaf (a dynamic caption/tip/visible)? Structural ⇒ the gate
// blocks. Extracted so computeGate stays under Sonar CC 15.
function isStructuralDiag(d) {
  const p = typeof d === "string" ? d : d?.path;
  const kind = typeof d === "string" ? null : d?.kind;
  const STRUCTURAL_ROOTS = new Set(["diff", "details", "businessRules", "rules", "modules", "entitySchemaName"]);
  const IDENTITY_FIELDS = new Set(["operation", "name", "parentName", "propertyName", "bindTo", "itemType", "contentType", "isTab"]);
  // An `unknown-enum-member` miss is ADVISORY wherever it lands, including on an identity field: the body is
  // correct and the ENGINE's pinned table is short a member, so the gate's remedy ("fix the body/seed so it
  // resolves") would be an instruction nobody can act on. The element's kind is known by name and the typed ⚠
  // reports it, so the member is on the plan either way. The hard gate is for structure that is truly unreadable.
  if (kind === "unknown-enum-member") return false;
  if (p === "") return true;                         // a ROOT-level unresolved return / no-return → empty page → block
  const seg = String(p).split(".");
  if (!STRUCTURAL_ROOTS.has(seg[0])) return false;   // dynamic under a non-structural top key → advisory
  if (seg[0] !== "diff") return true;                // details/businessRules/rules/modules/entitySchemaName: any sub-path is structural
  if (seg.length <= 2) return true;                  // `diff` (whole array) or `diff.<n>` (whole item)
  if (seg.length === 3) return seg[2] === "values" || IDENTITY_FIELDS.has(seg[2]);
  if (seg[2] === "values") return IDENTITY_FIELDS.has(seg[3]);  // `diff.<n>.values.<field>`: identity → block; caption/tip/… → advisory
  return IDENTITY_FIELDS.has(seg[2]);
}

// the SEVERITY axis on `eff.warnings`, and the operator's escape hatch for the advisory half.
//
// `engine.mjs` now tags every warning `correctness` (the op targeted an item no lower schema defined, or the seed is
// not a real body) or `fidelity` (the mapping is RIGHT; an effect of the op is not represented in the item model).
// Only the first kind can block: a fidelity note's remedy lives in this engine, not in the body or the seed, so
// blocking on it produced a ⛔ nobody could clear — measured once as 12 h on one `remove properties:
// ["labelConfig"]`. Exactly the reasoning `isStructuralDiag` already applies to `unknown-enum-member`.
//
// A warning with NO severity is treated as `correctness`: a producer that forgot to declare one must fail loud,
// never quietly demote itself to an advisory.
const isCorrectnessWarning = (w) => (w?.severity ?? "correctness") === "correctness";

// The only dispositions `manifest.warningDispositions` may carry — same validated-enum rule as
// `MEMBER_DISPOSITIONS`, and for the same reason: a truthy `resolved` with a typo'd disposition would clear a
// warning with no valid answer behind it.
//   accepted            — read, understood, and the unrepresented effect does not change the Freedom mapping
//   reproduced-manually — it DOES change it, and the build reproduces that effect by hand (the note says how)
//   n/a                 — the element this warning is about is not being migrated
const WARNING_DISPOSITIONS = new Set(["accepted", "reproduced-manually", "n/a"]);

// The key a disposition is written under: `"<op>:<name>:<schema>"`, with `"<op>:<name>"` accepted as a bare
// fallback — the same scoped-or-bare rule `memberDispositions` uses. The schema is part of the primary key because
// the same op on the same element in a DIFFERENT layer is a different fact and must be answered separately.
const warningKeys = (w) => [`${w.op}:${w.name}:${w.schema}`, `${w.op}:${w.name}`];

// Annotate each warning with the operator's recorded answer, in place of nothing. Returns a NEW array (the engine's
// own array is not mutated) where a dispositioned FIDELITY warning carries `{ accepted: true, disposition, note }`.
// A disposition aimed at a CORRECTNESS warning is REFUSED and reported as `dispositionRefused`: those name a real
// missing item, and an operator cannot decide a page readable that the engine could not read.
function applyWarningDispositions(warnings, manifest) {
  const declared = plainObject(manifest?.warningDispositions);
  if (!Object.keys(declared).length) return (warnings || []).map((w) => ({ ...w }));
  return (warnings || []).map((w) => {
    if (w.fromTemplate) return { ...w }; // closed by the engine already — an operator answer must not overwrite it
    const dec = plainObject(warningKeys(w).map((k) => declared[k]).find((v) => v != null));
    const valid = dec.resolved === true && WARNING_DISPOSITIONS.has(dec.disposition);
    if (!valid) return { ...w };
    if (isCorrectnessWarning(w)) return { ...w, dispositionRefused: "a correctness warning cannot be dispositioned — it names an item no lower schema defined; fix the schema order (F1) or the base seed (F2)" };
    return { ...w, accepted: true, disposition: dec.disposition, note: typeof dec.note === "string" ? dec.note : null };
  });
}

// The gate's warning reason, or null. Quotes each blocking warning's OWN hint: the single summary string this line
// would otherwise append to all eight producers ("op hit a missing item / skeletal seed") describes a condition that can be
// provably absent on the run it blocks, and sends the remedy search to the wrong file.
function warningsReason(warnings) {
  const blocking = (warnings || []).filter(isCorrectnessWarning);
  if (!blocking.length) return null;
  const quoted = blocking.slice(0, 6).map((w) => `${w.op} '${w.name}' @${w.schema}: ${w.hint || w.message || "(no hint)"}`);
  const more = blocking.length > quoted.length ? ` (+${blocking.length - quoted.length} more — see \`effective.warnings\`)` : "";
  return `warnings (${blocking.length}, correctness): ${quoted.join(" | ")}${more}`;
}

// Correctness check (RV1) — the correctness signals, computed ONCE so the CLI, renderer and callers share one verdict.
// Pure (no throw): returns { blocked, reasons }. Extracted from runMigration to keep it under Sonar CC 15 (S3776).
function computeGate({ parseErrors, eff, manifest, parseDiagnostics, childPages, typedPages, miniPage, drift }) {
  const reasons = [];
  if (parseErrors.length) reasons.push(`parseErrors (${parseErrors.length}): ${parseErrors.map((e) => e.pkg).join(", ")} — a schema body failed to parse`);
  if ((eff.unresolvedParents || []).length) reasons.push(`unresolvedParents: ${eff.unresolvedParents.join(", ")} — base-template seed incomplete (F2) or schemas out of order (F1)`);
  const warnReason = warningsReason(eff.warnings);
  if (warnReason) reasons.push(warnReason);
  if (eff.seedQuality?.looksSkeletal) reasons.push("seedQuality.looksSkeletal — the seed is a hand-typed skeleton, not a real fetched parent-template body (#19)");
  if (eff.seedQuality && !eff.seedQuality.seeded && !manifest.noParentTemplate)
    reasons.push("no parent-template seed — a Classic page extends a base template (BaseModulePageV2/BasePageV2/…); building without its fetched body drops inherited base actions + container layout (F2). Fetch the parent-template schemas and pass them as `seed`, or set `noParentTemplate: true` ONLY if you have VERIFIED on-stand that this page has no parent template.");
  const structDiag = parseDiagnostics.filter((d) => d.role !== "section" && isStructuralDiag(d));
  if (structDiag.length) {
    const structFields = [...new Set(structDiag.map((d) => `${d.pkg ? d.pkg + " " : ""}${d.path} (${d.kind})`))].join(", ");
    reasons.push(`parse could not statically resolve structural field(s): ${structFields} — the effective page may be INCOMPLETE (diff/details built via an unresolved variable or call). Fix the body/seed so it resolves; do NOT build from a possibly-empty page`);
  }
  const blockedChildren = childPages.filter((c) => c.childBlocked);
  if (blockedChildren.length) {
    const blockedList = blockedChildren.map((c) => `${c.resolvedFrom || c.editPage} [${(c.childReasons || []).join("; ").slice(0, 90)}]`).join(" | ");
    reasons.push(`nested child page(s) failed their own gate: ${blockedList} — a blocked child's spec is not a valid mapping; fix the child before the parent plan is approvable`);
  }
  const blockedTyped = typedPages.filter((t) => t.blocked);
  if (blockedTyped.length) {
    const blockedTypedList = blockedTyped.map((t) => `${t.schema} [${(t.reasons || []).join("; ").slice(0, 90)}]`).join(" | ");
    reasons.push(`typed page(s) failed their own gate: ${blockedTypedList} — fix each typed form before the parent plan is approvable`);
  }
  if (miniPage?.blocked) reasons.push(`add mini page '${miniPage.schema}' failed its own gate: ${(miniPage.reasons || []).join("; ").slice(0, 90)} — fix it before the parent plan is approvable`);
  reasons.push(...enumDriftReasons(drift));
  return { blocked: reasons.length > 0, reasons };
}
// ENUM DRIFT (see engine.mjs `enumDriftIssues`), the two BLOCKING arms. A VALUE MISMATCH mis-identifies every
// element of that kind, with no partially-correct reading to fall back to. A MALFORMED echo would otherwise read
// exactly like no echo, leaving the guard inert with nothing to show for it. A member only the stand carries is
// advisory and is reported elsewhere (`enum-drift-advisory`). Own fn so computeGate's complexity stays flat.
function enumDriftReasons(drift) {
  const out = [];
  if (drift.mismatches.length)
    out.push(`enum drift — the stand's own enum values DISAGREE with the engine's pinned table: ${drift.mismatches.join("; ")}. Every element of an affected kind is mis-identified; update the pinned table in engine.mjs from this platform version's \`sysenums.js\` before planning.`);
  if (drift.shapeErrors.length)
    out.push(`enumVocabulary is malformed, so the enum drift guard cannot read it: ${drift.shapeErrors.join("; ")}. Re-collect it with clio \`get-classic-page-sources\` rather than editing it by hand — a broken echo is not read as an absent one.`);
  return out;
}

// THE LIST GATE. `computeGate` above answers for the RECORD page and deliberately excludes everything
// tagged `role: "section"` — a filter that exists because a section body that will not parse must not block a form-page
// plan that never consumed its `diff` (the spurious block recorded further down at the `sectionParseErrors` note).
// That exclusion is right for HALF its scope: since the section `diff` IS folded and mapped,
// a structural gap in it means the LIST page is built from an incomplete reading — while the form page is still
// perfectly fine.
//
// So the answer is scoped, not moved: this gate blocks the LIST deliverable and leaves `gate.blocked` alone. The
// form-page plan stays approvable, the list page says it is not, and neither statement is made on the other's
// evidence. `blocked: false` with no section at all is the normal case for a mini/child fold.
function computeListGate({ sectionParseErrors, parseDiagnostics, sectionEff, sectionLayerCount }) {
  const reasons = [];
  if (sectionParseErrors.length) reasons.push(sectionParseReason(sectionParseErrors, sectionLayerCount));
  const sectionStruct = parseDiagnostics.filter((d) => d.role === "section" && isStructuralDiag(d));
  if (sectionStruct.length) {
    const fields = [...new Set(sectionStruct.map((d) => `${d.pkg ? d.pkg + " " : ""}${d.path} (${d.kind})`))].join(", ");
    reasons.push(`the section's parse could not statically resolve structural field(s): ${fields} — its \`diff\` may be INCOMPLETE, so an element the Classic list shows can be missing from the ChangeSet below with nothing to name it`);
  }
  // The fold's own correctness warnings — a section op that hit a missing item, or a seed that is not a real
  // fetched body. Both mean the reading of the section is wrong, not merely unrepresented, which is exactly the
  // `correctness` severity's own definition.
  const foldBad = (sectionEff?.warnings || []).filter((w) => w.severity === "correctness");
  if (foldBad.length) {
    reasons.push(`the section fold reported ${foldBad.length} correctness warning(s): ${[...new Set(foldBad.map((w) => w.hint))].join(" | ").slice(0, 400)}`);
  }
  if ((sectionEff?.unresolvedParents || []).length) {
    reasons.push(`the section fold could not resolve parent(s): ${sectionEff.unresolvedParents.join(", ")} — supply the section's own template chain as \`section.seed\` (a second \`get-classic-page-sources\` rooted at the *Section schema), or its elements cannot be placed on a list region`);
  }
  return { blocked: reasons.length > 0, reasons };
}

// The list-gate reason for section layers that will not parse. Scoped to the failed layers: the other layers'
// `diff` is still folded, so their elements are still in the plan.
function sectionParseReason(sectionParseErrors, sectionLayerCount) {
  const pkgs = sectionParseErrors.map((e) => e.pkg).join(", ");
  const fix = "Fix the body (or re-collect the section bundle) and re-run";
  if (sectionParseErrors.length >= sectionLayerCount) {
    return `the section schema body failed to parse in every layer (${pkgs}) — no element the section declares in its view \`diff\` is readable, so the list page below is built from the method-body signals alone. ${fix}`;
  }
  return `${sectionParseErrors.length} of ${sectionLayerCount} section layer(s) failed to parse (${pkgs}) — elements THOSE layers declare in their view \`diff\` may be missing below; elements from the other layers are still read. ${fix}`;
}

// The structure issue a single TYPED page contributes (folded / bindOnly / cycle / empty-layout / unread-rules /
// unresolved), or null. Extracted so validateStructure stays under Sonar CC 15.
function typedPageIssue(t) {
  const typeNote = t.type ? ` (type "${t.type}")` : "";
  if (t.resolved === "bind" || t.resolved === "cycle") return null; // bind = identical to base; cycle = mapped higher on this branch
  if (t.specError) return `typed page '${t.schema}': supplied bundle failed to parse (${t.specError}) — fix and re-run`;
  if (t.resolved === "fold") {
    if (t.structIncomplete) return `typed page '${t.schema}': its OWN structure is incomplete — resolve its details/child pages and re-run`;
    if (!t.fieldCount) return `typed page '${t.schema}'${typeNote}: folded to an EMPTY Layout (0 fields) — the per-type mapping table is not filled. Check its bundle/seed (a real edit page always has fields); do not proceed on an empty form spec.`;
    if (t.ruleSources > 0 && !t.ruleCount) return `typed page '${t.schema}'${typeNote}: its body DECLARES ${t.ruleSources} business-rule source(s) but NONE mapped into the Logic table — the rules were not read. Fix the rule extraction / confirm the shape before proceeding (do not build with an empty Logic table when rules exist).`;
    return null;
  }
  return `typed page '${t.schema}'${typeNote}: NOT resolved — assemble its bundle (\`get-classic-page-sources --schema-name ${t.schema}\`) into manifest.typedPageSchemas so the engine folds its full per-type form, OR mark { "bindOnly": true } if its layout is identical to the base. "Map at build" is not a valid resolution.`;
}

// parse each supplied EMBEDDED PROFILE schema (the little declarative page a profile card renders,
// e.g. `AccountProfileSchema`) so the mapper knows the PROFILED entity and which columns the classic card
// displayed. Same shape as a detail record, minus the detail-only concerns (no child edit page / FK).
function parseProfileSchemas(manifest, bodyOf) {
  const out = {};
  for (const [name, e] of Object.entries(manifest.profileSchemas || {})) {
    out[name] = profileSchemaRecord(name, e, bodyOf);
  }
  return out;
}

// ONE profile-schema entry → its record (always the same shape, so callers never type-check the return).
// A manifest value of `false` becomes `verifiedNone: true`: the agent VERIFIED there is no separate profile
// schema to read (the card's config names none, or it is unreadable) — a resolved answer, exactly like
// `addRecordMiniPage: false` / `editPage: false`, so the gate can tell "verified none" from "never checked"
// and the mapper falls back to the by-hand recipe cleanly.
// Deliberately NOT carried over from detailSchemaRecord: `title`, `editPage`, `editable`.
// Those are detail-only concerns — a detail governs a child edit page and an add-record workflow, so it needs a
// resolved title and an edit-page answer. A profile card renders a compact view of an ALREADY-linked record; it
// opens the record itself, never a child edit page. Do not mirror the detail template here without that changing.
function profileSchemaRecord(name, e, bodyOf) {
  const verifiedNone = e === false;
  const eObj = (!verifiedNone && e && typeof e === "object") ? e : {};
  const hasBody = !verifiedNone && (typeof e === "string" || e?.body != null || !!e?.file);
  let p = { entitySchemaName: "?", diff: [] };
  if (hasBody) p = parseSchema(typeof e === "string" ? e : bodyOf(e), name);
  const parsedEntity = p.entitySchemaName && p.entitySchemaName !== "?" ? p.entitySchemaName : null;
  return {
    verifiedNone,
    entity: eObj.entity || parsedEntity,
    columns: [...new Set((p.diff || []).filter((d) => d?.bindTo).map((d) => d.bindTo))],
    error: p.error || null,
    astDiagnostics: p.astDiagnostics || [],
  };
}

// A recognised profile card whose profile schema was NOT supplied is an INPUT gap: without that body the engine
// cannot say which entity the card profiled or which values it showed, so the plan would ship a card with no
// contents. Same doctrine as detail/child-page schemas — fetch it, do not defer. A card is RESOLVED when the
// manifest declares its profile schema under the schema name OR under the module key (the only available key when
// the config names no schemaName) — either with a body, or as `false`. Anything else is "never checked", and blocks.
function profileSchemaIssues(manifest, changeSet) {
  const declared = manifest.profileSchemas && typeof manifest.profileSchemas === "object" ? manifest.profileSchemas : {};
  const has = (k) => k != null && Object.hasOwn(declared, k);
  return (changeSet.profileCards || [])
    .filter((pc) => !has(pc.schemaName) && !has(pc.classic))
    .map((pc) => {
      const key = pc.schemaName || pc.classic;
      const schemaNote = pc.schemaName
        ? `its profile schema '${pc.schemaName}'`
        : `its profile schema (the classic config names no schemaName — key the entry by the module name '${pc.classic}')`;
      return `embedded profile card '${pc.classic}': ${schemaNote} is NOT supplied — fetch it (\`get-client-unit-schema --schema-name ${key}\`) into manifest.profileSchemas["${key}"] so the profiled entity and the columns the card displayed are resolved, or record \`manifest.profileSchemas["${key}"]: false\` once you have VERIFIED there is no separate profile schema to read (then rebuild the card by hand per the mapping reference). Without one of the two the Freedom side profile would be built empty; "recreate it at build" is not a resolution.`;
    });
}


// The structure issue the add-record mini page contributes (only when this migration has a section), or null.
function miniPageIssue(miniPage, miniPageVerified) {
  if (miniPage) {
    if (miniPage.specError) return `add mini page '${miniPage.schema}': supplied bundle failed to parse (${miniPage.specError}) — fix and re-run`;
    if (miniPage.unfolded) return `add mini page '${miniPage.schema}': NOT folded — assemble its bundle (\`get-classic-page-sources --schema-name ${miniPage.schema}\`) into manifest.miniPageSchemas so the engine folds its layout here (or record manifest.addRecordMiniPage:false if there is genuinely none)`;
    if (miniPage.structIncomplete) return `add mini page '${miniPage.schema}': its OWN structure is incomplete — resolve and re-run`;
    return null;
  }
  if (!miniPageVerified) return `add-record mini page NOT verified — check \`list-entity-client-schemas\` (a per-type edit page with \`miniPageSchema\` + \`miniPageModes\` containing "add") and record manifest.addRecordMiniPage: { "schema": "<MiniPage>" } to fold it, or false if there is none. Do NOT assume "no mini page" — it is registered at the module/edit-page level, not always in the section body.`;
  return null;
}

// ⛔ STRUCTURE VALIDATOR — INPUT-completeness of the MANIFEST (distinct from the correctness `gate`). Pure:
// returns { complete, issues }. Extracted from runMigration to keep it under Sonar CC 15 (S3776).
// A NON-typed Rebuild form that folded to ZERO fields is a HOLLOW page (section / edit page didn't resolve) →
// hard BLOCK. TOP-LEVEL only (visited.size===0); nested folds have their own 0-field handling. Reconcile exempt.
// Returns the blocking issue string, or null. Extracted from validateStructure for Sonar CC 15.
function hollowFormIssue(changeSet, typedPages, manifest, visited) {
  // Only a reconcile is exempt: it extends a page that already has a body. A parallel section is a Rebuild.
  if (typedPages.length || visited.size !== 0 || reconcilesExisting(manifest.planMeta)) return null;
  const mainFields = countFormFields(changeSet.viewConfigDiff);
  if (mainFields !== 0) return null;
  return `form fold produced 0 FIELDS — the section / its edit page did NOT resolve (wrong page schema, an under-captured layer chain [e.g. bundle \`layerCount:1\` missing the fields layer], or a diff built via an unresolved call). A hollow form and everything derived from it — the form spec, the on-stand signals, the whole plan — are INVALID. Re-resolve the section + its real edit page (verify the page schema name and that the bundle captured its full layer chain) and re-run BEFORE any downstream work. (If the page GENUINELY has no own fields — rare — confirm on-stand.)`;
}

// Each mapped detail whose schema wasn't fetched into manifest.detailSchemas is unresolved (columns + child edit
// page). Returns one issue string per such detail. Extracted from validateStructure for Sonar CC 15.
function detailSchemaIssues(changeSet, suppliedDetailKeys) {
  const out = [];
  for (const d of (changeSet.details || [])) {
    if (d.detailSchema && !suppliedDetailKeys.has(d.detailSchema)) {
      const entityNote = d.entity ? ` (${d.entity})` : "";
      out.push(`detail '${d.detailSchema}'${entityNote}: fetch its schema into manifest.detailSchemas — columns and child edit page unresolved`);
    }
  }
  return out;
}

// The preview page's own input gaps: a declared view-mode mini page whose bundle was not assembled, a bundle or its
// modes that could not be read, and `previewPage: false` against an assembled bundle that shows a card — each leaves
// "does it show a hover card" unanswered.
function previewPageIssue(previewPage) {
  if (previewPage?.contradictedBy) return `preview mini page '${previewPage.contradictedBy}': manifest.previewPage is false, but its view mode shows a hover card — declare it in manifest.previewPage and answer its question; when the object's registration does not list "view", record its modes there (manifest.previewPage: { schema, modes }); or correct the bundle`;
  if (previewPage?.readIssue) return `preview mini page '${previewPage.schema}': bundle NOT read (${previewPage.readIssue}) — whether it shows a hover card is unknown; fix the bundle and re-run`;
  if (previewPage?.modeIssue) return `preview mini page '${previewPage.schema}': modes NOT read — ${previewPage.modeIssue}`;
  if (!previewPage?.unassembled) return null;
  return `preview mini page '${previewPage.schema}': NOT assembled — put its bundle (\`get-classic-page-sources --schema-name ${previewPage.schema}\`) into manifest.miniPageSchemas so the engine reads its view mode (or record manifest.previewPage:false if the object has no hover card)`;
}

function validateStructure({ manifest, changeSet, childPages, typedPages, section, miniPage, miniPageVerified, visited, listColumnIssue, previewPage }) {
  const suppliedDetailKeys = new Set(Object.keys(manifest.detailSchemas || {}));
  const issues = [...detailSchemaIssues(changeSet, suppliedDetailKeys), ...profileSchemaIssues(manifest, changeSet)];
  // A recoverable list-column read failure (see `normalizeResolvedListColumns`) is INPUT incompleteness, not a
  // crash: the plan still renders, with the cause and the remedy named here instead of on stderr.
  if (listColumnIssue) issues.push(listColumnIssue);
  const hollow = hollowFormIssue(changeSet, typedPages, manifest, visited);
  if (hollow) issues.push(hollow);
  for (const c of childPages) { const issue = childPageIssue(c); if (issue) issues.push(issue); }
  for (const t of typedPages) { const issue = typedPageIssue(t); if (issue) issues.push(issue); }
  if (section) { const issue = miniPageIssue(miniPage, miniPageVerified); if (issue) issues.push(issue); }
  const previewIssue = previewPageIssue(previewPage);
  if (previewIssue) issues.push(previewIssue);
  return { complete: issues.length === 0, issues };
}

// Normalize manifest.typedPages ([name | {schema,type,…}]) → [{schema,…}] and raise the typed-page decision.
// Extracted from runMigration to keep it under Sonar CC 15.
function normalizeTypedPages(manifest, changeSet) {
  const toTyped = (t) => {
    if (typeof t === "string") return { schema: t };
    return (t && typeof t === "object") ? t : null;
  };
  const typedPages = (manifest.typedPages || []).map(toTyped).filter((t) => t?.schema);
  if (typedPages.length) {
    changeSet.needsDecision.push({
      kind: "typed-page",
      item: typedPages.map((t) => t.schema).join(", "),
      reason: `Typed entity: ${typedPages.length} per-type Classic edit page(s). Each record Type routes to its OWN Classic page, which takes PRECEDENCE over a general Freedom RelatedPage binding (so "+ New" / open-record open Classic unless overridden). Bind — or rebuild — a Freedom form PER Type (by the Type column), not one form for all types; verify per-type routing on-stand after binding.`,
    });
  }
  return typedPages;
}

// Enumerate the child (related-list) pages from the mapped details — each opens the child entity's edit form on
// add/edit (a recursive sub-migration). Extracted to keep runMigration under Sonar CC 15.
function enumerateChildPages(changeSet, detailSchemas) {
  return (changeSet.details || []).map((d) => {
    const ds = detailSchemas[d.detailSchema];
    return {
      entity: d.entity || null,
      via: d.caption || d.detailSchema || d.entity,
      editPage: ds ? (ds.editPage ?? null) : null, // preserve an explicit `false` (agent verified: no page)
      editable: ds ? ds.editable : null,
      // agent-verified: the child entity already has a shipped Freedom form page → Reuse, nothing to rebuild
      reuseFreedomPage: ds ? (ds.reuseFreedomPage ?? null) : null,
      // USER-approved section boundary: the child entity owns another section, so its Classic card stays
      // Classic and this list keeps opening it. Carried here as well as parsed on the detail record — a key present
      // in only one of the two places reaches no gate and no renderer, and fails silently.
      opensClassicPage: ds ? (ds.opensClassicPage ?? null) : null,
      ownSection: ds ? (ds.ownSection ?? null) : null,
    };
  }).filter((c) => c.entity);
}

// The BEHAVIOUR-ANALYSIS handoff (SKILL.md step 5.1). A step-5.1 run has to index its behaviour cards against the
// worklist rows this engine emitted, and it cannot derive that list from the stand: `⚠ unresolved` is this engine's
// verdict, not a property of the source. Absent the list the run publishes its own enumeration and the two counts
// have to be reconciled by hand (and a row type the engine counted ZERO — e.g. `externalRef` — gets asserted from
// prose). So the list travels as DATA, in a digest that carries the keys an index needs and drops `evidence`
// (bodies the analysis run reads from the stand itself) — the whole point is a payload small enough to hand over.
function stubDigestOf(changeSet) {
  return (changeSet?.handlerStubs || []).map((h) => ({
    method: h.sourceMethod,
    triggers: h.triggers || [],        // [] ⇒ the row reads `⚠ unresolved`: exactly the rows step 5.1 must describe
    externalRef: h.externalRef || null,// non-null ⇒ assigned from another module (a counted ZERO on most surfaces)
    externalModule: h.externalModule || null, // the define() dependency it is read from; null ⇒ the ref names none
    lines: h.lines || null,
    trivial: !!h.trivial,              // passthrough/empty: a member, but not work to port
    category: h.category || null,
  }));
}

// A MEMBER key carries its SCOPE, for the same reason a method key does. `<kind>:<item>` alone collides across the
// pages of one surface: two child pages each declaring `attribute-virtual:IsEditable` produced the identical key, so
// the behaviour run's coverage `Set` counted two distinct rows as one described row, and `applyBehaviourIndex`
// applied ONE card to BOTH pages — two different behaviours closing the gate on a single answer.
// `kind` and `item` stay on the entry: the prompts render them, and only the KEY needed disambiguating.
function memberDigestOf(changeSet, scopeSchema) {
  return (changeSet?.needsDecision || []).filter((n) => HANDOFF_MEMBER_KINDS.has(n.kind))
    .map((n) => ({ kind: n.kind, item: n.item,
      key: scopeSchema ? `${scopeSchema}::${n.kind}:${n.item}` : `${n.kind}:${n.item}` }));
}

// The *Section chain as its OWN stub scope — 0 or 1 of them, so the caller spreads the result with no branch of
// its own. Extracted from `runMigration` rather than written inline there because the two ternaries and their
// `||` fallbacks pushed that function to cognitive complexity 16; the repo pins Sonar's 15, which is the same
// reason `feedSchemaArray` below is its own function.
//
// The section chain is mapped only to digest its imperative rows (methods / mixins / messages) into a step-5.1
// scope — `analyzeSectionChain`'s fixed-field extraction stays the source for the plan's List-page block. Local
// to the stub digest: gates, coverage and the member ledger are unaffected.
//
// ROOT-ONLY (`opts.scopeSchema` unset): a nested child/typed/mini fold gets the raw child bundle as its manifest,
// so a child bundle carrying `section` would otherwise inject a mid-array section entry into the parent's
// `childStubScopes` (`slice(1)`) and break the section-is-LAST position contract at the call site.
//
// Schema label NEVER null: the main-page scope already owns the null-schema key form (bare `method` / `kind:item`),
// so a second null-schema scope would collapse both scopes' digest keys into one coverage row. When
// `planMeta.sectionSchema` is absent the deterministic literal `Section` keeps the keys distinct.
// The section scope's label, used by the step-5.1 digest AND by the fold that applies the answers back. One
// source: two fallbacks that disagree make the handoff ask for `<label>::<method>` and the apply pass resolve a
// different spelling, so the answer comes back matched and lands on nothing.
const sectionScopeLabel = (manifest) => manifest.planMeta?.sectionSchema || "Section";
// What the list page takes from the section body: its imperative MEMBERS only, and its methods marked where the
// list analyzer already read them. `mapToFreedom` maps a RECORD page, so its view-shaped decisions (containers,
// field controls, field labels) describe regions a list page does not have — `mapSectionView` owns those facts.
function sectionCodeForList(sectionChangeSet) {
  if (!sectionChangeSet) return null;
  return {
    // COPY every stub, not only the marked ones: the list fold applies cards onto what it is handed, and a
    // half-copied array leaves the digest's own objects carrying some of them and not others.
    handlerStubs: (sectionChangeSet.handlerStubs || []).map((h) =>
      (SECTION_VIEW_METHODS.has(h.sourceMethod) ? { ...h, listMapped: true } : { ...h })),
    needsDecision: (sectionChangeSet.needsDecision || []).filter((d) => MEMBER_WORKLIST_KINDS.has(d.kind)),
  };
}
function sectionChangeSetOf(manifest, opts, sectionEff) {
  if (opts.scopeSchema || !sectionEff) return null;
  const strings = pageStringsOf(manifest);
  return mapToFreedom(sectionEff, {
    entityColumns: manifest.entityColumns || {},
    resources: strings.resources,
    resourceStrings: strings.resourceStrings,
    requestPrefix: runConventionsOf(manifest, opts).conventions?.requestPrefix,
  });
}
// ONE section ChangeSet, TWO consumers, for the reason `foldSectionView` states above: this digest, and the list
// page's own method / imperative-member rows. Discarding it leaves a section's methods in the handoff and in no row.
function sectionStubScopes(manifest, opts, sectionChangeSet) {
  if (!sectionChangeSet) return [];
  const schema = sectionScopeLabel(manifest);
  return [stubScope("section", schema, sectionChangeSet, sectionChangeSet.standardMethodsFiltered)];
}

// THE SECTION VIEW. The *Section chain folded over its OWN parent-template seed — the same
// `mergeHierarchy` the record page uses, given the section's own `BaseDataView` chain instead of the page's
// `BaseModulePageV2` one. `null` when no section chain was supplied, so every consumer has one thing to test.
//
// ONE fold, TWO consumers, on purpose. Computing it inside `sectionStubScopes` throws it away with
// that function's ChangeSet, leaving the list page unable to see it, which drops every element a section declares in its
// `diff`. Folding it twice would be the other way to share it, and would let the two readings of the
// same chain drift apart — the exact failure `mapping-table.mjs` was created to end.
//
// SEEDED, unlike the call this replaces. Without `seedTemplate` the fold has no `DataGrid`, no
// `CombinedModeActionButtonsCardLeftContainer` and no `activeRowActions` to merge onto, so `templateOwned` is
// false for the entire tree and base chrome is indistinguishable from what the section itself declares. The seed
// is not polish here: it is what makes the section-owned/inherited split (and therefore a readable ⚠ worklist)
// possible at all. A run whose manifest carries no `section.seed` still folds — it just reports the missing base
// through the fold's own merge-onto-nothing warnings, which name the cause precisely.
function foldSectionView(sectionSchemas, sectionSeed) {
  if (!sectionSchemas.length) return null;
  return mergeHierarchy(sectionSchemas, { seedTemplate: sectionSeed });
}

// One handoff scope = one schema whose imperative rows are worked as a unit. Kept as a FLAT list of scopes rather
// than one merged array so a caller can hand over (or stage) a single page — the staged-processing direction of
// without re-deriving which method belongs to which schema.
function stubScope(role, schema, changeSet, standardMethodsFiltered) {
  const stubs = stubDigestOf(changeSet);
  const members = memberDigestOf(changeSet, schema);
  return {
    role, schema: schema || null,
    counts: {
      stubs: stubs.length,
      unresolvedTrigger: stubs.filter((s) => !s.triggers.length).length,
      // Rows the inverse call graph reached but could not trace to a declaration or a lifecycle hook: we know the
      // calling method, not what starts the chain. Still behaviour-analysis work — kept out of `unresolvedTrigger`
      // so the two states are distinguishable, and published so a handoff prompt cannot mistake one for the other.
      internalCallOnly: stubs.filter((s) => s.triggers.length &&
        s.triggers.every((t) => t.kind === "internal" && !t.rootTrigger && !t.lifecycle)).length,
      externalRef: stubs.filter((s) => s.externalRef).length,
      trivial: stubs.filter((s) => s.trivial).length,
      members: members.length,
    },
    // Names the engine excluded from the worklist as standard framework scaffolding. A behaviour-analysis run
    // enumerates EVERY member, so its method count is legitimately higher; publishing the excluded names turns
    // "63 vs 70" from a contradiction into a set difference.
    standardMethodsFiltered: standardMethodsFiltered || [],
    stubs,
    members, // the ⚠ Confirm rows of the same handoff — keyed `<kind>:<name>`, the form an answer comes back under
  };
}

// SCOPE FAN-IN. One page reachable from several parents is folded once (the memo hands the same `res` to every
// parent that references it) and then appended once per parent, so `stubIndex` carried the identical scope two or
// three times: measured on a real section, 18 entries where one child page appeared three times and four more
// twice. Nothing downstream in the engine noticed — `scopeDigestKeys` and the three index checks all reduce to a
// Set — but `--stubs` publishes `totals.scopes` / `totals.stubs` as the surface's size, and a behaviour-analysis
// run compares its own census against those numbers. Double-counted rows there mean the handoff overstates the
// work and the census can never agree with it.
//
// Identity is the ROW SET, not the label: same role, same schema, same methods, same member keys. Two scopes that
// merely share a name still differ in rows and both survive. First occurrence wins, so the two position contracts
// this array carries hold — `stubIndex[0]` is the record page, the section scope stays last.
export function dedupeStubScopes(scopes) {
  const seen = new Set();
  return scopes.filter((s) => {
    const key = [
      s.role, s.schema || "",
      (s.stubs || []).map((st) => st.method).sort().join(","),
      (s.members || []).map((m) => m.key).sort().join(","),
    ].join("\u0000");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The RETURN leg of the step-5.1 handoff: answers the behaviour-analysis run established, folded back into the
// worklist rows. Two distinct things arrive per method and they are kept apart on purpose:
//
//   · a TRIGGER the engine could not trace. The engine reads `triggers[]` off DECLARATIONS (attribute dependency,
//     bound control property); a helper invoked from another method's body has none, so the row printed
//     `⚠ unresolved` even where the answer is plain — the engine builds no reverse call graph (`evidence.calls` is
//     outbound only). A reported trigger fills that blank and is marked `reported`, never merged into AST evidence:
//     an engine-traced trigger always wins, because it was proven from the body rather than described.
//   · the CARD + AC numbers that describe the behaviour. This is what makes *ported* checkable against a described
//     behaviour instead of a method name (Contract rule 7), so it attaches to EVERY matching row — including rows
//     whose trigger the engine already resolved.
//
// A card reference is PRESENT only when it NAMES something. A blank or whitespace-only string is what a merge
// agent emits when it had nowhere to put one — `INDEX_ENTRY` sets no `minLength`, so `""` is schema-valid — and
// reading that as present is the silent failure: a `typeof … === "string"` test says the body card is there, the
// row drops out of `wiringOnly`, and nothing renders in its place. The ⚠ banner then goes quiet on exactly the
// row it exists for. Every leg reads a card the same way — here, in `wiringOnlyKeys`, and in the workflow's
// `wiringOnlyMixinKeys` — so one entry cannot be described on one leg and wiring-only on the other.
const cardRef = (v) => (typeof v === "string" && v.trim().length ? v : null);

// The card + acceptance criteria a behaviour-analysis run attached to one row, sanitized. Anything else in the
// entry (a note, a trigger) is read at its own call site. `bodyCard`/`bodyAc` name the body's OWN card when the
// behaviour is defined outside the owning scope — the criteria that gate a behaviour usually live there, not in
// the wiring card (see wiringOnlyKeys below for the computed check).
function describedInOf(entry) {
  const card = cardRef(entry.card);
  const ac = Array.isArray(entry.ac) ? entry.ac.filter((a) => typeof a === "string") : [];
  const bodyCard = cardRef(entry.bodyCard);
  const bodyAc = Array.isArray(entry.bodyAc) ? entry.bodyAc.filter((a) => typeof a === "string") : [];
  // the plain-language plan columns (What the item does / Use case). Free prose the step-5.1 analyst
  // authored on the behaviour card (`whatItDoes` from the card's "What it is"; `useCase` a non-technical step-by-step
  // it writes). Sanitized to a trimmed non-empty string; the renderer escapes it into the cell. Either alone counts
  // as a description, so a row carrying only these still sets `describedIn`.
  const prose = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const whatItDoes = prose(entry.whatItDoes);
  const useCase = prose(entry.useCase);
  // a CARD is what makes a row described; bare acceptance criteria are not. `INDEX_ENTRY` sets
  // no `minLength`, so `{ key, card: "", ac: ["AC-1"] }` is schema-valid and is exactly what a merge agent emits
  // for "nowhere to put one". Accepting it on `ac.length` made the two legs disagree about the same entry: the
  // engine counted the row as carrying a behaviour card while the workflow's `hasCard` (helpers.mjs) counted it
  // as uncovered, and the plan then cited `? AC-1` — a citation the operator cannot follow. The comment on
  // `cardRef` above states the invariant every leg reads a card by; this is the leg that broke it.
  return card || bodyCard || whatItDoes || useCase ? { card, ac, bodyCard, bodyAc, whatItDoes, useCase } : null;
}

// A behaviour report covers a whole SURFACE, so its answers span several scopes (the record page, the mini page,
// each child edit page) while each engine run maps ONE of them — and they cover all FOUR unanswerable row types,
// not just methods. So one index, three key forms, tried in this order per row:
//
//   "<schema>::<method>"   the scoped method form — disambiguates a name two scopes both define (`init`)
//   "<method>"             the bare method form
//   "<schema>::<kind>:<name>"  the scoped member form — disambiguates a member two pages both declare
//   "<kind>:<name>"        a ⚠ Confirm member: `message:RefreshDecisionMaker`, `mixin:CompletenessMixin`, …
//
// Accepting both a scoped and a bare form is the rule `memberDispositions` already uses; without the scoped one,
// a single answer would be folded onto two different bodies that happen to share a method name.
// One index entry applied to one handler stub. Own fn so `applyBehaviourIndex` stays under Sonar's
// cognitive-complexity budget; it records what it filled into the caller's two lists.
function applyBehaviourToStub(h, entry, out) {
  const d = describedInOf(entry);
  if (d) { h.describedIn = d; out.described.push(h.sourceMethod); }
  // Fill an EMPTY trigger only. A traced trigger is body-proven; a reported one is a description of it.
  if (!(h.triggers || []).length && (entry.trigger || entry.from)) {
    h.triggers = [{ kind: "reported", reportedKind: entry.trigger || null, from: entry.from || null,
      note: typeof entry.note === "string" ? entry.note : null }];
    out.triggersFilled.push(h.sourceMethod);
  }
}
// The entry for a key, scoped first and bare second — the bare fallback is what keeps a `behaviour-index.json`
// written before keys carried a scope still resolving. `null` when the index has nothing usable for it.
function behaviourEntry(map, scopeSchema, key) {
  const entry = (scopeSchema ? map[`${scopeSchema}::${key}`] : undefined) ?? map[key];
  return entry && typeof entry === "object" ? entry : null;
}
function applyBehaviourIndex(changeSet, index, scopeSchema) {
  const map = plainObject(index);
  if (!Object.keys(map).length) return { triggersFilled: [], described: [] };
  const out = { triggersFilled: [], described: [] };
  const { triggersFilled, described } = out;
  for (const h of changeSet?.handlerStubs || []) {
    const entry = behaviourEntry(map, scopeSchema, h.sourceMethod);
    if (entry) applyBehaviourToStub(h, entry, out);
  }
  // ⚠ Confirm members — a `message` whose counterpart lives in another schema, a `mixin` whose members are defined
  // outside this body, the aggregated `module-dep` row. These are the row types step 5.1 exists for just as much as
  // an unresolved method, and they carry no trigger — only the card that describes them.
  for (const n of changeSet?.needsDecision || []) {
    const key = `${n.kind}:${n.item}`;
    const d = describedInOf(behaviourEntry(map, scopeSchema, key) || {});
    if (d) { n.describedIn = d; described.push(key); }
  }
  // Called from HERE, so it runs only when an index was supplied — which is exactly when it can pay off: without a
  // reported trigger every chain was already resolved (or left open) by resolveInternalTrigger during mapping.
  propagateChainRoots(changeSet);
  return { triggersFilled, described };
}

// A helper resolved only to its CALLER (`internal call from X`, no root, no lifecycle) is the weakest trigger the
// engine emits, and the header counts it as still open. The chain resolution runs during mapping, off the TRACED
// triggers, so a caller answered by the behaviour index never reaches the rows below it — this walks the chain
// again after the fill. It only ADDS a root to a row that has none, so a traced root is never overwritten, and
// `triggerText` renders the root recursively, so a described origin still prints `— reported` in the composed cell.
function propagateChainRoots(changeSet) {
  const stubs = changeSet?.handlerStubs || [];
  // SNAPSHOT the triggers this pass starts from. Walking the live stubs would let a row this same pass already
  // rewrote answer for the one below it, so a helper's root would be the nearest REWRITTEN ancestor rather than the
  // chain's origin — which of the two you get depends on stub order alone. The snapshot makes the result the same
  // whatever order the schema declares its methods in, and keeps `rootTrigger` a real origin instead of another
  // composed `internal` trigger nested inside itself.
  const before = new Map(stubs.map((h) => [h.sourceMethod, (h.triggers || [])[0]]));
  const weak = (t) => t?.kind === "internal" && !t.rootTrigger && !t.lifecycle;
  // Walk up from one caller until something answers. `seen` breaks the mutual-recursion cycles classic helpers are
  // full of, exactly as resolveInternalTrigger does.
  const originFrom = (start, seen) => {
    let cur = start;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const up = before.get(cur);
      if (!up) return null;                 // that caller is unresolved — this branch of the chain is still open
      if (!weak(up)) return { root: cur, rootTrigger: up };
      cur = up.from;
    }
    return null;
  };
  for (const h of stubs) {
    const t = (h.triggers || [])[0];
    if (!weak(t) || (h.triggers || []).length !== 1) continue;
    // EVERY caller is tried, sorted, first ANSWER wins. Deliberately stricter than resolveInternalTrigger, which
    // returns on the first caller yielding anything at all, a weak partial included: here a weak ancestor is not an
    // answer, so the walk moves on to the next caller. Following `from` alone left a helper unanswered whenever its
    // first caller happened to be the open one.
    // Sorted with an explicit comparator so the pick is stable and never depends on the default's coercion.
    const callers = t.callers?.length ? [...t.callers].sort((a, b) => a.localeCompare(b)) : [t.from];
    let found = null;
    for (const c of callers) { found = originFrom(c, new Set([h.sourceMethod])); if (found) break; }
    if (!found) continue;
    // `root` + `rootTrigger` only: a `via` carried over from the unresolved walk lists hops this trigger now
    // names itself, and rendered as "→ X via X".
    const { via, ...rest } = t;             // eslint-disable-line no-unused-vars -- dropped on purpose
    h.triggers = [{ ...rest, ...found }];
  }
}

// Which `behaviourIndex` keys reached no row, across EVERY scope of this run. Computed from the assembled index
// (not per scope) because a key that misses the record page legitimately belongs to the mini page or a child.
function scopeDigestKeys(scopes, rootAlias) {
  const seen = new Set();
  for (const s of scopes) {
    const name = scopeNameOf(s, rootAlias);
    for (const st of s.stubs) { seen.add(st.method); if (name) seen.add(`${name}::${st.method}`); }
    // Both spellings, mirroring the stub leg above: `applyBehaviourIndex` resolves a member through
    // `behaviourEntry` with a scoped-first-then-bare fallback, so a bare `<kind>:<item>` index key is
    // genuinely applied to a scoped row. Indexing only `m.key` (the scoped form in any scoped scope)
    // would make `unmatchedIndexKeys` report such a key as matching nothing
    // while the row itself shows the card applied.
    for (const m of s.members) {
      seen.add(m.key); seen.add(`${m.kind}:${m.item}`);
      if (name) seen.add(`${name}::${m.kind}:${m.item}`);
    }
  }
  return seen;
}
// The schema name a scope's keys may carry. The record page's own scope is published without one, and the run's root
// page name (`rootAlias`, the define name of its top layer) addresses it: a key written as `<RootPage>::<method>`
// resolves on the root exactly as the bare `<method>` does.
const MAIN_SCOPE_ROLE = "main page";
const scopeNameOf = (s, rootAlias) => s.schema || (s.role === MAIN_SCOPE_ROLE ? rootAlias || null : null);
function unmatchedIndexKeys(index, stubIndex, rootAlias) {
  const keys = Object.keys(plainObject(index));
  if (!keys.length) return [];
  const seen = scopeDigestKeys(stubIndex, rootAlias);
  return keys.filter((k) => !seen.has(k));
}
// Every `manifest.deliverableStatus` entry that cannot stand, as `{ key, kind, problem, valid }` (`kind` from STATUS_ISSUE): an address that names
// no deliverable (with the page's valid ids), a status other than wont-do / build, a wont-do without a D<N> that
// decisions.md holds, an entry on a deliverable the engine already closed, and a wont-do whose subject (behaviour
// card, confirm item, fold chain) other deliverables share without a status of their own. Nothing is closed on a
// related deliverable's behalf.
function deliverableStatusIssues(groups, opts) {
  const entries = Object.entries(plainObject(opts.deliverableStatus));
  if (!entries.length) return [];
  const rows = (groups || []).flatMap((g) => g.rows.map((r) => ({ ...r, pageKey: g.pageKey, groupTitle: g.baseTitle })));
  // an alias (a withheld feature's `feature:<Feature>` on its confirm row) never shadows a deliverable of that id
  const byKey = new Map(rows.flatMap((r) => (r.aliasIds || []).map((id) => [statusKey(r.pageKey, id), r])));
  for (const r of rows) if (r.deliverableId) byKey.set(statusKey(r.pageKey, r.deliverableId), r);
  const own = [...entries.flatMap(([key, entry]) => entryProblems(key, entry, byKey, rows, opts)), ...withheldStatusIssues(rows, opts.deliverableStatus)];
  return own.length ? own : relatedStatusIssues(rows, opts.deliverableStatus);
}
// A withheld feature's decision that cannot stand: entries on both of its ids (one decision, one entry), and an entry
// the mapper read on a page key other than the one its rows are published under — a sub-page whose base key another
// page claimed first read that page's entry, so its build or Layout row would follow a decision that is not its own.
function withheldStatusIssues(rows, map) {
  return rows.filter((r) => r.aliasIds?.length).flatMap((r) => {
    const keys = [...r.aliasIds, r.deliverableId].map((id) => statusKey(r.pageKey, id)).filter((k) => Object.hasOwn(map, k));
    const twice = keys.length > 1 ? [{ key: keys[0], kind: STATUS_ISSUE.twice, problem: "is one decision recorded under two ids of the same withheld feature", valid: keys }] : [];
    const own = r.decidedBy && !r.decidedBy.startsWith(`${r.pageKey}#`)
      ? [{ key: r.decidedBy, kind: STATUS_ISSUE.otherPage, problem: `was read for \`${r.pageKey}\`, whose page key is not \`${r.decidedBy.slice(0, r.decidedBy.indexOf("#"))}\` — record this page's decision on its own key`, valid: [statusKey(r.pageKey, r.aliasIds[0])] }]
      : [];
    return [...twice, ...own];
  });
}
// Every `manifest.decisionsWithoutDeliverable` item that cannot stand, as `{ key, problem }`: a value that is not
// a list, an item not shaped D<N>, one decisions.md does not hold, and one a `wont-do` status also cites.
function noDeliverableIssues(list, opts) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return [{ key: "decisionsWithoutDeliverable", problem: "must be a list of D<N>" }];
  const wontDo = new Set(Object.values(plainObject(opts.deliverableStatus)).filter((e) => e?.status === STATUS_WONT_DO).map((e) => e.decision));
  return list.flatMap((d) => noDeliverableProblems(d, wontDo, opts));
}
function noDeliverableProblems(d, wontDo, opts) {
  if (typeof d !== "string" || !/^D\d+$/.test(d)) return [{ key: String(d), problem: "is not a D<N>" }];
  if (wontDo.has(d)) return [{ key: d, problem: `is also cited by a \`${STATUS_WONT_DO}\` status in \`manifest.deliverableStatus\` — a decision that drops a deliverable is not listed here` }];
  const problem = decisionRefProblem(d, opts);
  return problem ? [{ key: d, problem }] : [];
}
function validIdsOf(page, rows) {
  const ids = rows.filter((r) => r.pageKey === page && r.deliverableId).flatMap((r) => [r.deliverableId, ...(r.aliasIds || [])].map((id) => statusKey(page, id)));
  return ids.length ? ids : [...new Set(rows.map((r) => r.pageKey))].map((k) => `${k}#…`);
}
function entryProblems(key, entry, byKey, rows, opts) {
  const e = entry && typeof entry === "object" ? entry : {};
  const page = key.includes("#") ? key.slice(0, key.indexOf("#")) : "";
  const id = key.slice(page.length + 1);
  if (id.startsWith(RULE_ATTR_PREFIX)) return ruleEntryProblems(key, e, page, id.slice(RULE_ATTR_PREFIX.length), rows, opts);
  const row = byKey.get(key);
  if (!row) return [{ key, kind: STATUS_ISSUE.unknownId, problem: "names no deliverable of this plan", valid: validIdsOf(page, rows) }];
  if (e.status !== STATUS_WONT_DO && e.status !== STATUS_BUILD) return [{ key, kind: STATUS_ISSUE.status, problem: `status must be \`${STATUS_WONT_DO}\` or \`${STATUS_BUILD}\` (got \`${e.status ?? "(none)"}\`) — \`${STATUS_BUILT_ELSEWHERE}\` addresses one business-rule attribute, \`<pageKey>#${RULE_ATTR_PREFIX}<Attribute>\``, valid: [] }];
  const closedBy = row.na || engineStatusReason(row, opts);
  if (closedBy) return [{ key, kind: STATUS_ISSUE.engineClosed, problem: `is already closed by the engine: ${closedBy}`, valid: [] }];
  if (e.status === STATUS_BUILD) return [];
  return decisionProblems(key, e.decision, opts);
}
// A `built-elsewhere` entry: one business-rule target attribute of the page, built another way (in code, as an
// entity rule) on the USER's decision. The decision must resolve and carry `Decided by: user` with the quote of
// their words — a choice the orchestrator made cannot close a rule the plan owes.
function ruleEntryProblems(key, e, page, attr, rows, opts) {
  const attrs = rows.filter((r) => r.pageKey === page && r.vk?.type === "rule").flatMap((r) => r.vk.names || []);
  if (!attrs.includes(attr)) {
    return [{ key, kind: STATUS_ISSUE.unknownId, problem: "names no business-rule target attribute of this page", valid: attrs.map((a) => statusKey(page, ruleAttrId(a))) }];
  }
  if (e.status !== STATUS_BUILT_ELSEWHERE) return [{ key, kind: STATUS_ISSUE.status, problem: `a business-rule attribute takes \`${STATUS_BUILT_ELSEWHERE}\` (got \`${e.status ?? "(none)"}\`)`, valid: [] }];
  const resolved = decisionProblems(key, e.decision, opts, STATUS_BUILT_ELSEWHERE);
  if (resolved.length || (!opts.decisions && opts.decisionsOptional)) return resolved;
  return userDecision(opts.decisionProvenance, e.decision) ? [] : [{ key, kind: STATUS_ISSUE.decision,
    problem: `\`${e.decision}\` is not the user's own decision — \`${STATUS_BUILT_ELSEWHERE}\` needs a decisions.md entry with \`Decided by: user\` and the \`Quote:\` of their words`, valid: [] }];
}
function decisionProblems(key, decision, { decisions, decisionsOptional }, status = STATUS_WONT_DO) {
  if (typeof decision !== "string" || !/^D\d+$/.test(decision)) return [{ key, kind: STATUS_ISSUE.decision, problem: `\`${status}\` needs its own \`decision\`: a D<N> recorded in decisions.md`, valid: [] }];
  if (!decisions && decisionsOptional) return [];
  if (!decisions) return [{ key, kind: STATUS_ISSUE.decision, problem: `no decisions.md was read, so \`${decision}\` cannot be resolved — plan with \`--out\` into the migration folder that holds decisions.md`, valid: [] }];
  if (!decisions.has(decision)) return [{ key, kind: STATUS_ISSUE.decision, problem: `\`${decision}\` does not resolve to an entry in decisions.md — add it there first`, valid: [] }];
  return [];
}
function relatedStatusIssues(rows, map) {
  const subjects = rowSubjects(rows);
  const hasStatus = (r) => !!r.na || Object.hasOwn(map, statusKey(r.pageKey, r.deliverableId));
  return rows.flatMap((r, i) => {
    if (!subjects[i] || map[statusKey(r.pageKey, r.deliverableId)]?.status !== STATUS_WONT_DO) return [];
    const open = rows.filter((o, j) => j !== i && subjects[j] === subjects[i] && o.deliverableId && !hasStatus(o));
    return open.length ? [{ key: statusKey(r.pageKey, r.deliverableId), kind: STATUS_ISSUE.related, problem: `shares its subject \`${subjects[i]}\` with deliverables that have no status — give each its own (\`${STATUS_WONT_DO}\` with a D<N>, or \`${STATUS_BUILD}\`)`, valid: open.map((o) => statusKey(o.pageKey, o.deliverableId)) }] : [];
  });
}
// Rows whose body PROVABLY lives in another schema, described by a wiring card alone (`card`, no `bodyCard`).
// Only the mechanically provable kinds are flagged: a `mixin:` member (one row, one external body, and the
// analysis contract cards every mixin body) and an `externalRef` method read from a define() dependency.
// `message:` is left out — the counterpart may sit on this same surface, covered by the same card — and so are the
// aggregated `module-dep`/`referenced-module` rows, where many bodies hide behind one key so a single missing
// `bodyCard` proves nothing. For those kinds the two-card rule stays in the analysis prompts; this list is the
// computed floor under it.
//
// The result is two lists, and they differ in strength:
//  • `wiringOnly` — every flagged `mixin:` row and every `externalRef` row whose root is a custom define() dependency
//    (`externalModule`, resolved through the factory's bindings: a parameter paired with one, an alias
//    followed to it, or the dependency's name where the factory binds no such name). This is a
//    PLAN GAP (`planGaps`, ⛔ banner, non-zero exit). The engine has already proved where the body lives, so the
//    missing card is a detected condition, and a detected condition is gated in code, not left to a reader.
//  • `wiringOnlyUnresolved` — every other `externalRef` row: an expression the static reader cannot name
//    (UNRESOLVED_EXTERNAL_REF), a member of this same page (`this.x`), a platform member (`Terrasoft.emptyFn`), a
//    local or a global. None names a module to read a body from, so demanding its card would block on a fact
//    nobody can supply; it stays a ⚠ banner that says so.
// This is the LAST and WIDEST leg. The analysis workflow's `wiringOnlyMixinKeys` (`_workflow-core/behaviour-analysis/
// helpers.mjs`) blocks `mixin:` rows earlier, during the repair round; it cannot see `externalRef`, which the
// analysis inventory does not mark. A manifest that skips or edits that run still meets this gate.
const NO_WIRING_ONLY = Object.freeze({ wiringOnly: [], wiringOnlyUnresolved: [] });
function wiringOnlyKeys(index, stubIndex, rootAlias) {
  const map = plainObject(index);
  if (!Object.keys(map).length) return NO_WIRING_ONLY;
  const isWiringOnly = (key) => {
    const e = map[key];
    return !!e && typeof e === "object" && !!cardRef(e.card) && !cardRef(e.bodyCard);
  };
  // Same scoped-key-first lookup applyBehaviourIndex uses, so both read the same entry for one row.
  const scopedKey = (s, bare) => {
    const name = scopeNameOf(s, rootAlias);
    return name && map[`${name}::${bare}`] ? `${name}::${bare}` : bare;
  };
  const stubKey = (s, st) => scopedKey(s, st.method);
  // Members get the SAME scoped-first-then-bare resolution. `m.key` is now scoped (two pages may declare the same
  // member), so reading it alone stopped matching an index written with the bare `<kind>:<name>` form — and this leg
  // is what prints the wiring-only banner, so it went quiet on exactly the rows it exists for.
  const memberKey = (s, m) => (map[m.key] ? m.key : scopedKey(s, `${m.kind}:${m.item}`));
  const blocking = new Set(), advisory = new Set();
  for (const s of stubIndex) {
    for (const st of s.stubs) {
      if (!st.externalRef) continue;
      (st.externalModule ? blocking : advisory).add(stubKey(s, st));
    }
    for (const m of s.members) if (m.kind === "mixin") blocking.add(memberKey(s, m));
  }
  const wiringOnly = [...blocking].filter(isWiringOnly);
  // one key, two rows (a resolved and an unresolved method under the same bare name): the stronger verdict wins
  return { wiringOnly, wiringOnlyUnresolved: [...advisory].filter((k) => isWiringOnly(k) && !blocking.has(k)) };
}

// planMeta completeness — the `--plan` artifact is INCOMPLETE while any required Overview/Main-scope value is
// still a `<FILL: …>` placeholder. planMeta is declared optional (so `--spec`/default runs don't need it), so
// its absence was never gated: an unfilled plan passed exit 0 with "present verbatim". Surface the missing
// keys so the CLI turns an unfilled `--plan` into a non-zero exit, like the other incompleteness gates.
// Freedom has ONE list-page template, so `listTemplate` is NOT a required `<FILL:>` planMeta value: it
// DEFAULTS to this (see `checklistOpts`), an explicit `planMeta.listTemplate` still overrides. `formTemplate` stays
// required — a genuine multi-way choice (top-area / progress-bar / mini / …).
const DEFAULT_LIST_TEMPLATE = "ListPageV3Template";
const REQUIRED_PLANMETA = ["scope", "environment", "package", "approach", "whatItDoes", "sectionSchema", "formTemplate"];
// on-stand SIGNALS completeness — the ⚠ conditional checks (DCM case / connected processes / printables)
// must be RESOLVED before the plan, not deferred to build (the recurring "faithful to the classic body,
// check later" miss). No new tool is needed — the agent runs the existing ESQ/odata queries and records the
// answers in `manifest.signals`, each key `{ resolved:true, present:<bool>, cases|items|names?:[…] }`. An
// absent/unresolved key makes --plan INCOMPLETE (like planMeta). `present:false` (checked, none) is a VALID
// resolved state — the distinction is "verified none" vs "never checked", exactly like child-page editPage.
// `deduplication` joins them for exactly the same reason: the on-save duplicate check is an
// `asyncValidate` override on `CrtDeduplication.BaseEntityPage`, so it arrives via the base seed chain, counts as
// `fromTemplate`, and is classified as ledger `context` — the page body NEVER shows it, and a migration therefore
// dropped it in total silence. Its answer carries one extra field beyond present/absent:
//   "deduplication": { "resolved": true, "present": true, "names": ["Contact duplicates. Contact name"],
//                      "serviceConfigured": false }
// `present` = this entity HAS an active rule marked use-on-save; `serviceConfigured` = the target stand can
// actually run the Freedom flow. Both are needed because they fail differently: no rule means nothing to lose,
// while a rule + no service means the check silently stops at migration (measured — see mapDedupOnSave).
// `dashboards` items carry `{ id, caption, sourcePackage?, saveInPackage?, migrate? }`. `sourcePackage` is the
// on-stand READ: the package that ships the 7x dashboard today, absent = it is stand data only. The other two
// are DECISIONS with derived defaults - `migrate` true, `saveInPackage` = `!!sourcePackage` - and `true` there
// means the run's own `manifest.targetPackage`, the one package `placement` proved writable.
const SIGNAL_KEYS = ["dcm", "processes", "printables", "dashboards", "deduplication"];
// Is signal `k` still UNRESOLVED? The generic rule is "absent, not an object, or resolved !== true". `deduplication`
// adds ONE field-aware clause, because the key carries two facts and the gate must not pass on half of them: a rule
// IS present but `serviceConfigured` was never recorded is precisely the likely real-world half-answer (an operator
// who ran only the DuplicatesRule query), and letting it exit 0 would ship an approvable plan whose own text says
// "cannot say whether the check survives migration". `present:false` needs no service answer — nothing to lose —
// so the nine `{resolved:true, present:false}` answers stay valid. Own fn so the filter stays a one-liner (Sonar CC).
function signalUnresolved(k, signals) {
  const s = signals[k];
  if (!s || typeof s !== "object" || s.resolved !== true) return true;
  // `s.present` by TRUTHINESS, not `=== true`: a hand-authored `"present": "yes"` must not slip past the
  // service requirement into the mapper's "serviceConfigured unrecorded" branch — that is the same half-answered
  // plan this clause exists to block. The mapper reads `present` the same way.
  if (k === "deduplication" && s.present && typeof s.serviceConfigured !== "boolean") return true;
  // `dashboards` present with an EMPTY list is a half answer, not a resolved one: "this section has 7x
  // dashboards" and "here are none of them" cannot both be true. Left through, the plan reads "0 to migrate"
  // under a signal that says there are some, and the checklist emits no dashboards rows at all - so the run
  // silently drops exactly what the signal was added to catch. "Checked, none found" is `present: false`.
  if (k === "dashboards" && s.present && !(Array.isArray(s.items) && s.items.length)) return true;
  return false;
}
// PLACEMENT completeness — can the target app actually HOST the section? A run once cleared every gate above,
// built five pages, and only then discovered that `create-app-section` cannot run at all: the owning app was an
// install-time wrapper with NO primary package, its one package was locked, and the editable target package was
// not in the app's composition. None of the three is derivable from the page bodies, and `targetPackage` alone
// proves only that SOME package is writable — not that the APP can register a menu section into it.
// Creatio puts a section created through `create-app-section` into the APP'S CURRENT PACKAGE, never into a package
// the caller names: the app's `Current` package when it is editable, else its editable primary package, else
// another editable package of the app, else a new package. clio's `package-name` only refuses, read-only and before
// any change, when that package is not the one named. So a menu-registered Freedom section is possible only when
// the package Creatio will use (`sectionPackageOf`) IS the target package. Everything else is a decision, not a
// fallback — recorded here so it is made at plan time.
//   "placement": {
//     "targetPackageEditable":     { "resolved": true, "value": true,  "evidence": "InstallType 0; every layer isClientEditable:true" },
//     "application":               { "resolved": true, "code": "UsrTasksApp" | null },
//     "currentPackage":            { "resolved": true, "name": "UsrTasks" | null, "editable": true }, // the app's `Current` link; null when none
//     "primaryPackage":            { "resolved": true, "name": "UsrTasks" | null, "editable": true },
//     "targetPackageInApplication":{ "resolved": true, "value": true },
//     "sectionHost":               { "resolved": true, "mode": "existing-app" | "new-app" | "pages-only-no-menu" | "existing-section" | "section-host",
//                                    "listPage": "Contracts_ListPage", "formPage": "Contracts_FormPage" } } // the two page names: existing-section only
const PLACEMENT_KEYS = ["targetPackageEditable", "application", "currentPackage", "primaryPackage", "targetPackageInApplication", "sectionHost"];
// `existing-app` — register into the app that already owns the entity (the only mode that needs the package
// Creatio will use to BE the target package). `new-app` — the build creates its own Freedom app first (the answer when the owning app is a
// vendor/install wrapper). `pages-only-no-menu` — pages ship, the section is deliberately NOT registered; a
// legitimate outcome, but an APPROVED one, never a silent fallback: the whole point of this gate is that the
// missing menu entry is a plan decision, not a surprise found two hours into a build. `existing-section` — a
// Freedom section for this object is already in the menu and the user chose to extend it: nothing is registered,
// the Classic customizations land as extensions of that section's own list and form pages in the target package.
const SECTION_HOST_MODES = ["existing-app", "new-app", "pages-only-no-menu", EXISTING_SECTION_MODE, SECTION_HOST_MODE];
// The placement facts, checked. Pure in `manifest`; returns the human-readable blockers (empty = clear), so the
// CLI can gate `--plan` on it exactly like planMeta/signals. Order matters: unresolved keys are reported first
// and stop there, because a rule evaluated over a missing fact would just invent a verdict.
export function placementIssues(manifest, { processPage = false } = {}) {
  const p = placementOf(manifest);
  const has = (k) => isResolvedFact(p, k);
  const required = requiredPlacementKeys(p, { processPage });
  const unresolved = required.filter((k) => !has(k));
  if (unresolved.length) {
    return unresolved.map((k) => `placement.${k} not resolved — record it in manifest.placement as { "resolved": true, … } (a verified "no"/null is a valid answer; "never checked" is not)`);
  }
  const issues = [];
  const target = typeof manifest.targetPackage === "string" ? manifest.targetPackage.trim() : "";
  // (1) Nothing can be built into a locked package — this one holds in EVERY mode, so it is checked first and
  // independently of the section-host decision.
  if (p.targetPackageEditable.value !== true) {
    issues.push(`placement.targetPackageEditable is not true — target package '${target || "(unset)"}' cannot receive design-time writes, so NO page can be built there. Pick an editable package (or create one) before this plan is approvable.`);
  }
  if (!required.includes("sectionHost")) return issues;
  const mode = p.sectionHost.mode;
  if (!SECTION_HOST_MODES.includes(mode)) {
    issues.push(`placement.sectionHost.mode '${mode}' is not one of ${SECTION_HOST_MODES.join(" / ")}`);
    return issues;
  }
  // (2) The `existing-app` contract, stated as the three things `create-app-section` actually needs.
  if (mode === "existing-app") issues.push(...existingAppIssues(p, target));
  if (mode === EXISTING_SECTION_MODE) issues.push(...existingSectionIssues(p.sectionHost, manifest.planMeta));
  if (mode === SECTION_HOST_MODE) issues.push(...sectionHostIssues(p.sectionHost, manifest.planMeta), ...reuseChoiceIssues(p.sectionHost, manifest.planQuestions));
  issues.push(...parallelSectionIssues(manifest.planMeta, mode));
  return issues;
}
const placementOf = (manifest) => manifest.placement && typeof manifest.placement === "object" ? manifest.placement : {};
// The run's project-conventions facts (`conventionFacts`: the block, its blockers, the GUID index): the ROOT
// manifest's, inherited WHOLE by every fold — a fold's child bundle carries neither the block nor the module bodies.
const runConventionsOf = (manifest, opts = {}) => opts.inheritedConventions || conventionFacts(manifest);
// A fold that finds a block on its own child bundle ignores it — the root's holds for the whole tree — and says so, so
// an answer recorded in the wrong place blocks the plan instead of vanishing.
const ownConventionsBlockers = (manifest, opts = {}) => (opts.inheritedConventions && manifest?.projectConventions != null
  ? [`projectConventions on the child bundle of '${opts.scopeSchema || "a sub-page"}' is ignored — a sub-page uses the root manifest's block; record the answer there and remove it from the child bundle`]
  : []);
// The keys of a manifest's `qualityThresholds`, which nothing reads: the limits are clio's page lint's.
function ignoredQualityThresholdsOf(manifest) {
  const given = manifest?.qualityThresholds;
  return given && typeof given === "object" && !Array.isArray(given) ? Object.keys(given) : [];
}
// The record-id lists of several runs as one, by id in first-seen order, each id with every path that holds it.
function mergeRecordIds(lists) {
  const byGuid = new Map();
  for (const { guid, paths } of lists.flat()) byGuid.set(guid, [...new Set([...(byGuid.get(guid) || []), ...paths])]);
  return [...byGuid].map(([guid, paths]) => ({ guid, paths }));
}
const isResolvedFact = (p, k) => !!p[k] && typeof p[k] === "object" && p[k].resolved === true;
// `existing-section` registers nothing and creates no app, so the owning app's facts do not bear on it: only the
// target package and the host decision are required. The ONE source for both the gate above and the keys the
// plan's placement banner asks for — a banner listing keys the gate does not need sends the agent after answers
// nobody reads.
const EXISTING_SECTION_PLACEMENT_KEYS = ["targetPackageEditable", "sectionHost"];
const PROCESS_PAGE_PLACEMENT_KEYS = ["targetPackageEditable"];
// A process page is opened by its process step, never from a section or an app menu: nothing hosts it.
function requiredPlacementKeys(p, { processPage = false } = {}) {
  if (processPage) return PROCESS_PAGE_PLACEMENT_KEYS;
  return isResolvedFact(p, "sectionHost") && [EXISTING_SECTION_MODE, SECTION_HOST_MODE].includes(p.sectionHost.mode) ? EXISTING_SECTION_PLACEMENT_KEYS : PLACEMENT_KEYS;
}
// The `parallelSection` contract. A parallel section is a NEW app and section built next to an EXISTING Freedom
// section, so it needs both the 'new-app' host and `freedomExists`. Without `freedomExists` the flag is dropped by
// `isParallelSection` and the plan quietly renders as a plain Rebuild with no parallel-section banner — so it is a
// blocker, not a no-op.
function parallelSectionIssues(planMeta, mode) {
  if (planMeta?.parallelSection !== true) return [];
  const issues = [];
  if (mode !== "new-app") {
    issues.push(`planMeta.parallelSection is true but placement.sectionHost.mode is '${mode}' — a parallel section is a new app and section over the same object; set the mode to 'new-app'.`);
  }
  if (planMeta.freedomExists !== true) {
    issues.push("planMeta.parallelSection is true but planMeta.freedomExists is not true — a parallel section is built next to an EXISTING Freedom section; without one the plan would be a plain Rebuild. Set planMeta.freedomExists: true, or drop parallelSection when no Freedom section exists.");
  }
  return issues;
}
// The `existing-section` contract. The plan targets two pages that already exist, so it must name them, and the
// main-scope Call must be a reconcile: an extension of an existing page is never a rebuild.
function existingSectionIssues(host, planMeta) {
  const issues = [];
  const blank = (v) => typeof v !== "string" || v.trim() === "";
  if (blank(host.listPage) || blank(host.formPage)) {
    issues.push("placement.sectionHost.mode is 'existing-section' but sectionHost.listPage / sectionHost.formPage are not both named — record the existing section's list and form page schema names (from list-pages / list-entity-client-schemas), the pages this plan extends.");
  }
  if (planMeta?.freedomExists !== true) {
    issues.push("placement.sectionHost.mode is 'existing-section' but planMeta.freedomExists is not true — extending an existing section is a reconcile of its pages; set planMeta.freedomExists: true.");
  }
  return issues;
}
// The `section-host` contract: the existing record page it reuses, the read of the object's existing section records
// (an empty list is a read that found none), and a reused record only from that list.
const SECTION_HOST_FIX = "record it under placement.sectionHost";
function sectionRecordIssues(records) {
  if (!Array.isArray(records)) {
    return [`placement.sectionHost.mode is '${SECTION_HOST_MODE}' but sectionHost.sectionRecords is not a list — read the object's section records (SysModule with this object's Code, each with the package of the data binding that carries it and the pages it opens) and ${SECTION_HOST_FIX}.sectionRecords; [] is the answer when there is none`];
  }
  return records.flatMap((r, i) => sectionRecordEntryIssues(r, `placement.sectionHost.sectionRecords[${i}]`));
}
// A package name that says "no package" is no package: the record's owner is then unknown, which is `package: null`
// with the record's creation, so the plan never presents a record no binding carries as one nobody owns. Matched on
// the leading words, so a note after them ("none (orphan)", "no data binding on this stand") is refused too, while a
// package whose name only starts with such letters ("NoneSuch") is not.
const NO_PACKAGE_WORDS = [/^(none|null|n\/a|-+|unknown|orphan|stand-only)(?!\w)/i, /^no\s+(data\s+)?(package|binding)(?!\w)/i];
const saysNoPackage = (name) => {
  const lead = name.trim().replace(/^\(\s*/, "");
  return NO_PACKAGE_WORDS.some((re) => re.test(lead));
};
// A row read with the package of the data binding that carries it: `id`, and `package` named or `null`.
const isBoundRowRead = (r) => !!r && typeof r === "object" && !Array.isArray(r) && !blank(r.id) && (r.package === null || !blank(r.package));
// A `package` that says there is none: a row no data binding carries is `package: null`, its owner unknown.
function noPackageWordIssues(r, at, more = "") {
  return r.package !== null && saysNoPackage(r.package)
    ? [`${at}.package is '${r.package}' — a row no data binding carries has \`package: null\`${more}; its owner is unknown, not "none"`] : [];
}
function sectionRecordEntryIssues(r, at) {
  if (!isBoundRowRead(r)) {
    return [`${at} needs \`id\` and \`package\` — the section record and the package of the data binding that carries it (\`null\` when no binding carries it)`];
  }
  const issues = [...noPackageWordIssues(r, at, " and its `createdOn` (the SysModule CreatedOn, `null` when it cannot be read)")];
  if (r.package === null && r.createdOn === undefined) {
    issues.push(`${at} is carried by no data binding (\`package: null\`) but has no \`createdOn\` — read the SysModule CreatedOn (and, when it falls in a package install, name it in \`createdDuring\`); \`null\` when it cannot be read`);
  }
  for (const page of ["listPage", "formPage"]) {
    if (typeof r[page] === "string" && GUID_RE.test(r[page].trim())) {
      issues.push(`${at}.${page} is a bare UId — name the page the record opens (its schema name); a page whose schema is not on this stand is named with " (no schema on this stand)"`);
    }
  }
  return issues;
}
function sectionHostIssues(host, planMeta) {
  const issues = [];
  if (blank(host.formPage)) {
    issues.push(`placement.sectionHost.mode is '${SECTION_HOST_MODE}' but sectionHost.formPage is not named — record the existing Freedom record page that becomes the section card; ${SECTION_HOST_FIX}.formPage`);
  }
  if (planMeta?.freedomExists !== true) {
    issues.push(`placement.sectionHost.mode is '${SECTION_HOST_MODE}' but planMeta.freedomExists is not true — the section host reuses an existing Freedom record page; set planMeta.freedomExists: true.`);
  }
  issues.push(...sectionRecordIssues(host.sectionRecords), ...entityRowIssues(host.entityRow));
  const ids = Array.isArray(host.sectionRecords) ? host.sectionRecords.map((r) => r?.id) : [];
  if (!blank(host.reuseSectionRecord) && !ids.includes(host.reuseSectionRecord)) {
    issues.push(`placement.sectionHost.reuseSectionRecord '${host.reuseSectionRecord}' is not one of sectionHost.sectionRecords — only a listed record, whose question the user answered, may be re-pointed`);
  }
  return issues;
}
// The object's SysModuleEntity row, which the section registration needs and which a package may already bind:
// `{ id, package }`, `package: null` when no binding on this stand carries it, and `entityRow: null` when the object
// has no such row yet. Read before the plan, because binding a row another package binds makes two packages carry it.
function entityRowIssues(row) {
  if (row === null) return [];
  if (row === undefined) {
    return [`placement.sectionHost.mode is '${SECTION_HOST_MODE}' but sectionHost.entityRow is not recorded — read the object's SysModuleEntity row and the package of the data binding that carries it, and ${SECTION_HOST_FIX}.entityRow as { "id": "<SysModuleEntity Id>", "package": "<package>" | null }; null when the object has no such row`];
  }
  if (!isBoundRowRead(row)) {
    return ["placement.sectionHost.entityRow needs `id` and `package` — the SysModuleEntity row and the package of the data binding that carries it (`null` when no binding carries it)"];
  }
  return noPackageWordIssues(row, "placement.sectionHost.entityRow");
}
// A section record is re-pointed only on the user's answer: its `section-record:<id>` entry in `manifest.planQuestions`
// carries a D<N> (who answered) and `choice: "reuse"` (what they chose). The ids so chosen, in list order.
function reuseChoices(planQuestions) {
  return (Array.isArray(planQuestions) ? planQuestions : [])
    .filter((e) => typeof e?.id === "string" && e.id.startsWith(SECTION_RECORD_PREFIX) && e.choice === "reuse" && !blank(e.answer))
    .map((e) => e.id.slice(SECTION_RECORD_PREFIX.length));
}
// `sectionHost.reuseSectionRecord` may restate the choice but never decide it: a value the answers do not choose is
// refused, and one section can re-point one record at most.
function reuseChoiceIssues(host, planQuestions) {
  const chosen = reuseChoices(planQuestions);
  const issues = chosen.length > 1 ? [`more than one section record is answered \`choice: "reuse"\` (${chosen.join(", ")}) — one section re-points one record at most`] : [];
  const id = blank(host.reuseSectionRecord) ? null : host.reuseSectionRecord;
  if (id && !chosen.includes(id)) {
    issues.push(`placement.sectionHost.reuseSectionRecord '${id}' is not what the user chose — its question \`section-record:${id}\` must be answered with \`choice: "reuse"\`; drop reuseSectionRecord to register a new section record`);
  }
  return issues;
}
// The section-host facts the renderers read. `null` in any other mode.
function sectionHostCardOf(host, planQuestions) {
  if (host?.mode !== SECTION_HOST_MODE) return null;
  const chosen = reuseChoices(planQuestions);
  return { formPage: host.formPage ?? null, listPage: host.listPage ?? null, code: host.code ?? null,
    rebuildCard: host.rebuildCard === true,
    sectionRecords: Array.isArray(host.sectionRecords) ? host.sectionRecords.filter((r) => r && typeof r === "object") : [],
    entityRow: host.entityRow && typeof host.entityRow === "object" ? host.entityRow : null,
    reuseSectionRecord: chosen.length === 1 ? chosen[0] : null };
}
// The engine's `section-record:<id>` questions of a section-host run, one per listed record.
function sectionRecordQuestions(manifest) {
  const host = sectionHostCardOf(manifest.placement?.sectionHost, manifest.planQuestions);
  if (!host) return [];
  const ctx = { listPage: host.listPage, formPage: host.formPage, targetPackage: manifest.targetPackage };
  return host.sectionRecords.filter((r) => r && !blank(r.id)).map((r) => sectionRecordQuestion(r, ctx));
}
// The package Creatio will put a new section of the app into, as far as the recorded facts can predict it: the app's
// `Current` package when it is editable (a `Current` link on a locked package is ignored), else its editable primary
// package. `null` when neither — Creatio would then pick another editable package of the app or create a new one,
// and the migration cannot name that package in advance. Editable = `SysPackage.Maintainer` equals the `Maintainer`
// system setting AND `InstallType` 0.
function sectionPackageOf(p) {
  if (p.currentPackage?.name && p.currentPackage.editable === true) return { name: p.currentPackage.name, role: "current" };
  if (p.primaryPackage?.name && p.primaryPackage.editable === true) return { name: p.primaryPackage.name, role: "primary" };
  return null;
}
// The `existing-app` half of `placementIssues`, extracted so that function stays under Sonar's
// cognitive-complexity budget. Each failure names the alternative modes, because "this app cannot host it" is not
// a dead end — it is the fork.
function existingAppIssues(p, target) {
  const issues = [];
  const alt = "Either the user makes the target package the app's current package in the Application Hub and these facts are re-recorded, or switch placement.sectionHost.mode to 'new-app' (the build creates its own Freedom app), to 'pages-only-no-menu' (ship the pages without a menu entry), or — when a Freedom section for this object is already in the menu — to 'existing-section' (extend that section's pages, register nothing). Never change the app's package composition on your own.";
  if (!p.application.code) {
    issues.push(`placement.sectionHost.mode is 'existing-app' but placement.application.code is null — there is no app to register the section into. ${alt}`);
  }
  const host = sectionPackageOf(p);
  if (!host) {
    issues.push(`placement.sectionHost.mode is 'existing-app' but app '${p.application.code || "(none)"}' has NO editable current package and NO editable primary package — Creatio would put the section into another package of the app or a new one, so create-app-section with package-name '${target || "(unset)"}' would refuse. ${alt}`);
  } else if (target && host.name !== target) {
    issues.push(`placement.sectionHost.mode is 'existing-app' but Creatio would put the section into the app's ${host.role} package '${host.name}', not the target package '${target}' — create-app-section with package-name '${target}' would refuse. ${alt}`);
  }
  return issues;
}
// ONE opts object for every row-rendering entry point (`--checklist`, `--verify`, the plan/spec renderers) and
// for the sub-page folds. `--checklist` and `--verify` building their own risks a thinner verify one
// (no targetPackage / planMetaMissing / signalsMissing / isMiniPage / isChildPage): they agree only for as long
// as no row helper reads the gap, and the first helper that did would silently render two different row sets.
// Pure in `manifest` + the run flags, so it can be built BEFORE the fold and shared with every sub-page.
export function checklistOpts(manifest, opts = {}) {
  const blank = (v) => v == null || String(v).trim() === "";
  // default the single-valued `listTemplate` (see DEFAULT_LIST_TEMPLATE) so the plan never shows a
  // `<FILL: list template>` for it; an explicit `planMeta.listTemplate` still wins. Both `planMetaMissing` and the
  // renderers read this normalized `pm`, so the Main-scope/Overview row and the missing-key gate see the default.
  const pm0 = manifest.planMeta || {};
  const pm = blank(pm0.listTemplate) ? { ...pm0, listTemplate: DEFAULT_LIST_TEMPLATE } : pm0;
  // A nested run's manifest is the CHILD bundle, which carries no `signals` of its own — the on-stand answers are
  // supplied ONCE on the root manifest (one stand check covers the whole surface), exactly like `behaviourIndex`
  // and `targetPackage`. So the RUN-level answers are inherited via `opts.inheritedSignals` and a sub-bundle's own
  // key still wins. Without this every fold saw `{}` and every signal-driven row silently vanished below the root.
  const signals = { ...plainObject(opts.inheritedSignals), ...plainObject(manifest.signals) };
  // A page only a process step opens (see process-page.mjs) has no section or list page: the section's plan values, the
  // section-level on-stand signals and the section host do not apply to it.
  const processPage = !isNestedFold(opts) && isProcessOnly(processKindOfManifest(manifest));
  // The run's project conventions, read once: a fold inherits the root's, the root parses its constants modules.
  const conventions = runConventionsOf(manifest, opts);
  return {
    // Planning decisions are recorded once on the root manifest and reach every folded page, like `signals`.
    // ...and the rule attributes a user's later answer closes (`Closes:` in decisions.md), read at the root only.
    deliverableStatus: { ...plainObject(opts.inheritedDeliverableStatus), ...answeredRuleStatuses(opts.decisionRecords), ...plainObject(manifest.deliverableStatus) },
    decisions: opts.decisions instanceof Map ? opts.decisions : null,
    // Who decided each decisions.md entry (`Decided by:` and `Quote:`), read once at the root and handed to every
    // fold: a `built-elsewhere` rule status stands only on the user's own decision.
    // Null when this call read no decisions.md, so the root result's copy is used instead.
    decisionProvenance: opts.decisionProvenance || (opts.decisionRecords ? provenanceById(opts.decisionRecords) : null),
    // The object-wide changes the user approved (`Approves:` in decisions.md), `{ "entity-rule:<Entity>.<Attr>": "D<N>" }`:
    // `--verify` accepts an unplanned rule on the object only under one of them.
    objectWideApprovals: opts.objectWideApprovals || (opts.decisionRecords ? approvedObjectWide(opts.decisionRecords) : null),
    decisionsOptional: opts.decisionsOptional === true,
    // Root-only: the coverage check before the first dispatch reads it for the whole run.
    decisionsWithoutDeliverable: Array.isArray(manifest.decisionsWithoutDeliverable) ? manifest.decisionsWithoutDeliverable : [],
    // The D<N> a plan question's answer names: the plan shows the question it answers, so it is accounted for.
    planQuestionAnswers: planQuestionAnswers(manifest.planQuestions),
    template: manifest.template,
    targetPackage: manifest.targetPackage,
    // The package create-app made, recorded after scaffolding: `--verify` compares built pages against it
    // (`packageNameOf`) while the plan's rows keep the target as approved.
    createdPackage: manifest.createdApp?.primaryPackage ?? null,
    planMeta: pm,
    planMetaMissing: REQUIRED_PLANMETA.filter((k) => !(processPage && k === "sectionSchema"))
      .filter((k) => k === "formTemplate" ? formTemplateMissing(pm, manifest) : blank(pm[k])),
    signals,
    signalsMissing: processPage ? [] : SIGNAL_KEYS.filter((k) => signalUnresolved(k, signals)),
    placementBlockers: placementIssues(manifest, { processPage }),
    processPage,
    // PROJECT CONVENTIONS (conventions.mjs) — gated like placement, and inherited by every fold like the signals.
    projectConventions: conventions.conventions,
    // the ROOT run gates on them; a fold inherits facts the root already gated
    conventionsBlockers: opts.inheritedConventions ? [] : conventions.issues,
    // CODE QUALITY (quality.mjs) — the record ids the project's constants modules hold, which make a hard-coded copy of
    // one a blocking finding. clio's page lint sets its own limits, so a root manifest's `qualityThresholds` is noted.
    ignoredQualityThresholds: opts.inheritedConventions ? [] : ignoredQualityThresholdsOf(manifest),
    constantsGuids: [...(conventions.guidIndex?.keys() || [])],
    // The placement keys this run's gate requires, so the banner asks for exactly those (see requiredPlacementKeys).
    placementKeys: requiredPlacementKeys(placementOf(manifest), { processPage }),
    // The DECIDED host mode, or null when placement was never recorded. Read by the renderer so the
    // `Navigable section registered` deliverable is emitted only when a menu entry is actually planned — an
    // approved `pages-only-no-menu` run must not carry a row it deliberately will never satisfy.
    sectionHostMode: manifest.placement?.sectionHost?.mode ?? null,
    // The existing section's pages an `existing-section` plan extends; null in every other mode.
    existingSection: existingSectionPages(manifest.placement?.sectionHost),
    sectionHostCard: sectionHostCardOf(manifest.placement?.sectionHost, manifest.planQuestions),
    // The app the section is registered INTO, published so the build side never has to guess one. In the run this
    // exists for, the agent doing the registration had no application code in front of it and invented one off the
    // stand — against an app that could not host a section at all.
    applicationCode: manifest.placement?.application?.code ?? null,
    isMiniPage: !!opts.isMiniPage,
    isChildPage: !!opts.isChildPage,
  };
}
// An `existing-section` form page keeps its own template, so there is no template to choose.
function formTemplateMissing(pm, manifest) {
  const blank = (v) => v == null || String(v).trim() === "";
  const host = manifest.placement?.sectionHost;
  const keepsTemplate = host?.mode === EXISTING_SECTION_MODE || reusesCard({ sectionHostMode: host?.mode, sectionHostCard: sectionHostCardOf(host, manifest.planQuestions) });
  return !keepsTemplate && blank(pm.formTemplate) && blank(manifest.template);
}
function existingSectionPages(host) {
  if (host?.mode !== EXISTING_SECTION_MODE) return null;
  return { listPage: host.listPage ?? null, formPage: host.formPage ?? null };
}
// A SUB-page's checklist opts. Deliberately NOT the parent's threaded through: with the parent's planMeta the
// child's `Form template` row expects the PARENT's template (a mismatch nobody can ever fix), and a truthy
// `sectionSchema` gives every sub-page its own `Navigable section registered` row and a whole `List page` group.
// So planMeta is REPLACED, not extended: `formTemplate` is this page's OWN target and a null one emits NO
// template row at all, `sectionSchema`/`listTemplate` are gone.
// `targetPackage` comes from the FOLD CONTEXT, not from the spread: at depth >= 2 the spread's copy came from the
// child bundle's own manifest (which declares none), so the `placement` row simply stopped being emitted for every
// grandchild — the gate did not fail, it ceased to exist, and the `placement` row published `targetPackage: null`.
function subPageOpts(foldCtx, pageKey, formTemplate, flags = {}) {
  return {
    ...foldCtx.checklistOpts,
    targetPackage: foldCtx.targetPackage,
    pageKey,
    template: formTemplate || null,
    planMeta: formTemplate ? { formTemplate } : {},
    isChildPage: !!flags.isChildPage,
    isMiniPage: !!flags.isMiniPage,
  };
}
// `child:<Entity>` — a ROLE key, not a schema name: a root form page has no schema name in the result and a
// `reuseFreedomPage` child has none at all. Two related lists opening the SAME entity get `@<Via>` so their keys
// stay distinct in the table; the root splice still collapses them when they resolve to one physical page.
// This is only the PROVISIONAL (base) key: it can see one sibling list, while the key it produces is a GLOBAL
// identifier (it keys `--built.pages`, the evidence ids, the checklist groups and the verify ctx cache). Two DIFFERENT
// physical child pages under DIFFERENT parents that share an entity name would both land on `child:<Entity>` and
// one built page would close both pages' rows. The FINAL key is claimed in the root-level walk that also dedupes
// (`assignPageKeys`, designspec.mjs), where every node in the tree is visible.
function childPageKeys(childPages) {
  const seen = new Set(), dup = new Set();
  for (const c of childPages) { if (seen.has(c.entity)) { dup.add(c.entity); } seen.add(c.entity); }
  return (c) => `child:${c.entity}` + (dup.has(c.entity) ? `@${c.via}` : "");
}
// Publish a page node. `pageKeyBase` is the provisional key, `pageKeyAlt` the disambiguator the root walk appends
// when a DIFFERENT physical page already claimed that base, `pageDedupeId` the physical identity (the same page
// reached twice — a diamond — must collapse to ONE key), and `pageRowsFor` the row factory the root walk re-runs
// under the final key. Rows are also rendered EAGERLY under the base key, so `!node.pageRows` keeps meaning
// "this node publishes no page key at all" for the callers that test it.
function publishPage(node, baseKey, alt, dedupeId, rowsFor) {
  node.pageKeyBase = baseKey;
  node.pageKeyAlt = alt || null;
  node.pageDedupeId = dedupeId;
  node.pageRowsFor = rowsFor;
  node.pageKey = baseKey;
  node.pageRows = rowsFor(baseKey);
}
// The per-page facts the root plan reads off a folded sub-page: the data it writes when it opens, the base tabs it
// leaves behind (the plan and the report name the page for both), and the facts the plan-time detectors read. Every
// fold site carries them the same way.
function carryPageFacts(node, res) {
  node.writesOnOpen = res.changeSet?.writesOnOpen;
  node.baseTabsNotMigrated = res.changeSet?.baseTabsNotMigrated;
  node.planSignals = res.changeSet?.planSignals;
}
// Fold each child page (recursive sub-migration) via foldSubPage, writing the mapping onto each childPages entry.
// isChildPage → child-scoped rendering (few-fields modal nudge, no section-level Print/Process). Extracted for CC.
function foldChildPages(childPages, childSchemas, foldCtx) {
  const keyOf = childPageKeys(childPages);
  for (const c of childPages) foldOneChildPage(c, keyOf(c), childSchemas, foldCtx);
}
// A child that is NOT rebuilt here still publishes its page key when it owes a deliverable — with a GATED row.
// A reuse child owes the RelatedPage binding; a child whose Classic page exists (or was never verified) owes the
// whole page. A child verified to have NO separate page, one behind an approved SECTION BOUNDARY (its
// Classic card stays Classic, so this plan builds nothing for it), one already mapped higher on this branch (cycle)
// and one whose bundle failed to parse owe nothing that a built-page check could close, so they publish no key at
// all and keep only the parent's identity row — a gated row there would be a permanent false red, and the last two
// are PLAN-completeness failures the structure gate already blocks on (a different class from "my build is missing").
function publishUnfoldedChild(c, pageKey, foldCtx) {
  if (typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage) {
    publishPage(c, pageKey, c.reuseFreedomPage, `reuse::${c.reuseFreedomPage}`, (k) => reuseChildGroups(k, c, foldCtx.checklistOpts));
    return;
  }
  if (!childPageIssue(c)) return;
  // Nothing was folded, so the only physical identity available is the base key itself — two unresolved children
  // that reach the SAME base key stay one entry, exactly as before. The disambiguator is the detail it opens from.
  publishPage(c, pageKey, c.via, `unresolved::${pageKey}`, (k) => unresolvedChildGroups(k, c, foldCtx.checklistOpts));
}
// The needsDecision kinds that represent REAL ported logic (as opposed to widget / registry / cosmetic / placement
// advisories) — tells a formless INLINE-GRID child (0 fields but real logic to port) from an EMPTY one.
const LOGIC_BEARING_KINDS = new Set([...IMPERATIVE_MEMBER_KINDS, "attribute-dependency", "rule", "entity-filter", "method"]);
function foldOneChildPage(c, pageKey, childSchemas, foldCtx) {
  // Reuse of an existing Freedom form page: there is no rebuild, so do NOT fold the Classic child tree even if a
  // bundle happens to be supplied — folding it would re-introduce the recursion the disposition exists to close.
  if (typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage) return publishUnfoldedChild(c, pageKey, foldCtx);
  // THE SECTION BOUNDARY, and the reason this ticket exists: the child's page is NOT FOLDED. No recursive
  // sub-migration, so no sub-run gate, so no `c.childBlocked` — and `migrate.mjs`'s `filter(c => c.childBlocked)`
  // cannot see a page this plan is not migrating. A 3.3 MB fold of another section's card would otherwise be mandatory, and
  // ONE of that card's own merge warnings was enough to ⛔ the parent plan for work nobody had asked for.
  // Checked AFTER `reuseFreedomPage` on purpose: if the child already ships a Freedom form, reuse is the better
  // answer (the related list opens Freedom rather than staying on Classic), and it owes a binding row this does not.
  // Routed through `publishUnfoldedChild`, which publishes NOTHING here — `childPageIssue` resolves the boundary, so
  // it falls out with no page key, exactly like a verified `editPage: false`. No units, no checklist gate, no verify
  // row: nothing about this child can be reported MISSING, because nothing about it is a deliverable.
  if (boundaryChild(c)) return publishUnfoldedChild(c, pageKey, foldCtx);
  const key = [c.editPage, c.entity, c.entity && c.entity + "Page"].find((k) => k && childSchemas[k]);
  if (!key) return publishUnfoldedChild(c, pageKey, foldCtx);
  const f = foldSubPage(key, childSchemas, foldCtx, { isChildPage: true, statusPageKey: pageKey });
  if (f.status === "cycle") { c.cyclic = true; return; }   // mapped higher on this branch
  if (f.status === "error") { c.specError = f.error; return; } // malformed child manifest — keep the listed row
  const res = f.res;
  c.spec = res.designSpec;
  c.detailBlocks = detailFeatureBlocks(res.changeSet || {}); // its related lists' features, rendered with its grandchildren
  c.changeSet = pageTextsOf(res.changeSet);
  c.recordIds = res.recordIds; c.conventionsBlockers = res.conventionsBlockers; // carried up to the root's plan
  c.processStarts = res.processStarts; // the processes it starts, followed by the root run
  c.mappedEntity = res.entity;
  c.resolvedFrom = key;
  // field count / tabs / details drive the child's template choice (Main scope + the child recommendation must
  // agree): < 15 flat inputs → Mini page; otherwise (>= 15, or tabs/related-lists) → the Grid page template.
  c.fieldCount = countFormFields(res.changeSet?.viewConfigDiff);
  // `isTabOp` (the SHARED tab-type list), not a local literal, so the fold and the design spec agree on which child
  // has tabs and `childTemplateChoice` recommends the grid template for it.
  c.hasTabs = (res.changeSet?.viewConfigDiff || []).some(isTabOp);
  c.nDetails = (res.changeSet?.details || []).length + (res.changeSet?.standardFeatures || []).filter((s) => s.uiShape === "list").length;
  // a cleanly-folded child with NO form fields, tabs or sub-details is NOT a form page: it is an
  // inline-editable grid / logic-only schema (a ConfigurationGrid detail — editing is inline in the related-list
  // rows; the body is only an attribute lookup-filter + column-render methods). Distinguished from a skeletal / bad
  // bundle by whether it carries behaviour. Marked so the plan does not mislabel it `Rebuild (child) → form page`
  // with an EMPTY Layout; the unit still publishes below — its checklist rows ARE the logic to port.
  if (c.fieldCount === 0 && !c.hasTabs && c.nDetails === 0) {
    // "Behaviour" here means REAL ported logic (methods, imperative members, business rules) — NOT any needsDecision:
    // `needsDecision` is a catch-all that also carries widget / registry / cosmetic / placement advisories, and a
    // 0-field child whose only decision is such noise is a bad/empty bundle (`empty` → ⚠ verify), not an inline grid.
    const hasBehaviour = (res.changeSet?.handlerStubs?.length || 0) > 0
      || (res.changeSet?.needsDecision || []).some((d) => LOGIC_BEARING_KINDS.has(d.kind));
    c.formless = hasBehaviour ? "inline-grid" : "empty";
    // Inline grid → no form page, so the plan shows only its LOGIC (Business rules / ⚠ Custom methods / ⚠ Other
    // declared logic), not a form-page mapping. Render that logic-only spec here (renderChild prefers c.logicSpec).
    if (c.formless === "inline-grid") c.logicSpec = renderDesignSpec(res, { embedded: true, logicOnly: true });
  }
  c.childPages = res.childPages || [];     // carry resolved grandchildren up for recursive embedding
  c.grandChildren = c.childPages.length;
  c.childBlocked = !!res.gate?.blocked;    // a nested child's spec is valid only if it cleared its OWN gates
  c.childReasons = res.gate?.reasons || [];
  c.childStructIncomplete = !!(res.structure && !res.structure.complete);
  c.childCoverage = res.coverage || null;   // the child's own member ledger — aggregated into the parent's gate
  c.treeCyclic = !!res.treeCyclic;
  c.stubScope = stubScope("child page", key, res.changeSet, res.changeSet?.standardMethodsFiltered);
  carryPageFacts(c, res);
  // Grandchildren only. The nested run's own index opens with ITS main-page scope — the very rows just captured
  // above as `c.stubScope` — so carrying the whole array would list every child page twice.
  c.childStubScopes = (res.stubIndex || []).slice(1);
  // This child's OWN checklist rows, derived from ITS ChangeSet — the whole point of the page-scoped gate: the
  // parent's row set never sees this page's counts, and this page's counts can never be closed by the parent's
  // components. Its expected template comes from the SHARED child-template rule, so the row the agent must
  // satisfy names the very schema the recommendation banner told it to build on. Dedupe on the RESOLVED schema
  // key: the memo hands the same `res` to every parent referencing this page.
  const childTpl = CHILD_TEMPLATE_SCHEMA[childTemplateChoice(c.fieldCount, c.hasTabs, c.nDetails)] || null;
  publishPage(c, pageKey, key, `child::${key}`,
    (k) => checklistGroups(res, subPageOpts(foldCtx, k, childTpl, { isChildPage: true })));
}

// Fold each typed (per-type) page via foldSubPage. `bindOnly:true` is the only non-fold escape; a cycle is its OWN
// resolved state; on a fold, carry the "tables filled" signals for the completeness gate. Extracted for CC.
function foldTypedPages(typedPages, typedSchemas, foldCtx) {
  for (const t of typedPages) {
    if (t.bindOnly === true) { t.resolved = "bind"; continue; }
    const tkey = [t.schema, t.schema && t.schema + "Page"].find((k) => k && typedSchemas[k]);
    if (!tkey) { t.resolved = false; continue; }
    // `formOnly` so the per-type spec renders EMBEDDED (no header/Size/Member-ledger) and skips
    // the List-page block: a typed page is NOT its own section; the ONE list page is rendered once by the base fold.
    const f = foldSubPage(tkey, typedSchemas, foldCtx, { formOnly: true, statusPageKey: `typed:${t.schema}` });
    if (f.status === "cycle") { t.cyclic = true; t.resolved = "cycle"; continue; }
    if (f.status === "error") { t.specError = f.error; t.resolved = false; continue; }
    const res = f.res;
    t.spec = res.designSpec; t.mappedEntity = res.entity; t.resolved = "fold";
    t.recordIds = res.recordIds; t.conventionsBlockers = res.conventionsBlockers; // carried up to the root's plan
    t.processStarts = res.processStarts; // the processes it starts, followed by the root run
    t.blocked = !!res.gate?.blocked; t.reasons = res.gate?.reasons || [];
    t.structIncomplete = !!(res.structure && !res.structure.complete); t.treeCyclic = !!res.treeCyclic;
    t.coverage = res.coverage || null;        // aggregated into the parent's coverage gate
    t.fieldCount = countFormFields(res.changeSet?.viewConfigDiff);
    t.ruleCount = (res.changeSet?.pageBusinessRules || []).length + (res.changeSet?.entityBusinessRules || []).length;
    t.ruleSources = res.changeSet?.ruleSourceCount || 0;
    t.changeSet = pageTextsOf(res.changeSet);
    // A typed page is a FIRST-CLASS scope of the surface (step 5.1: "every record page including typed variants"): it
    // renders its own ⚠ Imperative logic table, so its rows must ride the handoff like a child page's.
    t.stubScope = stubScope("typed page", tkey, res.changeSet, res.changeSet?.standardMethodsFiltered);
    carryPageFacts(t, res);
    t.childStubScopes = (res.stubIndex || []).slice(1); // drop the nested run's own main-page scope (captured above)
    // …and its own page-scoped checklist rows. The expected template is whatever the manifest declared for THIS
    // typed page (there is no per-type template rule to derive one from); with none declared the page emits no
    // template row rather than one pinned to the parent's template, which a per-type form need not share.
    publishPage(t, `typed:${t.schema}`, tkey, `typed::${tkey}`,
      (k) => checklistGroups(res, subPageOpts(foldCtx, k, t.template || null)));
  }
}

// Resolve the add-record mini-page name from the manifest declaration (wins) or the section body. Extracted for CC.
function resolveMiniPageName(mpDecl, secMpName) {
  if (mpDecl === false) return null;
  if (typeof mpDecl === "string" && mpDecl) return mpDecl;
  if (mpDecl && typeof mpDecl === "object" && mpDecl.schema) return mpDecl.schema;
  return secMpName || null;
}

// Fold the section's add-record mini page (isMiniPage → "Mini page (quick-add)" heading, no list-page sub-block).
// Returns the miniPage record, or null when there is none. Extracted to keep runMigration under Sonar CC 15.
function foldMiniPage(mpName, mpDecl, miniPageSchemas, foldCtx) {
  if (!mpName) return null;
  const miniPage = { schema: mpName, type: (mpDecl && typeof mpDecl === "object" && mpDecl.type) || null };
  const mkey = [miniPage.schema, miniPage.schema + "MiniPage"].find((k) => k && miniPageSchemas[k]);
  if (!mkey) { miniPage.unfolded = true; return miniPage; }
  const f = foldSubPage(mkey, miniPageSchemas, foldCtx, { isMiniPage: true, statusPageKey: `mini:${miniPage.schema}` });
  if (f.status === "cycle") miniPage.cyclic = true;
  else if (f.status === "error") miniPage.specError = f.error;
  else {
    const res = f.res;
    miniPage.spec = res.designSpec; miniPage.changeSet = pageTextsOf(res.changeSet); miniPage.blocked = !!res.gate?.blocked;
    miniPage.recordIds = res.recordIds; miniPage.conventionsBlockers = res.conventionsBlockers; // carried up to the root's plan
    miniPage.processStarts = res.processStarts; // the processes it starts, followed by the root run
    miniPage.reasons = res.gate?.reasons || [];
    miniPage.structIncomplete = !!(res.structure && !res.structure.complete); miniPage.treeCyclic = !!res.treeCyclic;
    miniPage.coverage = res.coverage || null;   // aggregated into the parent's coverage gate
    miniPage.stubScope = stubScope("mini page", mkey, res.changeSet, res.changeSet?.standardMethodsFiltered);
    carryPageFacts(miniPage, res);
    // The mini page's own rows. Its template is not a choice — a quick-add shell IS the mini-page template — so it
    // comes from the same shared mapping the child rule uses, and its layout stops being a single boolean row.
    publishPage(miniPage, `mini:${miniPage.schema}`, mkey, `mini::${mkey}`,
      (k) => checklistGroups(res, subPageOpts(foldCtx, k, CHILD_TEMPLATE_SCHEMA.mini, { isMiniPage: true })));
  }
  return miniPage;
}

// Attach each detail's ADD/EDIT MECHANISM (lookup / service / inline-editable grid) to the mapped detail and
// raise a `detail-add-mechanism` decision, so the Freedom rebuild reproduces the real add flow. Extracted from
// runMigration to keep it under Sonar CC 15 (S3776); mutates changeSet.
// Human-readable phrases for a detail's add/edit mechanism (lookup / service / inline-editable grid / custom
// add-card). Returns the phrases; extracted from attachDetailAddModes for Sonar CC 15.
function describeAddMode(am) {
  const parts = [];
  // Inner conditionals lifted to locals: keeps the template literals flat (no nested templates, S4624) and the
  // function under the cognitive-complexity budget (S3776).
  const actionMethod = am.actionMethod ? ` (\`${am.actionMethod}\`)` : "";
  const serviceMethod = am.method ? "." + am.method : "";
  const editableCols = am.editableColumns?.length ? ` (editable columns: ${am.editableColumns.join(", ")})` : "";
  const filterOnCols = am.filterCols?.length ? ` on ${am.filterCols.join(", ")}` : "";
  if (am.addDisabled) parts.push("has add-new DISABLED (read-only / attach-only — no default add button)");
  if (am.customAction) parts.push(`exposes a CUSTOM grid action${actionMethod} — reproduce it as a custom detail action (e.g. attach an existing record), NOT a default add-new`);
  if (am.lookup) parts.push("ADDS via a lookup (pick existing record(s))");
  if (am.service) parts.push(`calls service \`${am.service}${serviceMethod}\` to link/insert`);
  if (am.editableGrid) parts.push(`is an INLINE-EDITABLE grid${editableCols}`);
  if (am.fixedFilters) parts.push(`applies FIXED list filters${filterOnCols} — reproduce as a Freedom data-source / business-rule filter`);
  if (openCardIsTheWholeStory(am)) parts.push("overrides the default add-card open (custom add flow)");
  return parts;
}

// `openCardByMode` is a FALLBACK signal: it is described only when no other mode was, because on a detail that also
// disables add-new (the stage-history shape) the override is not the thing to build. ONE predicate for the
// description and the guidance — split across two conditions they drift, and the guidance then cites a mode the
// description suppressed while telling the reader to build an add flow the same row forbids.
const openCardIsTheWholeStory = (am) => !!am.openCardOverridden && !anyAddSignal(am, "openCardOverridden");

// The add-mechanism signals of a detail's add mode, in ONE place: every predicate over "which add modes are set"
// reads this list, so a new signal cannot be counted by one of them and missed by another.
const ADD_SIGNALS = ["lookup", "service", "editableGrid", "openCardOverridden", "addDisabled", "customAction", "fixedFilters"];
const anyAddSignal = (am, ...except) => ADD_SIGNALS.some((k) => !except.includes(k) && am[k]);
const hasAddMechanism = (am) => anyAddSignal(am);
const hasRowActionSignal = (am) => !!(am.rowActionsRemoved?.length || am.rowActionsUnreadable?.length || am.rowsOpenNothing);

// What to BUILD for this add mode, as opposed to what it IS (`describeAddMode`). Conditional: one unconditional
// instruction contradicts the modes it does not fit — "build a CUSTOM add request-handler" on a detail whose own
// text says "add-new DISABLED" asks for an add flow that must not exist. Modes whose `describeAddMode` phrase
// already carries its instruction (customAction, fixedFilters) add nothing here, or it is stated twice.
function addModeGuidance(am) {
  const g = [];
  if (am.lookup || am.service) g.push("Reproduce the add flow with a CUSTOM add request-handler (open the lookup, then create the link records / call the service) — not a default add-new.");
  else if (openCardIsTheWholeStory(am)) g.push("Reproduce the overridden add-card flow with a CUSTOM add request-handler that performs the same open-card logic; do not fall back to the default related-list add.");
  else if (am.addDisabled && !am.customAction) g.push("There is no add flow to reproduce: build it as a read-only / attach-only related list, with no add button.");
  if (am.service) g.push("VERIFY that service is deployed on-stand (else port its logic to a process/service).");
  // no crt.DataGrid inline-edit build recipe here: HOW to enable inline edit (the component
  // property, resolved via get-component-info) is builder mechanics, not plan content. The human fact (this detail
  // is inline-editable, and WHICH columns) is already stated by `describeAddMode`.
  return g;
}


// Exported for the golden suite. The rendered plan proves the end-to-end path (a real `runMigration` covers the
// openCard branch), but each add-mode combination needs its own assertion and driving them through a full run
// would need one fixture schema per branch. Same reason `detectAddMode` is exported: the unit is the contract
// being pinned, not a shortcut around the renderer.
export function attachDetailAddModes(changeSet, detailSchemas) {
  for (const d of (changeSet.details || [])) {
    const am = detailSchemas[d.detailSchema]?.addMode;
    if (!am) continue;
    d.addMode = am;
    // a detail Classic never placed owes no question until the user approves building it
    if (d.unplaced) continue;
    const label = detailLabel(d);
    // Two independent signals, two plan lines: the add flow, and what the rows of existing records may do. A detail
    // that only removes row actions has no add mechanism, so it gets no add-mechanism row (that row would call a
    // plain add flow "NOT a plain related list" with nothing after it).
    if (hasAddMechanism(am)) changeSet.needsDecision.push(addMechanismDecision(am, label));
    if (hasRowActionSignal(am)) changeSet.needsDecision.push(rowActionsDecision(am, label));
  }
}

// The questions a detail's feature inventory leaves for the user. A quick filter that Classic kept in the user's
// profile stays kept, since `crt.QuickFilter` saves its value per user too: the question recommends that default and
// names the code only a reset needs. Summaries are an improvement over Classic, never parity. Both are asked, not decided by a builder in a note. The page's own summary
// bar is recorded on the change set (`summaryBar`) so the plan reads it as data. Exported for the goldens.
export function attachDetailFeatureDecisions(changeSet) {
  for (const d of (changeSet.details || [])) {
    const f = d.features;
    // the rows still describe an unplaced detail so the approver can judge it; its questions wait for the approval
    if (!f || d.unplaced) continue;
    const label = detailLabel(d);
    for (const q of f.quickFilters.filter((x) => x.persisted)) {
      changeSet.needsDecision.push({ kind: "detail-filter-persistence", item: `${label} · ${q.attribute}`,
        reason: `Detail '${label}' keeps its '${q.attribute}' quick filter in the user's profile in Classic, so a user finds it as they left it. \`crt.QuickFilter\` does the same: the platform saves its value per user in the page's schema profile (\`get-component-info crt.QuickFilter\`), so the built filter keeps it with no code. Recommended: keep (platform default) — nothing to build. Only "reset on every visit" needs code, which clears the value the platform saved` });
    }
    if (f.summaries) changeSet.needsDecision.push(summariesDecision(`Detail '${label}'`, label));
    for (const q of detailFeatureQuestions(d)) changeSet.needsDecision.push({ kind: DETAIL_FEATURE_KIND, item: detailFeatureItem(d, q.feature), reason: q.reason });
  }
  const bar = pageSummaryBar(changeSet.viewConfigDiff);
  changeSet.summaryBar = bar;
  if (bar) changeSet.needsDecision.push(summariesDecision(`The page's summary bar '${bar.container}' (${bar.labels} label${plural(bar.labels)})`, bar.container));
}
// Classic shows summaries as a summary module or as labels laid out in a container; the Freedom summary components
// aggregate and format them, which is more than Classic did, so they are the user's choice unless a directive gave it.
function summariesDecision(what, item) {
  return { kind: SUMMARIES_KIND, item,
    reason: `${what} shows summaries in Classic. \`crt.Summaries\` / \`crt.SummaryItem\` is an improvement over Classic, not parity. Decide: build them as \`crt.Summaries\`, or keep plain labels as Classic had` };
}
// A container of the page whose name says summary and that holds labels: the custom summary bar of a Classic page.
function pageSummaryBar(ops) {
  const list = ops || [];
  const isLabel = (o) => (o.values?.type || "").endsWith("Label");
  const containers = new Set(list.filter((o) => /summar/i.test(o.name || "") && !isLabel(o)).map((o) => o.name));
  const labels = list.filter((o) => isLabel(o) && (containers.has(o.parentName) || /summar/i.test(o.name || ""))).length;
  return containers.size && labels ? { container: [...containers][0], labels } : null;
}
// A user directive that asks for the summaries COMPONENT settles the question on every page its scope covers: the
// questions leave ⚠ Confirm and each summary surface records the directive that answered it. Only an explicit request
// counts — `crt.Summaries` or "summaries component / panel" — and a negation on either side of the word declines it.
// Any other mention ("keep the summary labels as Classic had", "a summary of changes") leaves the question open.
const ASKS_FOR_SUMMARIES = /crt\.Summar|\bsummar(?:y|ies)\s{1,3}(?:component|panel)\b/i;
const SUMMARY_WORD = /summar/gi;
const NEGATION = /\b(?:no|not|without|instead|never|don't|do not|unwanted)\b/i;
const NEGATION_REACH = 40;
function asksForSummaries(directive) {
  const text = `${directive.quote} ${directive.expectation}`;
  if (!ASKS_FOR_SUMMARIES.test(text)) return false;
  return ![...text.matchAll(SUMMARY_WORD)].some((m) => NEGATION.test(text.slice(Math.max(0, m.index - NEGATION_REACH), m.index + NEGATION_REACH)));
}
// Each of `results` is one page's `{ changeSet, pageKey }`; every run applies it to its own change set before its rows
// and spec render, so a folded sub-page answers under its own key. Exported for the goldens.
export function applySummariesDirective(results, directives) {
  const asking = (directives || []).filter(asksForSummaries);
  if (!asking.length) return;
  for (const r of results.filter((x) => x?.changeSet)) {
    const d = asking.find((x) => directiveCovers(x, r.pageKey || "main"));
    if (!d) continue;
    const cs = r.changeSet;
    cs.needsDecision = (cs.needsDecision || []).filter((n) => n.kind !== SUMMARIES_KIND);
    for (const det of (cs.details || []).filter((x) => x.features?.summaries)) det.features.summariesDirective = d.id;
    if (cs.summaryBar) cs.summaryBar.directive = d.id;
  }
}

function addMechanismDecision(am, label) {
  const parts = describeAddMode(am);
  const guidance = addModeGuidance(am);
  // an INLINE-EDITABLE grid is ALL this detail's add mechanism (no lookup/service/custom-action/add-disabled/
  // fixed-filters/open-card override) → the row only restates the Layout table's `⚠ INLINE-EDITABLE` note (which
  // even lists the editable columns), with no extra guidance. Flag it so the ⚠ Confirm renderer can drop it as
  // shown-in-table noise, while a detail with a real add mechanism (its guidance has no other home) stays. Removed
  // row actions do not clear the flag: they raise their own `detail-row-actions` row, which the flag never drops.
  // An open-card override is a fallback that `openCardIsTheWholeStory` never reports beside an editable grid, so it
  // does not count against the flag either.
  const editableGridOnly = !!am.editableGrid && !anyAddSignal(am, "editableGrid", "openCardOverridden");
  return { kind: "detail-add-mechanism", item: label, editableGridOnly,
    reason: `Detail '${label}' is NOT a plain related list — it ${parts.join("; ")}.${guidance.length ? " " + guidance.join(" ") : ""}` };
}

// What the Freedom list rows must LOSE. A Classic Edit row action has no Freedom counterpart — a Freedom related-list
// row opens its record on click — so a removed Edit is never an instruction to stop records opening; the build keeps
// open-on-click either way. HOW the rows lose an action (the list's row-toolbar property) is builder mechanics,
// resolved on the target version, not plan content.
// An override the scan cannot read (a reference to another function, an over-long body) still gets the row: its
// effect on the rows is unknown, so the builder reads that Classic member instead of the plan guessing either way.
function rowActionsDecision(am, label) {
  const removed = am.rowActionsRemoved || [];
  const unreadable = am.rowActionsUnreadable || [];
  const parts = [...removedActionsSentences(removed, !!am.rowsOpenNothing), ...unreadableOverrideSentences(unreadable, removed.length > 0 || !!am.rowsOpenNothing, !!am.rowsOpenNothing)];
  return { kind: "detail-row-actions", item: label, actions: removed, unreadable,
    reason: `Detail '${label}' ${parts.join(" ")}` };
}

const plural = (n) => (n > 1 ? "s" : "");

// How a Freedom row opens its record, as the decision's closing clause: on click, or not at all when Classic rows
// open nothing.
const openClause = (opensNothing) => (opensNothing
  ? "set `features.cells.disableLinks: true` and offer no Open row action, since a click on a row opens nothing in Classic (`editRecord` switched off)."
  : "keep records opening from the list (open-on-click).");
// What the rows must drop for the removed actions, as the sentences of the decision; [] when nothing changed.
function removedActionsSentences(removed, opensNothing) {
  if (!removed.length) return opensNothing ? [`opens nothing on a row click in Classic. Build its list rows so they ${openClause(true)}`] : [];
  const drop = freedomRowActionsToDrop(removed, opensNothing);
  const build = drop.length
    ? `Build its list rows WITHOUT the ${drop.join(" and ")} row action${plural(drop.length)}, and ${openClause(opensNothing)}`
    : `Nothing to remove from the Freedom list rows — ${openClause(opensNothing)}`;
  const edit = removed.includes("Edit") && !opensNothing
    ? ["Classic Edit has no separate Freedom row action, so its removal changes nothing here: records still open on click."]
    : [];
  return [`removes the standard row action${plural(removed.length)} ${removed.join(", ")} in Classic.`, build, ...edit];
}

// The manual-read request for overrides the scan could not read; [] when every override was read.
function unreadableOverrideSentences(unreadable, afterRemoved, opensNothing) {
  if (!unreadable.length) return [];
  const lead = afterRemoved ? "It also overrides" : "overrides";
  const members = unreadable.map((m) => "`" + m + "`").join(", ");
  const subject = unreadable.length > 1 ? "they remove" : "it removes";
  // with rows that open nothing, the sentence before this one already gave the links-off clause
  const close = opensNothing ? "." : `, and ${openClause(false)}`;
  return [`${lead} ${members} in a form the engine cannot read, so what ${subject} is UNKNOWN.`,
    `Read that Classic member: build the list rows without every standard row action (Copy, Delete) it leaves out${close}`];
}

// The mapping-affecting property names, in ONE place. `reportedElsewhere` suppresses a diagnostic on the grounds
// that `reportDynamicMappingProps` already reported it, so the two readers must be the same set: a property dropped
// from one copy and not the other would be reported by NEITHER and vanish from plan.md entirely. Same reason
// `ITEM_KIND_NAME`/`DATAVALUETYPE_CODE` are derived rather than hand-listed — a second literal is drift waiting.
const MAPPING_PROPS = new Set(["visible", "enabled", "readonly", "readOnly", "layout", "hint", "tip", "caption", "required"]);
// A dynamic MAPPING-AFFECTING property (`visible: computeVisibility()`, a bound layout/hint/…) is not structural
// (it doesn't block the gate) but silently collapsed to a DEFAULT in the ChangeSet — surface each as a
// `dynamic-property` decision so the agent wires the real behaviour. Extracted to keep runMigration under CC 15.
function reportDynamicMappingProps(schemas, changeSet) {
  for (const s of schemas) {
    for (const d of (s.astDiagnostics || [])) {
      const m = /^diff\.(\d+)\.values\.(\w+)$/.exec(d.path || "");
      if (!m || !MAPPING_PROPS.has(m[2])) continue;
      // match by the ORIGINAL AST index (carried as `astIndex`), not array position (normalizeDiff drops ops → E3).
      const el = (s.diff || []).find((o) => o.astIndex === +m[1]);
      const item = el?.name || el?.bindTo || `diff[${m[1]}]`;
      changeSet.needsDecision.push({ kind: "dynamic-property", item,
        reason: `'${item}' has a dynamic '${m[2]}' (${d.kind}) the parser could not resolve statically — the ChangeSet shows the DEFAULT (e.g. visible:true). Wire the real Freedom behavior (business rule / binding) instead of shipping the static default.` });
    }
  }
}

// EVERY OTHER recorded diagnostic, routed to the member that OWNS it, by path prefix: `attributes.<name>.…` → that
// attribute, `details.<key>.…` → that detail, and so on. A diagnostic with no resolvable owner surfaces as its own
// item — an unrouted gap is still a gap. Without this the reporter above is an allowlist of 9 property names
// deciding what the reader may see, and anything outside it is visible only on the console.
const DIAG_OWNER_ROOTS = { attributes: "attribute", details: "detail", modules: "module", messages: "message",
  businessRules: "business rule", rules: "business rule", mixins: "mixin" };
// Which member a diagnostic path belongs to, as `{ item, ownerNote }`. `schema` may be undefined — a pooled
// diagnostic from a layer whose body is not on hand still routes, it just names `diff[<n>]` instead of the element.
function diagnosticOwner(p, schema) {
  const seg = String(p).split(".");
  if (seg[0] === "diff" && seg[1] !== undefined) {
    const el = (schema?.diff || []).find((o) => o.astIndex === +seg[1]);
    const item = el?.name || el?.bindTo || `diff[${seg[1]}]`;
    return { item, ownerNote: `element '${item}'` };
  }
  if (DIAG_OWNER_ROOTS[seg[0]] && seg[1])
    return { item: seg[1], ownerNote: `${DIAG_OWNER_ROOTS[seg[0]]} '${seg[1]}'`, ownerKind: DIAG_OWNER_ROOTS[seg[0]] };
  return { item: p || "(root)", ownerNote: `\`${p || "(root)"}\`` };
}
// Member kinds whose ledger disposition already tracks `fromTemplate` AND whose diagnostics can actually REACH
// this escalation. Each key reads the `eff.<kind>s` array of the same name.
// Deliberately NOT listed: `detail` and `module` — unreachable, `isStructuralDiag` routes every `details.*` /
// `modules.*` path through `reportedElsewhere` (they sit in `STRUCTURAL_ROOTS` and `seg[0] !== "diff"`
// short-circuits to `true`), the same reason `businessRules`/`rules` are absent. Listing them would suggest a
// generalization this code does not have. Partial mirror of `buildCoverage`'s SOURCES table, which additionally
// counts an inert module (`INERT_MODULE_RX`) and a scaffolding method as template-owned.
const TEMPLATE_OWNED_LIST_KEY = { attribute: "attributes", message: "messages", mixin: "mixins" };
// The set of member NAMES, per ownerKind, that no CLIENT schema touched (`fromTemplate`) — built once per run
// from `eff`, the same source `buildCoverage` reads. A name in this set already gets ledger disposition `context`
// (`disposition()` ranks `decision` above `context`, so escalating a parse gap on one of
// these to `needsDecision` would silently promote it out of `context` — asking a human to resolve a value that
// belongs to the platform's own template, not to anything the client wrote).
function templateOwnedNames(eff) {
  const out = {};
  for (const [kind, listKey] of Object.entries(TEMPLATE_OWNED_LIST_KEY)) {
    out[kind] = new Set((eff[listKey] || []).filter((m) => m.fromTemplate).map((m) => m.name));
  }
  return out;
}
// Already reported in full by another surface: the mapping-property reporter above, or a named gate reason.
// The structural arm MIRRORS the gate's own filter (`computeGate`: `d.role !== "section" && isStructuralDiag(d)`).
// Without the role test this function suppresses every SECTION diagnostic as "the gate reports it" while the gate
// has already excluded sections by design — so a structural section gap would be reported by nobody.
function reportedElsewhere(d, p) {
  const mapped = /^diff\.(\d+)\.values\.(\w+)$/.exec(p);
  return (mapped && MAPPING_PROPS.has(mapped[2])) || (d.role !== "section" && isStructuralDiag(d));
}
// The enum-member case names the member it identified (the actionable part); every other kind names the construct.
function diagnosticGapText(d, p) {
  if (d.detail) return `names \`${d.detail}\`, a member this engine's pinned enum table does not carry — the KIND is known and only its numeric value is missing, so the element is identified but unmapped`;
  const at = p ? " at `" + p + "`" : "";
  return `carries a construct the parser could not read statically (${d.kind}${at})`;
}
// The pool tag for a schema, matching how `parseDiagnostics` tags its entries. Sections are namespaced because a
// section schema and a main schema can legitimately carry the same `pkg`, and they are different bodies to open.
const diagTag = (pkg, role) => (role === "section" ? `section::${pkg}` : String(pkg ?? ""));
// Routes the pkg-tagged diagnostic POOL (not just the main-page chain): main + seed, `detail:<name>`,
// `profile:<name>` and section layers all reach the plan. Taking `schemas` alone would leave four of the five
// layer kinds console-only — the exact failure the block above exists to fix. `schemaByTag` resolves a
// `diff.<n>` path back to its element name; a layer that is not in the map still routes by `diff[<n>]`.
// AC22: the owning member's OWN row must say the value could not be read. The `⚠ Imperative members` table prints
// `needsDecision[].detail` (designspec `imperativeMemberRows` filters `needsDecision`, so the ledger's `SOURCES`
// detail closures are NOT what feeds that cell — worth stating, because it is the obvious wrong place to look).
// Without this the reader saw an EMPTY Detail cell, which reads as "no default", while the correction sat in a
// different section of the plan as a separate `parse-gap` line. Both surfaces now carry it: the worklist line stays
// (it names the body and position to open), and the member's row stops asserting something false about itself.
// Derived from the ownership `reportRemainingDiagnostics` has already computed — ownership is not re-derived here.
const IMPERATIVE_KINDS = new Set(IMPERATIVE_MEMBER_KINDS);
const GAP_PROP_LABEL = { value: "default" };
// The member KIND a diagnostic path belongs to. Matching on the bare owner NAME is not enough and the trap is real,
// not theoretical: a classic diff item is usually named for the column or attribute it binds, so on
// ContentSmartHtmlEditPage a gap at `diff.19.values.itemType` (a diff ITEM) landed on the same-named virtual
// ATTRIBUTE and rendered "⚠ itemType unreadable" on a member that has no itemType at all. A path with no entry
// here (`diff.…`, `properties.…`) marks NOTHING: diff items carry no imperative-member row, and inventing one
// would be worse than the empty cell this is fixing.
const GAP_OWNER_SCOPE = [
  [/^attributes\./, (k) => k.startsWith("attribute")],
  [/^messages\./, (k) => k === "message"],
  [/^mixins\./, (k) => k === "mixin"],
];
function markOwnerRowWithGap(changeSet, owner, gapPath) {
  const path = String(gapPath || "");
  const scope = GAP_OWNER_SCOPE.find(([rx]) => rx.test(path))?.[1];
  if (!scope) return;
  const seg = path.split(".").findLast(Boolean) || "value";
  const marker = `⚠ ${GAP_PROP_LABEL[seg] || seg} unreadable`;
  for (const n of (changeSet.needsDecision || [])) {
    if (n.item !== owner || !IMPERATIVE_KINDS.has(n.kind) || !scope(n.kind)) continue;
    const cur = n.detail ? String(n.detail) : "";
    if (cur.includes(marker)) continue;           // two gaps on one property must not double the same marker
    n.detail = cur ? `${cur} · ${marker}` : marker;
  }
}

function reportRemainingDiagnostics(parseDiagnostics, schemaByTag, changeSet, templateOwned, templateOwnedTags) {
  const seen = new Set();                                        // one row per owner+kind+path+LAYER
  for (const d of parseDiagnostics) {
    const p = String(d.path || "");
    if (reportedElsewhere(d, p)) continue;
    const tag = diagTag(d.pkg, d.role);
    const { item, ownerNote, ownerKind } = diagnosticOwner(p, schemaByTag.get(tag));
    // A member no CLIENT schema touched is inherited base-template content — the coverage ledger already counts
    // it `context` (excluded by design, never a gap). Escalating its parse ambiguity to `needsDecision` would rank
    // it `decision` instead (disposition() ranks decision above context) and hand a human a platform-owned value
    // that isn't theirs to resolve and carries no new information.
    // `templateOwned` is built from `eff` (main + seed chain ONLY, see call site) and keyed by NAME alone — a
    // detail/profile/section schema can declare its own member under a name that collides with an unrelated
    // template-owned main-page member. `templateOwnedTags` gates the lookup to diagnostics that actually came
    // from the main/seed chain `eff` was merged from, so a same-named member from a different layer never
    // borrows another layer's disposition.
    if (ownerKind && templateOwnedTags?.has(tag) && templateOwned?.[ownerKind]?.has(item)) continue;
    // The layer is part of the key, not just the text: two genuinely different occurrences at the same path in
    // different packages are two gaps, and collapsing them hides the base-layer one behind the client layer.
    const key = `${item}|${d.kind}|${p}|${tag}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Named rather than nested inside `where`: the section note is a second, independent condition, and reading two
    // ternaries in one template made the package arm look like it depended on the role.
    const sectionNote = d.role === "section" ? " (section schema)" : "";
    const where = d.pkg ? ` in \`${d.pkg}\`${sectionNote}` : "";
    changeSet.needsDecision.push({ kind: "parse-gap", item,
      reason: `${ownerNote}${where} ${diagnosticGapText(d, p)}. Read the classic body at that position and record the real value/behaviour — this is NOT a resolved default, and nothing downstream can see it unless it is answered here.` });
    markOwnerRowWithGap(changeSet, item, p);
  }
}

// A column path as clio's `IsSchemaPath` accepts it: a LETTER, then letters/digits/`_`/`.`. clio validates with
// `char.IsLetter`/`char.IsLetterOrDigit`, which are Unicode-aware — an ASCII-only `[A-Za-z][\w.]*` rejects output
// clio legitimately returns, so the class is spelled with Unicode properties to match the producing contract.
const RESOLVED_COLUMN_PATH = /^\p{L}[\p{L}\p{N}_.]*$/u;
// `profile` BELONGS HERE. `get-classic-list-columns` returns `source: "profile"` for the saved grid
// profile the section ACTUALLY renders, and its own contract says a product section usually resolves to exactly that
// ("A product section usually resolves to profile: its code declares far fewer columns than the list shows").
// Leaving it out of this list rejected the tool's most common and most accurate answer as MALFORMED, and the run then
// had to re-read with `ignore-profile=true` — which returns the STATICALLY declared set, i.e. deliberately fewer
// columns than the list shows. Measured on the Applicant run: one wasted round-trip and a worse column set.
// Accepting it is not the same as trusting it blindly: a profile can be scoped, so a profile-sourced set RAISES a
// ⚠ Confirm decision (see `listColumnsDecision`) instead of being silently adopted as the section's default.
const RESOLVED_COLUMN_SOURCES = ["profile", "schema-default", "entity-default", "none"];

// Validate + normalize a `get-classic-list-columns` response supplied as `manifest.section.listColumns`.
// RECOVERABLE failures return `{ error }` — the caller routes them into the STRUCTURE gate so the run still
// produces a `plan.md` that names the cause and the remedy. This is deliberate: clio's resolver returns
// `success:false` for schema-not-found, incomplete metadata, an empty hierarchy, and any application-client
// exception (network / auth / unreachable stand), i.e. environment and staleness conditions — exactly what a gate
// is for. Throwing here would abort before any gate is computed and yield no plan at all. Only a manifest
// AUTHORING error (a missing `listColumns` key in `sectionInput`) stays loud — a missing PROVENANCE anchor does
// not, because `planMeta` is declared optional in the manifest header and SKILL.md's Known-Traps entry tells the
// agent to add `section.listColumns` without mentioning `planMeta`, so following the docs must still yield a plan.
// SHAPE + PROVENANCE: is this a well-formed response, and is it evidence for the section we are migrating?
// Returns the gate reason, or null. Own fn so `normalizeResolvedListColumns` stays under Sonar CC 15 (S3776) and
// each rejection is a separately named check rather than one condition guarding several distinct cases.
function resolvedColumnProvenanceIssue(value, expectedEntity, expectedSectionSchema) {
  if (!RESOLVED_COLUMN_SOURCES.includes(value.source) || !Array.isArray(value.columns)) {
    const shape = Array.isArray(value.columns) ? `${value.columns.length} column(s)` : "a non-array `columns` field";
    return `list-column evidence is malformed: source ${JSON.stringify(value.source ?? null)} (expected one of ${RESOLVED_COLUMN_SOURCES.join(" | ")}) with ${shape} — re-run \`get-classic-list-columns\``;
  }
  // clio echoes `sectionSchema` back as the CALLER's own spelling (`sectionSchemaName.Trim()`) while resolving the
  // hierarchy case-insensitively (`OrdinalIgnoreCase`), so `--schema-name applicant1section` legitimately returns
  // lowercase. Compare the way the producer resolves, or a casing difference reads as evidence for another section.
  const sameName = (a, b) => typeof a === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();
  // `manifest.entity` is the SECOND half of the anchor and is skipped when it is the parser's `"?"` stub: comparing
  // good evidence against a stub would gate it as "belongs to another section". `sectionSchema` is what clio was
  // actually asked for, so it always carries the comparison.
  const anchoredEntity = typeof expectedEntity === "string" && expectedEntity.trim() && expectedEntity.trim() !== "?"
    ? expectedEntity : null;
  if ((anchoredEntity && !sameName(value.entity, anchoredEntity)) || !sameName(value.sectionSchema, expectedSectionSchema)) {
    return `list-column evidence belongs to another section — expected ${expectedSectionSchema}/${anchoredEntity ?? "any entity"}, got ${value.sectionSchema ?? "?"}/${value.entity ?? "?"}; re-run \`get-classic-list-columns\` for ${expectedSectionSchema}`;
  }
  return null;
}

// The COLUMN SET itself: every entry usable, and the count consistent with the DECLARED source (`none` ⇒ empty,
// anything else ⇒ non-empty). Returns `{ error }` or the deduped `{ columns }`.
// Entries are validated in the RESPONSE's OWN order and reported with the RESPONSE's OWN index, because the message
// is a gate reason rendered into `plan.md` that tells the user to re-read `columns` — an index into a deduped,
// name-mapped array would point at a different entry. A SHAPE defect (neither a string nor an object carrying
// `name`) gets its own message: reporting it as an unusable *path* describes the wrong defect.
function resolvedColumnSet(source, entries) {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const name = typeof entry === "string" ? entry : entry?.name;
    if (typeof name !== "string") {
      return { error: `list-column evidence carries a malformed entry at index ${i}: ${JSON.stringify(entry ?? null)} — every entry must be a column-path string or an object carrying \`name\` — re-run \`get-classic-list-columns\`` };
    }
    if (!RESOLVED_COLUMN_PATH.test(name)) {
      return { error: `list-column evidence carries an unusable column path at index ${i}: ${JSON.stringify(name)} — re-run \`get-classic-list-columns\`` };
    }
  }
  // Dedupe AFTER the per-entry checks, so repeats never read as rejected entries and never shift a reported index.
  const columns = [...new Set(entries.map((entry) => typeof entry === "string" ? entry : entry.name))];
  if (source !== "none" && !columns.length) {
    return { error: `list-column evidence declares source '${source}' but carries no columns — re-run \`get-classic-list-columns\`` };
  }
  if (source === "none" && columns.length) {
    return { error: `list-column evidence declares source 'none' but carries ${columns.length} column(s): ${columns.join(", ")} — re-run \`get-classic-list-columns\`` };
  }
  return { columns };
}

function normalizeResolvedListColumns(value, expectedEntity, expectedSectionSchema) {
  // The ANCHOR is checked FIRST, before `success`, so how the failure is classified never depends on whether the
  // stand happened to be reachable.
  if (typeof expectedSectionSchema !== "string" || !expectedSectionSchema.trim()) {
    return { error: "list-column evidence cannot be verified: `planMeta.sectionSchema` is not set, so there is nothing to check its provenance against — set `planMeta.sectionSchema` to the section schema the evidence was read for, or drop `section.listColumns` to fall back to the section-chain parse" };
  }
  if (value?.success !== true) {
    return { error: `list-column read failed: ${value?.error || "get-classic-list-columns did not return success:true"} — fix the cause and re-run \`get-classic-list-columns\`, or drop \`section.listColumns\` to fall back to the section-chain parse` };
  }
  const provenance = resolvedColumnProvenanceIssue(value, expectedEntity, expectedSectionSchema);
  if (provenance) return { error: provenance };
  const set = resolvedColumnSet(value.source, value.columns);
  if (set.error) return { error: set.error };
  const columns = set.columns;
  return {
    source: value.source,
    columns,
    notes: Array.isArray(value.notes) ? value.notes.filter((note) => typeof note === "string") : [],
  };
}

// Split `manifest.section` into the *Section replacing chain and the resolved list-column evidence.
// A bare array is the LEGACY shape (chain only). On the object shape a missing `listColumns` key is a manifest
// AUTHORING error → fail loud (same precedent as the manifest guards at 1377/1385): the author chose the enriched
// shape, so the evidence must be there or absent by design, never forgotten. A non-array `schemas` is coerced
// instead, because "no section chain" is already a first-class STRUCTURE issue that designspec renders with its
// own cause + remedy — a gate reason, not an abort.
// `rowActions` — one entry per `DataGridActiveRow…` item the section declares, `{ name, caption?, condition?, package? }`.
// Accepted alongside the fold's own production of these: a run that collected no section bundle
// (no `section.schemas`/`section.seed`) has no fold to read them from, and a row action read by hand off a stand must
// still reach the plan. Unioned with the fold's own entries, and the FOLD wins — see `mergeRowActions`.
function suppliedRowActions(section) {
  const list = Array.isArray(section?.rowActions) ? section.rowActions : [];
  return list.filter((ra) => ra && typeof ra === "object" && typeof ra.name === "string" && ra.name.trim());
}
// `seed` — the section's OWN parent-template chain, the same shape as the top-level `manifest.seed`
// and collected the same way: a SECOND `get-classic-page-sources` call rooted at the *Section schema, whose
// `seed` block is copied here. It is what defines `CombinedModeActionButtonsCardLeftContainer`, `DataGrid` and
// `activeRowActions` (`BaseDataView` [`CrtUIPlatform7x`]), so without it every section element merges onto
// nothing and `templateOwned` is false for the whole tree — base chrome then reads as section-declared, which is
// exactly the distinction the acceptance criteria turn on. OPTIONAL, and deliberately not a fail-loud key like
// `listColumns`: a manifest authored before this existed must keep producing a plan (the fold then reports the
// missing seed through its own `unresolvedParents` / merge-onto-nothing warnings, which say far more than an
// abort would).
const sectionSeedEntries = (section) => (Array.isArray(section?.seed) ? section.seed : []);
function sectionInput(section, manifest) {
  const empty = { schemas: [], seed: [], resolvedListColumns: null, listColumnIssue: null, rowActions: [] };
  if (Array.isArray(section)) return { ...empty, schemas: section };
  if (!section || typeof section !== "object") return empty;
  if (!Object.hasOwn(section, "listColumns")) {
    throw new Error("object-shaped section requires listColumns evidence; use a bare array only for the legacy manifest shape");
  }
  const schemas = Array.isArray(section.schemas) ? section.schemas : [];
  const seed = sectionSeedEntries(section);
  const rowActions = suppliedRowActions(section);
  const resolved = normalizeResolvedListColumns(section.listColumns, manifest.entity, manifest.planMeta?.sectionSchema);
  if (resolved.error) return { schemas, seed, resolvedListColumns: null, listColumnIssue: resolved.error, rowActions };
  return { schemas, seed, resolvedListColumns: resolved, listColumnIssue: null, rowActions };
}

// Provenance of the columns the plan will actually RENDER: the resolver's own `source` when its set is the one
// shown, `schema-default` when the rendered set came from the section-chain parse, and otherwise the resolver's
// verdict (`none`) or nothing at all. Own fn rather than a nested ternary inline (Sonar S3358).
function resolvedColumnSource(useResolved, resolvedListColumns, chainColumns) {
  if (useResolved) return resolvedListColumns.source;
  if (chainColumns.length) return "schema-default";
  return resolvedListColumns?.source ?? null;
}

// Union the *Section chain's list-page signals (add-record mini page, section actions, list columns, quick
// filters, process launch) into one section object — null only when NEITHER section schemas nor resolved list
// columns were supplied AND no on-stand read was rejected. A REJECTED read is evidence too: it is the difference
// between "nobody ever asked" and "we asked and the answer was unusable", and dropping it here is what let the
// rendered line ask for a recording that had already been supplied. Extracted to keep runMigration under CC 15.
// Union the chain's quick filters, first-wins by name. Own fn so analyzeSectionChain stays under Sonar CC 15.
function unionQuickFilters(sectionSchemas) {
  const seen = new Set(), quickFilters = [];
  for (const l of sectionSchemas) for (const f of (l.quickFilters || [])) {
    if (f?.name && !seen.has(f.name)) { seen.add(f.name); quickFilters.push(f); }
  }
  return quickFilters;
}

// The `- **List columns:**` parenthetical: the resolver's own notes (attributed when its set is NOT the one shown),
// the symmetric disagreement note, and the rejected-read disclosure. Own fn so analyzeSectionChain stays under
// Sonar CC 15 (S3776) — the wording rules live together here rather than inline in the union.
function listColumnNotesFor({ resolvedListColumns, resolvedColumns, chainColumns, useResolved, listColumnReadRejected }) {
  // The resolver's notes explain ITS answer. Carrying them unconditionally means that when the resolved set
  // loses, the losing side's justification ("the section declares no static list columns…") lands in the same
  // parenthetical as the winning side's confident clause, with nothing saying which side produced it. Seed them
  // plainly only when the resolved set is what we show; otherwise attribute them to the on-stand read.
  const resolverNotes = resolvedListColumns?.notes || [];
  const notes = useResolved
    ? [...resolverNotes]
    : resolverNotes.map((note) => `the on-stand read reported: ${note}`);
  // The disagreement note is SYMMETRIC — whichever side ends up shown, the other side's finding is reported rather
  // than dropped, so the plan never asserts one reading while the run holds contrary evidence.
  const sameColumns = resolvedColumns.length === chainColumns.length
    && resolvedColumns.every((column, i) => column === chainColumns[i]);
  if (resolvedListColumns && chainColumns.length && !sameColumns) {
    const onStand = resolvedColumns.length
      ? `${resolvedColumns.join(", ")} (source: ${resolvedListColumns.source})`
      : `no default column set (source: ${resolvedListColumns.source})`;
    notes.push(`the on-stand read resolved ${onStand} while the section schema chain declares ${chainColumns.join(", ")} — ${useResolved ? "the on-stand" : "the parsed"} set is shown; confirm on-stand which columns the list really shows`);
  }
  // A rejected read never reaches `resolvedListColumns`, so without this the chain parse would be rendered with the
  // same confident wording as an UNCONTESTED one — the supplied read silently discarded. It is not a disagreement
  // (there is no usable other set to name), just a disclosure pointing at the structure issue that holds the cause.
  if (listColumnReadRejected && chainColumns.length) {
    notes.push("an on-stand list-column read was supplied but could not be used, so this set comes from the section schema chain alone — the cause is named in the list-column issue above");
  }
  return notes;
}

// `sectionActions` folded across the chain, deduped by name. Layers arrive base->top; the TOP declaration wins,
// matching `addRecordMiniPage` below. First-seen position is kept. `group` is renumbered across the merged list,
// because every layer numbers its own groups from 0. Exported as the seam those three rules are asserted through.
// The condition PAIRS one entry contributes, in the `{property, method}` shape the renderers read. An entry that
// carries only the scalar pair contributes that pair: `getSectionActions` reads its condition off the menu node's
// `Enabled` property, so an imperative entry with no `conditionProperty` binds `enabled` — naming that default is
// what makes the two surfaces' conditions comparable at all.
function conditionPairsOf(a) {
  if (a?.conditions?.length) return a.conditions.filter((c) => c?.method);
  if (a?.condition) return [{ property: a.conditionProperty || "enabled", method: a.condition }];
  return [];
}
// Two entries under one name are usually two LAYERS of the same surface (the top one wins), but they can also be
// the SAME button seen on BOTH surfaces: `getSectionActions` knows its `Enabled` binding, the view `diff` knows its
// `visible` one. A plain field-by-field merge overwrote one list with the other, so the losing surface's condition
// existed nowhere — a button Classic enables only on a selection shipped always-enabled. Merge per PROPERTY
// instead: the later entry wins on a property it binds, and a property only the earlier entry binds survives.
function mergeConditionPairs(prev, next) {
  const byProp = new Map();
  for (const c of [...conditionPairsOf(prev), ...conditionPairsOf(next)]) {
    const property = c.property || "enabled";
    byProp.set(property, { ...c, property });
  }
  return [...byProp.values()];
}
export function mergeSectionActions(fromLayers = []) {
  const byName = new Map();
  for (const a of fromLayers) {
    // The name keys the ChangeSet row, the checklist row and the evidence id, so a blank one is not a deliverable.
    const name = typeof a?.name === "string" ? a.name.trim() : "";
    if (!name) continue;
    const prev = byName.get(name);
    // Merge FIELD BY FIELD. A top layer need not repeat every field, and an item carries every key with `null`
    // when absent, so replacing the object (or a plain spread) blanks a value only the base layer declared.
    // `conditions` is merged per property rather than overwritten (see `mergeConditionPairs`); the scalar
    // `condition`/`conditionProperty` pair keeps the existing later-wins precedence, so every renderer and golden
    // that reads it is unchanged — the condition the other surface owns is now also in `conditions`, which is what
    // the command-bar condition cell and the `list-command-bar` decision actually render.
    byName.set(name, prev
      ? { ...prev, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v != null)), name, order: prev.order, conditions: mergeConditionPairs(prev, a) }
      : { ...a, name, order: byName.size });
  }
  const merged = [...byName.values()].sort((x, y) => x.order - y.order);
  const groups = new Map();
  return merged.map((a, i) => {
    const key = `${a.package ?? ""}#${a.group ?? 0}`;
    if (!groups.has(key)) groups.set(key, groups.size);
    return { ...a, order: i, group: groups.get(key) };
  });
}

// SECTION ACTIONS FROM REPLACING LAYERS. A Classic section inherits its Actions and View menus from the section base
// schemas (`BaseSectionV2`, `BaseDataView`), and every installed package can replace those schemas: a replacing layer
// that adds a menu item, inserts a button or overrides a menu or visibility member changes the list of EVERY Classic
// section. The section's own chain declares none of it, so these layers are read off `section.seed`. The first layer
// of a schema name in the seed is the platform base and is not read; each later layer of that name replaces it.
// Each entry is `{ schema, package, actions: [{ kind, name, caption, condition, parent }] }`: `actions` lists what
// the layer adds or changes for the user; an empty list is a layer that changes nothing the user sees (event
// plumbing, data loading), which the plan names without asking about it.
// The members that build a menu or decide whether a control is shown. `getSectionActions` is read as its items.
const MENU_OR_VISIBILITY_MEMBER = /^(?:getViewOptions|get\w{0,60}MenuItems?|get\w{0,60}Visib\w{0,40}|getIs\w{1,60}Visible|is\w{0,60}Visib\w{0,40})$/;
// A button is read by its item type, or by its name when the type is an enum reference the parse did not resolve.
const isButtonOp = (o) => o?.operation === "insert" && (o.values?.itemType === VIEW_ITEM_TYPE.BUTTON || (o.name || "").endsWith("Button"));
const inheritedAction = (kind, name, extra = {}) => ({ kind, name, caption: null, condition: null, parent: null, ...extra });
function inheritedLayerActions(layer) {
  const ops = Array.isArray(layer.diff) ? layer.diff : [];
  return [
    ...(layer.sectionActions || []).map((a) => inheritedAction(INHERITED_ACTION_KIND.menuItem, a.name, { caption: a.caption ?? null, condition: a.condition ?? null })),
    ...ops.filter(isButtonOp).map((o) => inheritedAction(INHERITED_ACTION_KIND.button, o.name, { parent: o.parentName ?? null })),
    ...ops.filter((o) => o?.operation === "merge" && o.name).map((o) => inheritedAction(INHERITED_ACTION_KIND.changed, o.name)),
    ...(layer.methods || []).filter((m) => typeof m === "string" && MENU_OR_VISIBILITY_MEMBER.test(m)).map((m) => inheritedAction(INHERITED_ACTION_KIND.member, m)),
  ];
}
//
// THE BASE IS A PLATFORM LAYER. Only the first layer of a schema name that comes from a platform package
// (`isPlatformPackage`) is the base and is not read. When the first layer of a name comes from any other package,
// the seed does not carry the base: that layer is read as a replacing layer, and the entry carries `missingBase` so
// the plan says the base was not in the seed.
// NOTHING IS DROPPED. A layer that does not parse is still counted under its name (`names[i]`, read off the raw
// `define("<Name>"` when the parse has none), so a broken base never moves the base onto the next layer; a broken
// replacing layer is an entry with no actions and `unread: <error>`, asked about like any other.
const DEFINE_NAME = /define\(\s{0,5}["']([\w.]{1,120})["']/;
export const defineNameOf = (src) => DEFINE_NAME.exec(typeof src === "string" ? src : "")?.[1] || null;
function inheritedLayerEntry(layer, schema, missingBase) {
  const entry = { schema, package: layer.pkg || null, actions: layer.error ? [] : inheritedLayerActions(layer) };
  if (layer.error) entry.unread = layer.error;
  if (missingBase) entry.missingBase = true;
  return entry;
}
export function inheritedSectionActions(sectionSeed = [], names = []) {
  const seen = new Set();
  const out = [];
  sectionSeed.forEach((layer, i) => {
    const schema = layer?.moduleName || names[i] || null;
    if (!layer || (!schema && !layer.error)) return;
    const first = !!schema && !seen.has(schema);
    if (schema) seen.add(schema);
    if (first && isPlatformPackage(layer.pkg)) return;
    out.push(inheritedLayerEntry(layer, schema || "?", first));
  });
  return out;
}

// Row actions from BOTH sources, deduped by name, the LAYER entry winning: the automated fold is derived from the
// section itself, so a manifest entry supplied while that fold does not exist yet must never mask it once it does.
// EXPORTED as the seam this precedence rule is asserted through. The fold arm is live (it carries
// the `activeRowActions` items `mapSectionView` read), so the rule now decides a real collision rather than a
// hypothetical one.
export function mergeRowActions(fromLayers = [], fromManifest = []) {
  const byName = new Map();
  for (const ra of [...fromLayers, ...fromManifest]) {
    // A name is the element's identity, so a blank or non-string one is not a deliverable: it would reach the
    // plan and the gate as an unnamed row nothing can match. Guarded HERE, not only at the manifest edge,
    // because this is the exported seam both sources go through.
    const name = typeof ra?.name === "string" ? ra.name.trim() : "";
    // Store the TRIMMED name, not just key on it: the stored object's `name` is what reaches the Row actions table
    // and `expect.rowActionNames`, and the gate matches element names EXACTLY — so a padded `" Foo "` deduped under
    // `Foo` would still be published padded and fail against a built `Foo`, the very mismatch this guard exists for.
    if (name && !byName.has(name)) byName.set(name, { ...ra, name });
  }
  return [...byName.values()];
}
// A diff-declared command-bar button in the shape `mergeSectionActions` and the command-bar table already speak.
// `condition` stays a single method name because that is the field every existing renderer and golden reads;
// `conditionProperty` and the full `conditions` list ride alongside it, because WHICH property a condition binds
// (`visible` vs `enabled`) is the difference between a faithful port and an always-enabled button. The real
// Opportunity section carries a button with BOTH, so a single-field shape cannot represent it.
function diffActionAsSectionAction(a) {
  const primary = a.conditions?.[0] || null;
  return {
    name: a.name, caption: a.caption ?? null, icon: null,
    condition: primary?.method ?? null, conditionProperty: primary?.property ?? null,
    conditions: a.conditions || [],
    group: null, parent: a.parent ?? null, package: a.package ?? null,
    // Static literals and the folded menu ride along too. Dropping them here would have put them back exactly
    // where the review found them: computed by `mapSectionView`, and gone by the time the ChangeSet is built.
    staticVisible: a.staticVisible ?? null, staticEnabled: a.staticEnabled ?? null,
    menuItems: a.menuItems || [],
    source: a.source || "sectionDiff",
  };
}
// `sectionView` — what the section declares in its OWN `diff`, read off the folded section view by
// `mapSectionView`. Unioned with the method-body signals below rather than replacing them: the two sources see
// different halves of the same list. `getSectionActions` reads the menu the section builds imperatively; the
// `diff` declares the buttons it inserts into the command bar, and until now only the first half reached the plan.
function analyzeSectionChain(sectionSchemas, resolvedListColumns = null, listColumnReadRejected = false, suppliedRows = [], sectionView = null) {
  if (!sectionSchemas.length && !resolvedListColumns && !listColumnReadRejected) return null;
  const quickFilters = unionQuickFilters(sectionSchemas);
  const chainColumns = [...new Set(sectionSchemas.flatMap((l) => l.listColumns || []))];
  // `[]` is not nullish, so `??` would let an EMPTY resolved set silently discard a chain parse that did find
  // columns. Prefer the resolved set only when it actually carries columns — AND only when it is not the
  // `entity-default` fallback while the chain found something. clio returns `entity-default` (the entity's primary
  // display column, exactly one) precisely BECAUSE the section schema declared none; when our own parse of that
  // chain did find columns, the fallback is the weaker evidence, and preferring it would make the rendered line
  // state the Classic section declares no list columns while this run holds a parse that says otherwise.
  const resolvedColumns = resolvedListColumns?.columns || [];
  const useResolved = resolvedColumns.length > 0
    && !(resolvedListColumns.source === "entity-default" && chainColumns.length > 0);
  const notes = listColumnNotesFor({ resolvedListColumns, resolvedColumns, chainColumns, useResolved, listColumnReadRejected });
  return {
    schemaGathered: sectionSchemas.length > 0,
    listColumnReadRejected,
    addRecordMiniPage: sectionSchemas.findLast((l) => l.addRecordMiniPage != null)?.addRecordMiniPage ?? null,
    // Diff-declared buttons come LAST so that, when one name arrives from both surfaces, the `diff` wins field by
    // field: it is the section's own structural declaration (parent container, index, the property each condition
    // binds), while `getSectionActions` is read out of a method body. Neither entry is dropped — `mergeSectionActions`
    // merges rather than replaces, so a caption only the imperative surface knows still survives.
    sectionActions: mergeSectionActions([
      ...sectionSchemas.flatMap((l) => l.sectionActions || []),
      ...(sectionView?.commandBarActions || []).map(diffActionAsSectionAction),
    ]),
    // Menu helpers no layer in the chain defines. Collected across layers, then cleared by any layer that resolved
    // one: a layer's parse sees only its own src, so the chain resolves what a single src cannot. What survives is a
    // completeness gap and rides into the command-bar decision.
    sectionActionUnresolved: (() => {
      const resolved = new Set(sectionSchemas.flatMap((l) => l.sectionActionHelpers || []));
      return [...new Set(sectionSchemas.flatMap((l) => l.sectionActionUnresolved || []))].filter((n) => !resolved.has(n));
    })(),
    // Helpers and nesting the parser saw but did not read. Not cleared by another layer defining the method: the
    // limit is this parser's one-hop/depth rule, so the items behind it stay missing however the chain resolves.
    sectionActionNotFollowed: [...new Set(sectionSchemas.flatMap((l) => l.sectionActionNotFollowed || []))],
    listColumns: useResolved ? resolvedListColumns.columns : chainColumns,
    listColumnSource: resolvedColumnSource(useResolved, resolvedListColumns, chainColumns),
    listColumnNotes: notes,
    quickFilters,
    // The fold's own row actions now exist (they are the `activeRowActions` items the section declares), and they
    // are passed as the LAYER arm — the arm `mergeRowActions` already documents as winning over a manifest entry,
    // for exactly this moment: a hand-supplied row action must not mask the real one once the engine can read it.
    rowActions: mergeRowActions([
      ...sectionSchemas.flatMap((l) => l.rowActions || []),
      ...(sectionView?.rowActions || []),
    ], suppliedRows),
    // The whole folded reading, carried so the ChangeSet can raise what the surfaces above do not absorb: the
    // declared-but-unmodelled configuration (`controlColumnName` and its family) and any section-declared element
    // the list vocabulary has no reading for. `null` when no section chain was folded.
    sectionView,
    processLaunch: sectionSchemas.some((l) => l.processLaunch),
    processNames: [...new Set(sectionSchemas.flatMap((l) => l.processLaunch?.names || []))],
    processRuntimeLaunches: sectionSchemas.flatMap((l) => l.processLaunch?.runtime || []),
  };
}

// Resolve a detail-schema entry to its body text + parsed schema. A string entry IS the body; an object entry
// carries {body|file}. Missing body ⇒ empty text + a stub parse. Extracted from parseDetailSchemas for Sonar CC 15.
function resolveDetailBody(name, e, bodyOf) {
  // A detail may be supplied as a SINGLE body (a string, or {body|file}) OR as its full Classic REPLACING CHAIN
  // ({bodies:[base…top]}, each a string or {body|file}). Classic replacing schemas are NOT merged server-side
  // (unlike Freedom's full-hierarchy fold), so a signal declared in a BASE layer — e.g. `getAddRecordButtonVisible:
  // return false` in the HRApplicant base of a stage-history detail — is invisible in the top override the client
  // authored. Text-scans (view-only / add-mechanism) therefore run over the UNION of all layers; structure
  // (entity/columns/diff) parses the TOP (most-derived) layer.
  const layerText = (x) => {
    if (typeof x === "string") return x;
    return x && (x.body != null || x.file) ? bodyOf(x) : "";
  };
  const layers = (e && Array.isArray(e.bodies)) ? e.bodies.map(layerText).filter(Boolean) : [layerText(e)].filter(Boolean);
  const body = layers.length ? layers[layers.length - 1] : ""; // TOP = last (bodies are base→top)
  const scanText = layers.join("\n");                            // UNION of all layers, for the text-scans
  const p = layers.length ? parseSchema(body, name) : { entitySchemaName: "?", diff: [] };
  return { body, scanText, p };
}

// REMOVED ROW ACTIONS — the Classic grid detail builds its row menu in `addRecordOperationsMenuItems` from three item
// getters, one per standard action. A layer that overrides that method WITHOUT `callParent` keeps only the getters
// it re-adds; a getter overridden to return nothing drops its own action. Both are about what can be done to EXISTING
// rows, which is why they are a signal of their own and not part of add-new DISABLED.
// Linear by construction: one `\b<name>\s*:` global match per member name, a brace walk capped at
// MAX_MEMBER_SCAN per override read, and at most MAX_OVERRIDE_LAYERS overrides followed through `callParent` — no
// regex runs over a method body except bounded ones, so the ReDoS goldens on detectAddMode hold here too.
const ROW_ACTION_GETTERS = [["Copy", "getCopyRecordMenuItem"], ["Edit", "getEditRecordMenuItem"], ["Delete", "getDeleteRecordMenuItem"]];
const MAX_MEMBER_SCAN = 20000;
const MAX_OVERRIDE_LAYERS = 8;

// Where each member definition's value starts, in text order: `<name>: …` (value after the colon) or the ES6 method
// shorthand `<name>(…) {` (value AT the parameter list). The scan text is the layer union base→top, so the LAST
// definition is the most-derived override. A match that starts inside a comment or a string literal (a commented-out
// override) is not a definition; a quoted key starts AT its opening quote, so it still counts. A name right after `.`
// or an identifier character is a call or a longer name (`this.getCopyRecordMenuItem()`), never a definition.
function memberValueStarts(body, name, spans = literalSpans(body)) {
  const re = new RegExp(String.raw`(?<![.\w$])(["']?)\b${name}\1\s*(?::\s*|(?=\([^()]{0,200}\)\s{0,20}\{))`, "g");
  return [...body.matchAll(re)].filter((m) => !insideSpan(spans, m.index)).map((m) => m.index + m[0].length);
}

// Every comment and quoted literal in the text as [open, close] offsets, in text order — one linear walk.
function literalSpans(text) {
  const spans = [];
  let i = 0;
  while (i < text.length) {
    const j = skipLiteral(text, i, text.length);
    if (j !== i) spans.push([i, j]);
    i = j + 1;
  }
  return spans;
}

// The text with every comment and quoted literal replaced by one space, so a getter or `callParent` named only in a
// comment or a string is not read as code.
function codeOnly(text) {
  let out = "", from = 0;
  for (const [open, close] of literalSpans(text)) { out += text.slice(from, open) + " "; from = close + 1; }
  return out + text.slice(from);
}

// True when `idx` lies past the opener of one of the sorted, disjoint spans (binary search).
function insideSpan(spans, idx) {
  let lo = 0, hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [open, close] = spans[mid];
    if (idx <= open) hi = mid - 1;
    else if (idx > close) lo = mid + 1;
    else return true;
  }
  return false;
}

// Index of the character that closes the quoted literal or comment opening at `i`, else `i` (not an opener).
// Keeps a `}` inside a string or comment from ending the method body early. A `'` / `"` string cannot span lines, so
// an unterminated one ends at the line break: a lone quote the walk misreads as an opener (inside a regex literal such
// as `/"/g`) then swallows one line, not every definition after it.
function skipLiteral(text, i, end) {
  const c = text[i];
  if (c === '"' || c === "'" || c === "`") return stringEnd(text, i, end);
  if (c !== "/") return i;
  if (text[i + 1] === "/") { const e = text.indexOf("\n", i); return e < 0 || e > end ? end : e; }
  if (text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); return e < 0 || e > end ? end : e + 1; }
  return i;
}

// Index of the quote closing the string that opens at `i` (a `\` escapes the next character); a `'` / `"` string also
// ends at a line break. `end` when the string does not close before it.
function stringEnd(text, i, end) {
  const quote = text[i];
  const stopAtNewline = quote !== "`";
  let j = i + 1;
  while (j < end) {
    const ch = text[j];
    if (ch === quote || (stopAtNewline && ch === "\n")) return j;
    j += ch === "\\" ? 2 : 1;
  }
  return end;
}

// The body between the `{` at `open` and its matching `}`, or null when it does not close within the scan cap.
function braceBody(text, open) {
  const end = Math.min(text.length, open + MAX_MEMBER_SCAN);
  let depth = 0, i = open;
  while (i < end) {
    i = skipLiteral(text, i, end);
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
    i++;
  }
  return null;
}

// A member's value as `{ empty, code }`: `emptyFn` is an empty body; a `function (…) { … }` or a shorthand `(…) { … }`
// yields its body with comments and literals blanked (`codeOnly`). Anything else (a reference to another function, an
// unterminated or over-cap body) is null — UNREADABLE: the callers report it as such rather than read it as either
// "removes all" or "removes nothing".
// `raw` keeps the literals, for a scan that reads the attribute and column names a body passes as strings.
function memberValue(body, start, { raw = false } = {}) {
  const head = body.slice(start, start + 400);
  if (/^(?:this\.)?(?:Terrasoft\.)?emptyFn\b/.test(head)) return { empty: true, code: "" };
  const fm = /^(?:function\b[^(){}]{0,80})?\([^)]{0,200}\)\s{0,20}\{/.exec(head);
  if (!fm) return null;
  const text = braceBody(body, start + fm[0].length - 1);
  if (text == null) return null;
  return { empty: false, code: raw ? text : codeOnly(text) };
}

const ALL_ROW_ACTIONS = ROW_ACTION_GETTERS.map(([a]) => a);
// A getter re-added by name, as a whole identifier: `getDeleteRecordMenuItemWithConfirm` is a different item.
const GETTER_REF = new Map(ROW_ACTION_GETTERS.map(([, g]) => [g, new RegExp(String.raw`\b${g}\b`)]));
// An override that keeps the stock menu (`callParent`) and then edits it — removes, clears or filters its items —
// changes which actions survive in a way the scan does not follow.
const MENU_EDIT = /\.(?:remove\w{0,20}|clear|splice|filter)\s{0,20}\(|\bgetItems\s{0,20}\(/;

// What the most-derived `addRecordOperationsMenuItems` override leaves out, as `{ removed, unreadable }`. An override
// calling `callParent` delegates to the layer below it (so the next definition up the text decides); the stock menu
// below the lowest override removes nothing. An override in that chain the scan cannot read, or one that edits the
// inherited menu after `callParent`, makes the answer unknown.
function menuRemovedActions(body, spans) {
  const starts = memberValueStarts(body, "addRecordOperationsMenuItems", spans);
  const readded = new Set();
  for (let k = starts.length - 1; k >= 0 && starts.length - k <= MAX_OVERRIDE_LAYERS; k--) {
    const v = memberValue(body, starts[k]);
    if (!v) return { removed: [], unreadable: true };
    for (const [action, getter] of ROW_ACTION_GETTERS) if (GETTER_REF.get(getter).test(v.code)) readded.add(action);
    if (!/\bcallParent\b/.test(v.code)) return { removed: ALL_ROW_ACTIONS.filter((a) => !readded.has(a)), unreadable: false };
    if (MENU_EDIT.test(v.code)) return { removed: [], unreadable: true };
  }
  return { removed: [], unreadable: false };
}

// Whether the most-derived override of a menu-item getter returns nothing: `emptyFn`, an empty body, or a body that
// is only `return;` / `return null;` / `return undefined;` (comments aside). An override calling `callParent` returns
// what the layer below returns, so the next definition up the text decides. `false` with no override (or a stock
// getter at the bottom of the chain); `null` when an override in the chain cannot be read.
// `orFalse` also counts a body that is only `return false;`: a tools-menu getter or a visibility member written that way
// switches its item off as surely as one returning nothing. `starts` lets a caller that already looked the member up
// skip the second scan.
function getterReturnsNothing(body, getter, spans, { orFalse = false, starts = memberValueStarts(body, getter, spans) } = {}) {
  const nothing = orFalse ? /^(?:return(?:null|undefined|false)?;?)?$/ : /^(?:return(?:null|undefined)?;?)?$/;
  for (let k = starts.length - 1; k >= 0 && starts.length - k <= MAX_OVERRIDE_LAYERS; k--) {
    const v = memberValue(body, starts[k]);
    if (!v) return null;
    const code = v.code.replace(/\s/g, "");
    if (v.empty || nothing.test(code)) return true;
    if (!/\bcallParent\b/.test(code)) return false;
  }
  return false;
}

// The row-action overrides of a detail body: `removed` — the standard row actions it removes, in menu order (Copy,
// Edit, Delete); `unreadable` — the overridden members whose value the scan cannot read, so what they remove is unknown.
export function scanRowActions(body, spans = literalSpans(body)) {
  const menu = menuRemovedActions(body, spans);
  const removed = new Set(menu.removed);
  const unreadable = menu.unreadable ? ["addRecordOperationsMenuItems"] : [];
  for (const [action, getter] of ROW_ACTION_GETTERS) {
    const nothing = getterReturnsNothing(body, getter, spans);
    if (nothing) removed.add(action);
    else if (nothing === null) unreadable.push(getter);
  }
  return { removed: ALL_ROW_ACTIONS.filter((a) => removed.has(a)), unreadable };
}
// Every function of the row-action scan, for the structural ReDoS golden (a `toString` of detectAddMode does not
// include the helpers it calls).
export const ROW_ACTION_SCAN_FNS = [memberValueStarts, literalSpans, codeOnly, insideSpan, skipLiteral, stringEnd, braceBody,
  memberValue, menuRemovedActions, getterReturnsNothing, scanRowActions];

// ---- THE DETAIL FEATURE INVENTORY ------------------------------------------------------------------------------
// What users can do with a detail besides reading its columns: its tools menu, quick filters, multi-select, row
// styling and summaries. Each one is a Classic member of the detail body (the layer union, like the row-action
// scan), and each one either reaches the plan as a row or is lost without anyone deciding it.
// The standard tools-menu items of `BaseGridDetailV2`, by the getter that adds each one.
export const TOOLS_MENU_ITEMS = [["Sort", "getGridSortMenuItem"], ["Column setup", "getGridSettingsMenuItem"],
  ["Export to Excel", "getExportToExcelFileMenuItem"], ["Import", "getDataImportMenuItem"], ["Switch grid mode", "getSwitchGridModeMenuItem"],
  ["Access rights", "getRecordRightsSetupMenuItem"], ["Change log", "getRecordChangeLogMenuItem"],
  ["Change log settings", "getObjectChangeLogSettingsMenuItem"], ["Row colour settings", "getGridColorizeSettingsMenuItem"]];
// The members that switch a standard tools-menu item off by returning `false`.
const TOOLS_MENU_VISIBILITY = [["Export to Excel", "getExportToExcelMenuVisibility"], ["Export to Excel", "getExportToFileActionVisibility"],
  ["Quick filter button", "getShowQuickFilterButton"]];
const STANDARD_MENU_GETTERS = new Set([...TOOLS_MENU_ITEMS, ...ROW_ACTION_GETTERS].map(([, g]) => g));
// A call that writes a value to the user's profile. A filter whose toggle reaches one keeps its state between visits.
const PROFILE_SAVE = /\b(?:saveFiltersToProfile|saveUserProfile|saveProfile\w{0,30}|setProfile\w{0,30}|saveToProfile)\b/g;
const PROFILE_WINDOW = 600;

// The most-derived override's value: `undefined` when the member is not overridden, `null` when it cannot be read.
function lastMemberCode(body, name, spans, opts) {
  const starts = memberValueStarts(body, name, spans);
  return starts.length ? memberValue(body, starts.at(-1), opts) : undefined;
}
// Whether the member is overridden to switch its item off (returns nothing or `false`, through any `callParent` chain).
function switchedOff(body, name, spans, starts) {
  return getterReturnsNothing(body, name, spans, { orFalse: true, starts }) === true;
}

// The tools-menu item that edits every selected row at once.
export const BULK_EDIT_ITEM = "Edit selected records";
// The tools-menu deviations from the standard `BaseGridDetailV2` menu: items removed (a getter switched off), items
// hidden (a visibility member switched off), items an `addToolsButtonMenuItems` override adds, and whether that
// override could not be read. No deviation at all is the standard menu, kept.
function toolsMenuDeviations(body, spans) {
  const removed = TOOLS_MENU_ITEMS.filter(([, g]) => switchedOff(body, g, spans)).map(([item]) => item);
  const hidden = [...new Set(TOOLS_MENU_VISIBILITY.filter(([, m]) => switchedOff(body, m, spans)).map(([item]) => item))]
    .filter((item) => !removed.includes(item));
  const override = lastMemberCode(body, "addToolsButtonMenuItems", spans);
  const added = override ? [...new Set([...override.code.matchAll(/\bthis\.(get\w{1,60}MenuItem)\s{0,5}\(/g)].map((m) => m[1]))]
    .filter((g) => !STANDARD_MENU_GETTERS.has(g)) : [];
  // Group editing ("Edit selected records") comes from a mixin, or from code that rebuilds the item around the
  // platform's `editSelectedRecords` action (a member named after it, such as `reAddEditSelectedRecordsMenuItem`,
  // counts too): either one adds the item. The mixin is named in a string (`"Terrasoft.RecordsGroupEditing"`), so
  // the raw text is read.
  // one item, one row: a getter named after the action is the same item the bulk-edit entry names
  const items = offersBulkEdit(body, spans) ? [...added.filter((g) => !/EditSelectedRecords/i.test(g)), BULK_EDIT_ITEM] : added;
  return { removed, hidden, added: items, unreadable: override === null };
}
// Bulk edit is offered when the detail mixes in `RecordsGroupEditing` or names the `editSelectedRecords` action in its
// code or a binding — never in a comment — and no member named after the action is switched off.
const BULK_EDIT_NAME = /\b(?:RecordsGroupEditing\b|\w{0,40}[eE]ditSelectedRecords)/;
const BULK_EDIT_MEMBER = /\b(\w{0,40}[eE]ditSelectedRecords\w{0,40})\s{0,5}:/g;
function withoutComments(text, spans) {
  let out = "", from = 0;
  for (const [open, close] of spans) {
    if (text[open] !== "/") continue;
    out += text.slice(from, open) + " ";
    from = close + 1;
  }
  return out + text.slice(from);
}
function offersBulkEdit(body, spans) {
  if (!BULK_EDIT_NAME.test(withoutComments(body, spans))) return false;
  const members = [...new Set([...codeOnly(body).matchAll(BULK_EDIT_MEMBER)].map((m) => m[1]))];
  return !members.some((name) => switchedOff(body, name, spans));
}

// PER-ROW LOCKS: the row actions a detail enables or disables row by row, from the row's own data (an order status, a
// right). A row-action getter overridden to bind its `Enabled` to an attribute other than the selection state the
// standard menu binds is one. An `onActiveRowChange` override joins it when it sets one of those bound attributes as
// the user moves to another row; on its own, or setting anything else, it is no lock. A getter switched off removes
// the action for every row: that is the `Row actions` row, not a lock. Each lock is `{ action, member }` — the action
// in the user's words, the Classic member that does it — in a stable order; empty when the detail locks no row.
const ACTIVE_ROW_HOOK = "onActiveRowChange";
const ENABLED_BINDING = /\bEnabled\s{0,5}:\s{0,5}\{\s{0,5}bindTo\s{0,5}:\s{0,5}["'](\w{1,80})["']/g;
const SELECTION_BINDINGS = new Set(["isSingleSelected", "isAnySelected", "isEnabled", "getEditRecordButtonEnabled"]);
const SETS_ATTRIBUTE = /\bthis\.(?:set\s{0,5}\(\s{0,5}["'](\w{1,80})["']|\$(\w{1,80})\s{0,5}=(?!=))/g;
function rowLockMembers(body, spans) {
  const bound = new Map();
  for (const [action, g] of ROW_ACTION_GETTERS) {
    if (switchedOff(body, g, spans)) continue;
    const attrs = [...(lastMemberCode(body, g, spans, { raw: true })?.code || "").matchAll(ENABLED_BINDING)]
      .map((m) => m[1]).filter((a) => !SELECTION_BINDINGS.has(a));
    if (attrs.length) bound.set(action, { member: g, attrs });
  }
  const locked = [...bound].map(([action, { member }]) => ({ action, member }));
  const boundAttrs = new Set([...bound.values()].flatMap((b) => b.attrs));
  const hookSets = [...(lastMemberCode(body, ACTIVE_ROW_HOOK, spans, { raw: true })?.code || "").matchAll(SETS_ATTRIBUTE)].map((m) => m[1] || m[2]);
  if (hookSets.some((a) => boundAttrs.has(a))) locked.push({ action: "the actions on the selected row", member: ACTIVE_ROW_HOOK });
  return locked;
}

// Multi-select as the detail declares it: `off` when `isMultiSelectVisible` is switched off, `conditional` for any
// other override, `null` for the standard behaviour.
function multiSelectMode(body, spans) {
  const starts = memberValueStarts(body, "isMultiSelectVisible", spans);
  if (!starts.length) return null;
  return switchedOff(body, "isMultiSelectVisible", spans, starts) ? "off" : "conditional";
}

// The attribute names a filter body reads: `this.$Name` and `this.get("Name")`.
const ATTRIBUTE_READ = /this\.\$(\w{1,80})|this\.get\(\s{0,5}["'](\w{1,80})["']\s{0,5}\)/g;
// The attributes the USER changes: an element of the detail diff named after it or bound to it (its control), or an
// assignment (`this.$Name = …`, `this.set("Name", …)`) outside the members that run once when the list opens. An
// attribute set only while the list initialises (the current user's contact, today's date with no control to change
// it) narrows the list the same way on every visit — a fixed filter. One small pattern per shape, merged.
const ATTRIBUTE_CONTROLS = [/["']?name["']?\s{0,5}:\s{0,5}["'](\w{1,80})["']/g, /["']?bindTo["']?\s{0,5}:\s{0,5}["'](\w{1,80})["']/g];
const ATTRIBUTE_ASSIGNMENTS = [/this\.\$(\w{1,80})\s{0,5}=(?!=)/g, /this\.set\(\s{0,5}["'](\w{1,80})["']/g];
// The spans of every layer's members with these names, as [open, close] offsets.
function memberSpans(body, names, spans) {
  const out = [];
  for (const name of names) {
    for (const start of memberValueStarts(body, name, spans)) {
      const fm = /^(?:function\b[^(){}]{0,80})?\([^)]{0,200}\)\s{0,20}\{/.exec(body.slice(start, start + 400));
      const inner = fm ? braceBody(body, start + fm[0].length - 1) : null;
      if (inner != null) out.push([start, start + fm[0].length + inner.length]);
    }
  }
  return out;
}
// Every layer's `diff` array, as [open, close] offsets: the controls the detail puts on its list. The tools-menu
// override (`addToolsButtonMenuItems`) builds its items in code, so its spans are a control surface too.
const MAX_DIFF_LEAD = 80;
function diffSpans(body, spans) {
  const out = [];
  for (const start of memberValueStarts(body, "diff", spans)) {
    const open = body.indexOf("[", start);
    const close = open >= 0 && open - start <= MAX_DIFF_LEAD ? matchingBracket(body, open, spans) : -1;
    if (close > open) out.push([open, close]);
  }
  return out;
}
function matchingBracket(body, open, spans) {
  let depth = 0;
  for (let i = open; i < body.length; i++) {
    if (insideSpan(spans, i)) continue;
    if (body[i] === "[") depth++;
    else if (body[i] === "]" && --depth === 0) return i;
  }
  return -1;
}
// The attributes a user changes on the list: a control in the detail's own `diff` or tools menu binds to it or is
// named after it, or a method such a control binds (a button's `click`, a menu item's `Click`) assigns it. A name or `bindTo` anywhere else (a config a
// method returns, a comment, a string) is no control, and an assignment anywhere else (init, a grid-data load, a
// sandbox message from the master list) sets the attribute for the user, so its filter is fixed.
function changedAttributes(body, spans = literalSpans(body)) {
  const diffs = [...diffSpans(body, spans), ...memberSpans(body, ["addToolsButtonMenuItems"], spans)];
  const inDiff = (i) => !insideSpan(spans, i) && diffs.some(([a, b]) => i > a && i < b);
  const controlled = (re) => [...body.matchAll(re)].filter((m) => inDiff(m.index)).map((m) => m[1]);
  const handlers = memberSpans(body, [...new Set(controlled(ATTRIBUTE_CONTROLS[1]))], spans);
  const inHandler = (i) => handlers.some(([a, b]) => i >= a && i <= b);
  return new Set([...ATTRIBUTE_CONTROLS.flatMap(controlled),
    ...ATTRIBUTE_ASSIGNMENTS.flatMap((re) => [...body.matchAll(re)].filter((m) => inHandler(m.index)).map((m) => m[1]))]);
}

// The kind of control a quick filter needs, read off the attribute's declared data type.
function filterKind(body, attr) {
  const m = new RegExp(String.raw`["']?${reEsc(attr)}["']?\s{0,5}:\s{0,5}\{[^{}]{0,400}?DataValueType\.(\w{1,30})`).exec(body);
  const type = m ? m[1] : null;
  if (/^(?:DATE|DATE_TIME|TIME)$/.test(type || "")) return "date";
  if (type === "BOOLEAN") return "toggle";
  return "value";
}

// The windows of text around every profile-saving call, collected once; an attribute named inside one is kept in the
// user's profile, as in a toggle handler that flips the attribute and then saves the filters.
function profileWindows(body) {
  return [...body.matchAll(PROFILE_SAVE)].map((m) => body.slice(Math.max(0, m.index - PROFILE_WINDOW), m.index + PROFILE_WINDOW));
}

// The column filters a body builds, each with the column, its value expression and its offset. One pattern per call
// shape: a comparison filter and an IN filter.
const COMPARISON_FILTER = /ComparisonType\.\w{1,40}\s{0,10},\s{0,10}["'](\w{1,80})["']\s{0,10}(?:,\s{0,10}([^)]{0,200}))?\)/g;
const IN_FILTER = /createColumnInFilterWithParameters\s{0,10}\(\s{0,10}["'](\w{1,80})["']\s{0,10},\s{0,10}([^)]{0,200})\)/g;
function columnFilterCalls(code) {
  return [COMPARISON_FILTER, IN_FILTER].flatMap((re) => [...code.matchAll(re)].map((m) => ({ column: m[1], value: m[2] || "", index: m.index })));
}
// The `if (…) { … }` blocks of a body, each with its condition and its span: a filter added inside one whose
// condition reads an attribute is switched by that attribute, the inline toggle shape.
const IF_HEAD = /\bif\s{0,5}\(([^{};]{0,300})\)\s{0,5}\{/g;
function guardedBlocks(code) {
  const blocks = [];
  for (const m of code.matchAll(IF_HEAD)) {
    const open = m.index + m[0].length - 1;
    const inner = braceBody(code, open);
    if (inner != null) blocks.push({ cond: m[1], start: open, end: open + inner.length + 1 });
  }
  return blocks;
}
// Locals that hold an attribute (`var d = this.get("OnDate")`): a filter whose value is the local reads the attribute.
const ATTRIBUTE_ALIAS = /\b(?:var|let|const)\s{1,5}(\w{1,80})\s{0,5}=\s{0,5}this\.(?:\$(\w{1,80})|get\(\s{0,5}["'](\w{1,80})["']\s{0,5}\))/g;
// A method `getFilters` calls on the detail itself: the filters it adds belong to `getFilters` too.
const OWN_CALL = /\bthis\.(\w{1,80})\s{0,5}\(/g;
const MAX_FILTER_HELPERS = 20;
const NOT_HELPERS = new Set(["callParent", "get", "set", "getFilters"]);

// ONE reading of the detail's `getFilters`, split into its two halves. QUICK filters: each attribute it reads that a
// control or a method of the detail changes, with the columns it switches — a filter whose value is the attribute (or
// a local holding it), or one added inside an `if` on it, directly or through a helper method `getFilters` calls there.
// FIXED columns: every other column filter of `getFilters` and its helpers. A `getFilters` with no quick filter is all
// fixed; a mixed one keeps both halves.
// Every layer's `getFilters` that the most-derived one reaches: each override down the chain while it calls
// `callParent`, bounded like the row-action scan. `undefined` when no layer overrides it, `null` when one cannot be read.
function filterChainCode(body, spans) {
  const starts = memberValueStarts(body, "getFilters", spans);
  if (!starts.length) return undefined;
  const codes = [];
  for (let k = starts.length - 1; k >= 0 && starts.length - k <= MAX_OVERRIDE_LAYERS; k--) {
    const v = memberValue(body, starts[k], { raw: true });
    if (!v) return codes.length ? codes.join("\n") : null;
    codes.push(v.code);
    if (!/\bcallParent\b/.test(v.code)) break;
  }
  return codes.join("\n");
}
export function classifyDetailFilters(body, spans = literalSpans(body)) {
  const code = filterChainCode(body, spans);
  if (code == null) return { present: code === null, quickFilters: [], fixedColumns: [] };
  const changed = changedAttributes(body, spans);
  const attrs = [...new Set([...code.matchAll(ATTRIBUTE_READ)].map((m) => m[1] || m[2]))].filter((a) => changed.has(a));
  const named = new Map(attrs.map((a) => [a, new RegExp(String.raw`\b${reEsc(a)}\b`)]));
  const aliases = [...code.matchAll(ATTRIBUTE_ALIAS)].map((m) => ({ local: new RegExp(String.raw`\b${reEsc(m[1])}\b`), attr: m[2] || m[3] }));
  const reads = (text, a) => named.get(a).test(text) || aliases.some((x) => x.attr === a && x.local.test(text));
  const blocks = guardedBlocks(code);
  const guardsAt = (index) => attrs.filter((a) => blocks.some((b) => index > b.start && index < b.end && reads(b.cond, a)));
  const tied = (value, index) => [...new Set([...attrs.filter((a) => reads(value, a)), ...guardsAt(index)])];
  const calls = columnFilterCalls(code).map((c) => ({ column: c.column, attrs: tied(c.value, c.index) }));
  const helperCalls = [...code.matchAll(OWN_CALL)].filter((m) => !NOT_HELPERS.has(m[1])).slice(0, MAX_FILTER_HELPERS);
  for (const m of helperCalls) {
    const helper = lastMemberCode(body, m[1], spans, { raw: true });
    const guards = guardsAt(m.index);
    for (const c of helper ? columnFilterCalls(helper.code) : []) {
      calls.push({ column: c.column, attrs: [...new Set([...attrs.filter((a) => named.get(a).test(c.value)), ...guards])] });
    }
  }
  const windows = attrs.length ? profileWindows(body) : [];
  const quickFilters = attrs.map((attribute) => ({ attribute, kind: filterKind(body, attribute),
    columns: [...new Set(calls.filter((c) => c.attrs.includes(attribute)).map((c) => c.column))],
    persisted: windows.some((w) => named.get(attribute).test(w)) }));
  return { present: true, quickFilters, fixedColumns: [...new Set(calls.filter((c) => !c.attrs.length).map((c) => c.column))] };
}

// The fixed half of a detail's filters: the columns `classifyDetailFilters` read as fixed. When it read none, a body
// that still builds column filters (deeper than one helper) names them body-wide — comparison and IN filters alike —
// less the quick filters' columns, so a fixed filter is never dropped because a quick filter sits beside it.
const BODY_FILTER_COLUMN = /ComparisonType\.\w{1,40}\s{0,10},\s{0,10}["']([A-Za-z]\w{0,80})["']/g;
const BODY_IN_FILTER_COLUMN = /createColumnInFilterWithParameters\s{0,10}\(\s{0,10}["']([A-Za-z]\w{0,80})["']/g;
function fixedFilterSignal(body, filters) {
  if (!filters.present) return { fixedFilters: false, filterCols: [] };
  if (filters.fixedColumns.length) return { fixedFilters: true, filterCols: filters.fixedColumns };
  if (!/createColumn(?:In)?Filter\w{0,40}/.test(body)) return { fixedFilters: false, filterCols: [] };
  const quickCols = new Set(filters.quickFilters.flatMap((q) => q.columns));
  const bodyCols = [BODY_FILTER_COLUMN, BODY_IN_FILTER_COLUMN].flatMap((re) => [...body.matchAll(re)].map((m) => m[1]));
  const rest = [...new Set(bodyCols)].filter((c) => !quickCols.has(c));
  // with no quick filter every column filter is fixed, named or not; beside one, only the columns no quick filter owns
  if (!filters.quickFilters.length) return { fixedFilters: true, filterCols: rest };
  return { fixedFilters: rest.length > 0, filterCols: rest };
}

// The whole inventory of one detail body. Every key is always present, so a reader never type-checks it. `filters`
// is the `classifyDetailFilters` result when the caller already has it.
export function scanDetailFeatures(body, spans = literalSpans(String(body || "")), filters = null) {
  const text = String(body || "");
  const styling = lastMemberCode(text, "prepareResponseCollectionItem", spans);
  // a detail that overrides `getSummaryVisible` to return nothing or `false` shows no summaries
  const summaries = [...text.matchAll(/\b(?:SummaryModuleV2|getSummaryVisible|getSummaryModuleSandboxId)\b/g)].some((m) => !insideSpan(spans, m.index))
    && !switchedOff(text, "getSummaryVisible", spans);
  return {
    sort: gridSortOf(text, spans),
    toolsMenu: toolsMenuDeviations(text, spans),
    quickFilters: (filters || classifyDetailFilters(text, spans)).quickFilters,
    multiSelect: multiSelectMode(text, spans),
    rowStyling: !!styling && /\bcustomStyle\b/.test(styling.code),
    rowLock: rowLockMembers(text, spans),
    summaries,
  };
}
// The order Classic loads the list in: the column whose `orderDirection` `addGridDataColumns` sets, else the
// direction `getGridSortDirection` returns with no column. `locked` when `initDetailOptions` turns `IsSortable` off,
// so the user cannot re-sort. Null when the detail keeps the default order. The members are read raw, for the column
// and attribute names they pass as strings, so every match inside a comment or a string is dropped.
const ORDER_DIRECTION_SET = /orderDirection\s{0,5}=\s{0,5}(?:this\.)?(?:Terrasoft\.)?OrderDirection\.(ASC|DESC)\b/g;
const ORDER_DIRECTION_RETURNED = /return\s{1,5}(?:this\.)?(?:Terrasoft\.)?OrderDirection\.(ASC|DESC)\b/;
const SORTED_COLUMN = /(?:addColumn|columns\.get)\s{0,5}\(\s{0,5}["'](\w{1,80})["']/g;
const SORT_LOCKED = /set\s{0,5}\(\s{0,5}["']IsSortable["']\s{0,5},\s{0,5}false\b/g;
// The receiver just before `.orderDirection`: a column added or fetched in place, or a variable holding one.
const SORT_RECEIVER = /(?:(?:addColumn|columns\.get)\s{0,5}\(\s{0,5}["'](\w{1,80})["']\s{0,5}\)|\b([A-Za-z_]\w{0,80}))\s{0,5}\.\s{0,5}$/;
const SORT_RECEIVER_WINDOW = 200;
const SORT_ASSIGNMENT_WINDOW = 300;
const codeMatches = (code, re) => {
  const spans = literalSpans(code);
  return [...code.matchAll(re)].filter((m) => !insideSpan(spans, m.index));
};
// The one column the variable was last assigned before `at` (`var c = esq.addColumn("X")`, or a ternary that fetches
// or adds the same column), else null.
function columnOfVariable(code, name, at) {
  const assigned = codeMatches(code.slice(0, at), new RegExp(String.raw`(?<![.\w$])${name}\s{0,5}=(?!=)`, "g")).at(-1);
  if (!assigned) return null;
  const from = assigned.index + assigned[0].length;
  const rhs = code.slice(from, from + SORT_ASSIGNMENT_WINDOW).split(";")[0];
  const names = [...new Set(codeMatches(rhs, SORTED_COLUMN).map((m) => m[1]))];
  return names.length === 1 ? names[0] : null;
}
// The column one `orderDirection` assignment sorts, or null when its receiver names no single column.
function sortedColumnAt(code, at) {
  const r = SORT_RECEIVER.exec(code.slice(Math.max(0, at - SORT_RECEIVER_WINDOW), at));
  if (!r) return null;
  return r[1] || columnOfVariable(code, r[2], at);
}
function gridSortOf(text, spans) {
  if (!text.includes("OrderDirection")) return null;
  const cols = lastMemberCode(text, "addGridDataColumns", spans, { raw: true });
  const sets = cols?.code ? codeMatches(cols.code, ORDER_DIRECTION_SET) : [];
  const returned = sets.length ? null : ORDER_DIRECTION_RETURNED.exec(lastMemberCode(text, "getGridSortDirection", spans)?.code || "");
  const direction = (sets[0] || returned)?.[1];
  if (!direction) return null;
  // two assignments on different columns, or one whose column is not read, name no single column
  const columns = new Set(sets.map((m) => sortedColumnAt(cols.code, m.index)));
  const column = columns.size === 1 ? [...columns][0] : null;
  const options = lastMemberCode(text, "initDetailOptions", spans, { raw: true });
  return { column, direction: direction.toLowerCase(), locked: codeMatches(options?.code || "", SORT_LOCKED).length > 0 };
}
// Every function of the feature scan, for the structural ReDoS golden.
export const DETAIL_FEATURE_SCAN_FNS = [lastMemberCode, switchedOff, toolsMenuDeviations, multiSelectMode, changedAttributes,
  filterKind, profileWindows, columnFilterCalls, guardedBlocks, classifyDetailFilters, scanDetailFeatures, fixedFilterSignal, memberSpans, diffSpans, matchingBracket, filterChainCode, gridSortOf, codeMatches, columnOfVariable, sortedColumnAt];

// ADD/EDIT MECHANISM — a detail is often NOT a plain related list: it may ADD via a LOOKUP (pick existing), call a
// backend SERVICE to link/insert, and/or be an INLINE-EDITABLE grid. These are custom behaviours the Freedom
// rebuild must reproduce (a request handler that opens the lookup then creates links / calls the service — NOT a
// default add-new). DETECT them from the body's methods (text-scan — method bodies are imperative, not statically
// eval'd); returns the mechanism descriptor or null for a plain list. Extracted for Sonar CC 15.
// Exported for a direct perf/ReDoS golden: every text-scan below uses BOUNDED quantifiers ([\s\S]{0,80}? etc.) or a
// linear global match — no nested/ambiguous quantifier — so a large adversarial body stays linear (no catastrophic
// backtracking). engine.mjs documents why the quantifiers are bounded: an unbounded one costs ~32s on 700KB. GUARDED by two goldens in
// toolkit/engines/classic-to-freedom/tests/run-mapper.mjs — a wall-clock timing bound on a ~700KB adversarial body
// ("ReDoS (timing): detectAddMode …") and a timing-independent structural assert that every `[\s\S]` run stays bounded
// ({0,N}) ("ReDoS (structural) …") — so a future edit reintroducing exponential backtracking fails a test, not prose.
// `scan` carries what `detailSchemaRecord` already computed for the same body (its literal spans and its filter reading),
// so the body is walked once; a caller with only the text gets both computed here.
export function detectAddMode(body, scan = {}) {
  const spans = scan.spans || literalSpans(body);
  const filters = scan.filters || classifyDetailFilters(body, spans);
  const svcM = /["']serviceName["']\s*:\s*["']([A-Za-z][\w.]*)["']/.exec(body);
  const methM = /["']methodName["']\s*:\s*["']([A-Za-z]\w+)["']/.exec(body);
  const lookup = /\bopenLookup\b|\baddFromLookup\b|\bgetLookupConfig\b|\bopenLookupWithMultiSelect\b|\bopenProductLookupToLink\b/.test(body);
  const editableGrid = /\bConfigurationGrid\b|ConfigurationGridUtilities|getEditableGridRowViewModelClassName|getCellControlsConfig/.test(body);
  const ecM = /enabledColum\w*\s*=\s*\[([^\]]*)\]/.exec(body); // getCellControlsConfig's editable-column allow-list
  const editableColumns = ecM ? [...ecM[1].matchAll(/["']([A-Za-z]\w+)["']/g)].map((x) => x[1]) : [];
  const openCardOverridden = /openCardByMode\s*:/.test(body);
  // Add-new DISABLED — a read-only / attach-only related list. Classic idioms: the add button forced invisible
  // (`getAddRecordButtonVisible … return false` / `addRecordButtonVisible: false` — the system-maintained
  // stage-history pattern, declared in the BASE replacing layer), or the add button removed in the diff
  // (`remove … AddTypedRecordButton`). An emptied `addRecordOperationsMenuItems` is NOT one of them: that menu holds
  // the ROW actions (Copy / Edit / Delete on existing records), read separately as `rowActionsRemoved`.
  const addDisabled = /getAddRecordButtonVisible[\s\S]{0,80}?return\s+false/.test(body)
    || /["']?addRecordButtonVisible["']?\s*:\s*false/.test(body)
    || /["']operation["']\s*:\s*["']remove["'][\s\S]{0,120}?AddTypedRecordButton/.test(body);
  const rowScan = scanRowActions(body, spans);
  // A CUSTOM grid action (e.g. "attach existing") added via addGridOperationsMenuItems → getButtonMenuItem. Capture
  // the Click handler name — that's the custom add/attach flow the Freedom rebuild must reproduce.
  const customAction = /addGridOperationsMenuItems\s*:/.test(body) && /getButtonMenuItem\s*\(/.test(body);
  const clickM = customAction ? /getButtonMenuItem\s*\(\s*\{[\s\S]{0,200}?Click\s*:\s*\{[^}]*bindTo["']\s*:\s*["'](\w+)["']/.exec(body) : null;
  // FIXED list filters — the half of a getFilters override the user never changes (`fixedFilterSignal`). The half
  // driven by an attribute the user changes is a QUICK filter on the feature inventory: reproducing it as a fixed
  // data-source filter would take the control away from the user.
  const { fixedFilters, filterCols } = fixedFilterSignal(body, filters);
  const am = { lookup, editableGrid, editableColumns, service: svcM ? svcM[1] : null, method: methM ? methM[1] : null,
    openCardOverridden, addDisabled, customAction, actionMethod: clickM ? clickM[1] : null, fixedFilters, filterCols,
    rowActionsRemoved: rowScan.removed, rowActionsUnreadable: rowScan.unreadable,
    // `editRecord` switched off: a click on a row opens nothing
    rowsOpenNothing: switchedOff(body, "editRecord", spans) };
  return hasAddMechanism(am) || hasRowActionSignal(am) ? am : null;
}

// What the detail's own BODY yields. Scan the UNION of layers: a declaration may live in a base replacing layer,
// not the top. All heuristics, but only three are overridable: `detailSchemaRecord` lets the manifest replace
// `editPage` / `editable` / `entity`; `columns` is body-derived only. Own fn for Sonar CC 15.
function detailBodySignals(scanText, p) {
  // the child edit page the detail opens on add/edit; null ⇒ the agent resolves it via list-pages
  const epM = /(?:getEditPageName|editPageName|EditPageSchemaName)[\s\S]{0,80}?["']([A-Za-z]\w+)["']/.exec(scanText);
  // an explicit `false` on the add-record button = view-only; else unknown (the read-only signal for
  // system-maintained details such as stage history)
  const viewOnly = /getAddRecordButtonVisible[\s\S]{0,80}?return\s+false/.test(scanText) || /"?addRecordButtonVisible"?\s*:\s*false/.test(scanText);
  return {
    editPage: epM ? epM[1] : null,                    // getEditPageName match, else null
    editable: viewOnly ? false : null,                // add-record hidden ⇒ view-only, else unknown
    entity: (p.entitySchemaName && p.entitySchemaName !== "?") ? p.entitySchemaName : null,
    columns: [...new Set((p.diff || []).filter((d) => d?.bindTo).map((d) => d.bindTo))],
  };
}

// `opensClassicPage` → `string | true | null`. Anything else (a number, `false`, an empty string) is NOT a recorded
// boundary and must not read as one: `false` in particular means "no, this is not a boundary", so it has to fall to
// `null` rather than to a truthy sentinel. Own fn so both readers share one normalization.
function normalizeBoundary(v) {
  if (typeof v === "string" && v.trim()) return v.trim();
  return v === true ? true : null;
}

// ONE detail-schema entry → its record, always the same shape so callers never type-check the return (the
// counterpart to `profileSchemaRecord`). Per field, a SUPPLIED answer beats a body-derived one: the manifest
// entry is what the agent verified, the scan is only a heuristic.
function detailSchemaRecord(e, scanText, p) {
  const eObj = (e && typeof e === "object") ? e : {};
  const body = detailBodySignals(scanText, p);
  const spans = literalSpans(scanText);
  const filters = classifyDetailFilters(scanText, spans);
  return {
    entity: eObj.entity || body.entity,
    columns: body.columns,
    title: eObj.title || null, // the detail schema's internal caption — never a related-list title
    // the detail's own strings in every culture (`{ Key: { culture: text } }`), null when the manifest carries none
    strings: cultureMapOf(eObj.resourceStrings),
    // the strings the detail body shows (`Resources.Strings.<Key>`), across all layers
    textKeys: referencedStringKeys(scanText),
    editPage: ("editPage" in eObj) ? eObj.editPage : body.editPage,
    editable: ("editable" in eObj) ? eObj.editable : body.editable, // tags view/attach-only; never a gate answer
    // agent-verified Reuse: the child entity already has a shipped Freedom form page (name supplied here), so
    // the Freedom related list opens that page and the Classic child page is superseded, not rebuilt.
    reuseFreedomPage: (typeof eObj.reuseFreedomPage === "string" && eObj.reuseFreedomPage) ? eObj.reuseFreedomPage : null,
    // USER-approved SECTION BOUNDARY: this child entity owns another section, so its Classic edit page
    // stays Classic and the Freedom related list keeps opening it. A STRING names that page (the honest form — the
    // plan can then print it); `true` declares the boundary and leaves the name to the body's own `editPage` read.
    // Normalized to `string | true | null` here so every reader tests one shape. NOT body-derivable: no detail body
    // states which section its child entity belongs to — that is a stand fact plus a user decision.
    opensClassicPage: normalizeBoundary(eObj.opensClassicPage),
    // Optional, and only ever supplied: the section that child entity belongs to, for the plan's wording. Never
    // inferred — an invented section name in a sentence the user is asked to approve is worse than no name.
    ownSection: (typeof eObj.ownSection === "string" && eObj.ownSection.trim()) ? eObj.ownSection.trim() : null,
    addMode: detectAddMode(scanText, { spans, filters }), // custom add/edit mechanism (lookup / service / grid / add-disabled) across ALL layers, or null
    features: scanDetailFeatures(scanText, spans, filters), // tools menu, quick filters, multi-select, row styling, summaries — across ALL layers
    error: p.error || null,
    astDiagnostics: p.astDiagnostics || [],
  };
}

// A `{ key: { culture: text } }` map (get-page's `bundle.resources.strings` shape), or null when `v` is not an object.
// Non-string and empty texts are dropped, and a key left with no culture is dropped.
function cultureMapOf(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out = {};
  for (const [key, byCulture] of Object.entries(v)) {
    if (!byCulture || typeof byCulture !== "object" || Array.isArray(byCulture)) continue;
    const cultures = Object.fromEntries(Object.entries(byCulture).filter(([c, t]) => c && typeof t === "string" && t !== ""));
    if (Object.keys(cultures).length) out[key] = cultures;
  }
  return out;
}
// The page strings the mapper reads: `resources` (key → en-US text) and `resourceStrings` (key → every culture, or
// null). A key `resourceStrings` carries takes its en-US text from them, so the text and its cultures share one source.
export function pageStringsOf(manifest) {
  const resourceStrings = cultureMapOf(manifest?.resourceStrings);
  const derived = Object.fromEntries(Object.entries(resourceStrings || {}).map(([k, c]) => [k, defaultCultureText(c)]));
  return { resources: { ...plainObject(manifest?.resources), ...derived }, resourceStrings };
}
// A sub-page's texts in the root result: the ChangeSet's `resources`, `resourceCultures` and `resourceSources`.
function pageTextsOf(cs) {
  return { resources: cs?.resources || {}, resourceCultures: cs?.resourceCultures || {}, resourceSources: cs?.resourceSources || {} };
}
// Translations are not migrated when the manifest has page strings in en-US only: `resources` without
// `resourceStrings` is what a clio that predates `resourceStrings` writes.
export const translationsMissing = (manifest) =>
  !!manifest && manifest.resources != null && manifest.resourceStrings == null;
const STRING_REF_RE = /Resources\.Strings\.([A-Za-z_$][\w$]*)/g;
// Distinct `Resources.Strings.<Key>` references in a body, in first-seen order.
function referencedStringKeys(text) {
  const keys = new Set();
  for (const m of String(text || "").matchAll(STRING_REF_RE)) keys.add(m[1]);
  return [...keys];
}

// Parse each supplied detail-schema body (#11(ii)/B2) → { entity, columns, title, editPage, editable, addMode … }
// per detail, so the mapper can resolve auto-named (SchemaNDetail) details, show related-list columns, and
// reproduce the real add/edit mechanism. Extracted from runMigration to keep it under Sonar CC 15 (S3776).
function parseDetailSchemas(manifest, bodyOf) {
  const detailSchemas = {};
  for (const [name, e] of Object.entries(manifest.detailSchemas || {})) {
    const { scanText, p } = resolveDetailBody(name, e, bodyOf);
    detailSchemas[name] = detailSchemaRecord(e, scanText, p);
  }
  return detailSchemas;
}

// ---- MEMBER LEDGER + ⛔ COVERAGE GATE --------------------------------------------------------------------
// Implements the member ledger completeness test from the Classic analysis contract:
// "every member is attributed to exactly one unit, or to a recorded zero — any member without a unit is a unit
// you have not found". Here a "unit" is a DISPOSITION:
//
//   mapped      — the ChangeSet carries a concrete Freedom artifact for it (field, rule, detail, feature, widget)
//   decision    — it reached needsDecision[], so it is on the agent's worklist
//   context     — inherited base-template content, excluded from the payload BY DESIGN (counted, never dropped)
//   unaccounted — nothing produced it. This is what the gate blocks on.
//
// The point of `context` being a real disposition rather than an omission: a template-owned member a CLIENT
// schema touched is NOT context (that is the `base-field-override` distinction), so the ledger keys on
// `fromTemplate`, which the engine derives from `schemaTouched`, not on template ownership alone.
const MEMBER_KINDS = ["diff-op", "method", "attribute", "message", "mixin", "module-dep", "resource", "detail"];
// modules that carry no page behaviour of their own (framework root / pure styling) — mirrors the mapper's own
// list; a module wrongly called inert is a silently dropped member, so it stays deliberately short.
// The only dispositions `manifest.memberDispositions` may carry — the same four the gate's remediation line tells an
// agent to use. Kept beside the ledger that reads them so the message and the check cannot drift apart.
const MEMBER_DISPOSITIONS = new Set(["ported", "dropped", "blocked", "n/a"]);
const INERT_MODULE_RX = /^(?:terrasoft|ext-base|Ext|sandbox|css!)/;
// what a method contributes to its ledger row — kept out of the source table so the table stays scannable
const methodLedgerDetail = (m) =>
  m.facts ? { lines: m.facts.lines, kinds: m.facts.kinds, trivial: m.facts.callParentOnly || m.facts.isEmpty } : null;

// A member's disposition, decided by what the pipeline actually produced for it.
function disposition(name, { fromTemplate, mapped, decided, chrome }) {
  if (mapped) return "mapped";
  if (decided) return "decision";
  // Pure decoration carries no migration answer, so `unaccounted` (which blocks the plan) would be wrong and
  // `mapped` (which claims a Freedom artifact) would be false. Ranked BELOW mapped/decision: a real artifact or a
  // recorded answer is the stronger statement and wins. Recorded, never suppressed — the member keeps its ledger
  // row and its place in the totals, so what the engine treated as decoration stays auditable.
  if (chrome) return "chrome";
  if (fromTemplate) return "context";
  return "unaccounted";
}

// The nearest ANCESTOR of a layout item that the pipeline accounted for, or null.
// A unit is often multi-member (04-units.md): the mapper deliberately emits ONE `unmapped-component` decision per
// dropped SUBTREE ROOT — its text says "and its sub-items" — so a child of an accounted block is attributed to
// that block's unit, not a gap of its own. Without this the ledger reports a block's leaves as unaccounted while
// the worklist has already covered the whole block: on a real Opportunity page that was the radio options inside
// a client `IsPrimary` control, flagged as gaps although their parent carried the decision.
function accountedAncestor(name, parentOf, isAccounted) {
  const seen = new Set([name]);
  let cur = parentOf.get(name);
  while (cur && !seen.has(cur)) {          // `seen` guards a malformed parent cycle in an untrusted body
    if (isAccounted(cur)) return cur;
    seen.add(cur);
    cur = parentOf.get(cur);
  }
  return null;
}

// Everything the ChangeSet demonstrably produced an artifact for, as a name set — the `mapped` evidence.
// The primary source is the mapper's OWN `accountedFor` list (it is what `mapUnmappedDrop` already trusts to
// decide what silently vanished). The extra sweeps below cover names the mapper keys differently from the diff
// item — a rule's target column, a detail's schema name, a resource key.
function mappedNames(changeSet) {
  const s = new Set(changeSet.accountedFor || []);
  const addAll = (list, ...keys) => {
    for (const entry of list || []) for (const k of keys) { const v = entry?.[k]; if (v) s.add(String(v)); }
  };
  for (const op of changeSet.viewConfigDiff || []) {
    if (op?.name) s.add(op.name);
    if (op?.values?.bindTo) s.add(String(op.values.bindTo).replace(/^\$/, ""));
  }
  addAll(changeSet.pageBusinessRules, "element");
  addAll(changeSet.entityBusinessRules, "targetAttribute");
  addAll(changeSet.details, "detailSchema", "classic");
  addAll(changeSet.standardFeatures, "classic", "detailSchema");
  addAll(changeSet.widgets, "classic");
  addAll(changeSet.chromeWidgets, "classic");
  for (const k of Object.keys(changeSet.resources || {})) s.add(k);
  return s;
}

// Kinds whose `item` is a deliberately AGGREGATED comma list, so each name in it really is decided. Splitting
// EVERY item on commas over-clears badly: `attribute-dependency` items read `"Amount ← Quantity, Price"`, and
// `process-launch`/`feature-toggle` items are joined name lists — so a bare `Price` (or any member whose name
// happens to match a leaked token) would be marked decided without anyone deciding it. On a real page, dependency
// column names and field names overlap heavily, so this silently cleared genuine gaps.
const AGGREGATED_DECISION_KINDS = new Set(["module-dep"]);

// The set of member names a decision covers. Plain `split(",")` + trim rather than a `\s*,\s*` pattern: the
// whitespace-padded separator backtracks super-linearly on a long run of spaces, and `item` carries stand-derived
// text — the same ReDoS discipline the process-launch scan already follows.
function decidedNames(needsDecision) {
  const decided = new Set();
  for (const d of needsDecision || []) {
    // `covers` — member ids this decision accounts for besides its own `item` (a mixin's `define()` dependency is a
    // second member of the same declaration). Without it, removing a name from an aggregated row silently drops
    // that member to `unaccounted` and the coverage gate blocks on a member that IS decided, just under another row.
    for (const c of d.covers || []) decided.add(String(c).trim());
    if (d.item == null) continue;
    const item = String(d.item);
    if (!AGGREGATED_DECISION_KINDS.has(d.kind)) { decided.add(item.trim()); continue; }
    for (const part of item.split(",")) {
      const name = part.trim();
      if (name) decided.add(name);
    }
  }
  return decided;
}

export function buildCoverage({ eff, changeSet, manifest, childCoverage = [] }) {
  const decided = decidedNames(changeSet.needsDecision);
  const mapped = mappedNames(changeSet);
  // The agent's own dispositions, supplied like `manifest.signals`: `{ "<member>": { "resolved": true,
  // "disposition": "ported"|"dropped"|"blocked"|"n/a", "note": "…" } }`. This is how a member that the engine
  // can only flag gets CLOSED — the same "verified answer beats a guess" contract the signals gate uses.
  const declared = plainObject(manifest.memberDispositions);
  const rows = [];
  // Members are keyed `<kind>:<name>`, not by bare name: a Classic diff item is usually named for the column it
  // binds, so attribute `Amount` and diff-op `Amount` coexist in one ledger. A bare-name key would let ONE
  // disposition entry clear both — over-clearing across kinds is the same silent pass the gate exists to stop.
  // A bare-name key is still accepted as a fallback so a disposition can be written either way.
  // parent links + "did the pipeline account for this name at all", for the ancestor walk below
  const parentOf = new Map((eff.items || []).filter((i) => i.parent).map((i) => [i.name, i.parent]));
  const isAccounted = (n) => mapped.has(n) || decided.has(n);
  const add = (kind, name, opts) => {
    const id = `${kind}:${name}`;
    const dec = plainObject(declared[id] ?? declared[name]);
    // The disposition must be one the CONTRACT names. Any string counted as resolved, so a typo — `"droppped"` —
    // cleared an otherwise unaccounted member and could carry `coverage.complete` to green with no valid answer
    // behind it. The gate's own remediation text emits exactly these four, so this is the same set, not a new rule.
    const agentResolved = dec.resolved === true && MEMBER_DISPOSITIONS.has(dec.disposition);
    let disp = agentResolved ? "resolved" : disposition(name, opts);
    // Only a LAYOUT member can inherit its attribution — a method/attribute/message has no parent chain.
    let via = null;
    if (disp === "unaccounted" && kind === "diff-op") {
      via = accountedAncestor(name, parentOf, isAccounted);
      if (via) disp = "decision";
    }
    rows.push({
      kind, name, id,
      disposition: disp,
      agentDisposition: agentResolved ? dec.disposition : null,
      // recorded, never silent: the ledger says WHICH unit absorbed this member, so the attribution is auditable
      viaAncestor: via,
      note: typeof dec.note === "string" ? dec.note : null,
      provenance: opts.provenance || null,
      fromTemplate: !!opts.fromTemplate,
      detail: opts.detail || null,
    });
  };

  // One declarative row per member KIND: where its members come from, how each is named, and what counts as
  // `mapped` for it. A table rather than eight near-identical loops so adding a kind is one entry — and so the
  // "did anyone account for this?" logic stays in ONE readable place.
  const SOURCES = [
    { kind: "diff-op", list: eff.items, name: (i) => i.name, prov: (i) => i.provenance,
      tpl: (i) => i.templateOwned, mapped: (i) => mapped.has(i.name) || (!!i.bindTo && mapped.has(i.bindTo)),
      // the only kind that can be decoration: it is a property of a view element, not of a method or a message
      chrome: isDecorationItem },
    // a STANDARD framework/scaffolding method (init / onSaved / validator config) is deliberately kept off the
    // worklist by the mapper, so it would otherwise land `unaccounted` and block every page. It is a recorded
    // `context` member — excluded by design and COUNTED — exactly like an inert module dep below.
    { kind: "method", list: eff.methods, name: (m) => m.name, prov: (m) => m.stack,
      // `isScaffoldingMethod`, not the NAME: an overridden `init` carrying real logic is a member to account for,
      // not context. Reading the name alone let it be excluded here at the same time the mapper dropped it from the
      // worklist — accounted for as context on both sides, and absent from the plan.
      tpl: (m) => m.fromTemplate || isScaffoldingMethod(m), mapped: () => false, detail: methodLedgerDetail },
    { kind: "attribute", list: eff.attributes, name: (a) => a.name, prov: (a) => a.provenance,
      tpl: (a) => a.fromTemplate, mapped: (a) => mapped.has(a.name),
      // an `attribute-dependency` decision is keyed "<attr> ← <cols>", so match on that prefix too
      extraDecided: (a) => [...decided].some((d) => d.startsWith(a.name + " ")),
      detail: (a) => ({ lookupFilters: a.lookupFilters, dependencies: a.dependencies.length, fnKeys: a.fnKeys }) },
    { kind: "message", list: eff.messages, name: (m) => m.name, prov: (m) => m.provenance,
      tpl: (m) => m.fromTemplate, mapped: () => false, detail: (m) => ({ mode: m.mode, direction: m.direction }) },
    { kind: "mixin", list: eff.mixins, name: (m) => m.name, prov: (m) => m.provenance,
      tpl: (m) => m.fromTemplate, mapped: () => false, detail: (m) => ({ module: m.module }) },
    // the framework root / pure styling carries no page behaviour — a recorded `context` zero, not a gap
    { kind: "module-dep", list: eff.moduleDeps, name: (d) => d.name, prov: (d) => d.provenance,
      tpl: (d) => d.fromTemplate || INERT_MODULE_RX.test(d.name), mapped: () => false },
    { kind: "detail", list: eff.details, name: (d) => d.key, prov: (d) => d.provenance,
      tpl: (d) => d.fromTemplate, mapped: (d) => mapped.has(d.key) || mapped.has(d.schemaName) },
  ];
  for (const src of SOURCES) {
    for (const entry of src.list || []) {
      const name = src.name(entry);
      add(src.kind, name, {
        fromTemplate: src.tpl(entry),
        mapped: src.mapped(entry),
        decided: decided.has(name) || (src.extraDecided ? src.extraDecided(entry) : false),
        // `?.()` rather than a ternary: only one source row supplies `chrome`, and a conditional here sits two
        // loops deep, where it costs more complexity than the fact it carries.
        chrome: !!src.chrome?.(entry),
        provenance: src.prov(entry),
        detail: src.detail ? src.detail(entry) : null,
      });
    }
  }

  const byDisposition = {};
  for (const r of rows) byDisposition[r.disposition] = (byDisposition[r.disposition] || 0) + 1;
  const unaccounted = rows.filter((r) => r.disposition === "unaccounted");
  // Counted zeros are ledger entries too (03-member-ledger.md): a kind with no members is recorded as verified
  // empty rather than omitted, so "the plan says nothing about messages" can never mean "nobody looked".
  const zeros = MEMBER_KINDS.filter((k) => !rows.some((r) => r.kind === k));
  const issues = unaccounted.map((r) =>
    `${r.kind} '${r.name}' is UNACCOUNTED — the engine produced no Freedom artifact and no decision for it. Either it maps (then the mapping must appear in the ChangeSet) or it needs a recorded answer: add manifest.memberDispositions["${r.id}"] = { "resolved": true, "disposition": "ported"|"dropped"|"blocked"|"n/a", "note": "<why>" }. Do NOT leave it silent.`);
  // SUBTREE AGGREGATION — the migration is a page TREE (Contract rule 4, step 7.3), and every other gate
  // aggregates it: `gate` blocks on `childBlocked`/`blockedTyped`/`miniPage.blocked`, `structure` on each
  // sub-page's own structure issues. Without the same here, a `Rebuild (child)` page whose methods and attributes
  // are entirely unaccounted produced a parent run with coverage.complete:true and exit 0 — the parent asserting
  // a coverage its own children do not have, which is precisely the inconsistency this change exists to remove.
  for (const sub of childCoverage) {
    if (!sub?.coverage || sub.coverage.complete) continue;
    issues.push(`${sub.role} '${sub.label}': ${sub.coverage.issues.length} of its OWN member(s) are unaccounted — a sub-page's spec is not a valid mapping while its members are unaccounted; fix it, then re-run the parent. First: ${sub.coverage.issues[0]}`);
  }
  return { complete: issues.length === 0, issues, rows, byDisposition, zeros, total: rows.length };
}

const plainObject = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});

// THE PLAN VERSION — the string an operator records in the decisions.md approval entry, and the string the
// delegated build compares that entry against. The engine has to publish it, because nothing else can: `plan.md`
// is ENGINE-WRITTEN (`--plan --out plan.md`, presented verbatim), so a version an agent hand-typed into it would
// be erased by the next `--plan` run — and an approval gate that demands a version nothing produces stops every
// run before it builds.
//
// It is a short hash over THREE manifest inputs, and only those three: `entity`, `schemas` (each entry's `pkg`
// plus its body CONTENT, in manifest order) and `planMeta`. Same manifest ⇒ same version, always, so a re-run is
// not a new version to re-approve; a changed `planMeta` or a changed main-page body ⇒ a different one, so an
// approval cannot silently carry over to a plan the user never saw.
//
// EXCLUDED because including them would make the value non-reproducible: wall-clock time; any random source; and
// every filesystem PATH — a `{ file: … }` schema entry contributes its CONTENT, never its location, so planning
// the same manifest from a fresh temporary directory yields the same version instead of inventing one.
//
// ALSO NOT COVERED, and this is a real limit rather than a safety measure: `seed`, `detailSchemas`,
// `childPageSchemas`, `profileSchemas`, `section`, `signals`, `behaviourIndex`, `targetPackage`. Each of those
// reaches the rendered plan, so a plan CAN change without the version moving — a re-mapped child page is the
// realistic case. The version is therefore a check that the approved plan and the built plan came from the same
// MAIN-PAGE inputs, not a checksum of the whole artifact. Widening the hash to those sections is the obvious
// next step and needs its own decision, because it also makes every child-schema refetch a re-approval.
// Canonicalizes EVERY manifest key that changes what the plan says — not just the main page's. An earlier
// version hashed only {entity, schemas, planMeta}, which left the plan's child pages, details, typed forms,
// mini page, section and signals OUTSIDE the version: the unit set could change materially (a detail marked
// `editPage:false` drops a whole child page) while the approved version stayed identical, so the approval gate
// authorised a plan nobody approved. Everything the manifest carries is covered here instead of an allowlist,
// because the allowlist is exactly what went stale.
const SCHEMA_BODY_ARRAYS = new Set(["schemas", "seed"]);
// Two ceilings, both learned from the suite's deep-nest DoS golden. A manifest is stand-sourced data, so it can
// be adversarially or accidentally deep AND wide. A first attempt built a canonical structure and stringified it:
// it died with a RangeError. A depth cap alone still exhausted the heap, because 24 levels of an N-element array
// is N^24 nodes. So the walk STREAMS into the hash — constant memory — and stops at whichever ceiling comes
// first. Past a ceiling the rest of that subtree collapses to one sentinel: the version stops DISTINGUISHING
// changes beyond that point, a bounded loss of resolution, never a crash and never a different value for the
// same input. Real bundles nest a handful of levels and a few thousand nodes.
const PLAN_VERSION_MAX_DEPTH = 24;
const PLAN_VERSION_MAX_NODES = 200000;
// An entry whose `file` cannot be read contributes this FIXED sentinel — never the path, never the error text, both
// of which are machine-specific and would break reproducibility. Two distinct unreadable entries therefore hash
// alike; that is the same bounded loss of resolution the depth/node ceilings already accept.
const PLAN_VERSION_UNREADABLE = "unreadable";
// The body CONTENT one `schemas`/`seed` entry contributes. The walk reaches entries the RUN never needed — a
// `reuseFreedomPage` child that `foldOneChildPage` returns early on, an unreferenced `childPageSchemas` bundle — so
// an entry with neither `body` nor `file`, AND one whose `file` does not resolve, both contribute a sentinel rather
// than throwing ENOENT out of `runMigration` and failing (exit 1) a manifest that planned fine. Same reasoning as
// the missing-both case: an unreadable entry is the gate's problem, not the version's.
function schemaBodyFor(e, readBody) {
  if (!e || (e.body == null && !e.file)) return "";
  try {
    return String(readBody(e));
  } catch {
    return PLAN_VERSION_UNREADABLE;
  }
}
// The `schemas`/`seed` leg, extracted so `feedPlanVersion` carries one branch per shape rather than three
// (the repo pins Sonar cognitive complexity 15, and this is the hottest walk in the file).
function feedSchemaArray(h, value, readBody) {
  h.update("\u0001S");
  for (const e of value) {
    h.update(String(e?.pkg ?? ""));
    h.update("\u0001");
    h.update(schemaBodyFor(e, readBody));
    h.update("\u0001");
  }
}
function feedPlanVersion(h, value, key, readBody, state, depth) {
  if (depth > PLAN_VERSION_MAX_DEPTH || ++state.nodes > PLAN_VERSION_MAX_NODES) { h.update("\u0001cap"); return; }
  if (Array.isArray(value)) {
    // A `schemas`/`seed` entry reduces to pkg + BODY CONTENT wherever it appears — including inside a nested
    // bundle (childPageSchemas / typedPageSchemas / miniPageSchemas) — so a `{file:…}` entry contributes what it
    // CONTAINS, and re-planning the same bodies from a fresh temp dir keeps one version. An entry with neither
    // `body` nor `file`, or a `file` that does not resolve, contributes a sentinel instead of aborting the run —
    // see `schemaBodyFor`.
    if (SCHEMA_BODY_ARRAYS.has(key)) return feedSchemaArray(h, value, readBody);
    // Array order IS a plan input (it is the override chain), so it is never sorted.
    h.update("\u0001A");
    for (const v of value) feedPlanVersion(h, v, null, readBody, state, depth + 1);
    return;
  }
  if (value && typeof value === "object") return feedPlanObject(h, value, readBody, state, depth);
  h.update("\u0001P");
  h.update(value === undefined ? "null" : (JSON.stringify(value) ?? "null"));
}
// The OBJECT leg of `feedPlanVersion`, extracted so that function stays under Sonar's cognitive-complexity budget.
function feedPlanObject(h, value, readBody, state, depth) {
  // A `{ file: … }` / `{ body: … }` reference contributes its CONTENT, wherever in the manifest it sits — not
  // only inside a `schemas`/`seed` array. Before this, `section` entries and file-backed `detailSchemas` /
  // `profileSchemas` were walked generically, which hashed the PATH STRING: editing one of those files changed
  // the rendered plan and left `planVersion` identical, so an old approval authorised a plan the user never saw.
  // Reproduced on a two-file manifest: same version before and after rewriting the detail body.
  // The remaining keys (`title`, `entity`, …) are still hashed below; only `body`/`file` are replaced by content.
  if (typeof value.file === "string" || typeof value.body === "string") {
    h.update("\u0001B");
    h.update(schemaBodyFor(value, readBody));
    h.update("\u0001");
  }
  // Object key order is NOT a plan input, so keys are sorted — two manifests differing only in key order must
  // not read as two different plans.
  h.update("\u0001O");
  // Code-unit order (matches the default `.sort()`), NOT `localeCompare` — the key order here canonicalizes a
  // hash and must be byte-for-byte reproducible across machines/locales, which locale collation is not.
  for (const k of Object.keys(value).sort((a, b) => {
    if (a < b) { return -1; }
    if (a > b) { return 1; }
    return 0;
  })) {
    // `body`/`file` were already replaced by CONTENT above; hashing the raw path here as well would put the
    // temp-directory name back into the version and break re-planning the same bodies from a fresh folder.
    if ((k === "file" || k === "body") && (typeof value.file === "string" || typeof value.body === "string")) continue;
    h.update(k);
    h.update("\u0001");
    feedPlanVersion(h, value[k], k, readBody, state, depth + 1);
  }
}
// Covers EVERY manifest key that changes what the plan says. An earlier version hashed only
// {entity, schemas, planMeta}, which left the plan's child pages, details, typed forms, mini page, section and
// signals OUTSIDE it: the unit set could change materially (a detail marked `editPage:false` drops a whole child
// page) while the approved version stayed identical, so the approval gate authorised a plan nobody approved.
// Everything the manifest carries is covered here rather than an allowlist — the allowlist is what went stale.
// The one key left out is `runDiagnostics`: it records the machine the plan was produced on (skill build, clio,
// stand), not what the plan says, so a plugin or clio update between plan and build does not ask for re-approval.
// `constantsModules` is replaced by what the plan shows of it, the record-id table: re-fetching a module (reformatted,
// or holding a constant this plan never uses) leaves the plan as it was, so the approval stands; an id the plan maps
// differently moves the version.
// The user's directives (decisions.md) are covered too: each one adds rows to the pages it names, so adding one, or
// rewriting its quote, expectation or scope after approval, is a plan the user has not approved. Only those four
// fields are hashed — who recorded it and the approval entry itself stay out, or approving would move the version it
// approves. A plan with no record id and no directive hashes exactly as the manifest alone does.
// The `built-elsewhere` statuses the user's answers carry (`closedRuleAttributes`), shaped as
// `manifest.deliverableStatus` entries so the rule row, its quote and the entry checks treat them alike.
const answeredRuleStatuses = (records) => Object.fromEntries(closedRuleAttributes(records)
  .map(({ key, decision }) => [key, { status: STATUS_BUILT_ELSEWHERE, decision }]));
// `createdApp` is what create-app made (`packageNameOf` in designspec.mjs): a stand fact recorded after the approval,
// never a plan choice, so recording it leaves the approved version as it was. `decisionsWithoutDeliverable` names
// the recorded decisions that close nothing: it changes no deliverable, so listing one keeps the version too.
const PLAN_VERSION_EXCLUDED_KEYS = new Set(["runDiagnostics", "constantsModules", "createdApp", "decisionsWithoutDeliverable"]);
// The keys the version read before `decisionsWithoutDeliverable` left it. A plan approved then carries that version,
// so it is accepted beside the current one (`planVersionsOf`) and an engine update forces no re-approval.
// `deliverableStatus` stays in both: each entry is a deliverable dropped under a decision, so recording one after the
// approval is a plan the user has not approved. A decision taken during the build reaches the cells through `--decide`
// and the business rules through `Closes:` in decisions.md, neither of which moves the version.
const LEGACY_PLAN_VERSION_EXCLUDED_KEYS = new Set(["runDiagnostics", "constantsModules", "createdApp"]);
// What the version reads of a manifest key. A process step's `consent` and a plan question's `answer` are the user's
// replies to the plan: a consent is given with the approval, an answer before it, and the manifest records each once
// it is given. Recording one must not move the version the user approves (`withoutStepConsent`, `withoutAnswers`).
// An undefined value is left out, like an absent key.
const plannedValue = (k, v) => {
  if (k === "processPage") return withoutStepConsent(v);
  if (k === "openEditPage" && v && typeof v === "object") return withoutStepAnswers(v);
  return k === "planQuestions" ? withoutAnswers(v) : v;
};
// A process step's `consent` (and `timerConsent`) is the user's answer to the plan, given in the same answer as the approval and recorded
// after it, so it stays out like the approval entry: recording it must not move the version it answers.
const STEP_ANSWERS = new Set(["consent", "timerConsent"]);
const withoutStepAnswers = (entry) => Object.fromEntries(Object.entries(entry).filter(([k]) => !STEP_ANSWERS.has(k)));
function withoutStepConsent(processPage) {
  if (!processPage || typeof processPage !== "object" || !Array.isArray(processPage.steps)) return processPage;
  return { ...processPage, steps: processPage.steps.map((st) => {
    if (!st || typeof st !== "object") return st;
    return withoutStepAnswers(st);
  }) };
}
// Code-unit order, as the key sort above: a hash input must not depend on the locale.
const byCodeUnit = (a, b) => (a < b ? -1 : Number(a > b));
// The same plan as the previous scheme hashed it, or undefined when that is the current version anyway.
function legacyPlanVersionOf(current, manifest, readBody, recordIds, directives, earlierRuns) {
  const legacy = computePlanVersion(manifest, readBody, recordIds, directives, earlierRuns, true);
  return legacy === current ? undefined : legacy;
}
// The `earlier-run:<folder>@<key>` ids of the dashboards earlier migrations decided: what those runs decided is part
// of what the user approves, so a folder whose evidence changes moves the plan version. With no migration folder read
// (`earlierRuns` undefined) the ids the manifest answered stand in for them. A folded sub-page's run has none: the
// root's plan is the one approved.
function earlierRunIds(manifest, signals, { scopeSchema, earlierRuns }) {
  if (scopeSchema) return [];
  if (earlierRuns === undefined) return unreadEarlierRunQuestions(manifest.planQuestions).map((q) => q.id);
  const dashboards = signals?.dashboards?.present ? signals.dashboards.items : [];
  return earlierRunQuestions(dashboards, earlierRuns).map((q) => q.id);
}
function computePlanVersion(manifest, readBody, recordIds = [], directives = [], earlierRuns = [], legacy = false) {
  const h = createHash("sha256");
  const excluded = legacy ? LEGACY_PLAN_VERSION_EXCLUDED_KEYS : PLAN_VERSION_EXCLUDED_KEYS;
  const planned = Object.fromEntries(Object.entries(manifest).filter(([k]) => !excluded.has(k))
    .map(([k, v]) => [k, plannedValue(k, v)]).filter(([, v]) => v !== undefined));
  feedPlanVersion(h, planned, null, readBody, { nodes: 0 }, 0);
  if (recordIds.length) {
    h.update("\u0001R");
    h.update(JSON.stringify(recordIds.map(({ guid, paths }) => [guid, [...paths].sort(byCodeUnit)]).sort((a, b) => byCodeUnit(a[0], b[0]))));
  }
  if (directives.length) {
    h.update("\u0001D");
    feedPlanVersion(h, directives.map(({ id, quote, expectation, scope }) => ({ id, quote, expectation, scope })),
      null, readBody, { nodes: 0 }, 0);
  }
  if (earlierRuns.length) {
    h.update("\u0001E");
    h.update(JSON.stringify([...earlierRuns].sort(byCodeUnit)));
  }
  return "plan-" + h.digest("hex").slice(0, 12);
}

// The SETTLE clause of a `registry-target` ⚠, branched BY CAUSE. A missing component must not get one
// blanket "settle the target before building" whether it was a real component an install could recover or a name no
// action short of a re-plan can fix. The finding carries the row's structured `{kind,id}` gate, so the guidance
// can say the actionable thing:
//   • a VERSION-scoped miss (`component-absent-in-version`) — the component IS registered, just not carried by the
//     target platform version, so no package install can add it; target a version that carries it (or re-plan). This
//     branch is checked FIRST, by KIND: a gate-only branch would wrongly tell an operator to install a package for a
//     gated composite that is absent in a version, when the plan/version is the real lever.
//   • a gated COMPOSITE (a `gate.id` package, sometimes a `gate.feature`) — install/enable it and re-run the BUILD;
//     the plan is correct, so this is explicitly NOT a re-plan.
//   • anything else (no row gates the type — a fabricated `crt.*`, or a real component simply absent on the target)
//     — fix the mapping or the plan and re-run `--plan --out`, because no package install makes it appear.
// Pure and exported so the branch is unit-testable without driving a whole migration (mirrors placementIssues).
export function registrySettleGuidance(finding) {
  if (finding?.kind === "component-absent-in-version") {
    return "this is not a package-install away — the component is registered but absent in this platform version; target a version that carries it, or re-plan, before building.";
  }
  const g = finding?.gate;
  // Branch on the gate's KIND, not on `id` truthiness: `composite` is what selects the install/enable text, and an
  // unrecognized kind must NOT (a gate whose taxonomy the guidance does not read cannot be turned into an
  // instruction). `id` is still required because it IS the instruction — `gateShapeIssues` makes both a hard table
  // error, so a malformed gate fails the table check instead of silently degrading to the re-plan branch here.
  if (g?.kind === GATE_KIND.COMPOSITE && typeof g.id === "string" && g.id) {
    const feat = g.feature ? ` and enable the \`${g.feature}\` feature` : "";
    return `install the \`${g.id}\` package${feat} on the stand, then re-run the BUILD — the plan is correct, so no re-plan is needed.`;
  }
  return "this is not a package-install away — fix the mapping or the plan and re-run `--plan --out` before building.";
}
// The compositeOnly ADVISORY, computed by `validateRun` and otherwise discarded. A
// compositeOnly type deliberately carries NO gate: the platform assembles it as part of a composite and it has no
// Designer toolbar entry, so it cannot be inserted directly. Surface each as a `registry-composite-only`
// needsDecision item with GENERIC guidance — reach it through its composite host/recipe — NOT install/enable text:
// on the failing run the package WAS installed and the feature enabled, so an install/enable instruction would
// have been wrong. (Absent a gate, `registrySettleGuidance` is not called here.)
//
// SCOPE — only a compositeOnly type the BUILD AGENT must place STANDALONE (a standard-feature / profile-card
// deliverable). A compositeOnly type the ENGINE already positioned in the view (`viewConfigDiff` / `tableElements`
// — every container and field, e.g. `crt.TabContainer` / `crt.HeaderContainer`, most of which are compositeOnly)
// needs no "reach it via its host" advice: the engine placed it, the agent never drags it from a toolbar. Surfacing
// those would flood the worklist (the majority of registry types are compositeOnly) and blame the operator for a
// type the engine chose — the same rule the registry-target check already honours. Extracted from
// reportRegistryFindings (Sonar S3776) alongside `collectResolvedGates`.
export function buildCompositeOnlyDecisions(changeSet, regRun, sourceNote) {
  const enginePositioned = new Set();
  for (const op of changeSet.viewConfigDiff || []) if (op?.values?.type) enginePositioned.add(op.values.type);
  for (const el of changeSet.tableElements || []) if (el?.componentType) enginePositioned.add(el.componentType);
  // a STANDARD FEATURE's gate type (crt.FileList = Attachments, crt.ApprovalList = Approvals, …) is
  // ALREADY a row in the Layout table ("template-provided" / "native"), and that these features are composite
  // (built via their recipe, not dragged from a toolbar) is general Creatio knowledge the skill already carries.
  // Re-stating it as a per-plan ⚠ Confirm just duplicates the Layout, so skip a composite-only advisory whose type
  // is a standard feature present on this page. A NON-standard composite-only type the agent must place standalone
  // has no Layout row and keeps its advisory.
  const featureTypes = new Set();
  for (const f of changeSet.standardFeatures || []) { const t = featureVerifyType(f.feature); if (t) featureTypes.add(t); }
  for (const a of regRun.advisories || []) {
    if (a.kind !== "composite-only" || enginePositioned.has(a.componentType) || featureTypes.has(a.componentType)) continue;
    changeSet.needsDecision.push({ kind: "registry-composite-only", item: a.componentType,
      reason: `this run emits \`${a.componentType}\` — ${a.why} — but it is a COMPOSITE-ONLY component: the platform assembles it as part of a composite and it has no Designer toolbar entry, so it cannot be inserted directly. Reach it through its composite host/recipe (the page/recipe that owns it) rather than adding it as a standalone element. ${sourceNote}.` });
  }
}
// The component registry ONE run uses, resolved once: the mapper reads it to decide whether a component newer than
// the vendored index can be built (`carriesComponent`), and `reportRegistryFindings` judges the emitted types against
// the same answer, so the build decision and the check cannot read two different exports.
// The reader is CONTAINED the same way `bodyOf` contains a schema entry's `file`: a RELATIVE path must resolve
// under the manifest's base dir, an ABSOLUTE one is an explicit caller choice (the harvested manifests live in a
// temp dir outside the repo, so absolute paths are the normal case). A manifest is operator-supplied, not the
// untrusted stand input the parser pin guards — but the repo already treats manifest paths this way and one
// surface behaving differently is how the next reader learns the wrong rule.
function resolveRunRegistry(manifest, baseDir) {
  const readRegistryFile = (f) => {
    if (!path.isAbsolute(f)) {
      const base = path.resolve(baseDir);
      const resolved = path.resolve(base, f);
      if (resolved !== base && !resolved.startsWith(base + path.sep))
        throw new Error(`relative path '${f}' escapes the manifest base directory`);
      return fs.readFileSync(resolved, "utf8");
    }
    return fs.readFileSync(f, "utf8");
  };
  return resolveRunIndex(manifest, { readFile: readRegistryFile });
}
// RUN-level registry: a fold inherits the root's resolved registry unless its own bundle names one.
function runRegistryFor(manifest, baseDir, inherited) {
  const ownsRegistry = manifest.componentRegistry != null || manifest.platformVersion != null;
  return !ownsRegistry && inherited ? inherited : resolveRunRegistry(manifest, baseDir);
}
// REGISTRY CHECK, at RUN time, lifted out of `runMigration` (Sonar CC 15): it is a self-contained pass that
// reads the manifest and appends to `changeSet.needsDecision`, and inside the driver its guards also carried
// that function's nesting weight.
//
// TEST-ONLY EXPORT — no production caller outside this module. `runMigration` is the public surface; this is
// exported (like `buildCoverage` / `registrySettleGuidance`, the same convention) so a test can drive it against a
// hand-built changeSet. The decision to KEEP it is taken explicitly rather than left implicit.
// The reason it cannot be replaced by an end-to-end fixture is a property of the mapper, not a gap in the tests:
// `resolveProps` ALWAYS also writes `values.type` for a table element, so in any changeSet a real run can produce,
// the `viewConfigDiff` source of `enginePositioned` already covers every type the `tableElements` source would —
// a "realistic fixture that naturally emits a table element" therefore cannot isolate the `tableElements` branch,
// because the other branch would satisfy the assertion first. Deleting that line would leave the e2e test green.
// The branch's OUTCOME is covered end-to-end regardless (`run-mapper.mjs` asserts the `registry-composite-only`
// items `runMigration` does and does not push); this export exists solely so the tableElements SOURCE has a
// non-vacuous test of its own. Do not call it from production code.
export function reportRegistryFindings(changeSet, manifest, baseDir, reg = resolveRunRegistry(manifest, baseDir)) {
  // REGISTRY CHECK, at RUN time. The CI check proves the TABLE is sound; this one judges what THIS run emits
  // against the registry it could resolve — the stand's own export when the manifest carries one, else the
  // vendored index. Same severity rule as the CI check, so a finding cannot mean two things.
  //
  // A missing component is a needsDecision item, not a gate block, and the reason is that the source can be
  // WEAKER than the run: with no `componentRegistry` and no `platformVersion` the check runs against a UNION of
  // every indexed version, and blocking a plan on a union check would stop a migration whose stand is simply newer than
  // the vendored index. The item states which source answered, so an operator can tell "your stand does not carry
  // this" from "nobody asked your stand".
  const regRun = validateRun(changeSet, { index: reg.index, version: reg.version });
  const REG_SOURCE_NOTE = {
    "stand-export": `checked against the TARGET STAND's own component registry (version ${reg.version})`,
    "vendored-pinned": `checked against the engine's vendored component index, pinned to ${reg.version}`,
    "vendored-union": `checked against the engine's vendored component index, over the UNION of ${reg.index.meta.versions.length} platform versions — a type present in ANY of them passes, so this does NOT prove the target stand carries it; supply \`manifest.componentRegistry\` (the stand's registry export) or \`manifest.platformVersion\` to make it a real per-version check`,
    "unreadable-export": `the manifest NAMED a component registry (\`${reg.file || "?"}\`) but the engine could not read it (${reg.error || "unknown error"}) — this run fell back to the vendored index, so nothing here reflects your stand`,
  };
  if (reg.source === "unreadable-export")
    changeSet.needsDecision.push({ kind: "registry-source", item: "componentRegistry", reason: REG_SOURCE_NOTE["unreadable-export"] });
  for (const f of regRun.findings) {
    const where = f.presentIn ? ` (the registry carries it in ${f.presentIn.join(", ")})` : "";
    // The verdict clause is its own statement: the two arms differ (one names no version at all), and nesting the
    // version arm inside the sentence made the reason a three-deep template nobody could read at the call site.
    const verdict = f.kind === "unknown-component"
      ? "the component registry carries NO component of that name"
      : `it is ABSENT in ${f.version}`;
    // carry the row's structured gate on the item (so a consumer branches by kind, not by string), and
    // let the SETTLE clause say the actionable fix for THIS cause instead of one blanket sentence for every miss.
    changeSet.needsDecision.push({ kind: "registry-target", item: f.componentType, gate: f.gate || null,
      reason: `this run emits \`${f.componentType}\` — ${f.why} — and ${verdict}${where}. ${REG_SOURCE_NOTE[reg.source]}. A page built on a type the stand cannot resolve does not render, so ${registrySettleGuidance(f)}` });
  }
  buildCompositeOnlyDecisions(changeSet, regRun, REG_SOURCE_NOTE[reg.source]);
}

// Read one schema entry's body — inline `body`, else its `file` read from under `baseDir`. Module-level so its
// path-safety branches don't count against runMigration's cognitive complexity (Sonar S3776).
function readSchemaBody(e, baseDir) {
  if (e?.body != null) return String(e.body);
  // E5: a clear error (not a cryptic `path.resolve(baseDir, undefined)` TypeError) when an entry has neither an
  // inline body nor a string `file`; and contain the path so a `file: "../…"` can't read outside baseDir.
  if (!e || typeof e.file !== "string" || !e.file)
    throw new Error(`schema entry for pkg '${e?.pkg ?? "?"}' has neither an inline 'body' nor a string 'file'`);
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, e.file);
  // Containment applies to EVERY `file`, relative OR absolute — otherwise an arbitrary file can be read: the manifest is
  // stand-derived / untrusted, so a `file` that resolves outside the manifest base dir — a `../…` escape OR an
  // absolute path like `/etc/passwd` — is refused, never read into the plan. A caller that legitimately needs files
  // from a directory sets `baseDir` to contain them (the golden fixtures pass `baseDir: FIX` with relative `file`s);
  // no real manifest uses `file` at all (bodies are inlined), so nothing depends on reading outside `baseDir`.
  if (resolved !== base && !resolved.startsWith(base + path.sep))
    throw new Error(`schema 'file' escapes the manifest base directory (path traversal): '${e.file}'`);
  return fs.readFileSync(resolved, "utf8");
}

// The "matched nothing on the whole surface" index reports — only the ROOT run can judge them (a folded scope sees
// one page's rows, so a sibling's answer would look unmatched). Assigns all three so its three root/else branches
// don't count against runMigration's cognitive complexity (Sonar S3776).
function assignRootIndexKeys(behaviourIndex, scopeSchema, behaviourIndexInput, stubIndex, rootAlias) {
  const root = !scopeSchema;
  behaviourIndex.unmatched = root ? unmatchedIndexKeys(behaviourIndexInput, stubIndex, rootAlias) : [];
  // wiringOnly ⛔ a plan gap (planGaps) · wiringOnlyUnresolved ⚠ no module to read a body from
  Object.assign(behaviourIndex, root ? wiringOnlyKeys(behaviourIndexInput, stubIndex, rootAlias) : NO_WIRING_ONLY);
}
// THE run's entity: the manifest's own value when it named a real one, else the entity the merged schema chain
// reports. The list page's data-source and the result's `entity` must name the SAME object. Module-level (S3776).
function resolveRunEntity(manifest, eff) {
  return manifest.entity && manifest.entity !== "?" ? manifest.entity : eff.entity;
}
// The design-spec options for a SUB-PAGE render (child / mini / typed per-type form): always `embedded` (it is only
// ever nested into the parent plan), with `formOnly` propagated for the typed fold (checklistOpts carries
// isChildPage/isMiniPage but NOT formOnly). A record page (none of these) renders with the plain specOpts. Module-
// level so its branching does not count against runMigration's cognitive complexity (Sonar S3776 — review Rita).
function subPageSpecOpts(specOpts, opts) {
  if (!isNestedFold(opts)) return specOpts;
  return { ...specOpts, embedded: true, ...(opts.formOnly ? { formOnly: true } : {}), ...(opts.statusPageKey ? { statusPageKey: opts.statusPageKey } : {}),
    // a child page's related lists are read in their own blocks under the parent plan's `### Child page mappings`
    ...(opts.isChildPage ? { detailFeaturesInMappings: true } : {}) };
}
// Count needsDecision entries by kind → { kind: n }. Module-level so its loop doesn't count against runMigration.
function tallyByKind(decisions) {
  const out = {};
  for (const d of decisions) out[d.kind] = (out[d.kind] || 0) + 1;
  return out;
}
// The parse-diagnostic POOL — every schema body's AST diagnostics, tagged by owner (main/seed, detail:<n>,
// profile:<n>, section) so each routes back to the body it came from. Module-level so its per-source `|| []` guards
// don't count against runMigration's cognitive complexity (Sonar S3776). Detail/profile structural diagnostics
// block the gate like a main one; section diagnostics carry `role:"section"` and are advisory (never merged).
function collectParseDiagnostics(schemas, seedTemplate, detailSchemas, profileSchemas, sectionSchemas, sectionParseErrors) {
  return [
    ...[...schemas, ...seedTemplate].flatMap((l) => (l.astDiagnostics || []).map((d) => ({ pkg: l.pkg, ...d }))),
    ...Object.entries(detailSchemas).flatMap(([name, d]) => (d.astDiagnostics || []).map((x) => ({ pkg: `detail:${name}`, ...x }))),
    ...Object.entries(profileSchemas).flatMap(([name, p]) => (p.astDiagnostics || []).map((x) => ({ pkg: `profile:${name}`, ...x }))),
    ...sectionSchemas.flatMap((l) => (l.astDiagnostics || []).map((d) => ({ pkg: l.pkg, role: "section", ...d }))),
    ...sectionParseErrors.map((e) => ({ pkg: e.pkg, role: "section", path: "", kind: `section parse error: ${e.error}` })),
  ];
}

// The directives a run applies: the root reads its decision records, a folded run inherits the root's.
const directivesForRun = (opts) => (opts.scopeSchema ? opts.inheritedDirectives || [] : directivesOf(opts.decisionRecords || []));
// A page a process step opens (process-page.mjs): read off the parsed chain, never on a nested fold, and
// recorded on the manifest so `checklistOpts` gives the same answer. Null for any other page.
function processPageOfRun(manifest, opts, { seedTemplate, schemas, eff, records, recordColumns }) {
  if (isNestedFold(opts)) return null;
  const template = processTemplateOf(seedTemplate.map((l) => l.moduleName));
  const layers = [...seedTemplate, ...schemas];
  const kind = processKindOf({ template, layers, manifest });
  recordProcessPage(manifest, { template, kind });
  return kind && processPageInfo({ template, kind, pageName: schemas.at(-1)?.moduleName, entity: resolveRunEntity(manifest, eff), records, recordColumns, items: eff.items, methods: eff.methods,
    code: pageCodeOf(layers), manifest });
}

// The open questions of a profile (process page, started processes) that keep the plan incomplete.
const processPageBlockersOf = (profile) => profile?.issues || [];
// What discovery recorded about the processes, on the root run: it holds for a record page no step opens too.
function processRecordOf(manifest, opts, processPage) {
  const recorded = !isNestedFold(opts) && !!manifest.processPage;
  const processPageBlockers = recorded && !processPage ? processStepsIssues(manifest) : processPageBlockersOf(processPage);
  return { processPageBlockers, classicProcessSteps: recorded ? classicStepsOf(manifest) : [] };
}
const recordColumnsOf = (manifest) => Object.keys(manifest.entityColumns || {});
// The values the layers' code checks before each process it starts (start-guards.mjs); `facts` says whether it starts one.
const guardsOfLayers = (facts, layers) => (facts?.processLaunch ? startGuardsOf(pageCodeOf(layers).methods) : []);
// The processes each page of the run starts: this page's own, then every folded sub-page's (child, typed, mini), so the
// root run sees the whole tree.
function processStartsOf(schemas, eff, folded, { seedTemplate, manifest }) {
  const columns = recordColumnsOf(manifest);
  const own = { from: `page ${schemas.at(-1)?.moduleName || "?"}`, launch: !!eff.processLaunch, names: eff.processNames, columnsUnknown: !columns.length,
    runtime: eff.processRuntimeLaunches || [], guards: columnGuards(guardsOfLayers(eff, [...seedTemplate, ...schemas]), columns) };
  return [own, ...folded.flatMap((f) => f.processStarts || [])];
}
// The processes the run's pages and its section start (launched-processes.mjs): the root run follows them for the
// whole tree; a nested fold only reports its own upward.
function launchedProcessesOfRun(manifest, opts, processStarts, section, sectionLayers) {
  if (isNestedFold(opts)) return null;
  const sectionStart = { from: "section", launch: !!section?.processLaunch, names: section?.processNames,
    runtime: section?.processRuntimeLaunches || [],
    // With no column list a section's checks cannot be told from its grid state (the active row, the selection).
    guards: columnGuards(guardsOfLayers(section, sectionLayers), recordColumnsOf(manifest), []) };
  return launchedProcessesInfo({ sources: [...processStarts, sectionStart], manifest });
}
// A process page is opened by its process step: it has no section, so no add-record mini page is folded for it.
const miniPageNameOf = (processPage, mpDecl, secMpName) => (isProcessOnly(processPage?.kind) ? null : resolveMiniPageName(mpDecl, secMpName));

// The decisions the plan accounts for nowhere, by the rule the cut refuses on, so they are found before the approval
// rather than after it. The plan's own rows stand in for the tasks: a directive is cited by its rows. Checked only
// when `--plan` hands the folder's tasks over (`decisionTasks`) and a decisions.md was read.
const planUncitedDecisions = (specOpts, planGroups, decisionTasks) => (decisionTasks && specOpts.decisions
  ? uncitedDecisions(specOpts, [...planGroups, ...decisionTasks]) : []);
// The root page's own schema name (the define name of its top layer), by which `<RootPage>::` index keys address it.
// A nested fold is addressed by its `scopeSchema` instead, so it has none.
const rootAliasOf = (opts, schemas) => (opts.scopeSchema ? null : schemas.at(-1)?.moduleName || null);
// The section's actions from the replacing layers of its base schemas, on the folded section reading.
function withInheritedActions(section, sectionSeed, seedEntries, bodyOf) {
  if (!section) return;
  const names = (Array.isArray(seedEntries) ? seedEntries : []).map((e) => defineNameOf(bodyOf(e)));
  section.inheritedActions = inheritedSectionActions(sectionSeed, names);
}
// The questions only the user can answer that the engine raises itself: pages that write data when opened, dashboards
// whose Classic access rights limit who sees them, dashboards an earlier migration beside this one already decided,
// and the existing section records a section-host run could re-point.
// `earlierRuns` is undefined when no migration folder was read, and the manifest's recorded answers then stand.
// The run's plan questions: the manifest's entries, the questions the engine raises and the gaps found before any
// question could be asked. Sets `out.cardDashboards` (the plan rows) on the way.
function runPlanQuestions(out, manifest, specOpts, pageKeys, earlierRuns) {
  const pages = detectorPages(pageTree(out), out);
  const card = cardDashboardsOf(pages, manifest);
  out.cardDashboards = card.rows;
  const dashboards = specOpts.signals?.dashboards?.present ? specOpts.signals.dashboards.items : [];
  const dashboardPages = pageKeys.includes(LIST_PAGE_KEY) ? [LIST_PAGE_KEY] : [];
  return planQuestionsOf({ entries: manifest.planQuestions, opts: specOpts,
    derived: derivedPlanQuestions(out, manifest, { dashboards, dashboardPages, earlierRuns, pages },
      sharedDashboardQuestions(card.questions, dashboards, dashboardPages)),
    gaps: [...card.issues, ...dashboardAudienceIssues(dashboards, card.rows)] });
}
// A dashboard shown inside a card that the list page shows too is one rights question for both pages: the card's
// question (it asks also for a dashboard everyone sees) names the list page as well.
export function sharedDashboardQuestions(cardQuestions, dashboards, dashboardPages) {
  const listed = listedDashboards(dashboards);
  if (!dashboardPages.length || !listed.size) return cardQuestions;
  return cardQuestions.map((q) => (q.kind === "access-rights" && listed.has(q.id.slice(q.id.indexOf(":") + 1))
    ? { ...q, pages: [...new Set([...q.pages, ...dashboardPages])], question: `${q.question} The list page shows the same dashboard; the answer holds for both.` }
    : q));
}
function derivedPlanQuestions(out, manifest, { dashboards, dashboardPages, earlierRuns, pages }, cardQuestions) {
  const earlier = earlierRuns === undefined ? unreadEarlierRunQuestions(manifest.planQuestions, dashboardPages)
    : earlierRunQuestions(dashboards, earlierRuns, dashboardPages);
  const writing = dataWritingPages(out);
  const counters = counterPages(writing).map((p) => ({ pageKey: p.pageKey, label: p.label, targets: counterTargets(p) }));
  const detected = detectorQuestions({ pages, counters, reused: subPageNodes(out).filter(isReusedChild),
    directives: out.directives, targetPackage: manifest.targetPackage });
  return [...writing.map(dataOnOpenQuestion), ...cardQuestions, ...dashboardRightsQuestions(dashboards, dashboardPages), ...earlier,
    ...detected, ...sectionRecordQuestions(manifest), ...previewPageQuestions(out, manifest)];
}
// The hover-card question: raised once, by the root run, for the Classic mini page whose view mode shows a card.
const previewPageQuestions = (out, manifest) => (out.previewPage?.shows ? [previewPageQuestion(out.previewPage, manifest.entity)] : []);
// The Classic mini page view mode (the hover card) and its Freedom preview page — read by the ROOT run only: a
// nested fold is a page of the object, not the object, and a process page has no record links to hover.
function previewPageOf(manifest, { opts, processPage, miniPage, foldCtx }) {
  if (isNestedFold(opts) || isProcessOnly(processPage?.kind)) return null;
  const bundles = manifest.miniPageSchemas || {};
  const bundleOf = (schema) => {
    const key = [schema, schema + "MiniPage"].find((k) => k && bundles[k] && typeof bundles[k] === "object");
    return key ? previewBundle(bundles[key], foldCtx.baseDir) : null;
  };
  return resolvePreviewPage({ decl: manifest.previewPage, bundleOf, addMini: miniPage, entity: manifest.entity, planQuestions: manifest.planQuestions });
}
// One Classic mini page bundle for the preview reader: its raw layer bodies and their merge. `readIssue` says why the
// bundle is not read whole — a layer that cannot be loaded, does not parse, or builds its layout dynamically — so an
// empty layout is never taken for "no card".
function layerProblems(layer) {
  const dynamic = (layer.astDiagnostics || []).filter(isStructuralDiag).map((d) => `${d.path || "return"} is not static (${d.kind})`);
  return [layer.error, ...dynamic].filter(Boolean).map((why) => `${layer.pkg}: ${why}`);
}
function previewBundle(bundle, baseDir) {
  try {
    const load = (list) => (Array.isArray(list) ? list : []).map((e) => ({ pkg: e?.pkg, body: readSchemaBody(e, baseDir) }));
    const layers = load(bundle.schemas);
    const [schemas, seedTemplate] = [layers, load(bundle.seed)].map((list) => list.map((l) => parseSchema(l.body, l.pkg)));
    const eff = mergeHierarchy(schemas, { seedTemplate, noParentTemplate: bundle.noParentTemplate === true });
    return { bodies: layers.map((l) => l.body), eff, readIssue: [...seedTemplate, ...schemas].flatMap(layerProblems).join("; ") || null };
  } catch (e) { return { bodies: [], eff: null, readIssue: e.message }; }
}

// The Open edit page steps of the object are the ROOT run's: a nested fold shows the same object again.
const openEditPageOfRun = (manifest, opts, entity) => (isNestedFold(opts) ? null : openEditPageInfo(manifest, entity));
// The placements that create a section for the object, which switches its Open edit page steps: a run in one of them has
// to record the search, also when it found none. A page only a process step opens gets no section. A value the engine
// cannot read (`info` is null: `openEditPage: true`) records no search in any placement.
const CREATES_SECTION = new Set(["existing-app", "new-app", SECTION_HOST_MODE]);
const stepsNotSearched = (info, manifest, opts, processPage) => !info && !isNestedFold(opts) && !isProcessOnly(processPage?.kind)
  && (!!manifest.openEditPage || CREATES_SECTION.has(manifest.placement?.sectionHost?.mode));
const openEditPageBlockersOf = (info, manifest, opts, processPage) => (stepsNotSearched(info, manifest, opts, processPage) ? [STEPS_NOT_SEARCHED] : processPageBlockersOf(info));

export function runMigration(manifest, opts = {}) {
  const baseDir = opts.baseDir || ".";
  const bodyOf = (e) => readSchemaBody(e, baseDir);
  const parse = (list) => (Array.isArray(list) ? list : []).map((e) => parseSchema(bodyOf(e), e.pkg));
  const seedTemplate = parse(manifest.seed);
  const ownSchemas = parse(manifest.schemas);
  const pageRecords = pageRecordsOf([...seedTemplate, ...ownSchemas]);
  const { schemas, columns: recordColumns } = bindToPageRecord(ownSchemas, pageRecords, manifest,
    () => mergeHierarchy(ownSchemas, { seedTemplate, noParentTemplate: manifest.noParentTemplate === true }).items.map((i) => i.bindTo).filter(Boolean));
  // section-schema schemas (optional) — the *Section chain. Analyzed for list-page concerns the page
  // migration does not cover: add-record mini page, section actions (#8b), list columns (#2).
  // A NESTED fold (mini page, per-type typed form, child edit page — the three `foldSubPage` call
  // sites, flagged `isMiniPage` / `formOnly` / `isChildPage`) is NEVER a section scope: the ROOT run owns the section
  // and its list page. `get-classic-page-sources --schema-name <X>` still writes the module's `section` into the
  // sub-bundle, and reading it here would make the nested run demand an add-record mini page OF the sub-page — "its OWN
  // structure is incomplete" (mini) / "typed page 'X': its OWN structure is incomplete" (typed), with nothing the
  // operator could supply to clear it short of `addRecordMiniPage: false` in every sub-bundle.
  const sectionData = sectionInput(isNestedFold(opts) ? undefined : manifest.section, manifest);
  const sectionSchemas = parse(sectionData.schemas);
  // the section folded over its own template seed, computed ONCE and read by both the step-5.1 stub
  // digest below and the list-page mapping further down. See `foldSectionView`.
  const sectionSeed = parse(sectionData.seed);
  const sectionEff = foldSectionView(sectionSchemas, sectionSeed);
  // The section chain digested as its own step-5.1 scope (0 or 1) — see `sectionStubScopes` for the root-only
  // guard, the never-null schema label, and why it is a function rather than inline here.
  const sectionChangeSet = sectionChangeSetOf(manifest, opts, sectionEff);
  const sectionScopes = sectionStubScopes(manifest, opts, sectionChangeSet);
  const eff = mergeHierarchy(schemas, { seedTemplate, noParentTemplate: manifest.noParentTemplate === true }); // isMiniPage is consumed downstream (mapToFreedom / renderDesignSpec), NOT by mergeHierarchy — don't pass an inert arg here
  const processPage = processPageOfRun(manifest, opts, { seedTemplate, schemas, eff, records: pageRecords, recordColumns });
  // #11(ii)/B2 — parse each supplied detail-schema body to recover its child entity + list columns + add mode.
  const detailSchemas = parseDetailSchemas(manifest, bodyOf);
  // the embedded profile schemas a profile card renders (profiled entity + displayed columns).
  const profileSchemas = parseProfileSchemas(manifest, bodyOf);
  // RUN-level on-stand signals (see checklistOpts, which performs the same merge for the row renderers): the
  // answers live on the ROOT manifest, so a fold inherits them and a sub-bundle's own key still wins.
  const runSignals = { ...plainObject(opts.inheritedSignals), ...plainObject(manifest.signals) };
  // The project's conventions, recorded once on the ROOT manifest and inherited by every fold like the signals.
  const runConventions = runConventionsOf(manifest, opts);
  const pageStrings = pageStringsOf(manifest);
  const runRegistry = runRegistryFor(manifest, baseDir, opts.inheritedRunRegistry);
  const changeSet = mapToFreedom(eff, {
    entityColumns: byRecordAttribute(manifest.entityColumns || {}, recordColumns),
    recordColumns,                            // attribute → column of the record a process page loads
    pageParameters: boundParametersOf(processPage), // the fields a process fills, not the page's object
    likelyParameters: new Set(processPage?.parameters), // those and the ones no step names
    registry: runRegistry,                    // the run's component registry (inherited by folds) — picks a version-gated target (crt.RadioGroup)
    resources: pageStrings.resources,        // #5/#13 — localizable strings for tab/group/detail captions
    resourceStrings: pageStrings.resourceStrings, // the same strings in every Classic culture, or null
    columnTitles: byRecordAttribute(manifest.columnTitles || {}, recordColumns), // #5/#13 — entity column titles for field LABELS
    detailSchemas,                            // #11(ii)/B2 — parsed detail bodies (entity + columns + title)
    profileSchemas,                           // parsed embedded-profile bodies (entity + displayed columns)
    isMiniPage: !!opts.isMiniPage,            // mini-page fold → suppress add-mode visibility-rule noise
    isChildPage: !!opts.isChildPage,          // child edit page → build its base-page (entity-bound) fields too, don't suppress as template context
    signals: runSignals,                      // on-stand signals (dcm/…) — run-level answers, inherited by every fold
    requestPrefix: runConventions.conventions?.requestPrefix, // the project's request namespace (projectConventions); the engine default when none is recorded
    ownSignals: plainObject(manifest.signals), // …and THIS bundle's own keys alone, so a child page can tell an answer recorded for ITS entity from the parent's
    processButtons: processButtonMap(processPage), // a process page's buttons end or keep its step: no generated request handler
    siblingOf: manifest.siblingOf,            // an earlier migration built this page's twin — this bundle's own fact, never inherited by a fold
    openWrites: manifest.openWrites,          // writes on open the analysis found in code the bundle lacks (a mixin) — this bundle's own fact
    componentAvailable: (t) => carriesComponent(runRegistry, t), // a component newer than the vendored index is built only where the run's registry carries it
    registrySource: runRegistry.source,
    registryUnindexedVersion: runRegistry.unindexedVersion || null, // a pinned platformVersion the vendored index does not know
    // read BEFORE mapping, so a `build` answer on a withheld feature is mapped like any feature (strings, tips)
    featureStatus: (ids) => withheldFeatureStatus({ ...plainObject(opts.inheritedDeliverableStatus), ...plainObject(manifest.deliverableStatus) }, ids, withheldPageKey(opts)),
  });
  attachDetailAddModes(changeSet, detailSchemas);
  attachDetailFeatureDecisions(changeSet);
  // The user's directives answer this page's questions before anything renders: the root reads them from the decision
  // records, a folded sub-page inherits the root's, and each applies them under its own page key.
  const runDirectives = directivesForRun(opts);
  applySummariesDirective([{ changeSet, pageKey: withheldPageKey(opts) }], runDirectives);
  // Fold the step-5.1 answers into the rows BEFORE anything renders, so the generated `⚠ Imperative logic` table
  // carries them. Hand-appending them to the plan's `Adjustments` did not survive a re-run: `--plan --out` rewrites
  // the file, so the only link from a worklist row to the behaviour that describes it was lost on every regenerate.
  // A sub-run inherits the root manifest's answers (one report covers the whole surface) and may override them.
  const behaviourIndexInput = { ...plainObject(opts.inheritedBehaviourIndex), ...plainObject(manifest.behaviourIndex) };
  // The root page is addressed by its own schema name too, so `<RootPage>::<method>` and `<method>` both resolve on it.
  const rootAlias = rootAliasOf(opts, schemas);
  const behaviourIndex = applyBehaviourIndex(changeSet, behaviourIndexInput, opts.scopeSchema || rootAlias);
  const parseErrors = [
    ...[...schemas, ...seedTemplate].filter((l) => l.error).map((l) => ({ pkg: l.pkg, error: l.error })),
    // a detail-schema body that FAILED to parse must reach the gate too — otherwise its columns/child
    // page silently resolve to null while the plan stays green. Its error was captured per-detail above.
    ...Object.entries(detailSchemas).filter(([, d]) => d.error).map(([name, d]) => ({ pkg: `detail:${name}`, error: d.error })),
    // same rule for a profile-schema body: if it failed to parse, the card's entity/columns are
    // silently null while the plan stays green. Gate it.
    ...Object.entries(profileSchemas).filter(([, p]) => p.error).map(([name, p]) => ({ pkg: `profile:${name}`, error: p.error })),
  ];
  // Section schemas are NOT part of the effective page — `mergeHierarchy` never receives them; only their
  // regex-derived list-page signals (addRecordMiniPage / sectionActions / listColumns / processLaunch) are used,
  // and those are extracted from the source text independently of AST parse success. So a section body that
  // fails to parse (or builds its `diff` via a dynamic construct) must NOT hard-block the form-page plan — that
  // was a spurious gate BLOCK with a misleading "effective page may be INCOMPLETE" reason about a diff the page
  // never consumes. Keep section parse errors/diagnostics as ADVISORY (surfaced, not gating).
  const sectionParseErrors = sectionSchemas.filter((l) => l.error).map((l) => ({ pkg: l.pkg, role: "section", error: l.error }));
  // fail-loud parse diagnostics: constructs the AST parser could not statically resolve (dynamic call /
  // conditional / spread / unresolved identifier). Advisory, NOT blocking — surfaced so battle-testing can
  // spot bodies the static evaluator does not yet cover. Tagged with the owning schema pkg.
  const parseDiagnostics = collectParseDiagnostics(schemas, seedTemplate, detailSchemas, profileSchemas, sectionSchemas, sectionParseErrors);
  // a dynamic MAPPING-AFFECTING property (`visible: computeVisibility()`, a bound layout/hint/…) is
  // NOT structural, so it doesn't block the gate — but it silently collapsed to a DEFAULT in the ChangeSet
  // (e.g. visible:true) with no trace in the plan. Surface each as an explicit needsDecision so it lands in
  // the plan's ⚠ Confirm: the agent must wire the real dynamic behavior, not ship the static default.
  reportDynamicMappingProps(schemas, changeSet);
  // …and every OTHER recorded diagnostic in the POOL, routed to its owning member. Keyed the same way
  // `parseDiagnostics` tags its entries, so a `diff.<n>` path resolves against the body it actually came from.
  const mainChainTags = new Set([...schemas, ...seedTemplate].map((l) => diagTag(l.pkg)));
  const diagSchemaByTag = new Map([
    ...[...schemas, ...seedTemplate].map((l) => [diagTag(l.pkg), l]),
    ...Object.entries(detailSchemas).map(([name, d]) => [diagTag(`detail:${name}`), d]),
    ...Object.entries(profileSchemas).map(([name, p]) => [diagTag(`profile:${name}`), p]),
    ...sectionSchemas.map((l) => [diagTag(l.pkg, "section"), l]),
  ]);
  reportRemainingDiagnostics(parseDiagnostics, diagSchemaByTag, changeSet, templateOwnedNames(eff), mainChainTags);
  // ENUM DRIFT, advisory arm. `computeGate` consumes `mismatches` (the arm that BLOCKS); this is the other severity
  // the drift guard is specified to have: a member only the STAND carries. It must NOT block — blocking would stop
  // every migration the day a platform release adds a member — but it must reach the plan, because it is the only
  // PROACTIVE staleness signal there is. The per-element `unknown-enum-member` ⚠ fires only once some page body
  // happens to name the member; this fires on the vocabulary itself, so an operator on a newer platform is told the
  // engine's table is short before a page depends on it. Computed here rather than in `computeGate` precisely so it
  // cannot be mistaken for a gate reason.
  const drift = enumDriftIssues(manifest.enumVocabulary);   // read once: this advisory arm and computeGate
  if (drift.newMembers.length)
    changeSet.needsDecision.push({ kind: "enum-drift-advisory", item: "enumVocabulary",
      reason: `the stand carries enum member(s) this engine does not pin: ${drift.newMembers.join("; ")}. What the engine DOES know is still correct — this does not block. An element of one of these kinds is identified by name but has no numeric value, so add the member(s) to the pinned table in engine.mjs from this platform version's \`sysenums.js\`.` });
  reportRegistryFindings(changeSet, manifest, baseDir, runRegistry);

  // section analysis — union the signals across the section schema chain (last-wins for the mini page).
  const section = analyzeSectionChain(sectionSchemas, sectionData.resolvedListColumns, sectionData.listColumnIssue != null, sectionData.rowActions, mapSectionView(sectionEff));
  withInheritedActions(section, sectionSeed, sectionData.seed, bodyOf);
  // …and the LIST-PAGE ChangeSet built from those signals — the positioned machine artifact the build step consumes,
  // so the list page is a deliverable on the same footing as the form page. Signals alone render only as prose, which
  // no build step can consume. `null` when the run has no section (mini/child scope).
  // THE run's entity, resolved once: the manifest's own value when it named a real one, else the entity the merged
  // schema chain reports. Hoisted rather than repeated at each consumer, because the list page's data-source op and
  // the result's `entity` must name the SAME object — a ChangeSet that binds PDS to a different schema than the plan
  // states is a page built on the wrong table.
  const resolvedEntity = resolveRunEntity(manifest, eff);
  const listChangeSet = buildListChangeSet({ entity: resolvedEntity, section,
    entityColumns: manifest.entityColumns, sectionCode: sectionCodeForList(sectionChangeSet) });
  // The same fold for the list page's rows, scoped to the section schema so a `<Section>::<method>` key resolves
  // against them. The return is dropped: the run's coverage accounting stays the page's.
  if (listChangeSet) applyBehaviourIndex(listChangeSet, behaviourIndexInput, sectionScopeLabel(manifest));
  // typed-entity page family — a TYPED entity opens a DIFFERENT Classic edit page per record Type
  // (e.g. Document → DocumentICPage / DocumentOCPage / DocumentRegistryPage / ActPageV2). These come from
  // `list-entity-client-schemas` (the page-role graph), NOT the folded page bundle, so the agent supplies them
  // as `manifest.typedPages` (array of names or {schema,type,template,kind}). They are first-class SCOPE and a
  // build TRAP: each Type routes to its OWN Classic page, which takes precedence over a general Freedom
  // RelatedPage binding — so they were collapsed to one form and never listed. Surface them as a decision so
  // they land in the ⚠ Confirm worklist + the Plan-vs-Done table (not just prose), and in the Main-scope table.
  const typedPages = normalizeTypedPages(manifest, changeSet);
  // child pages (recursion): each CUSTOM detail's related list opens the child entity's edit form on
  // add/edit — a separate migration. Enumerate them so the plan is a tree (parent + one sub-plan each).
  const childPages = enumerateChildPages(changeSet, detailSchemas);
  // RECURSION — if the agent supplied a child edit-page's own schema (keyed by its editPage name or child
  // entity), map it here so its FULL design spec is nested in the plan, not just listed. This is the tree:
  // parent page + one real sub-mapping per related list. A CYCLE (a page reachable from itself) is what must
  // be stopped — NOT depth: a legitimately deep tree (parent → child → grandchild → …) needs to map fully, so
  // a fixed `depth >= 2` cap wrongly left the deepest levels unmapped (structure.complete=false). We track the
  // set of schema/page keys already on the current branch and skip only a key we are ALREADY inside (cycle).
  const visited = opts.visited instanceof Set ? opts.visited : new Set();
  // Run-global memo (ORTHOGONAL to the branch-local `visited` cycle guard): a child/typed/mini page reached from
  // MULTIPLE parents — a diamond in the dependency graph, e.g. a shared Attachment/lookup edit page referenced by
  // several unrelated sections — is otherwise fully re-parsed (whole acorn AST parse of its layer chain) and
  // re-merged once PER reference, turning O(distinct pages) into O(references) on a whole-package migration.
  // Cache the fully-mapped result by resolved page key and reuse it. Cache ONLY acyclic subtrees (`!treeCyclic`):
  // a subtree containing a cycle is context-dependent (whether a node is "already mapped above" depends on which
  // branch reached it), so reusing it under a different parent could mislabel a node — recompute those (rare).
  const memo = opts.memo instanceof Map ? opts.memo : new Map();
  const memoStats = opts.memoStats || { hits: 0, misses: 0 };
  // THIS page's own identity must be on the branch before its children are folded, or a detail pointing back at the
  // page itself (e.g. "related opportunities" on the Opportunity page) is never recognised as a cycle: `visited` is
  // seeded by the CALLER, so at the ROOT it is empty and the page has no key of its own in it. The child keys are
  // resolved as [editPage, entity, entity+"Page"], so the entity name is the identity a self-referencing child
  // matches on. Seeded into the FOLD context only — `visited` itself stays as the caller passed it, because
  // hollowFormIssue uses `visited.size === 0` to mean "this is the top-level page".
  const selfKeys = [manifest.entity, manifest.entity && manifest.entity + "Page"].filter(Boolean);
  // The ONE row-rendering opts object (see checklistOpts) — built here, BEFORE the fold, because each sub-page
  // derives its own from it and the renderers below reuse it verbatim. Pure in manifest + the run flags, so
  // building it early changes nothing about its value.
  const specOpts = checklistOpts(manifest, opts);
  // `targetPackage` rides on the fold context SEPARATELY from `checklistOpts` (D5/F3): `checklistOpts` is rebuilt
  // from THIS run's manifest, and a nested run's manifest is the child bundle — which carries no `targetPackage`.
  // Taking the run-level value from `opts.runTargetPackage` first makes the package gate exist at every depth.
  const runTargetPackage = opts.runTargetPackage != null ? opts.runTargetPackage : manifest.targetPackage;
  const foldCtx = { visited: new Set([...visited, ...selfKeys]), memo, memoStats, baseDir, behaviourIndexInput, checklistOpts: specOpts, targetPackage: runTargetPackage, signals: runSignals, conventions: runConventions, runRegistry, directives: runDirectives }; // shared fold context for foldSubPage (child/typed/mini)
  foldChildPages(childPages, manifest.childPageSchemas || {}, foldCtx);
  // TYPED-PAGE RECURSION — fold each per-type edit page (bundle in manifest.typedPageSchemas); `bindOnly:true` is
  // the only non-fold escape. An unresolved typed page (no bundle, not bindOnly) is a STRUCTURE issue below.
  foldTypedPages(typedPages, manifest.typedPageSchemas || {}, foldCtx);
  // ADD-RECORD MINI PAGE — the section's quick-add form. Its registration lives at the module/edit-page level
  // (SysModuleEdit miniPageSchema + miniPageModes containing "add"), NOT always in the section body, so the
  // section-body extractor alone can FALSELY report "none". Authoritative source: list-entity-client-schemas
  // (miniPageSchema), supplied as manifest.addRecordMiniPage ({schema}|false). Fold it like a typed/child page
  // via manifest.miniPageSchemas so the plan carries its FULL layout. Only meaningful when there is a section.
  const secMpName = sectionSchemas.map((l) => l.addRecordMiniPage).find((v) => typeof v === "string");
  const secMpExists = !!secMpName || sectionSchemas.some((l) => l.addRecordMiniPage === true);
  const mpDecl = manifest.addRecordMiniPage; // {schema}|"name"|false|undefined
  const mpName = miniPageNameOf(processPage, mpDecl, secMpName);
  const miniPageVerified = mpDecl !== undefined || secMpExists; // explicit {schema}/false, or the section body names one
  const miniPage = foldMiniPage(mpName, mpDecl, manifest.miniPageSchemas || {}, foldCtx);
  const previewPage = previewPageOf(manifest, { opts, processPage, miniPage, foldCtx });
  // Each wired child whose Classic edit card stays registered is asked about on THIS page, which holds its list:
  // after the fold, because whether a child is wired is known only once it is.
  changeSet.needsDecision = [...(changeSet.needsDecision || []), ...mixedNavigationDecisions(childPages)];
  const miniPageNone = mpDecl === false; // agent verified on-stand: no add mini page
  // The step-5.1 handoff index — assembled once every scope has folded, so a `behaviourIndex` key can be checked
  // against the WHOLE surface before it is reported as matching nothing.
  const stubIndex = dedupeStubScopes([
    // No schema NAME on this scope: its keys stay bare, and `<RootPage>::` keys reach it through `rootAlias` (the
    // define name of the page's top layer, see `scopeNameOf`). `planMeta.sectionSchema` names the SECTION, a
    // different schema — putting it here would label record-page rows with the list page's name.
    stubScope(MAIN_SCOPE_ROLE, opts.scopeSchema || null, changeSet, changeSet.standardMethodsFiltered),
    ...(miniPage?.stubScope ? [miniPage.stubScope] : []),
    ...typedPages.flatMap((t) => [...(t.stubScope ? [t.stubScope] : []), ...(t.childStubScopes || [])]),
    ...childPages.flatMap((c) => [...(c.stubScope ? [c.stubScope] : []), ...(c.childStubScopes || [])]),
    // SECTION SCOPE — the *Section chain can carry real custom code (a bulk section action's methods, a mixin
    // added by an ExtendParent layer). analyzeSectionChain extracts only the fixed list-page facts (filters /
    // action names / columns), so without this scope those rows never reach the step-5.1 handoff and the
    // behaviour analysis structurally cannot see list-page behaviour. Placed LAST: consumers take stubIndex[0]
    // as the record page and nested runs slice(1) for child scopes — a section entry must not shift those.
    ...sectionScopes,
  ]);
  assignRootIndexKeys(behaviourIndex, opts.scopeSchema, behaviourIndexInput, stubIndex, rootAlias);
  const decisionSummary = tallyByKind(changeSet.needsDecision);
  // Correctness check (RV1) — the four correctness signals, computed ONCE here so the CLI, the renderer, and any
  // caller share one verdict instead of each re-deriving it (or, as before, never checking it at all). This
  // does NOT throw — runMigration stays pure so the golden runner can assert blocked/clean states; the CLI
  // turns `blocked` into a loud banner + non-zero exit, and the renderer prints the banner into the artifact.
  // The operator's recorded answers on FIDELITY warnings, folded in BEFORE the gate and the renderer read them, so
  // one annotated array is what every surface reports.
  eff.warnings = applyWarningDispositions(eff.warnings, manifest);
  const gate = computeGate({ parseErrors, eff, manifest, parseDiagnostics, childPages, typedPages, miniPage, drift });
  // …and the LIST page's own verdict, on the section's evidence alone. Separate from `gate` on purpose:
  // see `computeListGate` for why a section-side gap must stop the list deliverable without stopping the form one.
  const listGate = computeListGate({ sectionParseErrors, parseDiagnostics, sectionEff, sectionLayerCount: sectionSchemas.length });
  // ⛔ STRUCTURE VALIDATOR — a systemic completeness check on the MANIFEST INPUTS, so the plan cannot be
  // generated clean while the agent skips the parts it kept dodging (detail schemas, child-page mappings).
  // Unlike the SKILL rules this is enforced in code: the CLI turns `!complete` into a loud banner + non-zero
  // exit, and the renderer prints it into the plan — the agent literally can't present a clean plan without
  // supplying the schemas. This is INPUT completeness (distinct from the correctness `gate` above).
  const structure = validateStructure({ manifest, changeSet, childPages, typedPages, section, miniPage, miniPageVerified, visited, listColumnIssue: sectionData.listColumnIssue, previewPage });
  // ⛔ COVERAGE — the MEMBER LEDGER and its gate. Every other category in this engine is gated (seed,
  // detailSchemas, childPageSchemas, typedPages, addRecordMiniPage, signals, planMeta); imperative logic was the
  // one category with neither a gate nor a worklist entry, so a page could ship with its methods, its
  // imperatively filtered lookups, its sandbox contract and its mixins entirely unaccounted for — and both gates
  // stayed green. This makes "no member silently ignored" a machine check instead of a rule in prose.
  const coverage = buildCoverage({ eff, changeSet, manifest, childCoverage: [
    ...childPages.map((c) => ({ role: "child page", label: c.resolvedFrom || c.editPage || c.entity, coverage: c.childCoverage })),
    ...typedPages.map((t) => ({ role: "typed page", label: t.schema, coverage: t.coverage })),
    ...(miniPage ? [{ role: "add mini page", label: miniPage.schema, coverage: miniPage.coverage }] : []),
  ] });
  // treeCyclic — did THIS run (or any nested child/typed/mini in its subtree) hit a cycle? Only acyclic subtrees
  // are safe to memoize (a cyclic node's "already mapped above" status depends on the branch that reached it).
  const treeCyclic =
    childPages.some((c) => c.cyclic || c.treeCyclic) ||
    typedPages.some((t) => t.cyclic || t.treeCyclic) ||
    !!(miniPage && (miniPage.cyclic || miniPage.treeCyclic));
  const out = {
    entity: resolvedEntity,
    treeCyclic,   // internal: drives the acyclic-only child-page memo (diamond reuse)
    memoStats,    // internal: { hits, misses } — child/typed/mini fold cache hits across the whole tree
    gate,        // ⛔ blocked:true ⇒ do NOT build; reasons[] lists every non-empty correctness signal
    structure,   // ⛔ complete:false ⇒ plan is structurally incomplete (missing detail/child schemas); issues[]
    coverage,    // ⛔ complete:false ⇒ a schema MEMBER is unaccounted (no artifact, no decision); rows[] = the ledger
    parseErrors, // non-empty ⇒ a schema body failed to parse: FIX before trusting the ChangeSet
    parseDiagnostics, // AST constructs not statically resolved (advisory; review during battle-testing)
    // RV10 — the Freedom PAYLOAD actually emitted into the ChangeSet/design-spec (F9-filtered: template-owned
    // content is layout context, excluded). Report this ALONGSIDE `effective.*` so a reader doesn't mistake the
    // merged totals (which include base-template context, always larger once a real seed is supplied) for
    // "silently dropped" content. The design spec/plan already count the payload — this exposes it in the JSON too.
    payload: {
      fields: (changeSet.viewConfigDiff || []).filter((o) => o.values?.control).length,
      details: (changeSet.details || []).length,
      standardFeatures: (changeSet.standardFeatures || []).length,
      pageRules: (changeSet.pageBusinessRules || []).length,
      entityRules: (changeSet.entityBusinessRules || []).length,
      cardActions: (changeSet.cardActions || []).length,
    },
    // effective Classic page (the merged 80% — INCLUDES base-template context; larger than `payload` by design)
    effective: {
      fields: eff.fields.length, tabs: eff.tabs.length, details: eff.details.length,
      rules: eff.rules.length, removed: eff.removed.length,
      // Imperative members, now reported alongside the structural ones. `methods` and `attributes` were both
      // absent from this block, so a reader of the JSON could not even see HOW MANY there were — which is why
      // "the plan mentions no attributes" and "the page has no attributes" were indistinguishable.
      methods: eff.methods.length, attributes: (eff.attributes || []).length,
      messages: (eff.messages || []).length, mixins: (eff.mixins || []).length,
      moduleDeps: (eff.moduleDeps || []).length,
      // every warning carries `severity`: `correctness` (op hit a missing item / skeletal seed ⇒ schema order (F1)
      // or seed (F2) wrong — BLOCKS the gate) or `fidelity` (the mapping is right, an effect is unrepresented —
      // advisory, and clearable via `manifest.warningDispositions`).
      warnings: eff.warnings,
      unresolvedParents: eff.unresolvedParents, // non-empty ⇒ base template not fully seeded (F2)
      seedQuality: eff.seedQuality,           // whether the seed looks like a real fetched body vs a skeleton
      features: eff.features,                 // feature toggles gating runtime visibility (union, not one state)
      referencedModules: eff.referencedModules, // UI-rendering deps outside the page-schema migration unit
    },
    decisionSummary, // needsDecision counts by kind — the agent's 20% worklist, at a glance
    changeSet,       // full Freedom ChangeSet: viewConfigDiff / *ConfigDiff / rules / details / needsDecision / …
    section,         // section-schema analysis (list page): add-record mini page, section actions, columns, quick filters
    listGate,        // the LIST page's own gate — blocked when the SECTION's evidence is incomplete, independently of `gate`
    listChangeSet,   // the LIST page's own ChangeSet: positioned grid columns / quick filters / command-bar actions
    childPages,      // custom-detail child entities whose edit page is a recursive sub-migration
    typedPages,      // per-type Classic edit-page family (typed entity) — first-class scope + precedence trap
    miniPage,        // add-record mini page (quick-add form) folded from manifest.miniPageSchemas, or null
    miniPageVerified,// whether the mini page presence/absence was actually resolved (vs assumed)
    miniPageNone,    // agent verified on-stand there is NO add mini page (manifest.addRecordMiniPage:false)
    previewPage,     // the Classic mini page view mode (hover card) and its Freedom preview page (preview-page.mjs), or null
    // The step-5.1 handoff, both legs. `stubIndex` is what goes OUT to the behaviour-analysis run (`--stubs`);
    // `behaviourIndex` records what came BACK and was folded in — including keys that matched no row.
    stubIndex,
    behaviourIndex,
  };
  // Generated artifacts the agent presents VERBATIM (it only ever paraphrased when left to author them):
  //   designSpec = the design spec alone (## Design spec — Layout/Section/Logic/Confirm)
  //   plan       = the WHOLE plan skeleton (Overview/Pages placeholders + the design spec + child pages)
  // planMeta / on-stand SIGNALS completeness — both computed by `checklistOpts` (above the fold, since every
  // sub-page needs the same object) and mirrored onto the result here, where the CLI gates read them.
  out.planMetaMissing = specOpts.planMetaMissing;
  out.signals = specOpts.signals;
  out.signalsMissing = specOpts.signalsMissing;
  // PLACEMENT completeness — the app-hosting facts. Mirrored here for the same reason as the two above: the CLI
  // gate reads the result, not the manifest.
  out.placement = manifest.placement || null;
  // `existing-section` names ONE form page; a typed entity has a form page per record type, which this mode
  // cannot target, so its plan is refused rather than half-planned as per-type rebuilds.
  if (specOpts.existingSection && (out.typedPages || []).length) {
    specOpts.placementBlockers = [...specOpts.placementBlockers, `placement.sectionHost.mode is 'existing-section' but '${out.entity}' has ${out.typedPages.length} typed form pages — this mode extends one list page and one form page only. Record the case in decisions.md and plan it with the user as a reconcile of each form page outside this mode.`];
  }
  out.placementBlockers = specOpts.placementBlockers;
  out.projectConventions = specOpts.projectConventions;
  // The sub-pages folded into this run (child, typed, mini), each carrying its own run's ids and blockers up — a
  // grandchild's already sit in its child's. The root's plan is the one approved, so it lists the whole tree's.
  const folded = [...(out.childPages || []), ...(out.typedPages || []), out.miniPage].filter(Boolean);
  out.processPage = withEditableLists(processPage, changeSet.details, manifest);
  Object.assign(out, processRecordOf(manifest, opts, processPage));
  out.processCompletionBlockers = processPage?.completionIssues || [];
  out.processListBlockers = out.processPage?.listIssues || [];
  out.processStarts = processStartsOf(schemas, eff, folded, { seedTemplate, manifest });
  out.launchedProcesses = launchedProcessesOfRun(manifest, opts, out.processStarts, section, [...sectionSeed, ...sectionSchemas]);
  out.launchedProcessesBlockers = processPageBlockersOf(out.launchedProcesses);
  out.openEditPage = openEditPageOfRun(manifest, opts, out.entity);
  out.openEditPageBlockers = openEditPageBlockersOf(out.openEditPage, manifest, opts, out.processPage);
  out.conventionsBlockers = [...new Set([...specOpts.conventionsBlockers, ...ownConventionsBlockers(manifest, opts),
    ...unlistedConstantsModules(out.changeSet, specOpts.projectConventions), ...folded.flatMap((f) => f.conventionsBlockers || [])])];
  // The plan's record-id table: the ids the builders port from (mapped change sets, Classic bodies) that a declared
  // constants module holds — this page's (its Classic page and section bodies too), and every folded sub-page's. `recordIdsUsed` touches no source when the
  // index is empty (no constants module declared).
  const schemaBodies = () => (Array.isArray(manifest.schemas) ? manifest.schemas : []).map(bodyOf);
  const sectionBodies = () => sectionData.schemas.map(bodyOf);
  out.recordIds = mergeRecordIds([recordIdsUsed(runConventions.guidIndex, [out.changeSet, out.listChangeSet, schemaBodies, sectionBodies]),
    ...folded.map((f) => f.recordIds || [])]);
  // The same ids split by the page that ports them: a constants module the plan maps a page's ids to is a module that
  // page must import (its `moduledep` row is checked), whether or not the Classic page imported it.
  out.pageRecordIds = { form: recordIdsUsed(runConventions.guidIndex, [out.changeSet, schemaBodies]),
    list: recordIdsUsed(runConventions.guidIndex, [out.listChangeSet, sectionBodies]) };
  // The user's directives ride on the ROOT result, which every later mode re-derives its groups from, so the plan,
  // the cut and `--verify` all carry the same directive rows. They are read before the plan version, which covers
  // them: a directive changes what the plan builds.
  const decisionRecords = opts.scopeSchema ? [] : (opts.decisionRecords || []);
  out.directives = directivesOf(decisionRecords);
  // The questions that state a Classic fact: `--verify` holds each to a judge's ruling on its premise.
  out.premises = premisesOf(decisionRecords);
  // The PLAN VERSION. Set BEFORE `renderPlan` can read it — it takes it off the result.
  const earlierIds = earlierRunIds(manifest, specOpts.signals, opts);
  out.planVersion = computePlanVersion(manifest, bodyOf, out.recordIds, out.directives, earlierIds);
  out.legacyPlanVersion = legacyPlanVersionOf(out.planVersion, manifest, bodyOf, out.recordIds, out.directives, earlierIds);
  out.translationsMissing = translationsMissing(manifest);
  // The page tree's groups, built once at the root: planning decisions are validated against every deliverable
  // of the whole tree, and the plan's `### Won't do` list is rendered from them. A sub-scope run renders no list.
  const planGroups = opts.scopeSchema ? null : plannedGroups(out, specOpts);
  if (!opts.scopeSchema) {
    // Rides on the root result too, so a mode that re-derives the groups from `checklistOpts(manifest)` alone (the
    // cut, `--verify`) closes the same rule attributes the plan did.
    out.decisionProvenance = specOpts.decisionProvenance;
    out.statusIssues = deliverableStatusIssues(planGroups, specOpts);
    out.noDeliverableIssues = noDeliverableIssues(manifest.decisionsWithoutDeliverable, specOpts);
    const pageKeys = publishedPageKeys(planGroups);
    out.provenanceIssues = provenanceIssues(decisionRecords, pageKeys);
    out.planQuestions = runPlanQuestions(out, manifest, specOpts, pageKeys, opts.earlierRuns);
    out.unaccountedDecisions = planUncitedDecisions(specOpts, planGroups, opts.decisionTasks);
  }
  // a SUB-PAGE's design spec (child / mini / typed per-type form) is only ever EMBEDDED into
  // the parent plan, never emitted standalone, so render it `embedded`: no "## Design spec (generated)" header, no
  // Entity/Size preamble, no Member ledger — the parent plan owns those. `formOnly` is propagated for the typed fold
  // so the per-type spec skips the List-page block (a typed page is not its own section; the base fold owns the one
  // list page). `checklistOpts` carries isChildPage/isMiniPage but NOT formOnly, so it is re-applied here from `opts`.
  out.designSpec = renderDesignSpec(out, subPageSpecOpts(specOpts, opts));
  out.plan = renderPlan(out, { ...specOpts, conventionsBlockers: out.conventionsBlockers, planGroups, runDiagnostics: manifest.runDiagnostics,
    recordIds: out.recordIds });
  out.checklist = renderChecklist(out, specOpts); // the post-implementation Plan-vs-Done control table (CLI --checklist)
  return out;
}

// ⛔ THE `--built` PAYLOAD GUARD (D6) — this is what makes the verify gate real. `--verify` now reads a KEYED MAP
// over the page tree, each entry carrying clio `get-page`'s `bundle.viewConfig` verbatim; the engine walks that
// tree itself. Without this guard a hand-authored `{ "ops": [...] }` (or a hand-written count) reached
// `complete: true` having built nothing — the builder would author the very evidence it is being gated on. The
// shape is REJECTED at exit 1, not silently degraded, and the message points at the checklist's page keys because that is where
// the exact page keys come from. `false` = genuinely absent (a hard MISSING); an OMITTED key = not checked
// (unverified) — so this only checks the entries that ARE present.
const BUILT_SHAPE = '{ "pages": { "main": { "viewConfig": <get-page bundle.viewConfig>, "packageName": "…", "parentSchemaName": "…", "modelConfig": <get-page bundle.modelConfig — OPTIONAL, and the only way the gate can see a page that has no primary data source and therefore hangs the browser>, "businessRules": <read-page-business-rules result: { count, rules } — the page\'s persisted BusinessRule_* schemas, NOT a page-body grep>, "entityBusinessRules": <read-entity-business-rules result for the object the page shows: { count, rules } — the rules persisted on the OBJECT, which the entity-rules row is matched against>, "schemaName": "<page.name — the result report names the page by it>", "handlers": <get-page bundle.handlers — OPTIONAL; handler rows are matched against it>, "viewModelConfig": <get-page bundle.viewModelConfig — OPTIONAL; virtual-attribute rows are matched against its attributes>, "resources": <get-page bundle.resources — OPTIONAL; a built tab caption `#ResourceString(K)#` resolves through it> }, "list": { "viewConfig": <the LIST page, same shape>, "schemaUId": "…" }, "child:<Entity>": false }, "reachability": { "sectionRegistered": { "workplaces": <n counted on the stand>, "names": [...] } — a COUNT, not a flag: a workplace registration only ADDS, so the row closes at exactly 1, "miniPageWired": true, "previewTemplatePresent" / "previewPageBuilt" / "previewPageWired": true (a preview page the plan builds), "relatedPage:<Entity>": <get-related-page-addon response, verbatim>, … }, "evidence": { "<id>": {…} }, "judge": { "<id>": { "convincing": true } } }';
function validBuiltPageEntry(e) {
  if (e === false) return true; // genuinely absent — a hard MISSING, not a malformed entry
  return !!e && typeof e === "object" && !Array.isArray(e) && e.viewConfig != null;
}
function builtPayloadIssue(built) {
  if (!built || typeof built !== "object" || Array.isArray(built)) return "is not a JSON object";
  if (!built.pages || typeof built.pages !== "object" || Array.isArray(built.pages)) return "has no `pages` object — the flat single-page shape is no longer accepted";
  const bad = Object.keys(built.pages).filter((k) => !validBuiltPageEntry(built.pages[k]));
  if (bad.length) {
    const more = bad.length > 5 ? `, …and ${bad.length - 5} more` : "";
    return `has ${bad.length} page entr${bad.length === 1 ? "y" : "ies"} that ${bad.length === 1 ? "is" : "are"} neither \`false\` nor an object carrying \`viewConfig\`: ${bad.slice(0, 5).join(", ")}${more}`;
  }
  return provenanceIssue(built.pages);
}

// PROVENANCE. The shape check above proves the payload is well-formed; it does not prove it came from the stand.
// A payload synthesised from the plan alone would otherwise reach exit 0 with no Creatio contact at all, because
// everything it needed was published in the plan. These identifiers are NOT: the plan publishes no GUID of any
// kind, so `schemaUId` / `packageUId` can only come from a real `get-page` — and they have to agree with each
// other across the whole payload, which a fabricated set will not do by accident:
//   - one page is one schema  -> `schemaUId` is UNIQUE across keys (the same page pasted under two keys is the
//     cheapest way to fake a second built page, and this is what catches it);
//   - one package is one UId  -> every entry claiming the same `packageName` must carry the same `packageUId`.
// BE HONEST ABOUT WHAT THIS IS: it proves INTERNAL CONSISTENCY, not origin. The engine runs offline and cannot
// ask Creatio whether a GUID exists. It raises the cost of a fabricated report from "copy the numbers the plan
// already told you" to "invent a coherent identity graph", and it makes a careless copy-paste fail outright.
// It is not a defence against a determined author, and nothing here should be described as one.
// `GUID_RE` is imported from assemble.mjs — the drop-sweep there has to apply exactly this test.
function missingUidIssue(entries) {
  const noUid = entries.filter(([, e]) => !GUID_RE.test(String(e.schemaUId ?? "")));
  if (!noUid.length) return null;
  return `has ${noUid.length} page entr${noUid.length === 1 ? "y" : "ies"} with no valid \`schemaUId\`: ${noUid.map(([k]) => k).slice(0, 5).join(", ")}. Copy it VERBATIM from clio \`get-page\` (\`page.schemaUId\`) — the plan publishes no GUIDs, so this is what shows the page was actually read off the stand`;
}
function duplicateUidIssue(entries) {
  const byUid = new Map();
  for (const [k, e] of entries) {
    const u = String(e.schemaUId).toLowerCase();
    if (byUid.has(u)) return `claims the SAME \`schemaUId\` ${u} for two different page keys (\`${byUid.get(u)}\` and \`${k}\`) — one schema cannot be two pages; re-read each page with \`get-page\``;
    byUid.set(u, k);
  }
  return null;
}
function packageUidIssue(entries) {
  const byPkg = new Map();
  for (const [k, e] of entries) {
    if (!e.packageName || !e.packageUId) continue;   // packageUId stays optional; when present it must agree
    const prev = byPkg.get(e.packageName);
    if (prev && prev.uid.toLowerCase() !== String(e.packageUId).toLowerCase())
      return `gives package \`${e.packageName}\` two different \`packageUId\` values (\`${k}\` vs \`${prev.key}\`) — one package has one UId; re-read both pages with \`get-page\``;
    if (!prev) byPkg.set(e.packageName, { uid: String(e.packageUId), key: k });
  }
  return null;
}
// Three independent checks, each its own function so this one stays a flat sequence (Sonar CC 15).
function provenanceIssue(pages) {
  const entries = Object.entries(pages).filter(([, e]) => e && e !== false && typeof e === "object");
  return missingUidIssue(entries) || duplicateUidIssue(entries) || packageUidIssue(entries);
}
// The flags that TAKE A VALUE: their value must be excluded from the positional-manifest search (else
// `--out plan.md` would read `plan.md` as the manifest). Mode flags (`--plan`, `--verify`, …) take no value and
// belong in NEITHER list.
const TASKS_FLAG = "--tasks";
const SPLIT_FLAG = "--split";
const START_FLAG = "--start";
// Takes no value: it says WHAT `--tasks <dir>` does with that folder, not where anything is.
const ADD_FLAG = "--add";
const ROUTE_FLAG = "--route";
// `--reconcile-mode <overlay|classic-layout>`: the build-time reconcile mode, chosen once at the first
// `--tasks` cut and frozen in the folder (tasks.mjs). It changes HOW build sub-agents place elements, never the
// plan, so it is a `--tasks`-only value flag and is rejected on `--plan`/`--spec` and on a non-reconcile plan.
const RECONCILE_MODE_FLAG = "--reconcile-mode";
// `--next`: ANSWER which tasks are startable right now. Takes no value, and writes nothing beyond the
// folder refresh a plain `--tasks` run already performs.
const NEXT_FLAG = "--next";
// `--handoff`: WRITE `<migration-folder>/resume.md` — the build loop handed to a fresh session. Takes no value.
const HANDOFF_FLAG = "--handoff";
// `--decide D<N>` / `--revoke D<N>`: the ONE path a PERSON's scope decision reaches the ledger.
// See tasks.mjs for the semantics; the CLI's job is to parse flags, resolve `D<N>` to a heading in
// `<migration-folder>/decisions.md`, and refuse when it does not.
const DECIDE_FLAG = "--decide";
const REVOKE_FLAG = "--revoke";
const WONT_DO_FLAG = "--wont-do";
const POSTPONED_FLAG = "--postponed";
const BUILD_FLAG = "--build";
const TO_FLAG = "--to";
const PAGES_FLAG = "--pages";
const TASK_FLAG = "--task";
const ROW_FLAG = "--row";
// QUOTING IS PER SHELL, and the printed `--start` command is meant to be pasted into the shell the reader is
// actually running. `cmd.exe` does not quote with `'` at all and POSIX `sh` keeps `$`, a backtick and `\` alive
// inside `"`, so one encoder cannot serve both. BOTH branches quote UNCONDITIONALLY: a value with no space can
// still carry `;`, `&`, `|` or `$`, and a wrapper that only fires on whitespace hands those straight to the shell.
// POSIX has no escape for `'` INSIDE single quotes: the only way is to close the quote, emit an escaped `'`,
// and reopen — `'\''`. Written with `String.raw` and kept in a named constant so the sequence is readable.
const POSIX_QUOTED_QUOTE = String.raw`'\''`;
const shellArg = process.platform === "win32"
  ? (s) => `"${String(s).replaceAll('"', '""')}"`
  : (s) => `'${String(s).replaceAll("'", POSIX_QUOTED_QUOTE)}'`;
// `--reads <dir>`: WRITE the read plan for the verify gate into that MIGRATION FOLDER (the one holding
// `build-tasks/`). The folder, not the task dir: the raw responses and the `built.json` composed from them
// belong beside the run.
const READS_FLAG = "--reads";
// `--from <dir>`: COMPOSE the `--verify` payload out of the files `--reads` named, instead of being handed one.
// The two flags are one contract — `--reads` writes `reads/index.json`, this reads it back — so they take the
// same folder.
const FROM_FLAG = "--from";
const VALUE_FLAGS = new Set(["--out", "--built", TASKS_FLAG, SPLIT_FLAG, START_FLAG, READS_FLAG, FROM_FLAG, ADD_FLAG,
  DECIDE_FLAG, REVOKE_FLAG, TO_FLAG, PAGES_FLAG, TASK_FLAG, ROW_FLAG, RECONCILE_MODE_FLAG]);
// EVERY flag this CLI accepts. An unknown one is refused rather than ignored: a run that caches a per-page design
// spec issued `--spec --page main` and `--spec --page list`, got the SAME whole spec twice because `--page` does
// not exist here, and reported success both times. Two byte-identical "slices" is the kind of failure nobody looks
// for, so the flag that produced them has to be the thing that fails.
const KNOWN_FLAGS = new Set(["--plan", "--spec", "--checklist", "--stubs", "--verify", ROUTE_FLAG, NEXT_FLAG, HANDOFF_FLAG,
  WONT_DO_FLAG, POSTPONED_FLAG, BUILD_FLAG, ...VALUE_FLAGS]);
function valueFlagArg(argv, flag, example, onBad, noun = "a path") {
  const i = argv.indexOf(flag);
  if (i < 0) return null;
  const next = argv[i + 1];
  if (next === undefined || next.startsWith("--")) {
    const got = next === undefined ? "no argument" : `the flag '${next}'`;
    onBad(`\`${flag}\` needs ${noun} (e.g. \`${example}\`) — got ${got}; nothing was written`);
  }
  return next;
}
// THE PLAN'S `Adjustments` ARE THE AGENT'S, the rest of the file is the engine's. The agent writes that section
// right before the plan's closing `### Technical details` (findings, and the items decisions cite as `Adjustment N`),
// and `--plan --out` rewrites the file on every regeneration. The engine never renders a heading of that name, so
// the section of the file being replaced, from its heading to the Technical details heading (or the end of the file,
// where an agent may have appended it), is carried into the new plan verbatim, right before its Technical details.
export function withCarriedAdjustments(plan, previous) {
  const carried = adjustmentsSection(previous);
  if (!carried || ADJUSTMENTS_HEADING.test(plan)) return plan;
  const at = plan.search(TECHNICAL_DETAILS_LINE);
  if (at < 0) return `${plan.trimEnd()}\n\n${carried}\n`;
  return `${plan.slice(0, at).trimEnd()}\n\n${carried}\n\n${plan.slice(at)}`;
}
const readTextOr = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
// Every value of a flag that may be given more than once, in the order given (`--row`: one `--decide` answers
// every row it names).
function valueFlagArgs(argv, flag, example, onBad, noun = "a path") {
  const values = [];
  argv.forEach((a, i) => {
    if (a === flag) values.push(valueFlagArg(argv.slice(i), flag, example, onBad, noun));
  });
  return values;
}

// The stdout note that goes with `--out`. MODE-AWARE, because "incomplete" means two opposite things.
//
// For `--plan` (and `--spec`/`--checklist`) an incomplete run produces an artifact that is NOT
// approvable — it carries a ⛔ banner and describes a plan that is not ready — so the instruction is: do not
// present it, fix the ⛔ items, re-run. That was the only wording this note had.
//
// For `--verify` it is the opposite. The table IS the report of what is still short: it names every unmet row,
// it is the only sanctioned close report, and step 8 tells the agent to present it precisely when
// the run is incomplete. Telling the agent not to present it left the CLI and the skill contradicting each
// other on the same file, with the agent free to pick either. Own fn (not another inline branch) for the same
// reason `valueFlagArg` is one: the CLI block does not grow a branch every time a case is added.
// `--tasks <dir>` — the approved plan as a FOLDER of one-task files plus a derived `index.md`, for a caller that
// dispatches one sub-agent per task instead of holding every deliverable in one context. Same rows as
// `--checklist`; see tasks.mjs for what the engine rewrites and what the caller keeps.
//
// A PLAN-LEVEL GAP WRITES NOTHING. `gate` / `structure` / `coverage` describe the PLAN, and no build round closes
// one — slicing a broken plan into tasks would hand sub-agents write access to a stand against deliverables the
// plan cannot state. So this mode refuses BEFORE it creates the folder, rather than after a builder has run.
// ⛔ THE DISPATCH GATE, in the words of the remedy rather than of the violation. Each finding names its files and
// what to do with them; a generic "process violation" line leaves the caller to invent a repair, and the repair
// differs per finding — a never-dispatched task must be rebuilt, a stale clock only needs the mode re-run.
// The whole set is stated at once because `--start` refuses while ANY of it stands: fixing one file and
// dispatching again would meet the same refusal.
function signedWith(s) {
  if (s.owner) return `signed with the token issued for ${s.owner}`;
  return s.got ? "signed with an unissued value" : "carries no signature";
}

// One section per finding: the headline, then the files it names. Written as data so the function that renders
// them carries no branch per finding — their remedies differ, their shape does not.
function dispatchFailureSections(audit, dir) {
  return [
    [audit.never, (n) => `⛔ ${n} task(s) recorded CLOSED that no sub-agent was ever dispatched for. Nothing`
      + " measured them and nothing says who built them. For each: re-open it (clear its `Outcome` cells, then"
      + " `status: todo`), run"
      + " `--tasks <dir> --start <id>`, and hand THAT task — with the token it prints — to its own sub-agent:",
      (t) => `   · ${t.file}  (--start ${t.id})`],
    [audit.openClock, (n) => `⛔ ${n} task(s) closed while their clock is still open — the folder's books are`
      + ` behind, not wrong. Re-run \`--tasks ${dir}\` to close them and record their samples:`,
      (t) => `   · ${t.file}  (${t.id})`],
    [audit.naNoReason, (n) => `⛔ ${n} task(s) recorded \`not-applicable\` with no dispatch record and no reason`
      + " under `## Notes`. The reason is what exempts a `not-applicable` from the dispatch gate. Write why each"
      + " does not apply,"
      + " or re-open and build it:",
      (t) => `   · ${t.file}  (${t.id})`],
    [audit.signature, (n) => `⛔ ${n} task(s) closed carrying a signature dispatch did not issue for them —`
      + " the context that closed each was not the one it was handed to. Re-open (clear the `Outcome` cells, then"
      + " `status: todo`), `--start`, re-dispatch:",
      (s) => `   · ${s.task.file}  (${signedWith(s)})`],
  ];
}

function dispatchFailureText(audit, dir) {
  const L = [];
  for (const [rows, head, line] of dispatchFailureSections(audit, dir)) {
    if (!rows?.length) continue;
    L.push(head(rows.length), ...rows.map(line));
  }
  return L.join("\n");
}

// The unbuilt-deliverable list, generated from the outcome cells so it is passed on verbatim rather than
// summarised: every unbuilt deliverable, its task, and what it is waiting on. Only rows with NO repair task
// reach here — a row already routed to one is somebody's work, not a gate failure.
// The gate's own list: rows nothing is scheduled to close. `resolvePartials` has already stamped `residual` on
// every row it could match to a repair task, so this is a filter and not a second opinion.
// OFF THE SHARED LIST, so the gate's failure list names the same deliverables the progress block does, once
// each. `!it.residual` narrows it further to rows nothing is scheduled against at all — a row with an open
// round is somebody's work and is reported, not failed on.
const unroutedNotBuilt = (tasks) => notBuiltOpenItems(tasks).filter((it) => !it.residual);

const REMEDY = {
  "blocked": "the stand or a service was unreachable — a repair round may clear it",
  "needs-decision": "a scope question — no repair round is written for it; answer it with `--decide D<N>` (`--build` to build it)",
};
function notBuiltFailureText(items) {
  const L = [];
  const byTask = new Map();
  for (const it of items) {
    if (!byTask.has(it.task.file)) byTask.set(it.task.file, []);
    byTask.get(it.task.file).push(it);
  }
  for (const [file, rows] of byTask) {
    L.push(`  ${file} (${rows[0].task.pageKey}) — read its \`## Notes\` for the detail:`);
    for (const it of rows) {
      const why = it.cause
        ? `${it.cause}: ${REMEDY[it.cause] || "a person decides"}`
        : "NOT ACCOUNTED FOR — the task closed without marking this row either way, so nobody stated what happened to it";
      L.push(`    · row ${it.n} — ${it.row.label}`, `      ${why}`);
    }
  }
  // THE REMEDY NAMED HERE MUST BE RUNNABLE MID-RUN: `--verify` needs a `--built` payload for every page, which a
  // folder with pages still unbuilt cannot supply. `--route` opens the same round without one.
  L.push(`  None of the above is routed to a repair task. Run \`${TASKS_FLAG} <dir> ${ROUTE_FLAG}\` to open a repair`
    + " round over them (`--verify` routes them too, as part of its own round — but only once you have a `--built`"
    + " payload for every page). Do NOT hand-write a repair file: a repair task is recognised by front matter the"
    + ` engine writes, so one you author settles no row. A cause that has already had ${REPAIR_ROUND_CAP} rounds is`
    + " PARKED and will not get another, and is yours to decide: rebuild it, defer it, or accept it — and say so.");
  return L.join("\n");
}

// Set by `runTaskMode` / the verify leg when the folder fails the dispatch gate, and read once at the exit-code
// decision below. The mode has several early returns, so the verdict travels beside the text rather than in it.
let dispatchGateFailure = null;
// Separate from the dispatch gate: that one refuses to schedule more work, this one only withholds "finished"
// from the run. Rebuild, defer or accept is the user's decision.
let partialGateFailure = null;
// ⛔ THE RUN CANNOT MOVE ITSELF — set by `--next` when nothing is startable AND nothing is in flight. Its own
// variable, because it is neither a plan gap, nor a short build, nor a broken ledger: it is a decision somebody
// has to make, and an orchestrator that read a passing exit code here would poll a halted run forever.
let startableGateFailure = null;
// ⛔ `--next` REFUSED TO ANSWER — a plan with gaps, or a frozen cut that does not resolve. Its own variable
// rather than a reuse of the one above: that one carries the halted-run ANSWER its stderr banner renders, and a
// refusal has no answer to render. It only has to make the exit code agree with the banner already on stdout.
let nextRefusalFailure = false;
// ⛔ `--tasks` REFUSED TO CUT — the split does not resolve against the plan, so the folder is left exactly as it
// was. A refusal writes nothing and names no task, and the exit code is the only part of it a caller PARSES: a
// mode that printed the banner and exited like an answer would have an orchestrator dispatch sub-agents against a
// folder that was never cut. Its own variable, per the one-flag-per-mode shape beside it, so a run can still say
// WHICH mode declined.
let taskRefusalFailure = false;
// ⛔ A REPAIR ROUND OPENED NOTHING — the frozen cut the folder's task ids derive from does not resolve, or the
// round could not be written, so no repair task exists and no row is scheduled to close. One flag for one repair
// code path reached by two entry commands (`--tasks --route` and `--verify --tasks`), so the exit code follows the
// banner whichever of them asked. Same rule as the two above, on the other modes that print the banner.
let routeRefusalFailure = false;
// ⛔ `--START` MARKED NOTHING — every reason it refuses ends the same way: no clock was opened and the folder
// records nothing started. It is the command an orchestrator runs before EVERY dispatch, so a refusal it exits 0
// on is the one that costs most: the caller hands the named task to a sub-agent that has no token for it. Raised
// for the WHOLE refusal set rather than per reason — some of the reasons (an unreadable file, an id the folder
// does not hold) carry no dispatch verdict of their own, so only a set-wide flag makes every one of them non-zero.
let startRefusalFailure = false;
// ⛔ `--handoff` WROTE NO RESUME — the plan is not approved at this version, not sliced, the run has no route, or
// `--next` would refuse the folder. A hand-off the fresh session cannot resume from is a refusal, and it exits like
// one.
let handoffRefusalFailure = false;
// ⛔ `--tasks` / `--start` / `--route` WROTE NOTHING — decisions.md records no approval of the plan version this
// manifest renders. Its own flag because none of the modes above owns it: it is the one refusal all three share,
// and it fires before any of their own checks runs.
let approvalRefusalFailure = false;

// EVERY REASON `--start` MARKS NOTHING, in one place. Each returns the text to print; `null` means the task was
// started. They are separate because their remedies are: repair a file by hand, clear the ledger, build the
// dependency, wait for the other writer, or fix a typo in the id.
function startRefusalText(set, startId, dir) {
  if (set.unread) {
    return `migrate.mjs: ⛔ \`${set.unread}\` could not be read — its front matter is unterminated or malformed, and the engine will not rewrite a file it cannot parse (the \`## Notes\` in it record work already done on the stand). Repair that file by hand, then re-run. Nothing was marked started.\n`;
  }
  // ONE WRITER OF THE CLOCKS. Another engine process held the clock lock through the whole wait, so this one could
  // not check the open clocks without racing it.
  if (set.timingsLocked) {
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` was not marked in-progress and no clock was opened:`
      + ` another engine process is writing ${TIMINGS_FILE} in ${dir}.${timingsLockedRemedy(set.timingsLocked)}\n`;
  }
  if (set.statusUnwritable) {
    return `migrate.mjs: ⛔ \`${set.statusUnwritable}\` has no \`status:\` line in its front matter, and the engine updates an orchestrator-authored file one line at a time — starting it would show \`in-progress\` in the index while the file itself recorded nothing. Add a \`status: todo\` line to its front matter, then re-run. Nothing was marked started.\n`;
  }
  // NO NEW CLOCK OVER A BROKEN LEDGER. `--start` is the one command the orchestrator runs before every dispatch,
  // so refusing here stops the run at the next dispatch instead of at the final gate.
  if (set.blockedByDispatch) {
    dispatchGateFailure = { audit: set.blockedByDispatch, dir, started: false };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` was not marked in-progress and no clock was opened.\n`
      + dispatchFailureText(set.blockedByDispatch, dir) + "\n"
      + `The folder and ${TASK_INDEX_FILE} were refreshed, so the rows above are current. Clear ALL of them before dispatching again.\n`;
  }
  if (set.filledCells) {
    const { file, status, rows } = set.filledCells;
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${file}\` still reads \`${status}\` because its \`Outcome\` cells`
      + ` are filled (row(s) ${rows.join(", ")}), and the cells outrank the \`status:\` line. Clear those cells, set`
      + " `status: todo`, then run `--start` again. No clock was opened.\n";
  }
  // A DECISION THE ENGINE CANNOT MAKE. Refused in the same words the query withholds it in, so the two surfaces
  // send the reader to the same place: the file's own `## Notes`.
  if (set.blockedByStatus) {
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` has status \`${set.blockedByStatus}\`, which is a`
      + " decision rather than a schedule: it is neither `todo` nor in flight, and no re-dispatch resolves it."
      + " Read its `## Notes`, fix what they name, set it back to `todo`, then start it.\n";
  }
  // THE QUEUE ORDER AND THE ONE-WRITER RULE, refused at the moment a token would be issued. Both are field
  // comparisons the engine can make, so neither depends on the caller remembering them.
  if (set.blockedByDeps) {
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` waits on ${set.blockedByDeps.length} task(s) that have not closed:\n`
      + set.blockedByDeps.map((d) => `   · ${d.file}  (${d.id}, status \`${d.status}\`)`).join("\n")
      + `\nBuild them first, in the \`Step\` order ${TASK_INDEX_FILE} lists. What this task needs from them is in their \`## Notes\`.\n`;
  }
  if (set.blockedByDecision) {
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — every open row of \`${startId}\` waits on an open decision on a subject another task shares:\n`
      + decisionSourceLines(set.blockedByDecision.rows).join("\n")
      + `\nRecord the decision on the row named above: \`${DECIDE_FLAG} D<N> ${WONT_DO_FLAG} --row <task>:<n>\`, or, if the answer is`
      + ` to build that row, \`${DECIDE_FLAG} D<N> ${BUILD_FLAG} --row <task>:<n>\` — the engine re-opens it. Then start this task.\n`;
  }
  if (set.blockedByOverlap) {
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` writes \`${set.blockedByOverlap[0].writesTo}\`, and a task already dispatched is still writing it:\n`
      + set.blockedByOverlap.map((c) => `   · ${c.file}  (${c.id})`).join("\n")
      + "\nOne writer per artifact: let that task close, re-run `--tasks`, then start this one. Two open tokens on"
      + " one artifact is how a single sub-agent ends up holding both.\n";
  }
  if (set.blockedByBrowser) {
    dispatchGateFailure = { startRefusal: true, dir };
    return `migrate.mjs: ⛔ NOTHING WAS STARTED — \`${startId}\` writes \`${set.blockedByBrowser}\`, and worklog.md in`
      + ` ${path.dirname(path.resolve(dir))} has no \`Browser:\` line naming one of ${BROWSER_ANSWERS.join(" · ")} (the last`
      + " `Browser:` line is the one read). A builder cannot ask the user, so ask the browser question once before the"
      + " first build task (orchestrate-build.md 7.0b), write the answer as that line, then start this task.\n";
  }
  if (!set.started) {
    return `migrate.mjs: ⛔ no task \`${startId}\` in ${dir} — read the \`Step\` table in ${TASK_INDEX_FILE} for the ids this folder holds. Nothing was marked started.\n`;
  }
  return null;
}

// A frozen split met by a plan that moved. An item whose rows all left the plan is not fatal — its file may hold
// the only record of work already done — so the folder is written and the drift is said on stdout, not only on
// the index. A plan row no item claims is refused before this point.
function splitDriftLines(set) {
  const L = [];
  if (set.emptied?.length) {
    L.push(`⚠ ${set.emptied.length} split item(s) have no rows left in the current plan: ${set.emptied.map((e) => "`" + e.id + "`").join(", ")}. Their files are kept.`);
  }
  return L;
}

// A PLAN-LEVEL GAP TOUCHES NOTHING. `gate` / `structure` / `coverage` describe the PLAN and no build round closes
// one, so every mode that opens a task folder refuses on the same terms — one function, because two copies of a
// refusal are two chances for one of them to soften.
// The one decisions.md a run resolves against, read once:
//   1. the folder above the task folder (`--tasks`);
//   2. the migration folder the run names (`--from`, else `--reads`), whether or not it holds a decisions.md yet: the
//      payload is composed from that folder, so its answers are the only ones that belong to it;
//   3. the folder of the `--built` file, when it holds a decisions.md;
//   4. the folder the output is written into (`--out`). A `--plan` starts a run of its own there, so it steps out
//      of that run's `refs/` and no further. Every other mode works on a run that exists, and takes the nearest
//      folder at or above the output that holds a decisions.md, or the output's own folder when none does.
// Null when the run names none of them. Only `--plan` and `--tasks` require it; any other mode resolves a status's
// D<N> when decisions.md is read and skips the check when it is not. The `--from` / `--reads` / `--built` sources are
// read so a per-page `--verify` carries the user's directives, which are checklist rows: without them it would report
// a page complete that never had its directive checked.
export function planDecisionsFolder({ outFile, tasksDir, fromDir, readsDir, builtFile, planMode = false }) {
  if (tasksDir) return path.join(path.resolve(tasksDir), "..");
  const named = fromDir || readsDir;
  if (named) return path.resolve(named);
  const builtDir = builtFile && path.dirname(path.resolve(builtFile));
  if (builtDir && holdsDecisions(builtDir)) return builtDir;
  if (!outFile) return null;
  const out = path.dirname(path.resolve(outFile));
  return planMode ? outputMigrationFolder(out) : nearestDecisionsFolder(out) || out;
}
const holdsDecisions = (dir) => fs.existsSync(path.join(dir, "decisions.md"));
// The migration folder a new plan is written into: the output's own folder, or the folder above it when the output
// goes to the migration folder's `refs/`. Exactly that one step: a folder further up is another run's.
function outputMigrationFolder(dir) {
  const parent = path.dirname(dir);
  return !holdsDecisions(dir) && path.basename(dir) === REFS_DIR && holdsDecisions(parent) ? parent : dir;
}
// The nearest folder at or above `dir` that holds a decisions.md, or null.
function nearestDecisionsFolder(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    if (holdsDecisions(d)) return d;
    if (path.dirname(d) === d) return null;
  }
}
// The task folder SKILL.md step 7 cuts into, beside decisions.md.
const BUILD_TASKS_DIR = "build-tasks";
// The tasks `--plan` checks the decisions against besides the plan's rows: the cells a cut and `--decide` already
// wrote. Null once a task of the folder has been dispatched — from then on a decision is answered through `--decide`,
// and the cut's own check has stopped applying too.
function planDecisionTasks(decisionsFolder) {
  if (!decisionsFolder) return [];
  const dir = path.join(decisionsFolder, BUILD_TASKS_DIR);
  let tasks = [];
  try { tasks = readTaskDir(dir); } catch { /* no folder yet: nothing cut, nothing cited */ }
  return tasks.length && !firstDispatchPending(dir, tasks) ? null : tasks;
}
// No mode cuts, continues or hands off a build the user declined, also when the tasks were cut before the refusal.
function declinedRefusal(result, written) {
  if (!declinesObject(result.openEditPage)) return null;
  return `migrate.mjs: ⛔ NOTHING WRITTEN — no ${written}: the user declined the change of the process steps that open a`
    + " record of this object (`openEditPage.consent`), so nothing is built for it. Tasks cut before the refusal are not"
    + ` continued: verify with \`--verify --built <file>\` and no \`${TASKS_FLAG}\` that the object is still Classic.\n`;
}
function planGapRefusal(result) {
  const gaps = planGaps(result);
  if (!gaps.length) return null;
  return "migrate.mjs: ⛔ NOTHING WRITTEN — no task folder for a plan with gaps: " + gaps.join(" · ")
    + ". None of the three is buildable-out-of: fix the manifest / the stand, re-run `--plan`, re-approve if the plan changed, and slice tasks only then.\n";
}
// NO BUILD OR REPAIR TASK FOR A PLAN NOBODY APPROVED. The approval of THIS plan version is read off decisions.md
// in the migration folder (the folder above `dir`) by `planApprovalLine`, the rule `--handoff` applies, so the two
// gates agree on what an approval is. Checked BEFORE anything is read from or written to the task folder: a refused
// run leaves no task file, no index, no frozen split, no record file and no repair task behind. Returns the refusal
// text, or null when the plan is approved. `written` names what the refused mode would have written.
// The versions an approval of this plan may name: the current one and, when it differs, the previous scheme's.
const planVersionsOf = (result) => [result.planVersion, result.legacyPlanVersion].filter(Boolean);
const approvalLineFor = (decisionsText, result) =>
  planVersionsOf(result).map((v) => planApprovalLine(decisionsText, v)).find(Boolean) || null;
function planApprovalRefusal(result, dir, written) {
  const declined = declinedRefusal(result, written);
  if (declined) return declined;
  const folder = path.dirname(path.resolve(dir));
  let decisions;
  try { decisions = readTextIfPresent(path.join(folder, "decisions.md")) ?? ""; }
  catch (e) { return `migrate.mjs: ⛔ NOTHING WRITTEN — ${e.message}. Make the file readable, then re-run.\n`; }
  if (approvalLineFor(decisions, result)) return null;
  const recorded = approvedPlanVersions(decisions);
  const why = recorded.length
    ? `decisions.md in ${folder} approves plan version(s) ${recorded.map((v) => "`" + v + "`").join(", ")}, but this`
      + ` manifest renders \`${result.planVersion}\` — the plan changed after it was approved.`
    : `decisions.md in ${folder} records no approval of plan version \`${result.planVersion}\`.`;
  return `migrate.mjs: ⛔ NOTHING WRITTEN — no ${written} for a plan that is not approved: ${why}`
    + ` An approval is an entry holding both \`Plan version: ${result.planVersion}\` and a non-empty`
    + " `Approved by:` field. Present the plan, record the user's approval naming that version and who approved it"
    + " (orchestrate-build.md 7.1 step 1), then re-run.\n";
}

// BOTH GATES OF A TASK-FOLDER WRITE, in their order: plan gaps first, then plan approval. Returns the refusal text,
// or null when the plan passes both. An approval refusal raises its own exit flag here, so the banner on stdout and
// the exit code stay one verdict.
function taskWriteRefusal(result, dir, written) {
  const gapRefusal = planGapRefusal(result);
  if (gapRefusal) return gapRefusal;
  const unapproved = planApprovalRefusal(result, dir, written);
  if (unapproved) approvalRefusalFailure = true;
  return unapproved;
}

// WHAT WAS REFUSED, AND WHAT CLEARS IT — one pair of writers, because the build leg, `--route` and `--verify`
// all refuse on the same three causes and an operator acts on the remedy, not on the banner.
const handedIn = (set) => set.splitSource === SPLIT_HANDED;

// Each reason is matched by NAME, and the fallback is the one sentence true of every refusal. Defaulting to a
// specific claim would hand a new reason the most misleading wording in the set — telling an operator to fix the
// syntax of a file whose syntax is fine.
function refusalCause(set, dir) {
  if (set.refusal === REFUSED_CUT) return "the engine's own cut does not cover this plan";
  if (set.refusal === REFUSED_UNREADABLE) return `the frozen split in ${dir} could not be read`;
  if (set.refusal === REFUSED_TIMINGS) return `the dispatch record in ${dir} could not be read`;
  if (set.refusal === REFUSED_TIMINGS_LOCKED) return `another engine process is writing the dispatch record in ${dir}`;
  if (set.refusal === REFUSED_LEDGER_BUSY) return `another process holds ${set.busyFile} open, so it could not be replaced`;
  if (set.refusal === REFUSED_RETIRED) return `recorded cells in ${dir} sit on an aggregate coverage row, and this plan has one row per item`;
  if (set.refusal === REFUSED_UNRESOLVED) return "the split does not resolve against this plan";
  if (set.refusal === REFUSED_STATUS) return "a deliverable status in `manifest.deliverableStatus` does not resolve against decisions.md";
  if (set.refusal === REFUSED_DECISIONS) return `nothing has been dispatched from ${dir} yet, and decisions.md holds decision(s) no deliverable accounts for`;
  if (set.refusal === REFUSED_COVERAGE) {
    return handedIn(set)
      ? `the split passed with ${SPLIT_FLAG} does not cover this plan`
      : `the frozen split in ${dir} no longer covers this plan`;
  }
  return "the cut does not resolve against this plan";
}

// Remedies that do not depend on the refused set.
const FIXED_REMEDIES = {
  [REFUSED_STATUS]: " Add the decision to decisions.md, or correct the entry, then re-run.",
  [REFUSED_RETIRED]: " Empty each named Outcome cell and its `decisions:` entry, re-run, then record each item on its own row:"
    + " `built` on each `Field` row once built, `--decide D<N> --wont-do --row <task>:<n>` on each `Related list` row."
    + " Before the first dispatch, record the decision as a `manifest.deliverableStatus` entry for each related list instead.",
  [REFUSED_CUT]: " No file you hold can correct this — it is a defect in the slicer; report it with the manifest that"
    + " produced it.",
  [REFUSED_LEDGER_BUSY]: " Close whatever has that file open (an editor, a viewer, a sync client) or wait for an antivirus scan to"
    + " finish, then re-run the same command: every file in the folder is derived again, so the re-run completes the write.",
  [REFUSED_TIMINGS]: ` Repair ${TIMINGS_FILE} by hand (restore it from a copy, or fix the JSON). It is the only record of`
    + " which sub-agent closed which task, so the engine will not replace it.",
};

function refusalRemedy(set) {
  if (Object.hasOwn(FIXED_REMEDIES, set.refusal)) return FIXED_REMEDIES[set.refusal];
  if (set.refusal === REFUSED_DECISIONS) return decisionsRemedy(set);
  if (set.refusal === REFUSED_COVERAGE) {
    // The engine picks no owner: which item a row belongs to is the judgement the split records. What FALLING
    // BACK reaches depends on what is still in play — dropping a handed-in flag reads the folder's own frozen
    // cut when it has one, which is a different cut, not the mechanical one.
    let fallback = `delete ${SPLIT_FILE} to fall back to the engine's own cut`;
    if (handedIn(set)) {
      fallback = set.frozenPresent
        ? `drop ${SPLIT_FLAG} to fall back to the split already frozen in that folder, or delete it too to reach the engine's own cut`
        : `drop ${SPLIT_FLAG} to fall back to the engine's own cut`;
    }
    return ` Place the named rows in ${handedIn(set) ? "that file" : SPLIT_FILE}, or ${fallback}.`;
  }
  if (set.refusal === REFUSED_TIMINGS_LOCKED) return timingsLockedRemedy(set.lockFile);
  // The cause line for this one is deliberately generic and names no file, so the remedy has to name it itself.
  if (set.refusal === REFUSED_UNRESOLVED) {
    const which = handedIn(set) ? `the file you passed with ${SPLIT_FLAG}` : SPLIT_FILE;
    return ` Fix ${which} and re-run.`;
  }
  return ` Fix or remove ${SPLIT_FILE}.`;
}

// A held clock lock is a wait, not a repair: another `--tasks` run is mid-write, and a lock left by a killed run is
// taken over by the engine itself once it is stale.
const timingsLockedRemedy = (lockFile) => ` Re-run once the other \`--tasks\` command has finished. A lock left behind by a`
  + ` killed run is taken over automatically ${TIMINGS_LOCK.staleMs / 1000} s after it was written; do not delete`
  + ` ${lockFile} while another run may hold it.`;

// Each decision either drops deliverables, recorded one status per deliverable, or drops none, recorded in the
// marker list. The open deliverable ids are listed per page.
function decisionsRemedy(set) {
  return " For each decision: if it drops a deliverable, add `\"<page>#<id>\": { \"status\": \"wont-do\", \"decision\": \"D<N>\" }`"
    + " to `manifest.deliverableStatus` for each deliverable it drops; if it drops none, add it to"
    + " `manifest.decisionsWithoutDeliverable`: `[\"D<N>\"]`. Re-run `--plan` (a new approval only if its plan version moved), then re-run this command."
    + " Open deliverable ids:\n" + (set.openDeliverables || []).map((p) => `  · ${p.page}: ${p.keys.join(", ")}`).join("\n");
}

// A cut that does not resolve against the plan writes NOTHING — the folder is left exactly as it was, so a
// half-applied cut can never schedule part of a plan and drop the rest.
function splitRefusalText(set, dir) {
  // The shape belongs to a refusal the shape could explain. A file that parsed and resolved is not malformed —
  // its coverage is short — so several hundred characters of JSON shape only bury the rows to place.
  const malformed = set.refusal === REFUSED_UNREADABLE || set.refusal === REFUSED_UNRESOLVED;
  const shape = malformed ? ` Expected shape: ${SPLIT_SHAPE}` : "";
  // A busy ledger file is the one refusal that comes AFTER writing began, so it does not claim nothing was written.
  const head = set.refusal === REFUSED_LEDGER_BUSY ? "THE TASK FOLDER WAS NOT FULLY WRITTEN" : "NOTHING WRITTEN";
  return `migrate.mjs: ⛔ ${head} — ${refusalCause(set, dir)}:\n`
    + set.problems.map((p) => "  · " + p).join("\n")
    + `\n${refusalRemedy(set).trim()}${shape}\n`;
}

// THE RECORD FILES, kept current by every mode that reads the cut. A builder files its evidence record during the
// build, so `evidence.json` / `judge.json` / `recorded.json` have to exist from the first slice on, in the MIGRATION
// folder — the parent of the task folder, the same folder `--reads` writes into. The merge only ever adds an id the
// plan publishes; a value already filed is never changed or dropped. Keeping them current is a side duty of the
// mode, so a failure here (a plan shape `readPlan` cannot read, a folder the process cannot write) becomes a
// warning line and the mode still gives its own answer.
function keepRecordFiles(result, tasksDir, opts) {
  const folder = path.dirname(path.resolve(tasksDir));
  try {
    const records = ensureRecordFiles(folder, readPlan(result, opts));
    return { folder, ...records, warning: recordFilesWarning(folder, records) };
  } catch (e) {
    return { folder, written: [], unreadable: [], contended: [], warning: recordFailureLine(folder, e) };
  }
}
const recordFailureLine = (folder, e) => `⚠ The record files in ${folder} were NOT brought up to date (${folder}: ${e.message}).`
  + " The rest of this mode's answer is unaffected. Fix the cause and re-run it, so every published id has a key for"
  + " the builders to file under.";
// What a mode prints about the record files: the files it wrote, then any warning.
function recordFileLines(records) {
  const lines = [];
  if (records.written.length) {
    lines.push(`Record files ${records.written.map((f) => "`" + f + "`").join(", ")} written in ${records.folder} with every`
      + " published id as a key — builders file their evidence records into them during the build.");
  }
  if (records.warning) lines.push(records.warning);
  return lines;
}

// The browser answer step 7.0b records in `worklog.md` of the migration folder above the task folder `dir`. `--start`
// and `--next` read it through the shared start predicate, so a page task is held until the question was asked.
const browserGateFor = (dir) => ({ answer: readWorklogBrowser(dir) });
// The reminder `--next` prints while the browser answer is owed and no gate holds for it (`browserAnswerUngated`); [] otherwise.
function browserOwedLines(dir, tasks) {
  if (readWorklogBrowser(dir) || !browserAnswerUngated(tasks, readTimingsFile(dir).running)) return [];
  return [`migrate.mjs: ℹ BROWSER ANSWER STILL OWED — worklog.md has no \`Browser:\` line, and page tasks are still open.`
    + " Page work has begun, so none of them is refused for it: ask the browser question (orchestrate-build.md 7.0b)"
    + " before you dispatch the next page task, and record the answer."];
}

function runTaskMode(result, dir, opts, split = null, splitText = null, startId = null) {
  dispatchGateFailure = null;
  partialGateFailure = null;
  const gated = taskWriteRefusal(result, dir, "task folder");
  if (gated) return gated;
  // `--start <id>` marks the task IN PROGRESS and stamps its clock before regenerating, so the index moves when
  // the orchestrator DISPATCHES rather than only when an agent finishes. Without it a run in flight is
  // indistinguishable from a run that has not begun.
  const checked = { ...opts, refuseUnaccounted: true };
  const set = startId
    ? startTask(dir, startId, result, { ...checked, browserGate: browserGateFor(dir) }, split)
    : syncTaskDir(dir, result, checked, split);
  if (set.refused) { taskRefusalFailure = true; return splitRefusalText(set, dir); }
  if (startId) {
    const refusal = startRefusalText(set, startId, dir);
    if (refusal) { startRefusalFailure = true; return refusal; }
  }
  const records = keepRecordFiles(result, dir, opts);
  const done = set.tasks.filter((t) => t.status === "done").length;
  const attention = attentionSummary(set);
  // FROZEN ONLY ONCE IT RESOLVED. Copying the file in before validation would leave a folder whose frozen cut is
  // one the engine already refused, and every later run would read it back and refuse again.
  if (splitText) freezeSplit(dir, splitText);
  const cut = set.split ? `a frozen split of ${set.split.items} item(s)` : "the built-in budget slicer";
  const lines = [
    `migrate.mjs: wrote ${set.tasks.length} build task(s) + ${TASK_INDEX_FILE} to ${dir} — ${done} done, ${set.tasks.length - done} not. Cut by ${cut}.`,
    // ⚠ DO NOT PUT THE PICKING INSTRUCTION BACK. A line saying "hand ONE task file at a time, in the
    // `Step` order that index lists" tells the caller to schedule off a DERIVED report — the very thing
    // `--next` exists to replace, and a contradiction the engine would be printing against itself. The index
    // is what a human reads; it is not what anyone picks from.
    `Present ${path.join(dir, TASK_INDEX_FILE)} (it is DERIVED — a task's own file records its status). Do NOT pick the next task off that index: ask the engine with \`${TASKS_FLAG} ${dir} ${NEXT_FLAG}\`, which answers with every task startable right now and the exact \`${START_FLAG}\` command for each. Hand each named task to its OWN sub-agent, and re-run this mode after every status change.`,
    ...recordFileLines(records),
  ];
  const refused = set.blocked?.length || 0;
  if (refused) {
    lines.push(`⚠ ${refused} file(s) in that folder were NOT READ and NOT WRITTEN — the engine could not tell whose record they hold, so it left them untouched rather than overwrite a record of work already done on the stand. Their tasks got no file this run. See the "Attention" section of ${TASK_INDEX_FILE}.`);
  }
  if (attention.tasks) lines.push(`⚠ ${attention.tasks} task(s) need a human eye — see the "Attention" section of ${TASK_INDEX_FILE}.`);
  else if (attention.lines) lines.push(`⚠ The "Attention" section of ${TASK_INDEX_FILE} lists folder findings to review before the next dispatch.`);
  // THE PROGRESS BLOCK, for the chat. Engine-rendered so what the user reads and what the folder holds cannot
  // drift apart, and printed on every run of the mode so the picture is current whenever the orchestrator speaks.
  // THE TOKEN IS HANDED TO THE SUB-AGENT, not left in the folder. It prints here and nowhere else, because a
  // token the sub-agent could read for itself would prove nothing about who dispatched it.
  if (set.started && set.dispatchToken) {
    lines.push("", `DISPATCH TOKEN for \`${set.started.id}\`: ${set.dispatchToken}`,
      "Put this in the prompt of the ONE sub-agent you hand this task to. It copies the token into `agentNonce:`"
      + " in its own task file before it finishes. Do not paste it into any other task, and do not write it"
      + " into the file yourself.");
  }
  // THE FOLDER IS WRITTEN AND THE RUN STILL FAILS. The task files and the index are correct — what is wrong is
  // that work was closed with nobody dispatched for it, which no re-slice can repair.
  if (set.dispatch?.failing.length) dispatchGateFailure = { audit: set.dispatch, dir, started: true };
  // Off the folder this run just wrote. The folder and its files are still written; only the run fails.
  // A row with a RESIDUAL is already routed to a repair task and is somebody's open work, so it is not a gate
  // failure. What fails is a row nothing is scheduled to close: not yet routed here (this mode opens no repair
  // round), or parked after its rounds. The gate reads the same folder state in either mode.
  const notBuilt = unroutedNotBuilt(set.tasks);
  if (notBuilt.length) partialGateFailure = { items: notBuilt, dir };
  lines.push("", "--- progress ---", renderProgress(set, dir).trimEnd(), ...splitDriftLines(set));
  return lines.join("\n") + "\n";
}

// `--tasks <dir> --next` — WHICH TASKS ARE STARTABLE RIGHT NOW, answered by the engine.
//
// WHY IT EXISTS. The folder already published everything needed to answer this (`status`, `dependsOn`,
// `writesTo`, the clocks), and `--start` already enforced it — but only by refusing. So every orchestrator that
// wanted the answer BEFORE dispatching re-derived it in shell over `index.md`, which is a DERIVED report whose
// columns moved under them the moment the report was reshaped. This mode is the same computation `--start`
// refuses through, printed instead of enforced: nothing here is a second scheduler, and nothing in the answer has
// to be parsed positionally — each named task carries the exact command that starts it.
//
// IT DOES NOT DISPATCH. It names tasks and prints commands; issuing a token stays with `--start`, which is the
// one place a clock is opened. That is why it combines with nothing that moves the folder.
const taskLine = (t) => `step ${stepOf(t)} · ${t.pageKey} · ${t.group}  [${t.id}]`;
const withheldLine = (w) => {
  const on = (w.tasks || []).map((d) => `${d.id} (\`${d.status}\`)`).join(", ");
  if (w.cause === HOLD_DEPS) return `   · ${taskLine(w.task)} — waits on ${w.tasks.length} task(s): ${on}`;
  if (w.cause === HOLD_OVERLAP) return `   · ${taskLine(w.task)} — \`${w.task.writesTo}\` is being written by ${on}`;
  if (w.cause === HOLD_DECISION) {
    return [`   · ${taskLine(w.task)} — every open row waits on a decision; \`--decide\` on the source row (\`${DECIDE_FLAG} D<N> ${BUILD_FLAG}\` to build it) releases it:`,
      ...decisionSourceLines(w.rows).map((l) => `  ${l}`)].join("\n");
  }
  if (w.cause === HOLD_BROWSER) {
    return `   · ${taskLine(w.task)} — writes \`${w.task.writesTo}\`, and worklog.md has no \`Browser:\` line yet: ask the`
      + " browser question once (orchestrate-build.md 7.0b) and record the answer";
  }
  if (w.cause === HOLD_SEQUENCED) return `   · ${taskLine(w.task)} — another task in THIS answer writes \`${w.task.writesTo}\` first: ${on}`;
  // The ledger refusal is what the GATE would answer for this id, so it is what this line says. `underlying` is
  // what will hold the task once the books are repaired — worth printing, but never in place of the real refusal.
  if (w.cause === HOLD_LEDGER) {
    return `   · ${taskLine(w.task)} — refused while the dispatch ledger is broken`
      + (w.underlying ? ` (and then: \`${w.underlying}\`)` : "");
  }
  return `   · ${taskLine(w.task)} — its file could not be read (${w.file}); repair it by hand`;
};
// One line per source row of a decision hold: the task and row whose `needs-decision` mark the hold waits on.
const decisionSourceLines = (rows) => (rows || [])
  .map((r) => `   · ${r.task.id} row ${r.n}: ${r.label}  (\`${r.task.file}\`)`);
const heldLine = (h) => `   · ${taskLine(h.task)} — status \`${h.task.status}\`: a decision, not a schedule. Read its \`## Notes\`, fix what they name, set it back to \`todo\`.`;

// One block of stdout per verdict; the caller decides the exit code from the verdict itself. They are separate
// because their REMEDIES are: dispatch, wait, close the run, repair the ledger, or make a decision no re-run can
// make for the caller.
function nextAnswerLines(a, dir, cmdFor) {
  if (a.verdict === NEXT_LEDGER) {
    // The failing rows themselves go to STDERR, once, through the same dispatch-gate writer every other mode
    // uses — printing them here as well would state one finding twice in one run and invite the reader to treat
    // the copies as two.
    return [`migrate.mjs: ⛔ NOTHING STARTABLE in ${dir} — ${a.dispatch.failing.length} closed task(s) have no`
      + " valid dispatch record, and `--start` refuses EVERY id while that stands, so nothing here would be"
      + " accepted. This is ONE finding about the folder, not one per task: the failing files and their remedies"
      + " are on stderr. Clear all of them, then ask again."];
  }
  if (a.verdict === NEXT_FINISHED) {
    return [`migrate.mjs: NOTHING STARTABLE in ${dir} — all ${a.total} task(s) have settled. The build is finished:`
      + ` close the run on the migration result report (\`--verify --tasks ${shellArg(dir)}\`), which is the only sanctioned`
      + " close artifact — do not hand-write a status summary of your own."];
  }
  if (a.verdict === NEXT_WAITING) {
    // HELD IS RENDERED HERE TOO. A task needing a decision does not stop needing one because something else is in
    // flight, and leaving it out of both the list and the count made it invisible on exactly the verdict an
    // orchestrator polls — while the printed figures failed to add up to `total`.
    return [`migrate.mjs: NOTHING STARTABLE YET in ${dir} — ${a.inFlight.length} task(s) in flight and`
      + ` ${a.withheld.length + a.held.length} behind them (${a.settled} of ${a.total} settled). This is NOT a`
      + " failure: let the running task(s) close, then ask again.",
    "IN FLIGHT:", ...a.inFlight.map((t) => `   · ${taskLine(t)}`),
    ...(a.held.length ? ["HELD — somebody has to decide:", ...a.held.map(heldLine)] : [])];
  }
  if (a.verdict === NEXT_STUCK) {
    return [`migrate.mjs: ⛔ NOTHING STARTABLE AND NOTHING IN FLIGHT in ${dir} — ${a.held.length + a.withheld.length}`
      + " task(s) are still open and the run cannot move on its own. Re-running this mode changes nothing.",
    ...(a.held.length ? ["HELD — somebody has to decide:", ...a.held.map(heldLine)] : []),
    ...(a.withheld.length ? ["WITHHELD — waiting on the above:", ...a.withheld.map(withheldLine)] : []),
    "A task recorded `blocked` KEEPS its clock — only a settled task's clock is closed — so a folder in this state"
      + " can look busy in `timings.json` while nothing is running. That is exactly why this is a failing verdict"
      + " and not `waiting`: an orchestrator that polled it would poll forever."];
  }
  return [`migrate.mjs: ${a.startable.length} task(s) STARTABLE NOW in ${dir} — computed by the same predicate`
    + " `--start` enforces, so each one is a dispatch that gate will accept. Hand each to its OWN sub-agent, in a"
    + " fresh context; no two of them write the same artifact, so they may run at once.",
  ...a.startable.flatMap((t) => {
    const writes = t.writesTo ? ` — writes \`${t.writesTo}\`` : " — read-only";
    return [`   · ${taskLine(t)}${writes}`, `     ${cmdFor(t.id)}`];
  }),
  ...(a.withheld.length ? [`WITHHELD — ${a.withheld.length} task(s) are NOT yours to pick yet:`,
    ...a.withheld.map(withheldLine)] : []),
  ...(a.held.length ? [`HELD — ${a.held.length} task(s) need a decision:`, ...a.held.map(heldLine)] : [])];
}

// THIS MODE ASKS; IT DOES NOT CUT. The refresh below creates the folder it is pointed at, so a mistyped or
// cwd-relative path would be cut fresh and then answered with a confident step-1 dispatch over a ledger nobody
// built — the caller could not tell "the run has not started" from "you gave me the wrong path". Returns the
// refusal text, or null for a folder that really holds a cut (which is refreshed exactly as before).
function nextFolderRefusal(dir) {
  if (fs.existsSync(dir) && fs.existsSync(path.join(dir, TASK_INDEX_FILE))) return null;
  return `migrate.mjs: ⛔ NOTHING WRITTEN — no task folder at ${dir}: this mode reports which tasks are startable`
    + ` and never cuts one, so nothing was created there. The path is resolved against the current directory — check`
    + ` it, and if the run has not started yet cut the folder first with \`${TASKS_FLAG} ${dir}\`.\n`;
}

// The same folder refresh a plain `--tasks` run performs — REPLACING that call, not adding one. A strictly
// read-only answer would be wrong at the commonest moment of all: right after a sub-agent closes a task, whose
// clock is closed by the refresh. Without it that closure reads as a dispatch-ledger failure and the mode would
// answer `ledger` for a folder that is simply one task further along.
function runNextMode(result, dir, opts, cmdFor) {
  dispatchGateFailure = null;
  startableGateFailure = null;
  // A REFUSAL IS NOT AN ANSWER, so it must not exit like one. The early returns below print NOTHING WRITTEN and
  // name no task; leaving the gates unset made them exit 0 — the same code a `waiting` or `finished` answer
  // carries — while every other `--next` non-answer (`stuck`, `ledger`) exits 2.
  const refusal = declinedRefusal(result, "next task") || planGapRefusal(result);
  if (refusal) { nextRefusalFailure = true; return refusal; }
  const noFolder = nextFolderRefusal(dir);
  if (noFolder) { nextRefusalFailure = true; return noFolder; }
  const set = syncTaskDir(dir, result, { ...opts, refuseUnaccounted: true });
  if (set.refused) { nextRefusalFailure = true; return splitRefusalText(set, dir); }
  const records = recordFileLines(keepRecordFiles(result, dir, opts));
  const answer = startableTasks(set, dir, browserGateFor(dir));
  if (answer.verdict === NEXT_LEDGER) dispatchGateFailure = { audit: answer.dispatch, dir, started: true };
  if (answer.verdict === NEXT_STUCK) startableGateFailure = { dir, answer };
  return [...nextAnswerLines(answer, dir, cmdFor), ...browserOwedLines(dir, set.tasks), ...records].join("\n") + "\n";
}

// `--tasks <dir> --handoff` — HAND THE BUILD LOOP TO A FRESH SESSION (orchestrate-build.md 7.1b).
//
// It writes `<migration-folder>/resume.md` and the manifest copy it names (`resume-manifest.json`), and nothing
// else of its own; the folder refresh is the one `--next` runs, so the next task it names is the one `--next` would
// name. A fresh session can only resume what the folder records, so every precondition that session would otherwise
// discover mid-build is refused HERE, before anything of the hand-off is written. The causes are checked in
// stages, and each stage reports every cause it finds before the next one runs: the plan's own gaps; the manifest
// path (the CLI, before parsing); the cut folder, the approval of THIS plan version and the dispatch route, together;
// the folder refresh `--next` would refuse (an uncited decision); and a `--next` answer that exits 2 (a broken
// dispatch ledger, or a run that cannot move).
// The folder-level preconditions, with the values they read — the renderer reuses them rather than reading again.
function handoffCauses(result, dir, folder, opts) {
  const causes = [];
  if (!fs.existsSync(path.join(dir, TASK_INDEX_FILE))) {
    causes.push(`the plan is not sliced — there is no task folder at ${dir} (no ${TASK_INDEX_FILE}). Slice it first`
      + ` (orchestrate-build.md 7.1): \`${TASKS_FLAG} ${shellArg(dir)} ${SPLIT_FLAG} split.json\`, then hand off.`);
  }
  // A decisions.md that cannot be read is that one cause: whether it records an approval is unknown, so it is never
  // also reported as recording none.
  let decisionsText = null;
  try { decisionsText = readTextIfPresent(path.join(folder, "decisions.md")) ?? ""; }
  catch (e) { causes.push(`${e.message}. Make the file readable, then hand off.`); }
  const approvalLine = decisionsText == null ? null : approvalLineFor(decisionsText, result);
  if (decisionsText != null && !approvalLine) {
    causes.push(`decisions.md in ${folder} records no approval of plan version \`${result.planVersion}\` (no`
      + ` entry holds both a \`Plan version: ${result.planVersion}\` field and a non-empty \`Approved by:\` field). Record`
      + " the approval naming that version and who approved it (orchestrate-build.md 7.1 step 1), then hand off — a"
      + " fresh session builds only the plan an approval names.");
  }
  const route = worklogRoute(readTextOr(path.join(folder, "worklog.md")));
  if (!route) {
    causes.push(`worklog.md in ${folder} has no \`Route:\` line naming one of ${DISPATCH_ROUTES.join(" · ")} (the last`
      + " `Route:` line is the one read). Resolve the dispatch route first (orchestrate-build.md 7.0) and write it"
      + " there, so the fresh session dispatches every task the same way.");
  }
  // The browser answer is a folder-level precondition too, while the folder still owes it (a page task yet to run,
  // no page work begun): without it every such task is refused, and a queue that still starts the reference cache
  // would hand off a session whose first page `--start` is that refusal.
  const browser = readWorklogBrowser(dir);
  const owed = fs.existsSync(path.join(dir, TASK_INDEX_FILE)) && browserAnswerOwed(readMergedTaskDir(dir, result, opts).tasks, readTimingsFile(dir).running);
  if (!browser && owed) {
    causes.push(`worklog.md in ${folder} has no \`Browser:\` line naming one of ${BROWSER_ANSWERS.join(" · ")} (the`
      + " last `Browser:` line is the one read). Ask the browser question first (orchestrate-build.md 7.0b) and write the"
      + " answer there, so the fresh session never asks it again and no page task is refused.");
  }
  return { causes, approvalLine, route, browser };
}
// No repair round is written from evidence the run could not fully read: a stand read it could not use leaves rows
// that do not describe what was built, and a decision record it could not read leaves rows judged against an
// incomplete log. Returns the refusal note, or null when the round may run.
function repairRefusal(readProblems, recordProblems) {
  if (readProblems.length) {
    return `migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — ${readProblems.length} read(s) could not be used, so the`
      + " open rows do not describe what was built. Re-run those reads and verify again.\n";
  }
  if (recordProblems.length) {
    return `migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — ${recordProblems.length} decision record(s) could not be read,`
      + " so the open rows are judged against an incomplete record. Make the file(s) readable and verify again.\n";
  }
  return null;
}
const handoffRefusalHeader = (tasksDir) =>
  `migrate.mjs: ⛔ NOTHING WRITTEN — no hand-off for ${tasksDir}, and no ${RESUME_FILE}:`;
function runHandoffMode(result, dir, opts, ctx) {
  const refusal = declinedRefusal(result, "hand-off") || planGapRefusal(result);
  if (refusal) { handoffRefusalFailure = true; return refusal; }
  const tasksDir = path.resolve(dir);
  const folder = path.dirname(tasksDir);
  const { causes, approvalLine, route, browser } = handoffCauses(result, tasksDir, folder, opts);
  if (causes.length) {
    handoffRefusalFailure = true;
    return handoffRefusalHeader(tasksDir) + "\n" + causes.map((c) => `  — ${c}`).join("\n") + "\n";
  }
  const set = syncTaskDir(tasksDir, result, { ...opts, refuseUnaccounted: true });
  if (set.refused) { handoffRefusalFailure = true; return splitRefusalText(set, tasksDir); }
  const records = recordFileLines(keepRecordFiles(result, tasksDir, opts));
  const answer = startableTasks(set, tasksDir, browserGateFor(tasksDir));
  // A `--next` that exits 2 is not a place to resume from: the fresh session's first command would be a refusal.
  // The same answer `--next` prints follows the header, and the same stderr gates are raised, so the fix is the one
  // `--next` names.
  if (answer.verdict === NEXT_LEDGER || answer.verdict === NEXT_STUCK) {
    handoffRefusalFailure = true;
    if (answer.verdict === NEXT_LEDGER) dispatchGateFailure = { audit: answer.dispatch, dir: tasksDir, started: true };
    else startableGateFailure = { dir: tasksDir, answer };
    return [`${handoffRefusalHeader(tasksDir)} \`--next\` answers \`${answer.verdict}\` and exits 2, so a fresh`
      + " session would open on a refusal. Fix what it names below, then hand off:",
    ...nextAnswerLines(answer, tasksDir, ctx.startCommand(tasksDir))].join("\n") + "\n";
  }
  // THE MANIFEST TRAVELS WITH THE FOLDER. The fresh session re-opens it on every command, so it must not depend on
  // the planning session's temporary input folder. A hand-off re-run from the copy itself leaves it as it is.
  const manifestCopy = path.join(folder, RESUME_MANIFEST_FILE);
  if (path.resolve(ctx.manifestPath) !== manifestCopy) fs.copyFileSync(ctx.manifestPath, manifestCopy);
  const resumeFile = path.join(folder, RESUME_FILE);
  const { text, prompt } = renderResume({
    migrationDir: folder, tasksDir, manifestPath: manifestCopy, environment: ctx.environment,
    planVersion: result.planVersion, approvalLine, route, browser,
    browserUngated: !browser && browserAnswerUngated(set.tasks, readTimingsFile(tasksDir).running),
    progress: renderProgress(set, tasksDir), next: answer.startable[0] || null, verdict: answer.verdict,
    nextCommand: ctx.nextCommand(manifestCopy, tasksDir), now: new Date().toISOString(),
  });
  fs.writeFileSync(resumeFile, text);
  // THE NOTE DOES NOT DECIDE WHERE THE BUILD RUNS — the user does, through the orchestrate-build.md 7.1b question.
  // It names the three answers so the tool output and 7.1b say the same thing; the golden ties the two together.
  return [`migrate.mjs: wrote ${resumeFile} and the manifest copy ${manifestCopy}.`,
    "Where the build runs is the user's choice (orchestrate-build.md 7.1b). If worklog.md has no `Build session:`",
    "line yet, ask it now, record the answer as that line, then act on it:",
    "- New session: give the user the prompt below to paste into a fresh session; no `--start` or dispatch here.",
    "- Continue here: continue the 7.2 loop with `--next`; resume.md stays behind as a recovery point.",
    `- Compress here: the user types /compact, then sends \`Continue the build from ${resumeFile}.\``,
    "The fresh or compacted session reads resume.md and orchestrate-build.md → Resuming.",
    ...(records.length ? ["", ...records] : []), "", prompt, ""].join("\n");
}

// `--verify --tasks <dir>` — the open rows of THIS verify run, written into the task folder as repair tasks.
// Merged by (page, cause) on purpose: nineteen fields with the wrong names are one defect with nineteen symptoms,
// and nineteen tasks is nineteen sub-agent startups to make one edit each. A cause that has already had
// REPAIR_ROUND_CAP rounds is PARKED rather than re-emitted — three sub-agents have failed at it, and a fourth is
// not the answer; it is a decision for the user.
// The two refusals a repair round makes BEFORE it writes anything, shared by `--verify --tasks` and `--route`:
// both schedule sub-agents, so both answer the same two questions first. Returns the refusal text, or null.
function repairPreflight(result, dir, opts, merged = null) {
  // THE LEDGER IS CHECKED BEFORE MORE WORK IS SCHEDULED AGAINST IT. Read-only: nothing is written here. No repair
  // task is written while it fails — a repair round adds sub-agents on top of closures nobody was dispatched for,
  // and the rows it would open cannot be trusted to describe what was actually built.
  // THE SAME TASK SET `--tasks` GATES ON (`readMergedTaskDir`), not the raw files: an orphan file the plan does not
  // derive is nobody's work in this run and is not audited. A set the plan cannot be cut into (an unreadable or
  // unresolved split) has no merged queue, so its raw files are audited instead: the gate never passes unread.
  // NOT-BUILT IS NOT JUDGED HERE: the verdict is set once, after `syncRepairDir`, off the folder it wrote; a
  // refusal reports the gate that actually fired and nothing else.
  const set = merged || readMergedTaskDir(dir, result, opts);
  const audit = set.refused ? dispatchAudit(readTaskDir(dir), dir) : set.dispatch;
  if (audit?.failing.length) {
    dispatchGateFailure = { audit, dir, started: true };
    // The files and their remedies go out ONCE, on stderr with the other ⛔ banners. Stdout carries the verify
    // table the caller presents verbatim, so the same list on both streams is the caller's report read twice.
    return `migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — this folder fails the dispatch gate (${audit.failing.length} task(s)),`
      + " and a repair round would schedule more sub-agents against work nobody was dispatched for."
      + " The failing tasks and their remedies are on stderr.\n";
  }
  if (planGaps(result).length) {
    return "migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — this run has PLAN-level gaps, which no build round can close."
      + " Fix the plan first; repairing against it would spend sub-agents on rows the plan itself cannot state.\n";
  }
  return null;
}

// WHERE THE ROUND'S ROWS CAME FROM. "A verifier could not find it" and "the agent that built the page wrote down
// that they did not build it" call for different first moves, so the round says which (`renderTaskFile` too).
const ROUND_SOURCE = {
  verify: "the open rows of THIS verify run",
  route: "the rows a BUILD agent recorded as NOT BUILT",
};
const ROUND_EMPTY = {
  verify: (dir) => `no repair task written to ${dir} — this verify run left no row open on any page.`,
  route: (dir) => `no repair task written to ${dir} — nothing there is waiting to be routed: every row a build agent`
    + " recorded as NOT BUILT already has a repair task (or its cause is parked).",
};

// The rows only a person's answer moves. Named instead of ROUND_EMPTY.route when nothing else applies, because
// "nothing is waiting" would be false and no repair task exists for them.
function awaitingDecisionLines(awaiting, awaitingClose, dir) {
  const rowLine = (it) => `  · ${it.task.file} row ${it.n} (${it.task.id}:${it.n}) — ${it.row.label}`;
  const lines = [];
  if (awaiting.length) {
    lines.push(`migrate.mjs: no repair task written to ${dir} — ${awaiting.length} row(s) wait on a decision, not on a repair round:`,
      ...awaiting.map(rowLine),
      `Answer each with \`${DECIDE_FLAG} D<N> ${WONT_DO_FLAG}\` / \`${POSTPONED_FLAG} ${TO_FLAG} <destination>\` to drop it, or`
        + ` \`${DECIDE_FLAG} D<N> ${BUILD_FLAG} ${ROW_FLAG} <task>:<n>\` to build it — the engine re-opens the row; no task file is edited.`);
  }
  if (awaitingClose.length) {
    lines.push(`migrate.mjs: no repair task written to ${dir} — ${awaitingClose.length} row(s) record a decision question on a task`
      + " that has not closed yet; no repair task exists for them and none is routed. Answer them once the task closes:",
    ...awaitingClose.map((it) => `${rowLine(it)} (task ${it.task.status})`));
  }
  return lines;
}

// `deliverable` (page) on file, per held-back row.
const heldRows = (held) => held.map((h) => `\`${h.row.deliverable}\` (${h.pageKey}) on ${h.task.file}`).join(" | ");

// The round's report, identical for both entry points except for where its rows came from.
export function repairRoundLines(res, dir, kind) {
  const lines = [];
  // A row held back because the ledger settled it by decision is NOT written as a round, so this is the only
  // place the caller hears about it.
  for (const b of res.boundaries || []) {
    lines.push(`migrate.mjs: NOT routed — \`${b.row.deliverable}\` (${b.pageKey}) was closed \`not-applicable\` with a reason`
      + ` on ${b.task.file}, and a verify run re-opened it. The decision stands: confirm the boundary, or record`
      + ` the row \`not-built\` to schedule the work.`);
  }
  // A row whose check inputs match the round that closed it is not handed out again: a sub-agent could only
  // re-derive the same answer. Neither kind counts as verified — the page stays open and so does the gate.
  if (res.disputed?.length) {
    lines.push(`migrate.mjs: DISPUTED check — ${res.disputed.length} row(s) a repair round closed \`built\` read open again`
      + ` on the SAME recorded status and evidence: ${heldRows(res.disputed)}. No round was opened for them: the`
      + ` verifier is in question, not the page. Check the rows on the stand and fix the check, or record why it`
      + ` cannot see them; they stay open until the verifier confirms them.`);
  }
  if (res.stalled?.length) {
    lines.push(`migrate.mjs: STALLED — ${res.stalled.length} row(s) a repair round closed \`not-built\` read open again`
      + ` on the SAME recorded status and evidence: ${heldRows(res.stalled)}. No round was opened for them: nothing`
      + ` changed for another sub-agent to act on. Take them to the user — the plan, the stand or the expectation`
      + ` has to move first.`);
  }
  if (res.personChecks?.length) {
    lines.push(`migrate.mjs: CHECK ON STAND — ${res.personChecks.length} row(s) the build agent marked \`Verifier gap\``
      + ` with a \`Check on stand\` line: ${heldRows(res.personChecks)}. No round was opened for them: \`--verify\``
      + ` cannot read them off the page, so a person checks them on the stand, as each line says.`);
  }
  if (res.written.length) {
    const byRound = [...new Set(res.written.map((t) => t.repairRound))].sort((a, b) => a - b);
    lines.push(`migrate.mjs: wrote ${res.written.length} repair task(s) (round ${byRound.join(", ")}) to ${dir}`
      + ` — ${ROUND_SOURCE[kind]}, merged by (page, cause). Hand ONE to a sub-agent, same contract as a`
      + ` build task, then re-verify. Re-verifying opens a NEW round; it does not rewrite these files.`);
    const residual = res.written.filter((t) => String(t.cause).startsWith("not-built:")).length;
    if (residual) {
      lines.push(`migrate.mjs: ${residual} of them cover rows a BUILD agent recorded as NOT BUILT rather than rows`
        + ` \`--verify\` found open. The \`partial\` task each row came from stays \`partial\` until its repair task`
        + ` closes, and closes to \`done\` when it does.`);
    }
  }
  if (res.pending.length) {
    const what = res.pending.map((p) => `${p.pageKey}: ${p.cause} (round ${p.round}, ${p.status})`).join(" | ");
    lines.push(`migrate.mjs: ${res.pending.length} cause(s) already have an OPEN repair task — ${what}. No new round`
      + ` was opened for them: a round is an ATTEMPT, not a verify run, so re-verifying an unchanged page does not`
      + ` manufacture one (and would otherwise burn the ${REPAIR_ROUND_CAP}-round cap with nobody having run).`);
  }
  if (!res.written.length && !res.parked.length && !res.pending.length
    && !res.disputed?.length && !res.stalled?.length && !res.personChecks?.length) {
    const awaiting = res.awaiting || [], awaitingClose = res.awaitingClose || [];
    lines.push(awaiting.length || awaitingClose.length ? awaitingDecisionLines(awaiting, awaitingClose, dir).join("\n") : `migrate.mjs: ${ROUND_EMPTY[kind](dir)}`);
  }
  if (res.parked.length) {
    const what = res.parked.map((p) => `${p.pageKey}: ${p.cause} (${p.rows} row(s))`).join(" | ");
    lines.push(`migrate.mjs: ⛔ ${res.parked.length} cause(s) PARKED after ${REPAIR_ROUND_CAP} rounds — ${what}.`
      + ` No further repair task is written for them: three sub-agents have already failed at each, so a fourth is`
      + ` not the answer. Take these to the user — the plan, the stand or the expectation is wrong, not the build.`);
  }
  return lines;
}

// `--tasks <dir> --route` — open a repair round over the rows a build agent recorded as NOT BUILT, with no verify
// run behind it. `--verify --tasks` routes the same rows, but only with a `--built` payload for every page, which
// a run still building them cannot supply. A repair task is recognised by front matter the ENGINE writes, so
// routing is a mode and never a file a caller authors.
function runRouteMode(result, dir, opts) {
  // The read-only preflight (dispatch audit, then plan gaps) answers first, so a gapped plan keeps its own refusal.
  const refused = repairPreflight(result, dir, opts);
  if (refused) return refused;
  const unapproved = planApprovalRefusal(result, dir, "repair tasks");
  if (unapproved) { approvalRefusalFailure = true; return unapproved; }
  let res;
  // A round that could not be written opened nothing, exactly like the refusal below, so it raises the same flag:
  // the banner on stdout and the exit code are one verdict.
  try { res = syncRepairDir(dir, result, {}, opts); }
  catch (e) {
    routeRefusalFailure = true;
    return `migrate.mjs: ⛔ could not write repair tasks to ${dir}: ${e.message}\n`;
  }
  // A refused set writes nothing: the folder's task ids cannot be derived from it.
  if (res.refused) {
    routeRefusalFailure = true;
    return `migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — ${refusalCause(res, dir)}:`
      + ` ${(res.problems || []).join("; ")}.${refusalRemedy(res)} Then route again.\n`;
  }
  // Off the folder this call just wrote, as the verify leg does: a routed row is open work, not a gate failure.
  const stillOpen = unroutedNotBuilt(res.set.tasks);
  partialGateFailure = stillOpen.length ? { items: stillOpen, dir } : null;
  // This mode's whole stdout, so it carries the block the orchestrator pastes — `--verify`'s repair note is
  // appended to a table that already has one.
  const awaiting = decisionWaitingRows(res.set.tasks);
  const awaitingClose = decisionPendingRows(res.set.tasks);
  const lines = [...repairRoundLines({ ...res, awaiting, awaitingClose }, dir, "route"), "", "--- progress ---", renderProgress(res.set, dir).trimEnd()];
  return lines.join("\n") + "\n";
}

// Returns `{ note, set, repair }`: the stdout note, the MERGED task set the final report reads (null when the
// round was refused before it merged anything — the caller then reads the folder read-only), and what the round
// wrote (null when refused).
function runRepairMode(result, dir, verifyRes, opts, merged = null) {
  const refused = repairPreflight(result, dir, opts, merged);
  if (refused) return { note: refused, set: null, repair: null };
  let res;
  // Same verdict as the routed round, raised on the same flag: one repair code path reached by two entry commands,
  // and the exit code follows the banner whichever of them asked.
  try { res = syncRepairDir(dir, result, verifyRes.pages, opts); }
  catch (e) {
    routeRefusalFailure = true;
    return { note: `migrate.mjs: ⛔ could not write repair tasks to ${dir}: ${e.message}\n`, set: null, repair: null };
  }
  // The folder's task ids cannot be derived from a refused set — nothing was written, the same refusal a build
  // run makes. Repairing against a cut that does not resolve would renumber the whole folder.
  if (res.refused) {
    routeRefusalFailure = true;
    return { note: `migrate.mjs: ⛔ NO REPAIR TASKS WRITTEN — ${refusalCause(res, dir)}:`
      + ` ${(res.problems || []).join("; ")}.${refusalRemedy(res)} Then re-verify.\n`, set: null, repair: null };
  }
  // Re-read off the folder this call just wrote: a row that now has a repair round is somebody's open work, not
  // a gate failure. What survives is the residual nothing can be scheduled for — a parked cause.
  const stillOpen = unroutedNotBuilt(res.set.tasks);
  partialGateFailure = stillOpen.length ? { items: stillOpen, dir } : null;
  return { note: repairRoundLines(res, dir, "verify").join("\n") + "\n", set: res.set,
    repair: { written: res.written, pending: res.pending, parked: res.parked, disputed: res.disputed, stalled: res.stalled } };
}

// `--decide D<N> --wont-do|--postponed [--to <dest>] --pages <keys>|--task <id>|--row <task>:<n>`
// — the one path a person's scope decision reaches the ledger. It refuses unless `D<N>` already resolves to
// a heading in `<migration-folder>/decisions.md`; that refusal IS the safeguard (an agent cannot mint the
// ground it stands on), and the message prints exactly what to add.
function decidePrintProblems(prefix, problems, addHelp) {
  const lines = [`migrate.mjs: ⛔ ${prefix}:`];
  for (const p of problems) lines.push(`  — ${p}`);
  if (addHelp) lines.push(...addHelp);
  return lines.join("\n") + "\n";
}
// The one refusal that can be acted on without reading the code: the decision does not resolve yet, so the
// message has to name the file to add it to and the heading shape that counts there.
function decideRefusalHelp(res, opts, migrationDir) {
  if (!res.problems.some((p) => /does not resolve to a heading in decisions\.md/.test(p))) return [];
  return ["", "  add it to `" + path.join(migrationDir, "decisions.md") + "` as a heading (`## " + opts.decision
    + " — <title>`), then re-run."];
}
// Each branch is evaluated ONLY when it is the one taken: `opts.pages` is null whenever the decision was
// addressed by task or by row, so reading its length up front throws on the two commonest forms.
function decideTargetLabel(opts) {
  if (opts.rowRefs?.length) return opts.rowRefs.map((r) => `row ${r.n} of ${r.taskId}`).join(", ");
  if (opts.taskId) return `task ${opts.taskId}`;
  return `${opts.pages.length} page(s): ${opts.pages.join(", ")}`;
}
const decidedRowLine = (x) => `  · ${x.task.file} row ${x.n} — ${x.task.rows[x.n - 1].label}`;
function buildTouchedLines(res, opts) {
  const lines = [`migrate.mjs: reopened ${res.touched.length} row(s) to build under ${opts.decision} — ${decideTargetLabel(opts)}.`,
    ...res.touched.map(decidedRowLine),
    ...res.skipped.map((s) => `  ⚠ skipped ${s.task.file} row ${s.n}: ${s.why}`)];
  if (res.clearedHalts?.length) lines.push(`  · retired the \`declared: blocked\` of ${res.clearedHalts.join(", ")} — no row of it is recorded blocked, so the halt is cleared; it may have named another cause, check the task's \`## Notes\`.`);
  if (res.keptHalts?.length) lines.push(`  · kept the \`declared: blocked\` of ${res.keptHalts.join(", ")} — another row is still recorded blocked, so the task stays blocked.`);
  for (const w of res.clearedWarnings || []) lines.push(`  · cleared ${w} — a re-opened task is measured against its current rows.`);
  lines.push("", `Each task without a kept halt is \`todo\` again: \`${TASKS_FLAG} <dir> ${NEXT_FLAG}\` offers it, and \`${START_FLAG}\` dispatches it. No task file was edited.`);
  return lines;
}
function decideTouchedLines(res, opts) {
  if (opts.mode === BUILD_MODE) return buildTouchedLines(res, opts);
  const lines = [`migrate.mjs: ${opts.mode === "postponed" ? "postponed" : "wont-do"} ${res.touched.length} row(s) under ${opts.decision} — ${decideTargetLabel(opts)}.`];
  if (opts.mode === "postponed") lines.push(`  destination: ${opts.destination}`);
  lines.push(...res.touched.map(decidedRowLine));
  if (res.cascaded?.length) {
    lines.push("", `Cascaded into ${res.cascaded.length} matching row(s) across other tasks (repair tasks whose deliverable was the same row):`,
      ...res.cascaded.map(decidedRowLine));
  }
  lines.push(...res.skipped.map((s) => `  ⚠ skipped ${s.task.file} row ${s.n}: ${s.why}`));
  return lines;
}
const decideModeOf = (wontDoFlag, buildFlag) => {
  if (buildFlag) return BUILD_MODE;
  return wontDoFlag ? "wont-do" : "postponed";
};
function runDecideMode(result, dir, opts) {
  // `dir` is the task folder (usually `<migration-folder>/build-tasks`); decisions.md and plan.md live in
  // the migration folder, one level up. `opts.decisions` is that decisions.md, read by the same reader the final
  // report uses, so the citations `--decide` refuses over are the ones the report renders next to a decided cell.
  const migrationDir = path.join(dir, "..");
  const res = applyDecision(dir, result, opts);
  if (res.refused) {
    // The rows skipped for a reason are named too: a refusal that says only that nothing was touched hides why.
    const skippedLines = (res.skipped || []).map((s) => `  ⚠ skipped ${s.task.file} row ${s.n}: ${s.why}`);
    return { note: decidePrintProblems(`--decide ${opts.decision} was refused`, res.problems,
      [...decideRefusalHelp(res, opts, migrationDir), ...skippedLines]), ok: false };
  }
  const lines = decideTouchedLines(res, opts);
  // A cell the in-place writer could not place is reported as a FAILURE, not folded into the success line. Its
  // `decisions:` entry was dropped with it, so the folder is consistent — but the decision did not fully land
  // and the person has to look at the body before re-running.
  if (res.unplaced?.length) {
    lines.push("", `⛔ ${res.unplaced.length} row(s) could NOT be written — their \`## Deliverables\` row was not found`
      + " or the rewritten cell did not read back. Nothing was recorded for them; fix the body and re-run:",
      ...res.unplaced.map((u) => `  · ${u.task.file} row ${u.n}`));
    return { note: lines.join("\n") + "\n", ok: false };
  }
  if (opts.mode !== BUILD_MODE) lines.push("", "Re-run `--verify` next: the report's carry-over section renders every postponed row with its destination.");
  return { note: lines.join("\n") + "\n", ok: true };
}
function runRevokeMode(result, dir, opts) {
  const res = revokeDecision(dir, result, opts);
  if (res.refused) return { note: decidePrintProblems(`--revoke ${opts.decision} was refused`, res.problems || []), ok: false };
  // A map entry whose cell does not match is NOT cleared (see revokeDecision) — say so either way, because
  // a silent skip reads exactly like a successful revoke to the person who ran the command.
  // A withdrawn build-it entry left the folder as asked; a skipped cell is a decision still in force. They are
  // reported apart. Exit status: a run that cleared at least one cell succeeds even with skipped cells, because a
  // skipped cascade cell is the expected result of revoking a cascaded decision (§3 — the repair task stays closed);
  // a run that cleared nothing fails when any skipped cell stays in force.
  const skipped = res.skipped || [];
  const withdrawnLines = skipped.filter((s) => s.withdrawn).map((s) => `  · withdrawn ${s.task.file} row ${s.n}: ${s.why}`);
  const inForceLines = skipped.filter((s) => !s.withdrawn).map((s) => `  ⚠ skipped ${s.task.file} row ${s.n}: ${s.why}`);
  // The head line of a run that withdrew build-it entries says so, so it cannot read as a no-op.
  const entryWord = withdrawnLines.length === 1 ? "entry" : "entries";
  const withdrewHead = `withdrew ${withdrawnLines.length} build-it ${entryWord} under ${opts.decision}`;
  if (!res.cleared.length) {
    if (!withdrawnLines.length && !inForceLines.length) return { note: `migrate.mjs: nothing to revoke — no cell in ${dir} was written under ${opts.decision}.\n`, ok: true };
    if (!inForceLines.length) {
      return { note: [`migrate.mjs: ${withdrewHead}; no other cell was written under ${opts.decision}.`, ...withdrawnLines].join("\n") + "\n", ok: true };
    }
    // Every other cell written under the decision was skipped and stays in force: a failure, whatever was withdrawn.
    const skippedHead = `every other cell in ${dir} written under ${opts.decision} was skipped and stays in force:`;
    const head = withdrawnLines.length ? `migrate.mjs: ${withdrewHead}; ${skippedHead}` : `migrate.mjs: nothing revoked — every cell in ${dir} written under ${opts.decision} was skipped:`;
    return { note: [head, ...inForceLines, ...withdrawnLines].join("\n") + "\n", ok: false };
  }
  const lines = [`migrate.mjs: revoked ${opts.decision} — cleared ${res.cleared.length} cell(s).`];
  for (const c of res.cleared) lines.push(`  · ${c.task.file} row ${c.n} — ${c.task.rows[c.n - 1].label}`);
  lines.push(...withdrawnLines, ...inForceLines, "", "Cascade-closed repair tasks are NOT revived by --revoke: the next `--verify` measures the page as it then stands and re-opens what still needs work (per ENG-99749 point 3).");
  return { note: lines.join("\n") + "\n", ok: true };
}

// The artifact a `--from` run writes when `--out` names nothing: the migration result report under `--tasks`,
// the bare plan-vs-built table otherwise. Its own function so the two conditions are not one nested ternary.
function defaultOutFile(fromDir, tasksMode) {
  if (!fromDir) return null;
  return path.join(fromDir, tasksMode ? REPORT_FILE : VERIFY_FILE);
}

// The two exit-2 legs of `--verify`: the built pages short (`verifyIncomplete`) and the run not complete
// (`ledgerIncomplete`). With a task folder (`report` given) the report decides both: it counts every ❌ and every ⚠
// row that blocks and leaves out the rows only a person can check, which the raw table cannot tell apart, so a
// ◐ PARTIAL run exits 0 like 🟠.
export function verifyExitLegs(verifyRes, report = null) {
  const short = !!verifyRes && (verifyRes.missing > 0 || verifyRes.unverified > 0);
  if (!report) return { verifyIncomplete: short, ledgerIncomplete: false };
  const ledgerIncomplete = ledgerBlocksExit(report);
  return { verifyIncomplete: short && ledgerIncomplete, ledgerIncomplete };
}
// What the agent does with a written plan. It is the agent's instruction, so it is printed beside the plan and
// never inside it: the approver reads the plan.
const FILL_SLOT = /<FILL:/g;
export function planAgentNote(plan, blocked = false) {
  const fills = (String(plan).match(FILL_SLOT) || []).length;
  const fill = fills
    ? `${fills} \`<FILL: …>\` slot(s) remain: supply each one as its text says (most are \`manifest.planMeta\` values) and re-run \`--plan --out\`; never fill one in by hand.`
    : "No `<FILL: …>` slot remains.";
  const present = blocked ? "" : " Present the plan file VERBATIM, not a hand-paste.";
  return `migrate.mjs: ${fill}${present} Corrections and enrichments go in an`
    + " `### Adjustments` list right before `### Technical details` (`--plan --out` keeps it there); never edit, reorder or drop a generated section.\n";
}
export function outFileNote(label, outFile, notReady, verifyMode, verdictColour = null) {
  if (!notReady && verdictColour === "partial") {
    return `migrate.mjs: wrote ${label} to ${outFile} — its verdict is ◐ PARTIAL: nothing blocks the run, and what is left is a person's check, listed under Open items. PRESENT IT VERBATIM and never call the run complete.
`;
  }
  if (!notReady) return `migrate.mjs: wrote ${label} to ${outFile} — present that file verbatim.\n`;
  if (label === "migration result report") {
    return `migrate.mjs: wrote ${label} to ${outFile} — its verdict is NOT COMPLETE, and the reasons are its first line: PRESENT IT VERBATIM (sections 1-3 name what needs a decision, what the agent closed as a boundary, and what the machine could not confirm). Do not hand-write a status summary of your own, and do not present \`build-tasks/index.md\` — the report carries the OPEN machine rows and the confirmed counts; a plain --verify with no --tasks prints the full row-level table.\n`;
  }
  if (verifyMode) {
    return `migrate.mjs: wrote ${label} to ${outFile} — this run is INCOMPLETE, and that is what the table reports: PRESENT IT VERBATIM (it names every ❌ MISSING and ⚠ unverified row). Do not hand-write a status summary of your own, and do not treat the file as an approvable plan — read the ⛔ stderr line(s) below to tell a repairable build gap from a PLAN-level one.\n`;
  }
  return `migrate.mjs: wrote ${label} to ${outFile}, but ⛔ this run is BLOCKED/INCOMPLETE — do NOT build or present it; fix the ⛔ items at the top of the file and re-run.\n`;
}

// The reconcile mode is FROZEN at the FIRST `--tasks` cut and guarded on every later `--tasks` run (cut, re-slice,
// route, decide, verify) so it can never be collapsed to null and silently rewritten/verified as overlay. A corrupted
// `.reconcile-mode` is refused. When the dotfile is ABSENT but the task files carry a stamp, the dotfile was dropped:
// a single stamp is the folder's true mode (restored later by `resolveFrozenMode`), an UNRECOGNISED or DISAGREEING
// stamp is refused the same way a corrupted dotfile is. Re-passing the flag is refused when it would change what a
// built folder means: a different frozen mode (dotfile or stamp), or a folder truly cut WITHOUT a mode. The guard keys
// off the TASK FILES, not the derived/regenerable `index.md`, so a folder that lost both still cannot slip through.
function guardFrozenModeState(tasksDir, reconcileModeArg, fail) {
  const st = readFrozenModeState(tasksDir);
  if (st.present && !st.valid) fail(`this folder's \`.reconcile-mode\` holds an unrecognised value ${JSON.stringify(st.raw)} — refusing rather than overwriting it or verifying as overlay. Fix or delete it, then re-run.`);
  if (reconcileModeArg && st.valid && st.mode !== reconcileModeArg) fail(`this folder was cut in \`${st.mode}\` mode; re-passing \`${RECONCILE_MODE_FLAG} ${reconcileModeArg}\` would change how every task is built. Keep \`${st.mode}\` (drop the flag — a re-slice reads it back), or start a fresh folder for the other mode.`);
  if (st.present || readTaskDir(tasksDir).length === 0) return;
  const unknown = rawStampedValues(tasksDir).filter((m) => !RECONCILE_MODES.has(m));
  if (unknown.length) fail(`this folder's \`.reconcile-mode\` is absent and its task files carry an UNRECOGNISED mode stamp (${unknown.join(", ")}) — refusing to read it as overlay, the same way a corrupted dotfile is refused. Fix the stamps or start a fresh folder.`);
  const stamps = stampedModes(tasksDir);
  if (stamps.length > 1) fail(`this folder's \`.reconcile-mode\` is absent and its task files carry DISAGREEING modes (${stamps.join(", ")}) — refusing to pick one silently or verify as overlay. Fix the stamps or start a fresh folder.`);
  if (reconcileModeArg && stamps.length === 1 && stamps[0] !== reconcileModeArg) fail(`this folder was cut in \`${stamps[0]}\` mode (its \`.reconcile-mode\` was lost but the task files still carry it); re-passing \`${RECONCILE_MODE_FLAG} ${reconcileModeArg}\` would change how every task is built. Keep \`${stamps[0]}\` (drop the flag — a re-slice restores it from the stamps), or start a fresh folder for the other mode.`);
  if (reconcileModeArg && stamps.length === 0) fail(`this folder was already cut WITHOUT a reconcile mode; the mode is chosen on the FIRST \`${TASKS_FLAG}\` cut and frozen. Start a fresh folder for \`${reconcileModeArg}\`, or re-slice without the flag to keep the implicit overlay.`);
  // a single stamp equal to the arg (or no arg) is a dropped dotfile — resolveFrozenMode restores + re-freezes it.
}
// Reading `process.stdin.isTTY` (the guard above the manifest read) puts fd 0 into non-blocking mode, so on
// macOS `fs.readFileSync(0)` throws EAGAIN whenever the pipe holds less than the whole manifest (over ~64 KB
// from `spawnSync(…, { input })`). Read fd 0 chunk by chunk instead: on EAGAIN wait a few ms (still synchronous)
// and retry, stop at EOF (0 bytes, or the `EOF` error Windows reports for a closed pipe). Decode once at the end,
// so a multi-byte UTF-8 char split across two chunks survives. Any other read error is thrown to the caller unchanged.
function readStdinSync() {
  const chunks = [];
  const buf = Buffer.alloc(64 * 1024);
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    let n;
    try { n = fs.readSync(0, buf, 0, buf.length, null); }
    catch (e) {
      if (e.code === "EAGAIN" || e.code === "EWOULDBLOCK") { Atomics.wait(pause, 0, 0, 5); continue; }
      if (e.code === "EOF") break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fail = (msg) => { process.stderr.write("migrate.mjs: " + msg + "\n"); process.exit(1); };
  const argv = process.argv.slice(2);
  const unknown = argv.filter((a) => a.startsWith("--") && !KNOWN_FLAGS.has(a));
  if (unknown.length) fail(`unknown flag ${unknown.join(" / ")} — this CLI accepts ${[...KNOWN_FLAGS].sort((a, b) => a.localeCompare(b)).join(" ")}. Nothing was written: an ignored flag makes a wrong invocation report success (\`--spec --page main\` and \`--spec --page list\` returned the same whole spec twice).`);
  const planMode = argv.includes("--plan");   // print the WHOLE plan skeleton (fill placeholders, paste verbatim)
  const specMode = argv.includes("--spec");   // print ONLY the design-spec Markdown
  const checklistMode = argv.includes("--checklist"); // print ONLY the Plan-vs-Done control table (AFTER implementation)
  const stubsMode = argv.includes("--stubs"); // print ONLY the step-5.1 handoff digest (imperative rows per scope)
  const tasksMode = argv.includes(TASKS_FLAG); // WRITE the build-task folder (one file per task + a derived index)
  let repairNote = "";                        // set when `--verify --tasks` wrote a repair round into that folder
  let readProblems = [];                      // `--verify --from`: the reads that could not be opened
  let builtWritten = null;                    // …and where the composed payload was written
  let finalReport = null;                     // `--verify --tasks`: the migration result report
  let ledgerIncomplete = false;               // …and whether its verdict is NOT COMPLETE (exit 2 like the other gates; ◐ PARTIAL exits 0)
  let splitText = null;                       // the `--split` file's bytes, frozen into the folder once it resolves
  const verifyMode = argv.includes("--verify"); // VERIFY the built page against expected deliverables (needs --built)
  // `--built <file>`: the per-page map of clio `get-page`'s `bundle.viewConfig` (the MERGED page). NOT
  // `ownBodySummary` — an element the TEMPLATE provides carries no `type` there, so that source reads ❌ MISSING
  // on a correctly built page. The fail string three lines below says the same thing; a comment saying
  // the opposite is exactly the kind of drift that gets a payload hand-built from the wrong source.
  // A second mode flag alongside `--tasks` is a LOUD stop, not a silent precedence win. Every other mode is a
  // print; this one WRITES a folder, so "the first flag matched wins" would answer `--plan --tasks ./d` with a plan
  // on stdout and no folder — and a caller reading the exit code would believe the tasks were sliced.
  // `--verify --tasks <dir>` is the ONE legal pairing, and it is not two modes running at once: `--verify` is
  // still the mode, and the folder is where its OPEN ROWS are written as repair tasks. Everything else still
  // writes a folder while the other flag prints an artifact, so one of the two would silently not happen.
  if (tasksMode) {
    const alsoAsked = [["--plan", planMode], ["--spec", specMode], ["--checklist", checklistMode], ["--stubs", stubsMode]]
      .filter(([, on]) => on).map(([name]) => name);
    if (alsoAsked.length) fail(`\`--tasks\` cannot be combined with ${alsoAsked.join(" / ")} — it WRITES a folder while those print an artifact, so one of the two would silently not happen. Run them as separate commands.`);
  }
  // `--from <dir>`: the engine COMPOSES the payload from the files `--reads <dir>` named and writes it to
  // `<dir>/built.json`. `--built <file>` stays — offline replay and every engine test hand the gate a recorded
  // payload, and a mode that only works against a live folder could not be tested from a fixture.
  const fromDir = valueFlagArg(argv, FROM_FLAG, `${FROM_FLAG} ./migration-folder`, fail);
  if (fromDir && !verifyMode) fail(`\`${FROM_FLAG}\` only means something with \`--verify\` — it composes the payload that gate reads.`);
  const builtIdx = argv.indexOf("--built");
  if (fromDir && builtIdx >= 0) fail(`\`${FROM_FLAG}\` and \`--built\` are two sources for ONE payload — pass the folder to compose from, or the file to replay, never both. Nothing was read.`);
  if (verifyMode && !fromDir && (builtIdx < 0 || argv[builtIdx + 1] === undefined || argv[builtIdx + 1].startsWith("--")))
    fail("`--verify` needs `--built <file>` — a JSON KEYED BY PAGE: " + BUILT_SHAPE + ". Key it by the page keys `--checklist` groups by (`main`, `list`, `child:<Entity>`, `typed:<Schema>`, `mini:<Schema>`), and give each one clio `get-page`'s `bundle.viewConfig` VERBATIM (the merged page — not the page's own body, which cannot show template-provided components).");
  const builtFile = builtIdx >= 0 ? argv[builtIdx + 1] : null;
  // `--tasks <dir>`: the DIRECTORY the task files and the index are written into. It is created if missing, and
  // nothing already in it is deleted — see tasks.mjs.
  const tasksDir = valueFlagArg(argv, TASKS_FLAG, `${TASKS_FLAG} ./build-tasks`, fail);
  // `--split <file>`: WHERE the seams are, decided once and frozen into the folder. Without it the engine falls
  // back to its own budget slicer — which is fine for a plan small enough that the seams do not matter, and was
  // measured putting a related list and its filter in different tasks on one that was not.
  const splitFile = valueFlagArg(argv, SPLIT_FLAG, `${SPLIT_FLAG} ./split.json`, fail);
  // `--out <file>`: WRITE the output to a file so the agent presents the file, not a hand-paste.
  // On a `--from` run it DEFAULTS into the migration folder: the payload lands there and the table that judges it
  // has to land beside it, or the run is re-checkable only in halves. An explicit `--out` still wins.
  const outFile = valueFlagArg(argv, "--out", "--out plan.md", fail)
    || defaultOutFile(fromDir, tasksMode);
  // `--tasks` already WRITES a folder, so `--out` has nothing to name here. Silently ignoring it would leave a
  // caller believing the artifact went where it asked (and `--out` is how every other mode's artifact is named).
  if (splitFile && !tasksMode) fail(`\`${SPLIT_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it says where that folder's seams are.`);
  // `--start <id>`: mark that task in-progress and stamp its clock, THEN regenerate. Only with `--tasks <dir>`,
  // and never with `--verify`, whose folder writes are repair rounds rather than a dispatch.
  const startId = valueFlagArg(argv, START_FLAG, `${START_FLAG} <task-id>`, fail);
  if (startId && (!tasksMode || verifyMode)) fail(`\`${START_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` on its own — it marks the task you are about to dispatch.`);
  // `--reads <dir>`: WRITE the read plan the verify gate needs — which pages, which rule reads, which on-stand
  // checks, and the exact file each response goes into. Its own mode: it WRITES a folder, so pairing it with a
  // print mode would make one of the two silently not happen (the rule `--tasks` carries).
  const readsDir = valueFlagArg(argv, READS_FLAG, `${READS_FLAG} ./migration-folder`, fail);
  if (readsDir) {
    const alsoAsked = [["--plan", planMode], ["--spec", specMode], ["--checklist", checklistMode],
      ["--stubs", stubsMode], ["--verify", verifyMode], [TASKS_FLAG, tasksMode]]
      .filter(([, on]) => on).map(([name]) => name);
    if (alsoAsked.length) fail(`\`${READS_FLAG}\` cannot be combined with ${alsoAsked.join(" / ")} — it WRITES the read plan for a gate that has not run yet, and those either print an artifact or verify one. Run them as separate commands.`);
  }
  // `--route`: open a repair round over the rows a build agent recorded as NOT BUILT, without a verify run.
  // `--add <file.json>`: the orchestrator DECLARES a task the plan does not model and the engine writes the
  // file. The declaration is the contract; the file shape is the engine's.
  const addIdx = argv.indexOf(ADD_FLAG);
  const addFile = addIdx >= 0 ? argv[addIdx + 1] : null;
  if (addIdx >= 0 && (!addFile || addFile.startsWith("--")))
    fail(`\`${ADD_FLAG}\` needs a path to the declaration file`);
  if (addFile && !tasksMode) fail(`\`${ADD_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it adds a task to that folder.`);
  if (addFile && verifyMode) fail(`\`${ADD_FLAG}\` writes a task; \`--verify\` reads the folder. Run them as separate commands.`);
  if (addFile && startId) fail(`\`${ADD_FLAG}\` and \`${START_FLAG}\` are separate calls — one FILES the task, the other marks the one you are about to dispatch.`);
  const routeMode = argv.includes(ROUTE_FLAG);
  if (routeMode && !tasksMode) fail(`\`${ROUTE_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it opens a repair round in that folder.`);
  if (routeMode && verifyMode) fail(`\`${ROUTE_FLAG}\` and \`--verify\` do the same routing — \`--verify ${TASKS_FLAG} <dir>\` already writes a round over every open row, its own and the not-built ones. Drop \`${ROUTE_FLAG}\`; it is for a run in flight, which has no \`--built\` payload to verify with.`);
  // Both write the folder, and running them in one call would name a repair task and mark it started in the same
  // breath — so a caller reading the output could not tell which task the token belongs to.
  if (routeMode && startId) fail(`\`${ROUTE_FLAG}\` and \`${START_FLAG}\` are separate calls — one SCHEDULES the repair work, the other marks the task you are about to dispatch. Route first, then \`${START_FLAG}\` the repair task this mode names.`);
  // The seams are already frozen in the folder a round is opened over, and `--route` does not re-cut it.
  if (routeMode && splitFile) fail(`\`${SPLIT_FLAG}\` says how to CUT a folder; \`${ROUTE_FLAG}\` opens a repair round in one already cut, reading the split frozen inside it. Run them as separate commands.`);
  // `--next`: ANSWER which tasks are startable right now — it dispatches nothing and issues no token.
  const nextMode = argv.includes(NEXT_FLAG);
  if (nextMode && !tasksMode) fail(`\`${NEXT_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it answers which task in THAT folder you may start.`);
  // ⛔ IT REFUSES TO COMBINE WITH ANYTHING THAT MOVES THE FOLDER. Each of `--start`, `--route`, `--verify` and
  // `--split` writes to the folder before this answer would be printed, so one call would describe a state the
  // reader cannot identify — before or after that write. Ask first, then act on what it named.
  {
    const moves = [[START_FLAG, !!startId], [ROUTE_FLAG, routeMode], ["--verify", verifyMode], [SPLIT_FLAG, !!splitFile]]
      .filter(([, on]) => on).map(([name]) => name);
    if (nextMode && moves.length) fail(`\`${NEXT_FLAG}\` cannot be combined with ${moves.join(" / ")} — each of those WRITES the folder before the answer would be printed, so a single call would describe a state you could not identify. Ask \`${NEXT_FLAG}\` first, then run the command it prints.`);
  }
  // `--decide D<N>` / `--revoke D<N>` — scope-decision mode. Requires `--tasks <dir>` (the folder
  // whose cells it fills or clears). Refuses to combine with other write modes for the same reason `--next`
  // does: a single call would describe or dispatch state the reader cannot identify. Argument shape and
  // resolution live in tasks.mjs / report.mjs (readDecisions).
  const decideArg = valueFlagArg(argv, DECIDE_FLAG, `${DECIDE_FLAG} D13`, fail);
  const revokeArg = valueFlagArg(argv, REVOKE_FLAG, `${REVOKE_FLAG} D13`, fail);
  const wontDoFlag = argv.includes(WONT_DO_FLAG);
  const postponedFlag = argv.includes(POSTPONED_FLAG);
  const buildFlag = argv.includes(BUILD_FLAG);
  const toArg = valueFlagArg(argv, TO_FLAG, `${TO_FLAG} ENG-12345`, fail);
  const pagesArg = valueFlagArg(argv, PAGES_FLAG, `${PAGES_FLAG} typed:Service,typed:Product`, fail);
  const taskArg = valueFlagArg(argv, TASK_FLAG, `${TASK_FLAG} <task-id>`, fail);
  const rowArgs = valueFlagArgs(argv, ROW_FLAG, `${ROW_FLAG} <task-id>:<n>`, fail);
  const decideMode = !!decideArg, revokeMode = !!revokeArg;
  if ((decideMode || revokeMode) && !tasksMode) fail(`\`${decideMode ? DECIDE_FLAG : REVOKE_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it writes into that folder.`);
  if (decideMode && revokeMode) fail(`\`${DECIDE_FLAG}\` and \`${REVOKE_FLAG}\` are opposite operations — run them as separate commands.`);
  if ((decideMode || revokeMode) && (verifyMode || routeMode || nextMode || !!startId || !!addFile || !!splitFile)) {
    fail(`\`${decideMode ? DECIDE_FLAG : REVOKE_FLAG}\` writes into the folder; every other write / query mode does the same or moves it first, so a single call would describe a state the reader cannot identify. Run them as separate commands.`);
  }
  if (buildFlag && !decideMode) fail(`\`${BUILD_FLAG}\` is an answer to \`${DECIDE_FLAG} D<N>\` — it names no decision on its own (and does not go with \`${REVOKE_FLAG}\`).`);
  if (decideMode) {
    if (!/^D\d+$/.test(decideArg)) fail(`\`${DECIDE_FLAG}\` needs a decision id shaped D<N> (e.g. \`${DECIDE_FLAG} D13\`) — got \`${decideArg}\`.`);
    if (!wontDoFlag && !postponedFlag && !buildFlag) fail(`\`${DECIDE_FLAG}\` needs \`${WONT_DO_FLAG}\`, \`${POSTPONED_FLAG}\` or \`${BUILD_FLAG}\`. The words differ in what they say about the debt: \`${WONT_DO_FLAG}\` closes it, \`${POSTPONED_FLAG}\` records it with a destination, \`${BUILD_FLAG}\` re-opens the row for a builder.`);
    if (wontDoFlag && postponedFlag) fail(`\`${WONT_DO_FLAG}\` and \`${POSTPONED_FLAG}\` are two answers to one question — pick one.`);
    if (buildFlag && (wontDoFlag || postponedFlag)) fail(`\`${BUILD_FLAG}\` re-opens the row for a builder; \`${WONT_DO_FLAG}\` / \`${POSTPONED_FLAG}\` close or defer it — two answers to one question, pick one.`);
    if (buildFlag && toArg) fail(`\`${TO_FLAG}\` only means something with \`${POSTPONED_FLAG}\` — \`${BUILD_FLAG}\` re-opens the row here, it does not go anywhere.`);
    if (postponedFlag && !toArg) fail(`\`${POSTPONED_FLAG}\` needs \`${TO_FLAG} <destination>\` — an issue key or free text (a key renders as a link in the carry-over section). Demanding a real key would stop a person mid-migration to file a ticket; demanding nothing lets "later" pass for an answer.`);
    if (wontDoFlag && toArg) fail(`\`${TO_FLAG}\` only means something with \`${POSTPONED_FLAG}\` — a decision that closes the debt does not go anywhere.`);
    // Refused at the boundary as well as normalised in `decideCellText`, because the destination ends up inside a
    // markdown table row: a line break would split the row in two and the engine would read the task back broken.
    if (toArg && /[\r\n]/.test(toArg)) fail(`\`${TO_FLAG}\` must be a single line — the destination is written into a \`## Deliverables\` table cell, and a line break splits the row.`);
    const addressings = [!!pagesArg, !!taskArg, rowArgs.length > 0].filter(Boolean).length;
    if (addressings === 0) fail(`\`${DECIDE_FLAG}\` needs one of \`${PAGES_FLAG} <keys>\`, \`${TASK_FLAG} <id>\` or \`${ROW_FLAG} <task-id>:<n>\` — the row addressing this decision covers.`);
    if (addressings > 1) fail(`\`${PAGES_FLAG}\` / \`${TASK_FLAG}\` / \`${ROW_FLAG}\` are three addressings for ONE decision — pick one.`);
  }
  if (revokeMode) {
    if (!/^D\d+$/.test(revokeArg)) fail(`\`${REVOKE_FLAG}\` needs a decision id shaped D<N> (e.g. \`${REVOKE_FLAG} D13\`) — got \`${revokeArg}\`.`);
    for (const [flag, val] of [[WONT_DO_FLAG, wontDoFlag], [POSTPONED_FLAG, postponedFlag], [TO_FLAG, !!toArg], [PAGES_FLAG, !!pagesArg], [TASK_FLAG, !!taskArg], [ROW_FLAG, rowArgs.length > 0]]) {
      if (val) fail(`\`${flag}\` does not go with \`${REVOKE_FLAG}\` — the subject is the decision, and the engine removes exactly the cells it wrote (named in each task's \`decisions:\` map). No addressing to give.`);
    }
  }
  // `--handoff`: WRITE resume.md for a fresh session. It describes ONE folder state, so it refuses to combine with
  // anything that moves the folder or answers about it in the same call — the rule `--next` carries.
  const handoffMode = argv.includes(HANDOFF_FLAG);
  if (handoffMode && !tasksMode) fail(`\`${HANDOFF_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it hands off the build of THAT folder.`);
  {
    const others = [[NEXT_FLAG, nextMode], [START_FLAG, !!startId], [ROUTE_FLAG, routeMode], ["--verify", verifyMode],
      [SPLIT_FLAG, !!splitFile], [ADD_FLAG, !!addFile], [DECIDE_FLAG, decideMode], [REVOKE_FLAG, revokeMode]]
      .filter(([, on]) => on).map(([name]) => name);
    if (handoffMode && others.length) fail(`\`${HANDOFF_FLAG}\` cannot be combined with ${others.join(" / ")} — the resume must describe ONE folder state, and each of those moves the folder or answers about it. Run it first, then \`${HANDOFF_FLAG}\` on its own.`);
  }
  if (tasksMode && !verifyMode && !decideMode && !revokeMode && outFile) fail("`--tasks <dir>` writes the folder itself — `--out` names no artifact in this mode; drop it (the index is always `" + TASK_INDEX_FILE + "` inside that directory)");
  // `--reconcile-mode <mode>`: chosen when the plan is CUT into tasks and frozen in the folder. Value-validated and
  // scope-gated here; a re-slice without it reads the frozen mode back (tasks.mjs resolveFrozenMode).
  const reconcileModeArg = valueFlagArg(argv, RECONCILE_MODE_FLAG, `${RECONCILE_MODE_FLAG} ${RECONCILE_MODE_LIST.join("|")}`, fail, "one of " + RECONCILE_MODE_LIST.join(" | "));
  if (reconcileModeArg && !tasksMode) fail(`\`${RECONCILE_MODE_FLAG}\` only means something with \`${TASKS_FLAG} <dir>\` — it is chosen when the plan is cut into tasks, not on \`--plan\`/\`--spec\`.`);
  if (reconcileModeArg && (verifyMode || routeMode || nextMode || decideMode || revokeMode)) fail(`\`${RECONCILE_MODE_FLAG}\` is set once at the \`${TASKS_FLAG}\` cut and frozen in the folder; \`--verify\` / \`${ROUTE_FLAG}\` read it back from there. Drop it from this call.`);
  if (reconcileModeArg && !RECONCILE_MODES.has(reconcileModeArg)) fail(`\`${RECONCILE_MODE_FLAG}\` must be one of ${RECONCILE_MODE_LIST.join(" | ")} — got \`${reconcileModeArg}\`.`);
  // The mode is FROZEN at the FIRST cut — guarded on ANY `--tasks` run (cut, re-slice, route, decide, verify).
  if (tasksMode) guardFrozenModeState(tasksDir, reconcileModeArg, fail);
  const arg = argv.find((a, i) => !a.startsWith("--") && !VALUE_FLAGS.has(argv[i - 1])); // positional manifest arg ('-' = stdin)
  const fromFile = !!arg && arg !== "-";
  // A HAND-OFF COPIES THE MANIFEST FOR THE FRESH SESSION, so a missing file (a cleaned temporary input folder) or a
  // piped one is refused before it is parsed — exit 2 with nothing written, like the other hand-off refusals.
  if (handoffMode && (!fromFile || !fs.existsSync(arg))) {
    const cause = fromFile
      ? `the manifest '${arg}' does not exist — the hand-off copies it beside ${RESUME_FILE} as ${RESUME_MANIFEST_FILE}, and the fresh session rebuilds every answer from that copy. A resumed session passes the copy ${RESUME_FILE} names; if that copy is gone, stop and ask the user — do not re-run the planning steps. The planning session, whose temporary input folder may have been cleaned, reruns step 4 to write the manifest again, then hands off.`
      : "the manifest came in on stdin — the fresh session needs a PATH to re-open it. Pass the manifest as a file path.";
    process.stdout.write(`migrate.mjs: ⛔ NOTHING WRITTEN — no hand-off, and no ${RESUME_FILE}:\n  — ${cause}\n`);
    process.exit(2);
  }
  // No manifest path and stdin is an interactive terminal → reading fd 0 would BLOCK forever. Fail loudly
  // instead (also the `--out manifest.json` typo, where the only path was consumed by --out, lands here).
  if (!fromFile && process.stdin.isTTY)
    fail("no manifest: pass a manifest path, or pipe JSON to stdin. (`--out <file>` names the OUTPUT — the manifest is a separate argument.)");
  let raw;
  const manifestLabel = fromFile ? `'${arg}'` : "from stdin";
  try { raw = fromFile ? fs.readFileSync(arg, "utf8") : readStdinSync(); }
  catch (e) { fail(`cannot read manifest ${manifestLabel}: ${e.message}`); }
  let manifest;
  try { manifest = JSON.parse(raw); }
  catch (e) { fail(`manifest is not valid JSON: ${e.message}`); }
  if (!manifest || typeof manifest !== "object" || !Array.isArray(manifest.schemas) || manifest.schemas.length === 0) {
    fail("manifest must be an object with a non-empty `schemas` array (see the header of this file for the shape)");
  }
  // The reconcile mode only means something when a Freedom page for this entity already exists (a
  // reconcile). A rebuild always builds fresh, so the flag on one is a mistake worth naming, not silently ignoring.
  if (reconcileModeArg && !manifest.planMeta?.freedomExists) fail(`\`${RECONCILE_MODE_FLAG}\` applies only to an existing-Freedom reconcile (planMeta.freedomExists); this plan rebuilds the page from scratch, where there is nothing to reconcile onto.`);
  let result;
  // The decision titles and their provenance records (the directives, who decided what) come from the same file.
  const decisionsFolder = planDecisionsFolder({ outFile, tasksDir, fromDir, readsDir, builtFile, planMode });
  // Only `--plan` and `--tasks` require decisions.md; every other mode reads it when the folder holds one and skips
  // the D<N> check when it does not.
  const decisionsRead = Boolean(decisionsFolder) && (planMode || tasksMode || holdsDecisions(decisionsFolder));
  // A record that exists but cannot be read stops planning and every task write. The final report (`--verify
  // --tasks`) keeps what the readable records hold, names the unreadable one and fails the verification instead, so
  // the run's result is never lost to one bad file. Its `D<N>` references are then not checked against a log nobody
  // could read.
  let decisions = null, decisionTexts = null, decisionRecords = [], recordProblems = [];
  // The records already found unreadable, by resolved path, so a later read of the same file is not a second problem.
  const unreadRecords = new Set();
  if (decisionsRead) {
    const folder = readDecisionFolder(decisionsFolder);
    if (folder.unread.length && !(verifyMode && tasksMode)) fail(folder.unread[0].message);
    recordProblems = folder.unread.map((u) => u.message);
    for (const u of folder.unread) unreadRecords.add(path.resolve(decisionsFolder, u.file));
    const logUnread = folder.unread.some((u) => u.file === "decisions.md");
    decisions = logUnread ? null : folder.titles;
    decisionTexts = folder.texts;
    decisionRecords = folder.records;
  }
  const decisionsUnread = !decisions && recordProblems.length > 0;
  // Every mode re-derives the rows from the same opts: the manifest and the answers decisions.md carries, so the
  // cut, the read plan and `--verify` close the same rule attributes the plan run did.
  const runOpts = () => checklistOpts(manifest, { decisionRecords });
  const taskOpts = () => ({ ...runOpts(), decisions, decisionTexts });
  const decisionTasks = planMode ? planDecisionTasks(decisionsFolder) : null;
  // The migration folders beside this one, for the dashboards an earlier run already decided (earlier-runs.mjs). Every
  // mode reads them when the section has dashboards, so an answered `earlier-run:` question resolves in `--verify` as in
  // `--plan`; with no migration folder there is nothing to read them beside (`undefined`).
  let earlierRuns = [];
  if (manifest.signals?.dashboards?.present) {
    try { earlierRuns = decisionsFolder ? readEarlierRuns(decisionsFolder) : undefined; }
    catch (e) { fail(`an earlier migration beside this one: ${e.message}`); }
  }
  try { result = runMigration(manifest, { baseDir: fromFile ? path.dirname(path.resolve(arg)) : process.cwd(), decisions, decisionRecords, earlierRuns, decisionsOptional: (!planMode && !tasksMode) || decisionsUnread, decisionTasks }); }
  catch (e) { fail(e.message); } // e.g. a schema `file` that does not exist
  // `--plan` ⇒ the whole plan skeleton; `--spec` ⇒ the design spec alone; default ⇒ full JSON.
  let output, verifyIncomplete = false, verifyRes = null, orphanEvidence = [];
  if (planMode) output = result.plan + "\n";
  else if (specMode) output = result.designSpec + "\n";
  else if (checklistMode) output = result.checklist + "\n";
  // `--stubs` ⇒ ONLY the handoff digest. Deliberately a separate artifact from the full result JSON: this is the
  // payload a behaviour-analysis run receives, and the full JSON carries megabytes of schema bodies and rendered
  // Markdown it has no use for. The correctness gates still apply — a broken merge produces unreliable rows, so a
  // digest taken from a blocked run must not read as a clean handoff.
  else if (stubsMode) {
    output = JSON.stringify({
      entity: result.entity,
      // The SECTION schema, when the agent supplied it — the surface label a handoff prompt needs. It is not the
      // record page's name (see stubIndex): it identifies which surface these scopes belong to.
      sectionSchema: manifest.planMeta?.sectionSchema || null,
      totals: {
        scopes: result.stubIndex.length,
        stubs: result.stubIndex.reduce((n, s) => n + s.counts.stubs, 0),
        // The ⚠ Confirm MEMBER rows (message / mixin / module-dep), summed like the stubs. Absent from this object
        // until now, while the consumer's "nothing to describe" shortcut tested `!totals.members` — so a surface
        // with zero method stubs but real message/mixin members read as empty and skipped its analysis entirely.
        members: result.stubIndex.reduce((n, s) => n + s.counts.members, 0),
        unresolvedTrigger: result.stubIndex.reduce((n, s) => n + s.counts.unresolvedTrigger, 0),
        externalRef: result.stubIndex.reduce((n, s) => n + s.counts.externalRef, 0),
      },
      scopes: result.stubIndex,
    }, null, 2) + "\n";
  }
  // `--tasks` is the one mode that WRITES into a caller-supplied directory, so it is also the one most likely to
  // hit a filesystem error (`--tasks ./notes.md` ⇒ `ENOTDIR`, a read-only parent, a missing parent). Every sibling
  // FS operation here routes its failure through `fail()`; without this guard the operator — and the orchestrator
  // that parses stderr — got a raw Node stack trace instead of the `migrate.mjs: …` diagnostic.
  // `--verify` is checked BEFORE `--tasks`: with both, verify is the MODE and the folder is only where its open
  // rows are written. Matched the other way round, `--verify --tasks <dir>` re-sliced the plan and printed no
  // table at all — the caller asked for a verification and got a task folder.
  // Derived from the SAME `checklistGroups` walk `--checklist` and `--verify` use, so a page key the checklist
  // publishes can never be a key nobody was told to read. That is why the engine owns this list.
  else if (readsDir) {
    let plan;
    let records;
    try {
      plan = readPlan(result, runOpts());
      writeReadIndex(readsDir, plan);
      // …and the record files for the halves the stand does not hold, merged the way every task-folder mode merges
      // them, so no id is ever retyped and no filed value is lost.
      records = ensureRecordFiles(readsDir, plan);
    } catch (e) { fail(`could not write the read plan to ${readsDir}: ${e.message}`); }
    output = renderReadPlan(plan, readsDir);
    const warning = recordFilesWarning(readsDir, records);
    if (warning) output += "\n" + warning + "\n";
  }
  // BEFORE the slicing branch: `--route` writes into a folder that is already cut, and re-slicing it here would
  // be a second opinion on seams the folder froze.
  // Gated like every other task-folder write: gaps first, then approval, both before the declaration is read.
  else if (tasksMode && addFile && (planGapRefusal(result) || planApprovalRefusal(result, tasksDir, "declared task"))) {
    output = planGapRefusal(result);
    if (!output) { approvalRefusalFailure = true; output = planApprovalRefusal(result, tasksDir, "declared task"); }
  }
  else if (tasksMode && addFile) {
    let text;
    try { text = fs.readFileSync(addFile, "utf8"); }
    catch (e) { fail(`cannot read ${ADD_FLAG} '${addFile}': ${e.message}`); }
    let decl;
    try { decl = JSON.parse(text); }
    catch (e) { fail(`${ADD_FLAG} '${addFile}' is not valid JSON: ${e.message}. Expected shape: ${DECL_SHAPE}`); }
    let res;
    try { res = addTasks(tasksDir, result, decl, taskOpts()); }
    catch (e) { fail(`cannot write the declared task(s) to '${tasksDir}': ${e.message}`); }
    if (res.refused) {
      // NOTHING WRITTEN on any problem, as a bad `--split` writes nothing. A CUT that does not resolve is named
      // by the writers every other leg shares; a DECLARATION the plan cannot place is named by its own shape.
      if (res.refusal) {
        fail(`${ADD_FLAG} wrote nothing — ${refusalCause(res, tasksDir)}:\n`
          + res.problems.map((x) => "  — " + x).join("\n") + `\n${refusalRemedy(res).trim()}`);
      }
      fail(`${ADD_FLAG} '${addFile}' does not resolve against this plan:\n`
        + res.problems.map((x) => "  — " + x).join("\n") + `\nExpected shape: ${res.shape}`);
    }
    output = [`migrate.mjs: wrote ${res.written.length} declared task(s) to ${tasksDir} + ${TASK_INDEX_FILE}.`,
      ...res.written.map((t) => `  — ${t.file} (${t.rows.length} deliverable(s))`),
      "The file is the engine's to write and yours to fill: its `Outcome` column is what its status is derived",
      "from, exactly as for a task cut from the plan. `--start` it like any other before you dispatch.", ""].join("\n");
  }
  // BEFORE both folder-writing branches: this one answers a question about the folder and must not be shadowed
  // by the slicing branch, which would print a wrote-N-tasks note instead of the answer that was asked for.
  else if (tasksMode && nextMode) {
    // NOTHING IN THE ANSWER IS PARSED POSITIONALLY (the workaround this replaces read `index.md` by column, and
    // the report was later reshaped under it). Each named task carries the command that starts it, with every
    // element encoded for the shell — a path with a space in it is the normal case on Windows, where the node
    // executable itself lives under `Program Files`.
    const manifestArg = fromFile ? arg : "-";
    // EVERY element goes through the encoder, the id included: it is front matter the engine did not necessarily
    // mint, and an unencoded one would be shell text rather than an argument.
    let printedCommand = false;
    const cmdFor = (id) => {
      printedCommand = true;
      return [shellArg(process.execPath), shellArg(process.argv[1]), shellArg(manifestArg),
        TASKS_FLAG, shellArg(tasksDir), START_FLAG, shellArg(id)].join(" ");
    };
    try { output = runNextMode(result, tasksDir, taskOpts(), cmdFor); }
    catch (e) { fail(`cannot read the task folder '${tasksDir}': ${e.message}`); }
    // …and when the manifest came in on stdin there is no path to print, so the command carries `-` and would
    // BLOCK on a terminal if it were pasted as it stands. Said here rather than left for the reader to discover.
    // Gated on whether a command was actually PRINTED, not on the rendered text: the ledger verdict's own prose
    // names `--start` while dispatching nothing, and a note about "each command above" under it describes none.
    if (!fromFile && printedCommand) {
      output += `migrate.mjs: ℹ this run read the manifest from stdin, so the \`-\` in each command above means`
        + " \"pipe the same manifest in again\" — pasted bare it would wait on a terminal. Pass the manifest as a"
        + " path to get commands that run exactly as printed.\n";
    }
  }
  // BEFORE the slicing branch, for the reason `--next` is: it reports on the folder, it does not re-cut it.
  else if (tasksMode && handoffMode) {
    const nextCommand = (manifestFile, dir) => [shellArg(process.execPath), shellArg(path.resolve(process.argv[1])),
      shellArg(manifestFile), TASKS_FLAG, shellArg(dir), NEXT_FLAG].join(" ");
    const startCommand = (dir) => (id) => [shellArg(process.execPath), shellArg(path.resolve(process.argv[1])),
      shellArg(path.resolve(arg)), TASKS_FLAG, shellArg(dir), START_FLAG, shellArg(id)].join(" ");
    try {
      output = runHandoffMode(result, tasksDir, taskOpts(),
        { manifestPath: path.resolve(arg), environment: manifest.planMeta?.environment || null, nextCommand, startCommand });
    } catch (e) { fail(`cannot write the hand-off for '${tasksDir}': ${e.message}`); }
  }
  // `--decide` / `--revoke` — writes into the frozen folder. Placed BEFORE the slicing branch
  // for the same reason `--add` is: they neither re-cut nor re-verify the folder, they fill (or clear) the
  // Outcome cells of the rows a person's decision covers, and then persistTaskSet closes over the result.
  else if (tasksMode && decideMode) {
    const opts = { ...taskOpts(), decision: decideArg,
      mode: decideModeOf(wontDoFlag, buildFlag), destination: toArg || null,
      pages: pagesArg ? pagesArg.split(",").map((s) => s.trim()).filter(Boolean) : null,
      taskId: taskArg || null,
      rowRefs: rowArgs.length ? rowArgs.map((a) => { const at = a.lastIndexOf(":"); return at > 0 ? { taskId: a.slice(0, at), n: a.slice(at + 1) } : { taskId: a, n: Number.NaN }; }) : null };
    let res;
    try { res = runDecideMode(result, tasksDir, opts); }
    catch (e) { fail(`cannot apply the decision to '${tasksDir}': ${e.message}`); }
    if (!res.ok) { process.stderr.write(res.note); process.exit(1); }
    output = res.note;
  }
  else if (tasksMode && revokeMode) {
    const opts = { ...runOpts(), decision: revokeArg };
    let res;
    try { res = runRevokeMode(result, tasksDir, opts); }
    catch (e) { fail(`cannot revoke the decision in '${tasksDir}': ${e.message}`); }
    if (!res.ok) { process.stderr.write(res.note); process.exit(1); }
    output = res.note;
  }
  // `--route` writes into a folder that is already cut, and re-slicing it here would be a second opinion on
  // seams the folder froze.
  else if (tasksMode && routeMode) {
    try { output = runRouteMode(result, tasksDir, runOpts()); }
    catch (e) { fail(`cannot write repair tasks to '${tasksDir}': ${e.message}`); }
  }
  else if (tasksMode && !verifyMode) {
    let split = null;
    if (splitFile) {
      let text; try { text = fs.readFileSync(splitFile, "utf8"); }
      catch (e) { fail(`cannot read ${SPLIT_FLAG} '${splitFile}': ${e.message}`); }
      const parsed = parseSplit(text);
      // Refused BEFORE anything is written: a malformed split must not leave a folder half-cut behind it.
      if (!parsed.split) fail(`${SPLIT_FLAG} '${splitFile}' ${parsed.errors.join("; ")}. Expected shape: ${SPLIT_SHAPE}`);
      split = parsed.split;
      if (split.planVersion && result.planVersion && !planVersionsOf(result).includes(split.planVersion)) {
        fail(`${SPLIT_FLAG} '${splitFile}' was cut against plan \`${split.planVersion}\` but this manifest renders \`${result.planVersion}\``
          + " — the seams were decided against different deliverables. Re-cut the split against the current plan, or re-plan against the one it names.");
      }
      splitText = text;
    }
    try { output = runTaskMode(result, tasksDir, { ...taskOpts(), reconcileMode: reconcileModeArg }, split, splitText, startId); }
    catch (e) { fail(`cannot write task folder '${tasksDir}': ${e.message}`); }
  }
  else if (verifyMode) {
    let built;
    if (fromDir) {
      // COMPOSED, not handed over: every value comes out of a file clio wrote at a path `--reads` named, and the
      // payload is written beside the run so the same gate replays against it offline.
      // The plan the index is diffed against is derived HERE, from the manifest this run verifies — so a read
      // plan cut against an earlier draft cannot pass as this one's.
      // The read plan as this run expects it, accepting an index cut under the previous version scheme too.
      let res; try { res = assembleBuilt(fromDir, { ...readPlan(result, runOpts()), legacyPlanVersion: result.legacyPlanVersion || null }); }
      catch (e) { fail(`cannot compose the payload from '${fromDir}': ${e.message}`); }
      // Built as a statement rather than nested inside the template below (Sonar S4624).
      const why = res.problems.map((x) => x.file + " — " + x.why).join("; ");
      if (!res.built) fail(`cannot compose the payload from '${fromDir}': ${why}.`
        + ` Run \`${READS_FLAG} ${fromDir}\` first, then do the reads it names.`);
      readProblems = res.problems;
      built = res.built;
      try { builtWritten = writeBuilt(fromDir, built); }
      catch (e) { fail(`cannot write ${BUILT_FILE} to '${fromDir}': ${e.message}`); }
    }
    else { try { built = JSON.parse(fs.readFileSync(builtFile, "utf8")); }
      catch (e) { fail(`cannot read --built '${builtFile}': ${e.message}`); } }
    // VALIDATE BEFORE RENDERING: `renderVerify` is called outside the try above, so a throw inside it surfaces as a
    // raw Node stack instead of a diagnosable message — and a malformed payload must be a loud exit 1, never a
    // table full of ⚠ rows that reads like a half-built page.
    const issue = builtPayloadIssue(built);
    // A COMPOSED payload that fails the guard is an engine defect or an unreadable source file, not a caller's
    // hand-authored mistake — so it names the folder it was composed from rather than telling the caller to fix
    // a file they never wrote.
    if (issue && fromDir) fail(`the payload composed from '${fromDir}' ${issue}. The files under ${fromDir}/reads/ are what it was built from — check they are the ones \`${READS_FLAG}\` named.`);
    if (issue) fail(`--built '${builtFile}' ${issue}. Expected ` + BUILT_SHAPE + ". Key it by the page keys `--checklist` groups by.");
    // AC 12: when `--tasks <dir>` is present, the LIST of rows to verify comes from the task
    // REGISTRY, not the plan walk. Read the folder once here (read-only, before the repair round writes
    // anything), collect the deliverables the registry has closed by decision, and pass them to
    // `renderVerify` so those rows never become MISSING. When `--verify` runs without `--tasks`, no
    // registry exists — `decidedKeys` stays null and `renderVerify` falls back to the plan walk unchanged.
    let decidedKeys = null;
    let portedAs = null;
    let builtGrids = null;
    let adjustments = null;
    let adjustmentRecs = null;
    let adjustmentsAsked = false;
    let createdModules = [];
    let createdSchemas = [];
    let unreadableImportLines = [];
    let preMergedSet = null;
    // The plan's Adjustments live in plan.md beside the task folder; each item is a checked row. A plan.md that
    // cannot be read stops the run naming it, never reads as a plan with no Adjustments.
    let planText = "";
    const planFile = path.resolve(tasksDir || ".", "..", "plan.md");
    if (tasksMode && !unreadRecords.has(planFile)) {
      try { planText = readTextIfPresent(planFile) ?? ""; }
      catch (e) { recordProblems.push(e.message); }
    }
    if (tasksMode) {
      try {
        preMergedSet = readMergedTaskDir(tasksDir, result, runOpts());
        if (preMergedSet && !preMergedSet.refused) {
          decidedKeys = decidedRowKeys(preMergedSet);
          portedAs = portedRowSymbols(preMergedSet);
          builtGrids = builtGridNames(preMergedSet);
          adjustmentRecs = adjustmentRecords(preMergedSet);
          adjustmentsAsked = adjustmentRecordsAsked(tasksDir);
          adjustments = planAdjustments(planText);
          createdModules = createdModuleNames(preMergedSet);
          createdSchemas = createdSchemaNames(preMergedSet);
          unreadableImportLines = unreadableImports(preMergedSet);
        } else preMergedSet = null;
      } catch { /* folder unreadable — fall back to plan walk; the report leg will name the failure */ }
    }
    // The SAME opts object `--checklist` renders with (checklistOpts): the two must produce the same row set, and
    // a thinner verify-only literal made that a coincidence rather than a guarantee.
    // On `--verify --tasks <dir>` carry the folder's frozen reconcile mode into verify, so the classic-layout
    // EXTRA-field gate (a base field still on the page but not in the plan) actually fires. Resolve it the SAME
    // restore-aware way the `--tasks` cut does: a corrupted `.reconcile-mode` must NOT collapse to null and silently
    // verify a classic-layout folder as overlay (which would turn the gate off and pass a page that still carries
    // base controls), and an ABSENT dotfile whose task files still carry the stamp is a dropped dotfile — restore
    // the mode from the stamp rather than reading the folder as overlay. Without `--tasks` there is no folder to
    // read it from, so the gate is legitimately off.
    let verifyMode2 = null;
    if (tasksMode) {
      const st = readFrozenModeState(tasksDir);
      if (st.present && !st.valid) fail(`--verify: this folder's \`.reconcile-mode\` holds an unrecognised value ${JSON.stringify(st.raw)}. Refusing to verify it as overlay and silently skip the classic-layout EXTRA-field gate — fix or delete the file, then re-verify.`);
      verifyMode2 = effectiveFrozenMode(tasksDir);
    }
    // On a reconcile plan, name which mode applied so a run that verifies without the classic-layout gate is visible,
    // never silently un-gated — and the reason distinguishes "no --tasks folder" from "the folder is on overlay".
    if (manifest.planMeta?.freedomExists) {
      let why;
      if (verifyMode2 === RECONCILE_MODE_CLASSIC) why = "classic-layout — EXTRA-field gate ON";
      else if (tasksMode) why = "overlay — classic-layout EXTRA-field gate NOT applied";
      else why = "no --tasks folder — classic-layout EXTRA-field gate NOT applied";
      process.stderr.write(`migrate.mjs: reconcile verify mode = ${why}.\n`);
    }
    verifyRes = renderVerify(result, { ...runOpts(), reconcileMode: verifyMode2, portedAs, builtGrids, adjustments, adjustmentRecords: adjustmentRecs, adjustmentRecordsAsked: adjustmentsAsked, createdModules, createdSchemas, unreadableImports: unreadableImportLines }, built, decidedKeys);
    // The unread-file block goes INTO the artifact, above the table. The table is the only sanctioned report, so
    // a reader holding it must be able to tell a row nobody could read from a row nobody built.
    output = [...problemBanner(readProblems), verifyRes.markdown].join("\n") + "\n";
    verifyIncomplete = verifyRes.missing > 0 || verifyRes.unverified > 0; // rows short on the page ⇒ the BUILD leg
    // Its own leg: a record filed under an id the run does not publish is a FILING fault, and telling a builder to
    // "build the missing pieces" over one sends it to repair a page that is not short.
    orphanEvidence = verifyRes.orphans || [];
    if (tasksMode) {
      // an ORCHESTRATED run closes on the MIGRATION RESULT REPORT, not on the machine table alone.
      // The table's verdict reads only the built pages; the task ledger records what the build agents did NOT
      // build (needs-decision, blocked, agent-asserted boundaries) and which tasks never closed. Measured: the
      // table said "2 machine row(s) not confirmed" while the ledger held 5 open tasks, 3 partial and three
      // handlers recorded not built — and the table was what the user was shown. The report renders BOTH and its
      // verdict is their conjunction; the report carries the OPEN machine rows and per-page confirmed counts; the full row-level table is a plain --verify (no --tasks), not part of this artifact.
      // NO REPAIR ROUND OVER ROWS NOBODY READ. An unread page leaves its key out, and `syncRepairDir` turns an
      // `unverified` row into a repair task — so without this guard the prescribed gate dispatches build agents at
      // a page that was never checked, burns a round against the cap and can park a cause, while the same run says
      // on stderr that the rows are NOT CHECKED and want a re-read. The dispatch gate already refuses on the same
      // principle: rows that cannot be trusted to describe what was built are not rows to schedule work from.
      const declined = declinedRefusal(result, "repair task");
      const refusal = declined || repairRefusal(readProblems, recordProblems);
      const rep = refusal
        ? { note: refusal, set: null, repair: null }
        : runRepairMode(result, tasksDir, verifyRes, { ...runOpts(), decisions, decisionTexts }, preMergedSet);
      repairNote = rep.note;
      // A refused round merged nothing — read the folder read-only, so the report still says what it holds.
      // Reuse the AC 12 pre-pass here and ONLY here: this branch is reached when the round wrote nothing
      // (`rep.set` is null), so the folder is byte-identical to what that pass already read. It cannot be
      // reused for the post-round report, because `runRepairMode`/`syncRepairDir` write repair task files
      // between the two and a reused set would render a stale folder.
      const set = rep.set || preMergedSet || readMergedTaskDir(tasksDir, result, runOpts());
      // ONE SET, TWO DOCUMENTS. A round that ran already wrote the index from `rep.set`; a refused one wrote nothing,
      // so the index is re-derived from the same set the report is about to read, or the two disagree on every row
      // recorded since the last `--tasks` run. Not under a PLAN-level gap: that refusal must leave the index as the
      // last gap-free slice wrote it. `refreshTaskIndex` also leaves it alone when the set names task files the folder
      // does not hold, so the index never lists work that was never written.
      if (!rep.set && !declined && !planGaps(result).length) refreshTaskIndex(tasksDir, set);
      // The plan-vs-built table is NOT written as a file: nothing reads it (the repair round and the report take it
      // from `verifyRes` in memory), and a second artifact beside the report is one more thing a reader has to reconcile.
      finalReport = renderFinalReport({ result, verifyRes, set, dir: tasksDir, built, repair: rep.repair, gates: { dispatchFailed: !!dispatchGateFailure },
        source: fromDir ? "--from <migration-folder>" : "--built <file>" });
      // The report REPLACES the table as the artifact, so the unread-file banner has to be carried onto it too —
      // prepending it to the table alone loses it on exactly the command an orchestrated run is told to use.
      output = [...problemBanner(readProblems), finalReport.markdown].join("\n") + "\n";
      ({ verifyIncomplete, ledgerIncomplete } = verifyExitLegs(verifyRes, finalReport));
    }
  }
  else output = JSON.stringify(result, null, 2) + "\n";
  // Correctness check (RV1) + STRUCTURE VALIDATOR: the artifact carries the banners (renderer), but the CLI ALSO
  // fails loudly so a blocked/incomplete run can't be mistaken for a clean one — stderr note + non-zero exit
  // (2, distinct from the exit-1 bad-input path). The plan/spec is still printed so the agent sees WHAT to fix.
  // What the plan still owes. A plan the user declined owes only what its steps are: no other gap can stop a build nobody makes.
  const owed = declinesObject(result.openEditPage) ? { openEditPageBlockers: result.openEditPageBlockers } : result;
  const gateBad = owed.gate?.blocked;
  const structBad = owed.structure && !owed.structure.complete;
  // finding 8 — an unfilled `--plan` (required planMeta still `<FILL: …>`) is not approvable. Only in --plan
  // mode: `--spec`/default runs legitimately need no planMeta.
  const planIncomplete = planMode && ((owed.planMetaMissing?.length > 0) || (owed.signalsMissing?.length > 0) || (owed.placementBlockers?.length > 0)
    || (owed.conventionsBlockers?.length > 0) || (owed.processPageBlockers?.length > 0) || (owed.processCompletionBlockers?.length > 0) || (owed.processListBlockers?.length > 0) || (owed.launchedProcessesBlockers?.length > 0)
    || (owed.openEditPageBlockers?.length > 0)
    || (owed.unaccountedDecisions?.length > 0));
  // ⛔ COVERAGE — a schema member with no artifact and no decision. Gated exactly like the other completeness
  // checks: an unaccounted member means the plan claims a coverage it does not have.
  const coverageBad = owed.coverage && !owed.coverage.complete;
  // ⛔ WIRING-ONLY — a row whose body provably lives in another schema, described by its wiring card alone
  // The plan prints it ⛔ and `planGaps` lists it, so the exit code says the same.
  const wiringOnlyBad = (owed.behaviourIndex?.wiringOnly || []).length > 0;
  // ⛔ LIST GATE — the LIST deliverable's own verdict. It gates exactly like the three above: the plan
  // already prints "⛔ The list page is NOT approvable", and without this leg the CLI still exited 0 next to that
  // banner, so an operator (and the build executor, which reads the exit code / `planGaps`, not the Markdown)
  // could build the Freedom list from a section whose `diff` was never readable.
  const listGateBad = owed.listGate?.blocked;
  // ⛔ DELIVERABLE STATUS — a planning decision the plan cannot apply, or a marker item that does not stand.
  // A decisions.md entry whose provenance does not stand (a user decision with no quote, a directive with no
  // page to land on) is the same kind of planning input the plan cannot apply.
  // A plan question nobody has answered yet, or an entry that cannot stand, is the same: the plan is not approvable.
  const questionGaps = planQuestionGaps(owed);
  const statusBad = (owed.statusIssues || []).length > 0 || (owed.noDeliverableIssues || []).length > 0
    || (owed.provenanceIssues || []).length > 0 || questionGaps.length > 0;
  const notReady = gateBad || structBad || planIncomplete || coverageBad || wiringOnlyBad || listGateBad || statusBad || verifyIncomplete
    || orphanEvidence.length > 0
    || !!dispatchGateFailure || !!partialGateFailure || readProblems.length > 0 || recordProblems.length > 0 || ledgerIncomplete
    || !!startableGateFailure || nextRefusalFailure || taskRefusalFailure || routeRefusalFailure
    || startRefusalFailure || handoffRefusalFailure || approvalRefusalFailure;
  let label = "result";
  if (planMode) label = "plan";
  else if (specMode) label = "design spec";
  else if (checklistMode) label = "checklist";
  else if (stubsMode) label = "imperative-row handoff digest";
  else if (readsDir) label = "read plan";
  else if (verifyMode && tasksMode) label = "migration result report";
  else if (verifyMode) label = "verification";
  else if (tasksMode && nextMode) label = "startable tasks";
  else if (tasksMode && handoffMode) label = "hand-off";
  else if (tasksMode) label = "build tasks";
  if (outFile) {
    // engine WRITES the artifact (Smell #2): the agent presents this file verbatim instead of hand-pasting stdout.
    try { fs.writeFileSync(outFile, planMode ? withCarriedAdjustments(output, readTextOr(outFile)) : output); }
    catch (e) { fail(`cannot write --out '${outFile}': ${e.message}`); }
    process.stdout.write(outFileNote(label, outFile, notReady, verifyMode, finalReport?.verdictColour));
    if (planMode) process.stdout.write(planAgentNote(output, notReady));
  } else {
    process.stdout.write(output);
    // stdout is the plan itself here, so what the agent does with it goes to stderr
    if (planMode) process.stderr.write(planAgentNote(output, notReady));
  }
  // Same placement rule as the repair note: it names a file written BESIDE the artifact. Saying where the payload
  // landed is what makes the run re-checkable — `--verify --built <that file>` reproduces this table offline.
  if (builtWritten) process.stdout.write(`migrate.mjs: composed the verify payload from ${fromDir}/${READS_DIR_NAME}/ and wrote it to ${builtWritten} — replay it offline with \`--verify --built ${builtWritten}\`.
`);
  // The repair note goes out AFTER the table (or the wrote-to-file line), because it is about what was written
  // beside that artifact, not about the artifact itself.
  if (repairNote) process.stdout.write(repairNote);
  // THE THIRD exit-2 verdict, and the only one that is about the RUN rather than the plan or the build: the
  // deliverables may be fine and the folder is written, but tasks were closed with nobody dispatched for them.
  // Stated separately so it is not read as either of the other two.
  if (dispatchGateFailure?.startRefusal) {
    process.stderr.write(`migrate.mjs: ⛔ DISPATCH GATE — nothing was started in ${dispatchGateFailure.dir}.`
      + " The stdout block above names the task(s) this one waits on, or the task still writing its artifact.\n");
  }
  else if (dispatchGateFailure) {
    const { audit, dir, started } = dispatchGateFailure;
    process.stderr.write(`migrate.mjs: ⛔ DISPATCH GATE — ${audit.failing.length} closed task(s) in ${dir} have no`
      + ` valid dispatch record (dispatched ${audit.dispatched} of ${audit.total}).`
      + (started ? " The task files and the index WERE written and are current — what failed is the run, not the slice." : "")
      + " This is NOT a plan gap and NOT a short build; re-running the plan changes nothing.\n");
    process.stderr.write(dispatchFailureText(audit, dir) + "\n");
  }
  // Exit 2 for the build's own record of what it did not do — distinct from a short build (`--verify` measures
  // the page against the plan) and from a dispatch failure. Nothing is re-dispatched BY THIS GATE: it reports, and
  // `--route` is what opens a round over the rows it names. The causes say which of the two the row is waiting on
  // — a re-run, or a person.
  if (partialGateFailure) {
    const { items, dir: pDir } = partialGateFailure;
    const nTasks = new Set(items.map((x) => x.task.file)).size;
    process.stderr.write(`migrate.mjs: ⛔ NOT BUILT — ${items.length} deliverable(s) across ${nTasks} task(s) in ${pDir}`
      + " were recorded by the agent that built them as NOT built. The task files and the index ARE written and"
      + " current; what is not true is that this migration is finished.\n");
    process.stderr.write(notBuiltFailureText(items) + "\n");
  }
  // THE FOURTH exit-2 verdict about the RUN rather than the plan or the build, and the only one no command
  // repairs: nothing is startable and nothing is running, so the folder cannot change until somebody decides
  // something. Stated apart from the dispatch gate because their remedies share nothing.
  if (startableGateFailure) {
    const { dir: sDir, answer } = startableGateFailure;
    process.stderr.write(`migrate.mjs: ⛔ RUN HALTED — ${answer.held.length + answer.withheld.length} open task(s)`
      + ` in ${sDir} and NOTHING startable, with nothing in flight. The stdout block above names what holds each`
      + " one. This is not a build gap and not a plan gap: re-running any mode returns the same answer.\n");
  }
  if (gateBad) process.stderr.write("migrate.mjs: ⛔ GATE BLOCKED — do NOT build. " + result.gate.reasons.join(" | ") + "\n");
  if (structBad) process.stderr.write("migrate.mjs: ⛔ STRUCTURE INCOMPLETE — plan not ready. " + result.structure.issues.join(" | ") + "\n");
  if (listGateBad) process.stderr.write("migrate.mjs: ⛔ LIST GATE BLOCKED — the list page is NOT approvable (the form page may still be). " + result.listGate.reasons.join(" | ") + "\n");
  if (coverageBad) process.stderr.write(`migrate.mjs: ⛔ COVERAGE INCOMPLETE — ${result.coverage.issues.length} schema member(s) unaccounted (no Freedom artifact, no decision). ` + result.coverage.issues.slice(0, 5).join(" | ") + (result.coverage.issues.length > 5 ? ` | …and ${result.coverage.issues.length - 5} more (see result.coverage.issues)` : "") + "\n");
  if (wiringOnlyBad) process.stderr.write(`migrate.mjs: ⛔ WIRING-ONLY ROWS — ${result.behaviourIndex.wiringOnly.length} behaviourIndex key(s) name only a wiring card for a body that lives in another schema: ${result.behaviourIndex.wiringOnly.join(", ")}. Add each body card as \`bodyCard\`/\`bodyAc\`.\n`);
  if (questionGaps.length) {
    process.stderr.write(`migrate.mjs: ⛔ PLAN QUESTIONS — ${questionGaps.join(" · ")}.`
      + " Ask the open ones before approval, the independent ones together, then re-run.\n");
  }
  if (orphanEvidence.length) {
    const named = orphanEvidence.slice(0, 6).map((k) => "`" + k + "`").join(" | ");
    const more = orphanEvidence.length > 6 ? " | …and " + (orphanEvidence.length - 6) + " more (see the table)" : "";
    process.stderr.write("migrate.mjs: ⛔ EVIDENCE MIS-FILED — " + orphanEvidence.length
      + " evidence/judge record(s) are filed under id(s) this run does not publish, so nothing reads them: "
      + named + more + ". Not a build gap: the page is not short, the records are in the wrong place. Either the"
      + " id was invented — re-file under the id its row names, and take a page key several tasks share to the user"
      + " — or the plan moved and the key belongs to a row this run no longer publishes, which is settled by"
      + " dropping it." + "\n");
  }
  // D12 — the `--verify` leg of exit 2, stated apart from the three above. `gate`/`structure`/`coverage` fire in
  // EVERY mode and describe the PLAN: a builder cannot build its way out of them, so "loop until --verify is
  // green" against one of those never converges. THIS line is the other condition — MY BUILD is short — and it IS
  // repairable on-stand. Until now `--verify` exited 2 with no stderr line at all, so the two were indistinguishable.
  if (verifyIncomplete) {
    const pageGaps = Object.entries(verifyRes.pages).filter(([, p]) => !p.complete).map(([k, p]) => `${k}: ${p.missing} missing / ${p.unverified} unconfirmed`);
    // The six-page truncation is a READABILITY limit on this human line only; the table above carries every row.
    const overflow = pageGaps.length > 6 ? ` | …and ${pageGaps.length - 6} more (see the table)` : "";
    process.stderr.write(`migrate.mjs: ⛔ VERIFY INCOMPLETE — YOUR BUILD is incomplete: ${verifyRes.missing} MISSING + ${verifyRes.unverified} unconfirmed deliverable(s) across ${pageGaps.length} page(s). ${pageGaps.slice(0, 6).join(" | ")}${overflow}. This is repairable: build the missing pieces / file the on-stand evidence, then re-verify.\n`);
    const gaps = planGaps(result);
    if (gaps.length) process.stderr.write(`migrate.mjs: ℹ this run ALSO has PLAN-level gaps (${gaps.join(" · ")}) — those are NOT buildable-out-of; fix the plan instead of re-verifying against them.\n`)
  }
  // The READ leg, stated apart from the build legs above: a row can be open because the page is short OR because
  // nobody could read it, and those are different jobs — a repair versus a re-read. The table cannot tell them
  // apart (an omitted key reads ⚠ like any other unconfirmed row), so this is where the difference is said.
  if (readProblems.length) process.stderr.write(problemLines(readProblems, fromDir).join("\n") + "\n");
  if (recordProblems.length) {
    process.stderr.write([`migrate.mjs: ⛔ COULD NOT READ ${recordProblems.length} decision record(s) — the report lists`
      + " what the readable records hold, and the verification is NOT complete. Make the file(s) readable and verify again:",
    ...recordProblems.map((m) => `migrate.mjs:   - ${m}`)].join("\n") + "\n");
  }
  // the LEDGER leg of exit 2, stated apart from the verify leg: the built pages may all check out
  // while the task folder still holds open work. The dispatch and not-built lines above already name their own
  // rows; this line fires for what they do not cover (tasks still todo / in-progress / partial) and names the
  // report as the place to read it, so an orchestrator reading stderr alone cannot mistake a green table for a
  // finished run.
  if (finalReport && ledgerIncomplete) {
    const t = finalReport.counts.tasks;
    const naPart = t.na ? ` / ${t.na} not-applicable` : "";
    const blockedPart = t.blocked ? ` / ${t.blocked} blocked` : "";
    process.stderr.write(`migrate.mjs: ⛔ RUN NOT COMPLETE — ${finalReport.reasons.join(" · ")}. Tasks: ${t.done} done`
      + `${naPart} / ${t.partial} partial / ${t.inProgress} in-progress / ${t.todo} todo`
      + `${blockedPart} of ${t.total}. The migration result report (stdout, or the --out file) is the record — present it, not a summary.\n`);
  }
  process.stderr.write(unexercisedNote(finalReport));
  process.stderr.write(partialNote(finalReport));
  process.stderr.write(browserAnswerUnreadNote(finalReport));
  if (planMode && owed.planMetaMissing?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — required planMeta unfilled: " + owed.planMetaMissing.join(", ") + ". Add to manifest.planMeta and re-run.\n");
  if (planMode && owed.signalsMissing?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — on-stand signals not resolved: " + owed.signalsMissing.join(", ") + ". Run the on-stand check for each key listed above and add its answer to manifest.signals; the ⛔ banner in the --plan output states the exact query and the required fields per key (some carry more than resolved/present). Then re-run.\n");
  if (planMode && owed.placementBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — placement not settled: " + owed.placementBlockers.join(" | ") + "\n");
  if (planMode && owed.conventionsBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — project conventions not settled: " + owed.conventionsBlockers.join(" | ") + "\n");
  if (planMode && owed.processPageBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — process steps not recorded: " + owed.processPageBlockers.join(" | ") + "\n");
  if (planMode && owed.processCompletionBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — what ends the process step is not settled: " + owed.processCompletionBlockers.join(" | ") + "\n");
  if (planMode && owed.processListBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — list edits not saved: " + owed.processListBlockers.join(" | ") + "\n");
  if (planMode && owed.openEditPageBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — steps that open a record of this object not settled: " + owed.openEditPageBlockers.join(" | ") + "\n");
  if (planMode && owed.launchedProcessesBlockers?.length) process.stderr.write("migrate.mjs: ⛔ PLAN INCOMPLETE — started processes not followed: " + owed.launchedProcessesBlockers.join(" | ") + "\n");
  if (planMode && owed.unaccountedDecisions?.length) process.stderr.write("migrate.mjs: ⛔ UNACCOUNTED DECISIONS — "
    + owed.unaccountedDecisions.map((d) => `${d.id} — ${d.title}`).join(" | ")
    + ". Give each a `manifest.deliverableStatus` entry or a `manifest.decisionsWithoutDeliverable` item, then re-run `--plan` before asking for the approval: the cut refuses the same decisions.\n");
  // WHAT THIS RUN DID NOT CHECK — advisory, on the same stream and in the same voice as the other ℹ notes, so it
  // cannot land inside the verify table the caller presents verbatim. Without a task folder the verify gate reads
  // the built pages and nothing about who built them.
  if (verifyMode && !tasksMode && owed === result)
    process.stderr.write(`migrate.mjs: ℹ no ${TASKS_FLAG} <dir> — this run checked the BUILT PAGES only; the dispatch`
      + ` gate did not run. If this migration used a task folder, re-run with ${TASKS_FLAG} <that folder> before`
      + " calling it done.\n");
  if (result.parseDiagnostics?.length)
    process.stderr.write(`migrate.mjs: ℹ ${result.parseDiagnostics.length} parse diagnostic(s) — constructs not statically resolved (advisory, see result.parseDiagnostics)\n`);
  // FIDELITY warnings are advisory — printed on the same channel and in the same voice as the parse
  // diagnostics above, so demoting them out of the ⛔ banner does not make them invisible.
  const fidelity = (result.effective?.warnings || []).filter((w) => w.severity === "fidelity" && !w.accepted);
  if (fidelity.length) {
    const fidelityList = fidelity.slice(0, 4).map((w) => `${w.op} '${w.name}' @${w.schema}`).join(" | ");
    process.stderr.write(`migrate.mjs: ℹ ${fidelity.length} fidelity warning(s) — the mapping is correct, an effect is not represented (advisory, see result.effective.warnings): ${fidelityList}\n`);
  }
  // `exitCode`, not `process.exit(2)`: stdout to a pipe is async on macOS, and an immediate exit truncates the
  // report to its first 8 KB (Node 20) / 64 KB (Node 25). Returning lets Node flush it, then exit 2.
  if (notReady) process.exitCode = 2;
}
