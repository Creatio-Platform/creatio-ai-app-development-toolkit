// Checks of the optimizer's write protocol against a fake stand: the approval of a diff, every precondition of a write, the dry
// run, the write pinned to a checksum, the byte-exact read-back, the checks after it, the rollback and the recorded stops. The
// fake stand keeps one page body and its checksum and answers the way the clio tools do. Zero dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker } from "../../classic-to-freedom/tests/_testkit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(HERE, "..", "engine");
const SHARED = path.join(HERE, "..", "..", "_page-quality", "engine");
const { check, counts } = checker();
const load = (dir, file) => import(pathToFileURL(path.join(dir, file)).href);

const contracts = await load(ENGINE, "contracts.mjs");
const analyseMod = await load(ENGINE, "analyse.mjs");
const proposalsMod = await load(ENGINE, "proposals.mjs");
const apply = await load(ENGINE, "apply.mjs");
const runtime = await load(ENGINE, "runtime.mjs");
const runfolder = await load(ENGINE, "runfolder.mjs");
const transforms = await load(ENGINE, "transforms.mjs");
const pageQuality = await load(ENGINE, "page-quality.mjs");
const inputs = await load(ENGINE, "inputs.mjs");
const clioLint = await load(SHARED, "clio-lint.mjs");

const DEMO = fs.readFileSync(path.join(HERE, "fixtures", "UsrDemo_FormPage.body.js"), "utf8");
const HELPERS = fs.readFileSync(path.join(HERE, "fixtures", "UsrDemoHelpers.js"), "utf8");
const SCHEMA_UID = "11111111-1111-1111-1111-111111111111";
// The parent layer every run reads with the page: its handlers pass every request on, so opening the page through it writes nothing.
const PARENT_UID = "22222222-2222-2222-2222-222222222222";
const PARENT = `define("UsrBase_FormPage", /**SCHEMA_DEPS*/[]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/()/**SCHEMA_ARGS*/ { return { handlers: /**SCHEMA_HANDLERS*/[]/**SCHEMA_HANDLERS*/ }; });`;
const PARENT_NOW = [{ schemaUid: PARENT_UID, sourceHash: contracts.sha256(PARENT) }];
const PARENT_LAYERS = Object.freeze([{ schemaName: "UsrBase_FormPage", schemaUId: PARENT_UID, hierarchyLevel: 0, body: PARENT }]);
// The answer of get-page-hierarchy: the whole chain, root first, the page's own editable layer included.
const hierarchyOf = (schemas) => ({ success: true, totalCount: schemas.length, offset: 0, returnedCount: schemas.length, hasMore: false, bodiesOmittedForSize: false, schemas });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "page-optimizer-apply-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
const lineOf = (body, needle) => body.split("\n").findIndex((l) => l.includes(needle)) + 1;

let runNo = 0;
// A run folder for a page: the snapshot in `original/`, findings and proposals as the command writes them. `guided` also approves
// the suggested edit of the handler that never calls next. `answer` changes the hierarchy answer the analysis reads.
function makeRun({ body = DEMO, schemaName = "UsrDemo_FormPage", live = true, guided = false, approveAll = true, editableExists = true, parents = PARENT_LAYERS, answer = (full) => full } = {}) {
  const dir = path.join(tmp, `run-${++runNo}`);
  const folder = path.join(tmp, `page-${runNo}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "body.js"), body);
  fs.writeFileSync(path.join(folder, "meta.json"), JSON.stringify({ page: { schemaName, packageName: "UsrDemo", packageUId: "p1" },
    ...(live ? { baseline: { schemaName, environmentName: "dev", editableSchemaExists: editableExists, editableSchemaUId: editableExists ? SCHEMA_UID : null, checksum: "sum-0", capturedAt: "2026-01-01T00:00:00Z" } } : {}) }));
  const layersFile = parents ? path.join(folder, "hierarchy.json") : null;
  const own = editableExists ? [{ schemaName, schemaUId: SCHEMA_UID, hierarchyLevel: 1, body }] : [];
  if (layersFile) fs.writeFileSync(layersFile, JSON.stringify(answer(hierarchyOf([...parents, ...own]))));
  const previous = clioLint.setClioLintRunner(() => ({ status: "ok", report: { findings: [
    { file: `${schemaName}.js`, rule: "handler-without-next", severity: "warning", section: "handlers", line: lineOf(body, 'request: "usr.Go"') + 1, column: 1, message: "the chain stops here", data: { request: "usr.Go" } },
  ], skipped: [] } }));
  let analysis;
  let writeAgain;
  try {
    const { input, folder: f } = inputs.pageInput(folder, { modules: { UsrDemoHelpers: HELPERS }, layersFile });
    analysis = analyseMod.analyse(input, { includeAgentCodes: true });
    writeAgain = () => pageQuality.writeRunFolder(dir, f, analysis.doc, analysis);
    writeAgain();
  } finally { clioLint.setClioLintRunner(previous); }
  const proposals = runfolder.readJson(path.join(dir, "proposals.json"));
  if (guided) {
    const g = proposals.proposals.find((p) => p.rule === "handler-without-next");
    const made = proposalsMod.materialize(analysis, g, "suggested");
    if (!made.ok) throw new Error(`materialize: ${made.problems.join("; ")}`);
    proposals.proposals[proposals.proposals.indexOf(g)] = made.proposal;
    runfolder.writeJson(path.join(dir, "proposals.json"), proposals);
  }
  const ids = proposals.proposals.filter((p) => (guided ? ["mechanical", "guided"] : ["mechanical"]).includes(p.tier) && (p.edits || guided && p.rule === "handler-without-next")).map((p) => p.id);
  const approved = live && approveAll ? apply.approve(dir, ids, { at: "2026-01-02T00:00:00Z", by: "dev" }) : null;
  return { dir, analysis, ids, approved, body, writeAgain };
}

// The stand: one page body with a checksum. Hooks inject what goes wrong.
// A clio version from its parts: `version(8, 1, 0, 170)` is `8.1.0.170`.
const version = (...parts) => parts.join(".");

function makeStand({ body = DEMO, clioVersion = version(8, 1, 0, 170), hooks = {} } = {}) {
  const state = { locked: false, body, checksum: "sum-0", schemaUid: SCHEMA_UID, writes: 0, calls: [], baselineValid: true, ready: true, errors: [], afterErrors: [] };
  const adapter = {
    clioVersion: () => clioVersion,
    readLayers: () => { state.layerReads = (state.layerReads || 0) + 1; return hooks.layers ? hooks.layers(state) : [...PARENT_NOW, { schemaUid: SCHEMA_UID, name: "UsrDemo_FormPage", sourceHash: contracts.sha256(state.body) }]; },
    readPage: () => { const body = hooks.readBody ? hooks.readBody(state) : state.body; return { exists: true, schemaUid: state.schemaUid, checksum: state.checksum, body, packageLocked: state.locked === true }; },
    validatePage: ({ body: b }) => (hooks.validate ? hooks.validate(b, state) : { valid: true, validation: { errors: [], warnings: [] } }),
    runtimeCheck: ({ phase: p, recordId }) => { state.opens = (state.opens || 0) + 1; state.records ||= []; state.records.push([p, recordId]); return hooks.runtime ? hooks.runtime(p, state) : { ready: true, consoleErrors: ["known noise"] }; },
    updatePage: (args) => {
      state.calls.push(args);
      const pinned = args["require-checksum"] === true && args.checksum === state.checksum && args["target-schema-uid"] === state.schemaUid;
      if (hooks.beforeUpdate) hooks.beforeUpdate(args, state);
      if (!pinned || args.checksum !== state.checksum) return { success: false, conflict: true, conflictDetails: { reason: "checksum-mismatch", expectedChecksum: args.checksum, actualChecksum: state.checksum } };
      if (args["dry-run"]) return { success: true, dryRun: true };
      state.body = fs.readFileSync(args["body-file"], "utf8");
      state.writes += 1;
      state.checksum = `sum-${state.writes}`;
      if (hooks.afterWrite) hooks.afterWrite(state);
      return { success: true, newChecksum: state.checksum, savedSchemaUId: state.schemaUid };
    },
  };
  return { state, adapter };
}
// Every runtime check opens the developer's designated test record; a page whose open may write also needs `authorized: true`.
const RECORD = { testRecordId: "rec-1" };
const OPTIONS = { exclusive: true, runtimeAuthorization: RECORD };
const apply1 = async (run, stand, options = OPTIONS) => apply.applyChangeSet({ run: run.dir, adapter: stand.adapter, options, now: () => "2026-01-03T00:00:00Z" });
const statusesOf = (dir) => Object.fromEntries(runfolder.readJson(path.join(dir, "proposals.json")).proposals.map((p) => [p.id, p.status]));

// ---- version and runtime helpers ----

{
  check("version: a clio at or above the one that can refuse an unpinned write passes", () => apply.versionAtLeast(version(8, 1, 0, 165)) && apply.versionAtLeast(version(8, 1, 0, 170)) && apply.versionAtLeast(version(8, 2, 0, 1)) && apply.versionAtLeast("9.0"));
  check("version: an older or unreadable clio does not pass", () => !apply.versionAtLeast(version(8, 1, 0, 164)) && !apply.versionAtLeast("7.9.9.999") && !apply.versionAtLeast(undefined) && !apply.versionAtLeast("garbage"));
  const writes = runtime.classifyOpenEffects(DEMO.replace("await next?.handle(request);", "await request.$context.save(); await next?.handle(request);"));
  check("runtime: a handler of an open-time request that saves is a write on open", () => writes.writesOnOpen && writes.evidence[0].request === "crt.HandleViewModelInitRequest" && writes.evidence[0].call === "save", () => writes);
  check("runtime: a page whose open-time handlers only pass the request on writes nothing on open", () => { const c = runtime.classifyOpenEffects(DEMO); return !c.writesOnOpen && !c.unknown; }, () => runtime.classifyOpenEffects(DEMO));
  check("runtime: a save in a handler of another request is not a write on open", () => !runtime.classifyOpenEffects(DEMO).writesOnOpen);
  const writing = DEMO.replace("await next?.handle(request);", "await request.$context.save(); await next?.handle(request);");
  check("runtime: a quoted `handler` key is read like a bare one", () => runtime.classifyOpenEffects(writing.replace(/\bhandler:/, '"handler":')).writesOnOpen);
  check("runtime: a handler that is not written in place may write on open, so the developer must say", () => runtime.classifyOpenEffects(DEMO.replace(/handler: async \(request, next\) => \{[\s\S]*?\n\t\t\t\t\}/, "handler: someHandler")).unknown, () => runtime.classifyOpenEffects(DEMO));
  check("runtime: a handler whose request is not a literal may write on open, so the developer must say", () => runtime.classifyOpenEffects(DEMO.replace('request: "usr.Go"', "request: someRequest")).unknown);
  check("runtime: a write on open needs the developer's authorization and a test record", () => {
    const c = { writesOnOpen: true, evidence: [{ request: "r", call: "save" }], unknown: false };
    return !runtime.openCheckAllowed(c, null).allowed && !runtime.openCheckAllowed(c, { authorized: true }).allowed && runtime.openCheckAllowed(c, { authorized: true, testRecordId: "rec-1" }).recordId === "rec-1";
  });
  check("runtime: a page whose open writes nothing still needs a designated test record, and with one needs no further authorization", () => {
    const c = { writesOnOpen: false, evidence: [], unknown: false };
    const without = runtime.openCheckAllowed(c, null);
    return !without.allowed && /designated test record/.test(without.reason) && !runtime.openCheckAllowed(c, { authorized: true }).allowed && runtime.openCheckAllowed(c, RECORD).recordId === "rec-1";
  });
  check("runtime: ready before and after with no new console error is ok, a new error or a page not ready is not",
    () => runtime.compareRuntime({ ready: true, consoleErrors: ["a"] }, { ready: true, consoleErrors: ["a"] }).ok
      && !runtime.compareRuntime({ ready: true, consoleErrors: [] }, { ready: true, consoleErrors: ["boom"] }).ok
      && !runtime.compareRuntime({ ready: true }, { ready: false }).ok && !runtime.compareRuntime(null, { ready: true }).ok);
}


// ---- what opening the page may do, and what the console says after the write ----

{
  const page = (handler) => `define("UsrMini_FormPage", /**SCHEMA_DEPS*/["@creatio-devkit/common", "UsrHelpers"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk, helpers)/**SCHEMA_ARGS*/ { return { handlers: /**SCHEMA_HANDLERS*/[${handler}]/**SCHEMA_HANDLERS*/ }; });`;
  const init = (inner) => page(`{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => { ${inner} } }`);
  check("runtime: a save through a computed member is a write on open", () => runtime.classifyOpenEffects(init('await request.$context["save"]();')).writesOnOpen);
  check("runtime: a member the call cannot be read from may write, so the developer must say", () => runtime.classifyOpenEffects(init("await request.$context[which]();")).unknown);
  check("runtime: a function run through call, apply or bind may write, so the developer must say",
    () => ["await request.$context.save.call(request.$context);", "await request.$context.save.apply(request.$context, []);", "const run = request.$context.save.bind(request.$context); await run();"]
      .every((code) => runtime.classifyOpenEffects(init(code)).unknown));
  check("runtime: a call through a module the page does not hold may write, so the developer must say", () => { const c = runtime.classifyOpenEffects(init("await helpers.sync(request);")); return !c.writesOnOpen && c.unknown; });
  check("runtime: a save sent through the handler chain is a write on open", () => { const c = runtime.classifyOpenEffects(init('await sdk.HandlerChainService.instance.process({ type: "crt.SaveRecordRequest", $context: request.$context });')); return c.writesOnOpen && c.evidence[0].call === "process(crt.SaveRecordRequest)"; });
  check("runtime: a delete sent through the handler chain is a write on open", () => runtime.classifyOpenEffects(init('await sdk.HandlerChainService.instance.process({ type: "crt.DeleteRecordRequest" });')).writesOnOpen);
  check("runtime: a request sent through the handler chain whose type cannot be read may write, so the developer must say", () => runtime.classifyOpenEffects(init("await sdk.HandlerChainService.instance.process(req);")).unknown);
  check("runtime: a read sent through the handler chain is not a write on open", () => { const c = runtime.classifyOpenEffects(init('await sdk.HandlerChainService.instance.process({ type: "crt.LoadDataRequest" });')); return !c.writesOnOpen && !c.unknown; });
  check("runtime: a business process started or continued on open is a write on open",
    () => ['executeProcessByName("UsrSync", {})', "completeExecuting(request.elementUId, {})"].every((call) => runtime.classifyOpenEffects(init(`await new sdk.ProcessEngineService().${call};`)).writesOnOpen));
  check("runtime: a write of several system settings or in a transaction is a write on open",
    () => ["await new sdk.SysSettingsService().updateMany([]);", ...["insert", "update", "delete"].map((m) => `const model = await sdk.Model.create("Contact"); model.${m}InTransaction(request.transaction, {});`), "await request.transaction.commit();"]
      .every((code) => runtime.classifyOpenEffects(init(code)).writesOnOpen));
  check("runtime: a platform request that is not known to only read may write, so the developer must say",
    () => ["crt.CompleteProcessElementRequest", "crt.ImportDataRequest", "crt.UploadFileRequest"].every((type) => runtime.classifyOpenEffects(init(`await sdk.HandlerChainService.instance.process({ type: "${type}" });`)).unknown));
  check("runtime: building a model with the SDK and loading its data is not a write on open, a create on anything else is", () => {
    const reads = runtime.classifyOpenEffects(init('const model = await sdk.Model.create("Contact"); await model.load({}); return next?.handle(request);'));
    return !reads.writesOnOpen && !reads.unknown && ["await request.Model.create({});", 'const model = await sdk.Model.create("Contact"); await model.create({});'].every((code) => runtime.classifyOpenEffects(init(code)).writesOnOpen);
  });
  check("runtime: an HTTP post, put or patch on open is a write on open", () => ["post", "put", "patch"].every((m) => runtime.classifyOpenEffects(init(`await new sdk.HttpClientService().${m}("/rest/x", {});`)).writesOnOpen));
  check("runtime: a call through the platform's own module is read as the platform", () => { const c = runtime.classifyOpenEffects(init("await sdk.log(request);")); return !c.writesOnOpen && !c.unknown; });
  check("runtime: a method of an object the factory holds outside the handler may write, so the developer must say",
    () => { const c = runtime.classifyOpenEffects(init("await api.syncOwner(request.$context); return next?.handle(request);")); return !c.writesOnOpen && c.unknown; });
  check("runtime: a request of the page's own sent through the handler chain may write, so the developer must say",
    () => runtime.classifyOpenEffects(init('await sdk.HandlerChainService.instance.process({ type: "usr.SyncOwnerRequest", $context: request.$context }); return next?.handle(request);')).unknown);
  check("runtime: a local bound to an outside object, an outside method passed as a callback, or `this` may write, so the developer must say",
    () => ["const a = api; await a.syncOwner(request.$context);", "[request.$context].forEach(api.syncOwner);", "await this.sync(request);"]
      .every((code) => runtime.classifyOpenEffects(init(code)).unknown));
  check("runtime: a name a nested function binds does not cover the same name outside it",
    () => runtime.classifyOpenEffects(init("const pick = (api) => api.id; pick(request); await api.syncOwner(request.$context);")).unknown);
  check("runtime: names the handler binds, the platform's module and built-ins that only read or build values are read as safe", () => {
    const c = runtime.classifyOpenEffects(init("const items = [1, 2]; items.forEach((x) => console.log(Math.max(x, 0))); const text = JSON.stringify({ items, at: Date.now() }); const service = new sdk.HttpClientService(); await service.get(`/rest/${text}`); return next?.handle(request);"));
    return !c.writesOnOpen && !c.unknown;
  }, () => runtime.classifyOpenEffects(init("")));
  const withHelper = `define("UsrMini_FormPage", /**SCHEMA_DEPS*/["@creatio-devkit/common"]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/(sdk)/**SCHEMA_ARGS*/ { const persist = async (ctx) => { await ctx.save(); }; return { handlers: /**SCHEMA_HANDLERS*/[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => { await persist(request.$context); return next?.handle(request); } }]/**SCHEMA_HANDLERS*/ }; });`;
  const withHelperObject = withHelper.replace("const persist = async (ctx) => { await ctx.save(); };", "const api = { syncOwner: async (ctx) => { await ctx.save(); } };").replace("await persist(request.$context);", "await api.syncOwner(request.$context);");
  check("runtime: a call to a write helper or helper object the section defines outside the handler may write, so the open needs authorization and a test record", () => [withHelper, withHelperObject].every((body) => {
    const c = runtime.classifyOpenEffects(body);
    return c.unknown && !runtime.openCheckAllowed(c, null).allowed && !runtime.openCheckAllowed(c, { authorized: true }).allowed && runtime.openCheckAllowed(c, { authorized: true, testRecordId: "rec-1" }).allowed;
  }), () => [withHelper, withHelperObject].map((body) => runtime.classifyOpenEffects(body)));
  check("runtime: a call through a destructured or aliased name may write, so the developer must say",
    () => runtime.classifyOpenEffects(init("const { save } = request.$context; await save();")).unknown && runtime.classifyOpenEffects(init("const persist = request.$context.save; await persist();")).unknown);
  check("runtime: a function the handler defines is read through, and a pure built-in cannot write", () => {
    const reads = runtime.classifyOpenEffects(init("const label = (v) => String(v); function count(x) { return Number(x); } label(count(1)); return next?.handle(request);"));
    const writes = runtime.classifyOpenEffects(init("const persist = async () => { await request.$context.save(); }; await persist();"));
    return !reads.unknown && !reads.writesOnOpen && writes.writesOnOpen && !writes.unknown;
  });
  check("runtime: a save in a handler of an attribute change is a write on open, because the first data load changes attributes",
    () => runtime.classifyOpenEffects(page('{ request: "crt.HandleViewModelAttributeChangeRequest", handler: async (request, next) => { await request.$context.save(); } }')).writesOnOpen);
  const noise = { kind: "console", text: "favicon 404", url: "/favicon.ico", count: 1 };
  check("runtime: console errors are compared by what they say, so a new exception is not hidden behind a known object error",
    () => runtime.compareRuntime({ ready: true, consoleErrors: [noise] }, { ready: true, consoleErrors: [{ ...noise, count: 3 }] }).ok
      && /TypeError/.test(runtime.compareRuntime({ ready: true, consoleErrors: [noise] }, { ready: true, consoleErrors: [noise, { kind: "exception", text: "TypeError: x", url: "/a.js" }] }).reason));
  check("validate: an answer with no verdict holds the body back like an error", () => apply.validationErrors({ error: "transport failed" }).length === 1 && apply.validationErrors({ valid: true, validation: { errors: [] } }).length === 0 && apply.validationErrors({ valid: false }).length === 1);
}
// ---- approval ----

{
  const run = makeRun();
  check("approve: a mechanical proposal with a diff is approved, with the diff hash, the pin and who approved it",
    () => run.approved.ok && run.ids.length >= 1 && runfolder.readJson(path.join(run.dir, "approvals.json")).approvals.every((a) => a.pin.checksum === "sum-0" && a.diffHash && a.by === "dev"), () => run.approved);
  check("approve: proposals.md shows the new status, so the two files never differ", () => /status approved/.test(fs.readFileSync(path.join(run.dir, "proposals.md"), "utf8")));
  check("approve: the approved document matches the contract", () => contracts.validateDocument("approvals", runfolder.readJson(path.join(run.dir, "approvals.json"))).ok);
  check("approve: an approved proposal cannot be approved again", () => !apply.approve(run.dir, run.ids).ok);
  const offline = makeRun({ live: false });
  check("approve: an offline run approves nothing", () => offline.approved === null && !apply.approve(offline.dir, offline.ids.length ? offline.ids : ["x"]).ok);
  const guidedNoDiff = makeRun({ approveAll: false });
  const g = runfolder.readJson(path.join(guidedNoDiff.dir, "proposals.json")).proposals.find((p) => p.rule === "handler-without-next");
  const refused = apply.approve(guidedNoDiff.dir, [g.id]);
  check("approve: a guided proposal that has no diff yet is refused until it is materialized", () => !refused.ok && refused.failures.some((f) => /materialize/.test(f)), () => refused);
  const structural = runfolder.readJson(path.join(guidedNoDiff.dir, "proposals.json")).proposals.find((p) => p.tier === "structural");
  check("approve: a structural proposal is refused", () => !apply.approve(guidedNoDiff.dir, [structural.id]).ok);
}

// ---- the happy path ----

{
  const run = makeRun();
  const stand = makeStand();
  const r = await apply1(run, stand);
  const candidate = transforms.applyEdits(DEMO, runfolder.readJson(path.join(run.dir, "proposals.json")).proposals.flatMap((p) => p.status === "applied" ? p.edits : []));
  check("apply: approved mechanical proposals are written and the change set is applied", () => r.ok && r.status === "applied" && stand.state.body === candidate && stand.state.writes === 1, () => r);
  check("apply: the page on the stand is the candidate, which is the original with only the approved edits", () => stand.state.body !== DEMO && !stand.state.body.includes("D12"));
  check("apply: the proposals are recorded as applied", () => Object.values(statusesOf(run.dir)).filter((s) => s === "applied").length === run.ids.length, () => statusesOf(run.dir));
  const change = runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json"));
  check("apply: the steps are recorded in order, each ok", () => change.steps.map((s) => s.step).join() === "prepare,dry-run,write,readback,verify" && change.steps.every((s) => s.ok), () => change.steps);
  check("apply: the change set keeps the candidate, the read-back and the hashes", () => fs.existsSync(path.join(run.dir, "changesets", "cs-1", "candidate.body.js")) && fs.readFileSync(path.join(run.dir, "changesets", "cs-1", "readback.body.js"), "utf8") === candidate && change.candidateHash === contracts.sha256(candidate) && change.originalHash === contracts.sha256(DEMO));
  check("apply: every write goes to the editable schema's UId, pinned to the checksum of the snapshot, replacing the body",
    () => stand.state.calls.length === 2 && stand.state.calls.every((c) => c["require-checksum"] === true && c.checksum === "sum-0" && c["target-schema-uid"] === SCHEMA_UID && c.mode === "replace" && c.validate === true) && stand.state.calls[0]["dry-run"] === true && stand.state.calls[1]["dry-run"] === false, () => stand.state.calls);
  check("apply: both runtime checks open the designated test record", () => JSON.stringify(stand.state.records) === JSON.stringify([["baseline", "rec-1"], ["after", "rec-1"]]), () => stand.state.records);
  check("apply: the worklog names each step", () => /prepare: ok/.test(fs.readFileSync(path.join(run.dir, "worklog.md"), "utf8")) && /verify: ok/.test(fs.readFileSync(path.join(run.dir, "worklog.md"), "utf8")));
  check("apply: proposals.md shows the applied status", () => /status applied\b/.test(fs.readFileSync(path.join(run.dir, "proposals.md"), "utf8")));
  check("apply: the proposals file still matches the contract", () => contracts.validateDocument("proposals", runfolder.readJson(path.join(run.dir, "proposals.json"))).ok);
}

// ---- a guided proposal ----

{
  const run = makeRun({ guided: true });
  const stand = makeStand();
  const r = await apply1(run, stand);
  const guidedId = runfolder.readJson(path.join(run.dir, "proposals.json")).proposals.find((p) => p.rule === "handler-without-next").id;
  check("guided apply: a change set with a guided proposal is applied with its check pending", () => r.ok && r.status === "applied-check-pending" && statusesOf(run.dir)[guidedId] === "applied-check-pending", () => [r, statusesOf(run.dir)]);
  check("guided apply: each approved proposal is its own change set, written and checked in turn, the second pinned to the first's checkpoint",
    () => r.changeSets.length === 2 && r.changeSets.every((c) => c.proposalIds.length === 1) && stand.state.writes === 2
      && stand.state.calls.map((c) => `${c["dry-run"]}:${c.checksum}`).join() === "true:sum-0,false:sum-0,true:sum-1,false:sum-1" && JSON.stringify(stand.state.records.map((x) => x[0])) === JSON.stringify(["baseline", "after", "after"]), () => [r, stand.state.calls]);
  check("guided apply: the guided diff is on the stand", () => stand.state.body.includes("return next?.handle(request);\n\t\t\t\t}\n\t\t\t}\n\t\t]"));
  check("guided apply: confirming the check turns the status to applied, and only for a proposal that waits", () => apply.confirmChecks(run.dir, [guidedId]).ok && statusesOf(run.dir)[guidedId] === "applied" && !apply.confirmChecks(run.dir, [guidedId]).ok);
  const owning = runfolder.changeSetsOf(run.dir).map((c) => c.change).find((c) => c.proposalIds.includes(guidedId));
  check("guided apply: confirming the check also turns the change set that holds the proposal to applied, with the step recorded",
    () => owning?.proposalIds.join() === guidedId && owning.status === "applied" && owning.steps.at(-1).step === "confirm-check" && owning.steps.filter((s) => s.step === "confirm-check").length === 1, () => owning);
}

// ---- a proposal past `proposed` takes no new diff ----

{
  const run = makeRun({ guided: true });
  const file = path.join(run.dir, "proposals.json");
  const before = fs.readFileSync(file, "utf8");
  const guided = runfolder.readJson(file).proposals.find((p) => p.rule === "handler-without-next");
  const own = [{ start: DEMO.indexOf("await request.$context.save();"), end: DEMO.indexOf("await request.$context.save();") + "await request.$context.save();".length, text: "await request.$context.save();\n\t\t\t\t\t\tawait next?.handle(request);" }];
  const again = proposalsMod.materialize(run.analysis, guided, own);
  check("materialize: an approved proposal takes no new diff, so its approval still matches it", () => guided.status === "approved" && !again.ok && again.problems.some((p) => /status is approved, not proposed/.test(p)), () => again);
  const materializeCli = (id) => spawnSync(process.execPath, [path.join(ENGINE, "optimize.mjs"), "materialize", "--proposal", id, "--run", run.dir], { encoding: "utf8" });
  const refused = materializeCli(guided.id);
  check("materialize: the command refuses an approved proposal with exit 2 and leaves proposals.json as it was", () => refused.status === 2 && /not proposed/.test(refused.stdout) && fs.readFileSync(file, "utf8") === before, () => refused);
  const r = await apply1(run, makeStand());
  check("materialize: the proposal it refused is applied with the diff that was approved", () => r.ok && r.status === "applied-check-pending" && statusesOf(run.dir)[guided.id] === "applied-check-pending", () => r);
  const appliedDoc = fs.readFileSync(file, "utf8");
  const applied = JSON.parse(appliedDoc).proposals.find((p) => p.id === guided.id);
  const late = materializeCli(guided.id);
  check("materialize: an applied proposal takes no new diff, so the applied change sets still rebuild the page",
    () => !proposalsMod.materialize(run.analysis, applied, own).ok && late.status === 2 && fs.readFileSync(file, "utf8") === appliedDoc && apply.currentCheckpoint(run.dir).changeId === "cs-2", () => late);
}

// ---- refused before any write ----

const refusedCase = async (name, { runOptions, standOptions, options = OPTIONS, expect }) => {
  const run = makeRun(runOptions);
  const stand = makeStand(standOptions);
  const r = await apply1(run, stand, options);
  check(name, () => !r.ok && r.status === "refused" && stand.state.calls.length === 0 && stand.state.writes === 0 && expect(r), () => r);
};

await refusedCase("refused: the developer has not declared the target exclusive", { options: {}, expect: (r) => r.failures.some((f) => /exclusive/.test(f)) });
await refusedCase("refused: a clio that cannot refuse an unpinned write", { standOptions: { clioVersion: version(8, 1, 0, 160) }, expect: (r) => r.failures.some((f) => /8\.1\.0\.165/.test(f)) });
await refusedCase("refused: validation errors in the unchanged body", { standOptions: { hooks: { validate: (b) => (b === DEMO ? { valid: false, validation: { errors: ["marker lost"] } } : { valid: true, validation: { errors: [] } }) } }, expect: (r) => r.failures.some((f) => /marker lost/.test(f)) });
await refusedCase("refused: a page that is not a form page is analysis-only", { runOptions: { body: DEMO.replaceAll("UsrDemo_FormPage", "UsrDemo_ListPage"), schemaName: "UsrDemo_ListPage" }, expect: (r) => r.failures.some((f) => /list page/.test(f)) });
await refusedCase("refused: a page whose open-time handler writes, without the developer's authorization and a test record",
  { runOptions: { body: DEMO.replace("await next?.handle(request);", "await request.$context.save(); await next?.handle(request);") }, standOptions: { body: DEMO.replace("await next?.handle(request);", "await request.$context.save(); await next?.handle(request);") }, expect: (r) => r.failures.some((f) => /authorize/.test(f)) });
await refusedCase("refused: a page whose open writes nothing is not opened without a designated test record", { options: { exclusive: true }, expect: (r) => r.failures.some((f) => /designated test record/.test(f)) });
await refusedCase("refused: no healthy runtime baseline", { standOptions: { hooks: { runtime: () => ({ ready: false, consoleErrors: [] }) } }, expect: (r) => r.failures.some((f) => /baseline/.test(f)) });
await refusedCase("refused: a page with a chart widget", { runOptions: { body: DEMO.replace("viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[]", 'viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[{ "operation": "insert", "name": "C", "values": { "type": "crt.ChartWidget" } }]') },
  standOptions: { body: DEMO.replace("viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[]", 'viewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[{ "operation": "insert", "name": "C", "values": { "type": "crt.ChartWidget" } }]') }, expect: (r) => r.failures.some((f) => /ChartWidget/.test(f)) });
await refusedCase("refused: a page whose editable layer is not in the target package (a replacing schema) is analysis-only",
  { runOptions: { editableExists: false }, expect: (r) => r.failures.some((f) => /no editable layer/.test(f)) });
{
  const run = makeRun({ editableExists: false });
  const page = run.analysis.doc.artifacts.find((a) => a.kind === "page");
  check("analysis-only: a page with no editable layer in the target package is analysed live but marked not editable",
    () => run.analysis.doc.mode === "live" && page?.editable === false, () => [run.analysis.doc.mode, page]);
}
await refusedCase("refused: the package of the editable layer is locked", { standOptions: { hooks: { readBody: (s) => { s.locked = true; return s.body; } } }, expect: (r) => r.failures.some((f) => /locked/.test(f)) });
await refusedCase("refused: the editable layer changed on the stand since the snapshot (checksum)", { standOptions: { hooks: { readBody: (s) => { s.checksum = "sum-other"; return s.body; } } }, expect: (r) => r.failures.some((f) => /checksum/.test(f)) });
await refusedCase("refused: the editable body changed on the stand under the same checksum", { standOptions: { body: DEMO.replace("D12", "D99") }, expect: (r) => r.failures.some((f) => /body changed/.test(f)) });
{
  const run = makeRun({ approveAll: false });
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("refused: nothing approved, nothing is written", () => !r.ok && r.status === "refused" && r.failures.some((f) => /no proposal is approved/.test(f)) && stand.state.calls.length === 0);
}
{
  const run = makeRun();
  const file = path.join(run.dir, "proposals.json");
  const doc = runfolder.readJson(file);
  const p = doc.proposals.find((x) => x.status === "approved");
  p.edits = [{ ...p.edits[0], text: "// tampered" }];
  runfolder.writeJson(file, doc);
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("refused: a diff changed after it was approved is not written (stored, approved and recomputed hashes must agree)", () => !r.ok && r.status === "refused" && r.failures.some((f) => /diff hash/.test(f)) && stand.state.calls.length === 0, () => r);
}
{
  const run = makeRun();
  const approvalsFile = path.join(run.dir, "approvals.json");
  const doc = runfolder.readJson(approvalsFile);
  doc.approvals[0].diffHash = "0000000000000000";
  runfolder.writeJson(approvalsFile, doc);
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("refused: an approval for another diff than the proposal holds is not written", () => !r.ok && r.status === "refused" && stand.state.calls.length === 0);
}
{
  const run = makeRun();
  fs.writeFileSync(path.join(run.dir, "original", "body.js"), `${DEMO}\n// edited by hand`);
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("refused: an original/ copy that is not the body the findings were made from is not written", () => !r.ok && r.failures.some((f) => /original\/body\.js|snapshot/.test(f)) && stand.state.calls.length === 0, () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { validate: (b) => (b === DEMO ? { valid: true, validation: { errors: [] } } : { valid: false, validation: { errors: ["syntax error"] } }) } });
  const r = await apply1(run, stand);
  check("candidate: a candidate that validate-page refuses is never sent to update-page", () => !r.ok && r.status === "candidate-invalid" && stand.state.calls.length === 0, () => r);
}

// ---- stops and rollbacks ----

{
  const run = makeRun();
  const stand = makeStand({ hooks: { beforeUpdate: (args, s) => { if (args["dry-run"]) s.checksum = "sum-moved"; } } });
  const r = await apply1(run, stand);
  check("dry run: a conflict in the dry run stops with nothing written", () => !r.ok && r.status === "dry-run-failed" && stand.state.writes === 0 && stand.state.calls.length === 1 && /conflict/.test(r.failures[0]), () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { beforeUpdate: (args, s) => { if (args["dry-run"] === false) s.checksum = "sum-someone-else"; } } });
  const r = await apply1(run, stand);
  check("write: a change by another author between the dry run and the write is a conflict, never an overwrite", () => !r.ok && r.status === "write-failed" && stand.state.writes === 0 && stand.state.body === DEMO, () => r);
  check("write: the change set records the refused write and its proposals stay approved", () => runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).status === "write-refused" && Object.values(statusesOf(run.dir)).includes("approved"));
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { afterWrite: (s) => { s.body = `${s.body}\n// changed after the write`; } } });
  const r = await apply1(run, stand);
  check("read-back: a page that is not the candidate byte for byte is a recorded stop and nothing is rolled back", () => !r.ok && r.status === "readback-failed" && stand.state.writes === 1 && stand.state.calls.length === 2 && stand.state.body.endsWith("// changed after the write"), () => r);
  check("read-back: the stop is recorded with both hashes", () => /not the candidate/.test(runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).failures[0]));
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { runtime: (p) => ({ ready: true, consoleErrors: p === "after" ? ["known noise", "TypeError: x is undefined"] : ["known noise"] }) } });
  const r = await apply1(run, stand);
  check("rollback: a console error the page did not have before the write rolls the change set back to the original", () => !r.ok && r.status === "rolled-back" && stand.state.body === DEMO && stand.state.writes === 2, () => r);
  const rollbackCall = stand.state.calls.at(-1);
  check("rollback: the rollback is pinned to the checksum the write produced and replaces with the original body", () => rollbackCall.checksum === "sum-1" && rollbackCall["require-checksum"] === true && rollbackCall["dry-run"] === false && fs.readFileSync(rollbackCall["body-file"], "utf8") === DEMO, () => rollbackCall);
  check("rollback: the proposals are recorded as failed and the change set as rolled back", () => Object.values(statusesOf(run.dir)).every((s) => s === "failed" || s === "proposed" || s === "approved") && Object.values(statusesOf(run.dir)).includes("failed") && runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).status === "rolled-back");
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { validate: (b, s) => (s.writes >= 1 ? { valid: false, validation: { errors: ["content check failed"] } } : { valid: true, validation: { errors: [] } }) } });
  const r = await apply1(run, stand);
  check("rollback: a validate-page error on the page read back after the write rolls the change set back", () => !r.ok && r.status === "rolled-back" && stand.state.body === DEMO && /content check failed/.test(r.failures[0]), () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { runtime: (p, s) => {
    if (p === "after") s.checksum = "sum-edited-by-someone";
    return { ready: p === "baseline", consoleErrors: [] };
  } } });
  const r = await apply1(run, stand);
  check("rollback: a rollback after another author edited the page is refused by its checksum pin and their change stays", () => !r.ok && r.status === "rollback-failed" && stand.state.body !== DEMO && stand.state.writes === 1, () => r);
}

{
  const run = makeRun();
  const stand = makeStand({ hooks: { afterWrite: (st) => { st.body = `${st.body}\n// changed after the write`; } } });
  await apply1(run, stand);
  const again = await apply1(run, makeStand());
  check("refused: a second change set is not prepared while the first left the page unsettled", () => !again.ok && again.status === "refused" && again.failures.some((f) => /not settled/.test(f)), () => again);
}

// ---- one proposal per change set: a failed check rolls back only its own proposal ----

{
  const run = makeRun({ guided: true });
  let afters = 0;
  const stand = makeStand({ hooks: { runtime: (p) => { if (p === "after") { afters += 1; } return { ready: true, consoleErrors: p === "after" && afters === 2 ? ["TypeError: x is undefined"] : [] }; } } });
  const r = await apply1(run, stand);
  const statuses = statusesOf(run.dir);
  const [firstId, secondId] = r.changeSets.map((c) => c.proposalIds[0]);
  const first = fs.readFileSync(path.join(run.dir, "changesets", "cs-1", "candidate.body.js"), "utf8");
  const rollbackCall = stand.state.calls.at(-1);
  check("isolation: a failed check of the second proposal rolls back only that proposal; the first stays applied on the stand",
    () => !r.ok && r.status === "rolled-back" && stand.state.body === first && statuses[firstId] === "applied-check-pending" && statuses[secondId] === "failed" && r.changeSets.map((c) => c.status).join() === "applied-check-pending,rolled-back", () => [r.changeSets, statuses]);
  check("isolation: the rollback restores the page as the first change set left it, pinned to the second write's checksum",
    () => rollbackCall.checksum === "sum-2" && fs.readFileSync(rollbackCall["body-file"], "utf8") === first, () => rollbackCall);
}
{
  const run = makeRun({ guided: true });
  let afters = 0;
  const stand = makeStand({ hooks: { runtime: (p) => { if (p === "after") { afters += 1; } return { ready: true, consoleErrors: p === "after" && afters === 1 ? ["TypeError: x is undefined"] : [] }; } } });
  const r = await apply1(run, stand);
  const second = runfolder.readJson(path.join(run.dir, "changesets", "cs-2", "change.json"));
  check("isolation: after a clean rollback of the first proposal the next one is still applied, pinned to the checksum the rollback left",
    () => !r.ok && r.status === "rolled-back" && r.changeSets.map((c) => c.status).join() === "rolled-back,applied" && second.pin.checksum === "sum-2" && stand.state.writes === 3, () => [r, second.pin]);
  check("isolation: the second change set is built on the snapshot again, without the rolled-back proposal",
    () => fs.readFileSync(path.join(run.dir, "changesets", "cs-2", "base.body.js"), "utf8") === DEMO && stand.state.body === fs.readFileSync(path.join(run.dir, "changesets", "cs-2", "candidate.body.js"), "utf8"));
}
{
  const run = makeRun({ guided: true });
  const stand = makeStand({ hooks: { beforeUpdate: (args, s) => { if (args["dry-run"] && args.checksum === "sum-1") s.checksum = "sum-moved"; } } });
  const r = await apply1(run, stand);
  check("isolation: a stop in the second change set ends the run and leaves the first applied", () => !r.ok && r.status === "dry-run-failed" && r.changeSets.map((c) => c.status).join() === "applied-check-pending,dry-run-failed" && stand.state.writes === 1, () => r);
}

// ---- the stepwise functions a resumed run uses ----

{
  const run = makeRun();
  const stand = makeStand();
  const facts = { exclusive: true, clioVersion: version(8, 1, 0, 170), current: stand.adapter.readPage({}), currentLayers: PARENT_NOW, baselineValidation: { valid: true, validation: { errors: [] } }, runtimeBaseline: { ready: true, consoleErrors: [] }, runtimeAuthorization: RECORD };
  const prep = apply.prepare(run.dir, { facts, at: "t" });
  check("steps: prepare returns the update-page arguments of the dry run and writes nothing", () => prep.ok && prep.next.args["dry-run"] === true && prep.next.args.checksum === "sum-0" && prep.next.args["require-checksum"] === true && stand.state.writes === 0, () => prep);
  check("steps: a step out of order is refused", () => { try { apply.recordWrite(run.dir, prep.change.id, { success: true }); return false; } catch (e) { return /dry-run-ok/.test(e.message); } });
  const dry = apply.recordDryRun(run.dir, prep.change.id, { success: true, dryRun: true });
  check("steps: after the dry run the next action is the real write, with the same pin", () => dry.ok && dry.next.args["dry-run"] === false && dry.next.args.checksum === "sum-0");
  const wrote = apply.recordWrite(run.dir, prep.change.id, { success: true, newChecksum: "sum-1", savedSchemaUId: SCHEMA_UID });
  check("steps: the write records the checkpoint the rollback is pinned to", () => wrote.ok && wrote.change.checkpoint.checksum === "sum-1" && wrote.change.status === "written");
  const reread = apply.recordReadback(run.dir, prep.change.id, { body: "not the candidate", checksum: "sum-1" });
  check("steps: a read-back that differs is a stop with no rollback offered", () => !reread.ok && reread.change.status === "readback-failed");
  check("steps: after a stop no later step is accepted", () => { try { apply.recordVerification(run.dir, prep.change.id, { validate: { valid: true }, runtimeAfter: { ready: true } }); return false; } catch (e) { return /readback-ok/.test(e.message); } });
}

// ---- an interrupted prepare ----

{
  const run = makeRun();
  const stand = makeStand();
  const facts = { exclusive: true, clioVersion: version(8, 1, 0, 170), current: stand.adapter.readPage({}), currentLayers: PARENT_NOW, baselineValidation: { valid: true, validation: { errors: [] } }, runtimeBaseline: { ready: true, consoleErrors: [] }, runtimeAuthorization: RECORD };
  const write = fs.writeFileSync;
  fs.writeFileSync = (file, ...rest) => {
    if (String(file).endsWith("candidate.body.js")) {
      throw new Error("the disk is full");
    }
    return write(file, ...rest);
  };
  let stopped = null;
  try { apply.prepare(run.dir, { facts, at: "t" }); } catch (e) { stopped = e; } finally { fs.writeFileSync = write; }
  check("prepare: a prepare stopped half-way leaves no change set, so the run can still be read and resumed",
    () => stopped !== null && runfolder.changeSetsOf(run.dir).length === 0 && apply.currentCheckpoint(run.dir).checksum === "sum-0");
  const again = apply.prepare(run.dir, { facts, at: "t2" });
  check("prepare: the prepare after a stopped one makes the change set whole under the same id",
    () => again.ok && again.change.id === "cs-1" && runfolder.changeSetsOf(run.dir).map((c) => c.id).join() === "cs-1" && fs.existsSync(path.join(run.dir, "changesets", "cs-1", "candidate.body.js")), () => again);
}

// ---- the command ----

{
  const run = makeRun({ approveAll: false });
  const optimize = (...args) => {
    const r = spawnSync(process.execPath, [path.join(ENGINE, "optimize.mjs"), ...args, "--run", run.dir], { encoding: "utf8" });
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { /* not JSON */ }
    return { status: r.status, out, stderr: r.stderr };
  };
  const save = (name, value) => { const f = path.join(tmp, `${run.dir.split(path.sep).pop()}-${name}`); fs.writeFileSync(f, typeof value === "string" ? value : JSON.stringify(value)); return f; };
  const proposals = runfolder.readJson(path.join(run.dir, "proposals.json")).proposals;
  const mech = proposals.find((p) => p.tier === "mechanical" && p.edits);
  const guided = proposals.find((p) => p.rule === "handler-without-next");
  const effects = optimize("open-effects", "--facts", save("layers-now", { currentLayers: PARENT_NOW }));
  check("command: open-effects says a page whose open-time handlers write nothing needs no authorization, but still a designated test record", () => effects.status === 0 && effects.out.needsAuthorization === false && effects.out.needsTestRecord === true && /writes nothing/.test(effects.out.note) && /designated test record/.test(effects.out.note), () => effects);
  const unverified = optimize("open-effects");
  check("command: open-effects without the parent layers read again cannot say the open writes nothing", () => unverified.status === 0 && unverified.out.needsAuthorization === true && unverified.out.reasons.some((r) => /read again/.test(r)), () => unverified);
  const gateFacts = { exclusive: true, clioVersion: version(8, 1, 0, 170), current: makeStand().adapter.readPage({}), currentLayers: PARENT_NOW, baselineValidation: { valid: true, validation: { errors: [] } } };
  const noRecord = optimize("open-gate", "--facts", save("gate-facts-no-record", gateFacts));
  check("command: open-gate refuses a page whose open writes nothing until the developer names a designated test record", () => noRecord.status === 2 && !noRecord.out.ok && noRecord.out.failures.some((f) => /designated test record/.test(f)), () => noRecord);
  const gate = optimize("open-gate", "--facts", save("gate-facts", { ...gateFacts, runtimeAuthorization: RECORD }));
  check("command: open-gate lets the page be opened when every gate before the baseline holds, and names the test record", () => gate.status === 0 && gate.out.ok && gate.out.recordId === "rec-1", () => gate);
  const early = optimize("approve", "--proposal", guided.id);
  check("command: approving a guided proposal before it is materialized is refused with exit 2", () => early.status === 2 && early.out.failures.some((f) => /materialize/.test(f)), () => early);
  const several = optimize("materialize", "--proposal", guided.id, "--proposal", mech.id);
  check("command: materialize given more than one --proposal exits 1 and changes nothing", () => several.status === 1 && /one --proposal/.test(several.stderr)
    && runfolder.readJson(path.join(run.dir, "proposals.json")).proposals.find((p) => p.id === guided.id).edits === guided.edits, () => several);
  const made = optimize("materialize", "--proposal", guided.id);
  check("command: materialize makes the suggested diff the proposal's own and prints it with its hash", () => made.status === 0 && made.out.ok && /^\+\t+return next\?\.handle\(request\);$/m.test(made.out.diff) && /^[0-9a-f]{16}$/.test(made.out.diffHash), () => made);
  check("command: materialize rewrites proposals.md with the diff", () => fs.readFileSync(path.join(run.dir, "proposals.md"), "utf8").includes("Diff:"));
  const approved = optimize("approve", "--proposal", mech.id, "--proposal", guided.id, "--by", "dev");
  check("command: approve records both proposals", () => approved.status === 0 && approved.out.ok, () => approved);
  const stand = makeStand();
  const facts = { exclusive: true, clioVersion: version(8, 1, 0, 170), current: stand.adapter.readPage({}), currentLayers: PARENT_NOW, baselineValidation: { valid: true, validation: { errors: [] } }, runtimeBaseline: { ready: true, consoleErrors: ["known noise"] }, runtimeAuthorization: RECORD };
  const refused = optimize("prepare", "--facts", save("facts-bad", { ...facts, exclusive: false }));
  check("command: prepare refuses with exit 2 and the reasons when a gate fails, and writes no change set", () => refused.status === 2 && refused.out.failures.some((f) => /exclusive/.test(f)) && !fs.existsSync(path.join(run.dir, "changesets")), () => refused);
  const both = optimize("prepare", "--facts", save("facts-both", facts), "--proposal", mech.id, "--proposal", guided.id);
  check("command: prepare given more than one --proposal exits 1: a change set holds one proposal", () => both.status === 1 && /one --proposal/.test(both.stderr), () => both);
  // One change set per approved proposal: each is dry-run, written, read back and checked before the next is prepared.
  const oneChangeSet = (proposalId, factsFile, sum) => {
    const prep = optimize("prepare", "--facts", factsFile, "--proposal", proposalId);
    const id = prep.out?.change?.id;
    const dry = optimize("record-dry-run", "--changeset", id, "--response", save(`dry-${id}`, { success: true, dryRun: true }));
    const wrote = optimize("record-write", "--changeset", id, "--response", save(`write-${id}`, { success: true, newChecksum: sum, savedSchemaUId: SCHEMA_UID }));
    const candidateFile = path.join(run.dir, "changesets", id, "candidate.body.js");
    const readback = optimize("record-readback", "--changeset", id, "--body-file", candidateFile, "--checksum", sum);
    const verified = optimize("record-verification", "--changeset", id, "--validate", save(`validate-${id}`, { valid: true, validation: { errors: [] } }), "--runtime", save(`runtime-${id}`, { ready: true, consoleErrors: ["known noise"] }));
    return { prep, id, dry, wrote, readback, verified, candidate: fs.readFileSync(candidateFile, "utf8") };
  };
  const first = oneChangeSet(mech.id, save("facts", facts), "sum-1");
  check("command: prepare names the dry run of one proposal, pinned to the snapshot", () => first.prep.status === 0 && first.prep.out.next.action === "update-page" && first.prep.out.next.args["dry-run"] === true && first.prep.out.next.args["require-checksum"] === true && first.prep.out.next.args.checksum === "sum-0" && first.prep.out.change.proposalIds.join() === mech.id, () => first.prep);
  const wrongOrder = optimize("record-write", "--changeset", first.id, "--response", save("w0", { success: true }));
  check("command: a step out of order exits 1 and says which status it needs", () => wrongOrder.status === 1 && /applied/.test(wrongOrder.stderr), () => wrongOrder);
  check("command: the first change set is dry-run, written, read back and applied on its own", () => [first.dry, first.wrote, first.readback, first.verified].every((x) => x.status === 0) && first.wrote.out.change.checkpoint.checksum === "sum-1" && first.verified.out.change.status === "applied", () => first);
  const stale = optimize("prepare", "--facts", save("facts-stale", facts), "--proposal", guided.id);
  check("command: the next change set is refused on facts that still show the snapshot: it is pinned to the page the first one left", () => stale.status === 2 && stale.out.failures.some((f) => /since change set cs-1/.test(f)), () => stale);
  const checkpoint = optimize("checkpoint");
  check("command: checkpoint names the checksum and body the next change set is pinned to", () => checkpoint.status === 0 && checkpoint.out.checksum === "sum-1" && checkpoint.out.changeId === "cs-1" && checkpoint.out.bodyHash === contracts.sha256(first.candidate), () => checkpoint);
  const second = oneChangeSet(guided.id, save("facts-2", { ...facts, current: { exists: true, schemaUid: SCHEMA_UID, checksum: "sum-1", body: first.candidate, packageLocked: false },
    currentLayers: [...PARENT_NOW, { schemaUid: SCHEMA_UID, sourceHash: contracts.sha256(first.candidate) }] }), "sum-2");
  check("command: the hierarchy read again after the first change set, whose own layer is the page as it is now, needs no authorization for the second", () => second.prep.status === 0 && second.prep.out.ok, () => second.prep);
  check("command: the second change set holds the guided proposal, is pinned to the checkpoint of the first, and waits for its check", () => second.prep.out.next.args.checksum === "sum-1" && second.prep.out.change.proposalIds.join() === guided.id && second.verified.out.change.status === "applied-check-pending"
    && fs.readFileSync(path.join(run.dir, "changesets", second.id, "base.body.js"), "utf8") === first.candidate, () => second);
  const status = optimize("status");
  check("command: status lists each proposal's status and the change sets", () => status.out.changeSets.map((c) => c.status).join() === "applied,applied-check-pending" && status.out.proposals.some((p) => p.id === guided.id && p.status === "applied-check-pending"), () => status);
  const confirmed = optimize("confirm-check", "--proposal", guided.id);
  const settled = optimize("status");
  check("command: after confirm-check the change set of the guided proposal is applied too", () => confirmed.status === 0 && settled.out.changeSets.map((c) => c.status).join() === "applied,applied" && settled.out.proposals.find((p) => p.id === guided.id).status === "applied", () => settled.out);
  const rep = optimize("report");
  const report = fs.readFileSync(path.join(run.dir, "report.md"), "utf8");
  check("command: confirming the check and the report", () => confirmed.status === 0 && rep.status === 0 && report.includes("## Changed (2)") && report.includes("```diff") && report.includes("## Left for the developer"), () => report.slice(0, 500));
  check("command: an unknown command and a missing --run exit 1", () => spawnSync(process.execPath, [path.join(ENGINE, "optimize.mjs"), "nope", "--run", run.dir], { encoding: "utf8" }).status === 1 && spawnSync(process.execPath, [path.join(ENGINE, "optimize.mjs"), "status"], { encoding: "utf8" }).status === 1);
}

// ---- the guards of the write path ----

{
  const run = makeRun();
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("write: every update-page call names the environment the page was read from", () => r.ok && stand.state.calls.length >= 2 && stand.state.calls.every((c) => c["environment-name"] === "dev"), () => stand.state.calls);
}
{
  const run = makeRun();
  const findings = runfolder.readJson(path.join(run.dir, "findings.json"));
  findings.page.environment = null;
  runfolder.writeJson(path.join(run.dir, "findings.json"), findings);
  const r = await apply1(run, makeStand());
  check("refused: a run that does not name its environment is not written", () => !r.ok && r.status === "refused" && r.failures.some((f) => /environment/.test(f)), () => r);
}
{
  const run = makeRun();
  const r = await apply1(run, makeStand({ hooks: { validate: () => ({ error: "transport failed" }) } }));
  check("refused: a validate-page answer without a verdict does not pass the baseline gate", () => !r.ok && r.status === "refused" && r.failures.some((f) => /verdict/.test(f)), () => r);
}
{
  const withChart = DEMO.replace("/**SCHEMA_VIEW_CONFIG_DIFF*/[", String.raw`/**SCHEMA_VIEW_CONFIG_DIFF*/[{ "operation": "insert", "name": "W", "values": { "type": "crt.\u0043hartWidget" } },`);
  const run = makeRun({ body: withChart });
  const r = await apply1(run, makeStand({ body: withChart }));
  check("refused: a chart widget written with an escape is still a chart widget", () => !r.ok && r.status === "refused" && r.failures.some((f) => /ChartWidget/.test(f)), () => r);
}
{
  const run = makeRun();
  const approvals = runfolder.readJson(path.join(run.dir, "approvals.json"));
  approvals.approvals[0].pin.sourceHash = "another-body";
  runfolder.writeJson(path.join(run.dir, "approvals.json"), approvals);
  const r = await apply1(run, makeStand());
  check("refused: an approval made for another snapshot of the page is not honoured", () => !r.ok && r.status === "refused" && r.failures.some((f) => /another snapshot/.test(f)), () => r);
}
{
  const run = makeRun();
  const proposals = runfolder.readJson(path.join(run.dir, "proposals.json"));
  const first = proposals.proposals.find((p) => p.status === "approved");
  const at = DEMO.indexOf("await next?.handle(request);");
  first.edits = [{ start: at, end: at, text: "await request.$context.save(); ", artifact: first.edits[0].artifact }];
  first.diffHash = contracts.diffHashOf(first.edits);
  runfolder.writeJson(path.join(run.dir, "proposals.json"), proposals);
  const approvals = runfolder.readJson(path.join(run.dir, "approvals.json"));
  approvals.approvals.find((a) => a.proposalId === first.id).diffHash = first.diffHash;
  runfolder.writeJson(path.join(run.dir, "approvals.json"), approvals);
  const r = await apply1(run, makeStand());
  check("refused: a change that makes opening the page write is not checked by opening it without the developer's authorization", () => !r.ok && r.status === "refused" && r.failures.some((f) => /open check/.test(f)), () => r);
}
{
  const run = makeRun();
  const stand = makeStand();
  let calls = 0;
  const now = () => {
    calls += 1;
    const cs = path.join(run.dir, "changesets", "cs-1");
    if (fs.existsSync(path.join(cs, "change.json")) && runfolder.readJson(path.join(cs, "change.json")).status === "dry-run-ok") fs.appendFileSync(path.join(cs, "candidate.body.js"), "\n// not approved");
    return `2026-01-03T00:00:${String(calls).padStart(2, "0")}Z`;
  };
  const r = await apply.applyChangeSet({ run: run.dir, adapter: stand.adapter, options: OPTIONS, now });
  check("write: a candidate body changed after the dry run is never sent: zero real saves", () => !r.ok && r.status === "candidate-changed" && stand.state.writes === 0 && stand.state.calls.filter((c) => c["dry-run"] === false).length === 0 && stand.state.body === DEMO, () => r);
  check("write: the change set of a candidate changed after the dry run is settled, so the run can try again", () => runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).status === "candidate-changed" && Object.values(statusesOf(run.dir)).every((s) => s !== "applied"));
}

// ---- the page is opened only after the gates that do not need it ----

{
  const run = makeRun();
  const stand = makeStand({ hooks: { readBody: (st) => `${st.body}\n// edited on the stand` } });
  const r = await apply1(run, stand);
  check("open: a page whose live body is not the snapshot's is refused before it is opened", () => !r.ok && r.status === "refused" && !stand.state.opens && stand.state.calls.length === 0 && r.failures.some((f) => /editable body changed/.test(f)), () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { layers: () => [...PARENT_NOW, { schemaUid: "new-layer-uid", name: "UsrExtra_FormPage", sourceHash: "x" }] } });
  const r = await apply1(run, stand);
  check("open: a parent layer that joined the chain after the analysis is not opened without the developer's authorization", () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /UsrExtra_FormPage joined the chain/.test(f)), () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { layers: () => [{ schemaUid: PARENT_UID, sourceHash: "another" }] } });
  const r = await apply1(run, stand);
  check("open: a parent layer that changed since the analysis is not opened without the developer's authorization", () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /UsrBase_FormPage changed/.test(f)), () => r);
  const authorized = await apply1(run, makeStand({ hooks: { layers: () => [{ schemaUid: PARENT_UID, sourceHash: "another" }] } }), { exclusive: true, runtimeAuthorization: { authorized: true, testRecordId: "rec-1" } });
  check("open: with the authorization and a test record the same page is opened and written", () => authorized.ok, () => authorized);
}
{
  const run = makeRun({ parents: [{ schemaName: "UsrBase_FormPage", schemaUId: PARENT_UID, hierarchyLevel: 0, body: PARENT.replace("[]/**SCHEMA_HANDLERS*/", '[{ request: "crt.HandleViewModelInitRequest", handler: async (request, next) => { await request.$context.save(); return next?.handle(request); } }]/**SCHEMA_HANDLERS*/') }] });
  const stand = makeStand({ hooks: { layers: () => [{ schemaUid: PARENT_UID, sourceHash: run.analysis.doc.artifacts.find((a) => a.kind === "layer").sourceHash }] } });
  const r = await apply1(run, stand);
  check("open: a parent layer whose open-time handler saves makes the open a write, so it is not opened unauthorized", () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /runs a write/.test(f)), () => r);
}
{
  const run = makeRun({ parents: [{ schemaName: "UsrBase_FormPage", schemaUId: PARENT_UID, hierarchyLevel: 0 }] });
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("open: a parent layer whose body was not read is not opened without the developer's authorization", () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /was not read/.test(f)), () => r);
}
{
  const run = makeRun({ parents: null });
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("open: a run that did not read the page's hierarchy is not opened without the developer's authorization", () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /parent layers of the page were not read/.test(f)), () => r);
}

// ---- the page's own layer in the hierarchy ----

{
  const run = makeRun({ guided: true });
  const { artifacts, findings, page } = run.analysis.doc;
  check("own layer: the page's editable layer in the hierarchy answer is not filed as a parent layer, so its findings are listed once",
    () => page.layersRead === true && artifacts.filter((x) => x.kind === "layer").map((x) => x.name).join() === "UsrBase_FormPage" && findings.some((f) => f.rule === "plan-code-in-comment") && !findings.some((f) => f.artifact.startsWith("layer:")), () => [artifacts, findings.map((f) => f.artifact)]);
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("own layer: with the whole chain read again, two change sets are written with no further authorization, though the first changes the page's own layer",
    () => r.ok && r.changeSets.length === 2 && stand.state.writes === 2, () => r);
}
{
  const run = makeRun({ guided: true });
  const stand = makeStand({ hooks: { layers: () => PARENT_NOW } });
  const r = await apply1(run, stand);
  check("own layer: with only the parent layers read again, the same two change sets are written", () => r.ok && r.changeSets.length === 2 && stand.state.writes === 2, () => r);
}
{
  const { artifacts, findings } = makeRun({ live: false }).analysis.doc;
  check("own layer: an offline input, whose schema UId is not known, is told from its parent layers by its text",
    () => artifacts.filter((x) => x.kind === "layer").map((x) => x.name).join() === "UsrBase_FormPage" && !findings.some((f) => f.artifact.startsWith("layer:")), () => artifacts);
}
{
  const run = makeRun({ parents: [] });
  const effects = (currentLayers) => apply.openEffectsOf(run.dir, currentLayers);
  check("own layer: a page with no parent layer opens as its own body says once the chain was read again, and not before",
    () => run.analysis.doc.page.layersRead === true && !effects([]).unknown && effects(undefined).unknown && effects(PARENT_NOW).unknown, () => [effects([]), effects(undefined)]);
}

// ---- a hierarchy answer that is not the whole chain ----

for (const [name, answer] of Object.entries({
  "a failed read": () => ({ success: false, error: "timeout" }),
  "an answer that does not say it succeeded": ({ schemas }) => ({ schemas }),
  "an answer with no schemas": () => ({ success: true }),
  "an answer with an empty chain": () => hierarchyOf([]),
  "the first page of a longer chain": (full) => ({ ...full, totalCount: 9, hasMore: true }),
  "a later page of the chain": (full) => ({ ...full, totalCount: 9, offset: 7 }),
  "fewer layers than the chain has": (full) => ({ ...full, totalCount: 9 }),
})) {
  const run = makeRun({ answer });
  const { doc } = run.analysis;
  check(`hierarchy: ${name} is reported as a gap and the parent layers count as not read`,
    () => doc.page.layersRead === false && doc.partial && doc.gaps.filter((g) => g.kind === "layers-not-read").length === 1 && contracts.validateDocument("findings", doc).ok, () => [doc.page, doc.gaps]);
  const now = doc.artifacts.filter((x) => x.kind === "layer").map((x) => ({ schemaUid: x.schemaUid, sourceHash: x.sourceHash }));
  const stand = makeStand({ hooks: { layers: () => now } });
  const r = await apply1(run, stand);
  check(`hierarchy: after ${name} the page is not opened without the developer's authorization`, () => !r.ok && r.status === "refused" && !stand.state.opens && r.failures.some((f) => /parent layers of the page were not read/.test(f)), () => r);
}

// ---- the same analysis written into the run folder again ----

{
  const run = makeRun({ guided: true });
  const before = statusesOf(run.dir);
  run.writeAgain();
  check("re-run: the approved proposals of an unchanged page stay approved", () => Object.values(before).filter((s) => s === "approved").length === 2 && JSON.stringify(statusesOf(run.dir)) === JSON.stringify(before), () => [before, statusesOf(run.dir)]);
  const stand = makeStand();
  const r = await apply1(run, stand);
  check("re-run: a guided proposal approved before it is applied with the diff that was approved", () => r.ok && r.changeSets.length === 2 && /\n\t+return next\?\.handle\(request\);\n/.test(stand.state.body), () => r);
}
{
  const run = makeRun({ guided: true, approveAll: false });
  const stored = () => runfolder.readJson(path.join(run.dir, "proposals.json")).proposals;
  const guidedId = stored().find((p) => p.rule === "handler-without-next").id;
  const mechanicalId = stored().find((p) => p.tier === "mechanical" && p.edits).id;
  const stand = makeStand();
  apply.approve(run.dir, [guidedId]);
  await apply1(run, stand);
  run.writeAgain();
  check("re-run: an applied guided proposal keeps its status and the edits that rebuild the page", () => { const p = stored().find((x) => x.id === guidedId); return p.status === "applied-check-pending" && p.edits?.length === 1 && p.diffHash === contracts.diffHashOf(p.edits); }, () => stored());
  apply.approve(run.dir, [mechanicalId]);
  const r = await apply1(run, stand);
  check("re-run: the next proposal is still prepared on the page the applied one left", () => r.ok && r.status === "applied" && stand.state.writes === 2 && !stand.state.body.includes("D12") && /\n\t+return next\?\.handle\(request\);\n/.test(stand.state.body), () => r);
}

// ---- a check after the write that gives no answer still reaches the rollback ----

{
  const run = makeRun();
  const stand = makeStand({ hooks: { runtime: (p) => { if (p === "after") { throw new Error("browser gone"); } return { ready: true, consoleErrors: [] }; } } });
  const r = await apply1(run, stand);
  check("verify: a runtime check that throws after the write rolls the change set back", () => !r.ok && r.status === "rolled-back" && stand.state.body === DEMO && r.failures.some((f) => /page-smoke gave no answer/.test(f)), () => r);
}
{
  const run = makeRun();
  let n = 0;
  const stand = makeStand({ hooks: { validate: () => { n += 1; if (n === 3) { throw new Error("stand down"); } return { valid: true, validation: { errors: [], warnings: [] } }; } } });
  const r = await apply1(run, stand);
  check("verify: a validate-page that throws after the write rolls the change set back", () => !r.ok && r.status === "rolled-back" && stand.state.body === DEMO && r.failures.some((f) => /validate-page gave no answer/.test(f)), () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { runtime: (p) => { if (p === "after") { throw new Error("browser gone"); } return { ready: true, consoleErrors: [] }; } } });
  stand.adapter.updatePage = ((orig) => (args) => { if (args.checksum === "sum-1") { throw new Error("stand down"); } return orig(args); })(stand.adapter.updatePage);
  const r = await apply1(run, stand);
  check("verify: a rollback write that throws is recorded as rollback-failed, not left as readback-ok", () => !r.ok && r.status === "rollback-failed" && runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).status === "rollback-failed", () => r);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { afterWrite: (st) => { st.checksum = null; }, runtime: (p) => ({ ready: p === "baseline", consoleErrors: [] }) } });
  const r = await apply1(run, stand);
  const change = runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json"));
  const log = fs.readFileSync(path.join(run.dir, "worklog.md"), "utf8");
  check("verify: a failed check after a write that left no checksum sends no rollback and records why, not a failed rollback write",
    () => !r.ok && r.status === "rollback-failed" && stand.state.calls.length === 2 && change.steps.at(-1).step === "rollback-not-sent" && /no checksum/.test(change.steps.at(-1).detail)
      && !/rollback write/.test(JSON.stringify(change)) && /cs-1 rollback-not-sent: failed \(the write returned no checksum/.test(log), () => ({ r, steps: change.steps, log }));
}
{
  const run = makeRun();
  const stand = makeStand();
  const facts = { exclusive: true, clioVersion: version(8, 1, 0, 170), current: stand.adapter.readPage({}), currentLayers: PARENT_NOW, baselineValidation: { valid: true, validation: { errors: [] } }, runtimeBaseline: { ready: true, consoleErrors: [] }, runtimeAuthorization: RECORD };
  const id = apply.prepare(run.dir, { facts, at: "t" }).change.id;
  apply.recordDryRun(run.dir, id, { success: true, dryRun: true });
  apply.recordWrite(run.dir, id, { success: true, newChecksum: "sum-1", savedSchemaUId: SCHEMA_UID });
  apply.recordReadback(run.dir, id, { body: fs.readFileSync(path.join(run.dir, "changesets", id, "candidate.body.js"), "utf8"), checksum: "sum-1" });
  fs.appendFileSync(path.join(run.dir, "changesets", id, "base.body.js"), "\n// edited on disk");
  const v = apply.recordVerification(run.dir, id, { validate: { valid: true, validation: { errors: [] } }, runtimeAfter: { ready: false, error: "not ready" } });
  check("steps: a failed check whose body before the change set changed on disk offers no rollback and settles the change set with the reason",
    () => !v.ok && v.next === null && v.change.status === "rollback-failed" && v.change.steps.at(-1).step === "rollback-not-sent" && /body before the change set/.test(v.change.steps.at(-1).detail)
      && Object.values(statusesOf(run.dir)).includes("failed"), () => v);
}
{
  const run = makeRun();
  const stand = makeStand({ hooks: { afterWrite: () => { throw new Error("timeout"); } } });
  const r = await apply1(run, stand);
  check("write: a write whose answer was lost but that happened is read back and carried on to its checks", () => r.ok && r.status === "applied" && stand.state.writes === 1, () => r);
}
{
  const run = makeRun();
  let lost = false;
  const stand = makeStand({ hooks: { beforeUpdate: (args) => { if (args["dry-run"] === false && !lost) { lost = true; throw new Error("timeout"); } } } });
  const r = await apply1(run, stand);
  check("write: a write whose answer was lost and that did not happen is settled by the read-back as refused", () => !r.ok && r.status === "write-failed" && stand.state.writes === 0 && runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json")).status === "write-refused", () => r);
  const again = await apply1(run, stand);
  const retry = runfolder.readJson(path.join(run.dir, "changesets", "cs-2", "change.json"));
  check("write: after that the page is settled, so the run tries again and the next change set is written, pinned to the unchanged page",
    () => again.ok && again.status === "applied" && stand.state.writes === 1 && retry.status === "applied" && retry.pin.checksum === "sum-0" && retry.after === null, () => ({ again, pin: retry.pin }));
}

// ---- a read-back that settles nothing after a lost write answer is a stop ----

{
  const realWriteSent = (st) => st.calls.some((c) => c["dry-run"] === false);
  const lostWriteStops = async (name, hooks) => {
    const run = makeRun();
    const stand = makeStand({ hooks });
    const r = await apply1(run, stand);
    const change = runfolder.readJson(path.join(run.dir, "changesets", "cs-1", "change.json"));
    check(`readback: ${name} stops the run as readback-failed, with no rollback and no second write`,
      () => !r.ok && r.status === "readback-failed" && change.status === "readback-failed" && stand.state.calls.length === 2
        && stand.state.calls.filter((c) => c["dry-run"] === false).length === 1 && !change.steps.some((s) => /rollback/.test(s.step)), () => ({ r, steps: change.steps, calls: stand.state.calls.length }));
    const again = await apply1(run, stand);
    check(`readback: after ${name} nothing else is prepared or sent until the change set is settled`,
      () => !again.ok && again.status === "refused" && again.failures.some((f) => /cs-1 is readback-failed/.test(f)) && stand.state.calls.length === 2 && runfolder.changeSetsOf(run.dir).length === 1, () => again);
  };
  await lostWriteStops("another author's body read back after a lost write answer", {
    afterWrite: () => { throw new Error("timeout"); },
    readBody: (st) => (realWriteSent(st) ? `${st.body}\n// saved by another author` : st.body),
  });
  await lostWriteStops("the body before the change set read back with another checksum after a lost write answer", {
    beforeUpdate: (args, st) => { if (args["dry-run"] === false) { st.checksum = "sum-other"; throw new Error("timeout"); } },
  });
  let readFailed = false;
  await lostWriteStops("a read-back that fails after a lost write answer", {
    afterWrite: () => { throw new Error("timeout"); },
    readBody: (st) => { if (!readFailed && realWriteSent(st)) { readFailed = true; throw new Error("stand down"); } return st.body; },
  });
}

{
  const EDITABLE = { checksum: "sum-0", schemaUid: SCHEMA_UID, exists: true };
  const arrow = analyseMod.analyse({ schemaName: "UsrDemo_FormPage", body: DEMO, editable: EDITABLE, modules: { UsrDemoHelpers: 'define("UsrDemoHelpers", [], () => ({ a: () => 1 }));' } }, { clio: false });
  check("analysis: a module whose factory is an arrow function with an expression body is analysed, not a crash", () => arrow.doc.summary.exit === 0, () => arrow.doc.summary);
  check("analysis: a module whose factory is an arrow function with an expression body is read, not reported as a gap", () => !(arrow.doc.gaps || []).some((g) => /UsrDemoHelpers/.test(JSON.stringify(g))), () => arrow.doc.gaps);
  const withLayer = analyseMod.analyse({ schemaName: "UsrDemo_FormPage", body: DEMO, editable: EDITABLE, modules: { UsrDemoHelpers: HELPERS },
    layers: [{ name: "UsrBase_FormPage", schemaUid: "a", hierarchyLevel: 0, body: DEMO }] }, { includeAgentCodes: true, clio: false });
  const inLayer = withLayer.doc.findings.filter((f) => f.layer === "UsrBase_FormPage");
  check("analysis: the body of a parent layer is linted and its findings are filed under that layer", () => inLayer.length > 0 && inLayer.every((f) => f.artifact.startsWith("layer")) && contracts.validateDocument("findings", withLayer.doc).ok, () => withLayer.doc.findings.map((f) => [f.rule, f.artifact, f.layer]));
  const layerProposals = proposalsMod.buildProposals(withLayer).proposals.filter((p) => p.artifacts.some((a) => a.key.startsWith("layer")));
  check("analysis: a finding in a parent layer is reported and never given a diff", () => layerProposals.length > 0 && layerProposals.every((p) => !p.edits), () => layerProposals.map((p) => [p.rule, p.tier, !!p.edits]));
}

console.log(`\n=================\nPAGE-OPTIMIZER APPLY GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
