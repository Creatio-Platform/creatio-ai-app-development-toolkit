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

import { calleePath, childNodesOf, isFnNode, schemaNodesOf, staticPropKey } from "./engine.mjs";
import { isPlatformPage } from "./process-completion.mjs";
import { code, isStr, plainObject, DONE, MISSING, VERIFY } from "./process-page.mjs";
import { handlerEntriesByRequest } from "../../_page-quality/engine/bundle.mjs";
import { moduleCallsIn, walkModuleCalls } from "../../_page-quality/engine/modulewalk.mjs";
import { codeOnly, reEsc } from "../../_page-quality/engine/sourcetext.mjs";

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

// The details a condition lets through: `names` — these; `names: null` — any; `except` — any but these.
const ANY = Object.freeze({ names: null, except: [] });
const only = (names) => ({ names, except: [] });
function both(a, b) {
  const except = [...a.except, ...b.except];
  if (!a.names && !b.names) return { names: null, except };
  const names = a.names && b.names ? a.names.filter((n) => b.names.includes(n)) : a.names || b.names;
  return only(names.filter((n) => !except.includes(n)));
}
const either = (a, b) => (a.names && b.names ? only([...a.names, ...b.names]) : ANY);
function not(scope) {
  if (scope.names) return { names: null, except: scope.names };
  return scope.except.length ? only(scope.except) : ANY;
}

const literalOf = (node) => (node?.type === "Literal" && isStr(node.value) ? node.value : null);
const unwrapped = (node) => (node?.type === "ChainExpression" ? node.expression : node);

// Reads one hook body: every call it makes on the page, with the details it is made for.
class HookReader {
  constructor(fn) {
    const [param] = fn.params;
    this.detail = param?.type === "Identifier" ? param.name : null;
    // The variables that hold a name of the detail: taken off the parameter, or assigned from it.
    this.nameVars = new Set((param?.type === "ObjectPattern" ? param.properties : []).map((p) => p.value?.name).filter(Boolean));
    this.calls = [];
    this.callsParent = false;
    this.body = fn.body;
  }
  read() {
    if (this.body.type === "BlockStatement") this.block(this.body.body, ANY);
    else this.expression(this.body, ANY);
    return this;
  }
  isDetailName(raw) {
    const node = unwrapped(raw);
    if (node?.type === "Identifier") return this.nameVars.has(node.name);
    return node?.type === "MemberExpression" && node.object.type === "Identifier" && node.object.name === this.detail;
  }
  // The details `test` holds for; ANY when it says nothing about the detail.
  scopeOf(raw) {
    const test = unwrapped(raw);
    if (test?.type === "UnaryExpression" && test.operator === "!") return not(this.scopeOf(test.argument));
    if (test?.type === "LogicalExpression") {
      const join = test.operator === "&&" ? both : either;
      return join(this.scopeOf(test.left), this.scopeOf(test.right));
    }
    if (test?.type === "BinaryExpression") return this.comparison(test);
    if (test?.type === "CallExpression" && test.callee.type === "MemberExpression" && test.callee.object.type === "ArrayExpression"
      && this.isDetailName(test.arguments[0])) return only(test.callee.object.elements.map(literalOf).filter(Boolean));
    return ANY;
  }
  comparison({ operator, left, right }) {
    const pair = [[left, right], [right, left]].find(([name, value]) => this.isDetailName(name) && literalOf(value));
    if (!pair) return ANY;
    const scope = only([literalOf(pair[1])]);
    if (["===", "=="].includes(operator)) return scope;
    return ["!==", "!="].includes(operator) ? not(scope) : ANY;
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
      case "ThrowStatement": case "BreakStatement": return null;
      case "IfStatement": return this.branch(node, scope);
      case "SwitchStatement": this.cases(node, scope); return scope;
      case "VariableDeclaration": this.declarations(node, scope); return scope;
      default: this.expression(node, scope); return scope;
    }
  }
  branch({ test, consequent, alternate }, scope) {
    const holds = this.scopeOf(test);
    const inner = both(scope, holds);
    // A test that says nothing about the detail may go either way, whatever it leaves out.
    const outer = holds === ANY ? scope : both(scope, not(holds));
    const after = this.statement(consequent, inner);
    const otherwise = alternate ? this.statement(alternate, outer) : outer;
    if (after && otherwise) return scope;
    return after || otherwise;
  }
  cases({ discriminant, cases }, scope) {
    const onDetail = this.isDetailName(discriminant);
    const named = cases.map((c) => literalOf(c.test)).filter(Boolean);
    let open = [];
    for (const { test, consequent } of cases) {
      const own = test ? only([literalOf(test)].filter(Boolean)) : not(only(named));
      open.push(onDetail ? both(scope, own) : scope);
      for (const each of consequent.length ? open : []) this.block(consequent, each);
      if (consequent.some((s) => ["BreakStatement", "ReturnStatement"].includes(s.type))) open = [];
    }
  }
  declarations({ declarations }, scope) {
    for (const { id, init } of declarations) {
      if (id.type === "Identifier" && init && this.isDetailName(init)) this.nameVars.add(id.name);
      else this.expression(init, scope);
    }
  }
  expression(node, scope) {
    if (!node) return;
    if (node.type === "LogicalExpression" && node.operator === "&&") {
      this.expression(node.right, both(scope, this.scopeOf(node.left)));
      return;
    }
    if (node.type === "ConditionalExpression") {
      this.branch(node, scope);
      return;
    }
    if (node.type === "CallExpression") this.call(node, scope);
    for (const child of childNodesOf(node)) this.expression(child, scope);
  }
  call(node, scope) {
    const path = calleePath(node.callee) || "";
    if (path === "this.callParent") this.callsParent = true;
    else if (path.startsWith("this.") && !NO_REACTION.test(path)) this.calls.push({ name: path.split(".").slice(1).join("."), scope });
  }
}
// Calls that read or prepare something and change nothing on the page.
const NO_REACTION = /^this\.(?:get|getLookupValue|Ext\..+|Terrasoft\..+|log|is[A-Z]\w*)$/;

// The hook's readings, the effective layer first, down to the one that does not call the layer below it.
function hookReadings(bodies) {
  const readings = [];
  for (const fn of bodies) {
    const reading = new HookReader(fn).read();
    readings.push(reading);
    if (!reading.callsParent) return { readings, reachesBase: false };
  }
  return { readings, reachesBase: true };
}
const property = (node, key) => node?.properties?.find((p) => staticPropKey(p) === key)?.value ?? null;
// `details: { X: { subscriber } }` → X's reaction: the method it names, or the calls of its function.
function subscriberCalls(node) {
  if (isFnNode(node)) return new HookReader({ ...node, params: [] }).read().calls.map((c) => c.name);
  const method = literalOf(property(node, "methodName"));
  return method ? [method] : [];
}
function subscribersOf(pages) {
  const byKey = new Map();
  for (const { details } of pages) {
    for (const p of details?.properties || []) {
      const subscriber = property(p.value, "subscriber");
      if (subscriber) byKey.set(staticPropKey(p), subscriberCalls(subscriber));
    }
  }
  return byKey;
}

// The details whose changed rows the page's own code reacts to: `[{ element, schema, entity, any, calls }]`. `layers` —
// the page's schemas from the base up; `details` — the details the page shows. `any` marks a detail the page reacts to
// only because it reacts to every one.
export function rowChangesOf(layers, details) {
  const pages = (layers || []).filter((l) => typeof l?.src === "string" && !isPlatformPage(l.moduleName)).map((l) => schemaNodesOf(l.src)).filter(Boolean);
  const bodies = pages.map((p) => p.methods.get(CLASSIC_HOOK)).filter(isFnNode).reverse();
  const { readings, reachesBase } = hookReadings(bodies);
  const calls = readings.flatMap((r) => r.calls);
  const subscribers = reachesBase ? subscribersOf(pages) : new Map();
  return details.flatMap(({ element, detailSchema, entity }) => {
    const own = calls.filter(({ scope }) => (scope.names ? scope.names.includes(detailSchema) : !scope.except.includes(detailSchema)));
    const subscribed = subscribers.get(element) || [];
    const names = [...new Set([...own.map((c) => c.name), ...subscribed])];
    const any = !subscribed.length && own.every((c) => !c.scope.names && !c.scope.except.length);
    return names.length ? [{ element, schema: detailSchema, entity: entity || null, any, calls: names }] : [];
  });
}
// The details of the change set, the ones that became a standard Freedom feature included.
export const detailsShown = (changeSet) => [...(changeSet?.details || []),
  ...(changeSet?.standardFeatures || []).map((f) => ({ element: f.element ?? f.classicDetail, detailSchema: f.classicDetail, entity: f.entity }))];

// ---- what the plan says and the page owes ----------------------------------------------------------------------------

const codes = (names, esc) => names.map((n) => code(esc(n))).join(", ");
// The page's reactions, those to every detail as one: `[{ schemas, entities, key, calls }]`.
function reactionsOf(changes) {
  const named = changes.filter((c) => !c.any).map((c) => ({ key: c.schema, schemas: [c.schema], entities: [c.entity], calls: c.calls }));
  const every = changes.filter((c) => c.any);
  return every.length ? [...named, { key: "any", schemas: every.map((c) => c.schema), entities: every.map((c) => c.entity), calls: every[0].calls }] : named;
}
const subjectOf = (r, esc) => (r.key === "any" ? `any of ${codes(r.schemas, esc)}` : code(esc(r.schemas[0])));

// The plan's section, over every page of the run: `pages` — `[{ label, changes }]`.
export function rowChangePlanLines(pages, esc) {
  const reacting = pages.filter((p) => p.changes?.length);
  if (!reacting.length) return [];
  return ["### Pages that recalculate when a row of a list changes",
    `Classic tells the page about each saved, added or deleted row (${code(CLASSIC_HOOK)}, or the detail's ${code("subscriber")}). The Freedom page handles ${code(EVENT_REQUEST)} for the list's data source and ${code(DELETE_REQUEST)} for the list's toolbar, a list edited in place also ${code(SAVE_ROWS_REQUEST)} and ${code(SAVE_PAGE_REQUEST)}, and the run checks each action live (${RECIPE}):`,
    ...reacting.flatMap(({ label, changes }) => reactionsOf(changes).map((r) =>
      `- ${esc(label)}: a changed row of ${subjectOf(r, esc)} calls ${codes(r.calls, esc)} in ${code(CLASSIC_HOOK)} or a ${code("subscriber")}`)),
    ""];
}

export function rowChangeRows(changes, pageKey, esc) {
  return reactionsOf(changes || []).flatMap((r) => {
    const evidence = `rowChange:${pageKey}:${r.key}`;
    return [
      { deliverableId: `row-change:${r.key}`, label: `[row change] the page reacts to a changed row of ${subjectOf(r, esc)}, as Classic does in ${codes(r.calls, esc)}`,
        vk: { type: "rowchange", entities: r.entities } },
      { deliverableId: `row-change-check:${r.key}`, label: `[row change] live check: change, add and delete a row of ${subjectOf(r, esc)}, and read the recalculated value from the page and from the database`,
        vk: { type: "rowchangecheck", evidence, entities: r.entities, recordedBy: "builder",
          what: `a row of ${subjectOf(r, esc)} changed on its page, added, deleted with the list's toolbar and, when the list is edited in place, changed there: \`{ "attribute": "<the value checked>", "change" / "add" / "delete" / "${EDIT_IN_LIST}": { "before", "page", "database" } }\`` } },
    ];
  });
}

// ---- the plan-vs-built rows ------------------------------------------------------------------------------------------

const open = (text) => [VERIFY, text, "unverified"];
// What the handlers of a request run: their own code and that of every module function they reach.
function handlerCode(bodies, ctx) {
  const sources = [...bodies];
  const { missing } = walkModuleCalls(ctx, bodies.flatMap((b) => moduleCallsIn(codeOnly(b), ctx.aliases)), (_module, _fn, reached) => {
    sources.push(...(reached || []));
    return false;
  });
  return { text: sources.join("\n"), missing };
}
// The names the filed modules give the string `value`: `const ITEMS = "ItemsDS"`, and a property that hands it on.
function namesOfValue(value, ctx) {
  const text = [...ctx.modules.values()].join("\n");
  const literal = String.raw`["'\`]${reEsc(value)}["'\`]`;
  return [...text.matchAll(new RegExp(String.raw`([A-Za-z_$][\w$]*)\s*[=:]\s*${literal}`, "g"))].map((m) => m[1]);
}
const saysWord = (text, word) => new RegExp(String.raw`(?<![\w$])${reEsc(word)}(?![\w$])`).test(text);
const names = (text, source, ctx) => [source, ...namesOfValue(source, ctx)].some((word) => saysWord(text, word));

// The page's data sources over one of the objects, the page's own record left out.
function listSources(ctx, entities) {
  const model = plainObject(ctx.page?.modelConfig);
  return Object.entries(plainObject(model.dataSources)).filter(([name, source]) => name !== (model.primaryDataSourceName || "PDS")
    && entities.includes(plainObject(source?.config).entitySchemaName)).map(([name]) => name);
}

// The attributes of the page's lists over `sources` whose rows are edited in the list itself.
function listsEditedInPlace(ctx, sources) {
  const attributes = plainObject(plainObject(ctx.page?.viewModelConfig).attributes);
  return (ctx.ops || []).filter((o) => o.editable && isStr(o.items)).map((o) => o.items.replace(/^\$/, ""))
    .filter((name) => sources.includes(plainObject(attributes[name]?.modelConfig).path));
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
  if (says.some((word) => names(text, word, ctx))) return null;
  return `${by} sends no event, and no handler of ${code(request)} names ${codes(says, esc)}${unfiledNote(missing, esc)}`;
}

function resolveRowChangeVk(vk, ctx, { absentEntry, esc }) {
  if (ctx.entryAbsent) return absentEntry(ctx, "the handler of a changed row");
  if (ctx.page === false) return [MISSING, "the page is reported as NOT BUILT, so it reacts to nothing", "missing"];
  const entries = handlerEntriesByRequest(ctx.handlersSrc);
  if (!entries) return open("the handler of a changed row not checked: the page entry carries no readable `handlers` — pass get-page's bundle whole");
  const sources = listSources(ctx, vk.entities);
  const wanted = sources.length ? codes(sources, esc) : `a list over ${codes(vk.entities.filter(Boolean), esc) || "the detail's object"}`;
  const bodies = entries.get(EVENT_REQUEST) || [];
  if (!bodies.length) return open(`no handler of ${code(EVENT_REQUEST)} for ${wanted} — a reload of the list does not tell a changed row, and a comparison with the remembered list misses a row edited in place; add the handler (${RECIPE})`);
  const { text, missing } = handlerCode(bodies, ctx);
  const unfiled = unfiledNote(missing, esc);
  if (!sources.length) return open(`the page's \`modelConfig\` carries no data source for ${wanted}, so the handler was not matched to it`);
  if (!saysWord(text, "modelName")) return open(`the handler of ${code(EVENT_REQUEST)} does not look at ${code("modelName")}: it also runs for the page's own record, and writing the total calls it again — answer ${wanted} only${unfiled}`);
  const answered = sources.filter((s) => names(text, s, ctx));
  if (!answered.length) return open(`the handler of ${code(EVENT_REQUEST)} does not name ${wanted} (${RECIPE})${unfiled}`);
  const left = changesWithoutEvent(ctx, answered).map((change) => unanswered(change, entries, ctx, esc)).filter(Boolean);
  if (left.length) return open(`${left.join("; ")} (${RECIPE})`);
  return [DONE, `the page's handlers answer every change of a row of ${codes(answered, esc)}`, "ok"];
}

const known = (v) => v !== undefined && v !== null && v !== "";
const same = (a, b) => String(a) === String(b);
// What is wrong with one action of the record: `{ open }`, `{ failed }`, or nothing.
function actionProblem(action, record) {
  const r = plainObject(record?.[action]);
  if (isStr(r.notApplicable)) return {};
  if (!["before", "page", "database"].every((k) => known(r[k]))) return { open: action };
  if (!same(r.page, r.database)) return { failed: `${action}: the page shows ${r.page}, the database holds ${r.database}` };
  return same(r.before, r.database) ? { failed: `${action}: the value stayed ${r.before}` } : {};
}
function resolveRowChangeCheckVk(vk, ctx, { esc }) {
  const record = plainObject(ctx.root?.reachability?.[vk.evidence]);
  const actions = listsEditedInPlace(ctx, listSources(ctx, vk.entities)).length ? [...ACTIONS, EDIT_IN_LIST] : ACTIONS;
  const shape = `record it in ${code("recorded.json")} under ${code(esc(vk.evidence))}: the ${code("attribute")} checked, and for ${actions.map(code).join(", ")} the value ${code("before")}, then on the ${code("page")} and in the ${code("database")}, or ${code("notApplicable")} with the reason`;
  const problems = actions.map((a) => actionProblem(a, record));
  const failed = problems.map((p) => p.failed).filter(Boolean);
  if (failed.length) return [MISSING, esc(failed.join("; ")), "missing"];
  const left = problems.map((p) => p.open).filter(Boolean);
  if (left.length) return open(`not checked live: ${left.join(", ")} — make each one the first action after opening the page, and ${shape}`);
  if (!isStr(record.attribute)) return open(`the record names no ${code("attribute")} — ${shape}`);
  if (actions.every((a) => isStr(plainObject(record[a]).notApplicable))) return open(`every action is recorded as not applicable, so nothing was checked — ${shape}`);
  return [DONE, `${code(esc(record.attribute))} was recalculated on the page and in the database after each action`, "ok"];
}
export const ROW_CHANGE_VK_RESOLVERS = Object.freeze([["rowchange", resolveRowChangeVk], ["rowchangecheck", resolveRowChangeCheckVk]]);
