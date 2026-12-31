// THE READ PLAN — half one of the `--verify` payload contract: WHICH reads the gate needs and WHERE each raw
// response goes. The agent performs the reads (clio's tools are on its side, not in this process) and copies
// each file in verbatim; assemble.mjs composes `built.json` from them, reading this same index.
//
// The index is a FILE the engine writes, never a naming convention the agent reproduces: a page key carries
// `:`, `@` and `#`, none of which survive a filesystem intact. The key is slugged for readability and the
// mapping recorded, so nothing downstream parses a filename.
import fs from "node:fs";
import path from "node:path";
import { checklistGroups, ENTITY_RULES_SLOT, packageNameOf, isPageKey, NO_RECORD, BOUND_ROWS_SHAPE } from "./designspec.mjs";
import { slugify } from "./tasks.mjs";
import { renameWithRetry, tempPathFor } from "./fsatomic.mjs";

// Re-exported: the record-file merge is where the retry budget and the busy-file codes are observed from outside.
export { RENAME_ATTEMPTS, isRenameLockError } from "./fsatomic.mjs";

export const READS_DIR = "reads";
export const READS_INDEX_FILE = "index.json";
export const READS_INDEX_VERSION = 1;
// The client modules the built pages import, one `<Module>.js` each (see assemble.mjs).
export const MODULES_DIR = "modules";
// Each built page's own body (`.clio-pages/<Schema>/body.js`), one `<Schema>.js` each: clio's page lint reads it.
export const PAGES_DIR = "pages";
// The module a file in `reads/modules/` holds: `<Module>.js` (or a bare `<Module>` folder name) with an identifier name.
// One rule for the read-back and the code map, so both see the same module set. Prototype names are never a module.
const MODULE_FILE = /^([A-Za-z_$][\w$]*)(?:\.js)?$/;
const UNSAFE_MODULE_NAMES = new Set(["__proto__", "constructor", "prototype"]);
// The C# source-code schemas the build tasks created (`Schema created:`) and compared with (`Schema compared:`),
// one `<Schema>.cs` each.
export const SCHEMAS_DIR = "schemas";
const SCHEMA_FILE = /^([A-Za-z_]\w*)\.cs$/;
export function schemaNameOf(fileName) {
  const name = SCHEMA_FILE.exec(fileName)?.[1];
  return name && !UNSAFE_MODULE_NAMES.has(name) ? name : null;
}
export function moduleNameOf(fileName, { requireJs = true } = {}) {
  if (requireJs && !fileName.endsWith(".js")) return null;
  const name = MODULE_FILE.exec(fileName)?.[1];
  return name && !UNSAFE_MODULE_NAMES.has(name) ? name : null;
}

// A page key describes itself to a reader who has to find the page on the stand. The engine cannot name the
// Freedom SCHEMA — no plan publishes it — so this says which page of the plan the key is and the agent resolves
// the schema. That is the limit of this list: it fixes WHICH KEYS get read, not which schema each resolves to,
// so a key read against the wrong page still comes back looking complete.
export function pageKeyDescription(key) {
  if (key === "main") return "the form page";
  if (key === "list") return "the section's list page";
  const [kind, rest] = splitKey(key);
  if (kind === "child") return `the child edit page for \`${rest}\``;
  if (kind === "typed") return `the per-type form page \`${rest}\``;
  if (kind === "mini") return `the mini page \`${rest}\``;
  return `page key \`${key}\``;
}
// Only the FIRST `:` separates the kind — a key's tail may carry its own (`mini:X@Via#2` never does today, but a
// caption-derived suffix could), and a greedy split would rename the page.
function splitKey(key) {
  const i = key.indexOf(":");
  return i < 0 ? [key, ""] : [key.slice(0, i), key.slice(i + 1)];
}

// The slug is for a human opening the folder; the index's `file` is the identity. Two different keys CAN slug to
// one name, so the caller numbers the files — the number, not the slug, is what makes a name unique. `slugify` is
// the task folder's rule, shared rather than re-derived: two slug conventions in one migration folder is a thing
// nobody should have to learn twice.
export const slugKey = (key) => slugify(key);

// WHICH reads the gate needs, derived from the same groups `--checklist` and `--verify` walk — so a page the
// checklist publishes can never be a page nobody was told to read. Three kinds:
//   `pageMeta` +   — `get-page` writes THREE files into `.clio-pages/<schema>/`, and the gate needs two of them:
//   `pageBundle`     `meta.json` (`page.schemaUId`, `packageName`, `packageUId`, `parentSchemaName`) and
//                    `bundle.json` (the MERGED `viewConfig`, plus `modelConfig` / `handlers` / `viewModelConfig`).
//                    Two files because that is how they arrive: the MCP `get-page` tool returns paths, not a
//                    bundle, so "copy the response" would have copied a list of filenames. Each is copied whole.
//   `businessRules`— only for the keys carrying a page `rule` row: the page's persisted `BusinessRule_*` schemas,
//                    invisible to a page-body read.
//   `entityBusinessRules` — only for the keys carrying an entity-rules row: the rules persisted on the OBJECT
//                    (`read-entity-business-rules`), which neither the page body nor the page's rules read holds.
//   `reachability` — one per `onstand` key that is a READ: config records that live in no page body.
//   `dashboards`   — ONE per run, when the plan moves any: `DashboardMigrationLog` is a stand table the
//                    migration PROCESS writes, so no page read can see it and the gate has no other source.
// An `onstand` key marked `recordedBy: "builder"` is NOT a read and gets no file. Its value is an outcome the
// build agent observed (a card widget the converter placed); nothing on the stand answers it afterwards, so
// sending the read-only read-back agent after it would be sending it after a value it cannot fetch. The keys are
// still NAMED in the rendered plan, as the builder's to record — dropping them silently would trade one missing
// key for another.
// The vk types answered by a stand read under `reachability`. An `onstand` file holds a VALUE (a flag or a count);
// a `relatedpage` file holds the `get-related-page-addon` response itself, and the gate does the matching.
const READ_VK_TYPES = new Set(["onstand", "relatedpage"]);
function reachabilityWhat(key, vk) {
  const holds = vk.type === "relatedpage"
    ? `the file holds the response, copied WHOLE, under \`reachability.${key}\` — the gate matches its default and add pages against the built child page`
    : `the file holds the VALUE for \`reachability.${key}\``;
  return `${vk.what || "on-stand check"} — ${holds}`
    + (vk.expectCount ? ` (a COUNT, not a flag: \`{ "workplaces": <n>, "names": [...] }\`)` : "")
    + (vk.boundRows ? ` (the ROWS, not a flag: \`${BOUND_ROWS_SHAPE}\`)` : "")
    + (vk.noRecord ? ` — or the string \`"${NO_RECORD}"\` when the stand holds no existing record to open; never create one to open` : "")
    // The engine fixes WHICH read happens; without the query it leaves HOW to the reader, and the known-wrong
    // how is exactly what a repair round was spent on. Carried on the vk so the row and the gate agree.
    + (vk.query ? ` — run: ${vk.query}` : "");
}
// The entity-rules read, named down to its arguments: the rules a migration adds to the object live in the target
// package, and `read-entity-business-rules` returns the whole package hierarchy, so inherited rules are included.
function entityRulesWhat(entity, pkg) {
  const object = entity ? "`" + entity + "`" : "the page's object";
  const inPkg = typeof pkg === "string" && pkg ? "`" + pkg + "`" : "the run's target package";
  return `\`read-entity-business-rules\` for ${object} (\`entity-schema-name\`) in ${inPkg} (\`package-name\`) — the rules`
    + " persisted on the object (`{ count, rules }`), never the page's rules read";
}
// WHAT THE CHECKLIST WALK YIELDS, in one pass: the published page keys in order, the keys whose rules are gated,
// the distinct on-stand keys, the evidence ids, and the dashboards the plan moves. Extracted so `readPlan` stays
// under Sonar's cognitive-complexity budget. Two rows can share one evidence id (the quality-gate pair) and the
// three `dashboards` rows share ONE expectation set, so both dedupe.
// A rule row asks for the read its rules live in: the page's own, or the object's (keyed to the entity it names).
function addRuleRead(vk, key, ruleKeys, entityRules) {
  if (vk.slot === ENTITY_RULES_SLOT) entityRules.set(key, vk.entity || null);
  else ruleKeys.add(key);
}
function walkGroups(groups) {
  const pageKeys = [];
  const ruleKeys = new Set();
  const entityRules = new Map();
  const reach = new Map();
  const evidenceIds = [];
  const dashboards = [];
  const rows = groups.flatMap((g) => g.rows.map((r) => [r, r.pageKey || g.pageKey || "main"]));
  for (const [r, key] of rows) {
    if (isPageKey(key) && !pageKeys.includes(key)) pageKeys.push(key);
    const vk = r.vk;
    if (!vk) continue;
    if (vk.type === "rule") addRuleRead(vk, key, ruleKeys, entityRules);
    else if ((READ_VK_TYPES.has(vk.type) || vk.recordedBy === "builder") && vk.evidence && !reach.has(vk.evidence)) reach.set(vk.evidence, vk);
    else if (vk.type === "evidence" && vk.id && !evidenceIds.includes(vk.id)) evidenceIds.push(vk.id);
    else if (vk.type === "dashboards") addDashboards(dashboards, vk);
  }
  return { pageKeys, ruleKeys, entityRules, reach, evidenceIds, dashboards };
}
const addDashboards = (into, vk) => {
  for (const e of vk.expect || []) if (e?.id && !into.some((d) => d.id === e.id)) into.push(e);
};

export function readPlan(result, opts = {}) {
  const { pageKeys, ruleKeys, entityRules, reach, evidenceIds, dashboards } = walkGroups(checklistGroups(result, opts));
  const pkg = packageNameOf(opts.targetPackage, opts.createdPackage);
  const reads = [];
  const builderRecorded = [];
  const add = (kind, slug, extra) => {
    const n = String(reads.length + 1).padStart(2, "0");
    reads.push({ kind, file: path.posix.join(READS_DIR, `${n}-${FILE_STEM[kind] || kind}-${slug}.json`), ...extra });
  };
  for (const key of pageKeys) {
    add("pageMeta", slugKey(key), { pageKey: key,
      what: `\`get-page\` ${pageKeyDescription(key)}, then copy \`.clio-pages/<schema>/meta.json\` here whole` });
    add("pageBundle", slugKey(key), { pageKey: key,
      what: `…and \`.clio-pages/<schema>/bundle.json\` from the SAME call here whole — the MERGED page, never the page's own body` });
    if (ruleKeys.has(key)) add("businessRules", slugKey(key), { pageKey: key,
      what: `clio's page-business-rules read for ${pageKeyDescription(key)} — the persisted \`BusinessRule_*\` schemas (\`{ count, rules }\`), never a page-body grep` });
  }
  // A run that moves NO dashboard emits no read: the rows resolve on their own, and a read for an empty
  // expectation is a file somebody has to answer with nothing.
  if (dashboards.length) add("dashboards", "migration-log", {
    what: `\`DashboardMigrationLog\` for the ${dashboards.length} dashboard(s) this plan moves`
      + ` (${dashboards.map((d) => d.caption || d.id).join(", ")}) — a stand TABLE the migration process writes, which`
      + " no page read can see. The file holds the LIST the gate matches on `id` / `status` / `package`; copy each"
      + " row's status VERBATIM, never interpreted, so the list can be diffed against the log by eye" });
  for (const [key, vk] of reach) {
    if (vk.recordedBy === "builder") { builderRecorded.push({ reachabilityKey: key, what: vk.what || "on-stand check" }); continue; }
    add("reachability", slugKey(key), { reachabilityKey: key, what: reachabilityWhat(key, vk) });
  }
  // Last, so the files every earlier read kind numbered keep their names in a folder cut before this read existed.
  for (const [key, entity] of entityRules) add("entityBusinessRules", slugKey(key), { pageKey: key, what: entityRulesWhat(entity, pkg) });
  // THE PLAN VERSION, stamped the way `--split` freezes its cut and `tasks.mjs` stamps every task file. It is
  // what lets the composing half tell a read plan cut against THIS plan from one cut against an earlier draft:
  // without it, a page key added after the index was written is in no read, so nothing is opened, no problem is
  // recorded, and the row reads ⚠ with no sign that nobody tried. `version` above is the FORMAT's; this is the
  // plan's, and they answer different questions.
  return { version: READS_INDEX_VERSION, planVersion: result?.planVersion || null, reads, builderRecorded, evidenceIds };
}

// The record files the agent FILLS rather than authors: every published id already a key, an empty value beside
// it. A record filed under a mistyped id is a record the gate reports as never filed. They carry the run's own
// answers, so an existing file is MERGED, never regenerated: an id the plan publishes and the file lacks is added
// with the empty value, and every key already there — filed, empty, or one the plan has since dropped — keeps its
// value. A file that does not parse as a JSON object is somebody's record the engine cannot read, so it is left
// byte for byte as it is and reported. The file is replaced by a rename, re-checked against the bytes the merge
// read just before it, so a record a builder files meanwhile is merged rather than overwritten, outside the short
// gap that re-check leaves (see `replaceIfUnchanged`).
// `dir` is the MIGRATION FOLDER, the one holding `build-tasks/`. Returns the files written (created or
// extended), the files left unread, and the files another writer kept changing under the merge.
export function ensureRecordFiles(dir, plan) {
  // Each file with the empty value written beside a key it lacks. A user directive's record has its own fields
  // (`howFollowed` + `components`), so its skeleton is the shape that completes it, not the design pass's.
  const slots = (plan.evidenceIds?.length ? [
    [EVIDENCE_SKELETON_FILE, (id) => (id.includes("#directive:")
      ? { howFollowed: "", components: [] }
      : { referencePage: "", components: [], findings: [], findingsRaised: [] })],
    [JUDGE_SKELETON_FILE, { convincing: null }],
  ] : []).map(([file, empty]) => [file, plan.evidenceIds, empty]);
  // `null`, not `false`: nothing has been recorded yet, and `false` is an answer — the row stays unconfirmed until
  // the build agent replaces it.
  const recorded = (plan.builderRecorded || []).map((b) => b.reachabilityKey);
  if (recorded.length) slots.push([RECORDED_SKELETON_FILE, recorded, null]);
  const by = { [MERGE_WRITTEN]: [], [MERGE_UNCHANGED]: [], [MERGE_UNREADABLE]: [], [MERGE_CONTENDED]: [] };
  for (const [file, keys, empty] of slots) by[mergeRecordFile(path.join(dir, file), keys, empty)].push(file);
  return { written: by[MERGE_WRITTEN], unreadable: by[MERGE_UNREADABLE], contended: by[MERGE_CONTENDED] };
}
/// What one merge did to its file. MERGE_RACED is internal: the file changed between the read and the replace.
const MERGE_WRITTEN = "written";
const MERGE_UNCHANGED = "unchanged";
const MERGE_UNREADABLE = "unreadable";
const MERGE_CONTENDED = "contended";
const MERGE_RACED = "raced";
// How many times a merge re-reads a file that changed under it before it leaves the file to the other writer.
export const MERGE_ATTEMPTS = 3;
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// The parsed record, or null when the text is not a JSON object. Only the PARSE is caught: a file the process
// cannot read at all (a directory in its place, no permission) throws to the caller.
function parseRecordObject(text) {
  try {
    const doc = JSON.parse(text);
    return isPlainObject(doc) ? doc : null;
  } catch { return null; }
}
// The file's bytes, or null when there is no file.
const readBytes = (full) => (fs.existsSync(full) ? fs.readFileSync(full) : null);
const sameBytes = (a, b) => (a === null || b === null ? a === b : a.equals(b));
// A builder may file a record while a mode merges. Each attempt merges onto the bytes it just read; when the file
// changed before the replace, the next attempt merges onto the fresh content, so only keys still missing are
// added and the other writer's values stand. A file that keeps changing is left to that writer and reported.
function mergeRecordFile(full, keys, empty) {
  for (let attempt = 0; attempt < MERGE_ATTEMPTS; attempt++) {
    const outcome = mergeOnce(full, keys, empty);
    if (outcome !== MERGE_RACED) return outcome;
  }
  return MERGE_CONTENDED;
}
function mergeOnce(full, keys, empty) {
  const seen = readBytes(full);
  const doc = seen === null ? {} : parseRecordObject(seen.toString("utf8"));
  // A file that does not parse may be one a builder is writing right now: it counts as unreadable only when a
  // second read finds the same bytes.
  if (!doc) return sameBytes(readBytes(full), seen) ? MERGE_UNREADABLE : MERGE_RACED;
  const missing = keys.filter((k) => !Object.hasOwn(doc, k));
  if (!missing.length && seen !== null) return MERGE_UNCHANGED;
  for (const k of missing) doc[k] = typeof empty === "function" ? empty(k) : structuredClone(empty);
  return replaceIfUnchanged(full, seen, JSON.stringify(doc, null, 2) + "\n");
}
// Writes `text` to a temp file in the same folder and renames it over `full`, so a reader sees the old file or
// the new one and never half of either. The file is re-read immediately before the rename and the rename happens
// only while it still holds `seen`. That narrows the window in which another writer's change can be lost to the
// gap between that re-read and the rename; it does not close it, since a builder writes with plain file tools and
// takes no lock. The temp file never outlives the call.
function replaceIfUnchanged(full, seen, text) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const temp = tempPathFor(full);
  try {
    fs.writeFileSync(temp, text);
    if (!sameBytes(readBytes(full), seen)) return MERGE_RACED;
    return renameWithRetry(temp, full) ? MERGE_WRITTEN : MERGE_CONTENDED;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
// The line every mode prints for the record files it left as they were, or null when it left none.
export function recordFilesWarning(dir, { unreadable = [], contended = [] } = {}) {
  const names = (files) => files.map((f) => "`" + f + "`").join(", ");
  const lines = [];
  if (unreadable.length) {
    lines.push(`⚠ ${names(unreadable)} in ${dir} could not be read as a JSON object — NOT READ and NOT WRITTEN, left as`
      + " it is: the engine cannot tell which records it holds, so it adds no id to it. Repair the JSON by hand,"
      + " keeping every value already filed, then re-run.");
  }
  if (contended.length) {
    lines.push(`⚠ ${names(contended)} in ${dir} was busy while the engine added the missing ids — it kept changing, or`
      + " another process held it open — so it was NOT WRITTEN and left to that writer, losing no record it filed."
      + " Re-run once that writer is done.");
  }
  return lines.length ? lines.join("\n") : null;
}
export const EVIDENCE_SKELETON_FILE = "evidence.json";
export const JUDGE_SKELETON_FILE = "judge.json";
// The on-stand keys the BUILD agent records rather than reads. They are not reads — nothing on the stand answers
// them afterwards — but the gate still wants a value, so they need a slot the same way evidence does. Without one
// a plan with card widgets could never reach a passing gate through `--verify --from`, while the skill forbids
// hand-writing the payload.
export const RECORDED_SKELETON_FILE = "recorded.json";

// WRITES the index into `<dir>/reads/`. `dir` is the MIGRATION FOLDER — the one holding `build-tasks/` — so the
// raw responses and the `built.json` composed from them sit beside the run, never in a temp dir that cannot be
// re-checked afterwards.
export function writeReadIndex(dir, plan) {
  fs.mkdirSync(path.join(dir, READS_DIR), { recursive: true });
  fs.writeFileSync(path.join(dir, READS_DIR, READS_INDEX_FILE), JSON.stringify(plan, null, 2) + "\n");
}

// The filename stem per kind — short, and distinct from the kind token so a folder listing reads as files
// rather than as a schema.
const FILE_STEM = { pageMeta: "meta", pageBundle: "bundle", businessRules: "rules", entityBusinessRules: "entity-rules",
  reachability: "reachability", dashboards: "dashboards" };
const KIND_TITLE = { pageMeta: "Pages — metadata", pageBundle: "Pages — merged bundle",
  businessRules: "Business rules", entityBusinessRules: "Entity business rules", reachability: "Reachability", dashboards: "Dashboards" };
// The agent-facing artifact. It names one file per read and says the response goes in VERBATIM, because the
// whole point is that nothing between the stand and `built.json` is retyped: the agent copies bytes, the engine
// composes the JSON.
export function renderReadPlan(plan, dir) {
  const L = ["### 📥 Read plan — what the verify gate needs off the stand", "",
    `> Run each read below and write its response **verbatim** to the file named beside it, under \`${dir}\`.`
    + " Copy the WHOLE response — do not slice it, do not re-key it, do not compose any JSON yourself."
    + ` The engine composes \`built.json\` from these files and reads \`${path.posix.join(READS_DIR, READS_INDEX_FILE)}\` to find them,`
    + " so a file written under a name of your own is a file it cannot see.", ""];
  for (const kind of Object.keys(KIND_TITLE)) {
    const rows = plan.reads.filter((r) => r.kind === kind);
    if (!rows.length) continue;
    L.push(`**${KIND_TITLE[kind]}**`, "", "| # | Key | Read | Write the response to |", "| --- | --- | --- | --- |");
    rows.forEach((r, i) => L.push(`| ${i + 1} | \`${r.pageKey || r.reachabilityKey || "run"}\` | ${r.what} | \`${r.file}\` |`));
    L.push("");
  }
  L.push(`**${plan.reads.length} read(s).** A read you cannot complete is left UNWRITTEN — never an empty file and`
    + " never a value you assumed: the gate reports a missing file as `⚠ could not read`, which is the honest answer,"
    + " while a guessed one passes a check that never ran.", "",
  "**A page the stand DENIES is a different answer, and it has its own spelling.** If `get-page` reports there is"
    + " no such schema, write the literal `false` into **both** of that page's files — the metadata slot AND the"
    + " bundle slot. That reports the page ❌ MISSING and opens a repair. Leaving them unwritten instead says \"I"
    + " could not ask\", which is a re-read and never closes; writing `false` into only one of the two is read as a"
    + " copy error, because one `get-page` call cannot answer both ways.",
  "", `**Then each built page's own body.** The same \`get-page\` call writes \`.clio-pages/<schema>/body.js\`: copy it whole to`
    + ` \`${path.posix.join(READS_DIR, PAGES_DIR)}/<schema>.js\`, named by the page's schema name. clio's page lint (\`clio lint-page\`)`
    + " checks the page's code there, with the modules it imports; a page whose body is missing is not linted, and its"
    + " `Page code` and `Code quality` rows say so.",
  "", `**Then the client modules the built pages import.** For each project module in a page bundle's \`deps\` (and in`
    + " those modules' own `define` lists; not a platform module, whose name holds `@`, `!` or `/`, and not the"
    + ` project's declared helper or constants modules), \`get-page\` the module and copy its \`.clio-pages/<Module>/body.js\` whole to`
    + ` \`${path.posix.join(READS_DIR, MODULES_DIR)}/<Module>.js\`. The page's code is held to the same rules there, and the`
    + " `Page code` and `Code quality` rows name every module whose source is missing.",
  "", "**Then the C# schemas the build tasks named.** For each schema a task's notes name under `Schema created:` or"
    + ` \`Schema compared:\`, read its source off the stand and copy it whole to \`${path.posix.join(READS_DIR, SCHEMAS_DIR)}/<Schema>.cs\`.`
    + " The `Server code` rows lint every created schema there and name each one whose source is missing.");

  // Named, not dropped: these keys gate rows like any other, and a reader who sees only the read list would take
  // the rows that depend on them for rows nobody owes anything on.
  if (plan.evidenceIds?.length) {
    L.push("", "**Not reads either — `evidence.json` and `judge.json` beside this folder**", "",
      `Written for you with all ${plan.evidenceIds.length} published id(s) already as keys — **fill the values, never`
      + " the keys.** The evidence records a build agent filed, and the independent verdict on them, live in no page"
      + " body and on no stand row, so nothing can read them back; an id retyped off this table is the one that goes"
      + " wrong. An existing file is merged, never overwritten: an id it lacks is added and every filed value is"
      + " kept. Leave a record out and its row says so in its own words.");
  }
  if (plan.builderRecorded?.length) {
    L.push("", "**Not reads — the BUILD agent records these**", "",
      "| Key | What it records |", "| --- | --- |",
      ...plan.builderRecorded.map((b) => `| \`${b.reachabilityKey}\` | ${b.what} — the outcome the build agent`
        + " observed when it ran the converter; the stand does not answer it afterwards, so there is nothing to read back |"),
    "", `Their values go in \`${RECORDED_SKELETON_FILE}\` beside this folder, written for you with each key already`
      + " present and `null` — replace each `null` with what the build agent recorded. A key left `null` keeps its"
      + " row unconfirmed.");
  }
  return L.join("\n") + "\n";
}
