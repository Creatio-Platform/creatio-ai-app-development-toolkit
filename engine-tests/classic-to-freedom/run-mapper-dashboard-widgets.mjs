// DASHBOARD WIDGETS ON A RECORD PAGE, AND THE DASHBOARDS SEVERAL RUNS DECIDE. A Classic dashboard rebuilt as widgets
// on a record page shows the open record: a widget filter that names one record of the page's own object shows that
// record's data everywhere, and the `--verify` Code quality rows block on it. The page's configuration is read for
// record ids (noted) and for generated element ids given twice (blocking) or typed in sequence (noted). Who may see a
// moved dashboard is a plan question, never the orchestrator's choice, and a dashboard an earlier migration beside
// this one already decided is a plan question too.
// The fixtures under `fixtures/dashboard-widgets/` model a subscription card with usage widgets (`card.bundle.json`,
// a get-page bundle) and the record-page migration that built them (`earlier-run/migration-RecordPage`).
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lintPageQuality, lintRunQuality, QUALITY_RULES, QUALITY_ROW_RULES } from "../../skills/classic-to-freedom-migration/engine/quality.mjs";
import { dashboardRightsQuestions, planQuestionsOf, PLAN_QUESTION_KINDS } from "../../skills/classic-to-freedom-migration/engine/plan-questions.mjs";
import { readEarlierRuns, earlierRunQuestions } from "../../skills/classic-to-freedom-migration/engine/earlier-runs.mjs";
import { parseDecisionRecords, provenanceIssues, readDecisionRecords } from "../../skills/classic-to-freedom-migration/engine/directives.mjs";
import { readDecisions } from "../../skills/classic-to-freedom-migration/engine/report.mjs";
import { runMigration } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";

const SUBSCRIPTION = "0b5f2c1e-7d4a-4c3b-9e21-6a8f0d3c7b54";
const DASHBOARDS = [
  { id: "a1d0e5c2-1111-4a1b-9c1d-0e1f2a3b4c01", caption: "Usage limits", rights: "Finance managers only" },
  { id: "a1d0e5c2-2222-4a1b-9c1d-0e1f2a3b4c02", caption: "Partner apps - ARR" },
  { id: "a1d0e5c2-3333-4a1b-9c1d-0e1f2a3b4c03", caption: "Limits", skip: "postponed by the user", rights: true },
  { id: "a1d0e5c2-4444-4a1b-9c1d-0e1f2a3b4c04", caption: "Partner apps" },
];

// The captions `readEarlierRuns` takes from a migration folder whose `built.json` records `pages`.
function readEarlierRunsOf(pages) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-captions-"));
  try {
    fs.mkdirSync(path.join(parent, "earlier"));
    fs.mkdirSync(path.join(parent, "own"));
    fs.writeFileSync(path.join(parent, "earlier", "built.json"), JSON.stringify({ pages }));
    return readEarlierRuns(path.join(parent, "own"))[0]?.captions || new Map();
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
}

export function runDashboardWidgetChecks({ check, runMigrate, FIX, sectionManifest }) {
  const dir = path.join(FIX, "dashboard-widgets");
  const bundle = JSON.parse(fs.readFileSync(path.join(dir, "card.bundle.json"), "utf8"));
  const lint = lintPageQuality(bundle);
  const of = (rule) => (lint?.findings || []).filter((f) => f.rule === rule);

  // AC-1: a widget filter pinned to one record of the page's own object.
  const pinned = of(QUALITY_RULES.widgetFilterPinnedRecord);
  check("dashboard widgets: a widget filter on one record of the page's object blocks, named by the widget, the column and the record",
    () => pinned.length === 2 && pinned.every((f) => !f.advisory && f.recordId === SUBSCRIPTION && f.column === "UsrSubscription")
      && /`LicensesWithTokensMetric` filters `UsrSubscription` to the one record `S-000417` \(`0b5f2c1e/.test(pinned[0].text)
      && /filter by the page's record \(the widget's `dependencies`\), or ask the user/.test(pinned[0].text),
    () => pinned);
  check("dashboard widgets: a filter with no reference schema is pinned when the widget's dependencies bind its column to the page",
    () => pinned.some((f) => f.element === "LimitsBySourceChart"), () => pinned);
  check("dashboard widgets: a lookup value (a status, a limit type) is no pinned record, nor is a widget bound only through dependencies",
    () => !pinned.some((f) => f.element === "ActiveLicensesMetric") && !pinned.some((f) => /Total tokens/.test(f.text)),
    () => pinned);
  const unbound = lintPageQuality({ ...bundle, modelConfig: {} });
  check("dashboard widgets: without the page's data source the dependencies alone still find the pinned filter",
    () => unbound.findings.filter((f) => f.rule === QUALITY_RULES.widgetFilterPinnedRecord).length === 2);

  // AC-2: record ids in the configuration, and generated element ids.
  const guids = of(QUALITY_RULES.guidLiteral);
  check("dashboard widgets: record ids in the configuration are a noted guid-literal-data-reference, one finding per value with its count",
    () => guids.length === 3 && guids.every((f) => f.advisory && f.section === "viewConfig")
      && guids.some((f) => f.text === `\`${SUBSCRIPTION}\` (3×)`) && guids.some((f) => /^`4e9a7d21-[^`]+` \(2×\)$/.test(f.text)),
    () => guids);
  check("dashboard widgets: generated element ids are not record ids",
    () => !guids.some((f) => /8dc41780|5c1f6a2e|d1a7c3f0/.test(f.text)), () => guids);
  const held = lintPageQuality(bundle, undefined, new Set(["9c3e1b7a-5d2f-4a86-b0e4-71f8a2c6d935"]));
  check("dashboard widgets: a configuration record id a project constants module holds blocks",
    () => held.findings.some((f) => f.rule === QUALITY_RULES.guidLiteral && !f.advisory && /9c3e1b7a/.test(f.text)));
  const ids = of(QUALITY_RULES.generatedIdNotUnique);
  check("dashboard widgets: an element id given to two elements blocks; ids typed in sequence are noted",
    () => ids.filter((f) => !f.advisory).length === 1 && /`8dc41780-0000-4000-8000-000000000002` is the id of 2 elements/.test(ids.find((f) => !f.advisory).text)
      && ids.filter((f) => f.advisory).length === 1 && /3 ids differ only in their last characters \(`5c1f6a2e-[^`]+0e11` … `[^`]+0e13`\)/.test(ids.find((f) => f.advisory).text),
    () => ids);
  check("dashboard widgets: two sequential ids are no run, and a page with unique random ids has no id finding",
    () => !ids.some((f) => f.advisory && /8dc41780/.test(f.text))
      && lintPageQuality({ handlers: "[]", viewConfig: [{ type: "crt.ListWidget", name: "L", config: { columns: [{ id: "d1a7c3f0-62b4-4e9d-8f15-3a0b7e6c2d48", code: "A" }] } }] })
        .findings.every((f) => f.rule !== QUALITY_RULES.generatedIdNotUnique));
  check("dashboard widgets: the configuration is read as get-page returns it, also when a section is a JSON string",
    () => lintPageQuality({ ...bundle, viewConfig: JSON.stringify(bundle.viewConfig), modelConfig: JSON.stringify(bundle.modelConfig) })
      .findings.filter((f) => f.rule === QUALITY_RULES.widgetFilterPinnedRecord).length === 2);
  const listFilter = { handlers: "[]", modelConfig: bundle.modelConfig, viewConfig: [{ type: "crt.IndicatorWidget", name: "TopSubscriptionMetric",
    config: { data: { providing: { filters: { filter: { items: { f0: { referenceSchemaName: "UsrSubscription",
      leftExpression: { columnPath: "UsrSubscription" },
      rightExpressions: [{ parameter: { value: [SUBSCRIPTION, { value: "7f2d0c4b-8a1e-4d3f-b6c9-5e0a1b2c3d4e", displayValue: "S-000418" }] } }] } } } } } } } }] };
  const pinsOf = (lint) => lint.findings.filter((f) => f.rule === QUALITY_RULES.widgetFilterPinnedRecord);
  const onForm = pinsOf(lintPageQuality(listFilter));
  const onList = pinsOf(lintPageQuality(listFilter, undefined, undefined, { listPage: true }));
  check("dashboard widgets: an \"in list\" filter names each record it pins, and its ids are noted as record ids",
    () => onForm.length === 2 && onForm.some((f) => /`S-000418`/.test(f.text))
      && lintPageQuality(listFilter).findings.some((f) => f.rule === QUALITY_RULES.guidLiteral && f.text.startsWith("`" + SUBSCRIPTION + "`")),
    () => onForm);
  check("dashboard widgets: on the list page, which opens no record, a filter on one record of its object is no pin; one bound through dependencies still is",
    () => onList.length === 0 && pinsOf(lintRunQuality({ list: bundle }).get("list")).length === 2,
    () => onList);
  // A filter that is switched off filters nothing: neither the condition nor a group around it pins a record, and the
  // record ids it names are still counted.
  const switched = (mutate) => { const b = structuredClone(bundle); mutate(b.viewConfig[0].items[0].config.data.providing.filters.filter); return lintPageQuality(b); };
  const conditionOff = switched((f) => { f.items.f0.isEnabled = false; });
  const groupOff = switched((f) => { f.isEnabled = false; });
  check("dashboard widgets: a disabled filter condition, or a disabled group around it, pins no record; its record ids are still noted",
    () => [conditionOff, groupOff].every((l) => pinsOf(l).length === 1 && pinsOf(l)[0].element === "LimitsBySourceChart"
      && l.findings.filter((f) => f.rule === QUALITY_RULES.guidLiteral).length === guids.length),
    () => [pinsOf(conditionOff), pinsOf(groupOff)]);
  const widget = (providing, extra = {}) => ({ handlers: "[]", ...extra, viewConfig: [{ type: "crt.IndicatorWidget", name: "W", config: { data: { providing } } }] });
  const literal = { parameter: { value: SUBSCRIPTION } };
  check("dashboard widgets: the page's object comes from the read-back's `entitySchemaName` when the bundle carries no model config",
    () => pinsOf(lintPageQuality(widget({ filters: { filter: { items: { f0: { referenceSchemaName: "UsrSubscription", leftExpression: { columnPath: "Parent" }, rightExpressions: [literal] } } } } }, { entitySchemaName: "UsrSubscription" }))).length === 1);
  check("dashboard widgets: a filter with no column path is pinned only by its reference schema",
    () => pinsOf(lintPageQuality(widget({ filters: { filter: { items: { f0: { leftExpression: { expressionType: 1 }, rightExpressions: [literal] } } } }, dependencies: [{ attributePath: "UsrSubscription" }] }))).length === 0);
  check("dashboard widgets: a nested `dependencies` replaces the outer one for the filters inside it",
    () => pinsOf(lintPageQuality(widget({ dependencies: [{ attributePath: "UsrSubscription" }],
      series: [{ data: { providing: { dependencies: [{ attributePath: "UsrAccount" }],
        filters: { filter: { items: { f0: { leftExpression: { columnPath: "UsrSubscription" }, rightExpression: literal } } } } } } }] }))).length === 0);
  check("dashboard widgets: both rules are Code quality rows",
    () => [QUALITY_RULES.widgetFilterPinnedRecord, QUALITY_RULES.generatedIdNotUnique].every((r) => QUALITY_ROW_RULES.some((row) => row.rule === r)));

  // AC-3: who may see a moved dashboard.
  const rights = dashboardRightsQuestions(DASHBOARDS, ["list"]);
  check("dashboard rights: a moved dashboard with Classic rights raises `dashboard-rights:<id>`, asked in the user's terms; a skipped one and one without rights raise nothing",
    () => rights.length === 1 && rights[0].id === `dashboard-rights:${DASHBOARDS[0].id}` && rights[0].kind === "access-rights"
      && rights[0].pages.join() === "list" && /"Usage limits" is shown to Finance managers only/.test(rights[0].question)
      && /shown to everyone who can open its page/.test(rights[0].question),
    () => rights);
  check("dashboard rights: rights found but not named still ask",
    () => /only the users and roles its access rights name/.test(dashboardRightsQuestions([{ id: "x", caption: "X", rights: true }])[0]?.question || ""));
  check("plan questions: the access-rights and earlier-run kinds carry the labels the plan prints",
    () => PLAN_QUESTION_KINDS["access-rights"] === "Who may see it (access rights)" && PLAN_QUESTION_KINDS["earlier-run"] === "Decided by an earlier migration");
  const stray = planQuestionsOf({ entries: [{ id: "dashboard-rights:nope", answer: "D1" }], derived: rights, opts: { decisionsOptional: true } });
  check("plan questions: an answer for a dashboard the engine raised no rights question for is named",
    () => /which is no dashboard recorded with access rights in `signals.dashboards`, or in `manifest.cardDashboards`/.test(stray.issues[0]?.problem || ""), () => stray);
  const earlierDecisions = parseDecisionRecords(fs.readFileSync(path.join(dir, "earlier-run", "migration-RecordPage", "decisions.md"), "utf8"));
  const rightsIssues = provenanceIssues(earlierDecisions).filter((x) => /access rights/.test(x.problem));
  check("dashboard rights: an orchestrator entry that drops access rights is a provenance problem; the user's answers and other orchestrator choices are not",
    () => rightsIssues.length === 1 && rightsIssues[0].key === "D20" && /is the user's to decide/.test(rightsIssues[0].problem)
      && provenanceIssues(parseDecisionRecords("## D1 — x\n- Decided by: orchestrator\n- Decision: The list filters by account.\n")).length === 0
      && provenanceIssues(parseDecisionRecords("## D1 — x\n- Decided by: orchestrator\n- Decision: No permission to edit the source package; saved into UsrWork.\n")).length === 0
      && provenanceIssues(parseDecisionRecords("## D1 — x\n- Decided by: orchestrator\n- Decision: The Freedom list relies on the object's record rights; nothing changes.\n")).length === 0
      && provenanceIssues(parseDecisionRecords("## D1 — x\n- Decided by: orchestrator\n- Decision: Dashboard rights are not kept; the tabs are visible to everyone who can open the page.\n")).length === 1,
    () => rightsIssues);
  const orchestrator = (decision) => provenanceIssues(parseDecisionRecords(`## D1 — x\n- Decided by: orchestrator\n- Decision: ${decision}\n`)).length;
  check("dashboard rights: rights that are kept are no change, also with \"no\" in the sentence; the Ukrainian and Polish wording of a drop is one",
    () => orchestrator("The access rights are kept; no new rights are needed.") === 0
      && orchestrator("Keep the Classic audience; no change to the audience.") === 0
      && orchestrator("Вкладки без прав доступу.") === 1 && orchestrator("Zakładki bez uprawnień dostępu.") === 1);

  // AC-4: a later run reads the earlier run's decision.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-runs-"));
  try {
    fs.cpSync(path.join(dir, "earlier-run"), tmp, { recursive: true });
    const own = path.join(tmp, "migration-Section");
    fs.mkdirSync(own);
    const runs = readEarlierRuns(own);
    check("earlier runs: the folders beside the run's own are read, the run's own folder is not",
      () => runs.map((r) => r.name).join() === "migration-RecordPage" && runs[0].decisions.length === 4
        && [...(runs[0].captions.get("usage limits") || [])].join() === "UsrSubscription_FormPage"
        && [...(runs[0].captions.get("partner apps - arr") || [])].join() === "UsrSubscription_FormPage",
      () => runs);
    const asked = earlierRunQuestions(DASHBOARDS, runs, ["list"]);
    check("earlier runs: one question per earlier folder lists each dashboard it decided, where, and what this plan does",
      () => asked.length === 1 && /^earlier-run:migration-RecordPage@[0-9a-f]{8}$/.test(asked[0].id) && asked[0].kind === "earlier-run"
        && /already decided 2 of these dashboards/.test(asked[0].question)
        && /"Usage limits" \(built on UsrSubscription_FormPage; this plan: migrated to the section's Freedom list page, as a stand-only dashboard\)/.test(asked[0].question)
        && /"Partner apps - ARR" \(D19, built on UsrSubscription_FormPage;/.test(asked[0].question),
      () => asked);
    check("earlier runs: the question quotes each decision it cites word for word, with its id and its run",
      () => asked[0].question.includes('D19 of "migration-RecordPage": "Remaining dashboard parts are built, scoped to the subscription" — "The two lists are built with their data limited to this subscription, through a link the orchestrator chooses (D20)."'),
      () => asked[0].question);
    check("earlier runs: a decision recorded with no words is quoted as such, not paraphrased",
      () => /D1 of "r": \(recorded with no title and no Decision: line\)/.test(earlierRunQuestions([{ id: "ABC-1", caption: "Zz" }],
        [{ name: "r", decisions: [{ id: "D1", text: "Dashboards\nmove abc-1 later" }], captions: new Map() }])[0].question));
    check("earlier runs: a caption is matched as a whole phrase with its case — \"Limits\" is not \"Usage limits\", \"Partner apps\" is not \"Partner apps - ARR\"",
      () => !/"Limits"/.test(asked[0].question) && !/"Partner apps" \(/.test(asked[0].question), () => asked[0].question);
    const earlierId = asked[0].id;
    check("earlier runs: a one-word caption counts as built only under a dashboard or tab key, so a field labelled like a dashboard asks nothing",
      () => earlierRunQuestions([{ id: "x", caption: "Overview" }], [{ name: "r", decisions: [],
        captions: readEarlierRunsOf({ main: { schemaName: "P", resources: { strings: { OverviewField_caption: { "en-US": "Overview" } } } } }) }]).length === 0
        && earlierRunQuestions([{ id: "x", caption: "Overview" }], [{ name: "r", decisions: [],
          captions: readEarlierRunsOf({ main: { schemaName: "P", resources: { strings: { OverviewDashboardTab_caption: { "en-US": "Overview" } } } } }) }]).length === 1);
    check("earlier runs: a dashboard named by its id in an entry about dashboards is found; a folder with nothing to read raises nothing",
      () => earlierRunQuestions([{ id: "ABC-1", caption: "Zz" }], [{ name: "r", decisions: [{ id: "D1", text: "Dashboards\nmove abc-1 later" }], captions: new Map() }]).length === 1
        && earlierRunQuestions(DASHBOARDS, [{ name: "r", decisions: [], captions: new Map() }]).length === 0
        && readEarlierRuns(null).length === 0);

    // THE GOLDEN: the section plan beside the record-page run stops on both questions, and the answers close them.
    const manifest = (planQuestions) => sectionManifest({ dcm: { resolved: true, present: false }, processes: { resolved: true, present: false },
      printables: { resolved: true, present: false }, deduplication: { resolved: true, present: false },
      dashboards: { resolved: true, present: true, items: DASHBOARDS } }, planQuestions);
    const plan = (decisionsText, planQuestions) => {
      fs.writeFileSync(path.join(own, "decisions.md"), decisionsText);
      const out = path.join(own, "plan.md");
      const r = runMigrate(["-", "--plan", "--out", out], { input: JSON.stringify(manifest(planQuestions)) });
      return { status: r.status, stderr: r.stderr || "", plan: fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "" };
    };
    const openPlan = plan("# Decisions\n", undefined);
    check("earlier runs golden (CLI): the section plan beside the record-page run exits 2 with the earlier-run and the rights question open",
      () => openPlan.status === 2
        && openPlan.stderr.includes(`2 plan question(s) OPEN (dashboard-rights:a1d0e5c2-1111-4a1b-9c1d-0e1f2a3b4c01, ${earlierId})`)
        && /\| Decided by an earlier migration \| `list` \| ⚠ open \|/.test(openPlan.plan)
        && /\| Who may see it \(access rights\) \| `list` \| ⚠ open \|/.test(openPlan.plan),
      () => ({ status: openPlan.status, stderr: openPlan.stderr.slice(0, 800) }));
    const answers = "# Decisions\n\n## D1 — The record-page dashboards stay; the section keeps its dashboards in Classic\n- Kind: answer\n- Decided by: user\n"
      + "- Asked: The record-page migration already built two of these dashboards on the card. Keep that, or replace it?\n- Quote: \"Keep the card tabs.\"\n\n"
      + "## D2 — Usage limits keeps its Classic audience\n- Kind: answer\n- Decided by: user\n- Asked: Keep the Classic audience of the dashboard, or show it to everyone?\n- Quote: \"Finance managers only.\"\n";
    const answered = plan(answers, [{ id: earlierId, answer: "D1" }, { id: `dashboard-rights:${DASHBOARDS[0].id}`, answer: "D2" }]);
    check("earlier runs golden (CLI): answered by the user, the same plan has no open question and lists both answers",
      () => !/plan question\(s\) OPEN/.test(answered.stderr) && /\| Decided by an earlier migration \| `list` \| D1 \|/.test(answered.plan)
        && /\| Who may see it \(access rights\) \| `list` \| D2 \|/.test(answered.plan),
      () => ({ status: answered.status, stderr: answered.stderr.slice(0, 800) }));
    const byOrchestrator = plan(`${answers}\n## D3 — Dashboards visible to all\n- Decided by: orchestrator\n- Decision: No per-dashboard access rights on the Freedom list page.\n`,
      [{ id: earlierId, answer: "D1" }, { id: `dashboard-rights:${DASHBOARDS[0].id}`, answer: "D2" }]);
    check("dashboard rights golden (CLI): an orchestrator entry that drops access rights keeps the plan incomplete",
      () => byOrchestrator.status === 2 && /D3.{1,2} is the orchestrator's choice about access rights/.test(byOrchestrator.plan + byOrchestrator.stderr),
      () => ({ status: byOrchestrator.status, stderr: byOrchestrator.stderr.slice(0, 800) }));

    // Every later mode reads the same folders: an answered earlier-run question stays answered in `--verify`, and in a
    // mode with no migration folder the plan's answer is taken as recorded.
    const answeredManifest = JSON.stringify(manifest([{ id: earlierId, answer: "D1" }, { id: `dashboard-rights:${DASHBOARDS[0].id}`, answer: "D2" }]));
    fs.writeFileSync(path.join(own, "decisions.md"), answers);
    fs.writeFileSync(path.join(own, "built.json"), JSON.stringify({ pages: { main: false } }));
    const verify = runMigrate(["-", "--verify", "--built", path.join(own, "built.json")], { input: answeredManifest });
    const noFolder = runMigrate(["-"], { input: answeredManifest });
    const questionsOf = (r) => { try { return JSON.parse(r.stdout).planQuestions; } catch { return null; } };
    check("earlier runs (CLI): `--verify` beside the earlier run reads it too, so the answered question raises no plan-question gap",
      () => verify.stdout.length > 0 && !/PLAN QUESTIONS|planQuestions INVALID|plan question\(s\) OPEN/.test(`${verify.stdout}${verify.stderr}`),
      () => `${verify.stdout}${verify.stderr}`.split("\n").filter((l) => /planQuestions|plan question|PLAN QUESTIONS/.test(l)).slice(0, 5));
    // The run every mode makes, read as a result: the folder read the way `--verify` reads it.
    const inProcess = (planQuestions) => {
      const decisionRecords = readDecisionRecords(own);
      return runMigration(manifest(planQuestions), { baseDir: path.dirname(FIX), decisions: readDecisions(own), decisionRecords, earlierRuns: readEarlierRuns(own) }).planQuestions;
    };
    const heldAnswers = inProcess([{ id: earlierId, answer: "D1" }, { id: `dashboard-rights:${DASHBOARDS[0].id}`, answer: "D2" }]);
    check("earlier runs: read beside the earlier run, the answered question is answered and no entry is a problem",
      () => heldAnswers.issues.length === 0 && heldAnswers.open.length === 0 && heldAnswers.questions.find((q) => q.id === earlierId)?.answer === "D1",
      () => heldAnswers);
    check("earlier runs (CLI): with no migration folder the plan's answer to an earlier-run question stands",
      () => questionsOf(noFolder)?.issues.length === 0 && questionsOf(noFolder)?.questions.some((q) => q.id === earlierId && q.answer === "D1"),
      () => questionsOf(noFolder)?.issues);

    // An answer holds for the evidence it was given on: when the earlier run decides one more dashboard, the question is
    // asked again under its new id, and the plan version moves.
    const versionOf = () => runMigration(manifest([{ id: earlierId, answer: "D1" }]), { baseDir: path.dirname(FIX), earlierRuns: readEarlierRuns(own) }).planVersion;
    const before = versionOf();
    fs.appendFileSync(path.join(tmp, "migration-RecordPage", "decisions.md"),
      "\n## D22 — The Partner apps dashboard is rebuilt on the card too\n- Kind: answer\n- Decided by: user\n- Asked: Rebuild the \"Partner apps\" dashboard on the card?\n- Quote: \"Yes.\"\n");
    const grown = earlierRunQuestions(DASHBOARDS, readEarlierRuns(own), ["list"]);
    const reopened = inProcess([{ id: earlierId, answer: "D1" }, { id: `dashboard-rights:${DASHBOARDS[0].id}`, answer: "D2" }]);
    check("earlier runs: a new decision in the earlier folder reopens its question — the old answer is named stale, the new id is open, the plan version moves",
      () => grown.length === 1 && grown[0].id !== earlierId && /already decided 3 of these dashboards/.test(grown[0].question)
        && reopened.open.includes(grown[0].id)
        && reopened.issues.some((x) => x.key === earlierId && x.problem.includes(`ask \`${grown[0].id}\``))
        && versionOf() !== before,
      () => ({ grown: grown.map((q) => q.id), reopened }));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
