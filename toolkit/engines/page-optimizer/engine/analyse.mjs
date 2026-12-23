// The analysis of Freedom pages: the shared page-quality lint run over each page's editable body and the client modules it
// imports, every finding given an identity, a severity and offset spans into the artifact it is in. Nothing here writes:
// the result is the `findings` document of `contracts.schema.json` and the texts the recipes read.
import { QUALITY_RULES, lintPage, lintRunQuality } from "../../_page-quality/engine/quality.mjs";
import { applyClioPolicy, clioGapOf, clioRunOf } from "../../_page-quality/engine/clio-lint.mjs";
import { parseDefineModule, parseJsExpression } from "../../_page-quality/engine/ast.mjs";
import { CONTRACT_VERSION, EXIT, artifactKey, findingId, normalizeSnippet, sha256 } from "./contracts.mjs";
import { dependencyGraph, graphDocumentOf } from "./graph.mjs";
import { CODE_SECTIONS, entryOf, lineOfOffset, lineSpanOf, sectionLineOffset, splitBody, textOfSpan } from "./sections.mjs";
import { classifyOpenEffects } from "./runtime.mjs";
import { rankOfSeverity, severityOf } from "./severity.mjs";

const NOT_DATA = new Set(["rule", "section", "line", "text", "clio", "module", "advisory", "clioRule"]);

// A reader over a `{ name: source }` map, in the shape `dependencyGraph` takes.
export const readerOfMap = (map) => (name) => (Object.hasOwn(map || {}, name)
  ? { state: "read", text: map[name] }
  : { state: "missing" });

// The span of the comment that starts on `line` (1-based) of `text`, in the offsets of `text`; null when there is none.
// The comments of a section or module, parsed once per text: every plan-code finding of the same text asks for them, and parsing
// the text again for each one makes an analysis cost findings times page size.
const commentCache = new Map();
const MAX_COMMENT_CACHE = 16;
function commentsOf(text, isModule) {
  const key = (isModule ? "m:" : "s:") + text;
  if (commentCache.has(key)) return commentCache.get(key);
  const comments = [];
  if (isModule) parseDefineModule(text, { locations: true, onComment: comments });
  else parseJsExpression(text, { locations: true, onComment: comments });
  if (commentCache.size >= MAX_COMMENT_CACHE) commentCache.delete(commentCache.keys().next().value);
  commentCache.set(key, comments);
  return comments;
}

function commentSpanAt(text, line, isModule) {
  const c = commentsOf(text, isModule).find((x) => x.loc.start.line === line);
  // A section is parsed inside a wrapping parenthesis, which shifts every offset by one.
  const shift = isModule ? 0 : 1;
  return c ? [c.start - shift, c.end - shift] : null;
}

// Where a raw finding sits: `{ artifact, span }` with the span in the offsets of the artifact's own text.
function locate(raw, ctx) {
  if (raw.module) {
    const text = ctx.modules.get(raw.module);
    if (text == null) return { artifact: artifactKey({ kind: "module", name: raw.module }), span: null };
    const span = raw.rule === QUALITY_RULES.planCodeInComment ? commentSpanAt(text, raw.line, true) : lineSpanOf(text, raw.line);
    return { artifact: artifactKey({ kind: "module", name: raw.module }), span, text };
  }
  if (raw.clio) return { artifact: ctx.pageKey, span: lineSpanOf(ctx.body, raw.line), text: ctx.body };
  const section = ctx.split.sections[raw.section];
  if (!section || !raw.line) return { artifact: ctx.pageKey, span: null, text: ctx.body };
  if (raw.rule === QUALITY_RULES.planCodeInComment) {
    const inner = commentSpanAt(section.text, raw.line, false);
    return { artifact: ctx.pageKey, span: inner ? [section.start + inner[0], section.start + inner[1]] : null, text: ctx.body };
  }
  const start = sectionLineOffset(section, raw.line);
  const span = lineSpanOf(ctx.body, lineOfOffset(ctx.body, start));
  return { artifact: ctx.pageKey, span, text: ctx.body };
}

function documentFinding(raw, ctx) {
  const where = locate(raw, ctx);
  const spans = where.span ? [where.span] : [];
  const snippet = where.span ? textOfSpan(where.text, where.span) : raw.text;
  const data = Object.fromEntries(Object.entries(raw).filter(([k]) => !NOT_DATA.has(k)));
  return {
    rule: raw.rule, severity: severityOf(raw), artifact: where.artifact, layer: ctx.layerName,
    origin: raw.clio ? "clio" : "toolkit", section: raw.section || "", line: Number.isInteger(raw.line) ? raw.line : 0,
    spans, snippet, message: raw.text, advisory: Boolean(raw.advisory), data,
  };
}

// Ids need the occurrence index of a snippet within its artifact, so they are given once all findings of a page are known.
function identify(findings) {
  const counts = new Map();
  const ordered = [...findings].sort((a, b) => (a.spans[0]?.[0] ?? a.line) - (b.spans[0]?.[0] ?? b.line));
  for (const f of ordered) {
    const key = `${f.rule}|${f.artifact}|${normalizeSnippet(f.snippet)}`;
    f.occurrence = counts.get(key) || 0;
    counts.set(key, f.occurrence + 1);
    f.id = findingId({ rule: f.rule, artifact: f.artifact, snippet: f.snippet, occurrence: f.occurrence });
  }
  const seen = new Set();
  return findings.filter((f) => (seen.has(f.id) ? false : (seen.add(f.id), true)));
}

const compareFindings = (a, b) => rankOfSeverity(a.severity) - rankOfSeverity(b.severity)
  || a.artifact.localeCompare(b.artifact) || a.line - b.line || a.rule.localeCompare(b.rule) || a.id.localeCompare(b.id);

// The findings of every page of `inputs`, as `[{ doc, ctx }]`. `wholeRun` says `inputs` are all the pages of the scope, which
// is what makes an export nobody imports known to be unused.
export function analyseAll(inputs, { includeAgentCodes = false, wholeRun = false, constantsGuids = [], clio = true } = {}) {
  const prepared = inputs.map((input) => prepare(input));
  const pages = Object.fromEntries(prepared.map((p) => [p.schemaName, p.entry]));
  const modules = Object.fromEntries(prepared.flatMap((p) => [...p.graph.texts]));
  const byPage = lintRunQuality(pages, Object.keys(modules).length ? modules : null, new Set(), wholeRun, new Set(), { planCodes: includeAgentCodes });
  // The run lint has no result for a page without code sections; such a page still has resource strings to check.
  for (const [name, entry] of Object.entries(pages)) if (byPage.get(name) === null) byPage.set(name, lintPage(entry, { planCodes: includeAgentCodes }));
  const clioRun = clio ? clioRunOf({ pages: Object.fromEntries(prepared.map((p) => [p.schemaName, { ...p.entry, body: p.body, schemaName: p.schemaName }])), modules }) : new Map();
  const guids = new Set(constantsGuids.map((g) => String(g).toLowerCase()));
  return prepared.map((p) => compose(p, byPage, clioRun, guids, clio, { includeAgentCodes, constantsGuids }));
}

export function analyse(input, options = {}) {
  return analyseAll([input], { ...options, wholeRun: false })[0];
}

function prepare(input) {
  const body = String(input.body ?? "");
  const schemaName = input.schemaName;
  const split = input.entry && !body ? { sections: {}, problems: [] } : splitBody(body);
  const entry = input.entry && !body ? input.entry : entryOf(split, { resources: input.resources || null, schemaName });
  const readBody = input.readBody || readerOfMap(input.modules);
  const graph = dependencyGraph(entry, readBody, { schemaName });
  return { input, body, schemaName, pageKey: artifactKey({ kind: "page", name: schemaName, schemaUid: input.editable?.schemaUid }), split, entry, graph };
}

function compose(p, byPage, clioRun, guids, clioWanted, options) {
  const { input, body, schemaName, split, entry, graph } = p;
  const ctx = { body, split, schemaName, pageKey: p.pageKey, modules: graph.texts, layerName: input.layerName || "", entry, input, options };
  const gaps = [];
  if (input.entry && !body) gaps.push({ kind: "no-body", artifact: p.pageKey, reason: "only a saved bundle was given, so findings carry no position in the editable body" });
  for (const problem of split.problems) gaps.push({ kind: "markers", artifact: p.pageKey, reason: `${problem.marker} ${problem.reason}` });
  const lint = byPage.get(schemaName);
  const raws = [...(lint?.findings || [])];
  for (const name of lint?.unreadable || []) gaps.push({ kind: "unparsed", artifact: p.pageKey, reason: `${name} did not parse` });
  const runModules = byPage.modules?.get(schemaName);
  if (runModules) raws.push(...runModules.findings);
  raws.push(...clioFindings(p, clioWanted ? clioRun.get(schemaName) : null, clioWanted, guids, gaps));
  const layered = layerFindings(input, options, gaps);
  const findings = identify([...raws.map((raw) => documentFinding(raw, ctx)), ...layered]).sort(compareFindings);
  const artifacts = artifactsOf(p, gaps);
  const unreadable = Object.keys(split.sections).length === 0 && !CODE_SECTIONS.some((name) => typeof entry[name] === "string");
  if (unreadable) gaps.push({ kind: "unreadable", artifact: p.pageKey, reason: "the body has no marked section" });
  const summary = summaryOf(findings, unreadable);
  const editable = input.editable || null;
  const partial = gaps.length > 0 || artifacts.some((a) => a.readState !== "read");
  const doc = {
    contract: CONTRACT_VERSION, kind: "findings", mode: editable?.checksum ? "live" : "offline", partial,
    page: { schemaName, environment: input.environment ?? null, layersRead: input.layersRead ?? Boolean(input.layers?.length) },
    options: { includeAgentCodes: Boolean(options.includeAgentCodes) }, artifacts, findings, graph: graphDocumentOf(graph),
    baseline: editable?.checksum ? { checksum: editable.checksum, schemaUid: editable.schemaUid ?? null, packageUid: editable.packageUid ?? null,
      packageName: editable.packageName ?? null, capturedAt: input.capturedAt ?? null } : null,
    gaps, summary,
  };
  return { doc, ctx };
}

// clio's findings for the page under the toolkit's policy, or the gap that says why there are none.
function clioFindings(p, result, clioWanted, guids, gaps) {
  if (!clioWanted) {
    gaps.push({ kind: "clio-skipped", artifact: p.pageKey, reason: "clio's page lint was not requested, so only the toolkit's rules ran" });
    return [];
  }
  if (result?.status === "ok") return applyClioPolicy(result.findings, { constantsGuids: guids });
  const gap = clioGapOf(result);
  if (gap) gaps.push({ kind: `clio-${gap.kind}`, artifact: p.pageKey, reason: gap.text });
  return [];
}

// The count of findings per severity and the exit code they make.
function summaryOf(findings, unreadable) {
  const summary = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) summary[f.severity] += 1;
  if (unreadable) summary.exit = EXIT.unreadable;
  else summary.exit = summary.high + summary.medium > 0 ? EXIT.findings : EXIT.clean;
  return summary;
}

// The toolkit's findings in the bodies of the parent layers, each filed under its layer. Only the layer's own code is linted here:
// the modules it imports are the page's, and clio's lint runs on the editable layer alone.
function layerFindings(input, options, gaps) {
  const out = [];
  for (const layer of input.layers || []) {
    if (typeof layer.body !== "string") continue;
    const key = artifactKey({ kind: "layer", name: layer.name, schemaUid: layer.schemaUid });
    const result = analyse({ schemaName: layer.name, body: layer.body, modules: input.modules, layerName: layer.name },
      { includeAgentCodes: options.includeAgentCodes, constantsGuids: options.constantsGuids, clio: false });
    for (const gap of result.doc.gaps) if (["unparsed", "markers", "unreadable"].includes(gap.kind)) gaps.push({ ...gap, artifact: key });
    for (const f of result.doc.findings) if (f.artifact === result.ctx.pageKey) out.push({ ...f, artifact: key });
  }
  return out;
}

function layerArtifact(layer, gaps) {
  const read = typeof layer.body === "string";
  const state = read ? "read" : (layer.state || "unread");
  if (state !== "read") gaps.push({ kind: "layer-not-read", artifact: layer.name, reason: `the body of layer ${layer.name} was not read (${state})` });
  return { key: artifactKey({ kind: "layer", name: layer.name, schemaUid: layer.schemaUid }), kind: "layer", name: layer.name,
    schemaUid: layer.schemaUid ?? null, packageUid: layer.packageUid ?? null, packageName: layer.packageName ?? null,
    hierarchyLevel: layer.hierarchyLevel ?? null, editable: false, sourceHash: read ? sha256(layer.body) : null, readState: state,
    ...(read ? { openEffects: classifyOpenEffects(layer.body) } : {}) };
}

function moduleArtifact(node, text, gaps) {
  const key = artifactKey({ kind: "module", name: node.name });
  if (node.state !== "read") {
    const why = node.reason ? `: ${node.reason}` : "";
    gaps.push({ kind: "module-not-read", artifact: key, reason: `module ${node.name} is ${node.state}${why}` });
  }
  return { key, kind: "module", name: node.name, schemaUid: null, packageUid: null, packageName: null,
    hierarchyLevel: null, editable: false, sourceHash: text == null ? null : sha256(text), readState: node.state };
}

function artifactsOf(p, gaps) {
  const { input, body, schemaName, graph } = p;
  const editable = input.editable || null;
  const out = [{
    key: p.pageKey, kind: "page", name: schemaName, schemaUid: editable?.schemaUid ?? null, packageUid: editable?.packageUid ?? null,
    packageName: editable?.packageName ?? null, hierarchyLevel: input.hierarchyLevel ?? null,
    editable: Boolean(editable?.checksum && editable.exists !== false), sourceHash: sha256(body), readState: "read",
  }];
  if (input.layersProblem) gaps.push({ kind: "layers-not-read", artifact: p.pageKey, reason: input.layersProblem });
  for (const layer of input.layers || []) out.push(layerArtifact(layer, gaps));
  for (const node of graph.nodes) if (node.kind === "module") out.push(moduleArtifact(node, graph.texts.get(node.name), gaps));
  return out;
}
