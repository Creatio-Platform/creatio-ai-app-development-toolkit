// STAND AND CONFIGURATION CHANGES. A run changes more of the stand than the pages it builds: it installs or updates
// packages, compiles, restarts, imports schemas, and writes schemas and add-ons that no page of the plan is. Each one
// is recorded as one line in a fixed shape, so the migration result can list them all and the verdict can hold a
// write to a schema the run did not create:
//   - a builder, under `## Notes`: `Stand change (row N): <kind>: <what> — <D<N> | no decision>`;
//   - the orchestrator, in `worklog.md`: `Stand change: <kind>: <what> — <D<N> | no decision>`.
// `<kind>` is one of STAND_CHANGE_KINDS. A `schema` line says `(existing, <package>)` for a schema the run did not
// create and `(new, <package>)` for one it did; an `import` line names its mode in parentheses; an `add-on` line names
// the add-on and its object (`RelatedPage <Entity> → <Page>`, `entity rules <Entity>`, `page rules <Page>` — page rules
// apply on their page alone and are no object-wide change).
// A line marked `existing` names something the run itself created when a `(new, <package>)` line of the same kind, name
// and package stands in the same task or an earlier one (or in `worklog.md`, which has no task position), or when it is
// one of the plan's own pages as the built pages record it (schema name and package): the write is the run's own work
// and needs no decision. A `(new)` line in a later task, another package or another kind makes nothing the run's own.
// A `schema`, `section` or `binding` line about something the run did not create stands only when the decision it cites
// is the user's own answer approving that write — its kind, name, package, operation and every member it writes:
// `- Approves: write:<kind>:<name>@<package>:<operation>:<member>` in decisions.md, one address per member. The change is
// the verb and the list of members it writes, nothing else: `added OrderStatus.Signed, OrderStatus.Delivered and
// enabled`, `replaced formatDate` — the verb names the operation (`added` → `add`), every list item is one JavaScript
// identifier (dotted paths allowed) and is matched case-sensitively.
// A change made without its line is not listed: the section says so rather than reading "nothing changed".
import { esc } from "./designspec.mjs";
import { notesMarker, notesMarkers, worklogFieldValues } from "./tasks.mjs";
import { writeAddressKey } from "./directives.mjs";

export const STAND_CHANGE_MARKER = notesMarker("Stand change");
export const STAND_CHANGE_FIELD = "Stand change:";
// Kind → the label the result prints and the words it counts it with, in the order the result lists them.
const KINDS = new Map([
  ["package", { label: "Package install or update", one: "package install or update", many: "package installs or updates" }],
  ["compile", { label: "Compile", one: "compile", many: "compiles" }],
  ["restart", { label: "Restart", one: "restart", many: "restarts" }],
  ["import", { label: "Schema import", one: "schema import", many: "schema imports" }],
  ["schema", { label: "Schema outside the plan's pages", one: "schema outside the plan's pages", many: "schemas outside the plan's pages" }],
  ["section", { label: "Section registration", one: "section registration row", many: "section registration rows" }],
  ["binding", { label: "Data binding", one: "data binding", many: "data bindings" }],
  ["add-on", { label: "Add-on", one: "add-on", many: "add-ons" }],
  ["other", { label: "Other — kind not recognised", one: "other line", many: "other lines" }],
]);
const OTHER = "other";
export const STAND_CHANGE_KINDS = [...KINDS.keys()].filter((k) => k !== OTHER);
const KIND_RANK = new Map([...KINDS.keys()].map((k, i) => [k, i]));
const cell = (s) => esc(String(s ?? ""));
const enc = (f) => encodeURI(String(f || "")).replaceAll("(", "%28").replaceAll(")", "%29");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The decision slot that ends a line: `no decision`, or the decisions it cites (`D46`, `D46, D47`, `Adjustment 2`).
// A tail that is ONLY decision references (`D46`, `D46, D47`, `D46 and Adjustment 2`), or `no decision`: a tail with any
// other word (`D46 page parameters`) describes the change and is no decision slot.
const isDecisionSlot = (tail) => tail.toLowerCase() === "no decision"
  || tail.split(/,|;|&| and /i).every((ref) => /^(?:D\d{1,3}|Adjustment \d+)$/i.test(ref.trim()));
// One recorded line → `{ kind, what, decision, text }`. `decision` is the text after the line's last ` — ` when it
// is a decision slot, else null: a decision named anywhere else in the line describes the change and approves
// nothing. A line whose first word is not a known kind is kept as `other`, with its whole text, so a typo still
// reaches the reader.
export function parseStandChange(value) {
  const text = String(value || "").replaceAll("**", "").trim();
  const colon = text.indexOf(":");
  const word = colon > 0 ? text.slice(0, colon).trim().toLowerCase() : "";
  const kind = STAND_CHANGE_KINDS.includes(word) ? word : OTHER;
  const body = kind === OTHER ? text : text.slice(colon + 1).trim();
  const at = body.lastIndexOf(" — ");
  const tail = at < 0 ? "" : body.slice(at + 3).trim();
  if (!isDecisionSlot(tail)) return { kind, what: body, decision: null, text };
  return { kind, what: body.slice(0, at).trim(), decision: tail, text };
}
// A `schema` line about a schema the run did not create: every one not marked `(new, …)`, so a line that leaves the
// mark out is held to a decision like an `existing` one rather than passing unclassified.
// The kinds whose line names a thing the run may not own — a schema, a section-registration row, a data binding — with
// `(new|existing, <package>)` right after its name (a section row's name is its table and its code or id).
const OWNED_KINDS = new Set(["schema", "section", "binding"]);
// The mark and the package are read only from the first parenthesised group of the line, which follows the name, so a
// `(new …)` in the description of the change cannot mark the thing new. `{ mark: "new" | "existing" | null, pkg }`.
function targetMark(c) {
  const open = c.what.indexOf("(");
  const before = open < 0 ? "" : c.what.slice(0, open);
  if (open < 0 || before.includes(" — ")) return { mark: null, pkg: null };
  const close = c.what.indexOf(")", open);
  const [first, ...rest] = c.what.slice(open + 1, close < 0 ? undefined : close).split(",");
  const word = first.trim().toLowerCase();
  const mark = ["new", "existing"].includes(word) ? word : null;
  return { mark, pkg: rest.join(",").trim() || null };
}
// The package a line names for matching it against what the run created: the marked group's package, or, for a line
// that leaves the mark out, a group holding one package name (`(UsrPkg)`). Only provenance reads the second form: an
// unmarked line is approved and reported by `targetMark` alone.
const PACKAGE_WORD = /^[A-Za-z_][\w.]*$/;
function provenancePackage(c) {
  const { mark, pkg } = targetMark(c);
  if (pkg || mark) return pkg;
  const open = c.what.indexOf("(");
  const close = c.what.indexOf(")", open);
  const group = close < 0 ? "" : c.what.slice(open + 1, close).trim();
  return PACKAGE_WORD.test(group) && !c.what.slice(0, open).includes(" — ") ? group : null;
}
// A line marked as writing something that already existed: every owned-kind line not marked `(new, …)`, so a line that
// leaves the mark out is held to a decision like an `existing` one rather than passing unclassified.
const isExistingTarget = (c) => OWNED_KINDS.has(c.kind) && targetMark(c).mark !== "new";
// A write to something the run did not create: marked existing, and not the run's own (`own`, set by `readStandChanges`).
// Every rule that holds a write to a decision reads this, never `isExistingTarget` alone.
const isForeignWrite = (c) => isExistingTarget(c) && !c.own;
// The mode an `import` line names in parentheses, or null.
function importMode(c) {
  const open = c.what.indexOf("(");
  const close = open < 0 ? -1 : c.what.indexOf(")", open);
  return close < 0 ? null : c.what.slice(open + 1, close).trim() || null;
}
// The object-wide kinds an add-on line maps to, as `--verify` names them.
export const ADD_ON_RELATED_PAGE = "related-page";
export const ADD_ON_ENTITY_RULES = "entity-rules";
// Page business rules live in the page's own body and apply on that page alone. On a page the run built or created they
// are listed among the stand changes and reach no other page, list or lookup of the object; on any other page they are
// a write to something the run did not create and stay with the add-ons that need the user's decision.
export const ADD_ON_PAGE_RULES = "page-rules";
// `[business] rule(s) [on|of]` from word `start` of an add-on line: the index of the word after it, or -1.
function afterRules(lower, start) {
  let i = lower[start] === "business" ? start + 1 : start;
  if (lower[i] !== "rule" && lower[i] !== "rules") return -1;
  i += 1;
  return lower[i] === "on" || lower[i] === "of" ? i + 1 : i;
}
// A word of an add-on line as a schema name: quotes and trailing punctuation dropped.
const nameOf = (word) => (word || "").replaceAll(/[^\w.]/g, "") || null;
// The object an `add-on` line names, and which kind of change it is: `RelatedPage <Entity> → <page>`,
// `entity [business] rule(s) [on|of] <Entity>`, `page [business] rule(s) [on|of] <page>`. Read word by word, so a line
// of any length costs one pass.
export function addOnTarget(c) {
  if (c.kind !== "add-on") return null;
  const words = c.what.split(" ").filter(Boolean);
  const lower = words.map((w) => w.toLowerCase());
  if (lower[0] === "relatedpage") {
    const arrow = lower.findIndex((w) => w === "→" || w === "->");
    const entity = nameOf(words[1]);
    return entity ? { kind: ADD_ON_RELATED_PAGE, entity, page: arrow > 0 ? nameOf(words[arrow + 1]) : null } : null;
  }
  const scope = lower[0];
  if (scope !== "entity" && scope !== "page") return null;
  const i = afterRules(lower, 1);
  const name = i < 0 ? null : nameOf(words[i]);
  if (!name) return null;
  return scope === "page" ? { kind: ADD_ON_PAGE_RULES, page: name } : { kind: ADD_ON_ENTITY_RULES, entity: name };
}
// An add-on line of page rules on a page the run built or created (`pageOnly`, set by `readStandChanges`): it changes
// that page alone, so it is no object-wide change and needs no decision.
export const isPageOnlyAddOn = (c) => Boolean(c.pageOnly);

// The operation a change's description opens with, by its verb; null when the first word is none of them.
const OPERATION_VERBS = new Map(Object.entries({
  add: ["add", "added", "adds", "insert", "inserted", "append", "appended"],
  change: ["change", "changed", "update", "updated", "edit", "edited", "modify", "modified", "rename", "renamed", "set"],
  replace: ["replace", "replaced", "rewrite", "rewrote", "rewritten", "overwrite", "overwrote", "overwritten"],
  remove: ["remove", "removed", "delete", "deleted", "drop", "dropped"],
}).flatMap(([op, verbs]) => verbs.map((v) => [v, op])));
function operationOf(c) {
  const at = c.what.indexOf(" — ");
  const first = at < 0 ? "" : c.what.slice(at + 3).trim().split(/\s+/)[0].toLowerCase();
  return OPERATION_VERBS.get(first.replaceAll(/[^a-z]/g, "")) || null;
}
// One JavaScript identifier, or a dotted path of them (`OrderStatus.Signed`, `enabled`).
const IDENTIFIER_PART = /^[A-Za-z_$][\w$]*$/;
const isIdentifier = (s) => s.length > 0 && s.split(".").every((part) => IDENTIFIER_PART.test(part));
// The members the change lists after its verb — items split at `,` and ` and `, ticks dropped — or null when the list
// is malformed: missing, or with an item that is not one identifier (`the formatDate function`, `X plus the flag`).
function membersOf(c) {
  const at = c.what.indexOf(" — ");
  const change = at < 0 ? "" : c.what.slice(at + 3).replaceAll(/\s+/g, " ").trim();
  const space = change.indexOf(" ");
  if (space < 0) return null;
  const list = change.slice(space + 1).replaceAll("`", "");
  const items = (list.endsWith(".") ? list.slice(0, -1) : list).split(",").flatMap((x) => x.split(" and ")).map((x) => x.trim());
  return items.every(isIdentifier) ? [...new Set(items)] : null;
}
// The name an owned-kind line writes: the words before its first parenthesised group, or before its description.
function targetName(c) {
  const open = c.what.indexOf("(");
  return (open < 0 ? c.what.split(" — ")[0] : c.what.slice(0, open)).replaceAll("`", "").replaceAll(/\s+/g, " ").trim();
}
const cleanPackage = (pkg) => pkg.replaceAll("`", "").trim();
// The `Approves:` addresses of an owned-kind line, one per member it writes: `write:<kind>:<name>@<package>:<operation>:
// <member>`, the name being `targetName`. Null when the line records no package or opens its change with no operation,
// and empty when its member list is malformed: such a write cannot be approved.
export function writeAddressesOf(c) {
  const name = targetName(c);
  const { pkg } = targetMark(c);
  const op = operationOf(c);
  if (!pkg || !op) return null;
  return (membersOf(c) || []).map((member) => `write:${c.kind}:${name}@${cleanPackage(pkg)}:${op}:${member}`);
}

// The identity an owned-kind line writes to — kind, name and package, compared without case — or null when it records no
// package.
function targetKey(c) {
  const pkg = provenancePackage(c);
  const name = targetName(c);
  return pkg && name ? `${c.kind}:${name}@${cleanPackage(pkg)}`.toLowerCase() : null;
}
// Where the run created what an `existing` line writes, or null when it did not: the first `(new)` line of the same kind,
// name and package (`created`, keyed by `targetKey`) when it stands in `worklog.md`, the same task or an earlier one
// (`at` is the task's position, -1 for `worklog.md`), else one of the plan's own pages (`planPages`, keyed the same way).
function createdWhere(c, key, created, planPages) {
  const first = created.get(key);
  if (first && (c.at < 0 || first.at <= c.at)) return first.where;
  return planPages.has(key) ? "a page the plan builds" : null;
}
// Every recorded change: the worklog's lines first, then each task's notes in task order. `recordedRefs(slot)`
// returns the decisions a line's decision slot cites that `decisions.md` records, each `{ ref, title, user, approves }` —
// `user` true for the user's own answer, `approves` the write address keys its `Approves:` line names; each change
// carries them as `refs`. `pages` are the plan's built pages (`{ schemaName, packageName }`). An `existing` line about
// something the run created carries `own`: where it was created.
export function readStandChanges(tasks, worklog = "", recordedRefs = () => [], { pages = [] } = {}) {
  const changes = [
    ...worklogFieldValues(worklog, STAND_CHANGE_FIELD).map((v) => ({ ...parseStandChange(v), at: -1, where: "`worklog.md`" })),
    ...(tasks || []).flatMap((t, at) => [...notesMarkers(t.notes, STAND_CHANGE_MARKER)].flatMap(([n, values]) => values.map((v) => ({
      ...parseStandChange(v), task: t, n, at, where: `[${cell(t.group || t.id)}](${enc(t.file)}), row ${n}` })))),
  ];
  const keys = changes.map((c) => (OWNED_KINDS.has(c.kind) ? targetKey(c) : null));
  const created = new Map();
  changes.forEach((c, i) => {
    if (keys[i] && targetMark(c).mark === "new" && !created.has(keys[i])) created.set(keys[i], c);
  });
  const planPages = new Set(pages.filter((p) => p?.schemaName && p.packageName)
    .map((p) => `schema:${p.schemaName}@${p.packageName}`.toLowerCase()));
  // The pages the run owns, by name alone since an add-on line names its page without a package, each with the position
  // it was created at: a built page from the start, a schema a `(new)` line created from that line's task on, so page
  // rules count as the run's own only on a page that existed as the run's own when they were written (`createdWhere`).
  const ownPageAt = new Map();
  const ownPage = (name, at) => {
    const key = name?.toLowerCase();
    const earliest = ownPageAt.get(key);
    if (key && (earliest === undefined || earliest > at)) ownPageAt.set(key, at);
  };
  pages.forEach((p) => ownPage(p?.schemaName, -Infinity));
  changes.forEach((c) => { if (c.kind === "schema" && targetMark(c).mark === "new") ownPage(targetName(c), c.at); });
  const isOwnPageRules = (c) => {
    const target = addOnTarget(c);
    const at = target?.kind === ADD_ON_PAGE_RULES ? ownPageAt.get(target.page.toLowerCase()) : undefined;
    return at !== undefined && (c.at < 0 || at <= c.at);
  };
  return changes.map((c, i) => ({ ...c, refs: c.decision ? recordedRefs(c.decision) : [],
    own: keys[i] && isExistingTarget(c) ? createdWhere(c, keys[i], created, planPages) : null,
    pageOnly: isOwnPageRules(c) }));
}
// The user's own answers a change cites.
export const userRefs = (c) => c.refs.filter((d) => d.user);
// The addresses of a write that no answer of the user's it cites approves: each member is approved on its own, so an
// answer about something else, the same name in another package, another operation, another member, or one refusing
// the write, approves nothing.
const unapprovedAddresses = (c) => (writeAddressesOf(c) || [])
  .filter((address) => !userRefs(c).some((d) => d.approves?.has(writeAddressKey(address))));
// The write stands: it names its members and the user's cited answers approve every one.
const isApproved = (c) => (writeAddressesOf(c) || []).length > 0 && !unapprovedAddresses(c).length;
// Why a write the user's cited answers do not approve stays open.
function unapprovedCell(c) {
  if (!userRefs(c).length) return "⛔ no decision of the user's";
  const addresses = writeAddressesOf(c);
  if (!addresses) return targetMark(c).pkg ? "⛔ the change does not open with its operation (add, change, replace or remove)" : "⛔ the package is not recorded";
  if (!addresses.length) return "⛔ the change does not list the members it writes (`added OrderStatus.Signed and enabled`)";
  return unapprovedAddresses(c).map((a) => `⛔ no answer of the user's approves \`${cell(a)}\``).join("<br>");
}
// The writes to something the run did not create that cite no answer of the user's approving them.
const undecidedExisting = (changes) => changes.filter((c) => isForeignWrite(c) && !isApproved(c));

// The blocking verdict reason: a write to something the run did not create stands only on the user's own answer whose
// `Approves:` line names that write.
export function standChangeReasons(changes) {
  const open = undecidedExisting(changes);
  return open.length ? [`${plural(open.length, "write")} to an existing schema, section record or binding the run did not create, without the user's recorded decision`
    + " — see Stand and configuration changes"] : [];
}

const decisionCell = (c) => {
  const cited = c.refs.map((d) => `**${cell(d.ref)}** — ${cell(d.title)}${d.user ? "" : " (not the user's answer)"}`);
  if (c.own) cited.push(`the run's own — created in ${c.own}; no decision needed`);
  else if (isForeignWrite(c) && !isApproved(c)) cited.push(unapprovedCell(c));
  return cited.length ? cited.join("<br>") : "no decision";
};
const changeCell = (c) => {
  if (c.kind === "import" && !importMode(c)) return `${cell(c.what)} — ⚠ mode not recorded`;
  if (isPageOnlyAddOn(c)) return `${cell(c.what)} — on this page only, not object-wide`;
  if (addOnTarget(c)?.kind === ADD_ON_PAGE_RULES) return `${cell(c.what)} — on a page this run did not build or create`;
  if (!OWNED_KINDS.has(c.kind)) return cell(c.what);
  const { mark, pkg } = targetMark(c);
  if (!mark) return `${cell(c.what)} — ⚠ not marked new or existing, read as existing`;
  if (!pkg) return `${cell(c.what)} — ⚠ package not recorded`;
  return cell(c.what);
};
// The result's section. Always present: a run that recorded nothing says so, and says what that does not prove.
export function standChangesSection(changes, { unread = null } = {}) {
  const L = ["", `## Stand and configuration changes (${changes.length})`, "",
    "Every package install or update, compile, restart and schema import of this run, and every schema, section"
      + " registration row, data binding or add-on it wrote outside the pages the plan builds, with the package each"
      + " lives in, as the task notes (`Stand change (row N):`) and `worklog.md`"
      + " (`Stand change:`) record them. A change made without its line is not listed here."];
  if (unread) L.push("", `\`worklog.md\` was not read (${cell(unread)}), so the changes recorded there are not listed; only the task notes were read.`);
  if (!changes.length) {
    L.push("", unread ? "No task note records a change." : "No task note and no `worklog.md` line records a change.");
    return L;
  }
  const sorted = [...changes].sort((a, b) => KIND_RANK.get(a.kind) - KIND_RANK.get(b.kind));
  const tally = new Map();
  for (const c of sorted) tally.set(c.kind, (tally.get(c.kind) || 0) + 1);
  const counts = [...tally].map(([k, n]) => plural(n, KINDS.get(k).one, KINDS.get(k).many));
  const blocked = undecidedExisting(changes).length;
  L.push("", counts.join(" · ") + ".");
  const own = changes.filter((c) => c.own).length;
  if (own) L.push("", `${plural(own, "write")} to a schema, section record or binding this run created — the run's own work, no decision needed.`);
  if (blocked) L.push("", `**${plural(blocked, "write")} to an existing schema, section record or binding the run did not create, without the user's recorded decision** — a page`
    + " or process of the customer's that uses it changes too. Ask the user and record their answer with an `Approves:` line"
    + " naming the write, its package, its operation and each member it writes (`write:schema:<Name>@<Package>:add:<Member>`),"
    + " or undo the write.");
  L.push("", "| # | Kind | Change | Recorded in | Decision |", "| --- | --- | --- | --- | --- |");
  sorted.forEach((c, i) => L.push(`| ${i + 1} | ${KINDS.get(c.kind).label} | ${changeCell(c)} | ${c.where} | ${decisionCell(c)} |`));
  return L;
}
