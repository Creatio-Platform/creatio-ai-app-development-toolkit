// Checks of the optimizer's recipes and proposals: the edits a recipe makes and the preconditions it keeps, the candidate checks,
// the diff and its hash, materializing a guided proposal, staleness and the proposal documents. Zero dependencies.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker } from "../../classic-to-freedom/tests/_testkit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(HERE, "..", "engine");
const SKILL = path.join(HERE, "..", "..", "..", "skills", "freedom-page-optimizer");
const SHARED = path.join(HERE, "..", "..", "_page-quality", "engine");
const { check, counts } = checker();
const load = (dir, file) => import(pathToFileURL(path.join(dir, file)).href);

const contracts = await load(ENGINE, "contracts.mjs");
const analyseMod = await load(ENGINE, "analyse.mjs");
const transforms = await load(ENGINE, "transforms.mjs");
const recipes = await load(ENGINE, "recipes.mjs");
const proposalsMod = await load(ENGINE, "proposals.mjs");
const severity = await load(ENGINE, "severity.mjs");
const clioLint = await load(SHARED, "clio-lint.mjs");

const fixture = (name) => fs.readFileSync(path.join(HERE, "fixtures", name), "utf8");
const DEMO = fixture("UsrDemo_FormPage.body.js");
const GUID = fixture("UsrGuid_FormPage.body.js");
const HELPERS = fixture("UsrDemoHelpers.js");
const EDITABLE = { checksum: "c0ffee", schemaUid: "11111111-1111-1111-1111-111111111111", exists: true, packageName: "UsrDemo" };
const lineOf = (body, needle) => body.split("\n").findIndex((l) => l.includes(needle)) + 1;

// clio's report for a page, served by the runner the lint reads through.
const withClio = (findingsOf, fn) => {
  const previous = clioLint.setClioLintRunner((job) => ({ status: "ok", report: { findings: findingsOf(job), skipped: [] } }));
  try { return fn(); } finally { clioLint.setClioLintRunner(previous); }
};
const clioFinding = (schema, rule, line, message, data = null) => ({ file: `${schema}.js`, rule, severity: "warning", section: "handlers", line, column: 1, message, data });
const demoInput = { schemaName: "UsrDemo_FormPage", body: DEMO, editable: EDITABLE, modules: { UsrDemoHelpers: HELPERS } };
const demoClio = () => [
  clioFinding("UsrDemo_FormPage", "handler-without-next", lineOf(DEMO, 'request: "usr.Go"') + 1, "the chain for `usr.Go` stops here", { request: "usr.Go" }),
  clioFinding("UsrDemo_FormPage", "catch-log-only", lineOf(DEMO, "console.log(e)") - 1, "This catch block only logs the error."),
];
const AGENT_CODES = Object.freeze({ includeAgentCodes: true });
const analyseDemo = (extra = {}, options = AGENT_CODES) => withClio(demoClio, () => analyseMod.analyse({ ...demoInput, ...extra }, options));
const proposalFor = (doc, rule, at = 0) => doc.proposals.filter((p) => p.rule === rule)[at];

// ---- transforms ----

{
  const text = "abcdef";
  check("edits: applied from any order to the text they were made for", () => transforms.applyEdits(text, [{ start: 4, end: 5, text: "E" }, { start: 0, end: 1, text: "" }]) === "bcdEf");
  check("edits: an overlap and an edit outside the text are refused",
    () => { for (const bad of [[{ start: 0, end: 3, text: "" }, { start: 2, end: 4, text: "" }], [{ start: 5, end: 9, text: "" }], [{ start: 3, end: 2, text: "" }]]) { try { transforms.applyEdits(text, bad); return false; } catch { /* refused */ } } return true; });
  const diff = transforms.unifiedDiff("a\nb\nc\nd\n", "a\nB\nc\nd\n", "body.js", 1);
  check("diff: a unified diff names the file and shows the change with its context", () => diff.includes("--- a/body.js") && diff.includes("-b\n+B\n") && diff.includes(" a\n") && diff.includes(" c\n"), () => diff);
  check("diff: equal texts have no diff", () => transforms.unifiedDiff("x", "x") === "");
  const lost = transforms.structuralProblems(DEMO, DEMO.replace("/**SCHEMA_HANDLERS*/[", "["));
  check("candidate: an edit that unpairs a marker is a structural problem", () => lost.length >= 1 && lost.some((p) => p.includes("SCHEMA_HANDLERS")), () => lost);
  const broken = transforms.structuralProblems(DEMO, DEMO.replace("request: \"usr.Go\",", "request: \"usr.Go\" ,,"));
  check("candidate: a code section that does not parse is a structural problem", () => broken.some((p) => p.includes("does not parse")), () => broken);
  check("candidate: an unchanged body has no problem", () => transforms.structuralProblems(DEMO, DEMO).length === 0);
}

// ---- the catalog ----

{
  check("catalog: every rule that has a severity has a recipe", () => severity.severityRules().every((r) => Object.hasOwn(recipes.RECIPES, r)), () => severity.severityRules().filter((r) => !Object.hasOwn(recipes.RECIPES, r)));
  check("catalog: every recipe has a tier, a title and a brief, and a guided one names its checks",
    () => Object.values(recipes.RECIPES).every((r) => ["mechanical", "guided", "structural", "report-only"].includes(r.tier) && r.title && r.brief && (r.tier !== "guided" || r.checks.length > 0)));
  const doc = fs.readFileSync(path.join(SKILL, "references", "recipes.md"), "utf8");
  check("catalog: references/recipes.md names every rule the catalog has", () => Object.keys(recipes.RECIPES).every((r) => doc.includes(`\`${r}\``)), () => Object.keys(recipes.RECIPES).filter((r) => !doc.includes(`\`${r}\``)));
  check("catalog: a rule with no recipe is report-only", () => recipes.recipeOf("made-up").tier === "report-only");
}

// ---- mechanical: plan codes ----

{
  const analysis = analyseDemo();
  const props = proposalsMod.buildProposals(analysis);
  const plan = props.proposals.find((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key === "module:UsrDemoHelpers");
  const onPage = props.proposals.find((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key === analysis.ctx.pageKey);
  const candidate = transforms.applyEdits(DEMO, onPage.edits);
  check("plan codes: the code is taken out of the comment and what it says stays", () => candidate.includes("// keep the owner in sync\n") && !candidate.includes("D12"), () => onPage.diffText);
  check("plan codes: the proposal is mechanical with the diff and its hash", () => onPage.tier === "mechanical" && onPage.edits.length === 1 && onPage.diffText.includes("-\t\t\t\t\t// D12 keep the owner in sync") && onPage.diffHash === contracts.diffHashOf(onPage.edits), () => onPage);
  check("plan codes: applying the edit leaves no plan code finding on the page, and the markers are intact",
    () => !analyseMod.analyse({ ...demoInput, body: candidate }, { clio: false, includeAgentCodes: true }).doc.findings.some((f) => f.rule === "plan-code-in-comment" && f.artifact.startsWith("page:")) && transforms.structuralProblems(DEMO, candidate).length === 0);
  check("plan codes: the edit is idempotent — nothing is proposed for the page again",
    () => !proposalsMod.buildProposals(withClio(demoClio, () => analyseMod.analyse({ ...demoInput, body: candidate }, { includeAgentCodes: true }))).proposals.some((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key.startsWith("page:")));
  check("plan codes: a code in a module has no edit — this run cannot write a module", () => plan?.edits === null && /module/.test(plan.reason), () => plan);
  const alone = DEMO.replace("// D12 keep the owner in sync", "// D12");
  const aloneProps = proposalsMod.buildProposals(withClio(demoClio, () => analyseMod.analyse({ ...demoInput, body: alone }, { includeAgentCodes: true })));
  const aloneProp = aloneProps.proposals.find((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key.startsWith("page:"));
  const aloneOut = transforms.applyEdits(alone, aloneProp.edits);
  check("plan codes: a comment that is only a code goes with its line", () => aloneOut.split("\n").length === alone.split("\n").length - 1 && !aloneOut.includes("D12"), () => aloneProp.diffText);
  const prefix = DEMO.replace("// D12 keep the owner in sync", "// D1 and D12 keep the owner in sync");
  const prefixProp = proposalsMod.buildProposals(withClio(demoClio, () => analyseMod.analyse({ ...demoInput, body: prefix }, { includeAgentCodes: true })))
    .proposals.find((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key.startsWith("page:"));
  check("plan codes: a code that is the start of another (D1 and D12) is taken out whole, with no fragment left",
    () => prefixProp?.edits?.length === 1 && transforms.applyEdits(prefix, prefixProp.edits).includes("// and keep the owner in sync\n"), () => prefixProp);
  const trailing = DEMO.replace("await next?.handle(request);", "await next?.handle(request); // D13 trailing");
  const trailProps = proposalsMod.buildProposals(withClio(demoClio, () => analyseMod.analyse({ ...demoInput, body: trailing }, { includeAgentCodes: true })));
  const trailProp = trailProps.proposals.find((p) => p.rule === "plan-code-in-comment" && p.artifacts[0].key.startsWith("page:") && p.edits?.[0].text === "// trailing");
  check("plan codes: a code in a trailing comment keeps the statement and the rest of the comment", () => trailProp && transforms.applyEdits(trailing, trailProp.edits).includes("await next?.handle(request); // trailing\n"), () => trailProp?.diffText);
}

// ---- mechanical: a plan code in a comment that spans lines ----

{
  const page = (handlerBody) => `define("UsrMini_FormPage", /**SCHEMA_DEPS*/[]/**SCHEMA_DEPS*/, function/**SCHEMA_ARGS*/()/**SCHEMA_ARGS*/ {
\treturn {
\t\tviewConfigDiff: /**SCHEMA_VIEW_CONFIG_DIFF*/[]/**SCHEMA_VIEW_CONFIG_DIFF*/,
\t\tviewModelConfigDiff: /**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/{}/**SCHEMA_VIEW_MODEL_CONFIG_DIFF*/,
\t\tmodelConfigDiff: /**SCHEMA_MODEL_CONFIG_DIFF*/{}/**SCHEMA_MODEL_CONFIG_DIFF*/,
\t\thandlers: /**SCHEMA_HANDLERS*/[${handlerBody}]/**SCHEMA_HANDLERS*/,
\t\tconverters: /**SCHEMA_CONVERTERS*/{}/**SCHEMA_CONVERTERS*/,
\t\tvalidators: /**SCHEMA_VALIDATORS*/{}/**SCHEMA_VALIDATORS*/
\t};
});`;
  const planProposal = (body) => {
    const a = analyseMod.analyse({ schemaName: "UsrMini_FormPage", body, editable: EDITABLE, modules: {} }, { includeAgentCodes: true, clio: false });
    return { a, prop: proposalsMod.buildProposals(a).proposals.find((p) => p.rule === "plan-code-in-comment") };
  };
  const inline = planProposal(page('{ request: "usr.Go", handler: async (request, next) => {\n\t\t\tconst f = () => { return /* D12\nkeep this */ 42; };\n\t\t\tawait next?.handle(request);\n\t\t} }'));
  check("plan code: a comment that spans lines of code is not rewritten, because its line break can end a statement", () => inline.prop.edits === null && /spans lines/.test(inline.prop.reason), () => inline.prop);
  const alone = planProposal(page('{ request: "usr.Go", handler: async (request, next) => {\n\t\t\t/* D12\n\t\t\t   keeps the chain */\n\t\t\tawait next?.handle(request);\n\t\t} }'));
  check("plan code: a comment that has its own lines is still rewritten", () => Array.isArray(alone.prop.edits) && !transforms.applyEdits(alone.a.ctx.body, alone.prop.edits).includes("D12"), () => alone.prop);
  const T = "\n\t\t\t";
  const rewritten = (comment) => {
    const { a, prop } = planProposal(page(`{ request: "usr.Go", handler: async (request, next) => {${T}${comment}${T}return next?.handle(request);\n\t\t} }`));
    return prop?.edits ? transforms.applyEdits(a.ctx.body, prop.edits).split("async (request, next) => {")[1].split(`${T}return next`)[0] : JSON.stringify(prop);
  };
  const shapes = [
    ["a JSDoc comment keeps its opener, its line breaks and each leading star", `/**${T} * D12 keep the owner in sync.${T} * Second line.${T} */`, `/**${T} * keep the owner in sync.${T} * Second line.${T} */`],
    ["a code on the opening line of a JSDoc comment leaves the lines after it as they were", `/** D12 keep the owner in sync.${T} *   Second   line. */`, `/** keep the owner in sync.${T} *   Second   line. */`],
    ["a line that holds only a code goes, and the rest of the comment stays", `/**${T} * D12${T} * Second line.${T} */`, `/**${T} * Second line.${T} */`],
    ["a code alone on the closing line leaves the closing mark", `/* First line.${T} * D12 */`, `/* First line.${T} */`],
    ["a JSDoc comment on one line keeps its opener", "/** D12 keep the owner in sync. */", "/** keep the owner in sync. */"],
    ["a block comment with line breaks of its own keeps them", `/* D12 first${T}   second */`, `/* first${T}   second */`],
  ];
  for (const [name, before, after] of shapes) check(`plan code: ${name}`, () => rewritten(before) === `${T}${after}`, () => [rewritten(before), after]);
  check("plan code: a multi-line comment that holds only codes goes with its lines", () => rewritten(`/**${T} * D12${T} * D13${T} */`) === "", () => rewritten(`/**${T} * D12${T} * D13${T} */`));
  check("plan code: a comment written with CRLF keeps its line ends", () => rewritten("/**\r\n\t\t\t * D12 keep it.\r\n\t\t\t * Second line.\r\n\t\t\t */") === `${T}/**\r\n\t\t\t * keep it.\r\n\t\t\t * Second line.\r\n\t\t\t */`);
}

// ---- mechanical: guid literal ----

{
  const guidClio = () => [clioFinding("UsrGuid_FormPage", "guid-literal-data-reference", lineOf(GUID, "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17\";\n") || lineOf(GUID, 'Owner = "7f3a'), "a record id in code", { recordId: "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17" }),
    clioFinding("UsrGuid_FormPage", "guid-literal-data-reference", lineOf(GUID, "0b9d2c3e"), "a record id in code", { recordId: "0b9d2c3e-5a71-4f08-9c2d-6e1a4b7f8c90" })];
  const analysis = withClio(guidClio, () => analyseMod.analyse({ schemaName: "UsrGuid_FormPage", body: GUID, editable: EDITABLE, modules: {} }, {}));
  const props = proposalsMod.buildProposals(analysis);
  const [first, second] = ["7f3a", "0b9d"].map((s) => props.proposals.find((p) => p.rule === "guid-literal-data-reference" && analysis.doc.findings.find((f) => f.id === p.findingIds[0]).data.recordId.startsWith(s)));
  check("guid literal: a literal the page already declares a constant for is replaced by it", () => first.tier === "mechanical" && transforms.applyEdits(GUID, first.edits).includes("Owner = OWNER_ID;"), () => first);
  check("guid literal: a literal with no declared constant is offered as guided, with the reason, and no diff", () => second.tier === "guided" && second.edits === null && /constant/.test(second.reason), () => second);
  check("guid literal: the declaration of the constant itself is not touched", () => transforms.applyEdits(GUID, first.edits).includes('const OWNER_ID = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";'));
  const shadowed = GUID.replace('request.$context.Owner = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";', 'const OWNER_ID = "other"; request.$context.Owner = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";');
  const shadowedAnalysis = withClio(guidClio, () => analyseMod.analyse({ schemaName: "UsrGuid_FormPage", body: shadowed, editable: EDITABLE, modules: {} }, {}));
  const shadowedProp = proposalsMod.buildProposals(shadowedAnalysis).proposals.find((p) => p.rule === "guid-literal-data-reference" && shadowedAnalysis.doc.findings.find((f) => f.id === p.findingIds[0]).data.recordId.startsWith("7f3a"));
  check("guid literal: a name the handler declares again is not used for the literal, so the page's constant is not assumed", () => shadowedProp.edits === null && /declared again/.test(shadowedProp.reason), () => shadowedProp);

  const DECLARED = 'const OWNER_ID = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";';
  const proposalAt = (body, needle) => {
    const finding = () => [clioFinding("UsrGuid_FormPage", "guid-literal-data-reference", lineOf(body, needle), "a record id in code", { recordId: "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17" })];
    return proposalsMod.buildProposals(withClio(finding, () => analyseMod.analyse({ schemaName: "UsrGuid_FormPage", body, editable: EDITABLE, modules: {} }, {}))).proposals.find((p) => p.rule === "guid-literal-data-reference");
  };
  const ownerProposal = (body) => proposalAt(body, 'Owner = "7f3a');
  const declaredAs = (text) => ownerProposal(GUID.replace(DECLARED, () => text));
  const outOfReach = {
    "inside another function": `function owner() { ${DECLARED} return OWNER_ID; }`,
    "in a line that is commented out": `// ${DECLARED}`,
    "in a block comment": `/* ${DECLARED} */`,
    "in the text of a string": `const note = '${DECLARED}';`,
    "inside a block of the factory": `if (sdk) { ${DECLARED} }`,
    "as a variable that can be given another value": DECLARED.replace("const", "let"),
  };
  for (const [where, text] of Object.entries(outOfReach)) {
    check(`guid literal: a constant declared ${where} is not one the handler can use, so there is no edit`, () => { const p = declaredAs(text); return p.tier === "guided" && p.edits === null && /no single constant/.test(p.reason); }, () => declaredAs(text));
  }
  const undeclared = GUID.replace(`\t${DECLARED}\n`, "");
  const afterReturn = ownerProposal(undeclared.replace(/\n\t\};\n\}\);\s*$/, () => `\n\t};\n\t${DECLARED}\n});\n`));
  check("guid literal: a constant declared after the factory returned has no value, so there is no edit", () => afterReturn.edits === null && /no single constant/.test(afterReturn.reason), () => afterReturn);
  const topLevel = `${DECLARED}\n${undeclared}`;
  check("guid literal: a constant at the top level of the file is used", () => { const p = ownerProposal(topLevel); return p.tier === "mechanical" && transforms.applyEdits(topLevel, p.edits).includes("Owner = OWNER_ID;"); }, () => ownerProposal(topLevel));
  const hiddenBy = { "a parameter of the factory": topLevel.replace("(sdk)", "(OWNER_ID)"), "another constant of the factory": topLevel.replace("\treturn {\n\t\tviewConfigDiff", '\tconst OWNER_ID = "other";\n\treturn {\n\t\tviewConfigDiff') };
  for (const [what, body] of Object.entries(hiddenBy)) check(`guid literal: a top-level constant hidden by ${what} is not used`, () => { const p = ownerProposal(body); return p.edits === null && /declared again/.test(p.reason); }, () => ownerProposal(body));
  const upper = ownerProposal(GUID.replace(DECLARED, () => DECLARED.replace("7f3a1c52", "7F3A1C52")));
  check("guid literal: a constant that spells the GUID in another letter case is not used, because a comparison would change", () => upper.tier === "guided" && upper.edits === null && /no single constant/.test(upper.reason), () => upper);
  const touching = GUID.replace('Owner = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17";', 'Owner = "7f3a1c52-0d4e-4b9a-8c61-2e5f9a0b3d17"in request ? 1 : 2;');
  check("guid literal: the name is kept apart from a word the literal touches", () => {
    const returned = GUID.replace('request.$context.Owner = "7f3a', 'if (request.Owner = 1) return"7f3a');
    return transforms.applyEdits(touching, ownerProposal(touching).edits).includes("Owner = OWNER_ID in request") && transforms.applyEdits(returned, proposalAt(returned, 'return"7f3a').edits).includes("return OWNER_ID;");
  });
  const sibling = GUID.replace('request.$context.Owner = "0b9d2c3e', 'const OWNER_ID = 1; request.$context.Owner = "0b9d2c3e');
  check("guid literal: the same name declared in another handler does not hide the constant", () => ownerProposal(sibling).tier === "mechanical", () => ownerProposal(sibling));
}

// ---- guided ----

{
  const analysis = analyseDemo();
  const props = proposalsMod.buildProposals(analysis);
  const next = proposalFor(props, "handler-without-next");
  const rethrow = proposalFor(props, "catch-log-only");
  check("guided: a handler that never calls next is a guided proposal with a suggested diff and no diff of its own", () => next.tier === "guided" && next.edits === null && next.suggested?.diffText.includes("+\t\t\t\t\treturn next?.handle(request);"), () => next);
  check("guided: the suggested call is placed as the last statement, indented like the one before it, and its result is returned", () => /\}\n\t{5}return next\?\.handle\(request\);\n\t{4}\}/.test(transforms.applyEdits(DEMO, next.suggested.edits)), () => next.suggested.diffText);
  const nextFor = (body, line) => {
    const finding = () => [clioFinding("UsrDemo_FormPage", "handler-without-next", line, "the chain stops here")];
    return proposalFor(proposalsMod.buildProposals(withClio(finding, () => analyseMod.analyse({ ...demoInput, body }, {}))), "handler-without-next");
  };
  const plain = DEMO.replace('request: "usr.Go",\n\t\t\t\thandler: async (', 'request: "usr.Go",\n\t\t\t\thandler: (').replace("await request.$context.save();", "request.$context.save();");
  check("guided: a handler that is not async is given the same call", () => transforms.applyEdits(plain, nextFor(plain, lineOf(plain, 'request: "usr.Go"') + 1).suggested.edits).includes("\n\t\t\t\t\treturn next?.handle(request);\n"));
  const twoOnLines = DEMO.replace("await next?.handle(request);", "console.log(request);").replace('},\n\t\t\t{\n\t\t\t\trequest: "usr.Go",\n\t\t\t\thandler:', '}, { request: "usr.Go", handler:');
  const second = nextFor(twoOnLines, lineOf(twoOnLines, 'request: "usr.Go"'));
  check("guided: an entry that opens on the line the one before it closes on is given the call itself",
    () => { const out = transforms.applyEdits(twoOnLines, second.suggested.edits); return out.indexOf("return next?.handle(request);") > out.indexOf('request: "usr.Go"') && out.split("return next?.handle(request);").length === 2; }, () => second.suggested?.diffText ?? second);
  const oneLine = DEMO.replace(/\/\*\*SCHEMA_HANDLERS\*\/\[[\s\S]*?\]\/\*\*SCHEMA_HANDLERS\*\//, () => '/**SCHEMA_HANDLERS*/[{ request: "usr.A", handler: (request, next) => { request.a = 1; } }, { request: "usr.B", handler: (request, next) => { request.b = 1; } }]/**SCHEMA_HANDLERS*/');
  const both = nextFor(oneLine, lineOf(oneLine, 'request: "usr.A"'));
  check("guided: two handlers that start on the finding's line leave the choice to the developer", () => both.suggested === null && /exactly one handler/.test(both.reason), () => both);
  check("guided: a guided proposal carries what to check by hand afterwards", () => next.checks.length > 0 && rethrow.checks.length > 0);
  check("guided: a catch block that only logs is suggested a rethrow of the caught error", () => rethrow.suggested?.diffText.includes("+\t\t\t\t\t\tthrow e;"), () => rethrow);
  const made = proposalsMod.materialize(analysis, next, "suggested");
  check("materialize: the suggested edit becomes the proposal's edits with its diff hash", () => made.ok && made.proposal.edits.length === 1 && made.proposal.diffHash === contracts.diffHashOf(made.proposal.edits) && made.proposal.diffHash === next.suggested.diffHash, () => made);
  const own = [{ start: DEMO.indexOf("await request.$context.save();"), end: DEMO.indexOf("await request.$context.save();") + "await request.$context.save();".length, text: "await request.$context.save();\n\t\t\t\t\t\tawait next?.handle(request);" }];
  check("materialize: edits the developer and agent wrote are accepted when the candidate is sound", () => proposalsMod.materialize(analysis, next, own).ok);
  const unpairs = [{ start: DEMO.indexOf("/**SCHEMA_VALIDATORS*/"), end: DEMO.indexOf("/**SCHEMA_VALIDATORS*/") + "/**SCHEMA_VALIDATORS*/".length, text: "" }];
  const refused = proposalsMod.materialize(analysis, next, unpairs);
  check("materialize: edits that unpair a marker are refused and the proposal is left as it was", () => !refused.ok && refused.problems.some((p) => p.includes("SCHEMA_VALIDATORS")) && next.edits === null, () => refused);
  check("materialize: edits outside the body, and overlapping ones, are refused",
    () => !proposalsMod.materialize(analysis, next, [{ start: 0, end: DEMO.length + 5, text: "" }]).ok && !proposalsMod.materialize(analysis, next, [{ start: 0, end: 10, text: "" }, { start: 5, end: 12, text: "" }]).ok);
  check("materialize: an edit that targets another artifact is refused", () => !proposalsMod.materialize(analysis, next, [{ artifact: "module:UsrDemoHelpers", start: 0, end: 1, text: "" }]).ok);
  const plan = proposalsMod.buildProposals(analysis).proposals.find((p) => p.rule === "plan-code-in-comment" && p.edits);
  check("materialize: a rewrite that leaves the finding it was made for is refused", () => { const same = proposalsMod.materialize(analysis, plan, [{ start: 0, end: 0, text: "" }]); return !same.ok && same.problems.some((p) => p.includes("still there")); });
  const struct = props.proposals.find((p) => p.tier === "structural");
  check("materialize: a structural proposal has no diff to make", () => !proposalsMod.materialize(analysis, struct, [{ start: 0, end: 0, text: "" }]).ok);
}

// ---- tiers, ranking, offline ----

{
  const analysis = analyseDemo();
  const props = proposalsMod.buildProposals(analysis);
  check("proposals: ranked from the most serious finding, a mechanical proposal before a guided one at the same severity",
    () => props.proposals.every((p, i) => p.rank === i + 1) && props.proposals[0].rule === "handler-without-next", () => props.proposals.map((p) => [p.rank, p.rule, p.tier]));
  check("proposals: the document matches the contract", () => contracts.validateDocument("proposals", props).ok, () => contracts.validateDocument("proposals", props).errors);
  check("proposals: structural findings of a rule in one artifact are one proposal that lists them", () => new Set(props.proposals.map((p) => p.key)).size === props.proposals.length && props.proposals.filter((p) => p.rule === "page-without-module").length === 1);
  check("proposals: ids are unique and stable between two analyses", () => new Set(props.proposals.map((p) => p.id)).size === props.proposals.length && JSON.stringify(props.proposals.map((p) => p.id)) === JSON.stringify(proposalsMod.buildProposals(analyseDemo()).proposals.map((p) => p.id)));
  const offline = proposalsMod.buildProposals(analyseDemo({ editable: null }));
  check("offline: no proposal carries a diff or a suggested edit and each says why", () => offline.mode === "offline" && offline.proposals.every((p) => p.edits === null && p.diffHash === null && p.suggested === null && /offline/.test(p.reason)));
  check("offline: materializing is refused", () => !proposalsMod.materialize(analyseDemo({ editable: null }), offline.proposals.find((p) => p.tier === "guided") || offline.proposals[0], [{ start: 0, end: 0, text: "" }]).ok);
  const md = proposalsMod.renderProposals(props, analysis.doc.findings);
  check("proposals.md: lists each proposal with its tier, where it is, what to check and the diff", () => md.includes("```diff") && md.includes("mechanical") && md.includes("After it is applied, check:") && md.includes(props.proposals[0].id), () => md.slice(0, 600));
}

// ---- staleness and resume ----

{
  const analysis = analyseDemo();
  const props = proposalsMod.buildProposals(analysis);
  const mech = props.proposals.find((p) => p.edits);
  const approvedBefore = { proposals: [{ key: "k", id: "P-1", status: "approved", diffHash: "d", artifacts: [{ key: "page:A", sourceHash: "old" }] }] };
  const freshAfter = (hash) => ({ proposals: [{ key: "k", id: "P-1", status: "proposed", diffHash: "d", artifacts: [{ key: "page:A", sourceHash: hash }] }] });
  check("refresh: an approval is kept while the body it was made for is the same and dropped when the body moved on", () => proposalsMod.refreshProposals(approvedBefore, freshAfter("old")).proposals[0].status === "approved" && proposalsMod.refreshProposals(approvedBefore, freshAfter("new")).proposals[0].status === "proposed");
  check("stale: a proposal is current while the artifacts it was built from are unchanged", () => proposalsMod.proposalIsCurrent(mech, analysis.doc));
  const moved = analyseDemo({ body: DEMO.replace("await next?.handle(request);\n", "await next?.handle(request);\n\t\t\t\t\t// more\n") });
  check("stale: a proposal is not current once the page body changed", () => !proposalsMod.proposalIsCurrent(mech, moved.doc));
  const stored = structuredClone(props);
  stored.proposals.find((p) => p.id === mech.id).status = "applied";
  const same = proposalsMod.refreshProposals(stored, proposalsMod.buildProposals(analysis));
  check("resume: a proposal with the same key and diff keeps the status a previous run recorded", () => same.proposals.find((p) => p.id === mech.id).status === "applied");
  const approvedOld = structuredClone(props);
  approvedOld.proposals.find((p) => p.id === mech.id).status = "approved";
  approvedOld.proposals.find((p) => p.id === mech.id).diffHash = "00000000";
  const changed = proposalsMod.refreshProposals(approvedOld, proposalsMod.buildProposals(analysis));
  check("resume: an approved proposal whose diff changed is proposed again, with the reason", () => { const p = changed.proposals.find((x) => x.id === mech.id); return p.status === "proposed" && /different/.test(p.reason); });
  const gone = structuredClone(props);
  gone.proposals.push({ ...mech, id: "P-gone", key: "gone", status: "approved" });
  check("resume: an approved proposal whose finding is gone is kept as stale", () => proposalsMod.refreshProposals(gone, proposalsMod.buildProposals(analysis)).proposals.some((p) => p.id === "P-gone" && p.status === "stale"));
  const guided = proposalFor(props, "handler-without-next");
  const made = proposalsMod.materialize(analysis, guided, "suggested").proposal;
  const rerun = (proposal, after = analysis) => {
    const before = structuredClone(props);
    before.proposals[before.proposals.findIndex((p) => p.id === guided.id)] = proposal;
    return proposalsMod.refreshProposals(before, proposalsMod.buildProposals(after)).proposals.find((p) => p.id === guided.id);
  };
  for (const status of ["proposed", "approved", "applied", "applied-check-pending"]) {
    check(`resume: a materialized guided proposal that is ${status} keeps its edits, its diff and its status`,
      () => { const p = rerun({ ...made, status }); return p.status === status && p.diffHash === made.diffHash && p.diffText === made.diffText && JSON.stringify(p.edits) === JSON.stringify(made.edits) && p.reason === null; }, () => rerun({ ...made, status }));
  }
  check("resume: a materialized proposal that went stale is proposed again when its finding is back", () => { const p = rerun({ ...made, status: "stale" }); return p.status === "proposed" && p.diffHash === made.diffHash; }, () => rerun({ ...made, status: "stale" }));
  const edited = analyseDemo({ body: DEMO.replace("/**SCHEMA_CONVERTERS*/{}", "/**SCHEMA_CONVERTERS*/{ }") });
  check("resume: an approved guided proposal is proposed again, with no diff, once the page body changed", () => { const p = rerun({ ...made, status: "approved" }, edited); return p.status === "proposed" && p.edits === null && /page changed/.test(p.reason); }, () => rerun({ ...made, status: "approved" }, edited));
  check("resume: a stored diff whose hash is not the one of its edits is not kept", () => { const p = rerun({ ...made, status: "approved", diffHash: "00000000" }); return p.status === "proposed" && p.edits === null && !/page changed/.test(p.reason); }, () => rerun({ ...made, status: "approved", diffHash: "00000000" }));
  const withoutFinding = { ...props, proposals: props.proposals.filter((p) => p.id !== guided.id) };
  check("resume: an applied proposal whose finding is not reported this time is kept as it is, because its edits rebuild the page",
    () => { const p = proposalsMod.refreshProposals({ proposals: [{ ...made, status: "applied" }] }, withoutFinding).proposals.find((x) => x.id === guided.id); return p?.status === "applied" && p.diffHash === made.diffHash; });
  check("resume: every proposal status is a known one", () => props.proposals.every((p) => proposalsMod.knownStatus(p.status)) && !proposalsMod.knownStatus("done"));
}

console.log(`\n=================\nPAGE-OPTIMIZER PROPOSALS GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
