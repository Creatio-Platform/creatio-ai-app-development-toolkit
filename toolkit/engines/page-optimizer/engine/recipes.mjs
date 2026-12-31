// The recipes: what the optimizer does about each rule of the shared lint. A recipe has a tier,
//   mechanical   the engine computes the edit and it changes no behaviour,
//   guided       the change is behaviour the developer decides; the engine gives a brief, the checks to make after, and where it
//                can a suggested edit that becomes the proposal's diff once the developer approves it,
//   structural   the change moves code between artifacts (a module, another layer) and is not written by this skill's page apply,
//   report-only  the finding is for the developer to read.
// A mechanical recipe that finds its preconditions unmet gives up its edit and is offered as guided: it never guesses.
import { isFnNode, parseJsExpression, staticPropKey, walkAstBounded } from "../../_page-quality/engine/ast.mjs";
import { QUALITY_RULES as Q } from "../../_page-quality/engine/quality.mjs";
import { CLIO_RULES as C, UNKNOWN_CLIO_RULE } from "../../_page-quality/engine/clio-lint.mjs";
import { GUID_RE } from "../../_page-quality/engine/bundle.mjs";
import { literalConstantsOf } from "../../_page-quality/engine/nearcopy.mjs";
import { reEsc } from "../../_page-quality/engine/sourcetext.mjs";
import { declaredNames, programOf, scopesAt, statementsOf } from "./scopes.mjs";
import { CODE_SECTIONS } from "./sections.mjs";


// ---- locating nodes in the body's code sections ----

// Every node of the code sections whose kind `wanted` accepts, with its absolute range in the body.
function nodesOf(body, split, wanted) {
  const found = [];
  for (const name of CODE_SECTIONS) {
    const section = split.sections[name];
    if (!section) continue;
    const ast = parseJsExpression(section.text);
    if (!ast) continue;
    walkAstBounded(ast, (n) => {
      if (!wanted(n)) return;
      // A section is parsed inside a wrapping parenthesis, which shifts every offset by one.
      found.push({ node: n, start: section.start + n.start - 1, end: section.start + n.end - 1, section: name });
    });
  }
  return found;
}

const bySize = (a, b) => (a.end - a.start) - (b.end - b.start);
// The smallest node that shares any character with a span (a finding is reported at a line, which may open in the middle of a node).
const touching = (nodes, span) => nodes.filter((n) => n.start < span[1] && n.end > span[0]).sort(bySize)[0] || null;

const indentOf = (body, offset) => {
  const lineStart = body.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/.exec(body.slice(lineStart, offset))[0];
};

// The block `{ ... }` of a function or catch clause, as its absolute range and the indentation of its last statement.
function blockEdit(body, block, statementText) {
  const last = block.node.body[block.node.body.length - 1];
  const lastEnd = block.start + (last ? last.end - block.node.start : 1);
  const lineIndent = last ? indentOf(body, block.start + (last.start - block.node.start)) : `${indentOf(body, block.start)}\t`;
  return { start: lastEnd, end: lastEnd, text: `\n${lineIndent}${statementText}` };
}

const endsTheBlock = (node) => {
  const last = node.body[node.body.length - 1];
  return last && (last.type === "ReturnStatement" || last.type === "ThrowStatement");
};

function nameOfParam(p) {
  return p?.type === "Identifier" ? p.name : null;
}

// ---- the edits of the recipes that make one ----

// One plan code where it stands whole: an edge that is a word character must not touch another one, so `D1` is not taken out of
// `D12` (or `D1.js`, which the lint does not read as a code), with the brackets and the punctuation that follow it.
function planCodePattern(code) {
  const before = /^\w/.test(code) ? String.raw`(?<!\w)` : "";
  const after = /\w$/.test(code) ? String.raw`(?!\.?\w)` : "";
  return new RegExp(String.raw`\s*[(\[]?${before}${reEsc(code)}${after}[)\]]?(?:\s*[:,;—–-]+)?`, "g");
}

const READABLE = /[\p{L}\p{N}]/u;
const COMMENT_MARK = /^[ \t]*(?:\/\/|\/\*+|\*(?!\/))?/;
const blanksAt = (text) => /^[ \t]*/.exec(text)[0];

// Where the closing mark of a block comment (`*/`, or `**/`) starts in a line of it; the line's length when it has none.
function closingMarkAt(line, from) {
  if (!line.endsWith("*/") || line.length - 2 < from) return line.length;
  let at = line.length - 2;
  while (at > from && line[at - 1] === "*") at -= 1;
  return at;
}

// One line of a comment with its plan codes taken out. A line with no code is returned as it is; the marks of any other line and
// its indentation stay. Null for a line between the marks that has nothing readable left.
function lineWithoutCodes(line, codes) {
  const mark = COMMENT_MARK.exec(line)[0];
  const closeAt = closingMarkAt(line, mark.length);
  const text = line.slice(mark.length, closeAt);
  const close = line.slice(closeAt);
  const ending = close ? ` ${close}` : "";
  const left = codes.reduce((t, code) => t.replace(planCodePattern(code), " "), text);
  if (left === text) return line;
  if (READABLE.test(left)) return `${mark}${blanksAt(text)}${left.replace(/\s+/g, " ").trim()}${ending}`;
  if (mark.includes("/")) return `${mark}${ending}`;
  return close ? `${blanksAt(line)}${close}` : null;
}

// The comment with its plan codes taken out, its line breaks and the marks of its lines kept; the whole comment (and its line) goes
// when nothing readable is left.
function removePlanCodes(body, split, finding) {
  const span = finding.spans[0];
  const comment = body.slice(span[0], span[1]);
  const codes = [...String(finding.message).matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  if (!codes.length || !/^(\/\/|\/\*)/.test(comment)) return { reason: "the comment's text is not the one the finding was made from" };
  const lineBreak = comment.includes("\r\n") ? "\r\n" : "\n";
  const cleaned = comment.split(lineBreak).map((line) => lineWithoutCodes(line, codes)).filter((line) => line !== null).join(lineBreak);
  if (codes.some((c) => cleaned.includes(c))) return { reason: "a plan code could not be taken out of the comment" };
  const lineStart = body.lastIndexOf("\n", span[0] - 1) + 1;
  const nl = body.indexOf("\n", span[1]);
  const lineEnd = nl < 0 ? body.length : nl;
  const alone = !body.slice(lineStart, span[0]).trim() && !body.slice(span[1], lineEnd).trim();
  // A comment that holds a line break reads as one for the statement around it (`return /* \n */ 1` returns nothing), so taking
  // the break out of a comment that shares its lines with code could change what the code does.
  if (comment.includes("\n") && !alone) return { reason: "the comment spans lines that hold code, so taking its line break out could change how the statement reads" };
  if (!READABLE.test(cleaned)) return { edits: [commentRemoval(body, span, { lineStart, lineEnd, alone, lastLine: nl < 0 })] };
  return { edits: [{ start: span[0], end: span[1], text: cleaned }] };
}

// The edit that takes a comment with nothing readable left out: its whole line when the comment is alone on it, else the comment
// and the blanks before it.
function commentRemoval(body, span, { lineStart, lineEnd, alone, lastLine }) {
  if (alone) return { start: lineStart, end: lastLine ? lineEnd : lineEnd + 1, text: "" };
  let from = span[0];
  while (from > lineStart && /[ \t]/.test(body[from - 1])) from -= 1;
  return { start: from, end: span[1], text: "" };
}

// The constants whose value is exactly `guid`, letter case included (a comparison of strings tells the cases apart), declared
// directly in a scope, above `offset`: a `const` alone, because a `let` or a `var` may be given another value, and a declaration
// further down may not have its value yet.
function constantsFor(guid, scope, offset) {
  const above = statementsOf(scope).filter((statement) => statement.end <= offset);
  return literalConstantsOf({ body: above }).filter((c) => c.value === guid).map((c) => c.name);
}

// The name of the page's own constant for `guid` where `offset` is: `{ name }`, or `{ reason }`. The constant is declared directly
// in the page's factory or at the top level of the file, and nothing between it and `offset` binds its name again.
function constantInScope(body, guid, offset) {
  const program = programOf(body);
  if (!program) return { reason: "the page body does not parse, so a constant for this GUID cannot be told" };
  const scopes = scopesAt(program, offset);
  const declared = scopes.slice(0, 2).flatMap((scope, depth) => constantsFor(guid, scope, offset).map((name) => ({ name, depth })));
  if (declared.length !== 1) return { reason: "the page declares no single constant for this GUID directly in its factory, above its sections" };
  const [{ name, depth }] = declared;
  const bound = scopes.slice(depth).flatMap(declaredNames).filter((n) => n === name);
  return bound.length === 1 ? { name } : { reason: `the name ${name} is declared again around the literal, so the literal may not resolve to that constant` };
}

// A name put in place of a literal, with a space where the literal touches a word: `return"..."` is valid code, `returnNAME` is
// another name.
function apartFromWords(body, { start, end }, name) {
  const isWord = (char) => /[\w$]/.test(char ?? "");
  return `${isWord(body[start - 1]) ? " " : ""}${name}${isWord(body[end]) ? " " : ""}`;
}

// A GUID literal in executable code, replaced by the constant the page already declares for it.
function useDeclaredConstant(body, split, finding) {
  const span = finding.spans[0];
  const guid = finding.data?.recordId || null;
  const literals = nodesOf(body, split, (n) => n.type === "Literal" && typeof n.value === "string" && GUID_RE.test(n.value));
  const keys = new Set();
  for (const name of CODE_SECTIONS) {
    const section = split.sections[name];
    const ast = section && parseJsExpression(section.text);
    if (ast) walkAstBounded(ast, (n) => { if (n.type === "Property" && n.key) keys.add(`${section.start + n.key.start - 1}`); });
  }
  const onLine = literals.filter((l) => l.start >= span[0] && l.end <= span[1] && (!guid || l.node.value.toLowerCase() === String(guid).toLowerCase()) && !keys.has(`${l.start}`));
  if (onLine.length !== 1) return { reason: "the finding's line does not hold exactly one GUID literal that is not a key" };
  const [literal] = onLine;
  const constant = constantInScope(body, literal.node.value, literal.start);
  return constant.name ? { edits: [{ start: literal.start, end: literal.end, text: apartFromWords(body, literal, constant.name) }] } : constant;
}

// The handler functions that start in a span: clio reports a handler at the line its function starts on.
function handlersStartingIn(body, split, span) {
  return nodesOf(body, split, (n) => n.type === "Property" && staticPropKey(n) === "handler" && isFnNode(n.value))
    .map(({ node, start }) => ({ node: node.value, start: start + node.value.start - node.start }))
    .filter((fn) => span[0] <= fn.start && fn.start < span[1]);
}

// A handler that never calls `next`, given the call as its last statement. Its result is returned, because a handler that drops it
// loses what the rest of the chain answered.
function suggestNext(body, split, finding) {
  const handlers = handlersStartingIn(body, split, finding.spans[0]);
  if (handlers.length !== 1) return { reason: "the finding's line is not the start of exactly one handler function" };
  const [fn] = handlers;
  if (fn.node.body.type !== "BlockStatement") return { reason: "the handler is not a function with a block body" };
  const [request, next] = [nameOfParam(fn.node.params[0]), nameOfParam(fn.node.params[1])];
  if (!request || !next) return { reason: "the handler does not name both its request and next parameters" };
  let mentionsNext = false;
  const walk = walkAstBounded(fn.node.body, (n) => { if (n.type === "Identifier" && n.name === next) mentionsNext = true; });
  if (walk.truncated) return { reason: "the handler is too large to check whether it already mentions next" };
  if (mentionsNext) return { reason: `the handler mentions \`${next}\`, so where to call it is the developer's decision` };
  const block = { node: fn.node.body, start: fn.start + (fn.node.body.start - fn.node.start) };
  if (endsTheBlock(fn.node.body)) return { reason: "the handler ends in a return or throw, so a call placed after it would never run" };
  return { edits: [blockEdit(body, block, `return ${next}?.handle(${request});`)] };
}

// A catch block that only logs, given a `throw` of the caught error as its last statement.
function suggestRethrow(body, split, finding) {
  const offset = finding.spans[0]?.[0];
  if (offset == null) return { reason: "the finding has no position" };
  const clauses = nodesOf(body, split, (n) => n.type === "CatchClause");
  const clause = touching(clauses, finding.spans[0]);
  const name = clause && nameOfParam(clause.node.param);
  if (!clause || !name) return { reason: "no catch clause with a named error holds the finding" };
  if (endsTheBlock(clause.node.body)) return { reason: "the catch block already ends in a return or throw" };
  const block = { node: clause.node.body, start: clause.start + (clause.node.body.start - clause.node.start), end: clause.end };
  return { edits: [blockEdit(body, block, `throw ${name};`)] };
}

// ---- the catalog ----

const brief = (text, checks = []) => ({ brief: text, checks });

export const RECIPES = Object.freeze({
  [Q.planCodeInComment]: { tier: "mechanical", title: "Take plan codes out of comments", plan: removePlanCodes,
    ...brief("A comment names a decision or card of the plan the page was written against. Remove the code and keep what the comment says.") },
  [C.guidLiteral]: { tier: "mechanical", title: "Use the page's constant for a record id", plan: useDeclaredConstant,
    ...brief("Executable code holds a record id as a literal. Declare it once in a constants module the team shares and use it by name.",
      ["Open the page and run the action that reads or writes the record: the same record is read."]) },
  [C.handlerWithoutNext]: { tier: "guided", title: "Call next in a handler that never does", suggest: suggestNext,
    ...brief("A handler that does not call `next` stops the chain: handlers registered after it for the same request never run. Decide where the call belongs.",
      ["Trigger the request the handler answers and confirm the platform's own behaviour for it still happens."]) },
  [C.catchLogOnly]: { tier: "guided", title: "Do not swallow an error after logging it", suggest: suggestRethrow,
    ...brief("The catch block only logs, so the page carries on as if the operation worked. Show the user a message, stop the action or let the error reach the platform.",
      ["Make the operation fail (for example, offline or a missing right) and confirm the user is told and nothing is saved half-way."]) },
  [C.catchDiscardsError]: { tier: "guided", title: "Handle the error a catch block discards",
    ...brief("The catch block ignores the error. Decide whether to report it, retry or let it propagate.",
      ["Make the operation fail and confirm the page's behaviour is what you decided."]) },
  [C.sequentialAwaits]: { tier: "guided", title: "Run independent awaits together",
    ...brief("Awaits that do not depend on one another run one after the other. Start them together and await the group.",
      ["Open the page and confirm both results are used as before; time the load."]) },
  [C.pagedReadLoop]: { tier: "guided", title: "Read a list in one request",
    ...brief("A loop reads a list page by page. Use one request with the filter and page size the platform supports.",
      ["Run the action with more rows than one page and confirm every row is handled."]) },
  [C.uncheckedWriteResult]: { tier: "guided", title: "Check the result of a write",
    ...brief("A write's result is not checked, so a refused write looks like a success. Branch on the result.",
      ["Make the write fail (a missing right) and confirm the page reports it."]) },
  [C.rightsReadNotBatched]: { tier: "guided", title: "Read rights in one request",
    ...brief("Rights are read one record at a time. Read them for all records in one request.",
      ["Open the page for a user with partial rights and confirm each action is enabled or disabled as before."]) },
  [C.numericComparisonType]: { tier: "guided", title: "Compare numbers as numbers",
    ...brief("A number is compared with a value of another type. Convert one side explicitly.",
      ["Use values on both sides of the comparison and confirm the branch taken."]) },
  [C.requestWithoutSender]: { tier: "guided", title: "Send the request through a handler chain",
    ...brief("A request is sent without naming the sender. Name it, so the request is traceable and the right handlers answer.",
      ["Trigger the action and confirm the request is answered."]) },
  [C.fixedWaitBeforeRead]: { tier: "guided", title: "Wait for the write, not for time",
    ...brief("The code waits a fixed time before reading. Await the operation that has to finish instead.",
      ["Run the action on a slow connection and confirm the data read is the data written."]) },
  [C.fieldChangeSavesRecord]: { tier: "guided", title: "Do not save the record on a field change",
    ...brief("A field change saves the whole record. Save where the user expects it, or when the form is saved.",
      ["Edit the field and confirm the record is not saved until the user saves it."]) },
  [Q.recordReloadLosesParameters]: { tier: "guided", title: "Keep the record when the page reloads",
    ...brief("A request reloads the page's record without its last load parameters, so the page reads the first record of the object and saves into it. Add `useLastLoadParameters: true` to the request's `config`, or send `refreshDataConfig`.",
      ["Open a record that is not the first of its object, run the action and confirm the same record is still on the page and a save goes to it."]) },
  [Q.listReloadAfterRowUpdate]: { tier: "guided", title: "Keep the rows when the list updates",
    ...brief("The code updates rows of a list and then reloads the list, while the page already reads those rows again. The list can lose its rows. Remove the reload.",
      ["Run the action with one row selected and with all rows selected, and confirm the list still shows the same rows with the new values."]) },
  [C.classicApiInFreedomCode]: { tier: "guided", title: "Use the Freedom UI API",
    ...brief("The code calls an API of the classic UI. Replace it with the Freedom UI equivalent.",
      ["Run the action in the browser and confirm there is no console error."]) },
  [C.undocumentedPlatformApi]: { tier: "guided", title: "Use a documented platform API",
    ...brief("The code reaches a platform member that is not documented. Use a documented one.",
      ["Run the action and confirm it behaves as before."]) },
  [Q.undocumentedSdkMember]: { tier: "guided", title: "Use a documented SDK member",
    ...brief("The code uses an SDK member outside the documented surface. Use a documented one.",
      ["Run the action and confirm it behaves as before."]) },
  [C.widgetFilterPinnedRecord]: { tier: "guided", title: "Do not pin a widget to one record",
    ...brief("A widget's filter names one record. Filter by a column or a parameter instead.",
      ["Open the page for another record and confirm the widget shows that record's data."]) },
  [C.functionTooLong]: { tier: "structural", title: "Split a long function",
    ...brief("A function is longer than the page-code contract allows. Move its steps into named functions of the page's module.") },
  [C.nestedFunctions]: { tier: "structural", title: "Flatten a handler's nested functions",
    ...brief("A handler holds many nested functions. Move them into the page's module and call them.") },
  [Q.pageWithoutModule]: { tier: "structural", title: "Give the page a module for its logic",
    ...brief("The page has handlers and no module of its own. Create `<PageSchema>Module` for the logic and call it from the handlers.") },
  [C.duplicateInPage]: { tier: "structural", title: "Merge functions that repeat in the page",
    ...brief("A function repeats inside the page. Keep one in the page's module and call it.") },
  [C.repeatedBlockInModule]: { tier: "structural", title: "Extract a block a module repeats",
    ...brief("A block repeats in a module. Extract it into a function.") },
  [Q.duplicateAcrossPages]: { tier: "structural", title: "Share a helper two pages copy",
    ...brief("A helper is copied from another page. Move it to a shared module both pages import.") },
  [Q.duplicateHandlerAcrossPages]: { tier: "structural", title: "Share a handler two pages copy",
    ...brief("A handler is copied from another page. Move its logic to a shared module; never merge the two handlers into one.") },
  [Q.duplicateAcrossModules]: { tier: "structural", title: "Share a function two modules copy",
    ...brief("A function is declared in two modules. Keep one in the shared module.") },
  [Q.sharedValueInTwoModules]: { tier: "structural", title: "Declare a shared value once",
    ...brief("A value is declared in two modules. Declare it once in the shared module.") },
  [Q.wrappedCallInlined]: { tier: "structural", title: "Call the wrapper, not what it wraps",
    ...brief("A handler writes out a call a module function wraps. Call the function.") },
  [Q.sharedExportReimplemented]: { tier: "structural", title: "Use the shared export",
    ...brief("A page reimplements what a shared module exports. Import it.") },
  [C.designerReadonlyBinding]: { tier: "report-only", title: "Check a read-only binding after a Designer edit",
    ...brief("A binding is read-only. Check it after each edit in the Page Designer, which can reset it.") },
  [C.generatedIdNotUnique]: { tier: "report-only", title: "Element ids",
    ...brief("Element ids are not unique or were typed in sequence. Rename them in the Page Designer.") },
  [Q.unusedResourceString]: { tier: "report-only", title: "Unused resource string",
    ...brief("A resource string is not used by the page. Remove it in the package that holds it.") },
  [Q.unusedModuleExport]: { tier: "report-only", title: "Unused module export",
    ...brief("A module exports a function nothing imports. Remove it if no other page needs it.") },
  [UNKNOWN_CLIO_RULE]: { tier: "report-only", title: "A rule this toolkit does not know yet",
    ...brief("clio reported a rule this toolkit has no policy for. Read the finding.") },
});

// The recipe for a rule; a rule with none is report-only.
export const recipeOf = (rule) => RECIPES[rule] || { tier: "report-only", title: rule, ...brief("No recipe for this rule. Read the finding.") };

// The edits a recipe function makes for one finding on the page's body, with `artifact` filled in: `{ edits }`, or `{ reason }`
// when the finding has no position or the recipe's preconditions are not met. `run` is null for a recipe with no edit to make.
export function editsFor(run, finding, body, split, pageKey) {
  if (!run) return { reason: null };
  if (!finding.spans.length) return { reason: "the finding has no position in the body" };
  const result = run(body, split, finding);
  return result.edits ? { edits: result.edits.map((e) => ({ ...e, artifact: pageKey })) } : { reason: result.reason || "the recipe's preconditions are not met" };
}
