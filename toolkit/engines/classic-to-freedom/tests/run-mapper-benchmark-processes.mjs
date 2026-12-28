// THE PROCESSES OF THE BENCHMARK PACKAGE. `MbMigrationBench` holds one process per way a Classic page is used by a
// process step: a page with the mixin, a page whose buttons lead to different steps, a condition on the pressed button,
// a button that sends a signal, and a question step. The package is run on a stand by hand, so what a migration plan
// must say about each of them is held here, from the facts stored in the package's own metadata.
// The two kinds of step whose page nothing re-points are here too: a step that opens a record, in a process and in a case.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import path from "node:path";

const USER_TASK = { page: "ac2ef13c-30dd-4023-9c04-58f580743b48", question: "fe10dd95-2d61-4aa1-8111-9fb23b032603", record: "b0d3ad9f-7a27-46a3-9483-ed70c26872ae" };
const EDIT_MODE = ["add", "edit"];

export function runBenchmarkProcessChecks({ check, runMigration, CLEAN_SEED, FIX }) {
  const schemas = path.join(FIX, "..", "benchmark-workspace", "packages", "MbMigrationBench", "Schemas");
  const read = (...file) => fs.readFileSync(path.join(schemas, ...file), "utf8").replace(/^\uFEFF/, "");
  const process = (name) => JSON.parse(read(name, "metadata.json")).MetaData.Schema;
  // A case keeps its steps inside its stages, so every object that has a task id is taken.
  const taskElements = (v) => {
    if (!v || typeof v !== "object") return [];
    return [...(v.BL7 ? [v] : []), ...Object.values(v).flatMap(taskElements)];
  };
  const caseElements = () => taskElements(process("MbClaimCase"));
  const nameByUId = new Map(fs.readdirSync(schemas).map((name) => [JSON.parse(read(name, "descriptor.json")).Descriptor.UId, name]));
  const stepOf = (schema, task) => schema.BK4.find((e) => e.BL7 === task);
  const valueOf = (step, parameter) => step.BP2.find((p) => p.A2 === parameter)?.L8?.GS2;
  const isTrue = (field) => field?.value === "True";

  // The buttons the step stores, as the migration records them. A button is named by its tag.
  const buttonsOf = (step) => JSON.parse(valueOf(step, "Buttons") || '{"$values":[]}').$values.map((b) => ({
    id: b.Id.value, tag: b.Tag.value, performClosePage: isTrue(b.PerformClosePage), performSaveData: isTrue(b.PerformSaveData),
    ...(b.GenerateSignal?.value ? { signal: b.GenerateSignal.value } : {})
  }));
  // The connectors out of the step that name a button.
  const branchesOf = (schema, step, buttons) => schema.BK4.filter((e) => e.CI1 === step.UId && e.GV2).map((flow) => ({
    target: schema.BK4.find((e) => e.UId === flow.CI2).A2,
    results: JSON.parse(flow.GV2)[step.UId].map((id) => buttons.find((b) => b.id === id).tag)
  }));
  const conditionsOf = (schema) => schema.BK4.map((e) => e.CI3).filter((text) => text && text !== "null");
  // A condition is stored by the ids of the element and its parameter; `describe-business-process` shows their names.
  const readable = (schema, text) => schema.BK4.flatMap((e) => [e, ...(e.BP2 || [])]).reduce((t, item) => t.replaceAll(item.UId, item.A2), text);
  // Whether anything outside the step reads a parameter of its page; the pressed button is a condition of its own.
  const readsParametersOf = (schema, step) => {
    const outside = JSON.stringify(schema.BK4.filter((e) => e !== step));
    return step.BP2.some((p) => p.A2 !== "PressedButtonCode" && outside.includes(p.UId));
  };
  // The page loads the claim named by its `Claim` parameter; the step's connected record alone opens nothing.
  const recordOf = (step) => (valueOf(step, "Claim") ? { record: "passed", recordFrom: "ClaimId" } : { record: "none" });
  const factsOf = (name, over = {}) => {
    const schema = process(name), step = stepOf(schema, USER_TASK.page), buttons = buttonsOf(step), branches = branchesOf(schema, step, buttons);
    const conditions = conditionsOf(schema).map((text) => readable(schema, text));
    return { process: name, element: step.A2, page: nameByUId.get(valueOf(step, "ClientUnitSchemaUId")), consent: "approved", versionState: "active", container: "process", timerStart: false,
      package: "MbMigrationBench", writable: false, saveTo: "MbMigrationWork", ...recordOf(step), buttons, resultBranches: branches.length > 0, branches,
      conditions, readsParameters: readsParametersOf(schema, step), pageParameters: step.BP2.map((p) => p.A2), ...over };
  };

  const fixture = (f) => fs.readFileSync(path.join(FIX, "process-page", f), "utf8");
  const CARD = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: fixture("BasePageV2_card.js") }];
  const TEMPLATE = [...CLEAN_SEED, { pkg: "CrtUIPlatform7x", body: fixture("BasePageV2_skeleton.js") }, { pkg: "CrtWizards7x", body: fixture("BasePageProcessTemplate.js") }];
  const columns = Object.fromEntries(["MbName", "MbClaimType", "MbClaimStatus", "MbContract", "MbDescription", "MbLostItem"].map((name) => [name, {}]));
  const planOf = (step, seed, extra = {}) => runMigration({ entity: "MbClaim", seed, entityColumns: columns,
    schemas: [{ pkg: "MbMigrationBench", body: read(step.page, `${step.page}.js`) }],
    processPage: { stepsResolved: true, evidence: "every process was searched", search: { complete: true, unreadable: 0 }, steps: [step], ...extra } });
  const manualOf = (run) => run.processPage.steps[0].move.manual.map((m) => m.why).join(" | ");
  const behaviours = (run) => run.processPage.buttons.map((b) => `${b.tag || b.classic}:${b.behaviour}`).join();

  // ---- a page with two buttons that lead to different steps ----
  const decide = factsOf("MbDecideClaimProcess");
  check("benchmark processes: the step of MbDecideClaimProcess passes the claim, and each of its two buttons has its own way out",
    () => !decide.readsParameters && decide.page === "MbDecideClaimPage" && decide.record === "passed"
      && decide.branches.map((b) => `${b.target}:${b.results}`).join() === "ClaimAccepted:SaveData,ClaimCancelled:Cancel", () => decide);
  const decided = planOf(decide, TEMPLATE);
  check("benchmark processes: MbDecideClaimPage loads the claim itself, so the page keeps the object and its fields stay columns",
    () => decided.processPage.object === "MbClaim" && decided.processPage.parameters.length === 0
      && /It shows a record of `MbClaim`/.test(decided.plan) && /the record comes from the process parameter `ClaimId`/.test(decided.plan)
      && /\| Header \| MbName \| \S+ \| PDS\.MbName \|/.test(decided.plan),
    () => [decided.processPage.object, decided.processPage.parameters]);
  check("benchmark processes: the plan of the same page asks for the record when the step passes none",
    () => /passes no record and the page shows the object MbClaim/.test(planOf({ ...decide, record: "none" }, TEMPLATE).processPage.completionIssues.join()));
  check("benchmark processes: Save saves and completes, Cancel completes without saving, and both ways out follow the new buttons",
    () => behaviours(decided) === "SaveData:complete-save,ClosePage:close-open,Cancel:complete-no-save" && manualOf(decided) === ""
      && decided.processPage.steps[0].move.branches.map((b) => `${b.target}:${b.results.length}`).join() === "ClaimAccepted:1,ClaimCancelled:1",
    () => [behaviours(decided), decided.processPage.steps[0].move]);
  check("benchmark processes: the package installs locked, so the step moves only into an editable package above it",
    () => /save the new version to `MbMigrationWork`: `MbMigrationBench` is locked/.test(decided.plan)
      && /"MbMigrationBench" is locked and no editable package/.test(manualOf(planOf({ ...decide, saveTo: undefined }, TEMPLATE))));

  // ---- steps a run leaves to a person ----
  const checked = factsOf("MbCheckClaimProcess");
  check("benchmark processes: the condition of MbCheckClaimProcess compares the pressed button, so its step stays manual",
    () => checked.branches.length === 0 && /PressedButtonCode/.test(checked.conditions.join()) && /compares `PressedButtonCode` with an old tag/.test(manualOf(planOf(checked, TEMPLATE))),
    () => checked);
  const escalated = planOf(factsOf("MbEscalateClaimProcess"), TEMPLATE);
  check("benchmark processes: a button of MbEscalateClaimProcess sends a signal, so its step stays manual and the plan names the signal",
    () => /"Cancel" sends the signal "MbClaimCancelled"/.test(manualOf(escalated)) && /MbClaimCancelled/.test(escalated.plan), () => manualOf(escalated));

  // ---- a page with the mixin, an object and no template ----
  const review = factsOf("MbReviewClaimProcess");
  const reviewed = planOf(review, CARD, { record: "record" });
  check("benchmark processes: MbReviewClaimPage is recognised by its mixin, and both buttons return the result the process reads next",
    () => reviewed.processPage.kind === "mixin" && reviewed.processPage.object === "MbClaim" && review.readsParameters && /Result/.test(review.conditions.join())
      && reviewed.processPage.buttons.map((b) => `${b.classic}:${b.behaviour}:${(b.sets || []).map((x) => x.name || x).join()}`).join(";")
        === "MbAcceptButton:complete-return:Result;MbReturnButton:complete-return-unchecked:Result",
    () => reviewed.processPage.buttons);
  check("benchmark processes: the review step names the claim in a page parameter, so the plan asks which record the page opens on",
    () => /passes no record and the page shows the object MbClaim/.test(planOf(review, CARD).processPage.completionIssues.join()),
    () => planOf(review, CARD).processPage.completionIssues);

  // ---- a question, and steps that open a record ----
  check("benchmark processes: MbAskAboutReviewProcess asks a question with two answers that lead to different steps",
    () => { const s = process("MbAskAboutReviewProcess"), ask = stepOf(s, USER_TASK.question); return s.BK4.filter((e) => e.CI1 === ask.UId && e.GV2).length === 2; });
  const recordStepsOf = (name, elements) => elements.filter((e) => e.BL7 === USER_TASK.record)
    .map((e) => `${name}:${nameByUId.get(valueOf(e, "PageSchemaId"))}:${EDIT_MODE[Number(valueOf(e, "EditMode"))]}`);
  check("benchmark processes: the claim, an object with a page per record type, is opened by an edit step, an add step and a case step",
    () => [...recordStepsOf("process", process("MbEditClaimsProcess").BK4), ...recordStepsOf("case", caseElements())].join()
      === "process:MbDamageClaimPage:edit,process:MbLossClaimPage:add,case:MbDamageClaimPage:edit",
    () => [recordStepsOf("process", process("MbEditClaimsProcess").BK4), recordStepsOf("case", caseElements())]);
}
