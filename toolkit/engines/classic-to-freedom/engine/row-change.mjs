// A page that recalculates when a row of one of its details changes.
//
// A Classic page is told about every saved, added or deleted row of a detail through `onDetailChanged`, and through the
// `subscriber` of the detail, and typically recalculates a total there. A Freedom UI page gets an event for the row too:
// `crt.HandleModelEventRequest`, sent to the page that shows the list with the list's data source as `modelName`. The
// platform sends no event for rows deleted with the list's toolbar and for rows edited in the list itself: the page
// handles the requests that do it. A reload of the list tells of none of them. So the plan names each detail the
// Classic page reacts to, the built page owes these handlers, and the run owes a live check of the actions.
//
// Pure functions: no I/O.

import { calleePath, childNodesOf, isFnNode, literalString, literalStrings, propValue, staticPropKey } from "./engine.mjs";
import { pageCodeOf } from "./process-completion.mjs";
import { code, isStr, plainObject, DONE, MISSING, VERIFY } from "./process-page.mjs";
import { handlerEntriesByRequest } from "../../_page-quality/engine/bundle.mjs";
import { moduleCallsIn, walkModuleCalls } from "../../_page-quality/engine/modulewalk.mjs";
import { codeOnly, IDENT, NOT_IN_WORD, reEsc } from "../../_page-quality/engine/sourcetext.mjs";

const EVENT_REQUEST = "crt.HandleModelEventRequest";
const DELETE_REQUEST = "crt.DeleteRecordsRequest";
const SAVE_ROWS_REQUEST = "crt.SaveRecordsRequest";
const SAVE_PAGE_REQUEST = "crt.SaveRecordRequest";
const UNSAVED = "HasUnsavedData";
const CLASSIC_HOOK = "onDetailChanged";
const ACTIONS = Object.freeze(["change", "add", "delete"]);
const EDIT_IN_LIST = "editInList";
const RECIPE = "`classic-to-freedom-mapping.md` → *A detail row changes*";

// ---- what the Classic code reacts to ---------------------------------------------------------------------------------

// A set of details: `names` — these; `names: null` — every one but those in `except`.
const ANY = Object.freeze({ names: null, except: [] });
const only = (names) => ({ names, except: [] });
const allBut = (except) => ({ names: null, except });
function both(a, b) {
  if (!a.names && !b.names) return allBut([...a.except, ...b.except]);
  const [listed, other] = a.names ? [a, b] : [b, a];
  return only(listed.names.filter((n) => (other.names ? other.names.includes(n) : !other.except.includes(n))));
}
function either(a, b) {
  if (a.names && b.names) return only([...a.names, ...b.names]);
  if (!a.names && !b.names) return allBut(a.except.filter((n) => b.except.includes(n)));
  const [listed, other] = a.names ? [a, b] : [b, a];
  return allBut(other.except.filter((n) => !listed.names.includes(n)));
}
// The two ways past a `try` or a branch: null is a way that ends the hook.
const joined = (a, b) => (a && b ? either(a, b) : a || b);
// What a condition says: the details it can hold for (`yes`) and those it can fail for (`no`). Any detail can do both
// when the condition does not ask which detail it is.
const UNKNOWN = Object.freeze({ yes: ANY, no: ANY });
const negated = ({ yes, no }) => ({ yes: no, no: yes });

// What the page can read from the hook's parameter to tell the detail, and where the change set keeps it.
const DETAIL_KEYS = new Map([["schemaName", "detailSchema"], ["entitySchemaName", "entity"], ["detailName", "element"]]);
// The statements the reader follows; it looks for them inside every other node.
const FOLLOWED = new Set(["BlockStatement", "ReturnStatement", "ThrowStatement", "BreakStatement", "ContinueStatement", "IfStatement",
  "SwitchStatement", "TryStatement", "VariableDeclaration"]);

const unwrapped = (node) => (node?.type === "ChainExpression" ? node.expression : node);
const boundName = (node) => (node?.type === "AssignmentPattern" ? node.left : node)?.name;

// Reads one hook body: every call it makes on the page, with the details it is made for.
class HookReader {
  calls = [];
  callsParent = false;
  // The variables that hold the hook's parameter, and the page (`var self = this`).
  detailVars = new Set();
  pageVars = new Set(["this"]);
  // A variable → what it tells about the detail, a value of `DETAIL_KEYS`.
  keyVars = new Map();
  // Where the `break`s of the open `switch` leave it.
  breaks = [];
  // Whether the calls being read are part of a condition.
  asking = false;
  constructor(fn, details) {
    this.details = details;
    this.body = fn.body;
    this.bind(fn.params[0]);
  }
  bind(pattern) {
    if (pattern?.type === "Identifier") this.detailVars.add(pattern.name);
    for (const p of pattern?.type === "ObjectPattern" ? pattern.properties : []) {
      const key = DETAIL_KEYS.get(staticPropKey(p));
      if (key) this.keyVars.set(boundName(p.value), key);
    }
  }
  read() {
    if (this.body.type === "BlockStatement") this.block(this.body.body, ANY);
    else this.expression(this.body, ANY);
    return this;
  }
  isDetail(node) {
    return node?.type === "Identifier" && this.detailVars.has(node.name);
  }
  // What an expression tells about the detail, undefined when nothing.
  keyOf(raw) {
    const node = unwrapped(raw);
    if (node?.type === "Identifier") return this.keyVars.get(node.name);
    if (node?.type !== "MemberExpression" || !this.isDetail(node.object)) return undefined;
    return DETAIL_KEYS.get(node.computed ? literalString(node.property) : node.property.name);
  }
  // `key` is one of `values`. A detail whose `key` is not known can be either.
  oneOf(key, values) {
    if (!key || !values.length) return UNKNOWN;
    const named = (test) => this.details.filter((d) => test(d[key])).map((d) => d.detailSchema);
    return { yes: only(named((v) => !v || values.includes(v))), no: allBut(named((v) => values.includes(v))) };
  }
  condition(raw) {
    const test = unwrapped(raw);
    if (test?.type === "UnaryExpression" && test.operator === "!") return negated(this.condition(test.argument));
    if (test?.type === "LogicalExpression") return this.compound(test);
    if (test?.type === "BinaryExpression") return this.comparison(test);
    if (test?.type === "CallExpression" && test.callee.type === "MemberExpression" && test.callee.object.type === "ArrayExpression"
      && test.callee.property.name === "includes") return this.oneOf(this.keyOf(test.arguments[0]), literalStrings(test.callee.object));
    return UNKNOWN;
  }
  compound({ operator, left, right }) {
    const [a, b] = [this.condition(left), this.condition(right)];
    if (operator === "&&") return { yes: both(a.yes, b.yes), no: either(a.no, b.no) };
    return operator === "||" ? { yes: either(a.yes, b.yes), no: both(a.no, b.no) } : UNKNOWN;
  }
  comparison({ operator, left, right }) {
    const [name, value] = this.keyOf(left) ? [left, right] : [right, left];
    const equal = this.oneOf(this.keyOf(name), literalStrings(value));
    if (["===", "=="].includes(operator)) return equal;
    return ["!==", "!="].includes(operator) ? negated(equal) : UNKNOWN;
  }
  // Runs the statements in order; the answer is the scope of what follows them, null when nothing does.
  block(statements, scope) {
    let rest = scope;
    for (const statement of statements) {
      if (!rest) return null;
      rest = this.statement(statement, rest);
    }
    return rest;
  }
  statement(node, scope) {
    switch (node.type) {
      case "BlockStatement": return this.block(node.body, scope);
      case "ReturnStatement": this.expression(node.argument, scope); return null;
      case "BreakStatement": this.breaks.push(scope); return null;
      case "ThrowStatement": case "ContinueStatement": return null;
      case "IfStatement": return this.branch(node, scope);
      case "SwitchStatement": return this.cases(node, scope);
      case "TryStatement": return this.attempt(node, scope);
      case "VariableDeclaration": this.declarations(node, scope); return scope;
      default: this.expression(node, scope); return scope;
    }
  }
  // The calls a condition makes; one that only asks the page something is no reaction.
  tested(test, scope) {
    const outer = this.asking;
    this.asking = true;
    this.expression(test, scope);
    this.asking = outer;
  }
  branch({ test, consequent, alternate }, scope) {
    this.tested(test, scope);
    const { yes, no } = this.condition(test);
    const outer = both(scope, no);
    return joined(this.statement(consequent, both(scope, yes)), alternate ? this.statement(alternate, outer) : outer);
  }
  attempt({ block, handler, finalizer }, scope) {
    const after = joined(this.block(block.body, scope), handler ? this.block(handler.body.body, scope) : null);
    return finalizer && !this.block(finalizer.body, scope) ? null : after;
  }
  cases({ discriminant, cases }, scope) {
    this.tested(discriminant, scope);
    const key = this.keyOf(discriminant);
    const outerBreaks = this.breaks;
    this.breaks = [];
    const tests = cases.map(({ test }) => (test ? this.oneOf(key, literalStrings(test)) : null));
    const unnamed = tests.filter(Boolean).reduce((rest, { no }) => both(rest, no), scope);
    let open = null;
    cases.forEach(({ consequent }, i) => {
      open = this.block(consequent, joined(open, tests[i] ? both(scope, tests[i].yes) : unnamed));
    });
    const ways = [...this.breaks, open, tests.includes(null) ? null : unnamed];
    this.breaks = outerBreaks;
    return ways.reduce((after, way) => joined(after, way), null);
  }
  declarations({ declarations }, scope) {
    for (const { id, init } of declarations) {
      const key = this.keyOf(init);
      if (this.isDetail(init)) this.bind(id);
      else if (key && id.type === "Identifier") this.keyVars.set(id.name, key);
      else if (init?.type === "ThisExpression" && id.type === "Identifier") this.pageVars.add(id.name);
      else this.expression(init, scope);
    }
  }
  expression(node, scope) {
    if (!node) return;
    if (FOLLOWED.has(node.type)) this.statement(node, scope);
    else if (node.type === "ConditionalExpression") this.branch(node, scope);
    else if (node.type === "LogicalExpression" && node.operator !== "??") {
      const { yes, no } = this.condition(node.left);
      this.tested(node.left, scope);
      this.expression(node.right, both(scope, node.operator === "&&" ? yes : no));
    } else {
      if (node.type === "CallExpression") this.call(node, scope);
      for (const child of childNodesOf(node)) this.expression(child, scope);
    }
  }
  call(node, scope) {
    const [base, ...path] = (calleePath(node.callee) || "").split(".");
    if (!path.length || !this.pageVars.has(base)) return;
    const name = path.join(".");
    if (name === "callParent") this.callsParent = true;
    else if (!NO_REACTION.test(name) && !(this.asking && QUESTION.test(name))) this.calls.push({ name, scope });
  }
}
// Calls that read or prepare something and change nothing on the page.
const NO_REACTION = /^(?:get|getLookupValue|Ext\..+|Terrasoft\..+|log|is[A-Z]\w*)$/;
const QUESTION = /^(?:get|has|can|should)[A-Z]\w*$/;

// The hook's calls, the effective layer first, down to the one that does not call the layer below it.
function hookCalls(bodies, details) {
  const calls = [];
  for (const fn of bodies) {
    const reading = new HookReader(fn, details).read();
    calls.push(...reading.calls);
    if (!reading.callsParent) return { calls, reachesBase: false };
  }
  return { calls, reachesBase: true };
}
// `details: { X: { subscriber } }` → X's reaction: the method it names, or the calls of its function.
function subscriberCalls(node) {
  if (isFnNode(node)) return new HookReader({ ...node, params: [] }, []).read().calls.map((c) => c.name);
  const method = literalString(propValue(node, "methodName"));
  return method ? [method] : [];
}
function subscribersOf(layerDetails) {
  const byKey = new Map();
  for (const details of layerDetails) {
    for (const p of details?.properties || []) {
      const subscriber = propValue(p.value, "subscriber");
      if (subscriber) byKey.set(staticPropKey(p), subscriberCalls(subscriber));
    }
  }
  return byKey;
}

// The details whose changed rows the page's own code reacts to: `[{ schema, entity, any, calls }]`. `layers` —
// the page's schemas from the base up; `details` — the details the page shows. `any` marks a detail the page reacts to
// only because it reacts to every one.
export function rowChangesOf(layers, details) {
  if (!details.length) return [];
  const page = pageCodeOf(layers);
  const { calls, reachesBase } = hookCalls((page.methods.get(CLASSIC_HOOK) || []).filter(isFnNode), details);
  const subscribers = reachesBase ? subscribersOf(page.details) : new Map();
  return details.flatMap(({ element, detailSchema, entity }) => {
    const own = calls.filter(({ scope }) => (scope.names ? scope.names.includes(detailSchema) : !scope.except.includes(detailSchema)));
    const subscribed = subscribers.get(element) || [];
    const names = [...new Set([...own.map((c) => c.name), ...subscribed])];
    const any = !subscribed.length && own.every((c) => !c.scope.names && !c.scope.except.length);
    return names.length ? [{ schema: detailSchema, entity: entity || null, any, calls: names }] : [];
  });
}
// The details of the change set, the ones that became a standard Freedom feature included. A detail that awaits its
// placement is not built, so nothing on the page can react to it.
export const detailsShown = (changeSet) => [...(changeSet?.details || []),
  ...(changeSet?.standardFeatures || []).map((f) => ({ element: f.detailKey, detailSchema: f.classicDetail, entity: f.entity, unplaced: f.unplaced }))]
  .filter((d) => !d.unplaced);

// ---- what the plan says and the page owes ----------------------------------------------------------------------------

const codes = (names, esc) => names.map((n) => code(esc(n))).join(", ");
// The page's reactions, those to every detail as one: `[{ schemas, entities, key, calls }]`. `entities` names an object
// once for each detail over it the page reacts to: each of them is a list of its own.
function reactionsOf(changes) {
  const byKey = new Map();
  for (const { any, schema, entity, calls } of changes) {
    const key = any ? "any" : schema;
    const reaction = byKey.get(key) || { key, schemas: new Set(), own: new Set(), calls: new Set() };
    reaction.schemas.add(schema);
    reaction.own.add(entity);
    calls.forEach((c) => reaction.calls.add(c));
    byKey.set(key, reaction);
  }
  return [...byKey.values()].map(({ key, schemas, own, calls }) => ({ key, schemas: [...schemas], calls: [...calls],
    entities: changes.map((c) => c.entity).filter((entity) => own.has(entity)) }));
}
const subjectOf = (r, esc) => (r.key === "any" ? `any of ${codes(r.schemas, esc)}` : code(esc(r.schemas[0])));

// The plan's section, over every page of the run that reacts to a detail: `pages` — `[{ label, found }]`.
export function rowChangePlanLines(pages, esc) {
  if (!pages.length) return [];
  return ["### Pages that recalculate when a row of a list changes",
    `Classic tells the page about each saved, added or deleted row (${code(CLASSIC_HOOK)}, or the detail's ${code("subscriber")}). The Freedom page handles ${code(EVENT_REQUEST)} for the list's data source and ${code(DELETE_REQUEST)} for the list's toolbar, a list edited in place also ${code(SAVE_ROWS_REQUEST)} and ${code(SAVE_PAGE_REQUEST)}, and the run checks each action live (${RECIPE}):`,
    ...pages.flatMap(({ label, found }) => reactionsOf(found).map((r) =>
      `- ${esc(label)}: a changed row of ${subjectOf(r, esc)} calls ${codes(r.calls, esc)} in ${code(CLASSIC_HOOK)} or a ${code("subscriber")}`)),
    ""];
}

export function rowChangeRows(changes, pageKey, esc) {
  return reactionsOf(changes).flatMap((r) => {
    const evidence = `rowChange:${pageKey}:${r.key}`;
    return [
      { deliverableId: `row-change:${r.key}`, label: `[row change] the page reacts to a changed row of ${subjectOf(r, esc)}, as Classic does in ${codes(r.calls, esc)}`,
        vk: { type: "rowchange", entities: r.entities } },
      { deliverableId: `row-change-check:${r.key}`, label: `[row change] live check: add a row of ${subjectOf(r, esc)}, change and delete that row, and read the recalculated value from the page and from the database`,
        vk: { type: "rowchangecheck", evidence, entities: r.entities, recordedBy: "builder",
          what: `a row of ${subjectOf(r, esc)} added for this check, that row changed on its page, deleted with the list's toolbar and, when the list is edited in place, changed there: \`{ "attribute": "<the value checked>", "change" / "add" / "delete" / "${EDIT_IN_LIST}": { "before", "expected", "page", "database" } }\`` } },
    ];
  });
}

// ---- the plan-vs-built rows ------------------------------------------------------------------------------------------

const open = (text) => [VERIFY, text, "unverified"];
const quoted = (quote) => String.raw`${quote}(?:[^${quote}\\]|\\.)*${quote}`;
const STRINGS = ['"', "'", "`"].map(quoted).join("|");
const NOT_CODE = new RegExp(String.raw`(${STRINGS})|/\*[\s\S]*?\*/|//[^\n]*`, "g");
const withoutComments = (source) => source.replace(NOT_CODE, (_match, text) => text ?? " ");
// What the handlers of a request run: their own code and that of every module function they reach.
function handlerCode(bodies, ctx) {
  const sources = [...bodies];
  const { missing } = walkModuleCalls(ctx, bodies.flatMap((b) => moduleCallsIn(codeOnly(b), ctx.aliases)), (_module, _fn, reached) => {
    sources.push(...(reached || []));
    return false;
  });
  return { text: withoutComments(sources.join("\n")), missing };
}
// The properties that name a data source in a request or in the page's config: such a key means no particular list.
const PLATFORM_KEYS = new Set(["modelName", "dataSourceName", "itemsAttributeName", "dataSource", "name", "path", "type"]);
// The names the filed modules give the string `value`: `const ITEMS = "ItemsDS"`, and a property that hands it on.
function namesOfValue(value, ctx) {
  const text = withoutComments([...ctx.modules.values()].join("\n"));
  const literal = String.raw`["'\`]${reEsc(value)}["'\`]`;
  return [...text.matchAll(new RegExp(String.raw`(${IDENT})\s*[=:]\s*${literal}`, "g"))].map((m) => m[1]).filter((name) => !PLATFORM_KEYS.has(name));
}
const saysWord = (text, word) => new RegExp(String.raw`${NOT_IN_WORD}${reEsc(word)}(?![\w$])`).test(text);
const saysValue = (text, source, ctx) => [source, ...namesOfValue(source, ctx)].some((word) => saysWord(text, word));

// The page's data sources over one of the objects, the page's own record left out.
function listSources(ctx, entities) {
  const model = plainObject(ctx.page?.modelConfig);
  return Object.entries(plainObject(model.dataSources)).filter(([name, source]) => name !== (model.primaryDataSourceName || "PDS")
    && entities.includes(plainObject(source?.config).entitySchemaName)).map(([name]) => name);
}

// The attributes of the page's lists over `sources` whose rows are edited in the list itself.
function listsEditedInPlace(ctx, sources) {
  return (ctx.ops || []).filter((o) => o.editable && isStr(o.items)).map((o) => o.items.replace(/^\$/, ""))
    .filter((name) => sources.includes(ctx.vmAttributes?.[name]?.modelConfig?.path));
}
// The changes the platform sends no event for: `[{ request, by, says }]` — the request that makes the change, how the
// user makes it, and the words one of which its handler has to say.
function changesWithoutEvent(ctx, sources) {
  const edited = listsEditedInPlace(ctx, sources);
  return [{ request: DELETE_REQUEST, by: "a row deleted with the list's toolbar", says: sources },
    ...(edited.length ? [{ request: SAVE_ROWS_REQUEST, by: "a row edited in the list and saved there", says: edited },
      { request: SAVE_PAGE_REQUEST, by: "a row edited in the list and saved with the page", says: [UNSAVED] }] : [])];
}
const unfiledNote = ([module], esc) => (module ? `; the handler reaches module ${code(esc(module))}, whose source is not filed — add it as \`reads/modules/${esc(module)}.js\`` : "");
// What is missing for one change without an event, null when a handler answers it.
function unanswered({ request, by, says }, entries, ctx, esc) {
  const { text, missing } = handlerCode(entries.get(request) || [], ctx);
  if (says.some((word) => saysValue(text, word, ctx))) return null;
  return `${by} sends no event, and no handler of ${code(request)} names ${codes(says, esc)}${unfiledNote(missing, esc)}`;
}

function resolveRowChangeVk(vk, ctx, { absentEntry, esc }) {
  if (ctx.entryAbsent) return absentEntry(ctx, "the handler of a changed row");
  if (ctx.page === false) return [MISSING, "the page is reported as NOT BUILT, so it reacts to nothing", "missing"];
  if (ctx._handlerEntries === undefined) ctx._handlerEntries = handlerEntriesByRequest(ctx.handlersSrc);
  const entries = ctx._handlerEntries;
  if (!entries) return open("the handler of a changed row not checked: the page entry carries no readable `handlers` — pass get-page's bundle whole");
  const sources = listSources(ctx, vk.entities);
  const wanted = sources.length ? codes(sources, esc) : `a list over ${codes([...new Set(vk.entities)].filter(Boolean), esc) || "the detail's object"}`;
  const bodies = entries.get(EVENT_REQUEST) || [];
  if (!bodies.length) return open(`no handler of ${code(EVENT_REQUEST)} for ${wanted} — a reload of the list does not tell a changed row, and a comparison with the remembered list misses a row edited in place; add the handler (${RECIPE})`);
  const { text, missing } = handlerCode(bodies, ctx);
  const unfiled = unfiledNote(missing, esc);
  if (!sources.length) return open(`the page's \`modelConfig\` carries no data source for ${wanted}, so the handler was not matched to it`);
  if (!saysWord(text, "modelName")) return open(`the handler of ${code(EVENT_REQUEST)} does not look at ${code("modelName")}: it also runs for the page's own record, and writing the total calls it again — answer ${wanted} only${unfiled}`);
  // The lists of each object: as many of them have to be answered as details over it react, or all when the page has
  // fewer. An object without a list has nothing to answer.
  const lists = [...new Set(vk.entities)].map((entity) => ({ of: listSources(ctx, [entity]), details: vk.entities.filter((e) => e === entity).length }))
    .filter((l) => l.of.length).map((l) => ({ ...l, answered: l.of.filter((s) => saysValue(text, s, ctx)) }));
  const silent = lists.filter((l) => l.answered.length < Math.min(l.details, l.of.length)).flatMap((l) => l.of.filter((s) => !l.answered.includes(s)));
  if (silent.length) return open(`the handler of ${code(EVENT_REQUEST)} does not name ${codes(silent, esc)} (${RECIPE})${unfiled}`);
  const left = new Set(lists.flatMap(({ answered }) => changesWithoutEvent(ctx, answered)).map((change) => unanswered(change, entries, ctx, esc)).filter(Boolean));
  if (left.size) return open(`${[...left].join("; ")} (${RECIPE})`);
  return [DONE, `the page's handlers answer every change of a row of ${codes(lists.flatMap((l) => l.answered), esc)}`, "ok"];
}

const known = (v) => v !== undefined && v !== null && v !== "";
const same = (a, b) => String(a) === String(b);
// What is wrong with one action of the record: `{ open }`, `{ failed }`, or nothing; `{ ruledOut }` when it does not apply.
// The edit in the list is asked for only when the page offers it, so it cannot be ruled out.
function actionProblem(action, record) {
  const r = plainObject(record?.[action]);
  if (isStr(r.notApplicable) && action !== EDIT_IN_LIST) return { ruledOut: true };
  if (!["before", "expected", "page", "database"].every((k) => known(r[k]))) return { open: action };
  if (!same(r.page, r.database)) return { failed: `${action}: the page shows ${r.page}, the database holds ${r.database}` };
  if (!same(r.expected, r.database)) return { failed: `${action}: the rows give ${r.expected}, the page and the database hold ${r.database}` };
  return same(r.before, r.database) ? { failed: `${action}: the value stayed ${r.before}` } : {};
}
function resolveRowChangeCheckVk(vk, ctx, { esc }) {
  const record = plainObject(ctx.root?.reachability?.[vk.evidence]);
  const actions = listsEditedInPlace(ctx, listSources(ctx, vk.entities)).length ? [...ACTIONS, EDIT_IN_LIST] : ACTIONS;
  const shape = `record it in ${code("recorded.json")} under ${code(esc(vk.evidence))}: the ${code("attribute")} checked, and for ${actions.map(code).join(", ")} the value ${code("before")}, the value ${code("expected")} from the rows, then the one on the ${code("page")} and in the ${code("database")}, or ${code("notApplicable")} with the reason`;
  const problems = actions.map((a) => actionProblem(a, record));
  const failed = problems.map((p) => p.failed).filter(Boolean);
  if (failed.length) return [MISSING, esc(failed.join("; ")), "missing"];
  const left = problems.map((p) => p.open).filter(Boolean);
  if (left.length) return open(`not checked live: ${left.join(", ")} — make each one the first action after opening the page, and ${shape}`);
  if (!isStr(record.attribute)) return open(`the record names no ${code("attribute")} — ${shape}`);
  if (problems.every((p) => p.ruledOut)) return open(`every action is recorded as not applicable, so nothing was checked — ${shape}`);
  return [DONE, `${code(esc(record.attribute))} was recalculated on the page and in the database after each action`, "ok"];
}
export const ROW_CHANGE_VK_RESOLVERS = Object.freeze([["rowchange", resolveRowChangeVk], ["rowchangecheck", resolveRowChangeCheckVk]]);
