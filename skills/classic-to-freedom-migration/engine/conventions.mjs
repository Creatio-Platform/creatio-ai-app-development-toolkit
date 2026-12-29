// engine/conventions.mjs — PROJECT CONVENTIONS: the request namespace, helper modules and constants modules a
// customer team already uses, carried from discovery into the plan, every build/fix task and `--verify`.
//
// Without a carrier for them the engine hard-coded `usr.` request names, builders never saw the team's helper
// module, and lookup ids were pasted as raw GUIDs although the project's constants modules held every one of them.
// The analysis had found all three; nothing it found could reach a builder.
//
// The block is AGENT-SUPPLIED and GATED like `manifest.placement`: `--plan` is not approvable until it is recorded
// as `{ "resolved": true, … }`. A verified fallback to `usr.` is a valid answer; "never checked" is not.
//
//   "projectConventions": {
//     "resolved": true,
//     "requestPrefix": "ab",                  // the namespace custom requests use (`ab.SomethingRequest`)
//     "validatorPrefix": "ab",                // optional; defaults to requestPrefix
//     "converterPrefix": "ab",                // optional; defaults to requestPrefix
//     "schemaNamePrefix": "Usr",              // optional; the stand's `SchemaNamePrefix` system setting, as read: the
//                                             //   prefix of every schema the run creates, checked on C# schemas
//     "helperModules": ["AbClientHelperModule"],   // modules the team's Freedom pages import for shared logic
//     "constantsModules": ["AbConstants"],       // modules that hold the ids of existing records
//     "source": "freedom-pages" | "schema-prefix" | "sys-setting" | "fallback",   // which detection step decided
//     "evidence": "ab. — 7 requests on Page_OrderDelivery",
//     "confirmedBy": "plan" | "user",         // "user" once the user answered a conflict or a change
//     "conflict": { "ab": 7, "usr": 2 },      // optional; request counts per namespace when detection disagreed
//     "previous": { "folder": "<earlier migration folder>", "requestPrefix": "ab", "helperModules": [...],
//                   "constantsModules": [...] }   // optional; what the latest earlier migration recorded
//   }
//   "constantsModules": { "AbConstants": { "body": "<define(...) source>" } | "<define(...) source>" }
//
// Pure: no I/O. migrate.mjs resolves the facts once per run (`conventionFacts`) and gates `--plan` on their issues;
// designspec.mjs renders and verifies; tasks.mjs copies the block into every task file.
import { parseDefineModule } from "../../_page-quality/engine/ast.mjs";
import { DEFAULT_REQUEST_PREFIX, NAME_KINDS, PLATFORM_NAMESPACE, PREFIX_KEY, guidIndexOf, isObj, normalizePrefix, trimPrefix } from "../../_page-quality/engine/bundle.mjs";
export { DEFAULT_REQUEST_PREFIX, GUID_RE, MODULE_SCHEMA_NAME, NAME_KINDS, bundleArgs, bundleCustomNames, bundleDeps, foreignNames, handlerEntriesByRequest, importedModulesOf, isObj, memberKey, moduleAliases, moduleSection, moduleShape, normalizePrefix, prefixesOf } from "../../_page-quality/engine/bundle.mjs";

const CONVENTION_SOURCES = Object.freeze(["freedom-pages", "schema-prefix", "sys-setting", "fallback"]);
const CONFIRMED_BY = Object.freeze(["plan", "user"]);
const NAMESPACE_RX = /^[A-Za-z][A-Za-z0-9]*$/;
const GUID_IN_TEXT = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

const nameList = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()))] : []);

// The recorded block, normalized; null when there is none to read. Missing validator/converter prefixes take the
// request prefix, because a project that names its requests `ab.` names its validators the same way unless it
// shows otherwise.
export function conventionsOf(manifest) {
  const raw = manifest?.projectConventions;
  if (!isObj(raw) || raw.resolved !== true) return null;
  const requestPrefix = normalizePrefix(raw.requestPrefix);
  return {
    requestPrefix,
    validatorPrefix: normalizePrefix(raw.validatorPrefix) || requestPrefix,
    converterPrefix: normalizePrefix(raw.converterPrefix) || requestPrefix,
    schemaNamePrefix: trimPrefix(raw.schemaNamePrefix),
    helperModules: nameList(raw.helperModules),
    constantsModules: nameList(raw.constantsModules),
    source: typeof raw.source === "string" ? raw.source : null,
    evidence: typeof raw.evidence === "string" ? raw.evidence.trim() : "",
    confirmedBy: typeof raw.confirmedBy === "string" ? raw.confirmedBy : null,
    conflict: conflictOf(raw.conflict),
    previous: previousOf(raw.previous),
  };
}
// `{ ns: count }`, kept only when it names at least two namespaces — one namespace is no conflict.
function conflictOf(v) {
  if (!isObj(v)) return null;
  // Keys that are one namespace (`ab`, `Ab.`) are summed; a key with no namespace left (`.`) is dropped.
  const sums = new Map();
  for (const [k, n] of Object.entries(v)) {
    const ns = normalizePrefix(k);
    if (ns && Number.isFinite(n) && n > 0) sums.set(ns, (sums.get(ns) || 0) + n);
  }
  const counts = [...sums].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return counts.length >= 2 ? counts : null;
}
function previousOf(v) {
  if (!isObj(v)) return null;
  return {
    folder: typeof v.folder === "string" ? v.folder : "",
    requestPrefix: normalizePrefix(v.requestPrefix),
    // Empty when the earlier record did not name them — then they took its request prefix, as this run's do.
    validatorPrefix: normalizePrefix(v.validatorPrefix) || normalizePrefix(v.requestPrefix),
    converterPrefix: normalizePrefix(v.converterPrefix) || normalizePrefix(v.requestPrefix),
    helperModules: nameList(v.helperModules),
    constantsModules: nameList(v.constantsModules),
  };
}
// What differs between the earlier migration's record and this run's, as readable phrases (empty = same).
function previousDifferences(c) {
  const p = c?.previous;
  if (!p) return [];
  const out = [];
  for (const kind of NAME_KINDS) {
    const key = PREFIX_KEY[kind];
    if (p[key] && p[key] !== c[key]) out.push(`${kind} prefix ${p[key]}. → ${c[key]}.`);
  }
  for (const key of ["helperModules", "constantsModules"]) {
    const was = new Set(p[key]);
    const now = new Set(c[key]);
    const added = c[key].filter((m) => !was.has(m));
    const dropped = p[key].filter((m) => !now.has(m));
    if (added.length) out.push(`${key} added: ${added.join(", ")}`);
    if (dropped.length) out.push(`${key} dropped: ${dropped.join(", ")}`);
  }
  return out;
}

// ---- the run's facts: the block, its blockers and the GUID index, resolved ONCE per manifest ----
//
// One object, so the three can never come from two different sources: the root run resolves it and every fold
// inherits it whole (a fold's child bundle carries neither the block nor the module bodies). Memoized on the
// manifest object, because `checklistOpts` is rebuilt several times per CLI command and each constants module is
// a full parse.
const FACTS = new WeakMap();
export function conventionFacts(manifest) {
  if (!isObj(manifest)) return { conventions: null, issues: [NOT_RESOLVED], guidIndex: new Map() };
  if (!FACTS.has(manifest)) FACTS.set(manifest, resolveFacts(manifest));
  return FACTS.get(manifest);
}
function resolveFacts(manifest) {
  const c = conventionsOf(manifest);
  if (!c) return { conventions: null, issues: [NOT_RESOLVED], guidIndex: new Map() };
  const modules = c.constantsModules.map((name) => readModule(manifest.constantsModules, name));
  return {
    conventions: c,
    issues: [...prefixIssues(c), ...recordIssues(c, manifest.projectConventions), ...questionIssues(c), ...modules.flatMap(moduleIssue)],
    guidIndex: guidIndexOf(modules),
  };
}
// The gate's blockers and the GUID index, by manifest — the facts above, for a caller holding a manifest.
export const projectConventionsIssues = (manifest) => conventionFacts(manifest).issues;
export const constantsGuidIndex = (manifest) => conventionFacts(manifest).guidIndex;

const NOT_RESOLVED = "projectConventions not resolved — record it in manifest.projectConventions as { \"resolved\": true, \"requestPrefix\", \"helperModules\", \"constantsModules\", \"source\", \"evidence\", \"confirmedBy\" } (a verified fallback to `usr` is a valid answer; \"never checked\" is not)";

function prefixIssues(c) {
  const issues = [];
  for (const kind of NAME_KINDS) {
    const key = PREFIX_KEY[kind];
    const v = c[key];
    if (!NAMESPACE_RX.test(v)) issues.push(`projectConventions.${key} '${v}' is not a namespace — letters and digits only, no dot (\`ab\`, not \`ab.X\`)`);
    else if (v.toLowerCase() === PLATFORM_NAMESPACE) issues.push(`projectConventions.${key} is '${PLATFORM_NAMESPACE}' — that namespace is the platform's own; a project's custom ${kind}s never use it`);
  }
  if (c.source === "fallback" && c.requestPrefix !== DEFAULT_REQUEST_PREFIX) {
    issues.push(`projectConventions.source is 'fallback' but requestPrefix is '${c.requestPrefix}' — the fallback is \`${DEFAULT_REQUEST_PREFIX}\`; a different prefix came from a detection step, so name that step`);
  }
  return issues;
}
function recordIssues(c, raw) {
  const issues = [];
  if (!CONVENTION_SOURCES.includes(c.source)) issues.push(`projectConventions.source '${c.source ?? "(unset)"}' is not one of ${CONVENTION_SOURCES.join(" / ")}`);
  if (!c.evidence) issues.push("projectConventions.evidence is empty — say what decided the prefix (e.g. \"ab. — 7 requests on Page_OrderDelivery\", or \"no custom requests; SchemaNamePrefix = Usr\")");
  if (!CONFIRMED_BY.includes(c.confirmedBy)) issues.push(`projectConventions.confirmedBy '${c.confirmedBy ?? "(unset)"}' is not one of ${CONFIRMED_BY.join(" / ")}`);
  for (const key of ["helperModules", "constantsModules"]) {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) issues.push(`projectConventions.${key} is not a list of module names`);
  }
  return issues;
}
// The two cases that need the USER's answer, not the agent's: detection disagreed with itself, or this run's
// conventions differ from what the latest earlier migration recorded.
function questionIssues(c) {
  if (c.confirmedBy === "user") return [];
  const issues = [];
  if (c.conflict) {
    const counts = c.conflict.map(([ns, n]) => ns + ". × " + n).join(", ");
    issues.push(`projectConventions.conflict — the target packages use ${c.conflict.length} namespaces (${counts}); ask the user which one this migration uses and record the answer with confirmedBy: "user"`);
  }
  const diff = previousDifferences(c);
  if (diff.length) {
    const where = c.previous.folder ? " in '" + c.previous.folder + "'" : "";
    issues.push(`projectConventions differ from the earlier migration${where} (${diff.join("; ")}); ask the user which to keep and record the answer with confirmedBy: "user"`);
  }
  return issues;
}
// One declared constants module, read and parsed once: `{ name, parsed }`, or `{ name, missing: true }`.
function readModule(bodies, name) {
  const v = isObj(bodies) && Object.hasOwn(bodies, name) ? bodies[name] : null;
  let src = null;
  if (typeof v === "string") src = v;
  else if (isObj(v) && typeof v.body === "string") src = v.body;
  return src == null ? { name, missing: true } : { name, parsed: parseDefineModule(src) };
}
function moduleIssue(m) {
  if (m.missing) return [`constants module '${m.name}' has no body in manifest.constantsModules — fetch it with get-client-unit-schema and add it as { "${m.name}": { "body": "<source>" } }, so the plan can map its ids`];
  return m.parsed.error ? [`constants module '${m.name}' cannot be read: ${m.parsed.error}`] : [];
}


// A constants module the Classic page imports holds ids its rules and filters compare against, and the Freedom page
// needs the same values. Discovery records each one: a platform module (its body is not needed) as a helper module, a
// project module with its body as a constants module. `changeSet` is the mapped Classic page; one issue per module
// the conventions leave out. `conventions` is the normalized block (`conventionsOf`), null unless the manifest records
// it as resolved; none then, because that gate already blocks.
export function unlistedConstantsModules(changeSet, conventions) {
  if (!conventions) return [];
  const listed = new Set([...(conventions.helperModules || []), ...(conventions.constantsModules || [])]);
  const deps = (changeSet?.needsDecision || []).filter((n) => n.kind === "module-dep").flatMap((n) => n.modules || []);
  return [...new Set(deps)].filter((m) => typeof m === "string" && m.endsWith("Constants") && !listed.has(m)).map((m) =>
    `projectConventions lists \`${m}\` in neither helperModules nor constantsModules, although the Classic page imports it — record a platform constants module in helperModules, a project one with its body in constantsModules`);
}

// The record ids the builders will meet that a declared constants module holds, `[{ guid, paths }]` in first-seen
// order. `sources` are what they port from: the mapped change sets (walked as values — the rule conditions and
// filters compare against ids the plan tables never print) and the Classic bodies (scanned as text). A source may
// be a thunk, so an expensive one (reading the bodies) runs only when needed. Empty, and no source is touched, when
// the index is empty.
export function recordIdsUsed(guidIndex, sources) {
  const found = new Set();
  if (!guidIndex?.size) return [];
  const take = (s) => { for (const m of s.matchAll(GUID_IN_TEXT)) { const g = m[0].toLowerCase(); if (guidIndex.has(g)) found.add(g); } };
  const walk = (v) => {
    if (typeof v === "function") walk(v());
    else if (typeof v === "string") take(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  sources.forEach(walk);
  return [...found].map((guid) => ({ guid, paths: guidIndex.get(guid) }));
}




// ---- rendering: the plan section and the block every build/fix task carries ----
//
// `esc` is the caller's own cell escaper (designspec's `esc` for the plan, tasks' `cell` for a task file), so
// agent- and stand-supplied text gets exactly the protection every other cell of that document gets.
const SOURCE_TEXT = Object.freeze({
  "freedom-pages": "custom requests in the existing Freedom pages of the target packages",
  "schema-prefix": "the name prefix of the team's own schemas",
  "sys-setting": "the `SchemaNamePrefix` system setting",
  "fallback": "verified fallback — no project namespace found",
});
const CONFIRMED_TEXT = Object.freeze({ plan: "the plan approval", user: "the user's answer" });
const writer = (esc) => {
  const code = (v) => `\`${esc(v)}\``;
  return { code, list: (l) => (l.length ? l.map(code).join(", ") : "none") };
};

// The plan's `#### Project conventions` block, under `### Technical details`. `recordIds` is `recordIdsUsed(…)`.
export function conventionsPlanLines(c, recordIds, esc) {
  if (!c) return ["#### Project conventions", "- ⚠ not resolved — see the ⛔ banner at the top of this plan", ""];
  const w = writer(esc);
  return [
    "#### Project conventions",
    "Approved with this plan. Every build and fix task carries this block, and it overrides any generic guidance that names `usr.` as the namespace.",
    "",
    "| Convention | Value |",
    "|---|---|",
    `| Request prefix | ${w.code(c.requestPrefix + ".")} |`,
    `| Validator prefix | ${w.code(c.validatorPrefix + ".")} |`,
    `| Converter prefix | ${w.code(c.converterPrefix + ".")} |`,
    `| Helper modules | ${w.list(c.helperModules)} |`,
    `| Constants modules | ${w.list(c.constantsModules)} |`,
    `| Decided by | ${SOURCE_TEXT[c.source] || esc(c.source)} — ${esc(c.evidence)} |`,
    `| Confirmed by | ${CONFIRMED_TEXT[c.confirmedBy] || esc(c.confirmedBy)} |`,
    "",
    ...conflictLines(c, w),
    ...previousLines(c, w, esc),
    ...recordIdLines(recordIds, w),
  ];
}
function conflictLines(c, w) {
  if (!c.conflict) return [];
  const counts = c.conflict.map(([ns, n]) => `${w.code(ns + ".")} × ${n}`).join(", ");
  return c.confirmedBy === "user"
    ? [`> **Namespace conflict, answered by the user:** the target packages use ${counts}; this migration uses ${w.code(c.requestPrefix + ".")}.`, ""]
    : [`> ⚠ **Question for the user — namespace conflict:** the target packages use ${counts}. Which one does this migration use? Record the answer with \`confirmedBy: "user"\` and re-run \`--plan\`.`, ""];
}
function previousLines(c, w, esc) {
  if (!c.previous) return [];
  const where = c.previous.folder ? ` (${w.code(c.previous.folder)})` : "";
  const diff = previousDifferences(c);
  if (!diff.length) return [`- **Earlier migration${where}:** the same conventions — reused without a question.`, ""];
  const was = `${w.code(c.previous.requestPrefix + ".")}, helpers ${w.list(c.previous.helperModules)}, constants ${w.list(c.previous.constantsModules)}`;
  const verdict = c.confirmedBy === "user"
    ? "the user chose the values in the table above."
    : "⚠ **Question for the user:** keep the earlier values or take this run's? Record the answer with `confirmedBy: \"user\"` and re-run `--plan`.";
  return [`- **Earlier migration${where}:** ${was} — differs (${esc(diff.join("; "))}); ${verdict}`, ""];
}
function recordIdLines(recordIds, w) {
  if (!recordIds.length) return ["No record id from a declared constants module appears in this plan's sources.", ""];
  return ["##### Record ids in this plan", "", "Reference each through its constants module (add the module to the page's SCHEMA_DEPS and use the named value) — never paste the GUID.", "",
    "| Record id | Constants path |", "|---|---|",
    ...recordIds.map(({ guid, paths }) => `| ${w.code(guid)} | ${paths.map(w.code).join(" · ")} |`), ""];
}

// The block every build and fix task file carries, so a builder that reads only its task still follows the
// project. Empty when the run recorded no conventions.
export function conventionsTaskLines(c, esc) {
  if (!c) return [];
  const w = writer(esc);
  return [
    "## Project conventions",
    "",
    "<!-- ENGINE-OWNED: the conventions approved with the plan. They override any generic guidance that names `usr.`. -->",
    "",
    `- **Custom requests:** in the ${w.code(c.requestPrefix + ".")} namespace — never \`usr.\` unless that is the prefix here. Keep the request names the plan gives (a button's or menu item's is ${w.code(c.requestPrefix + ".<Element>Clicked")}); name a new one in the same namespace.`,
    `- **Validators / converters:** ${w.code(c.validatorPrefix + ".")} / ${w.code(c.converterPrefix + ".")}.`,
    `- **Helper modules:** ${w.list(c.helperModules)} — reuse what they already provide instead of writing it again.`,
    `- **Constants modules:** ${w.list(c.constantsModules)} — reference existing record ids through them: add the module to the page's SCHEMA_DEPS and use the named value; never paste a GUID. The plan's *Project conventions* section maps each id to its path. An id the module does not hold is NOT added to it: the module belongs to the project and its own pages import it. Ask (\`Decision needed\`), or add the id to a module this run created (the page's own module) — a write to a constants module the run did not create needs the user's answer approving it (\`Approves: write:schema:<Module>@<Package>:add:<Member>\`) and a \`Stand change\` line.`,
    "- Freedom pages CAN import these client-unit modules: list the module in SCHEMA_DEPS and take it as a factory argument.",
    "",
  ];
}
