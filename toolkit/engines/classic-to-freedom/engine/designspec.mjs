// engine/designspec.mjs — render the per-page design spec (references/page-design-spec.md format) as a
// ready-to-present Markdown artifact, DETERMINISTICALLY, from the Freedom ChangeSet.
//
// Why this exists: telling the agent (in prose) to "produce a per-page design spec" repeatedly produced a
// loose PARAPHRASE — no per-field table, features mislabelled. The agent cannot paraphrase a table it did
// not write, so the engine emits it and the skill presents it verbatim.
//
// The spec is ONE layout table (structure + contents, no repetition) + a Logic table (behaviour that is
// not layout) + a Confirm list (the ⚠ worklist). Input = the runMigration() result. Output = Markdown.
// Markdown tables cannot merge cells, so the Region column REPEATS per row (grouped, first-seen order).

// UNTRUSTED-INPUT HARDENING. Captions, titles, entity/column/detail/process/page names and notes are
// STAND-DERIVED — they end up in the Markdown plan the agent presents "verbatim" and acts on. A raw
// newline, control char, heading (`#`), blockquote (`>`) or table pipe in one of them can break the table
// OR inject a line that reads as an instruction (indirect prompt injection into a doc the agent executes).
// `strip` normalizes EVERY value to a single inert line (control chars / CR / LF / tabs -> space) before it
// enters the Markdown — this alone kills all line-based injection (headings/quotes/fences/new table rows),
// since an injected char cannot start a new line. Safe for engine-authored text too (single-line).
import { RECONCILE_MODE_CLASSIC } from "./reconcile-modes.mjs";
import { analyzePageCode, findingCount, findingPhrases, moduleGapText as moduleGapTextOf, pageCodeFindings, pageCodeGapOf, pageSentRequests } from "./codemap.mjs"; // the `Page code` row measures what the writer's code map shows
import { HEADER_TOP_REGION, resourceKey } from "./engine.mjs"; // canonical resource-key normalization + the shared "Header / top" region sentinel
// The guidance item that OWNS the canonical settings for Feed / Attachments, the companion artifact an attachments
// component is inert without, and the two resolvers that say which plan row is covered by that item. Both constants
// are NAMES this file renders; neither is a property value.
import { ATTACHMENTS_DATA_SOURCE, FEATURE_ATTACHMENTS, STANDARD_COMPONENTS_GUIDANCE_ID, analogsOf, cardActionSignals, featureGuidanceId, featureVerifyExtraTypes, featureVerifyType, knownCardActions, widgetFeature, widgetGuidanceId } from "./mapping-table.mjs"; // the feature -> crt.* gate types, from the ONE shared table, and a feature's OTHER required halves
import { ENTITY_RULES_DELIVERABLE, FEATURE_UNAVAILABLE, LIST_DECISION_KIND, LIST_FILTER_TYPE, LIST_GRID, SECRET_TYPE_LABELS, VISIBLE_BINDING, conditionsText, inheritedActionItem, withheldFeatureId, withheldIds } from "./mapper.mjs"; // the grid + filter control the ChangeSet targets — the gate must require the same
import { NAME_KINDS, bundleCustomNames, foreignNames, handlerEntriesByRequest, isObj, moduleAliases, prefixesOf } from "../../_page-quality/engine/bundle.mjs";
import { conventionsPlanLines } from "./conventions.mjs";
import { CLIO_ROW_RULES, MODULE_BODY_RULES, QUALITY_ROW_RULES, QUALITY_RULES, qualityRunKey, runModuleLint, runQualityOf } from "../../_page-quality/engine/quality.mjs";
import { clioGapOf, skippedReason } from "../../_page-quality/engine/clio-lint.mjs";
import { CSHARP_ROW_RULES, CSHARP_RULES, isClioSchemaRule, lintServerSchemas } from "./csharp.mjs";
import { normalize as normalizeDiagnostics, render as renderDiagnosticsBlock } from "./diagnostics.mjs"; // the `### Run diagnostics` block, one format for chat, worklog and plan
import { CARD_DASHBOARDS_PREFIX, DASHBOARD_RIGHTS_PREFIX, DATA_ON_OPEN_CHOICES, PLAN_QUESTION_KINDS, audienceOf, choiceLabel, dataOnOpenQuestion, sectionRecordOwner } from "./plan-questions.mjs";
import { DIRECTIVE_FILED, DIRECTIVE_JUDGED, DIRECTIVE_REQUIRES, RUN_SCOPE, directiveCovers, directiveRowId, premiseId, userDecision } from "./directives.mjs";
import { isFiledGateRow } from "./split.mjs";
import { PROCESS_KIND, PROCESS_VK_RESOLVERS, processPagePlanLines, processPageRows, recordColumnOf } from "./process-page.mjs";
import { previewPagePlanLines, previewPageRows } from "./preview-page.mjs";
import { BLOCK_ROWS_RULE, CONTENT_ROWS, holdsBlocks, stretchedBlocks } from "./block-sizing.mjs";
import { OPEN_EDIT_VK_RESOLVERS, declinesObject, openEditPagePlanLines, openEditPageRows, openEditSaveRows, openEditOtherTypeRows, openEditTypeRows, opensSharedDefault } from "./open-edit-page.mjs";
import { LAUNCHED_VK_RESOLVERS, launchedProcessNames, launchedProcessesPlanLines, launchedProcessesRows } from "./launched-processes.mjs";
import { PROCESS_RETURN_VK_RESOLVERS, processReturnRows } from "./process-return.mjs";
import { IDENT, calledIn, codeOnly, reEsc } from "../../_page-quality/engine/sourcetext.mjs";
import { moduleCallsIn, walkModuleCalls } from "../../_page-quality/engine/modulewalk.mjs";

export { reEsc } from "../../_page-quality/engine/sourcetext.mjs";

const strip = (s) => (s == null ? "" : String(s)
  .replace(/^\$/, "")                        // drop the binding `$` sigil (display, not a value)
  .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF]/g, "") // bidi/zero-width controls (Trojan-Source CVE-2021-42574) -> REMOVE (they reorder/hide rendered text)
  // eslint-disable-next-line no-control-regex -- deliberate: removes C0/C1 controls from untrusted input
  .replace(/[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g, " ") // control/CR/LF/tab + Unicode line/para separators -> space
  .trim());
// `esc` is for STAND-DERIVED VALUES placed in table cells / inline code spans. On top of strip it (a)
// escapes the table pipe and (b) neutralizes backticks to an inert look-alike (U+02CB) so a value can never
// break out of an inline `code` span — a real caption/identifier never legitimately contains a backtick.
// (Engine-authored reason/note text keeps `strip`, not `esc`, so its intentional `code` spans survive.)
// On top of strip: neutralize every construct that could be ACTIVE Markdown/HTML in a rendered plan — the
// table pipe, an inline code-span breakout (backtick), an HTML tag (`<img onerror=…>` → angle brackets are
// HTML-encoded so it can never be a tag), and a Markdown link/image (`[x](javascript:…)` / `![x](…)` → break
// the `](` so it renders literally). `&` is left as-is: a legitimate caption like "R&D" must read cleanly, and
// since `<`/`>` are encoded there is no tag for a bare `&` to complete.
export const esc = (s) => strip(s)
  .replaceAll("`", "ˋ")
  .replaceAll("|", String.raw`\|`)
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll("](", String.raw`]\(`);
// A value rendered on its OWN line (not after an inline label) must ALSO not START with a Markdown block
// marker — `#` `>` `-` `+` `*` or `N.` — else e.g. "## Boom" becomes a real heading. Escapes the leading
// marker. (Inline fills after a `**Label:**` prefix are already inert; only bare-line values need this.)
const escBareLine = (s) => String(s).replace(/^(\s*)([#>*+~=-]|\d+\.)/, String.raw`$1\$2`);
const isField = (o) => !!o?.values?.control;
// A form's "content field" count for STRUCTURE gates (hollow-form / typed / child folds). A bound INPUT is either
// control-bound (every normal field) OR a `crt.ImageInput` — which binds through `value`, NOT `control`. Counting
// only `values.control` (as the fold gates did) made an image-only quick-add form (photo / signature — squarely in
// mini-page domain) read as 0 fields → a false "EMPTY Layout, do not proceed" hard-block / mis-template.
// This is the ONE shared field-count, aligned with renderVerify (which likewise expects fields + image inputs).
// NB deliberately NOT folded into `isField`: that predicate feeds the Layout fields TABLE (which strips
// `values.control`) and images render via their own rowsForImages path — merging them would break the table.
export const countFormFields = (diff) =>
  (diff || []).filter((o) => o?.values && (o.values.control != null || o.values.type === "crt.ImageInput")).length;
const DASH = "—";

// Climb the emitted insert tree from a container to the region that holds it: a tab → that tab,
// SideAreaProfileContainer → the side profile (with the island container appended, #9b), Header → header,
// else the raw container name (a base-template container not re-emitted here).
// The nearest CAPTIONED group label for a container, or null — resolved real text OR a human-readable key, but
// NOT an auto-generated hex-hash noise key. Extracted so the region resolver stays under Sonar CC 15.
export function captionGroupLabel(o, resources) {
  const raw = o.values?.caption;
  if (!raw) return null;
  const t = resources[resourceKey(raw)] ?? resourceKey(raw);
  const resolved = resources[resourceKey(raw)] != null;
  // Auto-generated designer keys carry a hash chunk (e.g. `Tab67ea6463TabLabelGroupc1bf3d46…`) — a hex run that
  // always contains DIGITS. A bare `/[0-9a-f]{6}/` also matched ordinary hex-LETTERED words (facade, decade, beaded),
  // wrongly suppressing a real unresolved caption. Anchor to the auto-key shape: a hex run of >=6 that contains a
  // digit (a GUID's first segment qualifies too) — pure-letter hex words do not trip it.
  const hexRun = t.match(/[0-9a-f]{6,}/i);
  const looksNoise = !!hexRun && /\d/.test(hexRun[0]);
  return (resolved || !looksNoise) ? esc(t) : null;
}
// a caption is a `$Resources.Strings.<key>` binding; show its human text from the resource map
// (the plan stays readable) — fall back to the key when the text is not resolved.
// A caption reaches here in ONE of two localizable forms and they normalize differently:
//   group / field : `$Resources.Strings.<key>`      -> resourceKey() (which also strips a `#en-US` culture anchor)
//   TAB           : `#ResourceString(<key>)#`       -> the key is INSIDE the delimiters
// `resourceKey` strips everything from the first `#`, so a tab caption would normalize to "" and every tab
// Region would render as a bare `Tab · `. Match the tab form FIRST and leave `resourceKey` alone — its
// `#`-strip is the culture-anchor rule a live golden pins (`$Resources.Strings.Foo#en-US` -> `Foo`).
// Shared by the plan side (`regionResolver`) and the verify side (`pageContainersOf`).
const RESOURCE_STRING_CALL = /^#ResourceString\(([^)]+)\)#$/;
function captionKeyOf(raw) {
  const m = RESOURCE_STRING_CALL.exec(String(raw ?? "").trim());
  return m ? m[1].trim() : resourceKey(raw);
}
const capText = (raw, resources = {}) => { const k = captionKeyOf(raw); return resources[k] ?? k; };
function regionResolver(viewConfigDiff, resources = {}) {
  const byName = new Map(viewConfigDiff.map((o) => [o.name, o]));
  const label = (o) => esc(o.values?.caption ? capText(o.values.caption, resources) : o.name);
  // a profile island container often has NO caption (it is a visual grouping, e.g. `ContactContainer`) but is
  // a DISTINCT `crt.GridContainer` — keep the islands apart in the Region by falling back to its own name
  // (minus the `Container` suffix) when no captioned group is found, so the 2 islands don't collapse to one flat
  // "Side profile" (which dropped the island distinction from the Layout table).
  const islandLabel = (name) => esc(String(name).replace(/Container$/, ""));
  // Side profile Region label: keep the (possibly uncaptioned) island distinct so >1 island doesn't collapse.
  const profileRegionLabel = (group, prev) => {
    const island = group || (prev ? islandLabel(prev) : null);
    return island ? `Side profile › ${island}` : "Side profile";
  };
  // Tab Region label, with the nearest captioned group appended when present.
  const tabRegionLabel = (o, group) => group ? `Tab · ${label(o)} › ${group}` : `Tab · ${label(o)}`;
  return (parentName) => {
    // `group` = the nearest CAPTIONED ancestor container (a real field group like "Sender" / "Additional
    // delivery info") between the field and its tab/profile. Surfacing it keeps the Region column showing the
    // GROUP, not just the flat tab — grouping was being lost (fields read as one flat list under the tab).
    // `prev` tracks the container we came FROM (the child of the profile/tab we resolve into) so an uncaptioned
    // island still resolves to its own container identity.
    let p = parentName, hops = 0, group = null, prev = null;
    while (p && hops++ < 64) {
      if (p === "SideAreaProfileContainer") return profileRegionLabel(group, prev);
      if (p === "HeaderContainer") return "Header";
      // (removed a legacy hardcode that mapped `GeneralInfoTabContainer` → "⚠ fallback (unresolved)" — it dates
      // from when that container was a catch-all with no real tab. The mapper now emits it as a proper `crt.TabContainer`
      // (isTab, caption "General information"), so the normal tab climb below resolves it to "Tab · General
      // information". The hardcode short-circuited BEFORE that check and falsely flagged ~20 real General-info
      // fields as unresolved on every page that has this tab.)
      const o = byName.get(p);
      if (!o) return esc(p);
      if (o.values?.type === "crt.TabContainer") return tabRegionLabel(o, group);
      // nearest captioned group wins (a hex-hash noise key is dropped — still surfaced as a [group-caption] ⚠).
      if (group == null) group = captionGroupLabel(o, resources);
      prev = p;
      p = o.parentName;
    }
    return esc(parentName);
  };
}

// field display name = its human title (PLAN-only `titleText` metadata; the page itself auto-labels from the
// entity column), else the column code.
const dispLabel = (o) => o.values?.titleText || strip(o.values?.control);
const humanizeAction = (a) => ({ "make-required": "required", "make-optional": "optional", "make-read-only": "read-only", "make-editable": "editable", "show-element": "visible", "hide-element": "hidden" }[a] || a);
// demote a nested design spec's Markdown headings two levels (## → ####, ### → #####, capped at ######)
// so a child page's spec reads as a subsection under the parent plan's `#### Child page:` heading.
const demoteHeadings = (md, shift = 2) => String(md).replace(/^(#{2,6}) /gm, (_m, h) => "#".repeat(Math.min(6, h.length + Math.max(0, shift))) + " ");
// A detail's custom ADD/EDIT mechanism (from migrate.mjs detection) → a short ⚠ suffix so the rebuild reproduces
// the real add flow (lookup / service / inline grid) rather than a plain related list.
const addModeText = (am) => {
  if (!am) return "";
  const p = [];
  if (am.lookup) p.push("add via lookup (pick existing)");
  if (am.service) p.push(`service \`${esc(am.service)}${am.method ? "." + esc(am.method) : ""}\``);
  if (am.editableGrid) { const cols = (am.editableColumns || []).length ? ` (${am.editableColumns.map(esc).join("/")})` : ""; p.push(`inline-editable${cols}`); }
  if (!p.length && am.openCardOverridden) p.push("custom add flow");
  const add = p.length ? ` — ⚠ ${p.join(", ")}; reproduce with a custom Freedom add handler (verify any service is deployed)` : "";
  const rows = rowActionsNote(am);
  return add + (rows ? ` — ${rows}` : "");
};
// The removed Classic row actions the Freedom rows must drop. Edit is left out: a Freedom related-list row has no
// separate Edit action — it opens on click — so a removed Classic Edit asks nothing of the rows. Open is dropped when
// a Classic row opens nothing. The one place this rule lives; the plan decision, the Layout note and the Detail
// features rows read it.
export const freedomRowActionsToDrop = (removed = [], opensNothing = false) => [...(opensNothing ? ["Open"] : []), ...removed.filter((a) => a !== "Edit")];

// A detail's row-action overrides (from migrate.mjs detection) → a short ⚠ note naming what the Freedom rows must not
// offer, or that an override could not be read and must be checked by hand.
function rowActionsNote(am) {
  const drop = freedomRowActionsToDrop(am?.rowActionsRemoved, am?.rowsOpenNothing);
  const notes = [];
  if (drop.length) notes.push(`⚠ no row ${drop.map(esc).join("/")}${am?.rowsOpenNothing ? " (rows open nothing — links off)" : " (keep open-on-click)"}`);
  if (am?.rowActionsUnreadable?.length) notes.push("⚠ row-action override unread — check by hand");
  return notes.join(" · ");
}

// ---- Layout-table row builders (one per element category) — each returns an array of { region, sort, cells }.
// Extracted from renderDesignSpec so it stays under Sonar CC 15 (S3776). ----
// The name a plan heading uses for the page: its entity, or for a page only a process step opens its schema name.
// Such a page is named by its schema, never by the entity its Classic chain names.
export const pageTitleOf = (result) => (result.processPage && result.processPage.kind !== PROCESS_KIND.OPENED ? `${result.processPage.pageName || "?"} (process page)` : result.entity || "?");
// The form page's own label: a process page's title already says what it is.
const pageHeadingLabel = (entity, opts) => (opts.processPage ? entity : `${entity} form page`);
// Where a field's value comes from: the page's object, or a page parameter the process fills. A hashed or encrypted
// parameter is never read by its field.
const objectSource = (column) => `PDS.${column}`;
function fieldSourceOf(processPage) {
  if (!processPage) return objectSource;
  const parameters = new Set(processPage.parameters);
  return (column, type) => {
    const own = processPage.recordColumns[column] ?? recordColumnOf(column, processPage.records);
    if (own !== null) return processPage.object ? objectSource(own) : `record field ${column}`;
    if (processPage.object && !parameters.has(column)) return objectSource(column);
    return `page parameter ${column}` + (SECRET_TYPE_LABELS.has(type) ? ", not bound" : "");
  };
}
function rowsForFields(fields, regionOf, sourceOf = objectSource) {
  return fields.map((f) => {
    const col = strip(f.values.control);
    const v = f.values || {};
    const type = esc(v.typeLabel || v.type) + (v.refSchema ? ` (${esc(v.refSchema)})` : "");
    // Intrinsic field state only; business rules (required/visibility conditions) live in the Logic table. The Rule
    // cell carries `hidden` (a client `visible:false`) beside `read-only` so the `classic-layout` mode reproduces the Classic
    // status, not just the position. `required` is deliberately absent — it is a rule, never a field-intrinsic value.
    const ro = v.readOnlyStatic ? "read-only (static in Classic)" : "read-only";
    const rule = [v.readOnly ? ro : null, v.visible === false ? "hidden" : null].filter(Boolean).join(" · ") || DASH;
    // COMPACT per-field marker — the full cross-datasource recipe is printed ONCE under the Layout table (see
    // `linkedFieldsNote`), not repeated verbatim on every linked field (it was ~5× the same paragraph on a page).
    const nearestNote = Array.isArray(v.linkedNearest) && v.linkedNearest.length ? ` · if renamed, nearest: ${v.linkedNearest.map(esc).join(", ")}` : "";
    const linked = v.linkedValue ? "↳ linked (read-only) — bind via the lookup (recipe below)" + nearestNote : null;
    const tip = v.tip?.content ? `tip: ${esc(v.tip.content)}` : null;
    const label = v.labelKey ? `label \`${esc(v.labelKey)}\` ← ${esc(v.labelSource || "?")}` : null;
    const additional = [linked, label, tip].filter(Boolean).join(" · ") || DASH;
    return { region: regionOf(f.parentName), sort: 0, cells: [esc(dispLabel(f)), type, esc(sourceOf(col, v.typeLabel)), rule, additional], position: posCell(v) };
  });
}
// The field's CONVERTED Freedom-grid position (`values.layoutConfig`, computed by the mapper from the
// Classic coordinates: left island = 1 col, tab/group = 2 cols, wide header = 24). The `classic-layout` reconcile
// mode places each field at exactly this cell, so the spec must SHOW it; `overlay` ignores it. Read-only cell, so
// it is inert data in the plan the user presents. `r`ow · `c`olumn · `w`idth(colSpan, only when it spans >1).
export function posCell(v) {
  const lc = v?.layoutConfig;
  if (lc?.row == null || lc?.column == null) return DASH;
  const width = lc.colSpan > 1 ? ` · w${lc.colSpan}` : "";
  return `r${lc.row} · c${lc.column}${width}`;
}
function rowsForDetails(details, tabRegion) {
  return (details || []).map((d) => {
    const depNote = d.dependency ? ` · by ${esc(d.dependency.attributePath)}` : " · ⚠ FK";
    const src = `${esc(d.entity || "?")}${depNote}`;
    const cols = d.columns?.length ? `cols: ${d.columns.map(esc).join(" · ")}` : "";
    let editNote = "";
    if (d.editable) {
      const editCols = (d.editable.columns || []).length ? ` — editable: ${d.editable.columns.map(esc).join(" · ")}` : "";
      // the human fact only: inline-editable + which columns. HOW to enable it on a
      // crt.DataGrid (`features.editable.enable` / `itemsCreation`, resolved via get-component-info) is builder
      // mechanics, not plan content.
      editNote = `⚠ INLINE-EDITABLE${editCols}`;
    }
    const add = [unplacedNote(d), cols, editNote, rowActionsNote(d.addMode), detailTextsNote(d)].filter(Boolean).join(" · ") || DASH;
    return { region: d.tab ? tabRegion(d.tab) : "⚠ unplaced", sort: 1, cells: [esc(d.caption || d.detailSchema || d.entity), d.editable ? "Editable list" : "Related list", src, DASH, add] };
  });
}
// A detail Classic declares but never places: the Layout row stays, and says it waits for the user's approval.
const unplacedNote = (d) => (d.unplaced ? "⚠ not shown in Classic — build only on approval (⚠ Confirm `[detail-unplaced]`)" : null);
// Where a related list's title comes from and the texts its detail shows, as page keys with their en-US text.
function detailTextsNote(d) {
  const title = d.captionKey ? `title \`${esc(d.captionKey)}\` ← ${esc(d.captionSource || "?")}` : "⚠ no Classic title — see ⚠ Confirm";
  const shown = (d.texts || []).filter((t) => t.text != null)
    .map((t) => `\`${esc(t.key)}\` "${esc(t.text)}" ← ${esc(t.source)}`);
  return [title, shown.length ? "texts: " + shown.join(" · ") : ""].filter(Boolean).join(" · ");
}
// THE ROUTE TO THE CANONICAL SETTINGS, in ONE place, because the plan says it in two (the Layout
// table's Source cell and the coverage rows the build is gated on) and a run that pointed at the guidance item in
// one of them and improvised in the other would be the duplication all over again. The call is printed verbatim so
// it can be pasted: the values are a `get-guidance` away, and they are deliberately nowhere in here.
const GUIDANCE_CALL = `\`get-guidance name=${STANDARD_COMPONENTS_GUIDANCE_ID}\``;
// Appended to the Layout table's Source cell, which is the line a builder reads when it learns this component is
// on the page. It says nothing about WHETHER the component is built or re-bound — that is the rest of the cell's
// job — because the item covers both: merging onto a template-shipped container and inserting outright need the
// same property set, and a page that merged still owes its own configuration.
const GUIDANCE_ROUTE = ` · configure it from ${GUIDANCE_CALL} — that item owns the canonical property set; this plan names none of the values, and none may be invented`;
// The same route, compressed to what fits at the end of a gated checklist row.
const GUIDANCE_POINTER = `settings: ${GUIDANCE_CALL}`;
/* THE MERGE-vs-INSERT DECISION IS THE BUILDER'S, AND THE PLAN SAYS SO RATHER THAN GUESSING IT.
   Whether a Freedom form template already ships Feed or Attachments is a fact about THAT template's merged bundle,
   readable only on a stand. `migrate.mjs` renders this plan OFFLINE, under plain `node`, with no clio and no stand,
   so this engine cannot resolve it; `meta.templateProvided` is a flat per-row flag that answers the same for every
   template, which makes it a coin toss dressed as a fact. Both faces of that toss are damaging:
     ADD over a template that DOES ship the component → the builder `insert`s a second element of the same name into
       a container the template already filled, and `update-page` validates the DIFF it was sent rather than the
       merged result, so the page ships with a duplicate and nothing is raised;
     template-provided over a template that does NOT ship it → the component is never built at all.
   Template inheritance makes the first case ordinary rather than exotic: a template that extends another inherits
   its containers and their contents, so a component absent from the child's own body can still be on the page.
   So the cell names the template this plan targets and states the check the builder can actually perform, instead
   of asserting a verdict this engine has no way to hold. Scoped to the components the guidance item covers — every
   other feature and widget keeps its own disposition, because each has its own recipe and its own answer. */
function guidedSource(formTemplate) {
  // An unnamed template still gets an honest cell: the instruction is identical, and inventing a schema name — or
  // falling back to a verdict — would put a fact in the plan that nothing established.
  const named = formTemplate ? `\`${esc(formTemplate)}\`` : "the selected form template";
  return `⚠ resolve on-stand — read ${named}'s merged bundle (\`get-page\`) before writing:`
    + ` present → MERGE onto it, never a second element of the same name; absent → INSERT${GUIDANCE_ROUTE}`;
}
function nativeFeatureSource(guided, templateProvided, formTemplate) {
  if (guided) return guidedSource(formTemplate);
  return templateProvided ? "template-provided" : "native — confirm component on-stand";
}
// A component that replaces a Classic detail is built under the detail's name, so its page strings
// (`<Element>_<Code>_tooltip`) resolve; the `connections` entries are the per-connection settings the Classic page set.
function connectionsNote(s) {
  if (!s.element) return null;
  const entries = (s.connections || []).map((c) => `\`${esc(c.code)}\` → tooltip \`${esc(c.tooltip)}\``);
  const list = entries.length ? `; \`connections\`: ${entries.join(", ")}` : "; no `connections` entries";
  return `element \`${esc(s.element)}\`${list}`;
}
function rowsForFeatures(standardFeatures, tabRegion, formTemplate = null) {
  return (standardFeatures || []).map((s) => {
    const isList = s.uiShape === "list";
    const type = isList ? "Related list" : esc(s.feature);
    // `template-provided` on its own is not enough for a component whose settings decide whether it works at all:
    // the template supplies the container, the page still owes the configuration, and the cell has to say where
    // that is defined. For a guided feature the cell also has to stop asserting WHICH of the two paths applies.
    const guided = isList ? null : featureGuidanceId(s.feature);
    const nativeSrc = nativeFeatureSource(guided, s.templateProvided, formTemplate);
    const src = isList ? `${esc(s.entity || "Activity")} · native` : nativeSrc;
    const inferredNote = s.inferredFromEntity ? "⚠ inferred from entity — confirm" : null;
    const noteCell = s.note ? `⚠ ${esc(s.note)}` : inferredNote;
    const add = [unplacedNote(s), noteCell, isList ? detailTextsNote(s) : null, connectionsNote(s)].filter(Boolean).join(" · ") || DASH;
    return { region: s.tab ? tabRegion(s.tab) : "⚠ unplaced", sort: isList ? 1 : 2, cells: [esc(s.caption || s.feature), type, src, DASH, add] };
  });
}
// A Classic block the run does not build keeps its Classic place in the Layout, with the status that says why: open
// (decide it in ⚠ Confirm) or closed by its planning decision. A `build` decision never reaches here — the mapper
// then emits the feature like any other.
function rowsForWithheldFeatures(withheld, tabRegion, opts, ctx) {
  const pageKey = withheldPageKey(opts);
  return (withheld || []).map((s) => {
    const ids = withheldIds(s.feature, s.item);
    const st = withheldFeatureStatus(ctx.deliverableStatus, ids, pageKey);
    const closed = st?.status === STATUS_WONT_DO ? statusText({ kind: STATUS_WONT_DO, decision: st.decision }, ctx) : null;
    if (closed) for (const id of ids) ctx.printedStatus?.add(statusKey(pageKey, id));
    const src = closed ? "not built" : `⚠ not built — no evidence the stand carries \`${esc(s.componentType)}\``;
    const decide = `⚠ Confirm \`[${FEATURE_UNAVAILABLE}] ${esc(s.item)}\` — record the answer as \`manifest.deliverableStatus\``
      + ` \`${esc(pageKey ?? "<this page's key>")}#${esc(ids[0])}\` (\`${STATUS_BUILD}\` or \`${STATUS_WONT_DO}\` with a D<N>)`;
    const add = [closed || decide, connectionsNote(s)].filter(Boolean).join(" · ");
    return { region: s.tab ? tabRegion(s.tab) : "⚠ unplaced", sort: 2, cells: [esc(s.caption || s.feature), esc(s.feature), src, DASH, add] };
  });
}
function widgetSource(w, formTemplate = null) {
  // The DCM progress bar is SHIPPED by PageWithTabsAndProgressBarTemplate (template-PROVIDED + re-bound); Next
  // steps is genuinely ADDED as a new tab; other placed widgets keep the generic ADD wording.
  if (w.placement === "page-top") return "provided by `PageWithTabsAndProgressBarTemplate` (ships the bar placed)"; // the re-bind / MainContainer-fallback recipe lives in the mapping doc, not this cell
  if (w.placement === "tab-next-to-feed") return "⚠ ADD — a new tab (Next steps) beside Feed/Attachments (not template-provided)";
  if (w.placement) return "⚠ ADD — not in the default Freedom template";
  if (w.note) return "⚠ confirm on-stand — see note"; // specific guidance (e.g. NBO) — do NOT assert template-provided
  // `w.base` is a fact about the CLASSIC page — the widget came from its base template — and says nothing about
  // what the FREEDOM template ships. `w.templateProvided` is the mapping row's flat flag and says the same thing
  // for every template. Neither is a per-template verdict, so neither may be printed as one for a GUIDED widget:
  // Feed arrives here rather than as a standard feature (one table row, two consumers), and its cell owes the same
  // answer the feature cell owes — the template named, the check stated, the verdict left to the builder (see
  // `guidedSource`). The route travels with it, because the guidance item covers the MERGE path and the INSERT
  // path alike and a builder needs it whichever one the on-stand read resolves to.
  //
  // `guided` is tested BEFORE the flag and the base marker, because those two are exactly what a guided cell must
  // not print; reading either first would put a verdict back in the cell that `guidedSource` exists to keep out.
  // Non-guided widgets keep their own dispositions untouched and carry no route — each has its own recipe, and
  // pointing one at an item that says nothing about it would be a false instruction.
  const guided = widgetGuidanceId(w.widget);
  if (guided) return guidedSource(formTemplate);
  if (w.templateProvided === false) return "⚠ ADD — the Freedom template does NOT provide this; build it";
  if (w.base) return "template context — provided by the Freedom template";
  return "native — confirm on-stand";
}
// The Layout region of a widget: a widget whose row names its Classic tab goes to the tab it sits on, and the rest to
// the region their placement asks for.
function widgetRegion(w, regionOf) {
  if (w.placement === "tab-next-to-feed") return "Tab · Next steps (new)";
  if (w.regionCaption) return `Tab · ${esc(w.regionCaption)}`;
  const region = regionOf(w.region || HEADER_TOP_REGION);
  return /^(?:Tab|Side profile|Header)\b/.test(region) ? region : `Tab · ${region}`;
}
function rowsForWidgets(widgets, dcmActive, regionOf, formTemplate = null) {
  // When the DCM case is resolved present on-stand (`dcmActive`), the DCM widgets (case progress bar + Next steps)
  // are template/on-stand chrome, NOT page-body layout, and are already covered where it matters: the `### On-stand
  // signals` DCM line ("present → build it"), the DCM template banner (use the progress-bar template that SHIPS
  // them), the skill's mapping reference, and the GATED `DCM case progress bar` / `DCM Next steps` checklist rows.
  // Re-listing them here — esp. "⚠ ADD — not template-provided", which is wrong once the DCM template is used — is
  // redundant noise, so they are dropped from the Layout table. Gate on `dcmActive`: when a DCM widget instead comes
  // from CLASSIC EVIDENCE in the page body with no resolved case (dcmActive false), the checklist does NOT cover it,
  // so this row is its only mention and MUST stay. Non-DCM widgets (Timeline, Recommendations, Duplicates) always stay.
  return (widgets || []).filter((w) => !(dcmActive && w.signal === "dcm")).map((w) => {
    return { region: widgetRegion(w, regionOf), sort: 2, cells: [esc(w.widget), "Component", widgetSource(w, formTemplate), DASH, w.note ? esc(w.note) : DASH] };
  });
}
// the friendly Region label for a card widget is `regionOf(region)`, the SAME resolver every other
// printer sink uses: `regionOf` already maps `SideAreaProfileContainer` → "Side profile" and returns the
// `Header / top` sentinel unchanged, so a dedicated helper only duplicates it. Call
// `regionOf(w.region)` directly at the Layout row, the checklist Layout-by-region group and the Coverage/--verify
// row so the three can never drift and the raw container name never leaks to one of them.
// a record-scoped CARD WIDGET (SysWidgetDashboard indicator) is real page CONTENT, so it gets its own
// Layout row in the region it resolved to, naming the widgetKey and the migrator-driven conversion (Source =
// SysWidgetDashboard + the record). The full grouping + process-call + Failed-means-blocked instructions stay in
// the ⚠ Confirm item (the card-widget needsDecision reason). `region`/`recordId`/`widgetKey` are stand-derived, so
// `esc` neutralizes hostile tokens at this sink (same convention as every other row builder).
function rowsForCardWidgets(cardWidgets, regionOf) {
  return (cardWidgets || []).map((w) => {
    const region = regionOf(w.region);
    const src = `from SysWidgetDashboard (record \`${esc(w.recordId)}\`)`;
    const note = "→ convert via `ConvertCardWidgetsProcess` (group by recordId, batch widgetKeys); place the returned Freedom element — do NOT hand-build a chart (a Failed conversion stays TODO/BLOCKED)";
    return { region, sort: 2, cells: [esc(w.widgetKey), "Card widget", src, DASH, note] };
  });
}
const PROCESS_HOWTO = "⚠ Migrate ONLY if a process is connected to this section. Check on-stand with `odata-read` (the param is `filters`, NOT `filter`): `ProcessInModules` `filters {all:[{field:\"SysModule/Id\",op:\"eq\",value:<sysModuleId>}]}` (a lookup → filter via the `SysModule/Id` nav, never a `SysModuleId` field), select `[\"SysSchemaUId\",\"Position\"]` — that is the section's \"Run process\" menu (Section Wizard → Business Processes). ProcessInModules has NO name column: resolve each `SysSchemaUId` to the process name via `odata-read VwSysProcess` `filters {all:[{field:\"Id\",op:\"eq\",value:<SysSchemaUId>}]}`, select `[\"Caption\",\"Name\"]` (Caption = the human menu label; a process's `Id` == its `UId`, so filter by `Id` — `UId eq <guid>` FAILS with an Edm.Guid-vs-String error; no `IsMaxVersion` filter needed, `Id` is unique). None connected ⇒ the button is NOT migrated; if some are, name each in the plan. (No `SysProcessId`/`Caption` exists on ProcessInModules; `SysProcessEntity`/`VwSysProcessEntity` = runtime process-instance↔record links, NOT this.)";
// The workplace-registration read, spelled as ARGUMENTS rather than as a description — the standard
// PROCESS_HOWTO sets: a row that names the question and leaves the query to the reader leaves the known-wrong
// answer available.
const WORKPLACE_HOWTO = "Resolve the section's `SysModule.Id` FIRST (nothing else can be filtered without it):"
  + " `odata-read SysModule` `filters {any:[{field:\"Code\",op:\"contains\",value:\"<Section>\"},{field:\"Caption\",op:\"contains\",value:\"<Section>\"}]}`"
  + " select `[\"Id\",\"Caption\",\"Code\",\"SectionModuleSchemaUId\"]`. A MIGRATED section resolves TWO rows — the"
  + " Classic module and the Freedom one, which can share BOTH the caption and the code, and which sit in"
  + " DIFFERENT workplaces — so pick by module schema and never by row order. CHEAPEST discriminator first: the Freedom module's `SectionSchemaUId` EQUALS the"
  + " `schemaUId` `get-page` reported for the built LIST page — one comparison against a value the payload already"
  + " carries, no second read. Otherwise resolve each `SectionModuleSchemaUId` via `odata-read SysSchema`"
  + " `filters {all:[{field:\"UId\",op:\"eq\",value:<sectionModuleSchemaUId>}]}` select `[\"Name\"]` and keep the row"
  + " whose name is `SectionSchemaViewModule` — that is the Freedom section. `SectionModuleV2` is the Classic one;"
  + " counting ITS bindings reports the pre-migration workplaces and fails a correctly registered section."
  + " Then the bindings: `odata-read SysModuleInWorkplace`"
  + " `filters {all:[{field:\"SysModule/Id\",op:\"eq\",value:<sysModuleId>}]}` (a lookup → filter via the"
  + " `SysModule/Id` nav, never a `SysModuleId` field; the param is `filters`, NOT `filter`) select"
  + " `[\"Id\",\"SysWorkplace\"]` — the LOOKUP, not a `SysWorkplaceId` scalar, which this entity does not have."
  + " Name each workplace via `odata-read SysWorkplace`"
  + " `filters {all:[{field:\"Id\",op:\"eq\",value:<sysWorkplaceId>}]}` select `[\"Name\"]`. Report"
  + " `{ \"workplaces\": <row count>, \"names\": [...] }` — the COUNT of the rows that came back, not a flag."
  + " NOT `find-app`: it reports the app's own schemas and is blind to a section registered over a BORROWED"
  + " entity, which it then reports as absent.";
// `SysModuleReport` describes the STANDARD print menu only. A client layer can bind a print button's menu to a
// collection its own code fills (`controlConfig.menu.items`); that menu is then not read from `SysModuleReport` at all,
// and the step-5.1 behaviour card of the method filling the collection is what describes it.
const PRINT_MENU_REBOUND = "Exception: when a step-5.1 behaviour card says a client layer binds a print button's menu to a collection its own code fills, that card decides the button — `SysModuleReport` does not describe that menu, and finding no rows there does not drop it.";
const PRINT_HOWTO = "⚠ Migrate ONLY if printables/reports exist for this section. Check on-stand: read `SysModuleReport` filtered by the section's `SysModule` (nav `SysModule/Id eq <id>`) + `ShowInSection eq true` (section Print menu) or `ShowInCard eq true` (record card); each row's `Caption`/`Type`/`SysReportSchemaUId`|`FileName` is the printable. None ⇒ the button is NOT migrated; if some exist, wire them as the Freedom print action. " + PRINT_MENU_REBOUND;
// The standard card actions an on-stand signal decides, from the mapping table. Matched by exact name: a custom
// action whose name merely contains "print" or "process" (`printContract`) is its own deliverable, and `RunProcess`
// (a process launched from a page method) is settled by its `process-launch` item, never by the section's menu.
const CARD_ACTION_SIGNALS = cardActionSignals();
const NOTHING_BEHIND = {
  printables: "no printables/reports for this section (checked `SysModuleReport` on-stand). " + PRINT_MENU_REBOUND,
  processes: "no process connected to this section (checked `ProcessInModules` on-stand)",
};
// The one verdict a signal-decided card action gets, read by its Layout cell and by its deliverable status:
// `child` on a child page, `unresolved`, `absent` (with the reason nothing is built) or `present`.
function cardActionVerdict(action, signals, opts) {
  const key = CARD_ACTION_SIGNALS.get(action);
  if (!key) return null;
  if (opts?.isChildPage) return { key, kind: "child" };
  const sig = signals?.[key];
  if (sig?.resolved !== true) return { key, kind: "unresolved" };
  return sig.present ? { key, kind: "present", sig } : { key, kind: "absent", reason: NOTHING_BEHIND[key] };
}
// The Additional-cell note for a Run-process / Print card action whose signal is unresolved or present; null for
// any other verdict.
export function processActionNote(v, sigList) {
  if (v.kind === "unresolved") return { type: "Action", note: PROCESS_HOWTO };
  if (v.kind !== "present") return null;
  const namePart = sigList(v.sig) ? `: ${sigList(v.sig)}` : " (name unresolved — resolve via `VwSysProcess` by Id)";
  return { type: "Action", note: `Connected process${namePart} → wire as a Freedom **Run process** card action.` };
}
export function printActionNote(v, sigList) {
  if (v.kind === "unresolved") return { type: "Action", note: PRINT_HOWTO };
  if (v.kind !== "present") return null;
  const namePart = sigList(v.sig) ? `: ${sigList(v.sig)}` : "s present";
  return { type: "Action", note: `Printable${namePart} → wire as the Freedom **print** action.` };
}
const RUN_PROCESS_NOTE = "Process launched from a page method — place it as its `process-launch` ⚠ Confirm item says.";
// Tags — THE CONTROL IS FREE; THE DATA IS NOT, AND THIS CELL MUST NOT DENY IT. This row is
// emitted only when the CLASSIC page carried a tag button, i.e. only for a migration where tagging was actually in
// use — so it is the one place the question is worth asking, and it costs nothing on every other plan. Saying
// "nothing to migrate" would be true of the CONTROL (the Freedom form templates ship it, and this migration
// neither builds nor configures it) and false as a whole, because a page build moves no tag DATA and the platform
// has more than one place that data can live.
//
// WHAT A LIVE MIGRATION ADDED, and why "confirm on-stand" alone was under-specified. On a migrated page the
// template-supplied tag control was the bare element with no source override, so it read the PLATFORM-WIDE
// record→tag table — which held zero rows in the entire table — while the migrated record's three tags sat in a
// junction object belonging to that object alone. The control rendered empty over live data, and the component
// catalog states the remedy as a property override plus the one condition it applies under: a module using a
// custom junction schema. So the cell can now name the CONDITION to look for and WHAT IT IMPLIES, on both
// branches, instead of handing the reader an open question and letting it invent the check.
//
// THE RETRACTED PREMISE STAYS RETRACTED; THIS IS ITS CONVERSE, WHICH IS A DIFFERENT AND NARROWER CLAIM. An earlier
// draft of this work claimed tagging REQUIRES a per-object junction derived from the entity name, and read the
// absence of one as proof a page's tag control was dead. That is WRONG — the control's default source is
// entity-agnostic and the default path needs no junction at all — so no such object is named here or anywhere in
// the engine, no naming convention for one is asserted, and a test forbids both. What is asserted below is only:
// WHERE such a junction EXISTS and holds the rows, a control left on the default reads the wrong table. The
// ABSENT branch is stated too, and it says "nothing to configure" — never a defect, which is exactly the reading
// the retraction exists to prevent.
//
// STILL NOT DERIVABLE OFFLINE, which is why this stays a ⚠ and never a gate. `migrate.mjs` is handed this object,
// its own columns (plus their forward lookup refs), its details' child entities, its embedded profiles and the
// component registry. No manifest key is an inventory of the schemas that exist BESIDE the migrated object, so the
// engine cannot tell whether such a junction is there — and a junction never reaches it as a detail either, since
// classic tagging surfaces as this card ACTION and not as a detail. Absence of the fact from the inputs is
// therefore not evidence about the stand, and the cell claims nothing from it. Making it derivable would mean a
// new on-stand `signals` key in `migrate.mjs` — a discovery-contract change (every existing manifest's `--plan`
// would go INCOMPLETE until answered), deliberately described and NOT started here.
//
// R7: A PROPERTY NAME, NO VALUES. The cell names `tagInRecordSourceSchemaName` and not one value — not the schema
// to set it to (that is this object's own, resolved by the read the cell prescribes) and not the default it
// overrides. A property NAME is the component catalog's vocabulary, which `get-component-info` owns and which this
// repository already vendors in `engine/registry/component-index.json`; R7 governs the canonical VALUE SET
// published as the `page-modification-standard-components` guidance item, and tagging is not in that item. So the
// cell routes to the catalog for the value exactly as the Feed/Attachments rows route to their item for theirs.
function tagActionNote(result) {
  // The entity is stand-derived, so `esc` neutralizes hostile tokens at this sink like every other row builder.
  // `"?"` is the engine's OWN placeholder for an unresolved entity (the same one the plan headings print), so it is
  // excluded alongside the empty string: rendering `search-pattern=?` would be a prescribed read that cannot be
  // run, which is worse than prescribing the read and leaving the reader to supply the name. Either way the
  // instruction survives — a degraded cell, never a throw and never a silently dropped step.
  const raw = typeof result?.entity === "string" ? result.entity.trim() : "";
  const ent = raw === "?" ? "" : raw;
  const read = ent ? `\`find-entity-schema search-pattern=${esc(ent)}\`` : "`find-entity-schema` over this object's own name";
  return { type: "—", note:
    "The tag CONTROL is provided by the default Freedom template — nothing to build for it. The tag DATA is a "
    + "separate question this migration does not answer: a page build moves no records, and nothing available "
    + "offline says where this object's existing tags are stored. "
    + `⚠ Confirm on-stand, and it is ONE read — ${read}: does a junction object exist whose rows link THIS object's `
    + "records to tags? **None** ⇒ the tags live in the platform-wide record→tag table the control already reads by "
    + "default, and there is nothing to configure. **One** ⇒ the template-supplied control still reads that "
    + "platform-wide table and will render EMPTY over the junction's rows: point its `tagInRecordSourceSchemaName` "
    + "at that schema (`get-component-info crt.TagSelect` for the property and the default it overrides). Either "
    + "way, confirm whether tagging is in use here at all — an empty junction means nothing has to move." };
}
function cardActionNote(action, result, opts) {
  const name = action.replace(/Button$/, "");
  // Same `Array.isArray` guard as `sigLine`: a bare-string answer must degrade to "no list", not throw mid-render.
  const sigList = (s) => { const raw = s?.cases || s?.items || s?.names; return (Array.isArray(raw) ? raw : []).map((x) => esc(typeof x === "string" ? x : (x && (x.name || x.caption)) || "")).filter(Boolean).join(", "); };
  const verdict = cardActionVerdict(action, result.signals ?? opts.signals, opts);
  const signalNote = verdict && (verdict.key === "processes" ? processActionNote : printActionNote)(verdict, sigList);
  if (signalNote) return signalNote;
  if (action === "RunProcess") return { type: "Action", note: RUN_PROCESS_NOTE };
  if (name === "ViewOptions") return { type: "—", note: "Native — the template ships the standard page view-options control; nothing bespoke to build." };
  if (name === "Tag") return tagActionNote(result);
  return { type: "Action", note: DASH };
}
// The base-page standard action-menu buttons — inherited chrome on EVERY page, not a page's own customization.
// On a CHILD edit page they carry no section context (their disposition is "no section-level menu / native /
// not applicable"), so listing all four on every child page is pure boilerplate. Dropped from a child's Layout;
// a child's OWN custom action (any name not in this set) still renders.
const STANDARD_CARD_ACTIONS = new Set(["Print", "ViewOptions", "Process", "RunProcess", "ReloadData", "Tag"]);
function rowsForCardActions(cardActions, result, opts) {
  const ctx = statusCtx(result, opts);
  return (cardActions || [])
    .filter((a) => !(opts.isChildPage && STANDARD_CARD_ACTIONS.has(a.replace(/Button$/, ""))))
    .map((a) => {
      const name = a.replace(/Button$/, "");
      const closed = lineStatus(pageKeyOf(opts), { deliverableId: cardActionId(name), action: a }, ctx);
      const { type, note } = closed ? { type: "Action", note: closed } : cardActionNote(a, result, opts);
      return { region: "Card actions", sort: 3, cells: [esc(name), type, DASH, DASH, note] };
    });
}
// one Layout row per element the shared mapping table emitted (`crt.Label` / `crt.Button` /
// `crt.Link`). These carry no `values.control`, so `isField` cannot see them and without this builder they would be
// built and invisible in every table the reader looks at. A tier-B element says so in its note: the view is built,
// the classic click still has to be ported into the named request.
function rowsForTableElements(elements, regionOf) {
  return (elements || []).map((el) => {
    const src = `classic ${esc(String(el.classicKind || "element"))}`;
    // Built in two statements rather than one nested template: the inner backtick-quoting of each folded name is
    // its own expression, so the note below reads as prose instead of as three levels of interpolation.
    const foldedNames = (el.folded || []).map((f) => "`" + esc(f) + "`").join(", ");
    const foldNote = foldedNames ? ` (folds ${foldedNames})` : "";
    if (el.process) return { region: el.parent ? regionOf(el.parent) : "⚠ unplaced", sort: 0,
      cells: [esc(el.classic), esc(el.componentType), src, "process button", `→ \`${esc(el.componentType)}\` — ends or keeps the process step as the **Process page** table says`] };
    const note = el.request
      ? `→ \`${esc(el.componentType)}\`${foldNote} — view built; its classic click is NOT ported: wire the \`${esc(el.request)}\` request handler`
      : `→ \`${esc(el.componentType)}\`${foldNote} — built from the classic element's own config`;
    return { region: el.parent ? regionOf(el.parent) : "⚠ unplaced", sort: 0,
      cells: [esc(el.classic), esc(el.componentType), src, el.tier === "B" ? "behaviour stub" : DASH, note] };
  });
}

function rowsForImages(images, regionOf) {
  return (images || []).map((im) => {
    // Source = the resolved IMAGELOOKUP column when known; a related-object photo shows its lookup path; a FILL
    // slot when the column could not be resolved. The mapper emits a real crt.ImageInput either way.
    const colLabel = im.crossDs ? `\`${esc(im.column)}\` (related object — via lookup)` : `\`${esc(im.column)}\``;
    const src = im.column ? colLabel : "`<FILL: image column>`";
    let note;
    if (im.crossDs) note = "→ `crt.ImageInput`, `value` bound through the lookup READ-ONLY (related-object photo); must be an IMAGELOOKUP column";
    else if (im.column) note = "→ `crt.ImageInput` bound via `value` to this IMAGELOOKUP column";
    else note = "→ `crt.ImageInput` — bind `value` to the entity's IMAGELOOKUP (16) column (add it to `entityColumns`); if the photo is from a related object bind through its lookup read-only; if none exists, create an ImageLookup column";
    return { region: im.parent ? regionOf(im.parent) : "⚠ unplaced", sort: 0, cells: [esc(im.classic), "crt.ImageInput", src, im.crossDs ? "read-only" : DASH, note] };
  });
}

// an embedded profile card (a compact card of a LINKED record). It is real page CONTENT, so it gets
// its own Layout row in the region it sat in (the side profile on every real page), with the Freedom component
// and its `referenceColumn` wiring in Source — the full instructions stay in the ⚠ Confirm item.
function rowsForProfileCards(profileCards, regionOf) {
  return (profileCards || []).map((pc) => {
    // Known limitation, shared with every other row builder that calls regionOf: when the card sat in a tab the
    // template declares (e.g. `ESNTab`), regionOf has no human label for it and returns the raw schema identifier.
    // Not specific to profile cards, so it is left consistent rather than special-cased here.
    const region = pc.region === "SideAreaProfileContainer" ? "Side profile" : regionOf(pc.region);
    const label = esc(pc.schemaName || pc.classic);
    const src = pc.freedom
      ? `${esc(pc.freedom)} · referenceColumn \`$${esc(pc.masterColumn)}\``
      : `⚠ no native compact profile for ${esc(pc.entity || "the profiled entity")} — read-only fields via \`${esc(pc.masterColumn)}.<column>\``;
    const parts = [];
    if (pc.package) parts.push(`needs \`${esc(pc.package)}\``);
    if (pc.fields?.length) parts.push(`classic showed: ${pc.fields.map(esc).join(" · ")}`);
    else if (pc.schemaVerifiedNone) parts.push("no separate profile schema (verified) — rebuild the card per the mapping recipe");
    else if (!pc.schemaSupplied) parts.push("⚠ profile schema not supplied — contents unresolved");
    return { region, sort: 0, cells: [label, "Profile card", src, "read-only", parts.join(" · ") || DASH] };
  });
}

// Declarative page business rules → Logic rows [behaviour, trigger, effect, target]. Extracted for Sonar CC 15.
function pageRuleRows(cs) {
  const condAttrs = (conds) => [...new Set((conds || []).map((c) => c?.left?.attribute || c?.left?.path || c?.leftExpression?.attribute || c?.attribute).filter(Boolean))];
  return (cs.pageBusinessRules || []).map((r) => {
    const attrs = condAttrs(r.conditions);
    const condTrigger = (r.conditions || []).length ? "conditional" : "always";
    const trigger = attrs.length ? `when ${attrs.map(esc).join(" / ")}` : condTrigger;
    const effect = humanizeAction(r.action) + (r.inverseAction ? ` (else ${humanizeAction(r.inverseAction)})` : "");
    return [trigger, esc(r.element), effect, "page business rule"];
  });
}
// entity/lookup filters — DEDUP by target attribute (a column can carry >1 FILTRATION rule); one row per attr.
// The target cell names the object an entity rule reaches, so the approver sees it is not limited to this page.
function entityFilterRows(cs) {
  const entity = (cs.entityBusinessRules || []).find((r) => r.entity)?.entity;
  const reach = entity ? "`" + esc(entity) + "`" : "the object";
  const target = `entity business rule — applies on ALL pages of ${reach}`;
  const filtBy = {};
  for (const r of cs.entityBusinessRules || []) { filtBy[r.targetAttribute] ||= []; filtBy[r.targetAttribute].push(r); }
  return Object.entries(filtBy).map(([attr, rs]) => {
    const unresolved = rs.filter((r) => !r.complete).length;
    const singleEffc = rs[0].complete ? "static filter" : "⚠ dynamic — resolve value";
    const unresolvedNote = unresolved ? ` (${unresolved} ⚠ dynamic — resolve value)` : "";
    const effc = rs.length === 1 ? singleEffc : `${rs.length} filters${unresolvedNote}`;
    return [`${esc(attr)} lookup`, `Filter · ${esc(attr)}`, effc, target];
  });
}
// Build the Logic-table rows (declarative page rules → entity/lookup filters → process launch).
// Business rules carry what the engine MAPPED. Methods belong to `⚠ Custom methods` only — one method, one row, in the
// table that carries the port obligation and traces the trigger from the data.
// Own fn so renderDesignSpec stays under Sonar CC 15. Returns an array of [trigger, behaviour, effect, target].
function buildLogicRows(cs) {
  const logic = [...pageRuleRows(cs), ...entityFilterRows(cs)];
  if ((cs.needsDecision || []).some((n) => n.kind === "process-launch")) {
    const pn = cs.needsDecision.find((n) => n.kind === "process-launch")?.item;
    logic.push(["Run process action", "Run process", `launch ${esc(pn || "process")}`, pn ? "⚠ verify process name/binding" : "⚠ which process — resolve on-stand via `ProcessInModules` (section SysModule) → `VwSysProcess` by Id"]);
  }
  return logic;
}

// The `#### Logic` section. Rendered whenever the page has rules OR methods: a missing section reads as "the engine
// dropped the rules", not as "there are none", so an all-imperative page states the absence and points at the method
// worklist instead. Own fn so renderDesignSpec stays under Sonar CC 15. Returns the lines to push.
function renderLogicSection(cs) {
  const logic = buildLogicRows(cs);
  const stubCount = (cs.handlerStubs || []).length;
  if (!logic.length && !stubCount) return [];
  const table = logic.length
    ? ["| Trigger | Behaviour | Effect | Freedom target |", "| --- | --- | --- | --- |",
      ...logic.map((row) => `| ${row.join(" | ")} |`)]
    : ["> No declarative business rules or lookup filters on this page."];
  const pointer = stubCount ? ["", `> ${stubCount} custom method(s) — see **⚠ Custom methods** below.`] : [];
  return ["#### Business rules", ...table, ...pointer, ""];
}

// The "Add record" line: which mini page (folded / cyclic / not-folded), a verified full edit page, or unverified.
function addRecordDescription(result) {
  const mp = result.miniPage;
  if (mp?.spec) return `via mini page \`${esc(mp.schema)}\` — quick-add form; its full layout is under **Add mini-page mapping** below`;
  if (mp?.cyclic) return `via mini page \`${esc(mp.schema)}\` — ↩ already mapped above (cycle); its spec appears higher in this plan`;
  if (mp && (mp.unfolded || mp.specError)) return `⚠ via mini page \`${esc(mp.schema)}\` — NOT folded; supply its bundle in \`manifest.miniPageSchemas\` so its layout is mapped here`;
  if (result.miniPageNone) return "full edit page — verified on-stand: no add-record mini page";
  if (!result.miniPageVerified) return "⚠ NOT verified — check `list-entity-client-schemas` (`miniPageSchema` with `miniPageModes` = add) and record `manifest.addRecordMiniPage` ({schema} or false); do NOT assume there is none";
  return "full edit page (no add-record mini page)";
}
// The `- **List columns:**` line. PROVENANCE decides the wording, and it is load-bearing: `schema-default` is what
// the Classic list actually declares, so the open question NARROWS to "keep this set in Freedom?"; `entity-default`
// is a single-column fallback (the entity's primary display column) that the Classic section never declared, so
// rendering it bare would present a fallback as the analyzed Classic list; `none` keeps the question open. The
// explanation itself comes from `listColumnNotes` (the resolver's own wording) rather than being re-invented here.
// The text is USER-FACING (`plan.md` is presented verbatim), so it names only what the user can see in the
// product. Tool/storage details stay in the discovery instructions and must not reach the rendered plan.
// Strip a note's trailing sentence punctuation / whitespace. A single-pass scan rather than `/[.;\s]+$/` — an
// anchored one-or-more character class backtracks super-linearly on a long non-matching tail (Sonar S8786), and
// these notes come from clio's response, not from us.
function stripNoteTail(note) {
  let end = note.length;
  while (end > 0 && (note[end - 1] === "." || note[end - 1] === ";" || /\s/.test(note[end - 1]))) end--;
  return note.slice(0, end);
}
function listColumnLine(section) {
  // Notes arrive from several producers (the on-stand resolver, the disagreement note), so their trailing
  // punctuation is not ours to assume — strip it before joining, or a note ending in `.` renders as `.; `.
  const notes = (section.listColumnNotes || [])
    .filter((n) => typeof n === "string" && n)
    .map(stripNoteTail)
    .filter(Boolean);
  const why = notes.length ? ` (${notes.map(esc).join("; ")})` : "";
  const cols = section.listColumns || [];
  // An empty set has TWO distinct causes and the data already tells them apart: `null` means no resolver ever ran
  // (nothing was parsed and no on-stand read was supplied), `"none"` means the resolver ran and found nothing.
  // Rendering the second wording for the first asserts a resolution that never happened and names no remedy.
  // A REJECTED on-stand read also leaves `listColumnSource == null`, and the branch below would then print the one
  // remedy that is already done — record a response / bundle the chain — costing the reader a wasted round. The
  // rejection is the cause, it is already named as a structure issue, and re-supplying the same response fixes
  // nothing; point at that issue instead. Must precede the `listColumnSource == null` branch.
  if (!cols.length && section.listColumnReadRejected) {
    return `- **List columns:** ⚠ NOT resolved — an on-stand list-column read was supplied but could not be used, and the section chain declares none${why}, so the Classic column set is unknown (Classic also keeps each user's visible set as per-user list/profile data). Fix the cause named in the list-column issue above and re-run — re-recording the same response will not resolve it`;
  }
  if (!cols.length && section.listColumnSource == null) {
    return `- **List columns:** ⚠ NOT resolved — the section chain declared none and no on-stand read was supplied${why}, so the Classic column set is unknown (Classic also keeps each user's visible set as per-user list/profile data). Record a \`get-classic-list-columns\` response under \`manifest.section.listColumns\`, or bundle the \`*Section\` chain into \`manifest.section\`, then confirm which columns the Freedom list should show`;
  }
  if (!cols.length) return `- **List columns:** ⚠ no default column set was resolved${why} — confirm which columns the Freedom list should show`;
  const rendered = cols.map(esc).join(" · ");
  if (section.listColumnSource === "entity-default") {
    return `- **List columns:** ⚠ ${rendered} — the Classic section declares NO list columns, so this is a single fallback column${why}, NOT the column set the Classic list was configured with — confirm which columns the Freedom list should show`;
  }
  // a profile-sourced set is the one the list actually renders (which is why the engine takes it
  // over the static declaration). The bullet's job is just to SHOW that set: the columns are visible and editable,
  // so a wrong one is something the user changes. The "a profile can be scoped — confirm this is the set every
  // user should get" caveat (and clio's own profile note) is noise here; the actionable question survives as the
  // `profile-sourced list column set` ⚠ Confirm decision. So render the columns plainly, without the note tail.
  if (section.listColumnSource === "profile") {
    return `- **List columns:** ${rendered} — the Classic list shows these columns; confirm this set is kept in Freedom`;
  }
  return `- **List columns:** ${rendered}${why} — the Classic list shows these columns; confirm this set is kept in Freedom`;
}
// The list page's own LAYOUT tables — the positioned contents of `result.listChangeSet`. Same STATUS as the form's
// Layout table (a machine artifact, presented verbatim), different SHAPE: a grid has no regions to fill, so it
// renders as an ordered column set plus one filter container plus one command bar, never as the form's
// `Region | Element | Type | Source | Rule | Additional` table.
// ONE table per function: each surface reads as its own shape, and no single function carries every branch.
// The TYPE cell states the resolved `dataValueType` or says it is unresolved — never a guessed enum.
// A filter's row is its PLACEMENT: which element, which container, at which index, on which column, as which control.
function listFiltersTable(filters) {
  if (!filters.length) return [];
  const L = ["", "#### Quick filters", "| Classic filter | Freedom element | Container | Column | Control |", "| --- | --- | --- | --- | --- |"];
  for (const f of filters) {
    const ctrl = f.quickFilterType == null
      ? `⚠ ${esc(f.classicType || "UNKNOWN")} — no known \`quickFilterType\``
      : `\`${LIST_FILTER_TYPE}\` · ${esc(f.quickFilterType)}`;
    L.push(`| \`${esc(f.classicName || "—")}\` | \`${esc(f.name)}\` | \`${esc(f.parentName)}\` · index ${f.index} | ${esc(f.column || "—")} | ${ctrl} |`);
  }
  return L;
}
// Row actions carry no op — see the note this appends. The condition is the deliverable: an always-enabled port of a
// conditionally-enabled Classic action is a behaviour change.
function listRowActionsTable(rowActions) {
  if (!rowActions?.length) return [];
  const L = ["", "#### Row actions", "| Action | Condition | Source package | Freedom target |", "| --- | --- | --- | --- |"];
  for (const ra of rowActions) {
    // The PROPERTY the condition binds travels with the method name. `visible` and `enabled` are not
    // interchangeable: porting an enablement condition as a visibility rule hides the control instead of greying
    // it, and porting either as nothing ships an always-available action. The cell says which one it is.
    // An item may bind BOTH properties (one method to `visible`, another to `enabled`), so every condition this
    // run resolved is rendered rather than only the first — the same rule the command-bar table applies. The
    // singular pair is the fallback for a row action resolved before `conditions` was plumbed through.
    let cond = "⚠ none declared — confirm on-stand";
    if (ra.conditions?.length) {
      cond = ra.conditions.map((c) => `\`${esc(c.method)}\` on \`${esc(c.property || "visible")}\``).join(" · ")
        + " — carry as Freedom state";
    } else if (ra.condition) {
      cond = `\`${esc(ra.condition)}\` on \`${esc(ra.conditionProperty || "visible")}\` — carry as Freedom state`;
    }
    const pkg = ra.sourcePackage ? esc(ra.sourcePackage) : "—";
    L.push(`| \`${esc(ra.name || "—")}\` | ${cond} | ${pkg} | ⚠ row action on \`${esc(ra.grid)}\` — control and placement NOT resolved here |`);
  }
  L.push("", "> ⚠ **A row action carries no op in this ChangeSet.** Every other op here reproduces a shape measured on a built Freedom page; no such measurement exists for a row action, so the control and its placement are read off a built page rather than guessed. The name, the condition and the grid it belongs to are the resolved facts.");
  return L;
}
// The command bar states its SOURCE per row — `getSectionActions` or `sectionDiff` — so a reader can tell a menu
// action from a button the section's own view `diff` inserted.
// The condition cell of the command-bar table. Own fn so `listCommandBarTable` stays under Sonar CC 15: a bound
// condition, several bound conditions, and a STATIC `visible: false` / `enabled: false` are three separate readings
// of the same cell, and a button may carry both kinds at once.
function commandBarConditionCell(a) {
  let cond = "⚠ none declared — confirm on-stand";
  if (a.conditions?.length) {
    cond = a.conditions.map((c) => `\`${esc(c.method)}\` on \`${esc(c.property)}\``).join(" · ") + " — carry as Freedom state";
  } else if (a.condition) {
    cond = `\`${esc(a.condition)}\` — carry as Freedom state`;
  }
  // A STATIC `visible: false` / `enabled: false` is not a bound condition and never reached the cell above, so a
  // button Classic hides by default read here as always-visible — and the built Freedom list showed it.
  const statics = [
    a.staticVisible === false ? "`visible: false` (static)" : null,
    a.staticEnabled === false ? "`enabled: false` (static)" : null,
  ].filter(Boolean);
  if (!statics.length) return cond;
  return (a.conditions?.length || a.condition ? cond + " · " : "") + statics.join(" · ") + " — Classic hides/disables it by default";
}

// The `Menu position` cell: the separator-delimited group, the submenu container, and the folded menu. Naming the
// items (and the classic handler behind each) is the whole difference between a menu that reaches the plan and one
// that vanishes with its handlers.
function menuItemCell(m) {
  // The item's OWN conditions, not only its caption and handler. `listMenuEntriesOf` records them on every folded
  // MENU_ITEM, and until this line nothing rendered them: a section-declared item with `enabled:{bindTo}` reached
  // the plan looking unconditional, which is the same always-enabled port the button-level cell exists to prevent.
  const conds = (m.conditions || []).map((c) => `\`${esc(c.method)}\` on \`${esc(c.property)}\``).join(" · ");
  return `\`${esc(m.caption || m.name)}\``
    + (m.classicHandler ? ` → \`${esc(m.classicHandler)}\`` : "")
    + (conds ? ` (${conds})` : "");
}
function commandBarPlacementCell(a) {
  const menu = (a.menuItems || []).length
    ? " · menu: " + a.menuItems.map(menuItemCell).join(", ")
    : "";
  return [`group ${a.group ?? 0}`, a.parent ? `under \`${esc(a.parent)}\`` : null].filter(Boolean).join(" · ") + menu;
}

function listCommandBarTable(actions) {
  if (!actions.length) return [];
  const L = ["", "#### Command-bar actions",
    "| Action | Caption | Icon | Condition | Menu position | Source package | Source | Freedom target |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |"];
  for (const a of actions) {
    // Same columns the Row actions table publishes: a name alone cannot build a button, and an action ported
    // without its `Enabled` condition ships always-enabled.
    const cap = a.caption ? `\`${esc(a.caption)}\`` : "⚠ none read — confirm on-stand";
    L.push(`| \`${esc(a.name)}\` | ${cap} | ${a.icon ? "`" + esc(a.icon) + "`" : "—"} | ${commandBarConditionCell(a)} | ${commandBarPlacementCell(a)}`
      + ` | ${a.package ? esc(a.package) : "—"} | \`${esc(a.source)}\` | list-page command bar — ⚠ container NOT resolved here |`);
  }
  return L;
}
function renderListLayoutTables(lcs) {
  // the detailed "List columns (in order)" table is dropped from the human plan: the plain
  // `- **List columns:**` line + the form Layout already carry it for the approver, and the columns still travel on
  // `result.listChangeSet` for the builder. Quick filters / row actions / command bar still render as tables.
  return [
    ...listFiltersTable(lcs.quickFilters),
    ...listRowActionsTable(lcs.rowActions),
    ...listCommandBarTable(lcs.commandBarActions),
  ];
}
// The build instructions the ops cannot carry themselves — each names a place this ChangeSet is deliberately PARTIAL,
// so a builder cannot mistake it for a finished page body: a Freedom grid column requires a GUID `id`, for which the
// engine has no stable source, and a quick-filter op carries placement facts only, not the component's nested config.
// (The `filterAttributes` merge hazard is NOT here — it is a real question with a real answer, so it rides the
// `list-filter-attributes` ⚠ Confirm item, where it is gated rather than merely printed.)
function renderListBuildNotes(lcs) {
  const L = [];
  // the "column ids" build note is dropped from the human plan (builder detail; the fact
  // stays on the ChangeSet as `columnIdsAssignedByBuilder`).
  if (lcs.quickFilterConfigCompletedByBuilder) {
    L.push("", "> **Build note — a quick-filter op is placement, not a finished component:** it carries the element name, its container and index, the filtered column and the control — the engine's resolvable facts. `crt.QuickFilter` also needs its own nested filter config and value binding, and it is `compositeOnly` with no published composite recipe, so complete it from that component's documentation (`get-component-info crt.QuickFilter`) rather than treating these `values` as the whole body.");
  }
  return L;
}
// The `### List page` block (section concerns: add-record, columns, quick filters, section actions, process).
// Own fn so renderDesignSpec stays under Sonar CC 15. Returns the lines to push.
// The ordering constraint belongs to the LIST page because that is what the migrator writes into: it cannot
// run before the page exists. Own fn to keep renderListPageBlock under Sonar CC 15.
// One accessor, so a malformed `items` reads as "none recorded" everywhere instead of throwing in one path
// and counting a string's characters in another.
const dashboardItems = (s) => (Array.isArray(s?.items) ? s.items : []);
function dashboardsListNote(sd) {
  if (sd?.resolved !== true || !sd.present) return [];
  const d = dashboardDecisions(dashboardItems(sd));
  const moving = d.packaged.length + d.standOnly.length;
  return [`- **Dashboards:** ${moving} classic dashboard(s) \u2192 hand off to \`MigrateDashboardsProcess\` targeting THIS page's \`crt.Dashboards\` element. **LAST build step** \u2014 run it only after the list page exists and is confirmed. Do NOT rebuild the widgets by hand. Captions + the per-dashboard decisions: see **On-stand signals**.`];
}
function renderListPageBlock(result, section, opts = {}) {
  const L = ["### List page"];
  // The LIST page's own verdict, first thing in the block. It is stated HERE rather than in the plan's
  // top banners because it is scoped: the record page above it may be perfectly approvable on the same run, and a
  // banner at the top would read as a verdict on the whole plan. Everything below it still renders — a partial
  // reading is evidence, and hiding it would leave the operator with a blocked page and no idea what was found.
  if (result.listGate?.blocked) {
    L.push("", "> ⛔ **The list page is NOT approvable from this run.** The section's own evidence is incomplete, so what follows is a PARTIAL reading of the Classic list — an element it shows may be missing below with nothing naming it. The record page above is unaffected and is judged on its own gate.");
    for (const r of result.listGate.reasons) L.push(`> - ${esc(r)}`);
    L.push("");
  }
  // The plan is the document an operator APPROVES, so it must not present a full build spec for a page the run
  // deliberately does not build. Same treatment as the `Navigable section registered` row: state the decision, then
  // keep the contents as a record of what a later run — the one that adds the menu entry — would build.
  if (opts.sectionHostMode === "pages-only-no-menu") {
    L.push("", "> ⚠ **NOT built in this run** (`placement.sectionHost.mode = pages-only-no-menu`): no section is registered, so no list page is minted. Everything below records what a list page WOULD carry, for the run that adds the menu entry.", "");
  }
  if (!section?.schemaGathered) L.push("- ⚠ **Section schema not gathered** — the classic `*Section` chain is not in `manifest.section`, so the list page's **quick filters / section actions were NOT analyzed** (resolved list-column evidence, when shown below, does not replace the schema chain). `get-classic-page-sources` derives the section name from the entity (`<entity>Section[V2]`); if the real section is named off the page prefix (e.g. `Applicant1Page` → `Applicant1Section`) it returns `sectionLayerCount: 0`. Bundle the section schema by name into `manifest.section` and re-run.");
  L.push(`- **Add record:** ${addRecordDescription(result)}`);
  if (section) {
    L.push(listColumnLine(section));
    if (section.processLaunch) L.push(`- **Section process:** ⚠ launches ${(section.processNames || []).map(esc).join(", ") || "a process"} — wire as a list-page run-process action`);
    // an EXPLICIT found/not signal for the section's command-bar actions. The `#### Command-bar actions`
    // table below lists them WHEN there are any; when there are NONE the table does not render, so this line is the
    // only place the "none found" fact is stated (a `list-command-bar` ⚠ Confirm does not carry it, so
    // dropped from the human plan as noise). Always shown, so the approver sees found-or-not at a glance.
    L.push(commandBarCountLine(result.listChangeSet?.commandBarActions || [], !!result.listGate?.blocked, section.inheritedActions || []));
  }
  // The tables replace the former `Quick filters:` / `Section actions:` bullets — same facts, but positioned and
  // traceable to the ops a builder applies. The bullets stated them as prose no build step could consume.
  const lcs = result.listChangeSet;
  // …and its own ⚠ Confirm section, from the SAME `needsDecision` mechanism the form page uses: a list-page decision
  // is an open question with an owner, not a note in prose.
  L.push(...dashboardsListNote(result.signals?.dashboards));
  // The SECTION schema's methods and imperative members go through the SAME two renderers the form page uses.
  if (lcs) L.push(...renderListLayoutTables(lcs), ...inheritedActionsTable(lcs.inheritedActions || []), ...renderListBuildNotes(lcs), ...renderConfirmWorklist(lcs),
    ...renderImperativeLogic(lcs, { ...opts, pageKey: LIST_PAGE_KEY }), ...renderImperativeMembers(lcs, { ...opts, pageKey: LIST_PAGE_KEY }));
  L.push("");
  return L;
}

// The found-or-not line for the command bar, split by SOURCE. Both sources are read since the section view `diff` is
// folded, so the line must not claim a `diff` button is "not captured": on the real Opportunity section 3 of the 4
// actions come from the `diff`, and a sentence saying otherwise contradicted the table right under it.
// `readIncomplete` is the blocked list gate: an empty set read off a section the gate calls incomplete is not
// evidence that the section declares no button, so the line must not say it does.
function commandBarCountLine(actions, readIncomplete, inherited = []) {
  // An unread layer counts as one: what it adds is unknown, so the section cannot be said to have none.
  const inheritedN = inherited.reduce((n, l) => n + (l.unread ? 1 : l.actions.length), 0);
  const inheritedNote = inheritedN ? `; ${inheritedN} more from replacing layers of the section base schemas — see **Section actions from replacing layers**` : "";
  if (!actions.length && readIncomplete) return "- **Command-bar actions:** ⚠ **none found in what could be read** — the list gate above reports the section reading as incomplete, so a button in the unread part is not counted here" + inheritedNote;
  if (!actions.length && inheritedN) return `- **Command-bar actions:** none declared by the section itself${inheritedNote}`;
  if (!actions.length) return "- **Command-bar actions:** ⚠ **none found** — neither `getSectionActions()` nor the section's view `diff` declares one; confirm on-stand that the Classic list shows none";
  const fromDiff = actions.filter((a) => a.source === "sectionDiff").length;
  const fromMenu = actions.length - fromDiff;
  return `- **Command-bar actions:** ${actions.length} found — ${fromMenu} via \`getSectionActions()\`, ${fromDiff} declared in the section's view \`diff\`; see the table below${inheritedNote}`;
}
// The actions every Classic list gets from packages that replace a section base schema (`inheritedSectionActions`).
// Each action is a row naming its layer's ⚠ Confirm item; a layer that changes nothing the user sees is named on one line, so
// every layer read is accounted for.
function inheritedActionsTable(layers) {
  if (!layers.length) return [];
  const rows = layers.flatMap((l) => l.actions.map((a) => {
    const what = [a.caption ? `caption \`${esc(a.caption)}\`` : null, a.condition ? `enabled by \`${esc(a.condition)}\`` : null,
      a.parent ? `under \`${esc(a.parent)}\`` : null].filter(Boolean).join(" · ");
    const detail = what ? " (" + what + ")" : "";
    return `| ${esc(l.package || "?")} | ${esc(l.schema)} | ${esc(a.kind)} \`${esc(a.name)}\`${detail} | ⚠ decide in ⚠ Confirm \`[${LIST_DECISION_KIND.inheritedAction}] ${esc(inheritedActionItem(l))}\` |`;
  }));
  for (const l of layers.filter((x) => x.unread)) {
    rows.push(`| ${esc(l.package || "?")} | ${esc(l.schema)} | ⚠ layer NOT read: ${esc(l.unread)} | ⚠ decide in ⚠ Confirm \`[${LIST_DECISION_KIND.inheritedAction}] ${esc(inheritedActionItem(l))}\` |`);
  }
  const noBase = [...new Set(layers.filter((l) => l.missingBase).map((l) => l.schema))];
  const quiet = layers.filter((l) => !l.actions.length && !l.unread).map((l) => `${esc(l.package || "?")} (${esc(l.schema)})`);
  return ["", "#### Section actions from replacing layers",
    "> Packages that replace a section base schema change the Actions and View menus of every Classic list, this one included. The section does not declare these; each is decided on its own.", "",
    ...(rows.length ? ["| Package | Replaces | Action | Freedom |", "| --- | --- | --- | --- |", ...rows] : []),
    ...(quiet.length ? ["", `- **Replacing layers that change no action:** ${quiet.join(", ")}`] : []),
    ...(noBase.length ? ["", `- ⚠ **No platform base layer in \`section.seed\` for:** ${noBase.map((n) => "`" + esc(n) + "`").join(", ")} — its first layer comes from another package and is read as a replacing layer; fetch the full chain to see the standard menu`] : [])];
}

// Standalone (non-embedded) spec header: title + Entity/Size preamble, plus the ⛔ correctness-check / STRUCTURE banners
// (shown here only when standalone; embedded-in-plan relies on renderPlan's banner). Extracted for Sonar CC 15.
function renderSpecHeader(result, opts, entity, fields, cs) {
  const L = [];
  if (!opts.embedded) {
    const templatePart = opts.template ? ` · **Template:** ${esc(opts.template)}` : "";       // stand/user-supplied → sanitize
    const packagePart = opts.targetPackage ? ` · **Package:** ${esc(opts.targetPackage)}` : "";
    L.push(
      `## Design spec — ${entity} (generated)`,
      "",
      "> Generated by `migrate.mjs --spec` from the merged Classic schemas — **present verbatim, do not",
      "> paraphrase**. Layout = structure + contents (one table). Logic = behaviour. ⚠ = confirm before build.",
      "",
      `- **Entity:** ${entity}${templatePart}${packagePart}`,
      `- **Size:** ${fields.length} fields · ${(cs.details || []).length + (cs.standardFeatures || []).length} details/features · ${(cs.pageBusinessRules || []).length} rules · ${(cs.cardActions || []).length} actions`,
    );
  }
  const gate = result.gate || { blocked: false, reasons: [] };
  if (!opts.embedded && gate.blocked) {
    L.push("> ⛔ **Correctness check: blocked** (`gate.blocked: true`, buildable: no, approvable: no). Unresolved correctness signals; resolve each cause below, then re-run the engine:");
    for (const r of gate.reasons) L.push(`> - ${esc(r)}`);
  }
  const structure = result.structure || { complete: true, issues: [] };
  if (!opts.embedded && !structure.complete) {
    L.push("> ⛔ **STRUCTURE INCOMPLETE.** Required detail / profile / child-page schemas are not supplied — the plan cannot be complete; fetch them and re-run:");
    for (const it of structure.issues) L.push(`> - ${esc(it)}`);
  }
  L.push("");
  return L;
}

// A sub-page fold nested into a parent plan (mini page, per-type typed form, child edit page — the three
// `foldSubPage` call sites in migrate.mjs, flagged `isMiniPage` / `formOnly` / `isChildPage`). Such a run is NEVER a
// section scope: the ROOT run owns the section and its list page. Shared with migrate.mjs (its `sectionInput` call
// site and `subPageSpecOpts`) so the three flags are listed once. In a RENDER `formOnly` also marks renderPlan's own
// form-page call; that one must skip the List-page block too (renderPlan renders it via `listPageOnly`).
export function isNestedFold(opts) {
  return !!(opts.isMiniPage || opts.formOnly || opts.isChildPage);
}
// A SECTION migration when the section chain folded, OR a mini page / section schema is named even though the
// chain wasn't gathered (bundle returned sectionLayerCount:0). A nested fold (`isNestedFold`) is never a section:
// a child sub-bundle carrying `planMeta.sectionSchema` renders no List-page block and no "⚠ Section schema not
// gathered … re-run". A process page has no section, whatever its manifest names. Extracted for CC.
function isSectionScope(result, section, opts) {
  return !!((section || result.miniPage || opts.planMeta?.sectionSchema) && !isNestedFold(opts) && !opts.processPage);
}

// Group the Layout rows by region (first-seen order) then rank regions: side profile / header FIRST, then tabs,
// top widgets, card actions, and finally flagged/unresolved. Returns { order, byRegion }. Extracted for CC.
function orderRegions(rows) {
  const order = [];
  const byRegion = new Map();
  rows.forEach((r, i) => { if (!byRegion.has(r.region)) { byRegion.set(r.region, []); order.push(r.region); } byRegion.get(r.region).push({ ...r, i }); });
  const regionRank = (r) => {
    if (r.startsWith("Side profile") || r === "Header") return 0;
    if (r.startsWith("Tab ")) return 1;
    if (r === HEADER_TOP_REGION) return 2;
    if (r === "Card actions") return 3;
    return 4;
  };
  const firstSeen = new Map(order.map((r, i) => [r, i]));
  order.sort((a, b) => regionRank(a) - regionRank(b) || firstSeen.get(a) - firstSeen.get(b));
  return { order, byRegion };
}

// The ONE child-page template rule, shared by the recommendation banner and the Main-scope
// row so they can't drift: a related-list child with FEWER THAN 15 inputs AND flat (no tabs, no related lists) →
// "mini"; otherwise (>= 15 inputs, OR it has tabs/related lists) → "grid". `n === 0` → null (nothing to recommend).
// Single cut at 15, no gap.
export function childTemplateChoice(n, hasTabs, nDetails) {
  if (!n) return null;
  return (n < 15 && !hasTabs && !nDetails) ? "mini" : "grid";
}
// The template SCHEMA NAME each choice resolves to. Exported (and used by the banner below) so the recommendation
// prose, the Main-scope row and the sub-page checklist's `template` vk cannot drift: a child page folded as "mini"
// is verified against the very schema name the plan told the agent to build on. A `null` choice has no entry here
// — such a page emits NO template row at all rather than one nobody can satisfy.
export const CHILD_TEMPLATE_SCHEMA = { mini: "BaseMiniPageTemplate", grid: "PageWithAreaFreedomTemplate" };
// The `values.type` spellings that denote ONE TAB. Exported so every tab predicate reads the SAME list — the
// child-template banner here, `expTabs`, the BUILT_TYPES gate below, and migrate.mjs's fold-time `hasTabs` — and a
// platform rename stays a one-line change. `crt.TabContainer` is the one tab type the component registry carries
// (inside a `crt.TabPanel`); every type here must be one the registry has. The set is written out because
// `component-index.json` has no category for it (`taxonomy.category` names only communication, data-collection,
// media and chart); a golden fails once the index gives these types a category of their own, to read it from there.
export const TAB_TYPES = ["crt.TabContainer"];
export const isTabOp = (o) => TAB_TYPES.includes(o?.values?.type);
// Child-page template recommendation banner. Applies to related-list child pages only.
function childFormRecommendation(cs, fields, opts) {
  if (!opts.isChildPage) return [];
  const hasTabs = (cs.viewConfigDiff || []).some(isTabOp);
  const nDetails = (cs.details || []).length + (cs.standardFeatures || []).filter((s) => s.uiShape === "list").length;
  const n = fields.length;
  const choice = childTemplateChoice(n, hasTabs, nDetails);
  if (!choice) return [];
  if (choice === "mini")
    return [`> **Recommendation — small child form (${n} field${n === 1 ? "" : "s"}, < 15, flat):** open this related-list child as an **edit mini page (\`${CHILD_TEMPLATE_SCHEMA.mini}\` — "Mini page") / modal** — a lightweight quick-add shell — rather than a full record page. Confirm the desired shell before building.`, ""];
  const why = hasTabs || nDetails ? "it has tabs / related lists" : `${n} inputs (>= 15)`;
  return [`> **Recommendation — child form (${n} field${n === 1 ? "" : "s"}):** build this related-list child on the **Grid page template (\`${CHILD_TEMPLATE_SCHEMA.grid}\`)** — ${why}, so a full-width grid suits it better than the narrow left-profile default or a mini page. Confirm before building. Block heights: ${BLOCK_ROWS_RULE}.`, ""];
}

// Header-template recommendation: a WIDE/populated Classic Header block (the mapper's `headerLayout === "wide"`
// signal) means the Freedom target should be the top-area template so the header elements land in
// TopAreaProfileContainer, not the narrow left profile. Applies to the base record page and each TYPED per-type
// page. NOT to a mini page (no such choice) and NOT to a CHILD edit page: a child's template is decided by the
// field-count rule (childFormRecommendation → Mini vs Grid), and a top-area-template steer there both conflicts
// with that (a mini page has no header area) and mis-fires on a flat child whose fields merely sit in a Header
// container. This is the engine surfacing the header→template rule the same way `signals.dcm` surfaces the bar.
function headerTemplateRecommendation(cs, opts, result) {
  // An extended existing page keeps its own template, so there is no template to recommend.
  if (opts.isMiniPage || opts.isChildPage || isExistingSection(opts) || cs.headerLayout !== "wide") return [];
  // when the object HAS a DCM case, the DCM progress-bar template banner is the SINGLE
  // template steer; a second top-area recommendation here only competes with it. Defer to the DCM banner.
  const dcmPresent = result?.signals?.dcm?.resolved === true && !!result.signals.dcm.present;
  if (dcmPresent) return [];
  return [`> **Template recommendation — header elements present:** the Classic page has a populated Header block, so build this form on the **top-area template \`PageWithTopAreaAndTabsFreedomTemplate\`** ("Tabbed page with area on top") and place the header elements in **\`TopAreaProfileContainer\`** — not the narrow left profile. If the object ALSO has a DCM case, prefer the progress-bar template and place the header elements per \`get-guidance name=page-modification-design\`.`, ""];
}

// Decision kinds that ALREADY have a section of their own — Layout, Child pages, or, for `method`, the
// ⚠ Custom methods worklist — so re-listing them in the "⚠ Confirm" worklist (spec) or the "⚠ Confirm worklist"
// checklist group (below) would double-report them. `method` belongs here for the WORKLIST, not because a method
// appears in the Logic table: it does not. Removing it from this Set puts every method in two worklists at once.
// ONE const for both readers: they were two identical literals that had to be edited in lockstep to stay honest.
// The ⚠ Other declared logic worklist — declared on this page, behaviour living OUTSIDE the page body. Same standing as
// methods: each is a port unit that must end up ported / dropped / blocked, not a question with an on-stand answer.
// `attribute-dependency` is deliberately absent — it is the trigger of a method that already has its own row.
// What each kind IS, stated ONCE above the table instead of repeated verbatim on every row of that kind.
const MEMBER_KIND_NOTE = {
  mixin: "**mixin** — members defined in ANOTHER schema, so none of the behaviour is in this page body. Port what it contributes (an entity-parameterized mixin can also carry actions and messages); check whether the Freedom template already provides an equivalent.",
  message: "**message** — sandbox wiring whose counterpart lives in another schema. Find the counterpart, then rebuild it as a handler-mediated request, a shared service or an explicit event. A subscribe with no publisher found is an unresolved thread, not \"no behaviour\".",
  "attribute-virtual": "**attribute-virtual** — page UI state with NO entity column behind it, so no field insert carries it. Create it as a Freedom view-model attribute (with its default) and re-wire whatever read it.",
  "attribute-imperative": "**attribute-imperative** — a sub-key defined as a FUNCTION: a computed value the engine reads as present but cannot evaluate. Implement as a converter, virtual attribute or handler.",
  "attribute-lookup-filter": "**attribute-lookup-filter** — the lookup is filtered IMPERATIVELY via `lookupListConfig.filters`, which does NOT come across as a declarative FILTRATION rule. Rebuild as a Freedom lookup-filter handler (or an entity business rule when the filter is static).",
  "module-dep": "**module-dep** — `define()` dependencies with no row of their own: constants/enum modules hold the lookup GUIDs the rules compare against, utility modules hold logic the page calls. A module the plan's Project conventions declare (helper or constants) gets its own checked row: the built page imports it, or a decision says why it does not.",
  "referenced-module": "**referenced-module** — renders UI OUTSIDE this page's diff, so its controls are not in the ChangeSet. Port it manually, or confirm the target template provides it.",
};
// Exported so the golden can pin the set relation against HANDOFF_MEMBER_KINDS: a kind that renders in the table
// but is missing from the digest prints a `⚠ not described` cell no step-5.1 run can fill.
export const IMPERATIVE_MEMBER_KINDS = Object.keys(MEMBER_KIND_NOTE);
const ATTRIBUTE_DEPENDENCY_NOTE = "**attribute-dependency** — column-change trigger whose handler row was not found in this schema. Rebuild the on-change behaviour, or resolve the missing/external handler before marking it done.";
// The CHECKLIST group is broader than the plan table: it also carries `attribute-dependency`, whose row the plan
// omits (the handler method carries it there). The checklist proves completeness member by member, and the
// attribute is its own member — dropping its row would report the method while the attribute went untracked.
export const MEMBER_WORKLIST_KINDS = new Set([...IMPERATIVE_MEMBER_KINDS, "attribute-dependency"]);
const SHOWN_ELSEWHERE = new Set(["process-launch", "standard-feature", "widget", "card-action", "method", "detail-editpage",
  // Imperative MEMBERS have their own worklist (⚠ Other declared logic), for the same reason methods do: they are work
  // to port, not questions to answer, and a flat bullet list cannot grade an aspect the way a table cell can.
  ...IMPERATIVE_MEMBER_KINDS,
  // `attribute-dependency` is normally the trigger of a handler method, and that method already has an ⚠ Imperative
  // logic row carrying it. Orphan dependencies whose handler row is missing are injected into ⚠ Other declared logic
  // by renderImperativeMembers(), so they stay visible without double-listing normal method triggers.
  "attribute-dependency"]);
// WHO the ⚠ Confirm block is for. It is read by the HUMAN approver, but a caption/label/hint to fetch
// on-stand, a control type to look up, a field's density/truncation, an image's placement are pure AGENT work — the
// agent resolves them on-stand and nothing about the answer is the approver's call. Keep them OUT of the human list,
// which is left to the decisions that genuinely need a person (map-or-drop, layout shape, a Classic side effect, an
// add mechanism, …). A DENYLIST, not an allowlist: a new decision kind stays VISIBLE by default (the safe direction)
// and is hidden only when it is added here as demonstrably cosmetic.
const COSMETIC_CONFIRM_KINDS = new Set([
  "element-caption", "group-caption", "field-labels", "field-hint", "field-control",
  "layout-density", "layout-truncated", "image-column", "image-placement",
]);
// `detail-caption` / `detail-text` stay visible: a related-list text Classic does not supply is a text only a person can give.
// kinds whose decision is ALREADY printed in a TABLE the plan renders, so repeating them in the ⚠ Confirm
// list makes the approver read the same question twice: `rule-condition` / `entity-filter` are each a row in the
// **Business rules** table (`⚠ condition unread — parse gap` / `⚠ dynamic — resolve value`).
// NB `detail-add-mechanism` is dropped ONLY when its sole mode is an inline-editable grid (`editableGridOnly`, set in
// migrate.mjs) — that row just restates the Layout table's `⚠ INLINE-EDITABLE` note (columns included). A detail with
// a REAL add mechanism (add-disabled / custom grid action / lookup / service verify — guidance the Layout note does
// not carry) keeps its ⚠ Confirm row. Filtered per-decision in `kept` below, not by a whole-kind denylist.
const SHOWN_IN_TABLE_CONFIRM_KINDS = new Set(["rule-condition", "entity-filter"]);
// Decisions ALREADY stated by a BANNER above the ⚠ Confirm list, so a confirm row only re-asks "sure?" of a choice
// the plan just made. Both fire off a signal the banner also reads, so they are strict duplicates:
//   `layout-type` — a WIDE Classic Header fires the header **Template recommendation** banner (headerLayout === "wide"),
//     which names the exact top-area template + `TopAreaProfileContainer` ("not the narrow left profile"); the column
//     grid is also in the Layout table (HeaderContainer). The confirm added nothing but "confirm you use a header region".
//   `typed-page` — restated verbatim by the ⚠ Typed entity banner AND separately gated by the "Per-type page routing"
//     Plan-vs-Done checklist row (with an on-stand verify), so the routing is both visible and enforced without it.
const SHOWN_IN_BANNER_CONFIRM_KINDS = new Set(["layout-type", "typed-page"]);
// NB there is deliberately NO BUILDER_ONLY denylist on this engine: builder/analyst decisions (visibility-rule,
// rule-target-missing, unmapped-component, parse-gap, registry-composite-only, base-tab-placement, lookup-value)
// are KEPT visible in ⚠ Confirm. Without a `--units` machine channel, `plan.md`'s ⚠ Confirm IS the build agent's
// worklist (SKILL step 7), so hiding a real decision here would lose it — the only kinds dropped are genuine noise
// whose information the plan already carries elsewhere (COSMETIC / SHOWN_IN_TABLE / SHOWN_IN_BANNER / LIST_PAGE_NOISE).
// LIST-PAGE decisions the approver does not act on, each already covered elsewhere in the List-page
// block: `list-columns` (profile caveat on the `- **List columns:**` line), `list-column-path` (a builder detail),
// `list-command-bar` / `list-add-routing` (stated in the List-page bullets), and `list-row-action` / `list-process`
// (BINARY — the Row-actions table / `- **Section process:**` bullet state found-or-not).
const LIST_PAGE_NOISE_CONFIRM_KINDS = new Set(["list-columns", "list-column-path", "list-command-bar", "list-add-routing",
  "list-row-action", "list-process"]);

// The two per-field VISIBILITY confirms (`visibility-rule` = a field's own bound `visible`; `ancestor-visibility` =
// the field's container has a bound/hidden `visible`) each state a bound-visibility fact that lives NOWHERE else in
// the plan (not in Business rules — those are declarative `BusinessRule_*`; not in Custom methods / Other declared
// logic — those carry body members). So they must not be dropped — but repeating one container's fact once per
// contained field is pure noise. These fold each kind into ONE summary row listing the fields. Module scope: Sonar
// counts a nested function's branching against its encloser, and these close over none of renderConfirmWorklist's locals.
function visibilityRuleRow(fields) {
  const n = fields.length, list = fields.join(", ");
  return `- **[visibility-rule]** ${list} — ${n === 1 ? "this field's" : "these fields'"} visibility is dynamic (bound/rule/feature) in classic — confirm ${n === 1 ? "the" : "each"} Freedom visibility rule (static mapping shows ${n === 1 ? "it" : "them"})`;
}
function ancestorVisibilityRow(g) {
  const n = g.fields.length, list = g.fields.join(", "), c = g.container, sit = n === 1 ? "sits" : "sit";
  const mapped = n === 1 ? "the field is" : "the fields are";
  return g.state === "hidden"
    ? `- **[ancestor-visibility]** ${c} — ${list} ${sit} inside container '${c}' which is hidden (static) — ${mapped} mapped hidden too`
    : `- **[ancestor-visibility]** ${c} — ${list} ${sit} inside container '${c}' which is conditionally shown (dynamic/rule) in classic — wire the container's visibility condition onto the Freedom group instead of leaving it unconditionally visible`;
}
// `rule-target-missing` = a business rule names a target with no element on the page. Each row states the same fact
// and the same verify-or-drop action, differing only in the attribute name — repeating the paragraph per target is
// noise. Fold into ONE summary row listing the targets (the fact lives nowhere else, so it is folded, not dropped).
function ruleTargetMissingRow(items) {
  const n = items.length, list = items.join(", ");
  return n === 1
    ? `- **[rule-target-missing]** ${list} — a business rule targets it but the page has no element for it — neither a mapped field nor a tab/group/container. It is likely an entity-only column or a stale binding; verify the Freedom target provides the element (or the rule is obsolete).`
    : `- **[rule-target-missing]** ${list} — business rules target these but the page has no element for them — neither a mapped field nor a tab/group/container. Each is likely an entity-only column or a stale binding; verify the Freedom target provides the element (or the rule is obsolete).`;
}
// The ancestor-visibility group key — one folded row per (container, state).
const ancKey = (d) => `anc|${d.container || ""}|${d.ancestorState || "dynamic"}`;
// Fold the summary kinds (one row each: visibility-rule, rule-target-missing folded across all items; ancestor-visibility
// grouped per container+state), and map every other kept decision 1:1 — order preserved, a folded row landing at its
// first member's position. Table-driven so a new folded kind is one SUMMARY_ROW entry, not another branch (Sonar S3776).
function foldedConfirmRows(kept) {
  const itemsOf = (kind) => kept.filter((d) => d.kind === kind).map((d) => esc(d.item));
  // kind -> { key, build } : a folded row built once from ALL its items (key dedupes so it emits at first occurrence).
  const SUMMARY_ROW = {
    "visibility-rule": { key: () => "vis", build: () => visibilityRuleRow(itemsOf("visibility-rule")) },
    "rule-target-missing": { key: () => "rtm", build: () => ruleTargetMissingRow(itemsOf("rule-target-missing")) },
    "ancestor-visibility": { key: ancKey, build: (d) => ancestorVisibilityRow(ancGroupOf(kept, d)) },
  };
  const emitted = new Set();
  const plainRow = (d) => `- **[${esc(d.kind)}]** ${esc(d.item)} — ${esc(d.reason)}` + (d.describedIn ? ` · **described in** ${describedInText(d)}` : "");
  const rows = [];
  for (const d of kept) {
    const fold = SUMMARY_ROW[d.kind];
    if (!fold) { rows.push(plainRow(d)); continue; }
    const key = fold.key(d);
    if (!emitted.has(key)) { emitted.add(key); rows.push(fold.build(d)); }
  }
  return rows;
}
// The (container, state) group a given ancestor-visibility decision folds into, with all sibling fields collected.
function ancGroupOf(kept, d) {
  const fields = kept.filter((x) => x.kind === "ancestor-visibility" && ancKey(x) === ancKey(d)).map((x) => esc(x.item));
  return { container: esc(d.container || ""), state: d.ancestorState || "dynamic", fields };
}

// The "⚠ Confirm before I build" worklist — the GENUINE open decisions only (kinds carried by Layout, Child-pages
// or the ⚠ Custom methods worklist are not re-listed; cosmetic / shown-in-a-table / builder-only / list-noise kinds
// are dropped by the denylists above). Returns the lines.
function renderConfirmWorklist(cs) {
  // `reason` is escaped with `esc` (not `strip`): the mapper interpolates raw stand-derived tokens into it
  // (container/field names, captions, bound hints), all attacker-chosen on a hostile stand. `strip` alone leaves
  // `<`/`>`/backtick/`](` live; `esc` neutralizes those. Whole-string `esc` is omission-proof and the
  // engine-authored parts of every reason are plain prose (audited). Keep new reasons that way (put any code
  // identifier or angle-bracketed token in `item`, which is likewise `esc`d). Removals are NOT a worklist item.
  // Every card-carrying kind is in SHOWN_ELSEWHERE, so what reaches here needs an ON-STAND answer, not a 5.1 card:
  // no `described in` and no card tally — those belong to the ⚠ Other declared logic / ⚠ Custom methods worklists.
  const nd = (cs.needsDecision || []).filter((n) => !SHOWN_ELSEWHERE.has(n.kind));
  // the RENDERED list is the shrink, but ONLY of what is genuinely NOISE for THIS engine: cosmetic kinds
  // the agent resolves on-stand (COSMETIC), decisions already printed in a table (SHOWN_IN_TABLE), decisions already
  // stated by a banner above the list (SHOWN_IN_BANNER), and list-page decisions already stated by a bullet/table
  // (LIST_PAGE_NOISE). Builder/analyst decisions are NOT dropped: this
  // engine has no `--units` machine channel, so `plan.md`'s ⚠ Confirm IS the build agent's worklist (SKILL step 7) —
  // hiding a real decision here would lose it. A DENYLIST: a new kind stays visible by default.
  const kept = nd.filter((d) => !COSMETIC_CONFIRM_KINDS.has(d.kind) && !SHOWN_IN_TABLE_CONFIRM_KINDS.has(d.kind)
    && !SHOWN_IN_BANNER_CONFIRM_KINDS.has(d.kind) && !LIST_PAGE_NOISE_CONFIRM_KINDS.has(d.kind)
    // A detail whose ONLY add-mode is an inline-editable grid just restates the Layout table's `⚠ INLINE-EDITABLE`
    // note (columns included) — drop it; a detail with a real add mechanism keeps its row (guidance has no other home).
    && !(d.kind === "detail-add-mechanism" && d.editableGridOnly));
  const confirm = foldedConfirmRows(kept);
  if (!confirm.length) return [];
  return [`#### ⚠ Confirm before I build (${confirm.length})`, ...confirm, ""];
}

// The form-page Layout block — heading + the one Layout table (rows grouped by region, reading order) + the
// cross-datasource `↳ linked` recipe printed once. Extracted from renderDesignSpec so its region loops don't
// count against that function's cognitive complexity (Sonar S3776); skipped entirely in `logicOnly` mode.
function renderFormLayoutBlock(entity, opts, order, byRegion, cs) {
  const out = [
    opts.isMiniPage ? `### Mini page (quick-add) — \`${entity}\`` : `### ${pageHeadingLabel(entity, opts)}`,
    "#### Layout",
    // `Position` = the converted Freedom-grid cell the `classic-layout` mode places the field at
    // (`overlay` ignores it). Last column so the plan reads unchanged up to it and prefix-matching stays valid.
    "| Region | Element | Type | Source | Rule | Additional | Position |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const region of order) {
    const items = byRegion.get(region).sort((a, b) => a.sort - b.sort || a.i - b.i);
    for (const it of items) out.push(`| ${region} | ${it.cells.join(" | ")} | ${it.position || DASH} |`);
  }
  out.push("");
  if ((cs.viewConfigDiff || []).some((o) => isField(o) && o.values?.linkedValue)) {
    out.push("> **`↳ linked` fields (read-only, cross-datasource):** the bound column is on a RELATED object, not this entity. In Freedom show each natively — add the related object's column through the lookup on this page and bind the input to `<Lookup>.<column>` READ-ONLY. Do NOT rebuild it as a plain entity field; wire a manual on-change handler ONLY if the value must be STORED; do NOT drop it (dropping collapses an island to a lone field).", "");
  }
  return out;
}

// One inherited base tab the run does not migrate, as the plan and the result report say it.
export const baseTabText = (t) => `**${esc(t.widget)}** — not migrated: ${esc(t.shownWhen)}, and this run did not read that. If users see this tab in Classic, ask for it to be added.`;
function baseTabsNote(cs) {
  const tabs = cs.baseTabsNotMigrated || [];
  return tabs.length ? [...tabs.map((t) => `> Classic base tab ${baseTabText(t)}`), ""] : [];
}
// ---- DETAIL FEATURES — what users can do with each related list besides reading its columns ----
// One block per page: for every related list, one line for its tools menu (the standard menu kept, or each
// deviation), then a row per quick filter, multi-select change, row styling and summaries; then the details a
// customer or vendor template layer declares. Each row names the Freedom target, so nothing a Classic user could do
// with a list disappears without a row saying so.
// The kind of a summaries question; a directive that answers it removes it and records itself on the surface.
export const SUMMARIES_KIND = "detail-summaries";
const MENU_ITEM_FREEDOM = "hide it on the Freedom list's menu";
// THE DETAIL FEATURES ONLY A PERSON CAN SETTLE. A row colour, a per-row lock, an extra tools-menu item (bulk edit
// among them) and a conditional multi-select have no one Freedom setting the engine can name, so each is a ⚠ Confirm
// item of its own (`detail-feature`): its checklist row lands in a build task, and it closes only by being built or
// by a person's recorded decision. A builder never drops one on the claim that Freedom has no equivalent.
// ONE table feeds both: each entry is the plan row (`feature`, `classic`, `options`) and the question (`reason`). The
// item is `<detail> · <feature>`, the detail named like every other related-list question (`detailLabel`).
export const DETAIL_FEATURE_KIND = "detail-feature";
// A related list's name in a question. The caption alone is NOT an identity — the stock related-list caption is
// shared by every detail built on that base schema, so several rows on one page would be indistinguishable. Qualify
// with the child entity, the same pair the Layout table identifies it by.
export const detailLabel = (d) => {
  const base = d.caption || d.detailSchema || d.entity || "detail";
  return d.caption && d.entity ? `${base} · ${d.entity}` : base;
};
export const detailFeatureItem = (d, feature) => `${detailLabel(d)} · ${feature}`;
// The question (`reason`) is read by the person who owns the application, verbatim: it says what the related list
// does for its users and what each option does on the built page, in product words. The Classic members stay in the
// plan row's Classic cell, and checking the Freedom list's settings is the builder's duty (`Checked (row N)`).
const plainList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] || "");
export function detailFeatureQuestions(d) {
  const f = d.features;
  if (!f) return [];
  const label = detailLabel(d);
  const out = (f.toolsMenu?.added || []).map((item) => ({ feature: `Tools menu: + ${item}`, classic: "added by the detail",
    options: "build as a custom list action, or Won't do",
    reason: `The '${label}' list offers '${item}' in its menu in Classic. Decide: add the same action to the Freedom list, or Won't do` }));
  if (f.toolsMenu?.unreadable) out.push({ feature: "Tools menu", classic: "`addToolsButtonMenuItems` overridden in a form the engine cannot read",
    options: "read that Classic member and build the same menu, or Won't do",
    reason: `The '${label}' list changes its menu in Classic in a way that has to be read by hand. Decide: give the Freedom list the same menu, or keep the standard one (Won't do)` });
  if (f.multiSelect === "conditional") out.push({ feature: "Multi-select", classic: "conditional (`isMultiSelectVisible` overridden)",
    options: "carry the condition as Freedom state, or Won't do",
    reason: `The '${label}' list lets users select several rows only in some cases in Classic. Decide: keep that condition on the Freedom list, or Won't do` });
  if (f.rowStyling) out.push({ feature: "Row styling", classic: "`prepareResponseCollectionItem` sets `customStyle`",
    options: "a conditional row style, or Won't do",
    reason: `The '${label}' list shows some rows in another colour in Classic, depending on their data. Decide: colour the same rows on the Freedom list, or Won't do` });
  const lockedBy = (f.rowLock || []).map((l) => l.action + " (`" + l.member + "`)").join(", ");
  if (f.rowLock?.length) out.push({ feature: "Row lock", classic: `enabled row by row: ${lockedBy}`,
    options: "the same per-row lock on the Freedom list, or Won't do",
    reason: `The '${label}' list allows ${plainList(f.rowLock.map((l) => l.action))} only on some rows in Classic, depending on each row's data. Decide: lock the same rows on the Freedom list, or Won't do` });
  return out;
}
// The plan row of a question. Its Freedom cell names the ⚠ Confirm item it waits on; an unplaced detail's questions
// wait for the approval to build it, so its rows name no item yet.
function detailQuestionRow(name, d, q) {
  const freedom = d.unplaced ? `⚠ ${q.options} — decided once the detail is approved`
    : `⚠ ${q.options} — decide in ⚠ Confirm \`[${DETAIL_FEATURE_KIND}] ${esc(detailFeatureItem(d, q.feature))}\``;
  return [name, esc(q.feature), q.classic, freedom];
}
function detailMenuRows(name, menu) {
  const rows = [];
  for (const item of menu.removed) rows.push([name, `Tools menu: ${esc(item)}`, "removed (its getter returns nothing)", MENU_ITEM_FREEDOM]);
  for (const item of menu.hidden) rows.push([name, `Tools menu: ${esc(item)}`, "hidden (its visibility member returns `false`)", MENU_ITEM_FREEDOM]);
  // an added item and an unreadable override are questions (`detailFeatureQuestions`), so they too keep the menu from reading standard
  if (!rows.length && !menu.added.length && !menu.unreadable) rows.push([name, "Tools menu", "standard (`BaseGridDetailV2`)", "kept — the Freedom list's standard menu"]);
  return rows;
}
function detailFilterRow(name, q) {
  const cols = q.columns.length ? ` on ${q.columns.map((c) => "`" + esc(c) + "`").join(", ")}` : "";
  const kept = q.persisted ? "; kept in the user's profile, as `crt.QuickFilter` keeps it by default (⚠ Confirm `[detail-filter-persistence]`)" : "";
  return [name, `Quick filter (${q.kind}) \`${esc(q.attribute)}\``, `\`getFilters\` reads \`${esc(q.attribute)}\`${cols}${kept}`,
    `\`${LIST_FILTER_TYPE}\` \`${esc(q.element)}\` bound to the list's \`filterAttributes\`; any literal filter of the same \`getFilters\` stays a data-source filter`];
}
const summariesTarget = (directive) => (directive
  ? `\`crt.Summaries\` / \`crt.SummaryItem\` (user directive ${esc(directive)})`
  : "⚠ Decision needed — `crt.Summaries`, or plain labels as Classic had");
// A related list's display name in the plan's tables.
export const detailName = (d) => esc(detailRawName(d) || "detail");
// The same name unescaped: the `via` a child page entry carries (`enumerateChildPages`).
const detailRawName = (d) => d.caption || d.detailSchema || d.entity;
// The feature rows of ONE related list, each led by the detail's display name.
function oneDetailFeatureRows(d) {
  const name = detailName(d);
  const f = d.features;
  // the mapper asks this detail's `detail-editability` question, whose ⚠ Confirm row holds it until the schema is bundled or the answer recorded
  if (!f) return [[name, "—", "detail schema not bundled — what users can do with it is unknown", `⚠ bundle the detail schema (\`manifest.detailSchemas\`) — ⚠ Confirm \`[detail-editability] ${esc(d.detailSchema || d.element || "")}\``]];
  const rows = [...detailMenuRows(name, f.toolsMenu), ...f.quickFilters.map((q) => detailFilterRow(name, q))];
  if (f.multiSelect === "off") rows.push([name, "Multi-select", "switched off (`isMultiSelectVisible`)", "build the list without multi-select"]);
  rows.push(...detailFeatureQuestions(d).map((q) => detailQuestionRow(name, d, q)));
  if (f.summaries) rows.push([name, "Summaries", "summary module", summariesTarget(f.summariesDirective)]);
  rows.push(...detailRowSettingRows(name, d));
  return rows;
}
// A guarded detail names what its layer checks, and its conditions are a question of their own.
function inheritedDetailRow(d) {
  const guarded = d.conditions?.length > 0;
  const checks = guarded ? `, which shows it only as its checks allow: ${conditionsText(d.conditions, esc)}` : "";
  const ask = guarded ? "; port or drop its conditions (⚠ Confirm `[detail-inherited-condition]`)" : "";
  return [esc(d.schemaName || d.key), "Inherited detail", `declared by the template layer \`${esc(d.layer)}\`${checks}`, `⚠ inherited — decide (⚠ Confirm \`[detail-inherited]\`)${ask}`];
}
const uncheckedDetailRow = (name) => [esc(name), "Inherited detail", "declared by a template layer whose `pkg` names no package", "⚠ inheritance NOT checked — supply the layer's package to tell a customer or vendor layer from the platform"];
const summaryBarRow = (bar) => [esc(bar.container), "Summaries", "labels in a summary container of the page", summariesTarget(bar.directive)];
export function detailFeatureRows(cs) {
  const rows = (cs.details || []).flatMap(oneDetailFeatureRows);
  if (cs.summaryBar) rows.push(summaryBarRow(cs.summaryBar));
  rows.push(...(cs.inheritedDetails || []).map(inheritedDetailRow), ...(cs.inheritanceUnchecked || []).map(uncheckedDetailRow));
  return rows;
}
// The same rows grouped by related list, for the plan's `### Child page mappings`, where each list is read in one
// block. `via` is the name a child page entry carries (`enumerateChildPages`), so a block finds its child; an
// inherited detail has no child page and gets a block of its own (`via: null`).
export function detailFeatureBlocks(cs) {
  return [
    ...(cs.details || []).map((d) => ({ via: detailRawName(d), name: detailName(d), kind: "detail", rows: oneDetailFeatureRows(d) })),
    ...(cs.inheritedDetails || []).map((d) => ({ via: null, name: esc(d.schemaName || d.key), kind: "inherited", rows: [inheritedDetailRow(d)] })),
    ...(cs.inheritanceUnchecked || []).map((n) => ({ via: null, name: esc(n), kind: "unchecked", rows: [uncheckedDetailRow(n)] })),
  ];
}
// The row settings of a related list: which row actions remain, whether a row opens, and the order rows load in.
// Each is a plan row and a `--verify` row, because a builder that starts from the standard grid loses all three.
const ROW_ACTION_REQUEST = { Open: "crt.UpdateRecordRequest", Copy: "crt.CopyRecordRequest", Delete: "crt.DeleteRecordRequest" };
// The Freedom row actions a detail leaves out (`freedomRowActionsToDrop`), the requests their toolbar items send, and
// whether no action is left, so the list shows no row toolbar at all.
function droppedRowActions(d) {
  const names = freedomRowActionsToDrop(d.addMode?.rowActionsRemoved, d.addMode?.rowsOpenNothing).filter((a) => ROW_ACTION_REQUEST[a]);
  return { names, requests: names.map((a) => ROW_ACTION_REQUEST[a]), noToolbar: names.length === Object.keys(ROW_ACTION_REQUEST).length };
}
function detailRowSettingRows(name, d) {
  const rows = [];
  const dropped = droppedRowActions(d);
  if (dropped.names.length) {
    rows.push([name, "Row actions", `${dropped.names.join(", ")} not offered on a row`,
      dropped.noToolbar ? "`rowToolbarItems: []` and `features.rows.toolbar: false` — no row toolbar" : `\`rowToolbarItems\` without ${dropped.names.join(", ")}`]);
  }
  if (d.addMode?.rowsOpenNothing) rows.push([name, "Row links", "a click on a row opens nothing (`editRecord` switched off)", "`features.cells.disableLinks: true`"]);
  const s = d.features?.sort;
  if (s) {
    const order = s.direction === "desc" ? "descending" : "ascending";
    const locked = s.locked ? "; the user cannot re-sort (`IsSortable` off)" : "";
    const target = s.column
      ? `the list's \`sortingConfig.default\`: \`[{ columnName: "${esc(s.column)}", direction: "${s.direction}" }]\``
      : "⚠ read the sort column in the Classic body, then set the list's `sortingConfig.default`";
    // the re-sort lock has no Freedom setting the engine knows, so the row says it is neither carried nor checked
    const lockNote = s.locked ? " · the re-sort lock is not carried or checked — keep the default column sorting" : "";
    rows.push([name, "Sort", `${s.column ? "`" + esc(s.column) + "` " : "column not read, "}${order}${locked}`, target + lockNote]);
  }
  return rows;
}
function renderDetailFeaturesBlock(cs) {
  const rows = detailFeatureRows(cs);
  if (!rows.length) return [];
  return ["#### Detail features", "",
    "> What users can do with each related list besides reading its columns. A row marked ⚠ is decided in ⚠ Confirm or built as it says; the standard tools menu is one line.", "",
    ...featureTableLines("Detail", rows)];
}
// A feature table whose first column names what each row belongs to.
function featureTableLines(first, rows) {
  return [`| ${first} | Feature | Classic | Freedom |`, "| --- | --- | --- | --- |", ...rows.map((r) => `| ${r.join(" | ")} |`), ""];
}
// The plan's form page when its related lists are read in `### Child page mappings`: only the page's own summary
// container is left here, since it belongs to no list.
function renderPageSummariesBlock(cs) {
  if (!cs.summaryBar) return [];
  return ["#### Summaries", "", ...featureTableLines("Container", [summaryBarRow(cs.summaryBar)])];
}

export function renderDesignSpec(result, opts = {}) {
  const cs = result.changeSet || {};
  const section = result.section || null;
  const entity = esc(pageTitleOf(result)); // stand-derived → esc (superset of strip): one line AND neutralize `<`/`>`/backtick/`](` so a hostile entitySchemaName can't inject into the title headings it feeds
  const vcd = cs.viewConfigDiff || [];
  const regionOf = regionResolver(vcd, cs.resources || {}); // pass the resource map so a resolved tab caption shows its text, not the $Resources key
  const tabRegion = (tab) => regionOf(tab);
  const fields = vcd.filter(isField);

  // Declarative page business rules render in the LOGIC table (below), NOT in the Layout Rule column — a reader
  // looks for the business rules in ONE place. The Layout Rule column carries only intrinsic field state
  // (read-only mirrors / column metadata), never rule-driven state.
  // `embedded` (rendered inside renderPlan) skips the standalone title/preamble to avoid duplicating renderPlan's
  // Overview; the ⛔ gate/structure banners are shown ONLY in standalone mode — in embedded mode renderPlan itself
  // owns and prints the banner, so the spec skips it (both banners gate on `!opts.embedded` in renderSpecHeader) to
  // avoid a double print. Do NOT "fix" the embedded skip to also print here — that would duplicate renderPlan's banner.
  const L = renderSpecHeader(result, opts, entity, fields, cs);
  // The Freedom form template this plan targets, resolved exactly as every other sink here resolves it
  // (`planMeta.formTemplate`, else the manifest's `template`). The guided Layout cells name it so the builder reads
  // the right template's merged bundle; `null` when neither is supplied, which `guidedSource` renders neutrally.
  const formTpl = opts.planMeta?.formTemplate || opts.template || null;

  // ---- ONE Layout table (structure + contents) — one row-builder per element category (see helpers above) ----
  // A value-bound crt.ImageInput emitted through the FIELD path (an entity IMAGELOOKUP column laid out as a normal
  // field) is neither `isField` (it binds via `value`, not `control`) nor in `cs.images` (that is the mapImages
  // generator/name-detected set) — so it would be INVISIBLE in the Layout table though its ChangeSet insert lands.
  // Fold those crt.ImageInput elements into the images sink so EVERY emitted control gets exactly one Layout row.
  const imgNames = new Set((cs.images || []).map((im) => im.classic));
  const fieldImages = (cs.viewConfigDiff || [])
    .filter((o) => o.values?.type === "crt.ImageInput" && o.name && !imgNames.has(o.name))
    .map((o) => { const v = o.values.value || ""; const filled = v.endsWith("_value"); return { classic: o.name, generator: null, parent: o.parentName, column: filled ? null : strip(v), crossDs: !!o.values.readOnly, filled }; });
  const rows = [
    ...rowsForFields(fields, regionOf, fieldSourceOf(result.processPage)),
    ...rowsForDetails(cs.details, tabRegion),
    ...rowsForFeatures(cs.standardFeatures, tabRegion, formTpl),
    ...rowsForWithheldFeatures(cs.withheldFeatures, tabRegion, opts, statusCtx(result, opts)),
    ...rowsForWidgets(cs.widgets, cs.dcmActive ?? (result.signals?.dcm?.resolved === true && !!result.signals.dcm.present), regionOf, formTpl),
    ...rowsForCardWidgets(cs.cardWidgets, regionOf),
    ...rowsForCardActions(cs.cardActions, result, opts),
    ...rowsForImages([...(cs.images || []), ...fieldImages], regionOf),
    ...rowsForTableElements(cs.tableElements, regionOf),
    ...rowsForProfileCards(cs.profileCards, regionOf),
  ];
  // group by region (first-seen order), then reading order: side profile FIRST, tabs, widgets, actions, flagged.
  const { order, byRegion } = orderRegions(rows);

  // ---- List page (section concerns) comes FIRST — the Main-scope table lists the list page before the
  // form page, so the detailed expansions follow that same order: list page → form page → child pages. ----
  // `formOnly` skips this List-page block (renderPlan renders the List page via a separate listPageOnly call
  // so the add-mini-page mapping can sit RIGHT AFTER it, then renders the form via formOnly).
  // This is a SECTION migration when the section chain was folded, OR a mini page / section schema is named even
  // though the chain wasn't gathered (e.g. the bundle returned `sectionLayerCount: 0` because it derives the
  // section name from the entity, not the page prefix). In that gathered-nothing case the List
  // page block must still render (with a ⚠) rather than silently vanish — a section migration ALWAYS has a list
  // page, and dropping the whole block hides that the columns/filters/actions were never analyzed.
  // A MINI page is NOT a section — it has no list page. When rendering the mini page's OWN spec (isMiniPage),
  // suppress the List-page block entirely (rendering one gave the mini fold a spurious "##### List page" with a
  // misleading "no add-record mini page" line — a mini page inside a mini page).
  // A MINI page is NOT a section (no list page). List page renders for a section migration only, never for a nested
  // fold or a formOnly render (`isNestedFold`, applied inside `isSectionScope`).
  if (isSectionScope(result, section, opts)) L.push(...renderListPageBlock(result, section, opts));

  // TYPED entity: the base fold is NOT a deliverable — it only supplies the List page (section concerns) and
  // shared context. Its own form Layout/Logic/Confirm must NOT render (it's empty/misleading: 0 rules etc.,
  // while the real fields+rules live on the per-type forms). Stop here; the per-type forms render under
  // `### Typed page mappings` in renderPlan. (Only the top-level base render passes listPageOnly; the typed
  // folds themselves render their FULL spec.)
  if (opts.listPageOnly) return L.join("\n");

  // ---- Form page — its Layout / Logic / Confirm nested under one page heading (the Main-scope form row) ----
  // A mini page's form section is titled "Mini page (quick-add)" — NOT "<entity> form page" — so it can't be
  // mistaken for the record page's form section (the two rendered under the SAME "<entity> form page" heading,
  // which read as a duplicated block for the same page).
  // `logicOnly` — render JUST the behaviour (Business rules / ⚠ Custom methods / ⚠ Other declared logic
  // / ⚠ Confirm), NOT the form-page Layout. Used for a formless INLINE-GRID child: it has no form page, so a Layout
  // table (empty, or listing grid-only bits) would misdescribe it — its logic IS the deliverable to port.
  // In the plan a related list's features are read in its own block under `### Child page mappings`
  // (`detailFeaturesInMappings`); the standalone `--spec` keeps them in one table under the Layout.
  const featureBlock = opts.detailFeaturesInMappings ? renderPageSummariesBlock(cs) : renderDetailFeaturesBlock(cs);
  if (!opts.logicOnly) L.push(...renderFormLayoutBlock(entity, opts, order, byRegion, cs), ...baseTabsNote(cs), ...featureBlock);

  L.push(...renderLogicSection(cs));

  // ---- Base-field overrides — base fields the Freedom template already provides, that a CLIENT schema
  // reconfigured (hid / moved). The parallel-analog build does NOT re-create base fields, so these are CONCRETE
  // changes to APPLY onto the template's existing field — a build instruction, not a ⚠ decision to confirm.
  const bfo = cs.baseFieldOverrides || [];
  if (bfo.length && !opts.logicOnly) {
    L.push(
      "#### Base-field overrides (apply onto the template's fields)",
      `> These base fields ship with the Freedom template; the client schema reconfigured them. APPLY each change onto the existing base field — do NOT re-create the field, and do NOT ship the bare template default.`,
      "| Base field | Apply |",
      "| --- | --- |",
    );
    for (const o of bfo) L.push(`| ${esc(o.field)} | ${esc(o.change)} |`);
    L.push("");
  }

  // ---- The rest of the page, in render order, in ONE push (S7778) ----
  //  • ⚠ Custom methods — the METHOD worklist, and a BINDING one. Directly under Logic: the two are one subject
  //    split in two, what the engine mapped and then what it could not. Methods stay out of the ⚠ Confirm list
  //    (that one holds open questions needing an on-stand answer); this is where each method gets its ported /
  //    dropped / blocked mark, with the evidence the engine read from the body.
  //  • ⚠ Other declared logic — the same worklist contract for the NON-method imperative members. Beside the method
  //    worklist because they are the same kind of thing: declared here, defined elsewhere, each a port unit.
  //    These three worklists together are "the ⚠ worklist" the SKILL's rules refer to.
  //  • child-page lighter-shell recommendation (child pages only), then the ⚠ Confirm worklist — GENUINE open
  //    decisions only; kinds already surfaced in Layout / Logic / Child-pages are not re-listed.
  //  • the member ledger, which is the completeness proof.
  L.push(
    ...renderImperativeLogic(cs, opts),
    ...renderImperativeMembers(cs, opts),
    // Template recommendations are FORM-PAGE framing (which template to build the form on) — dropped in `logicOnly`,
    // where there is no form. The ⚠ Confirm worklist stays: an inline grid still has decisions to port.
    ...(opts.logicOnly ? [] : [...headerTemplateRecommendation(cs, opts, result), ...childFormRecommendation(cs, fields, opts)]), ...renderConfirmWorklist(cs),
    // the Member ledger is dense per-kind coverage accounting, kept on the standalone `--spec`
    // surface (QA / the build agent) but OUT of the embedded plan (`embedded`) a human approves. The coverage GATE is
    // unaffected (computed in migrate.mjs) and any `unaccounted` gap still fires the ⛔ COVERAGE INCOMPLETE banner.
    ...(opts.embedded ? [] : renderMemberLedger(result.coverage)),
  );


  return L.join("\n");
}

// One row per client-authored method: what calls it, what its body does, and where it lives in the classic body.
// A passthrough override is listed too (never silently filtered) but marked as carrying no behaviour of its own,
// so the reader can tell "nothing to port" from "not looked at".
// ONE trigger, rendered from its traced origin. `attribute-dependency` names the attribute and the columns whose
// The `internal` grade of `triggerText`, extracted so that function stays under Sonar's cognitive-complexity
// budget. Three grades of answer, most specific first: the chain reaches a declaration (name it), it reaches a
// platform lifecycle method, or only the immediate caller is known.
function internalTriggerText(t) {
  const via = t.via?.length ? ` via ${t.via.map(esc).join(" → ")}` : "";
  // Called from more than one place — the reader needs that before choosing a target: a helper with two call sites
  // is not the same port as one with a single caller.
  const callerPlural = t.callers?.length > 2 ? "s" : "";
  const more = t.callers?.length > 1 ? ` (+${t.callers.length - 1} more caller${callerPlural})` : "";
  if (t.rootTrigger) return `${triggerText(t.rootTrigger)} → ${esc(t.root)}${via} (internal call)${more}`;
  if (t.lifecycle) return `${esc(t.lifecycle)} (platform lifecycle) → internal call${more}`;
  return `internal call from ${esc(t.from)}${via}${more}`;
}

// change fires it; a control trigger names the element and the bound property.
function triggerText(t) {
  // A trigger the step-5.1 behaviour analysis established, not the AST. Marked as such: the engine traced nothing
  // here, so a reader must know the answer is a described one (and which run described it).
  if (t.kind === "reported") {
    const from = t.from ? ` (from ${esc(t.from)})` : "";
    return `${esc(t.reportedKind || "resolved")}${from} — reported`;
  }
  // Recovered from the inverse call graph: this method is invoked from another method's BODY. Deliberately NOT
  // dressed up as a declarative trigger — the reader has to see the difference, because the Freedom target follows
  // from what STARTS the chain, not from the call itself. Three grades of answer, most specific first: the chain
  // reaches a declaration (name it), it reaches a platform lifecycle method, or only the immediate caller is known.
  if (t.kind === "internal") return internalTriggerText(t);
  if (t.kind !== "attribute-dependency") return `${esc(t.element)}.${esc(t.property)}`;
  const cols = t.columns?.length ? ` (${t.columns.map(esc).join(", ")})` : "";
  return `${esc(t.attribute)} changes${cols}`;
}

// The ⚠ Confirm rows a behaviour-analysis run (SKILL.md step 5.1) must describe, alongside the methods. That step
// names four unanswerable row types and only two of them are method-shaped: a `message`'s counterpart lives in
// ANOTHER schema by definition, a `mixin`'s members are defined outside this page body entirely. A handoff that
// carried only the method rows would leave these silently out of scope — which is how a prompt ends up naming a row
// type from prose instead of from the engine's own output. `attribute-*` joins them for the same reason: the
// declaration is here, the behaviour it drives is not. Lives here (not in migrate.mjs) because both the renderer and
// the handoff digest key off it, and migrate.mjs already imports this module.
// DERIVED, not re-spelled: every kind the ⚠ Other declared logic worklist renders must also be requested in the
// step-5.1 handoff digest. Hand-keeping a second identical list means a kind added to `MEMBER_KIND_NOTE` reaches the
// table and prints a `⚠ not described` cell that no run can ever fill, because the digest never asked for it.
export const HANDOFF_MEMBER_KINDS = MEMBER_WORKLIST_KINDS;


// The behaviour card + acceptance criteria that DESCRIBE this row, once a step-5.1 run has indexed it. This is what
// makes *ported* checkable against a described behaviour instead of against the method's name (Contract rule 7);
// with no card it stays a ⚠ so the blank cannot read as "nothing to describe".
// When the analysis recorded two cards both print — the owning scope's (how this surface uses it) and the body's
// own (what it does): the criteria that gate a behaviour usually live in the body card.
function describedInText(h) {
  const d = h.describedIn;
  // bare acceptance criteria are NOT a description. An ac-only entry that reached `cite(null,
  // ac)` would render `? AC-1`, a citation naming no card the operator can open, while the ⚠ that exists for that
  // row went quiet. `describedInOf` (migrate.mjs) does not produce one; this leg refuses it too, so a plan
  // rendered from an older `behaviour-index.json` reads honestly rather than citing a question mark.
  // No card to cite. A row is "described in plain language" iff BOTH prose cells are filled — the SAME `&&` rule
  // `hasPlainLanguage` uses for the "could not describe N of M" banner, so the Described-in column, the banner count
  // and the per-cell `⚠ not described` all agree on one row. Both filled → say so instead
  // of the self-contradicting `⚠ not described` beside two filled cells; one or none → ⚠.
  if (!d || (!d.card && !d.bodyCard)) return (d?.whatItDoes && d?.useCase) ? "plain-language only" : "⚠ not described";
  const cite = (card, ac) => {
    const acText = (ac || []).length ? ` ${ac.map(esc).join(", ")}` : "";
    return esc(card || "?") + acText;
  };
  const parts = [];
  if (d.card) parts.push(cite(d.card, d.ac));
  if (d.bodyCard) parts.push(`body ${cite(d.bodyCard, d.bodyAc)}`);
  return parts.join(" · ");
}

const attrDependencyItemFromTrigger = (t) =>
  t?.kind === "attribute-dependency"
    ? `${t.attribute} ← ${(t.columns || []).join(", ") || "?"}`
    : null;

function coveredAttributeDependencyItems(stubs) {
  const covered = new Set();
  const visit = (t) => {
    const item = attrDependencyItemFromTrigger(t);
    if (item) covered.add(item);
    if (t?.rootTrigger) visit(t.rootTrigger);
  };
  for (const h of stubs || []) for (const t of h.triggers || []) visit(t);
  return covered;
}

function imperativeMemberRows(cs) {
  const order = new Map(IMPERATIVE_MEMBER_KINDS.map((k, i) => [k, i]));
  const orphanOrder = IMPERATIVE_MEMBER_KINDS.length;
  const coveredDependencies = coveredAttributeDependencyItems(cs.handlerStubs || []);
  const rows = (cs.needsDecision || []).filter((n) =>
    order.has(n.kind) || (n.kind === "attribute-dependency" && !coveredDependencies.has(n.item)));
  return { order: new Map([...order, ["attribute-dependency", orphanOrder]]), rows };
}

// Where the method's body lives. An externally-assigned method has none HERE — naming the module beats leaving a
// blank the reader mistakes for "nothing to port".
function sourceText(h) {
  if (h.externalRef) return `⚠ from ${esc(h.externalRef)}`;
  return h.lines ? `L${h.lines.start}-${h.lines.end}` : DASH;
}

function targetText(h) {
  if (h.externalRef) return "read that module, then port its behaviour";
  if (h.trivial) return "confirm template provides it";
  return freedomTargetFor(h.category);
}

// Fold a helper under the row that calls it. A method the inverse call graph traced to ONE caller present in this
// same table is part of that caller's implementation, not a handler of its own — so it is ordered directly beneath it
// and marked `↳`, and its Freedom target becomes "port with <caller>" instead of a generic handler suggestion that
// would invite building a second Freedom artifact for half a behaviour.
//
// Nothing is HIDDEN. Collapsing a helper into its caller's cell is how imperative rows got lost before (a method
// reached the plan only as prose beneath another and was never marked), and Contract rule 7 requires every row to
// carry its own ported / dropped / blocked mark. The fold is therefore ordering + a marker, never a deletion.
//
// Two deliberate non-folds:
//   · MORE THAN ONE caller — it cannot travel with "its" caller, and it is usually the row that becomes a shared
//     converter, so it stays a unit of its own;
//   · a caller that is NOT in this table (a standard lifecycle method, filtered out of the worklist) — there is no
//     parent row to fold under, and the trigger cell already names the hook.
// The child→parent links `foldByCaller` walks: a stub folds under the single body caller that is itself a row.
// Own fn so `foldByCaller` stays under Sonar's cognitive-complexity budget.
function foldParents(stubs, byName) {
  const parentOf = new Map();
  for (const h of stubs) {
    const t = (h.triggers || [])[0];
    if (t?.kind !== "internal" || t.callers?.length > 1) continue;
    if (!t.from || t.from === h.sourceMethod || !byName.has(t.from)) continue;
    parentOf.set(h.sourceMethod, t.from);
  }
  // Break any parent chain that loops back on itself: mutual recursion would otherwise make both rows children and
  // neither would ever be emitted by the walk below.
  for (const name of parentOf.keys()) {
    const seen = new Set([name]);
    for (let p = parentOf.get(name); p; p = parentOf.get(p)) {
      if (seen.has(p)) { parentOf.delete(name); break; }
      seen.add(p);
    }
  }
  return parentOf;
}

function foldByCaller(stubs) {
  const byName = new Map(stubs.map((h) => [h.sourceMethod, h]));
  const parentOf = foldParents(stubs, byName);
  const childrenOf = new Map();
  for (const [child, parent] of parentOf) {
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push(child);
  }
  const ordered = [], emitted = new Set();
  const walk = (h, depth) => {
    if (emitted.has(h.sourceMethod)) return;
    emitted.add(h.sourceMethod);
    ordered.push({ stub: h, depth, parent: parentOf.get(h.sourceMethod) || null });
    for (const c of childrenOf.get(h.sourceMethod) || []) walk(byName.get(c), depth + 1);
  };
  for (const h of stubs) if (!parentOf.has(h.sourceMethod)) walk(h, 0);
  for (const h of stubs) walk(h, 0); // safety net: a row no walk reached is still emitted, never dropped
  return { ordered, folded: parentOf.size };
}

// the two plain-language columns the human plan shows for a logic row, in place of the mechanical
// Trigger / Body does / Reads → writes: WHAT the item does and a step-by-step USE CASE. Both are authored on the
// behaviour card by the step-5.1 analysis and carried per row in the behaviour index (`whatItDoes` from the card's
// "What it is"; `useCase` a non-technical walkthrough the analyst writes). No card yet → the same `⚠ not described`
// marker the `Described in` column uses, so a blank can never read as "nothing to do". `esc` (via `strip`) folds any
// newline the walkthrough contains into a space, so a multi-step narrative stays in one cell.
const describedField = (x, key) => {
  const t = x.describedIn?.[key];
  return typeof t === "string" && t.trim() ? esc(t) : "⚠ not described";
};
const whatItDoesText = (x) => describedField(x, "whatItDoes");
const useCaseText = (x) => describedField(x, "useCase");
// A row is "described" for the warning banner iff BOTH plain-language cells
// carry prose, because both render `⚠ not described` INDEPENDENTLY: a row with one filled and one empty still shows a
// `⚠ not described` cell, so it must count as undescribed or the banner and the cells disagree. `&&`, not `||`.
const hasPlainLanguage = (x) => {
  const t = (v) => typeof v === "string" && v.trim();
  return !!(t(x.describedIn?.whatItDoes) && t(x.describedIn?.useCase));
};

// the columns are plain-language for the human approver: What the item does + Use case (from the
// behaviour card) replace the mechanical Trigger / Body does / Reads → writes.
const IMPERATIVE_LOGIC_TABLE_HEADER = [
  "| Method | Source | What the item does | Use case | Freedom target | Described in |",
  "| --- | --- | --- | --- | --- | --- |",
];

// The ⚠ Other declared logic worklist. Mirrors ⚠ Custom methods: a table of port units, with each row's unresolved
// aspect stated IN ITS OWN CELL rather than escalated to ⚠ Confirm — a bullet list can only say "this row is open",
// it cannot say "we know what it is, we do not know whether the template already provides it".
function renderImperativeMembers(cs, opts = {}) {
  const { order, rows: rawRows } = imperativeMemberRows(cs);
  const rows = rawRows
    .sort((a, b) => order.get(a.kind) - order.get(b.kind) || String(a.item).localeCompare(String(b.item)));
  if (!rows.length) return [];
  const described = rows.filter(hasPlainLanguage).length;
  const undescribed = rows.length - described;
  // warn ONLY when the analysis could not explain some members (non-blocking, parallel follow-up; each
  // marked `⚠ not described` below), and drop the worklist-mechanics preamble. The per-kind note below stays — it
  // says what each member KIND is, which is not worklist mechanics.
  const L = [`#### ⚠ Other declared logic — account for EVERY row (${rows.length})`, ""];
  if (undescribed > 0)
    L.push(`> ⚠ The behaviour analysis could not identify and describe the logic of ${undescribed} of ${rows.length} member(s) — not a blocker for approval; hand them to separate, parallel follow-up (each is marked \`⚠ not described\` below).`, "");
  // One explanation per kind PRESENT, above the table — a per-row reason repeats the same paragraph on every row.
  for (const k of order.keys()) if (rows.some((r) => r.kind === k)) L.push("> " + (MEMBER_KIND_NOTE[k] || ATTRIBUTE_DEPENDENCY_NOTE));
  // same plain-language columns as ⚠ Custom methods (What the item does + Use case, from the behaviour
  // card). The mechanical `Detail` column is dropped: the human columns + the per-kind note carry the meaning.
  L.push("", "| Member | Kind | What the item does | Use case | Described in |", "| --- | --- | --- | --- | --- |");
  for (const d of rows)
    L.push(`| ${esc(d.item)} | ${esc(d.kind)} | ${whatItDoesText(d)} | ${useCaseText(d)} | ${[describedInText(d), lineStatus(pageKeyOf(opts), { deliverableId: memberId(d) }, opts)].filter(Boolean).join(" · ")} |`);
  L.push("");
  return L;
}

function renderImperativeLogic(cs, opts = {}) {
  const stubs = cs.handlerStubs || [];
  if (!stubs.length) return [];
  // a row is "described" iff BOTH plain-language cells carry prose (see hasPlainLanguage). The
  // agent-facing worklist statistics (unresolved / traced-only / helpers folded → port units) are dropped from the
  // human plan; the `↳` fold still shows per-row in the table, and the trigger DATA the mapper traced still rides
  // `--units` for the builder.
  const described = stubs.filter(hasPlainLanguage).length;
  const undescribed = stubs.length - described;
  const { ordered } = foldByCaller(stubs);
  // the plan opens with a WARNING only when the analysis could not explain some rows (separate, parallel
  // follow-up — NOT a blocker); each such row is marked `⚠ not described` in the table.
  const L = [`#### ⚠ Custom methods — account for EVERY row (${stubs.length})`, ""];
  if (undescribed > 0)
    L.push(`> ⚠ The behaviour analysis could not identify and describe the logic of ${undescribed} of ${stubs.length} method(s) — not a blocker for approval; hand them to separate, parallel follow-up (each is marked \`⚠ not described\` below).`, "");
  L.push(...IMPERATIVE_LOGIC_TABLE_HEADER);
  for (const { stub: h, depth, parent } of ordered) {
    // The marker carries the nesting; the name stays intact so a search for the method still finds its row.
    const name = parent ? `${"↳".repeat(Math.min(depth, 3))} ${esc(h.sourceMethod)}` : esc(h.sourceMethod);
    const unmarked = parent ? `port with \`${esc(parent)}\`` : targetText(h);
    const target = lineStatus(pageKeyOf(opts), { deliverableId: methodId(h.sourceMethod), dormant: !!h.dormant }, opts) || (h.listMapped ? LIST_MAPPED_TARGET : unmarked);
    const cells = [name, sourceText(h), whatItDoesText(h), useCaseText(h), target, describedInText(h)];
    L.push(`| ${cells.join(" | ")} |`);
  }
  L.push("");
  return L;
}

// The Freedom construct a method's (evidence-backed) category maps onto. A category the table does not know
// falls back to the generic handler wording rather than asserting a target the engine cannot justify.
const FREEDOM_TARGET = {
  validator: "validator (or backend validation if it must block persistence)",
  "query/filter": "handler issuing the data query / a data-source filter",
  "service-call": "handler calling the service",
  "process-launch": "`crt.RunBusinessProcessRequest` from a handler",
  "message-publish": "handler-mediated request (replaces the sandbox publish)",
  "message-subscribe": "handler on the corresponding request (replaces the sandbox subscribe)",
  dialog: "handler showing the dialog",
  lookup: "lookup handler / business rule filter",
  save: "`crt.SaveRecordRequest` handler",
  "feature-gate": "feature check in a handler — confirm the feature exists on the target stand",
  "mixin-call": "port the mixin's contribution, then call it from a handler",
  "set-values": "handler setting the view-model attribute(s)",
  "filter-build": "data-source filter (built in a handler when it is dynamic)",
  "sys-setting": "read the system setting on the Freedom side — do not inline its current value",
  refresh: "`crt.LoadDataRequest` from a handler; `refreshDataConfig` keeps the open record; no reload of a list after `sdk.Model` writes of its rows",
  passthrough: "confirm template provides it",
};
// Every key above is a category `categorize` can actually return, i.e. one backed by body evidence. Do NOT add an
// entry for a category only a method's NAME could produce — the map would then need a name-based producer, which is
// the guessing this table exists without.
const freedomTargetFor = (cat) => FREEDOM_TARGET[cat] || "request handler / converter / virtual attribute";

// The member ledger — the completeness proof, per `03-member-ledger.md`: every member of every layer is
// attributed, or it is a gap. Rendered as counts per kind plus the full list of anything still unaccounted,
// because a ledger the reader cannot check is not a proof.
const LEDGER_PREAMBLE = [
  "> Every member of every merged schema layer, and what happened to it. **mapped** = the ChangeSet carries a",
  "> Freedom artifact · **decision** = it is on a ⚠ worklist above · **resolved** = you recorded a disposition in",
  "> `manifest.memberDispositions` · **context** = inherited base-template content, excluded by design ·",
  "> **decoration** = pure UI furniture (a menu separator — and only that) — identified by its classic kind, and",
  "> carrying no migration answer to give. A tooltip, a control's own label and the grid-settings editor were",
  "> provisionally counted here and are NOT decoration: each carries author-written text or its own child items,",
  "> so each gets a normal ⚠ row instead of being auto-accounted ·",
  "> **unaccounted** = a gap, and the coverage gate blocks on it.", "",
  "| Member kind | Mapped | Decision | Resolved | Context | Decoration | Unaccounted |",
  "| --- | --- | --- | --- | --- | --- | --- |",
];
// Column order = the header above, and nothing else — this list is a RENDERING order, not a rank. It deliberately
// does NOT mirror `disposition()` (migrate.mjs), which returns `chrome` ahead of `context`: the table reads better
// with the two auto-accounted columns in template-then-decoration order, and the header is the only contract a
// reader can check. Claiming the two orders coincide would be a claim a reader can falsify in thirty seconds.
const LEDGER_DISPOSITIONS = ["mapped", "decision", "resolved", "context", "chrome", "unaccounted"];
// explicit locale-aware comparator (Array#sort's default coerces to string and orders by code unit) — the same
// determinism discipline engine.mjs applies to its own diagnostic lists, and a golden test asserts byte-identical
// output across two runs of the same manifest.
const alphabetical = (a, b) => String(a).localeCompare(String(b));

// disposition counts per member kind, as `{ <kind>: { mapped, decision, … } }`
function ledgerCounts(rows) {
  const byKind = {};
  for (const r of rows) {
    byKind[r.kind] = byKind[r.kind] || Object.fromEntries(LEDGER_DISPOSITIONS.map((d) => [d, 0]));
    byKind[r.kind][r.disposition] = (byKind[r.kind][r.disposition] || 0) + 1;
  }
  return byKind;
}

function renderMemberLedger(coverage) {
  if (!coverage || !Array.isArray(coverage.rows)) return [];
  const byKind = ledgerCounts(coverage.rows);
  const L = [`#### Member ledger (${coverage.total} members)`, "", ...LEDGER_PREAMBLE];
  // alphabetical, not Array#sort's default: an explicit comparator keeps the rendered order deterministic —
  // deterministic and locale-aware, and a golden test asserts byte-identical output across runs.
  for (const kind of Object.keys(byKind).sort(alphabetical)) {
    const c = byKind[kind];
    L.push(`| ${esc(kind)} | ${LEDGER_DISPOSITIONS.map((d) => c[d] || 0).join(" | ")} |`);
  }
  // counted zeros: a kind with no members is RECORDED as verified-empty, never omitted — otherwise "the plan
  // says nothing about messages" is indistinguishable from "nobody looked at messages".
  if ((coverage.zeros || []).length)
    L.push("", `**Verified empty** (no members of this kind in the merged chain): ${coverage.zeros.map(esc).join(", ")}.`);
  if (!coverage.complete) {
    L.push("", `> ⛔ **${coverage.issues.length} member(s) UNACCOUNTED — this plan is NOT approvable.**`);
    for (const it of coverage.issues) L.push(`> - ${esc(it)}`);
  }
  L.push("");
  return L;
}

// renderPlan — the WHOLE plan skeleton the agent presents at the gate: an Overview/What-it-does/Pages
// header with `<FILL: …>` placeholders for the few AGENT decisions (scope, environment, package, approach,
// business sentence, template choices) + the GENERATED design spec. Child edit pages are folded into the
// Pages table as `Rebuild (child)` rows (recursive sub-migrations), not a separate section.
// The agent fills the placeholders and pastes VERBATIM — it cannot drop or restructure the generated
// sections (which is what happened when it hand-authored the plan). Corrections go in an Adjustments note.
// The top-of-plan ⛔ banners (correctness gate, structure completeness, planMeta / on-stand-signals gaps). Own fn
// so renderPlan stays under Sonar CC 15. Returns the lines to push.
// The `behaviourIndex` banners (unmatched ⚠ · wiringOnly ⛔ · wiringOnlyUnresolved ⚠). Own fn for the same reason
// `renderPlanBanners` itself is one — Sonar CC 15. Returns the lines to push — empty when the index reports nothing.
function renderBehaviourIndexBanners(result) {
  const P = [];
  // A step-5.1 answer whose method matches NO worklist row. Advisory, not a block — but never silent: it means the
  // report and this manifest describe different surfaces (a renamed method, a stale report, a wrong scope), and a
  // dropped key would let the plan look fully described while a row it named was never covered.
  const rt = result.behaviourIndex || { unmatched: [] };
  // One banner per non-empty key list: `#` in the lead is the count, then the keys, then the fix.
  const keyBanner = (keys, lead, tail) => {
    if (keys?.length) P.push(`> ${lead.replace("#", keys.length)} ${keys.map((k) => "`" + esc(k) + "`").join(", ")}${tail}`, "");
  };
  keyBanner(rt.unmatched, "⚠ **# `manifest.behaviourIndex` key(s) matched no imperative row:**",
    ". The behaviour report and this manifest disagree about the surface — check for a renamed method, a stale report, or a report run against a different scope.");
  // A row whose body PROVABLY lives in another schema (a `mixin:` member, a resolved `externalRef` method) described
  // by a wiring card alone. A PLAN GAP (`planGaps`): the criteria that gate the behaviour live in the
  // body's own card, and a plan that never names that card reads as fully described while the guards are missing.
  keyBanner(rt.wiringOnly, "⛔ **# `manifest.behaviourIndex` key(s) name only a wiring card for a row whose body lives in another schema — this plan is NOT approvable:**",
    ". Add the body's own card as `bodyCard`/`bodyAc` — the behaviour report's attribution table names it (`body <scope>/Cnn`, usually a shared-core card).");
  // The same shape on an `externalRef` that names no define() dependency: no module to read a body from, so it is not
  // a gap anyone can close by adding a card — advisory, and it says why.
  keyBanner(rt.wiringOnlyUnresolved, "⚠ **# method(s) assigned from something other than a define() dependency name only a wiring card:**",
    ". The reference names no module the engine can read a body from (an expression it cannot name, `this.…`, a platform member such as `Terrasoft.emptyFn`, a local or a global), so this does not block. Read the assignment in the Classic schema and, when it names a module, add that body's card as `bodyCard`/`bodyAc`.");
  return P;
}
// FIDELITY warnings — the half of `eff.warnings` that says "the mapping is RIGHT, an effect of the op
// is not represented in the item model". They do not block the gate, so they must be RENDERED: a demotion with
// no advisory is a warning deleted, not a warning downgraded. Same standing and same voice as the `possiblyPartial`
// seed advisory below. An `accepted` one (a recorded `manifest.warningDispositions` answer) is listed as CLOSED
// rather than dropped — a cleared warning stays auditable, exactly like a `memberDispositions` row.
function renderFidelityWarnings(result) {
  const warnings = result.effective?.warnings || [];
  const all = warnings.filter((w) => w.severity === "fidelity");
  // A REFUSED disposition sits on a CORRECTNESS warning by definition (that is why it was refused), so it is read
  // off the whole array — filtering it out of the fidelity subset would make it unrenderable anywhere.
  const refused = warnings.filter((w) => w.dispositionRefused);
  if (!all.length && !refused.length) return [];
  const P = [];
  const open = all.filter((w) => !w.accepted);
  if (open.length) {
    P.push(`> ⚠ **${open.length} fidelity note(s) — the mapping is correct; an effect of the op is NOT represented.** Read each and decide whether the build must reproduce that effect by hand. This does NOT block the gate. To close one, record \`manifest.warningDispositions["<op>:<name>:<schema>"] = { "resolved": true, "disposition": "accepted"|"reproduced-manually"|"n/a", "note": "<why>" }\`:`);
    for (const w of open) P.push(`> - \`${esc(w.op)}\` **${esc(w.name)}** @\`${esc(w.schema)}\` — ${esc(w.hint || w.message || "(no hint)")}`);
    P.push("");
  }
  // A `fromTemplate` note was closed by the ENGINE (the base template's own no-op remove), not by an
  // operator's `warningDispositions` answer: rendering it as "CLOSED by a recorded disposition" names a record that
  // does not exist. Listed on its own line, in the same auditable form.
  const closedList = (list) => list.map((w) => {
    const note = w.note ? ` (${esc(w.note)})` : "";
    return `\`${esc(w.op)}:${esc(w.name)}\` → **${esc(w.disposition)}**${note}`;
  }).join(" · ");
  const closedByEngine = all.filter((w) => w.accepted && w.fromTemplate);
  if (closedByEngine.length) {
    P.push(`> ℹ ${closedByEngine.length} fidelity note(s) CLOSED by the engine — the base template's own no-op, not a client decision: ${closedList(closedByEngine)}`, "");
  }
  const closed = all.filter((w) => w.accepted && !w.fromTemplate);
  if (closed.length) {
    P.push(`> ℹ ${closed.length} fidelity note(s) CLOSED by a recorded disposition: ${closedList(closed)}`, "");
  }
  if (refused.length) {
    const refusedList = refused.map((w) => `\`${esc(w.op)}:${esc(w.name)}\``).join(", ");
    P.push(`> ⛔ ${refused.length} disposition(s) were REFUSED — ${refusedList}: ${esc(refused[0].dispositionRefused)}`, "");
  }
  return P;
}

// The three hard-stop banners: the gate, a structure with inputs missing, a schema member nothing accounts for.
function hardStopBanners(result) {
  const P = [];
  const gate = result.gate || { blocked: false, reasons: [] };
  if (gate.blocked) {
    P.push("> ⛔ **Correctness check: blocked** (`gate.blocked: true`, buildable: no, approvable: no). Unresolved correctness signals; resolve each cause below, then re-run `migrate.mjs --plan`:");
    for (const r of gate.reasons) P.push(`> - ${esc(r)}`);
    P.push("");
  }
  const structure = result.structure || { complete: true, issues: [] };
  if (!structure.complete) {
    P.push("> ⛔ **STRUCTURE INCOMPLETE — this plan is NOT ready.** The engine detected required inputs you have not supplied (detail schemas / embedded-profile schemas / child-page mappings). Fetch them, add to the manifest, and re-run `migrate.mjs --plan`:");
    for (const it of structure.issues) P.push(`> - ${esc(it)}`);
    P.push("");
  }
  // COVERAGE banner — a schema member with no Freedom artifact and no decision. Same standing as the two above:
  // a plan that leaves a member unaccounted asserts a completeness it does not have.
  const coverage = result.coverage || { complete: true, issues: [] };
  if (!coverage.complete) {
    P.push(`> ⛔ **COVERAGE INCOMPLETE — this plan is NOT ready.** ${coverage.issues.length} schema member(s) are unaccounted: the engine produced no Freedom artifact and no decision for them. Map each, or record its disposition in \`manifest.memberDispositions\`, and re-run \`migrate.mjs --plan\`:`);
    for (const it of coverage.issues) P.push(`> - ${esc(it)}`);
    P.push("");
  }
  return P;
}

function renderPlanBanners(result, opts) {
  const P = hardStopBanners(result);
  P.push(...renderBehaviourIndexBanners(result));
  if ((result.statusIssues || []).length) P.push(`> ⛔ **PLAN INCOMPLETE — ${result.statusIssues.length} \`manifest.deliverableStatus\` entr(y/ies) cannot be applied:**`,
    ...result.statusIssues.map((x) => `> - ${esc(statusIssueText(x))}`), "");
  if ((result.noDeliverableIssues || []).length) P.push(`> ⛔ **PLAN INCOMPLETE — ${result.noDeliverableIssues.length} \`manifest.decisionsWithoutDeliverable\` item(s) cannot be applied:**`,
    ...result.noDeliverableIssues.map((x) => `> - ${esc(noDeliverableIssueText(x))}`), "");
  P.push(...unaccountedDecisionsBanner(result), ...provenanceBanner(result), ...planQuestionBanners(result));
  const planMetaMissing = opts.planMetaMissing || [];
  if (planMetaMissing.length) P.push(`> ⛔ **PLAN INCOMPLETE — required plan values are unfilled:** ${planMetaMissing.map((k) => "`" + k + "`").join(", ")}. Add them to \`manifest.planMeta\` and re-run \`migrate.mjs --plan\` (each shows as a \`<FILL: …>\` below until supplied).`, "");
  const placementBlockers = opts.placementBlockers || [];
  // The keys come from the engine's gate (requiredPlacementKeys in migrate.mjs), never a second list kept here.
  const placementKeys = opts.placementKeys || [];
  if (placementBlockers.length) P.push(`> ⛔ **PLAN INCOMPLETE — placement not settled:** the target app cannot be shown to host this section yet. ${placementBlockers.map((b) => "\n> - " + b).join("")}\n>\n> Record the answers in \`manifest.placement\` (${placementKeys.map((k) => "`" + k + "`").join(" · ")}), then re-run \`migrate.mjs --plan\`. Collect them read-only: package editability from \`list-packages\` + \`SysPackage.InstallType\` + per-layer \`isClientEditable\`; the app from \`get-app-info\` / \`find-app\`; the current package from \`odata-read SysPackageInInstalledApp\` (\`Current\` = true) or \`get-app-info\` \`package-role\` = \`current\`; the primary package from \`get-app-info\` (an app that errors with *"Primary package not found in response."* HAS none — that is a resolved \`null\`, not a failed check); composition from \`odata-read SysPackageInInstalledApp\` filtered by \`SysPackage/Id\`. **Creatio puts a new section into the app's current package** — its editable \`Current\` package, else its editable primary package — so \`existing-app\` is legal only when that package IS the target package; \`create-app-section\` with \`package-name\` refuses otherwise. \`existing-section\` registers nothing: it needs the existing section's \`listPage\` / \`formPage\` names on \`sectionHost\` and \`planMeta.freedomExists: true\`.`, "");
  const ignoredThresholds = opts.ignoredQualityThresholds || [];
  if (ignoredThresholds.length) P.push(`> ℹ **\`manifest.qualityThresholds\` is ignored** (${ignoredThresholds.map((k) => "`" + esc(k) + "`").join(", ")}): clio's page lint sets the limits a page's code is held to. Remove the block from the manifest.`, "");
  P.push(...conventionsBanner(opts.conventionsBlockers || []), ...processStepsBanner(result.processPageBlockers || []),
    ...processCompletionBanner(result.processCompletionBlockers || []), ...processListsBanner(result.processListBlockers || []), ...openEditPageBanner(result.openEditPageBlockers || []),
    ...launchedProcessesBanner(result.launchedProcessesBlockers || []));
  const signalsMissing = opts.signalsMissing || [];
  if (signalsMissing.length) P.push(`> ⛔ **PLAN INCOMPLETE — on-stand signals not resolved:** ${signalsMissing.map((k) => "`" + k + "`").join(", ")}. Run the checks and add answers to \`manifest.signals\` (each \`{ "resolved": true, "present": <bool>, … }\`), then re-run \`migrate.mjs --plan\`. **FIRST resolve the section's \`SysModule.Id\`** (the prerequisite for processes+printables — without it those checks CANNOT run, and a failed check is NOT a "none" answer): \`odata-read SysModule\` \`filters {any:[{field:"Code",op:"contains",value:"<Name>"},{field:"Caption",op:"contains",value:"<Name>"}]}\`, select \`["Id","Caption","Code"]\` — match your section (do NOT filter \`SectionSchemaUId eq <guid>\`: a UId column, it FAILS with Edm.Guid-vs-String; the module \`Code\` is usually the base entity name, e.g. section \`Applicant1Section\` → module Code \`Applicant\`). Then: **dcm** = \`SysSchema ManagerName='DcmSchemaManager'\` for the entity/family; **processes** = \`odata-read ProcessInModules\` with **\`filters\`** (NOT \`filter\`) \`{all:[{field:"SysModule/Id",op:"eq",value:<sysModuleId>}]}\` (a lookup → filter via the \`SysModule/Id\` nav, never a \`SysModuleId\` field), select \`["SysSchemaUId","Position"]\` — then resolve each \`SysSchemaUId\` to the process name via \`odata-read VwSysProcess\` \`filters {all:[{field:"Id",op:"eq",value:<SysSchemaUId>}]}\`, select \`["Caption","Name"]\` (a process's \`Id\` == its \`UId\`, so filter by **\`Id\`** — \`UId eq <guid>\` FAILS with an Edm.Guid-vs-String error, and \`Id\` is the field the helper auto-unquotes; NO \`IsMaxVersion\` filter — \`Id\` is unique and returns the one row; ProcessInModules itself has NO name/Caption column); **printables** = \`SysModuleReport\` by \`SysModule\` (\`ShowInSection\`/\`ShowInCard\`); **dashboards** = \`execute-esq\` (NOT \`odata-read\` — it drops the plain-Guid \`SysModule.SectionSchemaUId\`) on \`SysDashboard\` filtered \`Section\` = the section's \`SysModule.Id\`, select \`["Id","Caption"]\`, then read which package SHIPS each dashboard from the \`SysDashboard\` data bindings and record it as \`items:[{ id, caption, sourcePackage? }]\` (omitted = stand data only). That is the read; \`saveInPackage\` (defaulting from it) and \`skip\` (absent unless recorded) are the user's decisions — the full two-step chain is in the skill's \`signals\` step. **deduplication** = the on-save duplicate check, which needs TWO answers because they fail differently. (a) \`present\` — does THIS entity have an active use-on-save rule: \`odata-read DuplicatesRule\` (a \`BaseLookup\` in \`CrtDeduplication\`), select \`["Name","IsActive","UseAtSave","ProcedureName"]\`, keep the rows whose \`Object\` is this entity with \`IsActive\` AND \`UseAtSave\` both true, and list their names in \`names\`. (b) \`serviceConfigured\` — can the TARGET stand actually run the Freedom flow: \`get-sys-setting DeduplicationWebApiUrl\` must be non-empty AND features \`ESDeduplication\` + \`BulkESDeduplication\` must be on (read \`AdminUnitFeatureState\` with \`execute-esq\`, columns \`Feature.Code\` / \`FeatureState\` — **no state row means OFF**). Why both are required: no rule ⇒ nothing to lose; a rule with NO service ⇒ the check silently stops at migration. Measured on a stand newer than 8.3.4 — Classic posted \`DeduplicationService/FindDuplicatesOnSave\` and showed its duplicates screen, while the Freedom form page issued only \`InsertQuery\` and saved the duplicate without a word. "Checked, none found" is \`present:false\` — a valid resolved answer, NOT a skip.`, "");
  // ADVISORY (not a hard block): a seed with 5..149 methods is likely a TRUNCATED base-template fetch (a
  // real chain has 150+). Surface it so a partial fetch isn't silently folded onto — the agent confirms the full chain.
  P.push(...renderFidelityWarnings(result));
  const sq = result.effective?.seedQuality || result.seedQuality;
  if (sq?.possiblyPartial) P.push(`> ⚠ **Seed may be a PARTIAL fetch — confirm before relying on the base layout.** The parent-template \`seed\` defines only ${sq.seedMethods} method(s); a FULL base-template chain has 150+ (mini 152, record ≈347, section 428). Re-check that \`get-classic-page-sources\` captured the WHOLE parent-template chain (not a truncated grab) — building on a partial base silently produces a hollow fold. (Advisory only: it does not block the gate.)`, "");
  return P;
}
// Child page mappings — one design spec per related-list child, recursively embedding grandchildren. Own fn for
// Sonar CC 15. Returns the lines to push (empty when there are no child pages).
// EVERY agent-suppliable answer to "what page opens behind this related list?", written ONCE and shared by the
// three surfaces that state it: the structure gate's blocking message (migrate.mjs imports this), the unresolved
// `<FILL>` note and the read-only note. An answer missing from any one of them is an answer nobody records there.
// Lives here, not in migrate.mjs, because designspec cannot import from its importer. (`cyclic` is engine-detected.)
// The reconcile procedure's path, stated once: four rendered sentences point at it (main page + three reuse
// sites) and they differ too much to share a sentence, but a rename must not have to find them all.
export const RECONCILE_REFERENCE = "./references/existing-freedom-reconcile.md";

// The status a boundary row carries in `--checklist` and `--verify`. One constant, because the two renderers must
// print the SAME words: a row that reads N/A in one artifact and `☐` in the other is a row someone goes and works.
export const BOUNDARY_NA_REASON = "cross-section boundary (approved)";
// One boundary child, as it appears in that row: entity, the detail it opens from, and the Classic page when a name
// was recorded. Own fn for Sonar CC 15.
function boundaryRowItem(c) {
  const pg = boundaryClassicPage(c);
  return "`" + esc(c.entity) + '` (detail "' + esc(c.via) + '"' + (pg ? ", opens `" + esc(pg) + "`" : "") + ")";
}
// One boundary child as a sentence of the plan's `### Won't do` list.
function boundaryWontDoItem(c) {
  return "`" + esc(c.entity) + "` card stays Classic — it belongs to " + boundarySectionPhrase(c) + ', and the related list "' + esc(c.via) + '" keeps opening it';
}
function boundaryRowLabel(boundaries) {
  return `Cross-section boundaries (${boundaries.length}) — ${boundaries.map(boundaryRowItem).join(" · ")}. Each of these children belongs to another section: its Classic card stays Classic and the related list keeps opening it. **Nothing to build and nothing to verify here** — recorded so the boundary is visible, not so it is worked.`;
}

// THE SECTION BOUNDARY: the FOURTH child resolution. Migrating "this section" means this section's own
// pages; a related list whose child entity OWNS ANOTHER SECTION is that other section's work. On Freedom that list
// keeps opening the child's CLASSIC page and the platform handles it, so this is a deliberate, supported end state —
// not a gap, and not the self-declared skip Contract rule 4 forbids (the USER draws that line, the agent records it).
// Recorded on the detail's `detailSchemas` entry as `"opensClassicPage": "<ClassicPage>"` (the page the list keeps
// opening) or `true` (the boundary is declared; the page name is whatever `editPage` read). Returns the recorded
// value — a trimmed page name, `true`, or `null` when this child is not a boundary.
// Defensive about shape on purpose: `childPages` records are built by hand too (goldens, direct API callers).
export function boundaryChild(c) {
  const v = c?.opensClassicPage;
  if (typeof v === "string" && v.trim()) return v.trim();
  return v === true ? true : null;
}
// The Classic page a boundary child keeps opening, or `null` when nobody recorded a name. NEVER derived from the
// entity: `<Entity>Page` is a guess, and the rule `reuseClassicChildSentence` already states applies here too — a
// name nobody read is not a name, least of all inside a claim about it. A recorded `opensClassicPage` string wins;
// otherwise the detail body's own `getEditPageName` read (`editPage`).
export function boundaryClassicPage(c) {
  const v = boundaryChild(c);
  if (typeof v === "string") return v;
  return (typeof c?.editPage === "string" && c.editPage) ? c.editPage : null;
}
// How the plan names the section a boundary child belongs to. `ownSection` on the detail entry is OPTIONAL: when it
// is not recorded the sentence says "another section" rather than inventing a section name.
export function boundarySectionPhrase(c) {
  const own = c?.ownSection;
  return (typeof own === "string" && own.trim()) ? "the `" + esc(own.trim()) + "` section" : "another section";
}

// `list-pages` ALONE cannot answer this for a TYPED entity. An entity whose records are typed
// registers a per-type edit card in `SysModuleEdit` instead of one `<Entity>Page`, so a search for a single `*Page`
// legitimately finds nothing while the entity has many. A real run recorded `editPage: false` for `InternalRequest`,
// which has ~18 typed edit pages, and the plan then asserted there was nothing to migrate; it was caught only by a
// hand-written Adjustments entry. So the answer list names the second call that settles it.
export const CHILD_PAGE_ANSWERS = 'a Classic `*Page` exists → add its schema to `manifest.childPageSchemas` '
  + '(rebuild it here); none exists → record `"editPage": false`, and check `list-entity-client-schemas` by that '
  + 'entity FIRST: a TYPED entity registers per-type edit cards instead of one `<Entity>Page`, so `list-pages` '
  + 'finding no `*Page` is not the same as the entity having no Classic card; the CHILD entity already ships a `kind: freedom` '
  + 'form page (`list-entity-client-schemas`) → record `"reuseFreedomPage": "<Freedom form page>"` (the related '
  + 'list opens THAT page and nothing is rebuilt here); the child entity OWNS ANOTHER SECTION and the user drew that '
  + 'boundary → record `"opensClassicPage": "<Classic page>"` (+ optional `"ownSection": "<Section>"`) — its Classic '
  + 'card stays Classic, this related list keeps opening it, nothing here is folded or built. '
  + '`"editable": false` records that the list is read-only, '
  + 'which is NOT an answer to whether a page exists — pair it with one of the four above. '
  + 'No self-declared "out of scope" — a SECTION BOUNDARY is the user\'s scope decision, not a skip you declare.';

// What a REUSE says about the Classic child page, by what the manifest actually recorded — THREE states, tested
// distinctly, because a truthiness test merges the last two and then asserts both that a page exists and that
// nothing was recorded. Never derive `<Entity>PageV2`: a name nobody read is not a name, least of all inside a
// claim about it. Own fn for Sonar CC 15.
function reuseClassicChildSentence(c) {
  if (typeof c.editPage === "string" && c.editPage) return `The Classic \`${esc(c.editPage)}\` is NOT migrated — it is superseded, not skipped.`;
  if (c.editPage === false) return "There is no Classic child page to supersede — `list-pages` by this entity found none (recorded in the manifest), so the list simply opens the Freedom form. (A TYPED entity registers per-type cards rather than one `*Page`, so confirm `list-entity-client-schemas` reports no `editPages` either before reading this as none.)";
  return "The Classic child page is NOT migrated — it is superseded, not skipped. Its schema name was not recorded in the manifest, so this plan does not name it.";
}

// The boundary child's own line in `### Child page mappings`. Own fn for Sonar CC 15:
// `renderChild` already carries a seven-arm chain, and this arm is the only one that is a SCOPE statement rather than
// a mapping. The human fact only: which Classic page this related list keeps opening, whose section owns it, and that
// migrating it is out of this plan's scope. The gate mechanics (no `--units`/`--verify`, never
// reads MISSING) are AGENT reassurance, and the reversal recipe (drop `opensClassicPage`, add `childPageSchemas`,
// re-run) is agent scope-change how-to — neither is something the approver acts on, so both are dropped; the Main-
// scope row states the same boundary in the table, and `decisions.md` records the scope call.
function boundaryChildLines(c) {
  const pg = boundaryClassicPage(c);
  const opens = pg ? "`" + esc(pg) + "`" : "the Classic page the detail already opens";
  return [
    `> **Reuse (Classic) — cross-section boundary (approved).** \`${esc(c.entity)}\` belongs to ${boundarySectionPhrase(c)}, so its Classic card stays Classic and this related list keeps opening it: ${opens}. Migrating it is that section's own job — not part of this plan.`,
  ];
}

// The lines for ONE child mapping (the arm-specific body under the child heading) plus whether this arm EMBEDS the
// child's own spec and so must recurse into grandchildren. Module-level so its arm chain doesn't count against
// renderChildMappings' cognitive complexity (Sonar S3776); the recursion + blank-line spacing stay in renderChild.
function childBodyLines(c, lvl) {
  const h = "#".repeat(Math.min(6, lvl));
  const head = `${h} Child page: ${esc(c.entity)} — opened by detail "${esc(c.via)}"${c.editable === false ? " · view/attach-only" : ""}`;
  const arm = (body, recurse = false) => ({ lines: [head, ...body], recurse });
  if (typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage) return arm([
    `> **Reuse — a Freedom form page already exists for this child.** \`list-entity-client-schemas\` by entity \`${esc(c.entity)}\` returned \`${esc(c.reuseFreedomPage)}\` (\`kind: freedom\`), so the Freedom related list opens THAT page: nothing is rebuilt here. ${reuseClassicChildSentence(c)} Bind the related list to \`${esc(c.reuseFreedomPage)}\` and verify on-stand that add/open from this list lands on it.`,
    ">",
    `> ⚠ **Reconcile the client's Classic customizations onto \`${esc(c.reuseFreedomPage)}\`.** "Superseded" covers the BASE page only — whatever the client added to the Classic child page in their OWN packages is not on the shipped Freedom form, and reuse does not carry it over. Isolate that delta and apply it, the same obligation a main page carries when a Freedom counterpart exists: \`${RECONCILE_REFERENCE}\`. If the client authored nothing on this child, record the packages you checked — "we did not look" is not "there was nothing".`]);
  if (boundaryChild(c)) return arm(boundaryChildLines(c));
  if (c.cyclic) return arm([`> ↩ **Already mapped above (cycle)** — this page references back into an ancestor page on this branch (\`${esc(c.resolvedFrom || c.editPage || c.entity)}\`); its full spec appears higher in this plan and is not repeated here.`]);
  // inline-grid: show ONLY the logic (`logicSpec`, rendered `logicOnly`), NOT a form-page mapping; the
  // intro just said there is no form page. Fall back to the full spec if `logicSpec` is (defensively) absent. Recurses.
  if (c.formless === "inline-grid") return arm([
    `> ⚠ **No separate form page — inline-editable grid (confirm on-stand).** \`${esc(c.resolvedFrom || c.editPage)}\` folded to **0 form fields** while carrying behaviour (an attribute lookup-filter + column-render methods), which reads as a ConfigurationGrid detail edited INLINE in the related-list rows. This rests on the fold seeing no fields — if the fields layer was simply not captured (a bad/partial child bundle) the reading is wrong, so CONFIRM the Classic detail really is inline-editable (no separate edit page) before skipping the form. If it is: do NOT build a Freedom form page — build the related list as an editable **crt.DataGrid** with its columns, and port the page's logic below (the lookup-filter attribute → a Freedom lookup-filter handler; the link-column methods → a column formatter).`,
    "", "", demoteHeadings(c.logicSpec || c.spec, lvl - 2)], true);
  if (c.formless === "empty") return arm([`> ⚠ **Folded to an EMPTY page (0 form fields, no behaviour).** \`${esc(c.resolvedFrom || c.editPage)}\` produced no fields, tabs, details or logic — likely a bad bundle/seed. Verify the child schema before building; do NOT ship a Freedom form for it.`, ""]);
  if (c.spec) return arm(["", demoteHeadings(c.spec, lvl - 2)], true); // nest the child's own headings; EMBED grandchildren
  if (c.specError) return arm([`> ⚠ child schema supplied but failed to parse: ${esc(c.specError)} — fix the child manifest and re-run.`]);
  if (typeof c.editPage === "string" && c.editPage) return arm([`> ⚠ **\`${esc(c.editPage)}\` is a REAL Classic edit page — you MUST fetch it and map it here** (add it to \`childPageSchemas\` / run \`migrate.mjs --plan\` on it, then paste its design spec). NOT optional: **"view-only", "native", and "out of scope" are NOT skip reasons when the page exists.** There is no "out of scope" in this migration — limiting scope is the USER's decision to request, never yours to self-declare.`]);
  if (c.editPage === false) return arm([`> **Recorded: no separate child page.** \`list-pages\` by entity \`${esc(c.entity)}\` found no Classic \`*Page\` (recorded in the manifest) → a read-only / attach-only related list, nothing to migrate here. ⚠ ONE CHECK BEFORE ACCEPTING THAT: a TYPED entity registers a per-type edit card in \`SysModuleEdit\` instead of a single \`<Entity>Page\`, so this recorded answer is only as strong as the call that produced it — confirm \`list-entity-client-schemas\` by entity \`${esc(c.entity)}\` also returns no \`editPages\`. A real run recorded this for an entity with ~18 typed edit pages, and the plan asserted there was nothing to migrate.`]);
  // Read-only is a fact about add-record, not page existence, so this row stays OPEN (the gate blocks on it).
  if (c.editable === false) return arm([`> ⚠ **Read/attach-only — the child page question is still OPEN.** The classic detail hides add-record, which stops NEW records; it does not stop opening EXISTING ones, so a page may still exist and still govern the record UI. Run \`list-pages\` **by entity \`${esc(c.entity)}\`** and record the answer: ${CHILD_PAGE_ANSWERS} Read-only ALONE does not resolve this child — the structure gate blocks until the page answer is recorded.`]);
  return arm([`> **\`<FILL: verify child page>\`** — NOT yet verified. Run \`list-pages\` **by entity \`${esc(c.entity)}\`** and record the answer: ${CHILD_PAGE_ANSWERS} Then re-run.`]);
}

// What users can do with one related list, inside that list's block. A table row's first cell names the list,
// which the block heading already names, so it is left out.
function detailFeatureLines(block) {
  if (!block?.rows.length) return [];
  return ["", "**What users can do with this list:**", "", "| Feature | Classic | Freedom |", "| --- | --- | --- |",
    ...block.rows.map((r) => `| ${r.slice(1).join(" | ")} |`), ""];
}
const DETAIL_ONLY_HEADING = {
  detail: "no child page of its own",
  inherited: "inherited from the template",
  unchecked: "inheritance not checked",
};
// The block of a related list no child page entry stands for: an inherited detail, or one with no child entity.
function detailOnlyLines(block, lvl) {
  const h = "#".repeat(Math.min(6, lvl));
  return [`${h} Related list: ${block.name} — ${DETAIL_ONLY_HEADING[block.kind]}`, ...detailFeatureLines(block), ""];
}
// Takes the feature block of the related list a child page entry is opened from, so each block is rendered once.
function takeDetailBlock(pool, via) {
  const at = pool ? pool.findIndex((b) => b.via !== null && b.via === via) : -1;
  return at < 0 ? null : pool.splice(at, 1)[0];
}
const CHILD_MAPPINGS_INTRO = "> Each related list on the form, in one block: the page it opens, and what users can do with the list.";
// `blocks` are the root page's `detailFeatureBlocks`, which its form leaves out; a folded child carries its own as
// `detailBlocks` for its grandchildren.
function renderChildMappings(childs, pkg, blocks = null) {
  if (!childs.length && !blocks?.length) return [];
  const P = ["### Child page mappings", "", CHILD_MAPPINGS_INTRO, ""];
  const shared = sharedWiringEntities(childs);
  const renderChild = (c, lvl, siblings) => {
    const { lines, recurse } = childBodyLines(c, lvl);
    const [head, ...body] = lines;
    const wiring = childWiringPlanLines(c, pkg, shared.get(c.entity));
    const features = detailFeatureLines(takeDetailBlock(siblings, c.via));
    // A `>` line right after the wiring lines would join them into one quoted paragraph.
    const gap = !features.length && wiring.length && String(body[0] ?? "").startsWith(">") ? [">"] : [];
    P.push(head, ...wiring, ...gap, ...features, ...body);
    if (recurse) renderLevel(c.childPages || [], lvl + 1, c.detailBlocks); // EMBED grandchildren recursively
    P.push("");
  };
  // each level takes blocks from its own copy, so a fold shared by two parents keeps its blocks
  const renderLevel = (list, lvl, blocksOfLevel) => {
    const siblings = blocksOfLevel ? [...blocksOfLevel] : null;
    for (const c of list) renderChild(c, lvl, siblings);
    for (const b of siblings || []) P.push(...detailOnlyLines(b, lvl));
  };
  renderLevel(childs, 4, blocks);
  return P;
}

// The template-choice banner: typed → per-type form template (+ DCM steer + shared-form note); non-typed DCM →
// progress-bar template steer. Own fn for Sonar CC 15. Returns the lines to push.
// An extended page keeps its own template, so the only template note left is the DCM one: the progress bar is
// added into the existing page rather than reached by re-templating it.
function existingSectionTemplateBanner(result) {
  const dcmPresent = result.signals?.dcm?.resolved === true && !!result.signals.dcm.present;
  if (!dcmPresent) return [];
  return ["> **Template — DCM case present, existing page kept:** the extended form page keeps its own template. If it has no stage progress bar, add `crt.EntityStageProgressBar` into it — do NOT re-template or re-bind the existing page."];
}
function renderTemplateBanner(result, entity, typed, someBindOnly, formTpl) {
  const dcmPresent = result.signals?.dcm?.resolved === true && !!result.signals.dcm.present;
  if (typed.length) {
    const tplBase = formTpl ? "`" + esc(formTpl) + "`" : "the chosen form template";
    const dcmBit = dcmPresent ? " — a DCM case is present, so use **`PageWithTabsAndProgressBarTemplate`** (it ships the progress bar + the top profile island) and RE-BIND the page to the entity by Type" : "";
    let sharedBit;
    if (someBindOnly) sharedBit = `The **shared base \`${esc(entity)}\` form IS rendered below** ("Shared form (base)") because ${typed.filter((t) => t.bindOnly).length} type(s) are bind-only and reuse it; own-fold types (if any) render under Typed page mappings.`;
    else sharedBit = `The base \`${esc(entity)}\` form layout is NOT shown as a separate mapping (fields are per-type below); the SHARED details/tabs are listed once under **Shared across all typed forms**.`;
    return [
      `> ⚠ **Typed entity — ${typed.length} per-type Classic edit page(s):** ${typed.map((t) => "`" + esc(t.schema) + "`").join(", ")}. Each record **Type** opens its OWN Classic page, which takes PRECEDENCE over a general Freedom RelatedPage binding — so "+ New" and open-record route to Classic unless you bind a Freedom form **per Type** (by the Type column). The per-type forms below are the deliverables; source them from \`list-entity-client-schemas\` and fold each via \`manifest.typedPageSchemas\`.`,
      `> **Template:** build every per-type form on ${tplBase}${dcmBit}. ${sharedBit}`,
    ];
  }
  if (dcmPresent) {
    const usesProgressBar = formTpl && /ProgressBar/i.test(formTpl);
    const tplWarn = formTpl && !usesProgressBar ? ` ⚠ The selected form template \`${esc(formTpl)}\` has no progress bar — reconsider it against the DCM case (or plan the MainContainer fallback explicitly).` : "";
    return [`> **Template — DCM case present:** the form page must ship a stage **progress bar**. Build it on **\`PageWithTabsAndProgressBarTemplate\`** (it ships the progress bar + the top profile island) and RE-BIND the page to the entity; hand-adding \`crt.EntityStageProgressBar\` into a plain template's MainContainer is the FALLBACK.${tplWarn}`];
  }
  return [];
}
// Typed-entity form section: the shared base form (bind-only) OR the shared details/features list (all own-fold),
// then the FULL per-type form spec for each typed page. Own fn for Sonar CC 15. Returns the lines to push.
// Typed-entity shared context: the shared base form (bind-only types reuse it) OR — when every type owns its fold
// — the shared details/features list built once on the base. Returns the lines. Extracted for Sonar CC 15.
function renderTypedSharedBlock(result, opts, entity, cs, someBindOnly) {
  if (someBindOnly) return ["### Shared form (base) — bind-only type(s) bind to this by Type", "",
    renderDesignSpec(result, { ...opts, embedded: true, formOnly: true, statusPageKey: "main", detailFeaturesInMappings: true }), ""];
  const shFeatures = cs.standardFeatures || [], shDetails = cs.details || [];
  if (!(shFeatures.length || shDetails.length)) return [];
  const P = ["### Shared across all typed forms (inherited from the base form)", "",
    `> On the base \`${esc(entity)}\` form and therefore on EVERY per-type form — build these ONCE on the shared base (the per-type sections below add only each type's own fields/groups/details):`];
  for (const f of shFeatures) P.push(`- **${esc(f.feature || f.caption || f.name || String(f))}** — standard feature`);
  for (const d of shDetails) { const ent = d.entity ? ` (${esc(d.entity)})` : ""; P.push(`- **${esc(d.caption || d.detailSchema || d.entity || "detail")}** — related list${ent}${addModeText(d.addMode)}`); }
  P.push("");
  return P;
}
// The FULL per-type form spec for each typed page (bind-only / cyclic / folded spec / parse-error / unresolved).
// Returns the lines. Extracted for Sonar CC 15.
// The Type a per-type form is for, as a heading suffix. `list-entity-client-schemas` resolves
// the Type NAME on-stand and the agent puts it on each `typedPages` entry as `typeName` (mapped from the tool's
// `typeColumnDisplayValue`); `typeColumnDisplayValue` is ALSO accepted verbatim. When only the raw `typeColumnValue`
// GUID is present, the plan shows it with a ⚠ to resolve it — a bare GUID tells the approver nothing about which Type
// the form is for. A `type` that is already a readable string shows as-is.
const TYPED_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function typedTypeSuffix(t) {
  const label = t.typeName || t.typeColumnDisplayValue || t.type;
  if (!label) return "";
  const guid = !t.typeName && !t.typeColumnDisplayValue && typeof t.type === "string" && TYPED_GUID.test(t.type);
  return ` — type "${esc(label)}"${guid ? " ⚠ resolve the type name on-stand" : ""}`;
}
function renderTypedPageRows(typed) {
  const P = ["### Typed page mappings", ""];
  for (const t of typed) {
    const typeNote = typedTypeSuffix(t);
    P.push(`#### Typed form: ${esc(t.schema)}${typeNote}`);
    if (t.bindOnly) P.push(`> **Bind-only** — layout identical to the base; no separate form. Bind the **Shared form (base) above** for this Type (by the Type column).`);
    else if (t.cyclic) P.push(`> ↩ **Already mapped above (cycle)** — this typed form references back into an ancestor page on this branch; its spec appears higher in this plan. Not re-embedded (would recurse forever); the structure gate treats it as resolved.`);
    else if (t.spec) P.push("", demoteHeadings(t.spec, 2));
    else if (t.specError) P.push(`> ⚠ typed-page bundle supplied but failed to parse: ${esc(t.specError)} — fix the bundle and re-run.`);
    else P.push(`> ⚠ **NOT resolved — this typed form has no design spec.** Assemble its bundle (\`get-classic-page-sources --schema-name ${esc(t.schema)}\`) into \`manifest.typedPageSchemas["${esc(t.schema)}"]\` so the engine folds its FULL per-type layout here, OR mark the \`typedPages\` entry \`{ "bindOnly": true }\` if its layout is identical to the base. **"Map at build" is not allowed** — the structure gate blocks the plan until every typed form is resolved.`);
    P.push("");
  }
  return P;
}
function renderTypedMappings(result, opts, entity, cs, typed, someBindOnly) {
  return [...renderTypedSharedBlock(result, opts, entity, cs, someBindOnly), ...renderTypedPageRows(typed)];
}

// The Overview **Size:** line. A TYPED entity has no single form deliverable (per-type fields/rules live in the
// mappings below), so it summarizes by typed-form count; a non-typed entity reports fields/details/rules/actions.
function buildSizeLine(typed, cs, fields) {
  const dcf = (cs.details || []).length + (cs.standardFeatures || []).length;
  if (typed.length) {
    const plural = typed.length === 1 ? "" : "s";
    return `- **Size:** ${typed.length} typed form${plural} (per-type fields, rules and details are in **Typed page mappings** below) · ${dcf} shared details/features · ${(cs.cardActions || []).length} actions`;
  }
  return `- **Size:** ${fields.length} fields · ${dcf} details/features · ${(cs.pageBusinessRules || []).length} rules · ${(cs.cardActions || []).length} actions`;
}

// Main-scope table rows: list page + (form page | shared base) + one row per typed form. Extracted for Sonar CC 15.
// mainCall / someBindOnly / formTpl are recomputed here (rather than passed) to stay under Sonar's parameter limit.
function buildScopeRows(pm, opts, entity, typed, fill) {
  if (isSectionHost(opts)) return sectionHostScopeRows(pm, opts, entity, fill);
  const mainCall = reconcilesExisting(pm) ? "Update (reconcile)" : "Rebuild";
  const someBindOnly = typed.some((t) => t.bindOnly);
  const formTpl = pm.formTemplate || opts.template || null;
  const ex = isExistingSection(opts) ? opts.existingSection || {} : null;
  const listTarget = ex ? existingPageTarget(ex.listPage) : fill(pm.listTemplate, "<FILL: Freedom list template>");
  const formTarget = ex ? existingPageTarget(ex.formPage) : fill(pm.formTemplate || opts.template, "<FILL: Freedom form template>");
  const rows = opts.processPage ? [] : [`| ${fill(pm.sectionSchema, "<FILL: section schema>")} (list page) | ${listTarget} | ${mainCall} |`];
  if (!typed.length) rows.push(`| ${pageHeadingLabel(esc(entity), opts)} | ${formTarget} | ${mainCall} |`);
  else if (someBindOnly) rows.push(`| ${esc(entity)} shared form (base) | ${fill(pm.formTemplate || opts.template, "<FILL: Freedom form template>")} | ${mainCall} |`);
  for (const t of typed) {
    const typeSuffix = typedTypeSuffix(t); // the RESOLVED Type name (typeName / typeColumnDisplayValue); a raw GUID only as a ⚠ fallback
    const cls = `${esc(t.schema)}${typeSuffix} (typed form)`;
    let tgt;
    if (t.bindOnly) tgt = "bind shared form by Type";
    else if (formTpl) tgt = esc(formTpl);
    else tgt = "<FILL: Freedom form template>";
    rows.push(`| ${cls} | ${tgt} | ${t.bindOnly ? "Bind (per-type)" : "Rebuild (per-type)"} |`);
  }
  return rows;
}

// The section-host Main scope: the list page is new, the record page is the existing card, the registration is a
// row of its own.
function sectionHostScopeRows(pm, opts, entity, fill) {
  const host = hostOf(opts);
  const card = `\`${esc(host.formPage || "?")}\` (existing — the section card)`;
  const listName = host.listPage ? `\`${esc(host.listPage)}\` on ` : "";
  return [
    `| ${fill(pm.sectionSchema, "<FILL: section schema>")} (list page) | ${listName}${fill(pm.listTemplate, "<FILL: Freedom list template>")} | Create |`,
    `| ${pageHeadingLabel(esc(entity), opts)} | ${card} | ${reusesCard(opts) ? "Reuse (section card)" : "Update (reconcile)"} |`,
    `| Section registration | ${sectionRecordTarget(host, opts)} | Register (own task) |`,
  ];
}
const recordOwner = (r) => `\`${esc(r.id || "?")}\` (${esc(sectionRecordOwner(r))})`;
// The section-host facts (`sectionHostCardOf` in migrate.mjs); empty outside that mode.
const hostOf = (opts) => opts.sectionHostCard || {};
// The listed section records split into the one the plan re-points (or null) and the ones it leaves as they are.
function sectionRecordSplit(host) {
  const records = host.sectionRecords || [];
  const reused = records.find((r) => r.id === host.reuseSectionRecord) || null;
  return { reused, others: records.filter((r) => r !== reused) };
}
// What the registration writes: a new section record by default; an existing one only when the manifest names it as
// `sectionHost.reuseSectionRecord`, which the user's answer to its `section-record:<id>` question allows.
function sectionRecordTarget(host, opts) {
  const { reused } = sectionRecordSplit(host);
  if (reused) return `the existing section record ${recordOwner(reused)} re-pointed — the user's answer to \`section-record:${esc(reused.id)}\``;
  return `a NEW section record in \`${esc(opts.targetPackage || "?")}\``;
}
// The record page block of a plan that reuses the existing card: what is reused and what the Classic page had, as
// counts, so the approver sees what is left as the card has it without a table of items nobody builds.
function reusedCardLines(result, opts, entity) {
  const host = hostOf(opts);
  const cs = result.changeSet || {};
  const fields = countFormFields(cs.viewConfigDiff);
  const children = (result.childPages || []).length;
  return [`### ${esc(entity)} form page — reused`,
    `- **Record page:** \`${esc(host.formPage || "?")}\` (existing Freedom page) is the section card for add and edit. Nothing on it is built or changed by this plan.`,
    `- **Classic page read for comparison:** ${fields} field(s), ${(cs.details || []).length} related list(s), ${children} child page(s). Whether the existing card covers them is not checked here; set \`sectionHost.rebuildCard: true\` and re-plan to rebuild the card from the Classic page.`];
}
function sectionHostBanner(opts) {
  const host = hostOf(opts);
  const { others } = sectionRecordSplit(host);
  const card = reusesCard(opts)
    ? `The record page \`${esc(host.formPage || "?")}\` already exists and is the section's card for add and edit: its items are NOT planned again here (set \`sectionHost.rebuildCard: true\` to rebuild it).`
    : `The record page \`${esc(host.formPage || "?")}\` already exists and is rebuilt on the user's request (\`sectionHost.rebuildCard: true\`): the design below is applied onto it.`;
  const keep = others.length ? ` The existing section record(s) ${others.map(recordOwner).join(", ")} are not re-pointed or re-bound.` : "";
  return [`> **Section host** (\`placement.sectionHost.mode = ${SECTION_HOST_MODE}\`): a new list page is built and registered as a Freedom section for this object. ${card} The section registration — the section record and its data binding in \`${esc(opts.targetPackage || "?")}\` — is its own deliverable and task (see **Section registration**).${keep}`];
}
// The plan reconciles an existing Freedom page unless the user chose a PARALLEL section, whose pages are built
// from the full Classic page.
// The user's choice is recorded explicitly (`planMeta.parallelSection`): `new-app` alone is also the section host
// of an extended form page that has no section yet.
export const isParallelSection = (pm) => !!pm?.freedomExists && pm.parallelSection === true;
export const reconcilesExisting = (pm) => !!pm?.freedomExists && !isParallelSection(pm);
export const EXISTING_SECTION_MODE = "existing-section";
// SECTION HOST: a Freedom section is registered for this object over a Freedom record page that already exists. A
// new list page is built, the existing record page is the section's card, and the section record (SysModule and its
// data binding) is a deliverable of its own, on its own page key, so closing the card's work never closes it.
// `opts.sectionHostCard` carries `{ formPage, listPage, code, rebuildCard, sectionRecords, entityRow, reuseSectionRecord }`.
export const SECTION_HOST_MODE = "section-host";
export const SECTION_KEY = "section";
// A key that names a page the stand can return. The section registration key carries a section record and its data
// binding, which have no page schema: no directive is followed on it and no page read is asked for it.
export const isPageKey = (key) => key !== SECTION_KEY;
export const isSectionHost = (opts) => opts?.sectionHostMode === SECTION_HOST_MODE;
// The card is reused as it stands unless the user asked to rebuild it (`sectionHost.rebuildCard: true`).
export const reusesCard = (opts) => isSectionHost(opts) && opts.sectionHostCard?.rebuildCard !== true;
// The one discriminator for the existing-section mode; `opts.existingSection` carries only the page names.
const isExistingSection = (opts) => opts.sectionHostMode === EXISTING_SECTION_MODE;
const existingPageTarget = (name) => `\`${esc(name || "?")}\` (existing — extended)`;
// The banner under Main scope that says which of the three cases this plan is: extend the existing section,
// build a parallel one, or reconcile an existing page.
function freedomExistsBanner(pm, opts) {
  if (!pm.freedomExists) return [];
  if (isSectionHost(opts)) return sectionHostBanner(opts);
  if (isExistingSection(opts)) {
    const ex = opts.existingSection || {};
    return [`> **Extend the existing section** (\`placement.sectionHost.mode = existing-section\`): the Freedom section for this object stays as it is in the menu — no app or section is created, and both pages keep their own templates. The Classic customizations go as extensions of \`${esc(ex.listPage || "?")}\` and \`${esc(ex.formPage || "?")}\` into the target package \`${esc(opts.targetPackage || "?")}\`. Read each page with \`get-page\`, apply the design below as a customization delta (added/modified/removed-hidden), and save it with \`update-page\` passing \`target-package-uid\` of \`${esc(opts.targetPackage || "?")}\` — without it the replacing schema lands in the base page's package. Do not save these pages with \`sync-pages\`: it has no package target. Procedure: \`${RECONCILE_REFERENCE}\`.`];
  }
  if (isParallelSection(pm)) return ["> **Parallel section — the user's choice** (`placement.sectionHost.mode = new-app`): a Freedom section for this object already exists and is NOT changed. A new app and section over the same object are built from the full Classic page, so users see two sections for one object."];
  return ["> **Reconcile:** a Freedom page for this entity already exists — do NOT create a duplicate. Read it with `get-page`, apply the design below as a customization delta (added/modified/removed-hidden), and save with `update-page`. Procedure: `" + RECONCILE_REFERENCE + "`."];
}
// The `Rebuild (child)` row's target: the template the SHARED rule picks, so this AGREES with the per-child
// recommendation banner. Unknown count (an unmapped real page) → generic. Own fn for Sonar CC 15.
function rebuildChildTarget(c) {
  const choice = c.fieldCount == null ? null : childTemplateChoice(c.fieldCount, c.hasTabs, c.nDetails);
  if (choice === "mini") return `Mini page (\`${CHILD_TEMPLATE_SCHEMA.mini}\`)`;
  if (choice === "grid") return `Grid page (\`${CHILD_TEMPLATE_SCHEMA.grid}\`)`;
  return "Freedom child page";
}
// The `Reuse (Classic)` row's target. Names the page only when one was actually recorded — a target
// cell is the one place a reader looks for "what opens instead", so a guessed name there is worse than none.
function boundaryScopeTarget(c) {
  const pg = boundaryClassicPage(c);
  return `Classic ${pg ? "`" + esc(pg) + "`" : "card"} stays Classic — ${esc(c.entity)} belongs to ${boundarySectionPhrase(c)}`;
}

// Child edit pages belong in Main scope too — each related list's child entity opens its OWN form on add/edit.
// Honest label by resolution state (mapped/real page → Rebuild; verified-none → Without edit page; shipped Freedom
// form → Reuse (Freedom); an approved cross-section boundary → Reuse (Classic); ancestor on this branch → Mapped
// above; else ⚠ resolve, view/attach-only ALONE included — read-only tags the row, it does not answer whether a
// page exists). Returns { target, call, label } so both the scope row AND the Call legend read the same value, plus
// `closed: true` when nothing is built for the child (its deliverable status reads that verdict).
function childScopeMeta(c) {
  if (typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage)
    return { target: `existing Freedom form \`${esc(c.reuseFreedomPage)}\``, call: "Reuse (Freedom)", label: esc(c.entity) };
  // the section boundary. Resolved exactly as the other three are (the structure gate agrees), and
  // rendered as its OWN call: `Without edit page` would read as "no page exists" and `Reuse (Freedom)` as "a Freedom
  // form took over", and both are false here — the Classic card stays, and this list keeps opening it.
  if (boundaryChild(c))
    return { target: boundaryScopeTarget(c), call: "Reuse (Classic)", label: esc(c.entity), closed: true };
  // Resolved-elsewhere: the same page is already mapped higher on this branch. The structure gate treats it as
  // resolved, so the scope table must say so too, rather than falling through to "⚠ resolve" and contradicting the gate.
  if (c.cyclic)
    return { target: "↩ already mapped above (cycle) — same page, mapped higher in this plan", call: "Mapped above", label: esc(c.resolvedFrom || c.editPage || c.entity), closed: true };
  // a folded child with 0 form fields is an inline-editable grid (its body is only an attribute
  // lookup-filter + column-render methods), NOT a form page. "Rebuild (child) → form page" with an empty Layout
  // misled the reader — there is no form to build; the related list itself is the editable grid.
  if (c.formless === "inline-grid")
    return { target: "inline-editable related list — NO separate form page; build it as an editable `crt.DataGrid` and port its logic (lookup filter / column config) as handlers", call: "Inline grid", label: esc(c.resolvedFrom || c.editPage || c.entity) };
  if (c.formless === "empty")
    return { target: "⚠ folded to 0 fields with no behaviour — verify the child bundle/seed before building", call: "⚠ verify", label: esc(c.resolvedFrom || c.editPage || c.entity) };
  // template by field count via the SHARED rule (childTemplateChoice) so this AGREES with the per-child
  // recommendation banner. Unknown count (unmapped real page) → generic.
  if (c.spec || (typeof c.editPage === "string" && c.editPage))
    return { target: rebuildChildTarget(c), call: "Rebuild (child)", label: esc(c.editPage || (c.entity + " form page")) };
  // Only a recorded "no *Page exists" is `Without edit page` — `editable:false` does NOT reach this arm. The scope
  // table must never claim a row is settled while the gate blocks on it, nor the reverse (same rule as `cyclic`).
  if (c.editPage === false)
    return { target: "— no separate page (read/attach-only)", call: "Without edit page", label: esc(c.entity), closed: true, reason: "no separate page (read/attach-only)" };
  return { target: "⚠ verify — does a Classic `*Page` exist for this child?", call: "⚠ resolve", label: esc(c.entity) };
}
function buildChildScopeRows(childs, opts = {}) {
  return childs.map((c) => {
    const meta = childScopeMeta(c);
    const { call, label } = meta;
    const target = (c.pageRows ? null : lineStatus(pageKeyOf(opts), { deliverableId: childPageId(c), child: c }, opts)) || meta.target;
    return `| ${label} — opened by detail "${esc(c.via)}"${c.editable === false ? " · view/attach-only" : ""} | ${target} | ${call} |`;
  });
}
// The Call-column glossary. Only the values that ACTUALLY occur in this plan's child rows are printed — an
// unconditional full glossary lectured about states (⚠ resolve / the two Reuse kinds / a cycle) a plan with every
// child described never contains, which read as noise ("what is there to resolve?"). Fixed order regardless of
// appearance so the legend reads the same across plans; `Mapped above` is defined here too (rather than emitted
// as a Call with no glossary entry).
const CHILD_CALL_LEGEND = {
  "Rebuild (child)": "**`Rebuild (child)`** = recursive sub-migration (mapping under **Child page mappings** below).",
  "Without edit page": "**`Without edit page`** = read/attach-only related list, no separate child page.",
  "Reuse (Freedom)": "**`Reuse (Freedom)`** = the child entity already has a shipped Freedom form page, so the related list opens that one and nothing is rebuilt (the Classic child page is superseded, not skipped).",
  "Reuse (Classic)": "**`Reuse (Classic)`** = a cross-section boundary the user approved: that child entity owns another section, so its Classic card stays Classic and this related list keeps opening it — nothing is folded and nothing is built, so this row publishes no deliverable.",
  "Mapped above": "**`Mapped above`** = the same child page is already mapped higher in this plan (a cycle) — nothing is rebuilt here.",
  "Inline grid": "**`Inline grid`** = the child edit page folded to 0 form fields — an inline-editable grid (ConfigurationGrid detail), not a form page. Build the related list as an editable `crt.DataGrid` and port its logic; do NOT build a form.",
  "⚠ verify": "**`⚠ verify`** = the child folded to 0 fields with no behaviour (likely a bad bundle/seed) — verify the child schema before building.",
  "⚠ resolve": "**`⚠ resolve`** = not yet verified — check `list-pages` by the CHILD entity before approval (the structure gate blocks until every child is resolved).",
};
const CHILD_CALL_ORDER = ["Rebuild (child)", "Inline grid", "Without edit page", "Reuse (Freedom)", "Reuse (Classic)", "Mapped above", "⚠ verify", "⚠ resolve"];
function renderChildScopeLegend(childs) {
  if (!childs.length) return [];
  const present = new Set(childs.map((c) => childScopeMeta(c).call));
  const defs = CHILD_CALL_ORDER.filter((k) => present.has(k)).map((k) => CHILD_CALL_LEGEND[k]);
  return defs.length ? ["> " + defs.join(" ")] : [];
}

// The "Add mini-page mapping" block (folded mini-page spec, or a ⚠ parse-error note). Empty when no mini page.
function renderMiniPageMapping(result) {
  const mp = result.miniPage;
  if (!mp || !(mp.spec || mp.specError)) return [];
  const lines = ["### Add mini-page mapping", "", `#### Mini page: ${esc(mp.schema)}`];
  if (mp.spec) lines.push("", demoteHeadings(mp.spec, 2));
  else lines.push(`> ⚠ mini-page bundle supplied but failed to parse: ${esc(mp.specError)} — fix and re-run.`);
  lines.push("");
  return lines;
}

// A bare item gave no decision and no `sourcePackage`, so it goes to `unrecorded` rather than reading as
// "stays stand-only" - an answer the agent never gave. `saveInPackage` means the run's OWN target package:
// routing a dashboard to its SOURCE package would be this migration's only write outside that target.
function dashboardDecision(d) {
  const name = esc(typeof d === "string" ? d : (d?.caption || d?.id || ""));
  if (!name) return null;
  if (!d || typeof d !== "object") return { bucket: "unrecorded", entry: { name, id: "" } };
  const id = String(d.id || "");
  if (d.skip) {
    return { bucket: "skipped", entry: { name: typeof d.skip === "string" ? `${name} — ${esc(d.skip)}` : name, id } };
  }
  const save = typeof d.saveInPackage === "boolean" ? d.saveInPackage : !!d.sourcePackage;
  return { bucket: save ? "packaged" : "standOnly", entry: { name, id } };
}
// Derived once, so the plan, the checklist and the verify gate never disagree about the same dashboard.
function dashboardDecisions(items) {
  const buckets = { packaged: [], standOnly: [], skipped: [], unrecorded: [] };
  for (const d of items) {
    const decision = dashboardDecision(d);
    if (decision) buckets[decision.bucket].push(decision.entry);
  }
  return buckets;
}
// Captions AND decisions, because the captions are what the human approves and the decisions are what they
// change. How many process runs that takes is the agent's mechanics and lives in the step-7 rule, not here.
function dashboardsSigLines(s, targetPackage = "") {
  const label = "- **Section dashboards:**";
  if (s?.resolved !== true) return [`${label} \u26a0 not resolved \u2014 run the on-stand check`];
  if (!s.present) return [`${label} none (checked on-stand \u2192 not migrated)`];
  const items = dashboardItems(s);
  const d = dashboardDecisions(items);
  const moving = d.packaged.length + d.standOnly.length;
  const pkg = targetPackage ? `\`${esc(targetPackage)}\`` : "the run's target package";
  const L = [`${label} ${items.length} found on-stand \u00b7 ${moving} to migrate with \`MigrateDashboardsProcess\`. The split below is a decision, not a reading \u2014 say so if you want it changed.`];
  const bucket = (names, text) => { if (names.length) L.push(`  - ${text} (${names.length}):`, ...names.map((e) => `    - ${e.name}`)); };
  bucket(d.packaged, `saved into ${pkg}`);
  bucket(d.standOnly, "left stand-only, as a user-level schema");
  bucket(d.skipped, "\u26a0 NOT migrated, by recorded decision");
  bucket(d.unrecorded, "\u26a0 written as a bare string \u2014 rewrite as `{ id, caption, sourcePackage? }`");
  return L;
}
const TRANSLATIONS_MISSING_LINE = "- Translations not migrated: requires a newer clio version";
// The `### Run diagnostics` block in the plan, from `manifest.runDiagnostics` (the `diagnostics.mjs --json` object),
// so the plan file alone names the skill build, the clio and the stand it was produced with. Every value is text an
// agent copied, so `normalize` passes each one through `esc`; the block never throws and never stops the plan.
function renderRunDiagnostics(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return ["### Run diagnostics", "", "- unknown (not supplied — put the `diagnostics.mjs --json` output into `manifest.runDiagnostics`)", ""];
  }
  return [renderDiagnosticsBlock(normalizeDiagnostics(raw, esc)).trimEnd(), ""];
}

// A PLAN INCOMPLETE banner: empty when nothing blocks it; otherwise its title, why the plan stops, each blocker and
// what to do.
function incompleteBanner(title, lead, blockers, remedy) {
  if (!blockers.length) return [];
  return [`> ⛔ **PLAN INCOMPLETE — ${title}:** ${lead} ${blockers.map((b) => "\n> - " + esc(b)).join("")}\n>\n> ${remedy}`, ""];
}
const launchedProcessesBanner = (blockers) => incompleteBanner("started processes not followed",
  "the page code starts a business process whose user-task pages are not in this page's chain.", blockers,
  "Read each process with `describe-business-process`; record its Pre-configured page steps (the page each opens and whether that page is Classic or Freedom) in `manifest.launchedProcesses`, then re-run `migrate.mjs --plan`.");
const processStepsBanner = (blockers) => incompleteBanner("process steps not recorded",
  "a process step may open this page, and the plan must name every one that does.", blockers,
  "Search for them with `find-process-page-usages` (ask the user when clio has no such command); for each, read the Pre-configured page element with `describe-business-process` (its `Buttons` and whether a conditional flow branches on its result) and record it in `manifest.processPage.steps`, then re-run `migrate.mjs --plan`.");
const processCompletionBanner = (blockers) => incompleteBanner("what ends the process step is not settled",
  "the plan must say which button ends the step and what the page works on.", blockers,
  "Ask the user, record the answers in `manifest.processPage` as each line says, then re-run `migrate.mjs --plan`.");
const openEditPageBanner = (blockers) => incompleteBanner("steps that open a record of this object not settled",
  "creating the Freedom section switches every Open edit page step of the object, and the plan must say what each one opens.", blockers,
  "Search with `find-process-page-usages`, record the answers in `manifest.openEditPage`, then re-run `migrate.mjs --plan`.");
const processListsBanner = (blockers) => incompleteBanner("list edits not saved",
  "a list on this process page is edited in place, and no button of the page saves it.", blockers,
  "Ask the user, for each list, whether it gets its own row Save panel (each row saved on its own, as the Classic grid did) or becomes read-only; record the answer in `manifest.processPage.editableLists`, then re-run `migrate.mjs --plan`.");
const conventionsBanner = (blockers) => incompleteBanner("project conventions not settled",
  "the plan cannot say which namespace this team names its requests in, or which of its modules the builders reuse.", blockers,
  "Detect them read-only (the skill's step 4.2): custom request names in the existing Freedom pages of the target package and its direct customer-package dependencies (`get-page` → `ownBodySummary.handlerRequests`, majority namespace), else the team's schema name prefix, else the `SchemaNamePrefix` system setting, else `usr`. Record them in `manifest.projectConventions` with the module bodies in `manifest.constantsModules`, then re-run `migrate.mjs --plan`.");
// The `Connected processes` line reads two facts: the section's process menu (`ProcessInModules`) and the processes
// the page code starts. A menu with no process is not "none" while the code starts one.
function processesSigLine(sigLine, sig, started) {
  if (!started) return sigLine("processes", "Connected processes");
  const see = `the code starts ${started} — see **Processes this page starts**`;
  if (sig?.resolved === true && sig.present) return `${sigLine("processes", "Connected processes")}; ${see}`;
  const menu = sig?.resolved === true ? "none in the section process menu" : "⚠ section process menu not resolved — run the on-stand check";
  return `- **Connected processes:** ${menu}; ${see}`;
}
export function renderPlan(result, opts = {}) {
  if (declinesObject(result.openEditPage)) return renderDeclinedPlan(result);
  return renderPlanWith(result, { ...opts, printedStatus: new Set() });
}
// The plan of an object whose process steps the user refused to change: the steps, the refusal, and nothing to build.
function renderDeclinedPlan(result) {
  const version = typeof result.planVersion === "string" && result.planVersion.trim() ? [`**Plan version:** \`${esc(result.planVersion.trim())}\``, ""] : [];
  return [`## ${esc(pageTitleOf(result))} — Classic → Freedom UI`, "", ...openEditPageBanner(result.openEditPageBlockers || []), ...version,
    ...openEditPagePlanLines(result.openEditPage, esc)].join("\n");
}
function renderPlanWith(result, opts) {
  const cs = result.changeSet || {};
  const entity = esc(pageTitleOf(result)); // stand-derived → esc (superset of strip): one line AND neutralize inline HTML/link/backtick before it feeds the plan title headings
  const fields = (cs.viewConfigDiff || []).filter(isField);
  const childs = result.childPages || [];
  // planMeta (manifest.planMeta) supplies the few AGENT decisions so the engine can render a COMPLETE plan and
  // WRITE it (CLI --out) — the agent presents the written file instead of hand-pasting/editing the tables. Any
  // value not supplied falls back to its `<FILL: …>` placeholder (resolve by adding it to planMeta and re-running).
  const pm = opts.planMeta || {};
  // planMeta + entity are STAND/USER-derived and land in the plan the agent presents "verbatim". Sanitize every
  // filled value (esc → single inert line, pipe-escaped) so a value like `X\n## INJECTED` cannot inject a new
  // heading/row into the plan. The `<FILL: …>` placeholder is a literal and needs no escaping.
  const fill = (v, ph) => (v != null && String(v).trim() !== "" ? esc(String(v)) : ph);
  // Title, then the ⛔ top-of-plan gate/structure/planMeta/signals banners (first thing the reader sees — a
  // blocked plan is NOT approvable) — one combined push (Sonar S7778). Entity already esc'd above (esc ⊇ strip).
  const P = [];
  P.push(`## ${entity} — Classic → Freedom UI`, "", ...renderPlanBanners(result, opts));
  const signals = opts.signals || {}; // used by the On-stand signals section below
  // A TYPED entity has NO single form deliverable — each per-type page is its own form (fields/rules/details
  // live THERE, in the mappings below). The base fold's counts (often 8 fields · 0 rules) describe only the
  // shared parent, so reporting them as "Size" mis-describes the job. Summarize by typed-form count instead.
  const typed = result.typedPages || [];
  // A BIND-ONLY typed entry ("layout identical to the base") REUSES the shared base form — so that base form IS a
  // real deliverable and MUST render (else the plan says "bind the shared form" but no shared-form spec exists,
  // which is exactly how a real Lead migration lost its whole 43-field main form). The base is suppressed ONLY
  // when EVERY type has its OWN fold. `someBindOnly` gates that below.
  const someBindOnly = typed.some((t) => t.bindOnly);
  const sizeLine = buildSizeLine(typed, cs, fields);
  // THE PLAN VERSION, printed into the artifact the operator approves. `plan.md` is engine-WRITTEN and presented
  // verbatim, so a version hand-typed into it would be erased by the next `--plan` run; the approval entry in
  // `decisions.md` records this string, and step 7 builds only against a plan whose version matches it. Rendered
  // only when the engine actually computed one, so a hand-built `result` (the golden runners construct several)
  // does not get a `Plan version: undefined` line.
  const planVersion = typeof result.planVersion === "string" && result.planVersion.trim() ? esc(result.planVersion.trim()) : "";
  P.push(
    "### Overview",
    ...(planVersion ? [`**Plan version:** \`${planVersion}\` — record THIS string in the \`decisions.md\` approval entry; build only against the plan it names.`, ""] : []),
    `**Scope:** ${fill(pm.scope, "<FILL: single-section | whole-package>")} ·`,
    `**Environment:** ${fill(pm.environment, "<FILL: environment name>")} ·`,
    `**Package:** ${fill(pm.package, "<FILL: owning package(s) + lock state → target package>")}`,
    "",
    sizeLine,
    ...(result.translationsMissing ? [TRANSLATIONS_MISSING_LINE] : []),
    `- **Approach:** ${fill(pm.approach, "<FILL: one sentence — parallel rebuild / reconcile / switch-over; NOT the package/scope>")}`,
    "",
    ...renderRunDiagnostics(opts.runDiagnostics),
    "### What it does",
    escBareLine(fill(pm.whatItDoes, "<FILL: 1–2 sentences, business language — what it is for and who uses it>")), // bare line → also escape a leading block marker (finding 5)
    "",
  );
  // On-stand signals — the resolved DCM/process/printable answers (or an ⚠ if unresolved). This is the RESULT
  // of the checks the SKILL mandates at plan time; rendering them here makes each a tracked plan item (built or
  // deliberately N/A), not a "check later" the build silently drops.
  const sigLine = (k, label) => {
    const s = signals[k];
    if (s?.resolved !== true) return `- **${label}:** ⚠ not resolved — run the on-stand check`;
    if (!s.present) return `- **${label}:** none (checked on-stand → not migrated)`;
    // `Array.isArray` guard: a hand-authored single answer is plausibly written as a bare string
    // (`"names": "Contact duplicates. Contact name"`), and `.map` on a string threw — aborting the whole
    // `--plan` run over a typo in one signal. Degrade to "no list" instead. (`cases` first is correct here: a
    // DCM answer is a case list. `names` is the canonical key for `deduplication`.)
    const raw = s.cases || s.items || s.names;
    const items = Array.isArray(raw) ? raw : [];
    const list = items.map((x) => esc(typeof x === "string" ? x : (x?.name || x?.caption) || "")).filter(Boolean).join(", ");
    const presentNote = list ? ` — ${list}` : "";
    // A DCM object often has SEVERAL case versions (active + previous, e.g. Recruiting_v11 / Recruiting_v1). Only the
    // ACTIVE/published one drives the progress bar + Next steps at runtime, and both widgets auto-populate from it —
    // don't hand-author stages/steps or wire a specific version.
    const multiDcm = k === "dcm" && items.length > 1 ? " (multiple case versions — use the ACTIVE/published one; the progress bar + Next steps auto-populate from it, do not hand-author stages)" : "";
    // `deduplication` is the one signal whose "present" is NOT an instruction to build something: the rules live on
    // the ENTITY and the handler is the platform's, so nothing here is authored. What present means is that this
    // entity HAS an on-save check today — and whether it survives depends on the second fact, the target stand's
    // deduplication service. Say which of the two states applies instead of the generic "→ build it".
    if (k === "deduplication") {
      let verdict;
      if (s.serviceConfigured === true) verdict = "deduplication service configured → the platform's Freedom handler should run; verify on the built page";
      // SELF-CONTAINED on purpose: "(see the ⚠ Confirm row)" would not do, because for a TYPED entity the plan
      // renders the base page with `listPageOnly` (which returns before `renderConfirmWorklist`), so the row the
      // cross-reference pointed at appears nowhere in the document the operator approves — the alarm arrives with
      // no remedy. The four decisions are stated inline here, so this line stands alone at any typed-ness.
      else if (s.serviceConfigured === false) verdict = "⚠ deduplication service NOT configured (`DeduplicationWebApiUrl` empty and/or `ESDeduplication`/`BulkESDeduplication` off) → after the migration the check STOPS HAPPENING, silently, with duplicates saved as if clean. Decide one **now**: configure the deduplication service on the target stand · keep the Classic page for this entity · install the `Deduplication Freedom UI enhancements` marketplace app · accept the loss and say so";
      else verdict = "⚠ `serviceConfigured` not recorded → cannot say whether the check survives migration";
      return `- **${label}:** active${presentNote} — ${verdict}`;
    }
    return `- **${label}:** present${presentNote} → build it${multiDcm}`;
  };
  const signalLines = opts.processPage ? [`- not applicable — a process page has no section${result.processPage?.object ? " or list page" : ", list page or object"}; its process steps are listed under **Process page**`]
    : [sigLine("dcm", "DCM case"), processesSigLine(sigLine, signals.processes, launchedProcessNames(result.launchedProcesses, esc)), sigLine("printables", "Printables"), ...dashboardsSigLines(signals.dashboards, opts.targetPackage), sigLine("deduplication", "On-save duplicate check")];
  P.push(...planQuestionLines(result.planQuestions?.questions || []),
    "### On-stand signals", ...signalLines, "",
    ...dataWritingPlanLines(dataWritingPages(result)), ...cardDashboardPlanLines(result.cardDashboards));
  // Main scope = the index of the pages this migration covers; each row is expanded below IN THIS ORDER
  // (list page → form page → child pages) under its own `### … page` / `### Child page mappings` section.
  // Call = Rebuild (no Freedom counterpart — the fully-custom case) OR Update (reconcile) when a Freedom page
  // for this entity ALREADY exists (`planMeta.freedomExists`). Reconcile is an agent step — read the existing
  // page with clio `get-page`, diff the engine's design onto it, apply via `update-page` (never a duplicate);
  // see `./references/existing-freedom-reconcile.md`. Default is Rebuild (safe for the tested custom-section case).
  // (The Call value — Rebuild / Update (reconcile) — is derived inside buildScopeRows from `pm.freedomExists`.)
  // A TYPED entity has NO single form deliverable — every record opens a per-type page, so the per-type forms
  // (rows below) ARE the deliverables and the base `<entity> form page` is only their shared parent/seed (not
  // a separate form). A non-typed entity keeps its one form-page row. (`typed` computed above for the Size line.)
  // The Freedom form template every per-type form uses (from planMeta.formTemplate / manifest.template). Shown
  // on each typed row so the template mandate is not lost (it must not live only on the suppressed base row).
  const formTpl = pm.formTemplate || opts.template || null;
  const scopeRows = buildScopeRows(pm, opts, entity, typed, fill);
  // child edit pages belong in Main scope too — each related list's child entity opens its OWN form on
  // add/edit, so it is a page in the migration TREE (a recursive sub-migration), not a side note. The
  // target is a fixed clean value (NOT a free-text FILL — that invited inconsistent status prose); the
  // "does a Freedom form already exist / follow-on" nuance lives in the Child page mappings section below.
  // Main-scope rows (+ the existing-Freedom banner), child rows + Call legend, then the DCM template banner,
  // then the LIST PAGE first (so the Add mini-page mapping sits right after it), then the add-mini-page mapping — ONE combined push (Sonar S7778); the form /
  // per-type mappings follow below. (DCM present → the banner steers to `PageWithTabsAndProgressBarTemplate`, which
  // ships the stage progress bar the plain templates lack; hand-adding `crt.EntityStageProgressBar` is the fallback.)
  P.push(
    "### Main scope", "| Classic | Freedom target | Call |", "| --- | --- | --- |", ...scopeRows,
    ...freedomExistsBanner(pm, opts),
    ...(reusesCard(opts) ? [] : [...buildChildScopeRows(childs, opts), "", ...renderChildScopeLegend(childs)]),
    ...processPagePlanLines(result.processPage, esc),
    ...launchedProcessesPlanLines(result.launchedProcesses, esc),
    ...openEditPagePlanLines(result.openEditPage, esc),
    ...(isExistingSection(opts) ? existingSectionTemplateBanner(result) : renderTemplateBanner(result, entity, typed, someBindOnly, formTpl)),
    "", renderDesignSpec(result, { ...opts, embedded: true, listPageOnly: true }), "",
    ...renderMiniPageMapping(result),
    ...previewPagePlanLines(result.previewPage, esc),
  );
  // the root form is the `main` page, though `formOnly` renders it as a fold does
  if (reusesCard(opts)) P.push("", ...reusedCardLines(result, opts, entity), "");
  else if (!typed.length) P.push("", renderDesignSpec(result, { ...opts, embedded: true, formOnly: true, statusPageKey: "main", detailFeaturesInMappings: true }), ""); // NON-TYPED single form
  else P.push(...renderTypedMappings(result, opts, entity, cs, typed, someBindOnly));
  // Child page mappings — one real design spec per related-list child page (the mapping the listing lacked).
  // Generated inline when the agent supplied the child's schema (childPageSchemas); otherwise a FILL slot
  // that keeps the mapping a REQUIRED, visible deliverable rather than a table row the agent treats as done.
  // NB: the Plan-vs-Done checklist is NOT emitted here — the plan is what the user approves BEFORE building, and
  // a control table there is premature. It is produced separately by `renderChecklist` (CLI `--checklist`) and
  // presented AFTER implementation. See renderChecklist below.
  // The root page's related lists, typed or not: a per-type form keeps the table of the lists it adds itself, since
  // those have no block here.
  const childMappings = reusesCard(opts) ? [] : renderChildMappings(childs, opts.targetPackage, detailFeatureBlocks(cs));
  // Rendered after every other section: the list names only the closed deliverables no line above printed.
  const wontDo = renderWontDoList(opts);
  // The agent's Adjustments go right before Technical details (`withCarriedAdjustments`), so the plan ends with the
  // reference data builders use and the approver does not decide on.
  P.push(...childMappings, ...renderDirectivesSection(result), ...wontDo,
    ...technicalDetailsLines(opts.projectConventions, opts.recordIds || []));
  return P.join("\n");
}

// Shared grouped Plan-vs-Done structure. BOTH `--checklist` (pre, all `☐ pending`) and `--verify` (post, Status
// AUTO-FILLED from the built page) render THIS same structure, so the close-gate looks EXACTLY like the grouped
// checklist Kateryna refined — not a second flat table. Each row carries an optional `vk` (verify-kind): the
// machine check against the built page (get-page). Rows WITHOUT a vk are agent-confirmed (logic / confirm / child
// / quality / placement) — surfaced so nothing is silently dropped, but NOT part of the hard machine gate.
// Grouped at tab/region granularity; business rules folded to a count; handlers + ⚠ Confirm one row each.
// Form — Layout checklist rows, grouped at top-level tab/region (fields counted, details/widgets listed).
// Own fn so checklistGroups stays under Sonar CC 15.
function buildLayoutGroupRows(cs, regionOf) {
  const top = (r) => { const s = String(r).split(" › ")[0]; return s === HEADER_TOP_REGION ? "Header" : s; };
  const order = [], byRegion = new Map();
  // the row also carries a `layout` vk (region kind, counts, widget types) so the built page's
  // CONTAINERS answer it instead of a person. Before this every Layout row was vk-less and read "☐ confirm
  // on-stand" while the same fields and grids stood confirmed on the page as a whole.
  const add = (region, label, extra = {}) => {
    const k = top(region);
    if (!byRegion.has(k)) { byRegion.set(k, { fields: 0, names: [], lists: 0, widgets: [], items: [], ownRow: 0 }); order.push(k); }
    const e = byRegion.get(k);
    if (label) e.items.push(label); else { e.fields++; if (extra.name) e.names.push(extra.name); }
    if (extra.list) e.lists++;
    if (extra.widgetType) e.widgets.push(extra.widgetType);
    if (extra.ownRow) e.ownRow++;
  };
  for (const f of (cs.viewConfigDiff || []).filter(isField)) add(regionOf(f.parentName), null, { name: f.name });
  for (const d of cs.details || []) add(d.tab ? regionOf(d.tab) : "⚠ unplaced", `${esc(d.caption || d.detailSchema || d.entity || "detail")}${d.editable ? " (editable)" : ""} — related list`, { list: true });
  for (const w of cs.widgets || []) add(widgetRegion(w, regionOf), esc(w.widget), widgetCheck(w));
  for (const w of cs.cardWidgets || []) {
    add(regionOf(w.region), `${esc(w.widgetKey)} (card widget)`);
  }
  return order.map((k) => {
    const e = byRegion.get(k);
    const parts = [];
    const info = !e.fields && e.ownRow === e.items.length ? { info: "each component here has its own checklist row, which asks for it on the built page" } : {};
    if (e.fields) parts.push(`${e.fields} field${e.fields === 1 ? "" : "s"}`);
    parts.push(...e.items);
    let region = null, caption = null;
    if (k.startsWith("Side profile")) region = "side";
    else if (k === "Header") region = "header";
    else if (k.startsWith("Tab · ")) { region = "tab"; caption = k.slice(6).replace(/\(new\)$/, "").trim(); }
    // A tab row also carries its fields' element names (the Fields row's identity), so a built tab whose caption
    // differs from the plan's can still be recognised by what it holds.
    const names = region === "tab" && e.names.length ? { names: e.names } : {};
    const vk = region ? { type: "layout", region, caption, fields: e.fields, ...names, lists: e.lists, widgets: e.widgets.filter(Boolean) } : undefined;
    return { deliverableId: `layout:${k}`, label: `${k} — ${parts.join(" · ")}`, ...(vk ? { vk } : {}), ...info };
  });
}
// How a Layout row checks a widget. A standard feature (the Feed) has a gated row of its own (`gatedFeatures`), and
// only that row asks for the component: a decision not to build it then closes everything that waits for it.
const widgetCheck = (w) => (widgetFeature(w.widget) ? { ownRow: true } : { widgetType: layoutWidgetType(w) });
// The Freedom component a Layout widget resolves to on the built page — the mapping row's `freedom` when it names
// a component, else inferred from the widget's own name. What the `layout` vk looks for in the region.
const LAYOUT_WIDGET_TYPE = [[/progress/i, "crt.EntityStageProgressBar"], [/feed|esn/i, "crt.Feed"], [/next steps/i, "crt.NextSteps"],
  [/attach/i, "crt.FileList"], [/approval|visa/i, "crt.ApprovalList"], [/communication/i, "crt.CommunicationOptions"], [/timeline/i, "crt.Timeline"]];
function layoutWidgetType(w) {
  if (String(w.freedom || "").startsWith("crt.")) return String(w.freedom).split(/\s|\(/)[0] || "";
  for (const [re, t] of LAYOUT_WIDGET_TYPE) if (re.test(String(w.widget || ""))) return String(t);
  return "";   // S3800 — a string in every path (the tuple infers `RegExp | string`, so wrap `t`); "" means "none"
}
// Form — Coverage checklist rows (the MACHINE-verifiable counts + component types, each carrying a `vk`).
// Own fn so checklistGroups stays under Sonar CC 15.
// The table-emitted elements, grouped by componentType so the gate reads "2 crt.Button expected" rather
// than one row per element. Own fn so `buildCoverageRows` stays under Sonar's cognitive-complexity budget.
// Each row also carries the expected element NAMES: the mapper emits every table element into
// `viewConfigDiff` under `element` (the uniquified name — `classic` is the fallback for a hand-built ChangeSet), so
// the gate matches identity the way the fields row does. Counting the TYPE would let any `crt.Button` on the page — a
// template's Save button, a panel's `tools` add-button — close a row that expects a differently named button.
function tableElementRows(cs) {
  const byType = new Map();
  for (const el of cs.tableElements || []) {
    const e = byType.get(el.componentType) || { n: 0, kinds: new Set(), names: [] };
    e.n++; e.kinds.add(String(el.classicKind || "element"));
    const name = el.element || el.classic;
    if (name) e.names.push(String(name));
    byType.set(el.componentType, e);
  }
  return [...byType.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([ctype, e]) => ({
    deliverableId: `element:${ctype}`,
    label: `${[...e.kinds].sort((a, b) => a.localeCompare(b)).map(esc).join(" / ")} — ${e.n} expected (\`${ctype}\`)`,
    vk: { type: "element", ctype, n: e.n, names: e.names },
  }));
}

// THE COMPANION ARTIFACT A BUILT COMPONENT IS INERT WITHOUT. An attachments component reads its records
// from `AttachmentListDS`; a page carrying the component and not the data source lists nothing, and a `--verify`
// that counted only the component would report that page done. So the data source is a DELIVERABLE of the page,
// with a row of its own — and it is owed whichever path the component took: the measured creation-flow page MERGED
// onto a template-shipped container and still declares this data source in its OWN model configuration.
//
// WHY AN EVIDENCE ROW AND NOT A COUNT. `--built.pages[<key>]` carries the page's `viewConfig` — its ITEMS, walked
// by `walkViewConfig` into `{name, type}` — and a data source is not an item; it lives in the page's model
// configuration, which no read this engine is given can show. An `element` or `feature` count would therefore be a
// gate that can never close on a correctly built page. The evidence mechanism is exactly the one this file already
// uses for "a deliverable no page body can prove": the verifier reads it on the stand and files a record, an
// independent judge rules on that record, and until then the row is ⚠ unverified — visible and open, never a
// silent pass.
//
// AND IT GATES PRESENCE, NOT VALUES. The engine does not carry the data source's shape (the entity it binds, its
// scope, its attribute) and R7 is that it must not. What it can honestly assert is that the artifact EXISTS and
// that whoever built it was sent to the item that defines it; checking the values is the job of the agent that
// read that item.
// `pageKey` defaults the same way `pageKeyOf` does, so the published evidence id can never come out as
// `undefined#datasource:…` — an id no caller could reproduce to file its record under.
function companionRows(feature, pageKey = "main") {
  if (feature !== FEATURE_ATTACHMENTS) return [];
  return [evidenceRow(`${pageKey}#datasource:${ATTACHMENTS_DATA_SOURCE}`,
    `Companion data source \`${ATTACHMENTS_DATA_SOURCE}\` — the \`${featureVerifyType(FEATURE_ATTACHMENTS)}\` on this page reads its records from it and lists NOTHING without it; ${GUIDANCE_POINTER}`, { deliverableId: `datasource:${ATTACHMENTS_DATA_SOURCE}` })];
}
// One gated row per standard feature, plus a second one for the two-part features. Own fn for the same reason.
// A detail Classic never placed waits for the user's approval (`detail-unplaced`): until it is answered nothing is
// built for it, so it owes no gated row.
const placed = (x) => !x.unplaced;
// A widget that is a standard feature (the Feed) is gated like one: a `feature` row is closed only by the component on
// the page, or by a decision not to build it.
function gatedFeatures(cs) {
  const own = (cs.standardFeatures || []).filter(placed);
  const named = new Set(own.map((s) => s.feature));
  const fromWidgets = (cs.widgets || []).map((w) => widgetFeature(w.widget)).filter((f) => f && !named.has(f));
  return [...own, ...fromWidgets.map((feature) => ({ feature, uiShape: "component" }))];
}
function standardFeatureRows(cs, pageKey = "main") {
  const rows = [];
  for (const s of gatedFeatures(cs)) {
    const f = s.feature || s.caption || ""; const t = featureVerifyType(f);
    if (!t || s.uiShape === "list") continue; // list-shaped features are covered by "Related lists"
    // the gated row names the component; without the route beside it the builder knows WHAT to produce
    // and not how it has to be configured, which is the whole of the reported defect. The pointer is appended only
    // for the features the guidance item covers, so a feature with its own recipe elsewhere is not sent to an item
    // that says nothing about it.
    const route = featureGuidanceId(f) ? ` — ${GUIDANCE_POINTER}` : "";
    rows.push({ deliverableId: `feature:${f}`, label: `${esc(f)} (\`${t}\`)${route}`, vk: { type: "feature", ftype: t } },
      ...companionRows(f, pageKey));
    // a two-part feature (Approvals: the module ABOVE the profile island + the list) publishes ONE
    // gated row PER HALF, same as the DCM case-progress-bar/next-steps split in `buildCoverageRows`. Before this,
    // the second half lived only in `notes` prose, and a build that added just the list read identically to one
    // that added both — twice, on the same feature, in real runs (see FEATURE_SECOND_HALF in mapping-table.mjs).
    for (const extra of featureVerifyExtraTypes(f))
      rows.push({ deliverableId: `feature:${f}:${extra}`, label: `${esc(f)} — second required component (\`${extra}\`)`, vk: { type: "feature", ftype: extra } });
  }
  return rows;
}

// A Freedom template is a platform SCHEMA NAME (package `CrtUIv2`) and they all end in `Template`. Twice on live
// runs `planMeta` carried a description instead — `"list"` once, `"BaseListPage"` the next time — and the built
// page was on `ListPageV3Template` both times, so the template row came back UNCONFIRMABLE: nothing built can
// ever match a name no stand has. The row is still emitted (the deliverable is real); it says what is wrong with
// the name it was given, in the plan, where the approver reads it.
// ONE deliverable per field, checked by the `fields` identity check narrowed to that one name. `fieldType` is the
// Type label the plan's Layout row prints; a "(not migrated)" type is closed by the engine with that label.
function fieldItemRow(o) {
  return { deliverableId: `field:${o.name}`, label: `Field \`${esc(o.name)}\``, fieldType: o.values?.typeLabel || null,
    vk: { type: "fields", n: 1, names: [o.name], item: true } };
}
// ONE deliverable per related list (a rebuilt detail or a list-shaped standard feature). A built grid carries no
// name tying it to one related list, so each row reads the page's grid count against every list the page expects.
function relatedListItemRows(cs, expDetails) {
  const keys = [...(cs.details || []).filter(placed).map((d) => ({ key: d.detailSchema || d.entity || "detail", entity: d.entity, caption: d.caption })),
    ...(cs.standardFeatures || []).filter((s) => placed(s) && s.uiShape === "list").map((s) => ({ key: s.feature || s.caption || "list", entity: null, caption: s.caption }))];
  const seen = new Map();
  const used = new Set();
  return keys.map(({ key, entity, caption }) => {
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    const base = n === 1 ? key : `${key}@${entity || n}`;
    // Unique on the page: an id already taken takes the occurrence number.
    const id = used.has(base) ? `${base}#${n}` : base;
    used.add(id);
    const captionPart = caption ? " — " + esc(caption) : "";
    return { deliverableId: `related-list:${id}`, label: `Related list \`${esc(id)}\`${captionPart}`,
      vk: { type: "details", n: expDetails, item: true } };
  });
}
// Every text the page registers: its key, its Classic value in each culture (en-US alone when the manifest carried
// no cultures) and the Classic string it came from.
function classicTexts(resources, cultures, sources) {
  return Object.keys(resources || {}).filter((k) => resources[k] != null)
    .map((k) => ({ key: k, cultures: cultures?.[k] || { "en-US": resources[k] }, source: sources?.[k] || null }));
}
// A row's text data, checked against the row's own built page.
const textsVk = (texts) => (texts.length ? { texts } : {});
function templateNameNote(name) {
  if (String(name || "").endsWith("Template")) return "";
  return " — ⚠ that is not a Freedom template schema name (they end in `Template`, e.g. `ListPageV3Template`); fix"
    + " `planMeta` and re-plan, or this row can never be confirmed against a built page";
}

function formTemplateRows(pm, result) {
  if (!pm.formTemplate) return [];
  return [{ deliverableId: "template:form", label: `Form template → \`${esc(pm.formTemplate)}\`${templateNameNote(pm.formTemplate)}`, vk: { type: "template", exp: pm.formTemplate, ...(pm.freedomExists ? { reconcile: true } : {}), ...(result.processPage && !result.processPage.object ? { parametersOnly: true } : {}) } }];
}
function buildCoverageRows(cs, pm, result, regionOf, pageKey) {
  const cover = [];
  cover.push(...formTemplateRows(pm, result));
  const fieldOps = (cs.viewConfigDiff || []).filter(isField);
  const expTabs = new Set((cs.viewConfigDiff || []).filter(isTabOp).map((o) => o.name)).size;
  const expDetails = (cs.details || []).filter(placed).length + (cs.standardFeatures || []).filter((s) => placed(s) && s.uiShape === "list").length;
  // carry the expected field NAMES (element names, not the stripped control) so the built count can match by
  // identity — a control-bound field whose built component type is outside FIELD_RE (rich-text / a lookup or
  // color variant / a future type) must still count, not spuriously undercount. NB the element name is the
  // distinct identity: several classic items can bind the SAME column (`col`, `col_2`, `col_3` — mapper emits
  // them deliberately) all sharing `control: "$col"`, so keying on the stripped control would collapse the
  // Set below and the gate could never reach ✅ for such a page. `o.name` is `col` / `col_2` — distinct and
  // identical to the built element names.
  cover.push(...fieldOps.map(fieldItemRow));
  // classic-layout removal check as its OWN row (reconcile plans only), so a base extra can be decided independently
  // without the field presence rows hiding real MISSING fields. It no-ops (✅) unless the folder is frozen classic-layout.
  // `tabs` are the plan's OWN (client-created) tab names: a built tab NOT among them is native Freedom structure the mode
  // keeps, so the fields it holds are exempt from removal (see nativeTabFieldNames).
  const planTabNames = [...new Set((cs.viewConfigDiff || []).filter(isTabOp).map((o) => o.name))];
  if (fieldOps.length && pm.freedomExists) cover.push({ deliverableId: "classic-extras", label: "No base field controls outside the plan (classic-layout removal)", vk: { type: "classic-extras", names: fieldOps.map((o) => o.name), tabs: planTabNames } });
  // Native Freedom tabs are KEPT in both modes (never auto-removed); a Freedom tab can be a reimagined analog of a Classic
  // tab the user relied on, and the names do not match, so the agent cannot tell which to drop on its own. This confirm
  // deliverable has the build agent enumerate EVERY native tab from get-page and confirm keep/remove with the user —
  // removal of any is an explicit `--decide`, never automatic. Reconcile plans only (nothing native to keep on a rebuild).
  if (pm.freedomExists) cover.push({ deliverableId: "native-tabs", label: "Native Freedom tabs kept — enumerate every native tab (get-page) and confirm keep/remove with the user; remove any only via `--decide`", vk: null });
  // A value-bound crt.ImageInput emitted through the FIELD path (an entity IMAGELOOKUP column laid out as a normal
  // field) binds via `values.value`, so `isField` (control) misses it AND it is not in `cs.images` (the generator/
  // name-detected set). Count it here too — the SAME fieldImages fold the Layout builder uses — else a page whose
  // only image is an IMAGELOOKUP-column field gets NO image vk row, `renderVerify` never runs the crt.ImageInput
  // MISSING check, and a dropped image field passes `--verify` with exit 0 (the AC2 gap).
  const imgNames = new Set((cs.images || []).map((im) => im.classic));
  const fieldImageCount = (cs.viewConfigDiff || [])
    .filter((o) => o.values?.type === "crt.ImageInput" && o.name && !imgNames.has(o.name)).length;
  const expImages = (cs.images || []).length + fieldImageCount;
  if (expImages) cover.push({ deliverableId: "images", label: `Image field${expImages === 1 ? "" : "s"} — ${expImages} expected (\`crt.ImageInput\`)`, vk: { type: "image", n: expImages } });
  // the table-emitted elements, grouped by componentType so the gate reads "2 crt.Button expected"
  // rather than one row per element. Without a vk row here they are built but ungated: `--verify` would exit 0 on a
  // page that dropped every one of them, and a builder would never fetch their documentation.
  cover.push(...tableElementRows(cs));
  // one on-stand row per CARD WIDGET: the converted+placed Freedom element is a config record not
  // derivable from get-page's component list (it depends on the migrator's ConvertCardWidgetsProcess), so it gates
  // via an explicit on-stand evidence boolean the agent supplies in `--built` (`built["cardWidget:<recordId>:<widgetKey>"]`):
  // true → Done; false → MISSING (a Failed conversion stays flagged/BLOCKED, never a hand-built substitute); absent →
  // unverified. This is what stops `--verify` exiting 0 while a card widget is still unconverted.
  // The key is scoped by BOTH recordId and widgetKey: the same widgetKey can legitimately recur under different
  // recordId's (the recordId-batching model), so keying by widgetKey alone would collapse two widgets into one gate.
  // `recordedBy: "builder"` — the ONE on-stand key that is not a stand READ: its value is what the build agent
  // observed running `ConvertCardWidgetsProcess`, and nothing on the stand answers it afterwards. reads.mjs
  // partitions on this so the read-only read-back agent is never sent after a value it cannot fetch; the row is
  // still named, as the builder's to record.
  for (const w of cs.cardWidgets || [])
    cover.push({ deliverableId: `card-widget:${w.recordId}:${w.widgetKey}`, label: `Card widget \`${esc(w.widgetKey)}\` (record \`${esc(w.recordId)}\`) — converted via \`ConvertCardWidgetsProcess\` and placed in ${regionOf(w.region)}`, vk: { type: "onstand", evidence: `cardWidget:${w.recordId}:${w.widgetKey}`, what: "converted card-widget placement check", recordedBy: "builder", miss: "the card widget was not converted/placed — a Failed conversion stays TODO/BLOCKED, never hand-built" } });
  if (expTabs) cover.push({ deliverableId: "tabs", label: `Tabs — ${expTabs} expected`, vk: { type: "tabs", n: expTabs } });
  // The Freedom component type each standard feature is GATED on — read by `hasType(vk.ftype)` in renderVerify AND
  // published as the row's verify type, so it must be a type the built page really
  // carries and the stand really resolves. It comes from the SHARED MAPPING TABLE rather than from a
  // local `FEATURE_TYPE` map — a SECOND home for the same knowledge the mapper asserted in prose, so the gate and
  // the plan could disagree about which component a feature means. The table's types are checked against the
  // component registry, which is what replaced "confirm the exact crt.* on-stand" for these rows.
  cover.push(...relatedListItemRows(cs, expDetails), ...standardFeatureRows(cs, pageKey));
  // `cs.dcmActive` (from the mapper) scopes DCM to THIS page's entity — a child edit page does not inherit the
  // parent's case, so it demands no case bar. The mapper sets it on every real changeSet; a hand-built changeSet
  // (no `dcmActive` key) falls back to the raw resolved signal, which is the unscoped main-page reading it always
  // had. On a main/typed page dcmActive tracks the resolved signal exactly, so this is unchanged for them.
  const dcmActive = cs.dcmActive ?? (result.signals?.dcm?.resolved === true && !!result.signals.dcm.present);
  if (dcmActive) {
    cover.push({ deliverableId: "dcm:bar", label: "DCM case progress bar", vk: { type: "dcm-bar" } }, { deliverableId: "dcm:next", label: "DCM Next steps", vk: { type: "dcm-next" } });
  }
  return cover;
}
// Pages checklist group — every page this migration creates (mini page is a page, not a footnote) plus the
// navigable-SECTION registration deliverable (one real run created pages but never registered the section, and a
// hand-built summary silently dropped it). Returns the rows. Extracted for Sonar CC 15.
// The `List page →` row, which ONLY the main page owns: a SUB-page (child / typed / mini) has no list page, and
// this row is unconditional (clearing `planMeta.sectionSchema` gates the `Navigable section registered` row and
// the whole `List page` group, not this one), so without the split every sub-page inherited a `<FILL: list
// template>` row it can never satisfy. Its own fn so `buildPageRows` gains no branch (Sonar CC 15).
function listPageRows(pm, opts, fill, isMain) {
  if (!isMain || opts.processPage) return [];
  const target = isExistingSection(opts) ? existingPageTarget(opts.existingSection?.listPage) : fill(pm.listTemplate, "<FILL: list template>");
  return [{ deliverableId: "page:list", label: `List page → ${target}` }];
}
// The `Form page` label. A SUB-page whose template is not a plan choice (`childTemplateChoice` returned `null`, so
  // D2 emits no `template` vk and publishes no `expectedTemplate`) must NOT render `Form page → <FILL: form template>`
// — a placeholder demanding a decision the engine has already decided there is none of, and one nothing in the run
// can ever fill. Only the MAIN page keeps the `<FILL: …>` prompt, where an unnamed template IS a real plan gap
// (and `planMetaMissing` gates it). Own fn so `buildPageRows` gains no branch (Sonar CC 15).
function formPageLabel(pm, opts, fill, isMain) {
  if (isMain && isExistingSection(opts)) return `Form page → ${existingPageTarget(opts.existingSection?.formPage)}`;
  const tpl = pm.formTemplate || opts.template;
  if (isMain || (tpl != null && String(tpl).trim() !== "")) return `Form page → ${fill(tpl, "<FILL: form template>")}`;
  return "Form page built — no template is pinned for this sub-page (the plan derived no template choice for it, so there is nothing to match against)";
}
function buildPageRows(result, opts, pm, typed, fill, isMain) {
  const pages = [...listPageRows(pm, opts, fill, isMain), ...entityRows(result), ...placementRows(opts)];
  const cs = result.changeSet || {};
  const texts = classicTexts(cs.resources, cs.resourceCultures, cs.resourceSources);
  // A typed entity builds the base form only when a bind-only type reuses it ("Shared form (base)"); that form is
  // checked, texts included, like the form page of an untyped entity.
  if (!typed.length || typed.some((t) => t.bindOnly)) pages.push({ deliverableId: "page:form", label: formPageLabel(pm, opts, fill, isMain), vk: { type: "formpage", ...textsVk(texts) } });
  // Typed forms EXIST as a gated deliverable: the per-type pages must actually be built. Not derivable from the
  // parent page's get-page → gated via on-stand evidence `built.typedFormsBuilt` (absent → unverified, not skip).
  for (const t of typed) { const ts = typedTypeSuffix(t); const bo = t.bindOnly ? " (bind by Type)" : ""; pages.push({ deliverableId: `page:typed:${t.schema}`, label: `Typed form \`${esc(t.schema)}\`${ts}${bo}`, vk: { type: "onstand", evidence: "typedFormsBuilt", what: "per-type edit-page existence check", miss: "a per-type form was not built" } }); }
  // A built typed form opens NOTHING until each Type is routed to it (Classic keeps this in per-type `SysModuleEdit`
  // rows; Freedom needs the equivalent RelatedPage binding PER Type). Without it, only one Type's form is ever
  // reached and the rest are dead schemas — a mechanical completeness deliverable, not a per-form one, so it is ONE
  // gated row for the whole typed entity (mirrors the section-registration row: built ≠ reachable). GATED via
  // on-stand evidence so an unrouted typed entity can't exit --verify with 0.
  if (typed.length) pages.push({ deliverableId: "page:typed-routing", label: `Per-type page routing — bind EACH Type's form by the Type column (the Freedom equivalent of Classic's per-type \`SysModuleEdit\` rows). Without it only one Type ever opens its form; the other ${typed.length - 1} are built but unreachable.`, vk: { type: "onstand", evidence: "typedRouting", what: "per-Type RelatedPage binding check", miss: "Types route to Classic / only one form opens" } });
  if (result.miniPage?.schema) {
    // The mini page is a build deliverable (vk mini) AND a WIRING deliverable: a built mini page is an orphan schema
    // until the section's "+ New" is bound to it (an ADD-purpose RelatedPage binding — a config record, NOT part of
    // the page body). GATED via on-stand evidence `built.miniPageWired` so an unwired mini page can't pass --verify.
    // The BUILD leg carries the mini page's OWN published key (`mini:<Schema>`, whatever `assignPageKeys` finally
    // claimed): the row resolves from `--built.pages[key]` exactly like every other page. Reading the
    // root-level `miniPageBuilt` boolean, which the keyed payload every document prescribes does not carry, would leave a
    // correctly built mini page ⚠ forever with the flat legacy field as the ONLY shape that closed it.
    // `null` when the plan never folded the mini page (no key is published for it, and none is invented here).
    pages.push(
      { deliverableId: "page:mini", label: `Mini page \`${esc(result.miniPage.schema)}\``, vk: { type: "mini", key: result.miniPage.pageKey || null } },
      { deliverableId: "page:mini-wiring", label: `Mini page wired to "+ New" — create the ADD-purpose RelatedPage binding so the section's "+ New" opens \`${esc(result.miniPage.schema)}\`; until then it is a built schema that nothing opens ("+ New" still shows the full form).`, vk: { type: "onstand", evidence: "miniPageWired", what: "add-purpose RelatedPage binding check", miss: "'+ New' still opens the full form" } },
    );
  }
  pages.push(...previewPageRows(result.previewPage, esc));
  // A `Reuse (Freedom)` child is NOT a no-op deliverable: which page a related list opens is a RelatedPage binding —
  // a config record, exactly like the mini-page "+ New" wiring — so without it the list falls back to whatever the
  // platform picks and the reuse decision is silently lost. ONE gated row for the whole set (as with typed routing),
  // so `reuseFreedomPage` cannot trade a false-red gate for a false-green close report.
  const reused = (result.childPages || []).filter((c) => typeof c.reuseFreedomPage === "string" && c.reuseFreedomPage);
  if (reused.length) pages.push(
    { deliverableId: "page:reuse-bindings", label: `Reused Freedom child pages bound (${reused.length}) — create the RelatedPage binding for each related list whose child already has a Freedom form (${reused.map((c) => "`" + esc(c.reuseFreedomPage) + "`").join(" · ")}); nothing is rebuilt, but an unbound list does not open the reused page.`, vk: { type: "onstand", evidence: "reuseBindings", what: "RelatedPage binding check per reused child list", miss: "a related list does not open the existing Freedom form" } },
    // Binding is only HALF of what reuse owes: the shipped Freedom form carries the base layout, so the client's
    // own Classic additions to that child page are absent unless reconciled. A set-level row so the aggregate
    // cannot read as "a bound list is a finished list". NO `vk` — deliberately, and for two reasons. A gated
    // `onstand` row needs a reachability evidence key or `--verify` can
    // never clear it; and the MAIN page's reconcile is ungated prose, so gating the child harder than the page it
    // is modelled on breaks the symmetry that justifies it. A vk-less row still renders "☐ confirm on-stand".
    { deliverableId: "page:reuse-reconcile", label: `Reused child pages reconciled (${reused.length}) — for each, apply the client's Classic customization delta to the reused Freedom form (or record the packages checked as carrying none), per \`${RECONCILE_REFERENCE}\`.` });
  // the approved section boundaries, stated ONCE for the whole set. A boundary child publishes NO page
  // key (see `publishUnfoldedChild`), so `--verify` can never call it
  // MISSING — which is exactly the point: it is not a deliverable of this plan. But "publishes nothing" must not
  // mean "says nothing": the reader has to see WHICH related lists deliberately keep opening a Classic card, or the
  // plan reads as if those children were forgotten. `na` (not a `vk`) so the row renders `N/A — …` in BOTH
  // `--checklist` and `--verify` instead of a `☐` that invites someone to go and close it. There is nothing to close.
  // A child that already ships a Freedom form is reused, not a boundary, exactly as its plan row says.
  const boundaries = (result.childPages || []).filter((c) => boundaryChild(c) && !isReusedChild(c));
  if (boundaries.length) pages.push({ deliverableId: "page:boundary", na: BOUNDARY_NA_REASON, label: boundaryRowLabel(boundaries), wontDoItems: boundaries.map(boundaryWontDoItem) });
  // The navigable-section deliverable, gated on the DECIDED host mode. An approved `pages-only-no-menu` run
  // ships pages without a menu entry ON PURPOSE, so emitting the row there would demand evidence for something
  // the plan decided not to do — a permanent false red. It is replaced by an explicit dropped row rather than
  // dropped silently: the reader must still see that the section is unreachable from the menu, and that this
  // was chosen. An `existing-section` run registers nothing either: its section is already in the menu. Any other
  // mode (including a plan that recorded no placement at all) keeps the gated row.
  if ((pm.sectionSchema || result.section) && !isSectionHost(opts)) pages.push(sectionRow(opts));
  return pages;
}
// The navigable-section row for the decided host mode. Only a mode that registers a section carries the gate.
function sectionRow(opts) {
  if (opts.sectionHostMode === "pages-only-no-menu") return { deliverableId: "page:section", label: "Navigable section registered — **deliberately NOT built** (`placement.sectionHost.mode = pages-only-no-menu`): the pages ship, but the section does not appear in the app menu, so they are reachable only by URL and through the object's page bindings" };
  if (isExistingSection(opts)) return { deliverableId: "page:section", label: "Navigable section — **already registered** (`placement.sectionHost.mode = existing-section`): the existing Freedom section stays in the menu as it is; nothing is registered and no workplace binding changes" };
  return { deliverableId: "page:section", label: "Navigable section registered in exactly ONE workplace — the Freedom section appears in the app menu (`create-app-section`) and is bound to a single workplace; the pages above are not reachable without it, and a registration only ADDS, so a section \"moved\" between workplaces stays in both until the old binding is removed", vk: { type: "onstand", evidence: "sectionRegistered", expectCount: 1, what: "app-menu section-registration check, counting the workplace bindings",
        // The QUERY, not just the question. The bindings live in `SysModuleInWorkplace` and that is the only read
        // that counts them: `find-app` reports the app's own schemas and is blind to a section registered over a
        // BORROWED entity, which it then reports as absent.
        query: WORKPLACE_HOWTO,
        miss: "the section is not in the menu — its pages are unreachable" } };
}
// The section-host registration rows, on the `section` page key. Each is read off the stand after the build: the
// section record (which pages it opens), the data binding that carries it, and the card it opens for add and edit.
// A card that writes data when it opens is the exception: opening it as a new record changes the stand, which the
// checks do not do on their own, so its row is a person's check that names the question and the answer behind it.
function sectionRegistrationRows(opts, result) {
  const host = hostOf(opts);
  const { reused, others } = sectionRecordSplit(host);
  const keep = others.length ? `; ${others.map(recordOwner).join(", ")} keep their pages and their package` : "";
  const code = host.code ? `, Code \`${esc(host.code)}\`` : "";
  const list = host.listPage ? ` \`${esc(host.listPage)}\`` : "";
  const record = reused
    ? `The existing section record ${recordOwner(reused)} opens the new list page${list} and \`${esc(host.formPage || "?")}\` — the user's answer to \`section-record:${esc(reused.id)}\`${keep}`
    : `A NEW section record (SysModule${code}) opens the new list page${list} and the record page \`${esc(host.formPage || "?")}\`${keep}`;
  return [
    { deliverableId: "section:record", label: record,
      vk: onstandVk("sectionRecord", "read of the section record (SysModule: SectionSchemaUId, CardSchemaUId, Code)", "the section record does not open the planned pages") },
    { deliverableId: "section:binding", label: sectionBindingLabel(host, reused, opts.targetPackage),
      vk: { ...onstandVk("sectionBinding", "read of the target package's data bindings that carry the section record and its entity row, and of every other package's binding of the same rows", "the section record is not packaged, or a row another package binds is bound again"), boundRows: true } },
    sectionCardRow(host, result),
  ];
}
// `noRecord` names what blocked the row when the stand holds no record to open: the read then records "no-record"
// and the row becomes a person's check instead of a miss.
// The add form is opened and closed without saving: a saved record is data the checks do not create.
const SECTION_CARD_ADD_AND_EDIT = "open the section, open its add form without saving it, and open an existing record";
const onstandVk = (evidence, what, miss, noRecord) => ({ type: "onstand", evidence, what, miss, ...(noRecord ? { noRecord } : {}) });
// The section card is the root page, `main`. A card that writes nothing is opened for add and edit. A card that
// writes data when it opens follows its `data-on-open:main` answer: `add` lets the checks open it as a new record
// too, `edit` opens existing records only, and `none`, an answer that records no choice, or no answer at all leaves
// the row to a person (a row with no `vk`), naming the question and its answer.
function sectionCardRow(host, result) {
  const card = `\`${esc(host.formPage || "?")}\``;
  const root = dataWritingPages(result).find((p) => p.pageKey === "main");
  if (!root) {
    return { deliverableId: "section:card", label: `${card} opens for add and edit from the section`,
      vk: onstandVk("sectionCard", SECTION_CARD_ADD_AND_EDIT, "the section opens another record page",
        "the card writes no data as it opens, and the checks do not create a record to open") };
  }
  const { id } = dataOnOpenQuestion(root);
  const q = (result?.planQuestions?.questions || []).find((x) => x.id === id);
  const basis = `\`${id}\`${q?.answer ? ", answered by " + esc(q.answer) : ", not answered yet"}`;
  const always = root.writes.some((w) => !w.addModeOnly);
  const choice = q?.answer ? q.choice : null;
  if (choice === "add") {
    return { deliverableId: "section:card", label: `${card} opens for add and edit from the section (${basis}: ${DATA_ON_OPEN_CHOICES.add})`,
      vk: onstandVk("sectionCard", SECTION_CARD_ADD_AND_EDIT, "the section opens another record page",
        `the checks create no record to open without asking (${basis})`) };
  }
  if (choice === "edit") {
    const writes = always ? "writes data every time it opens" : "writes data when it opens as a new record";
    return { deliverableId: "section:card",
      label: `${card} opens for edit from the section — add is not checked: the card ${writes} and ${basis} keeps the checks to existing records`,
      vk: onstandVk("sectionCard", "open the section and open an existing record; do not open its add form", "the section opens another record page",
        `${basis} refuses add, so the checks create no record to open`) };
  }
  const [opens, when, notOpened] = always
    ? ["add and edit", "every time it opens", "on the stand"]
    : ["edit, and for add where the answer allows it,", "when it opens as a new record", "as a new record, and an existing record to open may not be on the stand"];
  const why = choice === "none" ? "the answer keeps the checks off it" : `the checks do not open it ${notOpened}`;
  return { deliverableId: "section:card",
    label: `${card} opens for ${opens} from the section — a person's check: the card writes data ${when} (${basis}), so ${why}; the person opens it as that answer allows` };
}
// What the registration's data binding carries. A row another package's binding already carries (the re-pointed
// record, the object's entity row) stays in that package: binding it again makes two packages carry one row, and the
// one installed last decides it, so the target package depends on the owner instead.
const otherOwner = (row, target) => (row && typeof row.package === "string" && row.package.trim() && row.package !== target ? row.package : null);
function sectionBindingLabel(host, reused, targetPackage) {
  const target = `\`${esc(targetPackage || "?")}\``;
  // One row as the label says it: kept in the package that binds it, or carried by the target package.
  const part = (row, ownedText, boundText) => {
    const owner = otherOwner(row, targetPackage);
    return owner ? `${ownedText} \`${esc(row.id || "?")}\` stays in the binding of \`${esc(owner)}\` (not bound again — ${target} depends on \`${esc(owner)}\`)` : boundText;
  };
  const record = part(reused, "The re-pointed section record", `The section record travels in a data binding of ${target}`);
  const row = host.entityRow;
  const entity = part(row, "its entity row", row ? `with its entity row \`${esc(row.id || "?")}\`` : "with its entity row");
  return `${record}; ${entity}; no row another package's binding carries is bound into ${target}`;
}
// List-page contents checklist rows (columns / quick filters / section actions). Returns the rows. Extracted for CC.
// `result.miniPage` is gated on the SAME `isMain` flag the Form/List split already threads: D3 clears a sub-page's
// `planMeta.sectionSchema`/`listTemplate`, but that only covers the first disjunct — a sub-page that folds its OWN
// mini page still satisfied the third one and emitted a whole `List page` group (List columns / quick filters /
// section actions) for a page that has no list page at all.
// The list page's OWN published key. It is no node in the page tree — the section's list page is minted by
// `create-app-section`, not folded from a classic edit-page bundle — so the key is reserved here rather than claimed
// by `assignPageKeys`. It is a page key ONLY when the run emits gated list rows.
export const LIST_PAGE_KEY = "list";
// ONE list-page row. Every list-page deliverable carries a `vk`: a row with none renders `☐ confirm on-stand` and
// can never be closed, which is what makes a page's contents unverifiable.
//
// WHICH mechanism a row gets is decided by whether the built page can answer it, never by convenience:
//   · columns and quick filters are IN the page body, so they are MEASURED off it (`listcolumns` / `listfilter`),
//     exactly like a form-page field row — see `resolveListColumnsVk` / `resolveQuickFilterVk`;
//   · a command-bar action and a ROW action are NOT: a command-bar action's Freedom container stays unresolved while
//     the section view `diff` goes unfolded, and a row action's Freedom element name is not predictable here at all,
//     so neither has an identity to match and BOTH keep an EVIDENCE row (D7) — a filed record plus a judge verdict,
//     the mechanism for claims a page body genuinely cannot settle.
// The split is mechanical, not editorial: a kind listed in `LIST_ROW_VK` is measured and EVERY other kind falls
// through to an evidence row, so this comment must be read as naming the table below, never as a second opinion
// about it. Closing a body-answerable row on a filed record would let a build agent's own claim stand in for the page.
const LIST_ROW_VK = {
  columns: (n, names, columns) => ({ type: "listcolumns", n, names, columns }),
  filter: (n, names) => ({ type: "listfilter", n, names }),
};
// The measured kinds, published so a test can DERIVE which kinds are evidence rows. Prose that restates the split
// instead of reading it from here is a second copy, and a copy is what drifts.
export const LIST_MEASURED_KINDS = Object.keys(LIST_ROW_VK);
function listRow(label, kind, item, n, names, columns) {
  const make = LIST_ROW_VK[kind];
  return {
    deliverableId: kind === "columns" ? "list-columns" : `list-${kind}:${item}`,
    label,
    vk: make ? make(n, names, columns) : { type: "evidence", id: `${LIST_PAGE_KEY}#listpage:${kind}:${item}`, requires: [...EVIDENCE_REQUIRES] },
    list: { kind, item, n, names },
  };
}
// One command-bar action's checklist row. The label carries the metadata; the item stays the bare name because it
// keys the evidence id.
function listActionRow(a) {
  const bits = [a.caption ? `caption \`${esc(a.caption)}\`` : null,
    a.condition ? `conditional: \`${esc(a.condition)}\`` : null,
    a.icon ? `icon \`${esc(a.icon)}\`` : null,
    a.parent ? `under \`${esc(a.parent)}\`` : null,
    a.package ? `from \`${esc(a.package)}\`` : null].filter(Boolean);
  const detail = bits.length ? ` (${bits.join(" · ")})` : "";
  return listRow(`Command-bar action — \`${esc(a.name)}\`${detail}`, "action", a.name, 1, [a.name]);
}
function buildListItems(pm, section, result, isMain) {
  if (!(pm.sectionSchema || section || (isMain && result.miniPage))) return [];
  const lcs = result.listChangeSet;
  const cols = lcs?.columns || [];
  const filters = lcs?.quickFilters || [];
  const actions = lcs?.commandBarActions || [];
  // One row per ACTUAL element, not one row per concern: a single "List columns" row could be closed while half the
  // columns were missing, and it named none of them, so nothing said WHICH columns the built page must carry.
  const items = cols.length
    ? [listRow(`List columns — ${cols.length} expected (${cols.map((c) => esc(c.name)).join(" · ")})`, "columns", "set",
        cols.length, cols.map((c) => c.name), cols.map((c) => ({ name: c.name, code: c.code })))]
    : [{ deliverableId: "list-columns", label: "List columns" }];   // unresolved ⇒ nothing to gate; the spec's ⚠ line carries the question
  for (const f of filters) items.push(listRow(`Quick filter — \`${esc(f.name)}\` on ${esc(f.column || "?")}`, "filter", f.name, 1, [f.name]));
  for (const a of actions) items.push(listActionRow(a));
  // A row action is an EVIDENCE row for the same reason a command-bar action is, and more strongly: its Freedom
  // element name is not predictable here, so there is no identity to match against the built page.
  for (const ra of lcs?.rowActions || []) {
    const cond = ra.condition ? ` (conditional: \`${esc(ra.condition)}\`)` : "";
    items.push(listRow(`Row action — \`${esc(ra.name)}\`${cond}`, "rowaction", ra.name, 1, [ra.name]));
  }
  // the list page's OWN template, mirroring the Form-template row above (`vk: { type:
  // "template", ... }`, resolved by the shared `resolveTemplateVk`). Before this row a plan/built mismatch (e.g.
  // `ListPageV2FreedomTemplate` planned, `ListPageV3Template` actually built) surfaced only as free-text inside a
  // judge rejection — nothing machine-checked it. Added ONLY when the list page is ALREADY gated by another row
  // (`items.some((r) => r.vk)`, computed above `--` never on `pm.listTemplate` alone): a plan with nothing else
  // resolved for the list page must stay UNGATED (withholding a page nobody builds must not publish an
  // unclosable `list` unit), and adding a template-only vk here would flip that decision by itself. This row lives
  // in `listRows`, gated on `LIST_PAGE_KEY`, so `ctx.page` resolves to `built.pages["list"]`, never `main`'s.
  if (pm.listTemplate && items.some((r) => r.vk)) {
    items.unshift({ deliverableId: "page:list-template", label: `List template → \`${esc(pm.listTemplate)}\`${templateNameNote(pm.listTemplate)}`, vk: { type: "template", exp: pm.listTemplate } });
  }
  return items;
}
// ONE checklist group, stamped with the page it belongs to. `pageKey` stays RAW on the group and on every row —
// it is the machine identity (it keys the built-page map and the evidence ids), and an `esc`d id would be
// unreproducible for the caller that has to supply the evidence under it. Only the RENDERED title is escaped:
// that is where a stand-derived entity/schema name reaches the Markdown. The main page is NOT prefixed, so the
// existing single-page tables read exactly as before.
// ONE page's groups, or all of them when no scope is asked for.
export function scopeGroups(groups, pageKey) {
  if (pageKey == null || pageKey === "") return groups;
  return (groups || []).filter((g) => g.pageKey === pageKey);
}
// The Classic columns a handler's validators guard (`validates`) or the entities its queries read (`queries`), its
// caller's too for a folded helper: what a configuration port of the row must match on the built page.
function portTargetsField(key, h, caller) {
  const all = [...new Set([...(h[key] || []), ...(caller?.[key] || [])])];
  return all.length ? { [key]: all } : {};
}
// ONE row per handler. A helper the plan folded under a caller says so, or the row reads as a demand for its own
// Freedom artifact. Shared by every page kind: two renderings of one stub list would disagree about what is built.
function handlerStubRows(cs) {
  // Rows follow the fold order: a folded helper comes after its caller, with only its own chain between them.
  const { ordered } = foldByCaller(cs.handlerStubs || []);
  // each handler row carries a `handler` vk resolved against `--built.pages[k].handlers` (the page's
  // handler source, verbatim from get-page). A Freedom port rarely keeps the Classic method NAME, so the vk also
  // publishes the method's TRIGGERS (the attribute whose change ran it, the control it was bound to) and, for a
  // helper folded under a caller, the caller's — a handler branching on that trigger is the port.
  const stubByName = new Map((cs.handlerStubs || []).map((h) => [h.sourceMethod, h]));
  const rootTrigger = (t) => (t?.kind === "internal" ? t.rootTrigger : t);
  return ordered.map(({ stub: h, parent }) => {
    // Composed, not exclusive: a folded helper the list analyzer already read is still already read.
    const unfolded = h.listMapped ? ` (${LIST_MAPPED_TARGET})` : "";
    const note = (parent ? ` (ported with \`${esc(parent)}\`)` : "") + unfolded;
    const own = (h.triggers || []).map(rootTrigger).filter(Boolean);
    const caller = parent ? stubByName.get(parent) : null;
    const viaParent = (caller?.triggers || []).map(rootTrigger).filter(Boolean);
    return { deliverableId: methodId(h.sourceMethod), label: `Handler — \`${esc(h.sourceMethod)}\`` + note, ...cardField(h), ...writesField(h),
      ...(h.dormant ? { dormant: true } : {}),
      vk: { type: "handler", method: h.sourceMethod, parent: parent || null, triggers: [...own, ...viaParent], category: h.category || null,
        ...portTargetsField("validates", h, caller), ...portTargetsField("queries", h, caller) } };
  });
}
// The attributes a handler's own body sets (`this.set("X", …)`), as a raw list on the row: a split is refused
// when it places a page's `[attribute-virtual] X` after a handler writing X. It sits BESIDE `vk`, never in it —
// the row digest reads `vk`, and a write list inside it would mark every recorded handler task as changed.
// Absent when the method sets nothing, so such a row is exactly what it was.
function writesField(h) {
  const writes = h.evidence?.writesAttrs || [];
  return writes.length ? { writesAttrs: [...writes] } : {};
}
// The primary behaviour card a row's `Described in` cites, as a raw id on the row: the task cut keeps rows citing
// one card in one task. Absent when the row cites no primary card; a body card alone joins no rows.
// The row's behaviour card: its id (what a split keys a row by) and its content — what the item does, the use case
// and the acceptance criteria — so the task card can hand the writer the card itself instead of a pointer into the
// agent-written part file it came from.
function cardField(x) {
  const d = x.describedIn;
  if (!d?.card) return {};
  const behaviour = { card: d.card, ac: d.ac || [], whatItDoes: d.whatItDoes || null, useCase: d.useCase || null };
  return { card: d.card, behaviour };
}
// A section method the list analyzer already read: its effect is in the positioned list ops, so the row records
// it and must NOT ask for a second build. Same shape as the folded-helper note beside it.
const LIST_MAPPED_TARGET = "already mapped into the list page's own ops";
// One row per imperative member, same sharing rule.
// `opts.declaredModuleRows` (the form page): the project's declared modules get their rows even when the Classic page
// has no `module-dep` member at all — an empty or inert define() list is the page most likely to need them.
function memberWorklistRows(cs, opts = {}) {
  const members = (cs.needsDecision || []).filter((n) => MEMBER_WORKLIST_KINDS.has(n.kind));
  const rows = members
    // a virtual attribute is on the built page's `viewModelConfig.attributes` (`vmattr` vk); the `module-dep`
    // aggregate splits into one checked row per declared project module (see moduleDepRows).
    .flatMap((d) => {
      const label = `[${esc(d.kind)}] ${esc(d.item)}`;
      const deliverableId = memberId(d);
      if (d.kind === "attribute-virtual") return [{ deliverableId, label, ...cardField(d), vk: { type: "vmattr", name: d.item } }];
      if (d.kind === "module-dep") return moduleDepRows(d, opts.projectConventions, opts.requiredModules);
      return [{ deliverableId, label, ...cardField(d) }];
    });
  if (opts.declaredModuleRows && !members.some((d) => d.kind === "module-dep")) rows.push(...moduleDepRows(null, opts.projectConventions, opts.requiredModules));
  return rows;
}
// The declared constants modules a page's record ids map to (`AbConstants.Status.New` → `AbConstants`): the plan
// tells the builder to write those ids as `Module.Path`, so the page imports the module.
function requiredModulesOf(recordIds, conventions) {
  const declared = conventions?.constantsModules || [];
  const paths = (recordIds || []).flatMap((r) => r.paths || []);
  return new Set(declared.filter((m) => paths.some((p) => p === m || p.startsWith(m + "."))));
}
// The Classic page's define() dependencies (`d`, the `module-dep` member; null when the page has none), split by the
// project's conventions. A helper or constants module the conventions declare is a real dependency of the Freedom
// page too — Freedom pages import client-unit modules through SCHEMA_DEPS — so one the Classic page imported, or
// one the plan maps this page's record ids to (`required`), gets its own CHECKED row: `--verify` closes it when the
// built page imports the module, or a decision records why this page does not need it. Any other declared module
// gets an informational row. The
// per-module rows carry their own id (`module-dep:project:<Module>`), never one the aggregate could also hold, so a
// status recorded against the aggregate cannot close a checked row.
function moduleDepRows(d, conventions, required = new Set()) {
  let deps = [];
  if (d) deps = Array.isArray(d.modules) ? d.modules : String(d.item).split(",").map((x) => x.trim()).filter(Boolean);
  const role = new Map([
    ...(conventions?.helperModules || []).map((m) => [m, "helper module"]),
    ...(conventions?.constantsModules || []).map((m) => [m, "constants module"]),
  ]);
  const card = d ? cardField(d) : {};
  const rows = [];
  for (const [m, kind] of role) {
    const deliverableId = `module-dep:project:${m}`;
    if (deps.includes(m)) rows.push({ deliverableId, label: `[module-dep] ${esc(m)} — project ${kind}: import it in the page's SCHEMA_DEPS`, ...card, vk: { type: "moduledep", module: m } });
    else if (required.has(m)) rows.push({ deliverableId, label: `[module-dep] ${esc(m)} — project ${kind}: the plan maps this page's record ids to it, import it in the page's SCHEMA_DEPS`, ...card, vk: { type: "moduledep", module: m } });
    // Nothing on the Classic page says this page needs it, so it cannot block; the builder learns of it from the
    // task's conventions block.
    else rows.push({ deliverableId, label: `[module-dep] ${esc(m)} — project ${kind}, not in the Classic page's define() dependencies`, ...card,
      info: "declared in projectConventions; import it in SCHEMA_DEPS only if the Freedom page uses its ids or helpers" });
  }
  if (!d) return rows;
  // The aggregate keeps its OWN id (`memberId(d)`, every dependency), always: the plan's member line and a
  // `deliverableStatus` entry recorded before the split both address the row by it, also when every dependency
  // is a declared module.
  const rest = deps.filter((m) => !role.has(m));
  rows.push(rest.length
    ? { deliverableId: memberId(d), label: `[module-dep] ${esc(rest.join(", "))}`, ...card,
      info: "Classic define() dependencies outside the project's declared helper and constants modules — their contribution is carried by the handlers and rules that used them" }
    : { deliverableId: memberId(d), label: `[module-dep] ${esc(d.item)}`, ...card,
      info: "every Classic define() dependency here is a declared project module — each has its own row" });
  return rows;
}
// The section's imperative work, built by the SAME two row builders as the form page's. Both titles name the
// scope: on a withheld `list` key these ride the form page's key, where one title would be one identity for two
// different row sets.
function sectionLogicGroups(listCs, key, ctx = {}) {
  const cs = listCs || {};
  const out = [];
  const methods = handlerStubRows(cs);
  if (methods.length) out.push(pageGroup(key, "List — Custom methods", methods, ctx));
  const members = memberWorklistRows(cs, ctx);
  if (members.length) out.push(pageGroup(key, "List — Other declared logic worklist", members, ctx));
  return out;
}
// ---- deliverable status ----
// Every deliverable row carries `deliverableId`, its id on its page: the item's kind and name (`method:init`,
// `card-action:Print`, `field:Owner`, `page:section`), never label text or a count. `<pageKey>#<deliverableId>` addresses it
// from `manifest.deliverableStatus`.
export const statusKey = (pageKey, deliverableId) => `${pageKey}#${deliverableId}`;
export const methodId = (name) => `method:${name}`;
export const memberId = (d) => `${d.kind}:${d.item}`;
export const cardActionId = (name) => `card-action:${name}`;
export const childPageId = (c) => `child-page:${c.via || c.entity}`;
export const NATIVE_CARD_ACTIONS_ID = "card-actions:native";
export const STATUS_WONT_DO = "wont-do";
export const STATUS_BUILD = "build";
// One business-rule target attribute the user accepted as built another way (in code, as an entity rule), on their
// own decision: `<pageKey>#business-rule:<Attribute>` → `{ status: "built-elsewhere", decision: "D<N>" }`. The
// page's rule row stops counting that attribute as missing; whether the other build meets the decision is judged
// against the decision itself, not here.
export const STATUS_BUILT_ELSEWHERE = "built-elsewhere";
export const RULE_ATTR_PREFIX = "business-rule:";
export const ruleAttrId = (attr) => `${RULE_ATTR_PREFIX}${attr}`;
// The kinds of `manifest.deliverableStatus` issue; `related` lists the deliverables that need a status of their own.
export const STATUS_ISSUE = Object.freeze({ unknownId: "unknown-id", status: "status", engineClosed: "engine-closed", decision: "decision", related: "related", twice: "twice", otherPage: "other-page" });
export const isReusedChild = (c) => typeof c?.reuseFreedomPage === "string" && !!c.reuseFreedomPage;
// The context a status is resolved in: the run's opts (the manifest entries, `isChildPage`, the host mode, the
// decisions.md titles) plus the on-stand signals.
function statusCtx(result, opts) {
  return { ...opts, signals: result?.signals ?? opts?.signals, decisionProvenance: opts?.decisionProvenance ?? result?.decisionProvenance };
}
const CHILD_ACTION_REASON = "standard card action on a child edit page — the page has no section-level menu and the template ships its own controls";
const PAGES_ONLY_REASON = "`placement.sectionHost.mode = pages-only-no-menu` — no section is registered, so no section entry or list page is built";
// The engine's own "nothing to build" conclusions. Each reads the verdict the plan text is rendered from.
function cardActionReason(row, ctx) {
  const v = row.action ? cardActionVerdict(row.action, ctx.signals, ctx) : null;
  if (v?.kind === "absent") return v.reason;
  if (v?.kind === "child" || (row.deliverableId === NATIVE_CARD_ACTIONS_ID && ctx.isChildPage)) return CHILD_ACTION_REASON;
  return null;
}
function childPageReason(row) {
  if (!row.child || row.child.pageRows) return null;
  const meta = childScopeMeta(row.child);
  return meta.closed ? (meta.reason || meta.target) : null;
}
const EXISTING_SECTION_REASON = "`placement.sectionHost.mode = existing-section` — the section and its pages already exist; nothing is registered and each page keeps its own template";
const EXISTING_SECTION_IDS = new Set(["page:section", "page:list-template"]);
// The main form page's template row closes too; a child or mini page under the same run is still built on its
// own template.
function existingSectionReason(row, ctx) {
  if (!isExistingSection(ctx)) return null;
  const mainFormTemplate = row.deliverableId === "template:form" && (row.pageKey ?? "main") === "main";
  return EXISTING_SECTION_IDS.has(row.deliverableId) || mainFormTemplate ? EXISTING_SECTION_REASON : null;
}
const PAGES_ONLY_IDS = new Set(["page:section", "page:list-template", "page:list-not-built", "list-columns"]);
function pagesOnlyReason(row, ctx) {
  if (ctx.sectionHostMode !== "pages-only-no-menu" || !row.deliverableId) return null;
  return PAGES_ONLY_IDS.has(row.deliverableId) || /^list-(filter|action|rowaction):/.test(row.deliverableId) ? PAGES_ONLY_REASON : null;
}
function fieldReason(row) {
  return SECRET_TYPE_LABELS.has(row.fieldType) ? `${row.fieldType} — a hashed or encrypted column has no Freedom field that renders its value` : null;
}
export function engineStatusReason(row, ctx = {}) {
  return cardActionReason(row, ctx) || childPageReason(row) || pagesOnlyReason(row, ctx) || existingSectionReason(row, ctx) || fieldReason(row);
}
export const DORMANT_REASON = "dormant: no trigger, no caller and no reference in this page's Classic schemas";
// The engine's SOFT conclusions: closed by default, but a person's `build` (or `wont-do`) entry decides instead.
// A dormant method is one — the analysis can be wrong about what starts a method, and the person who knows the
// page can say so; a hashed column cannot be rendered whoever asks, so that stays a hard conclusion above.
function softStatusReason(row) {
  return row.dormant ? DORMANT_REASON : null;
}
// THE status of one deliverable: the engine's hard conclusion (`not-applicable`, with its reason), else the
// person's manifest entry (`wont-do` with its D<N>, or an explicit `build`), else the engine's soft conclusion,
// else null — build as planned.
export function deliverableStatusOf(pageKey, row, ctx = {}) {
  if (row.na) return { kind: "not-applicable", reason: row.na };
  const reason = engineStatusReason(row, ctx);
  if (reason) return { kind: "not-applicable", reason };
  // an alias is read first: a withheld feature's `feature:<Feature>` before its confirm id (the `withheldIds` order)
  const entry = [...(row.aliasIds || []), row.deliverableId].filter(Boolean)
    .map((id) => ctx.deliverableStatus?.[statusKey(pageKey, id)]).find(isStatusEntry);
  if (entry) return { kind: entry.status, decision: entry.decision || null };
  // `dropsWith`: the deliverables whose Won't do closes this row too (the one it exists for, the question that drops
  // it). Their `build` does not build the row, which is why they are not aliases.
  const dropped = (row.dropsWith || []).map((id) => ctx.deliverableStatus?.[statusKey(pageKey, id)]).find((e) => e?.status === STATUS_WONT_DO);
  if (dropped) return { kind: STATUS_WONT_DO, decision: dropped.decision || null };
  const soft = softStatusReason(row);
  return soft ? { kind: "not-applicable", reason: soft } : null;
}
const isStatusEntry = (e) => e?.status === STATUS_WONT_DO || e?.status === STATUS_BUILD;
// A closed status as plan text: `**Won't do** — D6: <title>` or `**Won't do** — <engine reason>`.
function statusText(st, ctx) {
  return `**Won't do** — ${statusReason(st, ctx)}`;
}
// Why a deliverable is closed: the engine's reason, or `D6: <title>`.
function statusReason(st, ctx) {
  if (st.kind === "not-applicable") return st.reason;
  return `${esc(st.decision || "?")}: ${esc(ctx?.decisions?.get?.(st.decision) || "?")}`;
}
// The status text for a deliverable's own plan line, or null when it is built. The line is recorded as printed,
// so the end-of-plan list names only the closed deliverables that have no line.
function lineStatus(pageKey, row, ctx) {
  const st = deliverableStatusOf(pageKey, row, ctx);
  if (!st || st.kind === STATUS_BUILD) return null;
  ctx?.printedStatus?.add(statusKey(pageKey, row.deliverableId));
  return statusText(st, ctx);
}
// Applies the status to one row, in the one place every row passes through: an engine conclusion becomes `na`
// (the cut pre-fills it `not-applicable`), a manifest entry rides as `status` beside `vk` for the cut to write.
function withStatus(r, pageKey, ctx) {
  if (r.na) return r;
  const st = deliverableStatusOf(pageKey, r, ctx);
  if (!st) return r;
  return st.kind === "not-applicable" ? { ...r, na: st.reason } : { ...r, status: { kind: st.kind, decision: st.decision } };
}
// "Won't do" at the end of the plan: every closed deliverable whose own line did not already say so. Rendered from
// the root run's `opts.planGroups`; a run without them renders no list.
// The decisions that drop nothing are not listed: the plan's Adjustments states each decision once.
const WONT_DO_INTRO = "> What this migration leaves out, and why. The code after each item is its reference in the migration files.";
function renderWontDoList(opts) {
  if (!opts.planGroups) return [];
  const printed = opts.printedStatus || new Set();
  const rows = opts.planGroups.flatMap((g) => g.rows
    .filter((r) => (r.na || r.status?.kind === STATUS_WONT_DO) && !printed.has(statusKey(g.pageKey, r.deliverableId)))
    .flatMap((r) => wontDoLines(g.pageKey, r, opts)));
  if (!rows.length) return [];
  return ["", "### Won't do", "", WONT_DO_INTRO, "", ...rows, ""];
}
// One closed deliverable in plain words: what is left out, then why, then its key. A row that stands for several
// items (the section boundaries) carries one sentence per item as `wontDoItems`.
function wontDoLines(pageKey, r, ctx) {
  const key = ` (\`${esc(statusKey(pageKey, r.deliverableId))}\`)`;
  if (r.wontDoItems?.length) return r.wontDoItems.map((item) => `- ${item}${key}`);
  return [`- ${r.label.split(" — ")[0]} — ${wontDoReason(r.na ? { kind: "not-applicable", reason: r.na } : r.status, ctx)}${key}`];
}
function wontDoReason(st, ctx) {
  if (st.kind === "not-applicable") return st.reason;
  return `decided in ${statusReason(st, ctx)}`;
}
// The plan's closing section: what builders take from the plan besides its scope. Builders' task files carry the
// conventions block of their own (`conventionsTaskLines`).
export const TECHNICAL_DETAILS_HEADING = "### Technical details";
export const TECHNICAL_DETAILS_LINE = /^### Technical details[ \t]*$/m;
// The agent's section of the plan: the engine never renders this heading.
export const ADJUSTMENTS_HEADING = /^#{2,3}[ \t]+Adjustments\b/m;
// Agent text appended after Technical details: an Adjustments heading or a numbered item, neither of which the
// engine renders there.
const LATE_ADJUSTMENT = /^(?:#{2,3}[ \t]+Adjustments\b|\d+\.[ \t]+\*\*)/m;
// The plan's Adjustments: the section from its heading to the Technical details heading, plus whatever the agent
// appended after Technical details. Led by an Adjustments heading, so it is found again once carried.
export function adjustmentsSection(text) {
  const s = String(text || "");
  const at = s.search(ADJUSTMENTS_HEADING);
  const tech = s.search(TECHNICAL_DETAILS_LINE);
  const end = tech < 0 ? s.length : tech;
  const head = at >= 0 && at < end ? s.slice(at, end).trimEnd() : "";
  const tail = s.slice(end);
  const late = tail.search(LATE_ADJUSTMENT);
  const parts = [head, late < 0 ? "" : tail.slice(late).trimEnd()].filter(Boolean);
  if (!parts.length) return "";
  return ADJUSTMENTS_HEADING.test(parts[0]) && parts[0].search(ADJUSTMENTS_HEADING) === 0
    ? parts.join("\n\n") : ["### Adjustments", ...parts].join("\n\n");
}
const TECHNICAL_DETAILS_INTRO = "> Reference data for the people and agents who build the pages: the naming the project already uses, and where each record id the pages need is kept. Nothing here is a scope decision.";
function technicalDetailsLines(conventions, recordIds) {
  return ["", TECHNICAL_DETAILS_HEADING, "", TECHNICAL_DETAILS_INTRO, "", ...conventionsPlanLines(conventions, recordIds, esc)];
}
function pageGroup(pageKey, title, rows, ctx = {}) {
  return {
    title: pageKey === "main" ? title : `${esc(pageKey)} · ${title}`,
    // The group's own name, with no page prefix and no escaping. `title` is for RENDERING and a sub-page's is
    // prefixed with an escaped key, so a consumer that needs to recognise the group (`tasks.mjs` orders its build
    // phases by it) would otherwise have to unpick that prefix — many-to-one, and wrong for any key `esc` alters.
    baseTitle: title,
    pageKey,
    rows: rows.map((r) => withStatus({ ...r, pageKey }, pageKey, ctx)),
  };
}
// EVIDENCE ROWS (D7). A deliverable that no page body can prove — the page-DESIGN pass, an imperative member, a
// ⚠ Confirm item — is closed by an evidence RECORD plus an independent judge verdict, not by prose in the Evidence
// cell. The record is looked up by an id the ENGINE derives and publishes; the agent never invents one. Keep this
// list complete — an id missing here reads to a builder as an id that does not exist, so it never gets filed.
// SIX shapes:
//   `<pageKey>#quality-gates`            — the singleton per-page row (one per published page key)
//   `<pageKey>#directive:D<N>`           — one per user directive whose scope names the page
//                                          (see `directiveRows`)
//   `<pageKey>#confirm:<kind>:<item>`    — one per ⚠ Confirm worklist item
//   `<pageKey>#childpage`                — an unfolded child page (see `unresolvedChildGroups` below)
//   `list#listpage:<kind>:<item>`        — one per list-page deliverable: `columns:set`, `filter:<name>`,
//                                          `action:<name>` (see `listRow`; `<pageKey>` is always `list`)
//   `<pageKey>#datasource:<name>`        — a data source the page's components read from, which the
//                                          page BODY cannot show (it is not a view item). Emitted by
//                                          `companionRows`
// Built from the RAW `pageKey` / `d.kind` / `d.item`, never from the rendered label: labels pass through `esc`, so
// a caption carrying a backtick or a pipe would yield an id the caller could not reproduce to file its evidence
// under. `requires` is the UI gate for "this record is complete" and rides on the row so the checklist can carry it.
export const EVIDENCE_REQUIRES = ["referencePage", "components"];
// `vkExtra` rides straight onto `vk` (never onto the outer row) — a `part` discriminator belongs there so
// two DIFFERENT rows can share the SAME evidence id (see `qualityGateRows`) without the resolver losing which half
// it is answering for. `allowNoDiff` rides the same way, so a row that accepts "diffed and found already
// compliant" can say so without spreading the concession onto `EVIDENCE_REQUIRES` generally.
function evidenceRow(id, label, extra = {}, vkExtra = {}) {
  return { label, id, ...extra, vk: { type: "evidence", id, requires: EVIDENCE_REQUIRES, ...vkExtra } };
}
// The ⚠ Confirm worklist — the same items as the Confirm section (kinds without a section of their own). Removals are not
// decisions. Own fn so `checklistGroups` gains no branch of its own (Sonar CC 15).
// The RAW `kind`/`item` ride on the ROW (not on the `vk`, which is the resolvers' input): the checklist
// row carries them next to the id so a builder reads the decision it must resolve without re-parsing an id —
// and without `esc`, which is a rendering transform and would not round-trip.
function confirmWorklistRows(pageKey, cs) {
  return (cs.needsDecision || [])
    .filter((nn) => !SHOWN_ELSEWHERE.has(nn.kind) && !SHOWN_IN_TABLE_CONFIRM_KINDS.has(nn.kind))
    .map((d) => evidenceRow(`${pageKey}#confirm:${d.kind}:${d.item}`, `[${esc(d.kind)}] ${esc(d.item)}`,
      { deliverableId: `confirm:${d.kind}:${d.item}`, confirm: { kind: d.kind, item: d.item }, ...cardField(d), ...featureAlias(d),
        ...(d.dropsWith ? { dropsWith: d.dropsWith } : {}) }));
}
// The page a withheld feature's decision is read on. A nested fold is mapped before the root walk claims its page
// key, so the fold hands it its base key (`statusPageKey`: `typed:<Schema>`, `mini:<Schema>`, `child:<Entity>`);
// without one there is nothing to read, never another page's entry.
export const withheldPageKey = (opts) => opts.statusPageKey || opts.pageKey || (isNestedFold(opts) ? null : "main");
// The entry on THIS page for the first of `ids` that has one, with the key it was read on.
export function withheldFeatureStatus(map, ids, pageKey) {
  if (!pageKey) return null;
  for (const id of ids) {
    const key = statusKey(pageKey, id);
    if (isStatusEntry(map?.[key])) return { status: map[key].status, decision: map[key].decision || null, key };
  }
  return null;
}
// The confirm row answers to the Layout row's `feature:<Feature>` too, so one entry closes both. `decidedBy` is the
// key the mapper read that entry on, checked against the key the row is finally published under.
function featureAlias(d) {
  if (d.kind !== FEATURE_UNAVAILABLE || !d.feature) return {};
  return { aliasIds: [withheldFeatureId(d.feature)], ...(d.decidedBy ? { decidedBy: d.decidedBy } : {}) };
}
// Quality gates — ALWAYS present, one per page. See the label for what it demands. It is an evidence row, never a vk-less `skip`
// row: visible, tallied in nothing, closable by asserting it in prose — which is exactly how "native components →
// style parity is inherent" waved it through. It is now an EVIDENCE row: it closes only on a filed record naming
// the reference page + the components checked AND a judge that found that record convincing.
//
// TWO rows, ONE id. "A record was filed naming the reference page + components" and "an independent
// judge found that record convincing" are different facts (a run that did the design work and a run that skipped
// it must not read identically), so each gets its OWN row/status via the `part` discriminator on `vk` — but they
// still file under the SAME `${pageKey}#quality-gates` id: the filing contract
// (the migration skill's steps 7/8) names ONE id
// per page, and splitting the id itself would be a build-agent-facing contract change this ticket does not need.
// `evidenceRows`/`evidenceIds` below dedupe by id so exactly one id is published per page.
function qualityGateRows(pageKey) {
  const id = `${pageKey}#quality-gates`;
  // `allowNoDiff`: the ONLY evidence kind where "diffed and found nothing to fix" is a real outcome —
  // a `#confirm`/`#childpage`/list-page record proves something was BUILT, which an empty answer never can, so
  // the concession stays scoped to this row and is not spread onto `EVIDENCE_REQUIRES` generally. It applies to
  // BOTH halves below: the FILED half is what accepts the empty `components` + `noChangesReason` shape, and the
  // JUDGED half needs it too — not to close on it (that row closes on the judge verdict), but so its "not judged
  // yet" wording doesn't call a valid no-diff record incomplete while it waits for a judge to look at it.
  const base = "`creatio-ui-guidelines` skill invoked on EVERY built page — the mandatory UI page-DESIGN pass. **DONE only if you actually invoked the `creatio-ui-guidelines` skill on EACH page this migration creates** (list page · form page · mini page · every typed page · every child page) AND fixed its findings. Evidence MUST name the skill and list the exact pages it ran on. **NOT acceptance — do NOT mark this done with any of:** \"native components / native containers used\", \"style parity is inherent\", \"looks fine\", \"template handles it\", or running it on only some pages; a dense/overloaded layout is a REQUIRED fix (or a decision to raise), never \"refine if desired\". A page diffed and found ALREADY compliant is a valid pass too — file it with an empty `components` list and a `noChangesReason` naming what was compared, never with a vague `components` list padded to look non-empty. NB: this is the UI **page-creation** guideline specifically — not the clio build `get-guidance` contracts you read to write the schema.";
  return [
    evidenceRow(id, `${base} **This row: the design pass RAN** — a record naming the reference page and the components checked was filed under \`${esc(id)}\`.`, { deliverableId: "quality:ran" }, { part: "filed", allowNoDiff: true }),
    evidenceRow(id, `${base} **This row: the design pass was INDEPENDENTLY JUDGED** — a separate reviewer found the filed record convincing. A record nobody reviewed does not close this row, even when the row above is ✅.`, { deliverableId: "quality:judged" }, { part: "judged", allowNoDiff: true }),
  ];
}
// PAGE CODE. A page is built by one task after another, each a fresh context, and the measured failure of that
// shape is code nobody owns: the same helper pasted into every handler by each writer, one handler grown past a
// few hundred lines, requests declared and never sent. The writer owns the page's code and reads the code map
// (codemap.mjs) before it writes; this row is where the build is held to it. It closes on the built page's handler
// source, so it needs no stand call beyond the read-back, and a deliberate exception is a `D<N>` decision like any
// other row (`--decide D<N> --wont-do`).
// The label names no limit, so a decision recorded on the row survives a changed limit.
function pageCodeRows(opts) {
  return [{ deliverableId: "page-code", label: "Page code — no function longer than clio's page lint allows, no helper declared twice on the page, no request declared but never sent",
    vk: { type: "pagecode", ...qualityRunOf(opts) } }];
}
// What the Page code and Code quality rows measure the run against, and the one cache key of that measurement, so
// both kinds of row read the same lint of the run.
function qualityRunOf(opts) {
  const constantsGuids = opts.constantsGuids || [];
  const externalModules = externalModulesOf(opts);
  const createdModules = [...new Set(opts.createdModules || [])];
  return { constantsGuids, externalModules, createdModules, acceptedImports: opts.acceptedImports || [],
    runKey: qualityRunKey(constantsGuids, externalModules, createdModules) };
}
// The run's lint as one set of Page code / Code quality rows measures it (`qualityRunOf`).
const qualityRun = (root, run) => runQualityOf(root, run.constantsGuids, run.externalModules, run.runKey, run.createdModules);
// The modules the code rows do not follow into: the project's declared helper and constants modules, existing code
// the run did not write. Every other module a built page imports is read back and held to the same rules.
function externalModulesOf(opts) {
  const c = opts.projectConventions;
  return [...new Set([...(c?.helperModules || []), ...(c?.constantsModules || [])].filter((m) => typeof m === "string"))];
}
// Whether the read-back filed a module's source under `--built.modules`.
export const isFiledModule = (built, name) => typeof entryObject(built)?.modules?.[name] === "string";
// The `Unreadable import:` records (`opts.unreadableImports`) whose module the read-back did not file and the run did
// not write: a filed module is measured like any other, and a module the run created (`Module created:`, or a page's
// own `<PageSchema>Module`) is the run's code, read back and measured whatever a task wrote about it. Each record keeps
// the page of the task that wrote it (`pageKey`); `acceptedGapOf` applies it to that page's unread imports only.
function acceptedImportsOf(opts, root) {
  const pages = root?.pages && typeof root.pages === "object" ? Object.values(root.pages) : [root];
  const own = new Set([...(opts.createdModules || []),
    ...pages.map((p) => p?.schemaName).filter((s) => typeof s === "string").map((s) => s + "Module")]);
  return (opts.unreadableImports || []).filter((r) => !isFiledModule(root, r.name) && !own.has(r.name));
}
// A page's lint with the imports a build task of this page recorded as unreadable taken off its unread list, and
// those records. A record written by a whole-run task (`pageKey` "run") speaks for every page. A module the page does
// not import, or imports and the read-back filed, is never on the list, so a record naming it takes nothing off.
function acceptedGapOf(page, accepted, pageKey) {
  const unread = page?.unreadModules || [];
  const mine = new Map(accepted.filter((r) => r.pageKey === pageKey || r.pageKey === "run").map((r) => [r.name, r]));
  const taken = unread.filter((n) => mine.has(n)).map((n) => mine.get(n));
  return taken.length ? { page: { ...page, unreadModules: unread.filter((n) => !mine.has(n)) }, taken } : { page, taken };
}
// A row whose only gap is an accepted unreadable import: its code was not measured, so the row is a person's check,
// never a pass. Its own mark keeps it apart from a Code quality note (`rowKindOf`), so the result report lists it
// under Check manually and the run stays ◐ PARTIAL until a `D<N>` decision on the row records the check.
export const ACCEPTED_IMPORT_MARK = "☐ confirm unreadable import";
function acceptedImportCell(taken, noted = []) {
  const what = taken.map((r) => `${codeList([r.name])} (${esc(r.reason)}; recorded in \`${esc(String(r.file || ""))}\`)`).join(", ");
  return [ACCEPTED_IMPORT_MARK, `${what} recorded as an import \`get-page\` cannot return, so its code was not measured — check the reason and the module on the stand, then record a \`D<N>\` decision on this row`
    + (noted.length ? `; ${noted.length} noted in the code measured so far: ${listQualityFindings(noted)}` : ""), "skip"];
}
// What a page's imported modules owe the code rows: a module the read-back did not file cannot be measured.
const MODULE_READ_HINT = "`get-page` each one and copy its `.clio-pages/<Module>/body.js` to `reads/modules/<Module>.js`, then re-run"
  + " — a module that is existing project code, not written by this run, goes in `projectConventions.helperModules` instead;"
  + " one `get-page` cannot return (a platform module, a module's resources schema) is recorded in the task's `## Notes`"
  + " as `Unreadable import: <Module> — <why>`: never remove the import, or paste the value it gives, to clear this";
const codeList = (names) => names.map((n) => "`" + esc(String(n)) + "`").join(", ");
// What a page's imported modules leave unmeasured: one not filed, or one filed that does not parse. Null when neither.
const READ_BACK_MODULES = {
  missing: `the read-back did not file — ${MODULE_READ_HINT}`,
  fileOf: (n) => "`reads/modules/" + esc(n) + ".js`",
  reparse: "re-copy the module's `.clio-pages/<Module>/body.js` whole, then re-run",
};
const moduleGapText = (run) => moduleGapTextOf(run, READ_BACK_MODULES, esc);
// PACKAGE PLACEMENT (D5). Emitted ONLY when the expected package is known: with no `targetPackage` there is nothing
// to compare against, and a row that can never resolve would turn every `renderVerify(res, {}, …)` call into a
// permanently-unverified run. Own fn so `buildPageRows` gains no branch of its own (Sonar CC 15).
// THE OBJECT THE PAGE SITS ON (the migration's whole point). A Classic→Freedom migration is a new PRESENTATION of
// data that already exists: the Freedom page must be bound to the SAME entity the Classic page was, so the
// customer's records stay where they are. A page built on a fresh object is not a migration — it is an empty new
// section that happens to look right.
//
// This row exists because that invariant had NO machine check at all, and the omission was measured: `create-app`
// mints its own stub entity for a new application and binds its starter pages to THAT, and a real run got 13 units
// deep with `main`'s pages sitting on a one-column stub. Every other gate was satisfied, because nothing anywhere
// compared the built page's entity against the Classic one — `--built` did not even record it. The failure was
// caught only because a build agent volunteered a proposal about it, which is exactly the kind of luck a machine
// gate exists to replace.
//
// `result.entity` is THIS page's own Classic entity: each sub-page is its own `runMigration` result, so a child's
// row gets the child's entity rather than the parent's. `"?"` means the merged chain never named one — nothing to
// compare against, so no row (the same rule `placementRows` follows for a missing target package).
//
// A PROCESS PAGE built on a process template has no object: a business process opens it with page parameters and reads
// them back. Whatever entity the merged chain names is inherited, not the page's, so the row asks for the opposite — no
// primary data source, the fields bound to the process parameters. A process page that shows a record keeps this row.
function entityRows(result) {
  if (result?.processPage && !result.processPage.object) return [processParametersRow(result.processPage)];
  const ent = typeof result?.entity === "string" ? result.entity.trim() : "";
  if (!ent || ent === "?") return [];
  return [{
    deliverableId: "page:entity",
    label: `Bound to the EXISTING object \`${esc(ent)}\` — a migration re-presents data that already exists; a page on a new object migrates nothing and the customer's records stay behind`,
    vk: { type: "entity", exp: ent },
  }];
}
function processParametersRow(info) {
  const params = info.parameters || [];
  const named = params.length ? ` (${params.map((p) => "`" + esc(p) + "`").join(", ")})` : "";
  return {
    deliverableId: "page:process-parameters",
    label: `Bound to the process parameters${named}, not to an object — a process page has no primary data source; its fields keep the parameter names the process maps`,
    vk: { type: "processparams", parameters: params },
  };
}
function placementRows(opts) {
  const pkg = opts.targetPackage;
  if (typeof pkg !== "string" || pkg.trim() === "") return [];
  return [{
    deliverableId: "page:placement",
    label: `Package placement → \`${esc(pkg)}\` — the built page must live in the target package (a page saved into the wrong package ships nothing to the customer's app)`,
    vk: { type: "placement", exp: pkg },
  }];
}
// A child the fold did NOT rebuild because the child entity ALREADY has a shipped Freedom page. There is no page
// to build, but WHICH page the related list opens is a RelatedPage binding — a config record — so the key is
// published with that one gated row rather than dropped: a published page key with no gated row is a hole by
// construction (the whole point of this ticket is that a child page could be absent and `--verify` still exit 0).
// TWO rows, because reuse owes two different things: WHICH page the list opens (a RelatedPage binding), and
// whether that page carries what the client had (the shipped Freedom form has the BASE layout, never the client's
// own Classic additions). Reuse skips the fold, so neither is machine-derivable from this plan.
export function reuseChildGroups(pageKey, c, ctx = {}) {
  return [pageGroup(pageKey, "Pages", [{
    deliverableId: "page:reuse",
    label: `Reused Freedom page \`${esc(c.reuseFreedomPage)}\` for \`${esc(c.entity)}\` — opened by detail "${esc(c.via)}". Nothing is rebuilt here, but the related list does not open it until the RelatedPage binding exists.`,
    vk: { type: "onstand", evidence: "reuseBindings", what: "RelatedPage binding check for this reused child list", miss: "the related list does not open the existing Freedom form" },
  }, {
    // Ungated on purpose — see the set-level row in checklistGroups for why (no registered reachability key, and
    // the MAIN-page reconcile it mirrors is ungated too). Renders "☐ confirm on-stand"; does not block `--verify`.
    deliverableId: "page:reuse-reconcile",
    label: `Client's Classic customizations on the \`${esc(c.entity)}\` child page reconciled onto \`${esc(c.reuseFreedomPage)}\` (or the packages checked recorded as carrying none) — per \`${RECONCILE_REFERENCE}\`.`,
  }], ctx)];
}
// A child page that is a REAL deliverable (a Classic edit page exists, or its existence was never verified) but
// whose Classic source was not folded, so not one of its deliverables can be derived from the plan. It still
// publishes its key — with TWO gated rows, because one is not enough here.
// The `childpage` vk is the STRUCTURAL half: it asks only "does this key yield any component at all", and
// `walkViewConfig` counts a node as a component when it carries a `name` OR a `type` — so a one-key JSON object
// (`{"viewConfig":{"name":"x"}}`) closes it. Every OTHER published key also carries the `#quality-gates` evidence
// row, which needs a filed record AND an independent judge verdict; this key had no evidence row at all, so it was
// the one published key a builder could close by typing a literal. It gets its own evidence id in the same
// namespace (D3: every published key carries a row that cannot be closed by nothing).
export function unresolvedChildGroups(pageKey, c, ctx = {}) {
  return [pageGroup(pageKey, "Pages", [
    {
      deliverableId: "page:child",
      label: `Child page for \`${esc(c.entity)}\` — opened by detail "${esc(c.via)}". Its Classic source was NOT folded into this plan, so no deliverable of it is machine-derivable: confirm on-stand what was built for it.`,
      vk: { type: "childpage" },
    },
    evidenceRow(`${pageKey}#childpage`, `Child page \`${esc(c.entity)}\` — evidence of what was actually built. Nothing about this page is derivable from the plan, so the structural row above can only ask whether the key returned ANY component. File the record naming the reference page and the components you built (\`${EVIDENCE_REQUIRES.join("` + `")}\`), and have the judge review it — a page nobody described is not a built page.`, { deliverableId: "page:child-evidence" }),
  ], ctx)];
}

// ---- child page wiring ----
// A child page this plan BUILDS opens from nothing until the related list is wired to it: which page a list's
// Add and open-record use is the child entity's RelatedPage add-on, a config record in the target package, not
// part of either page body. So every built child owes a wiring row on the page that holds its related list.
// Three answers, decided once and shared by the plan line and the checklist row so the two cannot disagree:
//   · "wire" — a Freedom page is built for this child: it was folded, or its Classic page exists and still has to
//     be folded (that page is built all the same);
//   · "none" — an inline-editable list: the related list IS the editing UI, there is no form page to open;
//   · null   — nothing is built here: a reused Freedom form (bound by its own `reuseBindings` row), an approved
//     section boundary, a cycle, a verified "no page", an empty fold, or a child that publishes no page key.
function childWiringKind(c) {
  if (!c?.pageRows || isReusedChild(c) || boundaryChild(c)) return null;
  if (c.formless === "inline-grid") return "none";
  if (c.formless) return null;
  return c.spec || (typeof c.editPage === "string" && c.editPage) ? "wire" : null;
}
const CHILD_WIRING_NONE = "no page to wire — an inline-editable related list: its rows are edited in the list itself, so Add and open-record open no separate form page";
const childWiringId = (c) => `child-page-wiring:${c.via || c.entity}`;
// The add-on is per object AND per package, so its read is keyed by the child entity: two related lists that open
// one entity read one add-on.
const relatedPageEvidenceKey = (entity) => `relatedPage:${entity}`;
// What the plan can name about the page at plan time. The Freedom schema name is chosen at build time, so the
// plan names the page by its key, its template and the Classic page it replaces; `--verify` reads the real name
// off `pages[<key>].schemaName`.
function childWiringPageText(c) {
  const choice = c.fieldCount == null ? null : childTemplateChoice(c.fieldCount, c.hasTabs, c.nDetails);
  const tpl = CHILD_TEMPLATE_SCHEMA[choice];
  const classic = c.resolvedFrom || (typeof c.editPage === "string" ? c.editPage : "");
  const parts = [tpl ? `on \`${esc(tpl)}\`` : "", classic ? `replacing Classic \`${esc(classic)}\`` : ""].filter(Boolean);
  const detail = parts.length ? ` (${parts.join(", ")})` : "";
  return `the rebuilt child page \`${esc(c.pageKey)}\`${detail}`;
}
const relatedPageQuery = (entity, pkg) =>
  `\`get-related-page-addon\` (through \`clio-run\`) with \`entity-schema-name\` = \`${esc(entity)}\` and \`package-name\` = ${pkg ? "`" + esc(pkg) + "`" : "the plan's target package"}`;
function childWiringLabel(c, pkg) {
  const where = pkg ? `in \`${esc(pkg)}\`` : "in the target package";
  return `Related list "${esc(c.via)}" opens ${childWiringPageText(c)} on Add and on open-record — the RelatedPage add-on for \`${esc(c.entity)}\` ${where} names that page as its default (and as its add page, when it has a separate one); until then the list opens nothing built here. The add-on is object-wide: move an existing default or add entry naming another page only on the user's answer.`;
}
function childWiringRow(c, pkg) {
  const kind = childWiringKind(c);
  if (kind === "none") return { deliverableId: childWiringId(c), na: CHILD_WIRING_NONE, label: `Related list "${esc(c.via)}" — \`${esc(c.entity)}\`` };
  if (kind !== "wire") return null;
  return {
    deliverableId: childWiringId(c),
    label: childWiringLabel(c, pkg),
    vk: { type: "relatedpage", evidence: relatedPageEvidenceKey(c.entity), entity: c.entity, package: pkg || null, childKey: c.pageKey,
      what: `RelatedPage add-on read for \`${esc(c.entity)}\``, query: relatedPageQuery(c.entity, pkg) },
  };
}
// The ⚠ Confirm item a wired child owes when its Classic edit page stays the object's edit card. This run never
// writes `SysModuleEdit`, so once the add-on names the rebuilt page the related list opens Freedom while every other
// entry point to the object (its section, a lookup, a link) still opens the Classic card: an object-wide state the
// user has to accept before the build, not a note a builder files after it. One item per object.
export const MIXED_NAVIGATION = "mixed-navigation";
export function mixedNavigationDecisions(childs) {
  const out = new Map();
  for (const c of childs || []) {
    const classic = c?.resolvedFrom || (typeof c?.editPage === "string" ? c.editPage : null);
    if (!c?.entity || !classic || out.has(c.entity) || childWiringKind(c) !== "wire") continue;
    out.set(c.entity, { kind: MIXED_NAVIGATION, item: c.entity,
      reason: `${c.entity}'s edit card in SysModuleEdit stays the Classic ${classic}, and this run never writes SysModuleEdit. `
        + "Once the RelatedPage add-on names the rebuilt page, the related list opens the Freedom page while the section, "
        + `lookups and every other entry point to ${c.entity} still open the Classic card. Ask the user whether to keep `
        + "that mixed navigation (they switch the card themselves if not) and record their answer as its own D<N>, "
        + `with the line Approves: mixed-navigation:${c.entity} when they keep it, before `
        + "the binding row is built; without that answer the binding row is recorded not built, needs-decision" });
  }
  return [...out.values()];
}
// The rows for THIS page's related lists. Each page renders its own children, so a grandchild's row sits on the
// child page that holds its list.
function childWiringRows(childs, opts = {}) {
  return (childs || []).map((c) => childWiringRow(c, opts.targetPackage)).filter(Boolean);
}
// The plan's own statement of the same row, under the child's heading in `### Child page mappings`. `sharers` is
// every page key of the tree that wires the same entity; more than one means the rows cannot all close.
function childWiringPlanLines(c, pkg, sharers = []) {
  const kind = childWiringKind(c);
  if (kind === "none") return [`> **Wiring:** ${CHILD_WIRING_NONE}.`];
  if (kind !== "wire") return [];
  const lines = [`> **Wiring:** ${childWiringLabel(c, pkg)} Closed by \`--verify\` from the stand read ${relatedPageQuery(c.entity, pkg)}.`];
  if (sharers.length > 1) lines.push(`> ⚠ **Wiring conflict:** ${sharers.length} different pages, rebuilt or reused, are to open for \`${esc(c.entity)}\` (${sharers.map((k) => "`" + esc(k) + "`").join(", ")}), and its RelatedPage add-on names ONE default page — so at most one of their binding rows can close. Decide which page the add-on opens; the other rows stay ❌ until a person records an answer for them.`);
  return lines;
}
// Entity → the distinct pages its add-on is asked to open, over the whole child tree: each rebuilt page by its key,
// and a reused Freedom form by its name, since its own binding row sets the same add-on. One physical page reached
// twice (a shared child) counts once.
function sharedWiringEntities(childs, out = new Map(), seen = new Set()) {
  for (const c of childs || []) {
    const id = c?.pageDedupeId || c?.pageKey;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const page = childWiringKind(c) === "wire" ? c.pageKey : (isReusedChild(c) && c.reuseFreedomPage) || null;
    if (page) out.set(c.entity, [...(out.get(c.entity) || []), page]);
    sharedWiringEntities(c.childPages, out, seen);
  }
  return out;
}
// Splice in the rows every sub-page attached at fold time. Child pages RECURSIVELY — a grandchild is a
// first-class page, and the depth-1 `.map` this replaces gave it no row at all — then typed pages and the mini
// page. DEDUPE by resolved page identity: the run-global memo hands the SAME `res` to every parent referencing
// one page (diamond sharing), so a shared child reached along two paths would otherwise be spliced, and tallied,
// twice. Recursion only descends into a page taken for the FIRST time, so a diamond cannot re-walk its subtree.
// The WALK is over NODES, and the row splice is a projection of it — one traversal, so the key set the checklist
// publishes and the keys stamped on the spliced rows cannot drift apart (they are the same nodes, in the same
// order, deduped by the same `pageDedupeId`).
// Exported so `--spec --page <key>` resolves a key through the SAME walk that publishes it. Looking only
// at `result.childPages` / `typedPages` / `miniPage` — one level — while this walk recurses, so every GRANDCHILD
// was a published, scheduled build unit whose slice the CLI said did not exist. Two traversals, two answers about
// the same tree; now there is one.
export function subPageNodes(result, seen = new Set(), out = []) {
  for (const c of result.childPages || []) if (takeSubPage(c, seen, out)) subPageNodes(c, seen, out);
  for (const t of result.typedPages || []) takeSubPage(t, seen, out);
  takeSubPage(result.miniPage, seen, out);
  return out;
}

// THE PAGE TREE as the plan names it: the root form page (`main`, its node the result itself) and every sub-page node,
// `[{ pageKey, label, node }]`. Every per-page section of the plan walks this one list, so they name a page the same way.
export function pageTree(result) {
  const root = { pageKey: "main", label: `${result?.entity || "?"} form page`, node: result };
  return [root, ...subPageNodes(result || {}).map((n) => ({ pageKey: n.pageKey, label: n.schema || n.entity || n.pageKey, node: n }))];
}
// The pages carrying a non-empty per-page list the mapper found: the root form page keeps it on its ChangeSet, a
// sub-page on its node (`carryPageFacts` in migrate.mjs). `{ pageKey, label, found }`.
const pagesWithFact = (result, field) => pageTree(result).map(({ pageKey, label, node }) => ({ pageKey, label,
  found: (node === result ? result?.changeSet : node)?.[field] || [] })).filter((p) => p.found.length);
// THE PAGES THAT WRITE DATA WHEN THEY OPEN, over the whole page tree: the root form page (`main`) and
// every sub-page node, each with the writes `writesOnOpen` in mapper.mjs found from its open hooks. One walk, so the
// plan, the task files and the result report name the same pages. `{ pageKey, label, writes }`, empty for none.
const dataWritingMemo = new WeakMap();   // one walk per result: every task file of a run asks for the same list
export function dataWritingPages(result) {
  if (result && dataWritingMemo.has(result)) return dataWritingMemo.get(result);
  const pages = pagesWithFact(result, "writesOnOpen").map(({ pageKey, label, found }) => ({ pageKey, label, writes: found }));
  if (result && typeof result === "object") dataWritingMemo.set(result, pages);
  return pages;
}
// THE CLASSIC BASE TABS THE RUN LEAVES BEHIND, over the whole page tree: `{ pageKey, tabs }`, empty for none. A tab
// whose component is on the built page is not left behind.
export function pagesWithBaseTabsLeft(result, built) {
  return pagesWithFact(result, "baseTabsNotMigrated").map(({ pageKey, found }) => {
    const onPage = new Set(pageOpsOf(pageEntryOf(built || {}, pageKey)).map((o) => o.type));
    return { pageKey, tabs: found.filter((t) => !onPage.has(layoutWidgetType(t))) };
  }).filter((p) => p.tabs.length);
}
// One write as a plan reads it: when it runs, the call chain from the open hook, and what it writes.
export function dataWriteText(w) {
  const what = w.writes.map((x) => (x.target ? `\`${esc(x.target)}\` (\`${esc(x.call)}\`)` : `\`${esc(x.call)}\``)).join(", ");
  const when = w.addModeOnly ? "in add mode (a new record)" : "every time it opens, in edit mode too";
  return `${when}: \`${esc(w.path.join(" → "))}\` writes ${what}`;
}
// One bullet per write of each page: the plan and the task files list them the same way.
export const dataWriteBullets = (pages, indent = "") =>
  pages.flatMap((p) => p.writes.map((w) => `${indent}- **${esc(p.label)}** (\`${esc(p.pageKey)}\`) — ${dataWriteText(w)}`));
// A COUNTER TAKEN IN THE BROWSER: a page that, while it opens, writes a system setting (the `XLastNumber` idiom) or
// asks the number generator for the next value. Ported as it is, every add-form open consumes a number and a user
// without the right to change system settings gets none, so the build rule moves it to the save, on the server.
const COUNTER_CALL_RX = /(?:^|\.)post(?:Personal)?SysSettingsValue$|(?:^|\.)getIncrement(?:Code|Number|Value)\w*$/;
export const counterPages = (pages) => (pages || []).filter((p) => p.writes.some((w) => w.writes.some((x) => COUNTER_CALL_RX.test(x.call))));
// What one such page takes as its number: the system settings and generator calls of its counter writes, and no other
// data it writes on open.
export const counterTargets = (page) => [...new Set((page?.writes || []).flatMap((w) => w.writes
  .filter((x) => COUNTER_CALL_RX.test(x.call)).map((x) => x.target || x.call)))];
export const COUNTER_KEPT_FIELD = "Client counter kept:";
export const COUNTER_RULE = "the number is taken when the record is SAVED, on the server — the column's platform"
  + " autonumbering where the stand offers it, an entity event or business process on insert, or a configuration"
  + " service that runs with the rights it needs — and the card shows it after the save. Never port it as a browser"
  + " write of a system setting or a counter: every add-form open would consume a number, and a user without the right"
  + " to change system settings would get none.";
// The plan section. Nothing for a run without such a page, so an ordinary plan reads exactly as before.
function dataWritingPlanLines(pages) {
  if (!pages.length) return [];
  const counters = counterPages(pages);
  return ["### Pages that write data when opened", "",
    "⚠ Opening these pages changes data on the stand. Every browser check — the browser-question probe, `page-smoke`,"
      + " a builder's check — opens them only in EDIT mode on an existing record (`page-smoke` with `record-id`)."
      + " An add-mode check needs the user's consent for that page, the values below recorded before it, and what"
      + " changed written as a `Stand data changed:` line in `worklog.md`; the migration result lists it."
      + " A page that writes every time it opens is not opened at all without that consent.", "",
    ...dataWriteBullets(pages), "",
    ...(counters.length ? [
      `**Build rule — a number taken on open (${counters.map((p) => "`" + esc(p.pageKey) + "`").join(", ")}):** ${COUNTER_RULE}`
        + " How the number is taken is the user's call, asked before approval as `numbering:<page key>`; record an answer that keeps the Classic counter also as"
        + ` \`${COUNTER_KEPT_FIELD} <page key> (user: "<their words>")\` in \`worklog.md\`.`, ""] : [])];
}
// THE DASHBOARDS SHOWN INSIDE A PAGE (plan-detectors.mjs `cardDashboardRows`): a Classic page that loads a dashboards
// module from its code shows dashboards its body never names. One row per dashboard, with who Classic shows it to and the
// question that decides it; a page discovery has not read yet is a row of its own. Nothing for a run without such a page.
const audienceText = (r) => {
  if (r.unread) return "⛔ not read yet — record them in `manifest.cardDashboards`";
  return esc(audienceOf(r.rights)) || "⛔ rights not recorded";
};
function cardDashboardPlanLines(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  return ["### Dashboards shown inside pages", "",
    "> A Freedom record page has no dashboards module: each dashboard below is carried as the user answers its questions, and its widgets are shown to whoever the rights answer names.", "",
    "| Page | Dashboard | Loaded by | Shown in Classic to | Questions |", "| --- | --- | --- | --- | --- |",
    ...rows.map(cardDashboardRow), ""];
}
const codeSpan = (x) => "`" + esc(x) + "`";
function cardDashboardRow(r) {
  const dashboard = r.unread ? "—" : `${esc(r.caption)} (${codeSpan(r.id)})`;
  const questions = r.unread ? "—" : [CARD_DASHBOARDS_PREFIX + r.pageKey, DASHBOARD_RIGHTS_PREFIX + r.id].map(codeSpan).join(", ");
  return `| ${codeSpan(r.pageKey)} | ${dashboard} | ${r.modules.map(codeSpan).join(", ")} | ${audienceText(r)} | ${questions} |`;
}
// Dedupe on the FINAL `pageKey` (D1), not on `pageDedupeId`. The two agree only because `assignPageKeys` has
// already guaranteed one key per physical page; keying the splice on the KEY is what makes that guarantee load-
// bearing — two nodes that ever ended up sharing a key would otherwise be spliced twice, inflating the tallies and
// emitting a duplicate `buildOrder` entry against a truncated expectation.
function takeSubPage(node, seen, out) {
  const key = node?.pageKey;
  if (!key || !node.pageRows || seen.has(key)) return false;
  seen.add(key);
  out.push(node);
  return true;
}
// GLOBAL page-key assignment (D1) — run over the WHOLE tree from the root, in the same order and with the same
// dedupe as the row splice. The fold can only see ONE sibling list, but a page key is a GLOBAL identifier: it keys
// `--built.pages`, the evidence ids, the checklist groups and the verify ctx cache. Two DIFFERENT physical child pages
// under DIFFERENT parents that share an entity name both produced `child:<Entity>`, so ONE supplied viewConfig
// closed BOTH pages' rows and a page that was never built reached exit 0.
// So: the first claimant of a base key keeps it; any later node with a DIFFERENT `pageDedupeId` gets its
// disambiguator appended (the resolved schema / reused page / detail), then a numeric suffix if that still
// collides. The SAME physical page reached twice (a diamond) is NOT a collision — it is aliased onto the key
// already assigned and its subtree is not re-walked. Idempotent across repeated calls: every claim is re-derived
// from the immutable `pageKeyBase`, never from the mutated `pageKey`.
function claimPageKey(claimed, base, alt) {
  if (!claimed.has(base)) return base;
  const withAlt = alt ? `${base}@${alt}` : base;
  if (withAlt !== base && !claimed.has(withAlt)) return withAlt;
  let n = 2;
  while (claimed.has(`${withAlt}#${n}`)) n++;
  return `${withAlt}#${n}`;
}
// Re-render this node's rows under its final key. The factory rebuilds a fresh array of fresh row objects, so the
// re-render cannot alias anything the previous render handed out.
function setPageKey(node, key) {
  if (node.pageKey === key) return;
  node.pageKey = key;
  if (typeof node.pageRowsFor === "function") node.pageRows = node.pageRowsFor(key);
}
function assignOnePageKey(node, claimed, byDedupe) {
  const id = node?.pageDedupeId;
  const base = node?.pageKeyBase || node?.pageKey;
  if (!id || !base) return false;
  if (byDedupe.has(id)) { setPageKey(node, byDedupe.get(id)); return false; }
  const key = claimPageKey(claimed, base, node.pageKeyAlt);
  claimed.set(key, id);
  byDedupe.set(id, key);
  setPageKey(node, key);
  return true;
}
// A node's rows name its children's page keys (the wiring rows do), and they are rendered when the node's own key
// is claimed — BEFORE its children claim theirs. A child that then lands on a key other than its base one would
// leave the parent's rows pointing at a key nobody publishes, so the parent re-renders once its children settle.
function rerenderIfChildKeyMoved(node) {
  const moved = (node.childPages || []).some((g) => g?.pageRows && g.pageKeyBase && g.pageKey !== g.pageKeyBase);
  if (moved && typeof node.pageRowsFor === "function") node.pageRows = node.pageRowsFor(node.pageKey);
}
function assignPageKeys(result, claimed = new Map(), byDedupe = new Map()) {
  for (const c of result.childPages || []) {
    if (!assignOnePageKey(c, claimed, byDedupe)) continue;
    assignPageKeys(c, claimed, byDedupe);
    rerenderIfChildKeyMoved(c);
  }
  for (const t of result.typedPages || []) assignOnePageKey(t, claimed, byDedupe);
  assignOnePageKey(result.miniPage, claimed, byDedupe);
  return result;
}
function subPageGroups(result) {
  const out = [];
  for (const node of subPageNodes(result)) out.push(...(node.pageRows || []));
  return out;
}
// The page these rows belong to, and the ROOT-only tree splice. Both are own fns so `checklistGroups` gains no
// branch of its own (Sonar CC 15 — this file's rule is that new behaviour arrives as helpers, never as an `if`
// inside the two row assemblers).
function pageKeyOf(opts) { return opts.pageKey || "main"; }
function rootSubPageGroups(result, isMain) { return isMain ? subPageGroups(result) : []; }
// Page keys are claimed by the ROOT run only — a sub-page render sees one branch and would claim keys against a
// half-empty map. Its own fn so `checklistGroups` gains no branch of its own (Sonar CC 15).
function rootAssignPageKeys(result, isMain) { if (isMain) assignPageKeys(result); }
// `opts.pageKey` (default `"main"`) is the page these rows belong to — every group and every row carries it, so a
// count derived from THIS page's ChangeSet can never be closed by another page's components. Each per-page helper
// is handed this page's own `cs`; in particular `regionResolver` is rebuilt per call (it closes over the diff it
// was built from, so the main page's instance would return garbage region labels for a child's fields).
// The delivery row is emitted for EVERY run, both directions. Conditioned on "something is packaged" it
// silently disappeared whenever an item's shape was wrong, and `--verify` then exited 0 having checked
// nothing at all.
function buildDashboardRows(result, opts) {
  const sd = result.signals?.dashboards;
  if (sd?.resolved !== true || !sd.present) return [];
  const items = dashboardItems(sd);
  const d = dashboardDecisions(items);
  const moving = d.packaged.length + d.standOnly.length;
  // Every dashboard deliberately left behind: nothing to build, migrate or verify. The decision itself is
  // still visible — the plan's signal lines name each one.
  if (!moving && !d.unrecorded.length) return [];
  const target = opts?.targetPackage ? String(opts.targetPackage) : "";
  const pkg = target ? "`" + esc(target) + "`" : "the run's target package";
  // What the gate compares the migrator's log against: every dashboard the plan is moving, and where to.
  const expect = [
    ...d.packaged.map((e) => ({ id: e.id, caption: e.name, pkg: target })),
    ...d.standOnly.map((e) => ({ id: e.id, caption: e.name, pkg: "" })),
  ];
  const skipped = d.skipped.length ? `, ${d.skipped.length} left behind by recorded decision` : "";
  const bareStrings = d.unrecorded.length ? ` ⚠ ${d.unrecorded.length} item(s) are written as bare strings — rewrite each as \`{ id, caption, sourcePackage? }\`; as they stand they carry no id, so nothing can migrate or check them.` : "";
  return [
    { deliverableId: "dashboards:element", label: "Dashboards element on the Freedom list page (`crt.Dashboards`) — the migration TARGET; without it `MigrateDashboardsProcess` has nowhere to write. `ListPageV3Template` ships it as `Dashboards` under `DashboardsContainer` (INHERITED — it shows up in the list page's own ops as a type-less `merge` on that name, not as a `crt.Dashboards` insert); on any other list template ADD the Dashboards tab + container + element to that same page.", vk: { type: "feature", ftype: "crt.Dashboards", byName: "Dashboards", viaTpl: "ListPageV3Template" } },
    { deliverableId: "dashboards:migrated", label: `Dashboards migrated — ${moving} of ${items.length} classic dashboard(s) moved by \`MigrateDashboardsProcess\`${skipped}.`, vk: { type: "dashboards", check: "migrated", expect } },
    { deliverableId: "dashboards:partials", label: "No unresolved partial migration — the migrator reports `Partially migrated` for a dashboard it created but could not finish (a widget it could not convert, rights it could not bind). Taking one as it stands is the USER's decision: this row asserts only that each was shown to them and answered, never that nothing was missing.", vk: { type: "dashboards", check: "partials", expect } },
    { deliverableId: "dashboards:delivery", label: `Delivery as planned — ${d.packaged.length} dashboard(s) must land in ${pkg} and ${d.standOnly.length} as user-level schema(s), exactly as the approved plan splits them. Read each back in the store its decision names: absence from \`SysSchema\` is not absence when the decision was stand-only.${bareStrings}`, vk: { type: "dashboards", check: "delivery", expect, unrecorded: d.unrecorded.length } },
  ];
}
// Process/Print and every custom `getActions` item each get their own row; only the template's own view controls (the
// table's card-action rows) fold into the native row. A custom action such as `calculateSaaSMetrics` is not shipped
// by any template, so folding it there would read a correct page as missing it.
const TEMPLATE_CARD_ACTIONS = knownCardActions();
// The standard Print / Run-process controls name no specific action, so the platform request they fire is their
// evidence. Matched by exact name: a custom hint that merely contains "print" or "process" (`printContract`) still
// needs its own element.
const REQUEST_OF_CARD_ACTION = new Map([
  ["PrintButton", "crt.PrintablesRequest"],
  ["ProcessButton", "crt.RunBusinessProcessRequest"],
  ["RunProcess", "crt.RunBusinessProcessRequest"],
]);
// The plan builds nothing for the page view-options control, so the native row does not ask the page to show one.
const UNBUILT_NATIVE_CARD_ACTIONS = new Set(["ViewOptionsButton"]);
function buildCardActionRows(cs) {
  const acts = cs.cardActions || [];
  const isNative = (a) => TEMPLATE_CARD_ACTIONS.has(a) && !REQUEST_OF_CARD_ACTION.has(a);
  // A custom action also carries its name: `hasType("crt.Button")` alone is satisfied by the template's own Actions
  // button, so the name is what tells a built custom action from an unbuilt one.
  // Every custom hint of the card rides on each custom row as `siblings`, so a text that spells a longer sibling
  // (`ApproveAllMenuItem` for `approveAll`) is not also credited to the shorter hint it starts with (`approve`).
  const customs = acts.filter((a) => !isNative(a) && !REQUEST_OF_CARD_ACTION.has(a)).map((a) => a.replace(/Button$/, ""));
  const rows = acts.filter((a) => !isNative(a))
    .map((a) => ({ deliverableId: cardActionId(a.replace(/Button$/, "")), action: a, label: `Card action — ${esc(a.replace(/Button$/, ""))}`,
      vk: REQUEST_OF_CARD_ACTION.has(a) ? { type: "card", request: REQUEST_OF_CARD_ACTION.get(a) } : { type: "card", names: [a.replace(/Button$/, "")], siblings: customs } }));
  const natives = acts.filter((a) => isNative(a) && !UNBUILT_NATIVE_CARD_ACTIONS.has(a));
  if (natives.length) {
    // the template ships these controls under stable element names, so the row is machine-checkable.
    rows.push({ deliverableId: NATIVE_CARD_ACTIONS_ID, label: `Card actions — native (${natives.map((a) => esc(a.replace(/Button$/, ""))).join("/")})`,
      vk: { type: "cardnative", names: natives.map((a) => a.replace(/Button$/, "")) } });
  }
  return rows;
}
// The list-page group emission, extracted so checklistGroups stays under Sonar's cognitive-complexity ceiling.
// Pushes the list-page groups into `groups` (via `G` or directly) and returns the confirm-worklist rows that
// must ride on the FORM page's key when no gated `list` key is published.
function emitListPageGroups(groups, G, pageKey, isMain, pm, result, opts) {
  const section = result.section || null;
  // The List page group belongs to the LIST page's key, not the form page's: its rows are the list page's own
  // deliverables, so `--verify` gates them under their own page key. Only the main
  // scope emits it — a sub-page has no list page, and two pages must never write rows under one global key.
  //
  // Emit the key ONLY when at least one of those rows is GATED. A published key whose rows all resolve
  // `☐ confirm on-stand` is a hole by construction: it adds a build unit nothing can ever close. With nothing
  // resolved (no columns, no filters, no actions), the single unresolved-columns row stays on the form page's key and
  // the ⚠ line in the spec carries the question.
  const listRows = isMain && !opts.processPage ? buildListItems(pm, section, result, isMain).filter(Boolean) : [];
  // An approved `pages-only-no-menu` run registers NO section, so `create-app-section` never runs and no list page is
  // minted: queueing one would gate rows on a page the plan deliberately does not build. Its deliverables degrade to
  // ungated prose on the form page's key — the same treatment the `Navigable section registered` row gets — and the
  // `list` marker goes with the `vk`, or the FORM page would be handed the list vocabulary.
  // A list-page DECISION is gated whichever key ends up owning the deliverables. Withholding the `list` key withholds
  // a page nobody builds — it must never withhold the questions, or the run that has no gated list row (an empty
  // section, or `pages-only-no-menu`) is exactly the run whose questions go unanswered. When the key is withheld the
  // items ride on `main` (`main#confirm:list-*`); when it is published they ride on `list`.
  // MAIN SCOPE ONLY, like every other list-page deliverable. A sub-bundle that carries its own `section` gets its own
  // `listChangeSet`, and without this guard that node's questions ride onto the SUB-PAGE's key — a per-type form page
  // carrying mandatory list-column questions for a grid it does not have.
  let listConfirmOnMain = isMain ? confirmWorklistRows(pageKey, result.listChangeSet || {}) : [];
  // The section's methods and imperative members are the LIST page's to port. They ride the SAME key as the rest
  // of the list deliverables, so a withheld `list` key degrades them onto the form page's rather than dropping them.
  let sectionLogicKey = pageKey;
  if (opts.sectionHostMode === "pages-only-no-menu" && listRows.length) {
    G("List page (NOT built — `pages-only-no-menu`)", [
      { deliverableId: "page:list-not-built", label: "**Deliberately NOT built** (`placement.sectionHost.mode = pages-only-no-menu`): no section is registered, so no list page is minted. The rows below record what a list page WOULD carry, for the run that adds the menu entry later." },
      ...listRows.map((r) => ({ deliverableId: r.deliverableId, label: r.label })),
    ]);
  } else if (listRows.some((r) => r.vk)) {
    // The quality gate is "one per published page key" (see the evidence-id shapes above) and the list page is now
    // one of them — the page-design pass genuinely applies to a list page's layout, so omitting it here
    // would let the one page the skill was NOT run on be the one page nothing asks about.
    groups.push(pageGroup(LIST_PAGE_KEY, "List page", listRows, opts));
    // The list page's ⚠ Confirm items are gated like the form's — same evidence-id namespace, so a builder
    // resolves them before the build round.
    const listConfirm = confirmWorklistRows(LIST_PAGE_KEY, result.listChangeSet || {});
    if (listConfirm.length) groups.push(pageGroup(LIST_PAGE_KEY, "⚠ Confirm worklist", listConfirm, opts));
    sectionLogicKey = LIST_PAGE_KEY;
    // AC-7 covers every built page: the list page declares its own handlers, validators and converters.
    const listConventions = [...conventionRows(opts), ...listModuleRows(result, opts)];
    if (listConventions.length) groups.push(pageGroup(LIST_PAGE_KEY, "Project conventions", listConventions, opts));
    groups.push(pageGroup(LIST_PAGE_KEY, "Quality gates", qualityGateRows(LIST_PAGE_KEY), opts));
    listConfirmOnMain = [];   // gated on `list`; never in two places
  } else G("List page", listRows);
  // the Pages group carries an ungated `List page → <template>` identity row; when the list page is
  // gated it ALSO carries the machine-checked `List template → …` row, so the first read "☐ confirm on-stand"
  // beside a ✅ for the same fact. One fact, one row: drop the ungated twin whenever the gated one exists.
  if (listRows.some((r) => r.vk?.type === "template")) {
    const pages = groups.find((g) => g.title === "Pages");
    if (pages) pages.rows = pages.rows.filter((r) => !r.label.startsWith("List page → "));
  }
  return { listConfirmOnMain, sectionLogicKey };
}

// The page's business-rules row. A target attribute the user accepted as built another way rides in `vk.decided`
// (attribute → `{ decision, quote }`), so `--verify` stops counting it as missing and quotes the decision instead.
// `source` names where the rules live when they are not the page's own: an entity rule persists on the OBJECT
// (`read-entity-business-rules`), and is matched against that read, never against the page's rules.
function businessRulesRow(deliverableId, label, ruleN, ruleIds, pageKey, ctx, source = {}) {
  const decided = rulesBuiltElsewhere(pageKey, ruleIds, ctx);
  return { deliverableId, label: `${label} × ${ruleN}`, vk: { type: "rule", n: ruleN, names: ruleIds, ...source, ...(decided ? { decided } : {}) } };
}
// The slot of `--built.pages[<key>]` that holds an object's entity rules, and the vk fields naming it.
export const ENTITY_RULES_SLOT = "entityBusinessRules";
const entityRulesSource = (entity) => ({ slot: ENTITY_RULES_SLOT, ...(entity ? { entity } : {}) });
// The `built-elsewhere` entries that close one of `attrs` on this page, each on the user's own decision; null when
// none does. An entry that cannot stand (another status, an orchestrator's decision) closes nothing and is reported
// by the plan's `deliverableStatus` check instead.
function rulesBuiltElsewhere(pageKey, attrs, ctx) {
  const out = {};
  for (const attr of attrs) {
    const e = ctx.deliverableStatus?.[statusKey(pageKey, ruleAttrId(attr))];
    const user = e?.status === STATUS_BUILT_ELSEWHERE ? userDecision(ctx.decisionProvenance, e.decision) : null;
    if (user) out[attr] = { decision: e.decision, quote: user.quote };
  }
  return Object.keys(out).length ? out : null;
}
// The Open edit page steps of the object (open-edit-page.mjs): the object's rows once, and the Save row on every form
// page a step can open: each per-type form, and the main form when a type opens the default page or shares that form.
const OPEN_EDIT_TITLE = "Open edit page steps";
function openEditObjectGroups(info, pageKey, ctx, placedTypes = []) {
  const rows = [...openEditPageRows(info, esc), ...openEditOtherTypeRows(info, placedTypes, esc)];
  return rows.length ? [pageGroup(pageKey, OPEN_EDIT_TITLE, rows, ctx)] : [];
}
function openEditPageGroups(info, typed, pageKey, ctx) {
  const title = OPEN_EDIT_TITLE;
  const own = typed.map((t) => t.pageKey).filter(Boolean);
  const forms = new Set(typed.some((t) => t.bindOnly) || !own.length || opensSharedDefault(info) ? [pageKey, ...own] : own);
  const save = openEditSaveRows(info);
  const formOf = (t) => (t.bindOnly || !t.pageKey ? pageKey : t.pageKey);
  const typeRows = (key) => typed.filter((t) => formOf(t) === key).flatMap((t) => openEditTypeRows(info, t, esc));
  const placed = [...forms].flatMap(typeRows).map((r) => r.vk.recordType);
  return [...openEditObjectGroups(info, pageKey, ctx, placed), ...(save.length ? [...forms].map((key) => pageGroup(key, title, [...save.map((r) => ({ ...r })), ...typeRows(key)], ctx)) : [])];
}
// The processes the pages of the run start: the user-task pages they open, on the root form page, and what each page
// that starts one owes when the user comes back to it (process-return.mjs), on that page's own key.
const STARTED_TITLE = "Processes this page starts";
function returnRows(result, from, options) {
  const processes = (result.launchedProcesses?.starts || []).filter((s) => s.from === from).flatMap((s) => s.processes);
  return processes.length ? processReturnRows(processes, esc, options) : [];
}
function startedProcessGroups(result, ctx) {
  return pageTree(result).filter((p) => p.pageKey).map(({ pageKey, node }) => pageGroup(pageKey, STARTED_TITLE,
    [...(node === result ? launchedProcessesRows(result.launchedProcesses, esc) : []), ...returnRows(result, node.processStarts?.[0]?.from)], ctx))
    .filter((g) => g.rows.length);
}
// What the run owes. An object whose process steps the user refused to change owes one row: that it stays as it is.
export function checklistGroups(result, opts = {}) {
  if (!declinesObject(result.openEditPage)) return plannedGroups(result, opts);
  return openEditObjectGroups(result.openEditPage, reusesCard(opts) ? SECTION_KEY : "main", statusCtx(result, opts));
}
// Every deliverable the engine plans for the page tree, also when the user refused them: what a recorded decision may name.
export function plannedGroups(result, opts = {}) {
  const cs = result.changeSet || {};
  const pm = opts.planMeta || {};
  const typed = result.typedPages || [];
  const childs = result.childPages || [];
  const pageKey = pageKeyOf(opts);
  const isMain = pageKey === "main";
  rootAssignPageKeys(result, isMain);
  const fill = (v, ph) => (v != null && String(v).trim() !== "" ? esc(String(v)) : ph);
  const groups = [];
  const ctx = statusCtx(result, opts);
  const G = (title, rows) => { const r = rows.filter(Boolean); if (r.length) groups.push(pageGroup(pageKey, title, r, ctx)); };
  G("Pages", buildPageRows(result, opts, pm, typed, fill, isMain));
  // A process page's buttons, its way out, the steps that open it and the stand check (process-page.mjs).
  if (isMain) G("Process page", processPageRows(result.processPage, esc));
  // The Classic user-task pages of the processes the page starts (launched-processes.mjs).
  if (isMain) groups.push(...startedProcessGroups(result, ctx));
  if (isMain) groups.push(...openEditPageGroups(result.openEditPage, typed, pageKey, ctx));
  const { listConfirmOnMain, sectionLogicKey } = emitListPageGroups(groups, G, pageKey, isMain, pm, result, ctx);
  const listStartRows = isMain && groups.some((g) => g.pageKey === LIST_PAGE_KEY) ? returnRows(result, "section", { list: true }) : [];
  if (listStartRows.length) groups.push(pageGroup(LIST_PAGE_KEY, STARTED_TITLE, listStartRows, ctx));
  // Form — Layout (top-level tab/region placement) + Coverage (machine-verifiable counts/components) — see helpers.
  const regionOf = regionResolver(cs.viewConfigDiff || [], cs.resources || {});
  G("Form — Layout (by tab/region)", buildLayoutGroupRows(cs, regionOf));
  // Base fields the template already ships that the client schema reconfigured: changes to APPLY onto the
  // existing field, so they are build rows and not ⚠ Confirm questions. No `vk`, like every other Layout row.
  G("Form — Base-field overrides", (cs.baseFieldOverrides || [])
    .map((o) => ({ deliverableId: `field-override:${o.field}`, label: `Base field \`${esc(o.field)}\` — ${esc(o.change)}` })));
  G("Form — Coverage (verified)", buildCoverageRows(cs, pm, result, regionOf, pageKey));
  G("Form — Detail features", detailFeatureCheckRows(cs));
  // Form — Business rules: business rules folded to a count. Form — Custom methods: ONE row per handler (the
  // dropped-in-prose case). Split into two groups to MIRROR the plan's two behaviour sections. Agent-confirmed.
  const ruleItems = [];
  // The rule IDENTITIES — each rule's target element/attribute, the column its logic governs (a page rule's
  // `element`, an entity rule's `targetAttribute`). Published in the vk so `--verify` and `--checklist` have the same
  // expected set to match a built page's rules against, exactly as `fields` publishes its expected element names.
  // Business rules must not be a vk-LESS row: that renders `☐ confirm on-stand` (a `skip`), tallies in nothing, and
  // closed by asserting it in prose — the false MISSING/skip this ticket removes. It now carries a `rule` vk and is
  // gated against `--built.pages[<key>].businessRules` (the read-page-business-rules result), because a page's
  // rules persist as separate BusinessRule_* schemas INVISIBLE to a page-body grep.
  // Page rules and entity rules are two deliverables: an entity rule reaches every page of the object, so the user
  // may decline it on its own (`entity-rules`, closed `wont-do`) while the page rules are still built. Each row
  // carries the `built-elsewhere` decisions that close its own attributes.
  const pageRuleN = (cs.pageBusinessRules || []).length;
  const pageRuleIds = [...new Set((cs.pageBusinessRules || []).map((r) => r.element).filter(Boolean))];
  const entityRuleIds = [...new Set((cs.entityBusinessRules || []).map((r) => r.targetAttribute).filter(Boolean))];
  if (pageRuleN) ruleItems.push(businessRulesRow("business-rules", "Business rules", pageRuleN, pageRuleIds, pageKey, ctx));
  if (entityRuleIds.length) ruleItems.push(businessRulesRow(ENTITY_RULES_DELIVERABLE, "Entity business rules", entityRuleIds.length, entityRuleIds, pageKey, ctx,
    entityRulesSource((cs.entityBusinessRules || []).find((r) => r.entity)?.entity || result.entity)));
  G("Form — Business rules", ruleItems);
  // Every handler keeps its OWN checklist row (nothing folded away — this table exists so nothing is lost), but a
  // helper the plan folded under a caller says so, or the checklist would read as a demand for its own Freedom
  // artifact and the two documents would disagree about what "done" means for it.
  G("Form — Custom methods", handlerStubRows(cs));
  // The section dashboards are the LIST page's deliverables - the element lives on it, the migrated dashboards
  // appear in it - so they gate under the LIST page's key. That is what lets the element row read the page it is
  // actually about instead of guessing from the form page's ops. An approved pages-only-no-menu run takes the form
  // page's key instead, having no list page to gate.
  // ROOT SCOPE ONLY: `signals` is run-level and every folded sub-page inherits it, so a sub-render that builds
  // these rows files a duplicate set under its own page key.
  const dashKey = opts.sectionHostMode !== "pages-only-no-menu" ? LIST_PAGE_KEY : pageKey;
  const dashRows = isMain ? buildDashboardRows(result, opts).filter(Boolean) : [];
  if (dashRows.length) groups.push(pageGroup(dashKey, "Dashboards", dashRows, ctx));
  G("Card actions", buildCardActionRows(cs));
  // ⚠ Other declared logic worklist — one row per member, marked ported / dropped / blocked like a method. PLAIN rows,
  // like the `Handler — …` rows above and unlike the evidence rows below: work to record, not open questions closed
  // by a filed record. Without this group these members have no row anywhere in the control table.
  // One kind BROADER than the plan table: `attribute-dependency` is kept out of the plan (the method it triggers
  // carries it there) but kept here, because the attribute is its own member and the method's row reports the method.
  G("⚠ Other declared logic worklist", memberWorklistRows(cs, { ...opts, declaredModuleRows: true,
    requiredModules: requiredModulesOf(result.pageRecordIds?.form, opts.projectConventions) }));
  // The project's namespace, checked on every page that is built: a custom request, validator or converter outside
  // it is a blocking row until it is renamed or a decision accepts it.
  G("Project conventions", conventionRows(opts));
  // ⚠ Confirm worklist — same items as the Confirm section (kinds not shown elsewhere). Removals are not decisions.
  // Each one is an EVIDENCE row (D7): a confirm item is closed by a filed record + a judge verdict, not by prose.
  G("⚠ Confirm worklist", [...confirmWorklistRows(pageKey, cs), ...listConfirmOnMain]);
  if (isMain) groups.push(...sectionLogicGroups(result.listChangeSet, sectionLogicKey, ctx));
  // The related lists on THIS page that open a child page the plan builds — see `childWiringKind`.
  G("Child page wiring", childWiringRows(childs, opts));
  // Child pages that publish NO page key of their own — a cycle (mapped higher on this branch, and gated there),
  // a child verified to have no separate page / to be view-only (no deliverable to gate), or a malformed child
  // bundle (a PLAN-completeness failure the structure gate already blocks on). They keep an identity row so
  // nothing is silently dropped, but they must NOT carry a machine row: it could never be closed. Every OTHER
  // child publishes a key and its rows are spliced in below.
  G("Child pages", childs.filter((c) => !c.pageRows).map((c) => ({ deliverableId: childPageId(c), child: c, label: `${esc(c.entity)} — separate page?` })));
  // Quality gates — ALWAYS present. The row is worded so it CANNOT be waved through: it is
  // DONE only if the page-design review actually ran on EVERY built page. Sessions gamed the
  // old wording by asserting "native components used → style parity is inherent" (a false equivalence — native
  // components are necessary, not sufficient; a 950-field wall is still native) and demoting real layout problems
  // to "refine if desired". So acceptance is now a single, checkable fact — did you run the page-design pass on all pages —
  // and the escape phrases are explicitly rejected. See `qualityGateRows`: it is now an EVIDENCE-gated row.
  // Page code — ALWAYS present: the page's handler code measured, the same analysis the writer's code map prints.
  G("Page code", pageCodeRows(opts));
  G("Quality gates", qualityGateRows(pageKey));
  // ROOT SPLICE — only the page that owns the key `main` folds the tree, so a sub-page's own groups stay its own
  // (its grandchildren are reached by the recursive walk, not by nesting rows inside rows).
  groups.push(...rootSubPageGroups(result, isMain));
  if (isMain && isSectionHost(opts)) applySectionHost(groups, result, opts, listConfirmOnMain, ctx);
  // After the splice, so every page key of the tree is present for a directive's scope to name.
  if (isMain) spliceDirectiveRows(groups, result.directives, ctx);
  return groups;
}

function applySectionHost(groups, result, opts, listConfirmOnMain, ctx) {
  const reused = reusesCard(opts);
  if (reused) keepOnlySectionHostGroups(groups, listConfirmOnMain, ctx);
  groups.push(pageGroup(SECTION_KEY, "Section registration", sectionRegistrationRows(opts, result), ctx));
  // A reused card has no form task, and the new section still switches the object's steps.
  if (reused) groups.push(...openEditObjectGroups(result.openEditPage, SECTION_KEY, ctx));
}
// A reused card publishes no deliverable: the record page and the pages it opens stay as they are, so every group of
// theirs is removed and only the list page's own groups remain. List-page questions that rode on `main` because the
// list key was withheld keep a `main` group of their own.
function keepOnlySectionHostGroups(groups, listConfirmOnMain, ctx) {
  const kept = groups.filter((g) => g.pageKey === LIST_PAGE_KEY);
  groups.length = 0;
  groups.push(...kept);
  if (listConfirmOnMain.length) groups.push(pageGroup("main", "⚠ Confirm worklist", listConfirmOnMain, ctx));
}
// USER DIRECTIVES (decisions.md entries with `Kind: directive`). A directive is checked like the page-design pass:
// two rows under ONE evidence id per page. The FILED row is the builder's — a record saying how the directive was
// followed and which components carry it — and the routing puts it in the page's last build task, like the
// design pass's filed row. The JUDGED row is the review's: a context that did not build the page rules on that
// record against the built page. So a directive closes only when a builder says how it was followed AND someone
// else agrees, and a builder who builds something else in its place leaves both rows open.
// The directive's id sits in a code span so the split's row key, which masks digits in prose, keeps `D7` and `D8`
// apart.
function directiveRows(pageKey, d) {
  const id = `${pageKey}#directive:${d.id}`;
  const base = `User directive \`${d.id}\` — the user asked: “${esc(d.quote)}”. **Expected on this page:** ${esc(d.expectation)}.`;
  const filedLabel = `${base} **This row: the builder FOLLOWED it** — a record under \`${esc(id)}\` says how`
    + ` (\`howFollowed\`) and names the components that carry it (\`components\`). If the page cannot do what the user`
    + " asked, leave this row `not-built — needs-decision` and write `Decision needed` under `## Notes`: never build"
    + " something else in its place.";
  const judgedLabel = `${base} **This row: INDEPENDENTLY JUDGED** — a judge who did not build the page checked it`
    + " against the expectation above and found the record convincing.";
  const pair = (part, label) => evidenceRow(id, label,
    { deliverableId: directiveRowId(d.id, part), directive: { id: d.id } }, { part, requires: DIRECTIVE_REQUIRES });
  return [pair(DIRECTIVE_FILED, filedLabel), pair(DIRECTIVE_JUDGED, judgedLabel)];
}
// The directive rows join each page's `Quality gates` group, which the cut already splits into the builder's filed
// half and the review's judged half. `directives` holds only complete ones (`directivesOf`).
// EVERY FILED ROW COMES BEFORE EVERY JUDGED ROW. A split claims a group's rows in order (`@Quality gates[n]` takes
// the next n unclaimed), so the page's last writer claims the first `1 + N` rows (the design pass's filed row and
// one per directive) and the review claims the rest. Interleaved pairs could not be cut by a group claim at all.
// "Filed" is `isFiledGateRow`, the same test the split counts the claim with.
// The splice REPLACES a page's gate group with a copy and never writes into it: a sub-page's groups are the
// objects its tree node keeps (`pageRows`) and hands to every render, so rows written into them would pile up
// one directive pair per render.
function spliceDirectiveRows(groups, directives, ctx) {
  if (!directives?.length) return;
  const gates = new Map();
  groups.forEach((g, i) => { if ((g.baseTitle || g.title) === "Quality gates") gates.set(g.pageKey, i); });
  for (const key of publishedPageKeys(groups)) {
    const add = pageGroup(key, "Quality gates",
      directives.filter((d) => directiveCovers(d, key)).flatMap((d) => directiveRows(key, d)), ctx);
    if (!add.rows.length) continue;
    const at = gates.get(key);
    const gate = at === undefined ? undefined : groups[at];
    const rows = [...(gate?.rows || []), ...add.rows];
    const ordered = [...rows.filter(isFiledGateRow), ...rows.filter((r) => !isFiledGateRow(r))];
    groups[at ?? groups.length] = { ...(gate || add), rows: ordered };
  }
}
// The page keys a set of groups publishes, in emission order — what a directive's `Scope:` may name. The section
// registration key is left out: it is a section record and a data binding, not a page a directive can be followed on.
export function publishedPageKeys(groups) {
  return [...new Set((groups || []).map((g) => g.pageKey).filter((k) => k && isPageKey(k)))];
}
// `### User directives` — every directive the user gave, quoted, with the expectation the build is held to and
// the pages it applies to. In the plan the user approves, so a misread directive is caught before the build.
function renderDirectivesSection(result) {
  const list = result.directives || [];
  if (!list.length) return [];
  const where = (d) => (d.scope.includes(RUN_SCOPE) ? "every page" : d.scope.map((k) => "`" + esc(k) + "`").join(", "));
  return ["", "### User directives", "",
    "> The user's own instructions, quoted verbatim from `decisions.md`. Each one is checked on every page it names: the builder files how it was followed, and an independent judge rules on that record against the built page.", "",
    "| Decision | The user's words | Expected on the built page | Pages |", "| --- | --- | --- | --- |",
    ...list.map((d) => `| ${esc(d.id)} | “${esc(d.quote || "?")}” | ${esc(d.expectation)} | ${where(d)} |`), ""];
}
const provenanceIssueText = (x) => `\`${x.key}\` ${x.problem}`;
// QUESTIONS BEFORE APPROVAL (plan-questions.mjs, `result.planQuestions`): the plan gaps, the ⛔ banners for an open
// question and for an entry that cannot stand, and the plan section that lists every question with its answer.
// Nothing for a run without questions.
const issueText = (x) => `\`${x.key}\` ${x.problem}`;
export function planQuestionGaps(result) {
  const { open = [], issues = [] } = result?.planQuestions || {};
  return [
    ...(issues.length ? [`planQuestions INVALID (${issues.map(issueText).join("; ")})`] : []),
    ...(open.length ? [`${open.length} plan question(s) OPEN (${open.join(", ")}) — ask them before approval`] : []),
  ];
}
function planQuestionBanners(result) {
  const { questions = [], open = [], issues = [] } = result.planQuestions || {};
  const openIds = new Set(open);
  return [
    ...incompleteBanner(`${open.length} question(s) to ask before approval`, "only the user can answer them, and the build needs the answers.",
      questions.filter((q) => openIds.has(q.id)).map((q) => `${q.id} — ${q.question}`),
      "Ask them together where they do not depend on each other, record each answer in `decisions.md`, name its D<N> as the question's `answer` in `manifest.planQuestions`, then re-run `migrate.mjs --plan`."),
    ...incompleteBanner(`${issues.length} \`manifest.planQuestions\` problem(s)`, "these entries cannot stand.", issues.map(issueText),
      "Correct each entry, then re-run `migrate.mjs --plan`."),
  ];
}
// The answer and the option it chose, where its question records one.
const answerCell = (q) => {
  if (!q.answer) return "⚠ open";
  return q.choice ? `${esc(q.answer)} — ${esc(choiceLabel(q))}` : esc(q.answer);
};
function planQuestionLines(questions) {
  if (!questions.length) return [];
  const pages = (q) => (q.pages || []).map((k) => "`" + esc(k) + "`").join(", ") || "—";
  return ["### Questions before approval", "",
    "> Only you can answer these, and the build needs the answers: a behaviour choice on a page, a change outside the target package or to the whole object, a page that writes data when it opens, a dashboard shown inside a page, who may see a dashboard, a dashboard an earlier migration already decided, an existing section record this plan could re-point, an existing Freedom page this plan reuses, whether to build a hover preview card. They are asked before you approve the plan, the independent ones together; an open one keeps the plan from being approved.", "",
    "| # | Question | Kind | Pages | Answer |", "| --- | --- | --- | --- | --- |",
    ...questions.map((q, i) => `| ${i + 1} | ${esc(q.question)} | ${esc(PLAN_QUESTION_KINDS[q.kind] || q.kind)} | ${pages(q)} | ${answerCell(q)} |`), ""];
}
// The plan's ⛔ banner for the decisions.md entries whose provenance does not stand; nothing when all do.
// The decisions.md entries no deliverable accounts for (`--plan`'s coverage check), as the ⛔ block; [] when none.
function unaccountedDecisionsBanner(result) {
  const open = result.unaccountedDecisions || [];
  if (!open.length) return [];
  return [`> ⛔ **UNACCOUNTED DECISIONS — ${open.length} decisions.md entr(y/ies) no deliverable accounts for.** Give each a \`manifest.deliverableStatus\` entry (the deliverable it closes) or a \`manifest.decisionsWithoutDeliverable\` item, and re-run \`--plan\` before the approval:`,
    ...open.map((d) => `> - ${d.id} — ${esc(d.title)}`), ""];
}
function provenanceBanner(result) {
  const issues = result.provenanceIssues || [];
  if (!issues.length) return [];
  return [`> ⛔ **PLAN INCOMPLETE — ${issues.length} \`decisions.md\` provenance problem(s):** correct the entry, then re-run \`migrate.mjs --plan\`.`,
    ...issues.map((x) => `> - ${esc(provenanceIssueText(x))}`), ""];
}

// `--checklist` — the grouped Plan-vs-Done skeleton (all rows `☐ pending`), presented AFTER implementing. Not part
// of `--plan`. The verified version is `--verify` below (SAME structure, Status auto-filled from the built page).
export function renderChecklist(result, opts = {}) {
  // `opts.scopePageKey` scopes the render to ONE page (`--checklist --page <key>`). Filtered on the RAW `pageKey`
  // every group already carries — never on the rendered title, which passes through `esc` and is prefixed for
  // sub-pages only. Deliberately NOT called `pageKey`: that name is already taken in these opts — `subPageOpts`
  // sets it to stamp a sub-page's rows — so reusing it silently changed what got RENDERED instead of filtering it.
  const groups = scopeGroups(checklistGroups(result, opts), opts.scopePageKey);
  if (!groups.length) return "";
  const L = ["### ✅ Plan-vs-Done checklist", "",
    "> Present this **AFTER implementing** (not part of the approval plan). One row per deliverable / handler / ⚠ Confirm item. Fill **Status** (`✅ Done` / `⚠ Partial` / `❌ Not done` / `N/A` — with reason) and **Evidence** for EVERY row. A row left `☐ pending` = not verified. **Do not delete rows.** (Prefer `--verify --built <get-page>` — it auto-fills Status from the built page and hard-blocks on any ❌.)"];
  let n = 0;
  for (const g of groups) {
    L.push("", `**${g.title}**`, "", "| # | Deliverable | Status | Evidence |", "| --- | --- | --- | --- |");
    // `na` rows are NOT pending work (an approved cross-section boundary). A `☐ pending` there reads as
    // "someone still owes this", and the whole point of the resolution is that nobody does.
    for (const r of g.rows) {
      const status = r.na ? `N/A — ${esc(r.na)}` : "☐ pending";
      L.push(`| ${++n} | ${r.label} | ${status} | ${r.na ? "not a deliverable of this plan" : "—"} |`);
    }
  }
  return L.join("\n");
}

// VERIFIED done-gate — the SAME grouped structure as `--checklist`, but Status AUTO-FILLED from the ACTUALLY BUILT
// Freedom pages, so "done" is checked against reality, not the agent's prose. `--built` is a KEYED MAP over the
// page tree — `{ pages: { "<pageKey>": { viewConfig, packageName, parentSchemaName } | false }, reachability,
// evidence, judge }` — where `viewConfig` is clio `get-page`'s `bundle.viewConfig` verbatim (the MERGED page, so
// template-provided components are visible). `--checklist` groups by the exact keys. A payload with no `pages` is the
// legacy single-page shape and is read as the `main` page alone; the CLI rejects it, direct callers may use it.
// STRUCTURAL rows (a `vk`) are machine-checked ✅/❌/⚠ and drive the
// HARD verdict (any ❌ ⇒ INCOMPLETE, non-zero exit). Rows with no `vk` (placement / logic / confirm / child /
// quality) are surfaced as `☐ confirm on-stand` (agent evidence) — visible so nothing drops, but not machine-gated
// (get-page shows structure, not business-rule logic or which Freedom tab a field landed in). Driven by get-page,
// so a broken browser/SSO on the stand is NOT an excuse to skip this gate.
// The verify-kind resolvers, split by category so each (and the dispatcher) stays under Sonar CC 15. Each returns
// [mark, evidence, outcome] where outcome ∈ "ok" | "missing" | "unverified" | "skip" — the caller tallies counts.
// A resolver MAY append a fourth element, `owner` ∈ "builder" | "verifier", naming WHOSE work closes the row.
// Omitted means "builder": the overwhelming majority of open rows name a shortfall the builder can act on in its
// own context. Only the rows a read-only verifier/judge files — the evidence record, the judge verdict, and the
// two reachability rows — are `"verifier"`, and those are the ONLY ones `buildComplete` is allowed to ignore.
// first keyed that axis on the `missing`/`unverified` LABEL, which is the wrong proxy: `unverified` is
// also what a PARTIAL or unreadable build resolves to (`0/N expected fields`, `k/N components`, "no `--built.pages`
// entry", "re-run get-page and pass viewConfig VERBATIM"), all of them named, actionable, builder-owned.
// D6's tri-state, for the rows that read this page's COMPONENTS: `false` = checked and genuinely absent (❌
// MISSING) · a present-but-empty entry = checked and empty (❌ MISSING) · NO entry at all = nobody looked
// (⚠ unverified). Only `resolveChildPageVk` implemented it; for a FOLDED sub-page an absent entry fell through
// `pageOpsOf` → `[]` and was indistinguishable from an empty one, so every one of its rows read ❌ MISSING —
// "you built it wrong" for a page the verifier simply never fetched. Both outcomes still block exit 0; what
// changes is which of the two repairs the builder is sent to do. Own fn so no resolver gains a nested branch.
function absentEntry(ctx, what) {
  return ["⚠ verify", `no \`--built.pages["${esc(ctx.pageKey)}"]\` entry — ${what} not checked; get-page this page (or record \`false\` if it was deliberately not built)`, "unverified"];
}
function resolveFormPageVk(ctx) {
  if (ctx.ops.length) return ["✅ Done", "form page built (get-page returned its components)", "ok"];
  if (ctx.entryAbsent) return absentEntry(ctx, "the form page");
  return ["❌ MISSING", "get-page returned no components for the form page", "missing"];
}
// A page `create-page` makes from a template carries the template's `#PrimaryDataSourceName()#` unexpanded —
// that macro is resolved by the Interface DESIGNER when a data source is added there, not by `create-page` and
// not at runtime; `--entity-schema-name` only records a dependency. So a page built through the re-template
// sequence has no data source until someone declares one, `update-page` accepts the body anyway, and the card
// HANGS THE BROWSER with `$Id` undefined. Measured on a live run: 18.6 minutes of browser probing to find it.
// Checked only when the payload carries `modelConfig` — it is not in the `--built` contract's required shape, so
// a caller that omits it is not punished; one that supplies it gets the check for free.
function primaryDataSourceGap(ctx) {
  const mc = entryObject(ctx.page)?.modelConfig;
  if (!mc || typeof mc !== "object") return null;
  if (mc.primaryDataSourceName) return null;
  const bound = ctx.ops.some((o) => VERIFY_FIELD_RE.test(o.type || ""));
  return bound ? "the page declares NO `primaryDataSourceName` while its fields bind to page attributes — the"
    + " template's `#PrimaryDataSourceName()#` was never expanded, so `$Id` is undefined and the card hangs the"
    + " browser. Declare an entity data source (scope `page`) over the entity in `modelConfig`, name it in"
    + " `primaryDataSourceName`, and point every attribute path at it" : null;
}
function resolveTemplateVk(vk, ctx) {
  const tpl = entryObject(ctx.page)?.parentSchemaName;
  if (!tpl) return ["⚠ verify", "get-page `parentSchemaName` not provided for this page — confirm the built page's template", "unverified"];
  // A process page binds its fields to page parameters and has no object, so it has no data source to declare.
  const gap = vk.parametersOnly ? null : primaryDataSourceGap(ctx);
  if (gap) return ["❌ MISSING", gap, "missing"];
  if (tpl === vk.exp) return ["✅ Done", `built on \`${esc(vk.exp)}\``, "ok"];
  // A reconcile saves a REPLACING schema whose parent is the page ITSELF; the real template sits at the chain root
  // and a reconcile never swaps it. So the one parent that confirms the template is unchanged is the page's own
  // schema name — closed ✅. Any other parent is NOT evidence the template held (it could be a different chain),
  // so it stays ⚠ rather than a blanket pass.
  const own = entryObject(ctx.page)?.schemaName;
  if (vk.reconcile && own && tpl === own) return ["✅ Done", `reconcile onto the existing page — its template \`${esc(vk.exp)}\` is unchanged (the replacing schema's parent is the page itself, \`${esc(tpl)}\`)`, "ok"];
  if (vk.reconcile) return ["⚠ verify", `reconcile: the built parent is \`${esc(tpl)}\`, not the expected template \`${esc(vk.exp)}\` nor the page's own schema — confirm the page kept its template`, "unverified"];
  return ["⚠ verify", `built on \`${esc(tpl)}\` but the plan recommended \`${esc(vk.exp)}\` — confirm the template (top profile island / progress bar)`, "unverified"];
}
// THE MINI PAGE, resolved like every other page: from `--built.pages["mini:<Schema>"]`, the key the engine itself
// published. It is a page, so the SAME D6 tri-state applies — entry with components = built · `false` = reported
// absent (hard MISSING) · no entry = nobody looked (unverified). Emphatically NOT `miniPageBuilt`: that legacy
// boolean is a hand-authored assertion, it is the one field the keyed payload every document prescribes does not
// carry, and while it was the only path, a correctly built mini page could never close its row.
function resolveMiniFromPages(vk, ctx) {
  if (!vk.key) return ["⚠ verify",
    "no page key is published for this mini page — the plan did not FOLD it (assemble its bundle into `manifest.miniPageSchemas`, which the structure gate already demands, and re-plan); until then there is no `--built.pages` key to check it against, and none is invented here", "unverified"];
  return resolveBuiltPageEntry(ctx.root?.pages?.[vk.key], vk.key, "the mini page");
}
// The LEGACY flat payload only (`--built` with no `pages` map — the shape the CLI hard-rejects, kept for the
// direct `renderVerify(result, opts, built)` callers). Once a `pages` map exists, `miniPageBuilt` is NEVER read:
// a keyed payload that also carried the stale boolean would otherwise close the row by assertion, which is the
// defect this split closes. It is an alias for the legacy shape, never a second path out of the keyed one.
function resolveMiniLegacy(ctx) {
  const miniBuilt = entryObject(ctx.page)?.miniPageBuilt ?? ctx.root?.miniPageBuilt;
  if (miniBuilt === true) return ["✅ Done", "created on-stand (legacy flat `--built.miniPageBuilt`)", "ok"];
  if (miniBuilt === false) return ["❌ MISSING", "NOT created — '+ New' still opens the full form", "missing"];
  return ["⚠ verify", "supply `--built.pages` keyed by page (the mini page has its own `mini:<Schema>` key) — this payload carries no page map at all", "unverified"];
}
function resolveMiniVk(vk, ctx) {
  return entryObject(ctx.root?.pages) ? resolveMiniFromPages(vk, ctx) : resolveMiniLegacy(ctx);
}
function resolveStructuralVk(vk, ctx) {
  if (vk.type === "formpage") return resolveFormPageVk(ctx);
  if (vk.type === "template") return resolveTemplateVk(vk, ctx);
  if (vk.type === "mini") return resolveMiniVk(vk, ctx);
  return unknownVk(); // every branch is type-tested: no resolver in this file is reached by fallthrough
}
// IDENTITY leg of the fields row: the plan published the expected element NAMES, so the ONLY acceptable evidence is
// that those names are on the built page. Type-AGNOSTIC (a rich-text / lookup / color / future field still counts,
// matched by name) AND it does not over-count (an unrelated input of the right TYPE but a different NAME cannot
// compensate for a dropped business field). Own fn so `resolveFieldsVk` keeps one level of nesting (Sonar CC 15).
//
// The no-names case is what this split closes. A built page whose components carry no `name` at all must not
// FALL BACK to counting components whose `type` matches FIELD_RE — the right NUMBER of the right TYPE would print
// "N of N expected fields present on the built page" and exit 0, while not one expected field name had been
// shown to exist. Identity was never checked, yet the status text read as though it had been. When names are
// expected, a nameless built set is NOT weaker evidence, it is NO evidence: return `unverified` and say so.
//
// NB the guard is `ops.length && !builtNames.size`, not `!builtNames.size`. A page whose entry IS present and
// yielded NO components at all was checked and is genuinely empty — the honest report there is "0/N present,
// missing: …", which names the shortfall. Only a page that returned components while NONE of them carries a
// `name` is the uncheckable case.
//
// WHAT COUNTS AS THE SAME FIELD. The plan publishes the CLASSIC element names, which are the bare
// column names (`Contact`); a Freedom builder names the element `ContactField` and binds it `control: "$Contact"`,
// and the Interface Designer names it `PDS_Contact_<hash>`-bound. Measured on a real run: all 19 expected fields
// on the stand, every one bound to its column, and this row read `0/19 expected fields present` because the
// comparison was the element name, verbatim. So an expected name `n` is satisfied by a built component whose
//   · element name is `n`, or
//   · element name is `n` + `Field` (the builder convention the platform's own pages follow), or
//   · bound attribute is `n` (`boundAttributeOf` — the column the field actually reads/writes).
// Each built component satisfies at most ONE expected name (two classic items binding one column — `col`, `col_2`
// — still need two built fields), so a page with one field cannot close a row that expects two on the same column.
function fieldMatches(o, n) {
  return o.name === n || o.name === `${n}Field` || o.bound === n;
}
// MAXIMUM bipartite matching (Kuhn's augmenting paths): assign each expected name to a DISTINCT built op it matches,
// maximising the number matched. Greedy first-match-wins could strand a name whose only op was already
// claimed by another name that had alternatives, reporting a present field as missing (a false red). Returns the set
// of matched name indices AND the op→name assignment (`opToName[oi] < 0` ⇒ that built op matched no expected name —
// what the classic-layout EXTRA check reads to find a base field the plan does not list).
function maxFieldMatch(names, ops) {
  const opToName = new Array(ops.length).fill(-1);
  const augment = (ni, seen) => {
    for (let oi = 0; oi < ops.length; oi++) {
      if (!seen.has(oi) && fieldMatches(ops[oi], names[ni])) {
        seen.add(oi);
        if (opToName[oi] < 0 || augment(opToName[oi], seen)) { opToName[oi] = ni; return true; }
      }
    }
    return false;
  };
  const matched = new Set();
  for (let ni = 0; ni < names.length; ni++) if (augment(ni, new Set())) matched.add(ni);
  return { matched, opToName };
}
// The field controls that belong to a KEPT "Connected to" connection group — the only standard Freedom component
// that holds field-typed controls (its connection lookups); Feed / Attachments / Timeline hold none. classic-layout
// keeps the group, so its lookups are not EXTRA controls to remove. THREE guards keep this from disabling the gate
// for unrelated fields: (1) the container must NAME the connection group; (2) it must be a LEAF — a container that
// wraps another named container is an ancestor tab, not the group (`hasNestedContainer`); (3) only LOOKUPS
// (`crt.ComboBox`) inside it are exempt — a base Input / date / checkbox / rich-text placed in a connections-named
// group is still flagged EXTRA. A base lookup dropped directly into the group is the one irreducible case (its
// column identity is not in the plan and cannot be told from a real connection lookup without semantic data).
// The name test is deliberately broad (English + the ru stems `связ`/`подключ`) so it recognises a localized
// connection group; the tradeoff is that a base `crt.ComboBox` inside a CUSTOM leaf merely named like one (e.g.
// «Связанные документы» / "Connections") is exempted too. That widens the same irreducible case above, not a new
// one — the escape stays `--decide` on the row. Narrowing the tokens would instead MISS real localized groups.
const CONNECTED_TO_RE = /connected[\s_-]*to|entityconnection|connections?\b|связ|подключ/i;
const CONNECTION_LOOKUP_TYPE = "crt.ComboBox";
// A container is the connection group's own LEAF when it NAMES the group and wraps no other container (an ancestor
// tab that holds another named container is not the group itself — `hasNestedContainer`).
const isConnectionGroupLeaf = (c) =>
  CONNECTED_TO_RE.test(`${c.name || ""} ${c.caption || ""} ${c.rawCaption || ""}`) && !c.hasNestedContainer;
// Add the element name + bound column of every connection LOOKUP directly in a kept leaf; base non-lookups are not kept.
function addConnectionLookupIds(container, names) {
  for (const o of container.fieldOps || []) {
    if (o?.type !== CONNECTION_LOOKUP_TYPE) continue;
    if (o.name) names.add(o.name);
    if (o.bound) names.add(o.bound);
  }
}
function keptConnectionFieldNames(ctx) {
  const names = new Set();
  for (const c of (ctx.containers || []).filter(isConnectionGroupLeaf)) addConnectionLookupIds(c, names);
  return names;
}
// The field CONTROL names that live inside a NATIVE Freedom tab — a built tab container the PLAN did not create. The plan
// carries only the client's customizations, so a tab on the built page whose name is not among the plan's tabs is native
// Freedom structure (e.g. Products, Opportunity Insights) that users relied on in Classic; classic-layout KEEPS it as-is,
// so the fields it holds are never EXTRA to remove. A tab the plan DOES create (a client-added tab) is still policed. A
// native tab a client genuinely wants gone is removed only by an explicit `--decide`, never by the automatic gate — the
// build brief has the sub-agent enumerate every native tab and confirm with the user, because a Freedom tab can be a
// REIMAGINED analog of a Classic tab (the names do not match, e.g. Classic "Tactic & competitors" -> Freedom "Insights").
export function nativeTabFieldNames(ctx, planTabs) {
  const names = new Set();
  const planned = new Set(planTabs || []);
  for (const c of ctx.containers || []) {
    const isTabC = TAB_TYPES.includes(c.type) || c.parentType === "crt.TabPanel";
    if (!isTabC || planned.has(c.name)) continue; // a plan-created (client) tab keeps its extras under the gate
    for (const o of c.fieldOps || []) {
      if (o.name) names.add(o.name);
      if (o.bound) names.add(o.bound);
    }
  }
  return names;
}
// The `classic-extras` row — ❌ EXTRA listing base field controls to remove, or ✅ when there are none. A field CONTROL
// the maximum matching could not assign to any expected name (`opToName[oi] < 0`) is a base field the mode was supposed
// to REMOVE — unless it is a lookup inside a KEPT "Connected to" group (exempt by element name OR bound column), or it
// lives inside a NATIVE Freedom tab the plan did not create (`nativeTabFieldNames` — native tabs are kept, not stripped).
// `crt.ImageInput` is NOT in this removal set: a plan image binds through `values.value` (not the `control` the Fields
// row keys on), so its name is never in `vk.names` here — flagging it would report a correctly built plan image as EXTRA.
// Image presence is gated by the separate image row; this row is text/lookup/date/checkbox/number/radio controls only.
const EXTRA_EXEMPT_TYPE = "crt.ImageInput";
function classicLayoutExtraRow(identified, opToName, ctx, planTabs) {
  const kept = keptConnectionFieldNames(ctx);
  const nativeTab = nativeTabFieldNames(ctx, planTabs);
  const isKept = (o) => kept.has(o.name) || (o.bound && kept.has(o.bound))
    || nativeTab.has(o.name) || (o.bound && nativeTab.has(o.bound));
  const extras = identified.filter((o, oi) => opToName[oi] < 0 && LAYOUT_FIELD_RE.test(o.type || "")
    && o.type !== EXTRA_EXEMPT_TYPE && !isKept(o)).map((o) => o.name || o.bound);
  if (!extras.length) return ["✅ Done", "no base field control outside the plan", "ok"];
  const ov = extras.length > 8 ? "…" : "";
  return ["❌ EXTRA", `${extras.length} base field control(s) still on the page but NOT in the plan — classic-layout must REMOVE them (the on-page control only, never the entity column/data): ${extras.slice(0, 8).map((n) => esc(String(n))).join(", ")}${ov}`, "missing"];
}
// The `classic-extras` deliverable: only a frozen `classic-layout` reconcile enforces it; every other mode no-ops.
// Its OWN row (not folded into Fields) so a base extra can be decided independently without hiding real MISSING.
function resolveClassicExtrasVk(vk, ctx) {
  if (ctx.reconcileMode !== RECONCILE_MODE_CLASSIC) return ["✅ Done", "not applicable — base extras are kept outside classic-layout", "ok"];
  if (ctx.entryAbsent) return ["⚠ verify", "the page was not read — cannot check for base field controls outside the plan", "unverified"];
  const names = [...new Set(vk.names || [])];
  const identified = ctx.ops.filter((o) => o.name || o.bound);
  const { opToName } = maxFieldMatch(names, identified);
  return classicLayoutExtraRow(identified, opToName, ctx, vk.tabs);
}
function resolveFieldsByIdentity(vk, names, ops) {
  const identified = ops.filter((o) => o.name || o.bound);
  if (ops.length && !identified.length) return ["⚠ verify",
    `identity NOT checked — the built page returned ${ops.length} component(s) but NOT ONE carries an element name, so none of the ${vk.n} expected field(s) could be matched by name (a matching count of field-typed components is not evidence they are the expected fields); re-run get-page and pass \`bundle.viewConfig\` VERBATIM, where every component keeps its \`name\``, "unverified"];
  const { matched } = maxFieldMatch(names, identified);
  const missing = names.filter((_, ni) => !matched.has(ni));
  const b = names.length - missing.length;
  // The classic-layout removal check is its OWN row (`classic-extras`), not folded here — this row is presence only,
  // so a base extra never hides a real MISSING field and each can be decided independently.
  if (b >= vk.n) return ["✅ Done", `${b} of ${vk.n} expected fields matched BY NAME on the built page (element name, \`<Name>Field\`, or the bound column)`, "ok"];
  const overflow = missing.length > 8 ? "…" : "";
  const miss = missing.length ? ` — missing: ${missing.slice(0, 8).map((n) => esc(String(n))).join(", ")}${overflow}` : "";
  return ["⚠ verify", `${b}/${vk.n} expected fields present${miss}`, "unverified"];
}
// The FIELDS row. Three inputs, three different answers, and the status text must name which one was used:
//   · no `--built.pages[<key>]` entry  ⇒ D6 tri-state — nobody fetched this page, so ⚠ unverified (not ❌, and not
//     the "carried no element names" wording either, which would be a false statement about a page never read);
//   · the vk publishes expected NAMES  ⇒ identity is the only acceptable evidence (`resolveFieldsByIdentity`);
//   · the vk publishes NO names        ⇒ and only then, count components of a field TYPE, saying so in the text.
// Extracted from resolveCountVk for Sonar CC 15.
// One per-field row, read off ONE one-to-one match over every open field row of its page (`vk.peers`), so a
// built element can close at most one expected field. The match is cached on the page's context.
function resolveFieldItem(vk, ctx) {
  const identified = ctx.ops.filter((o) => o.name || o.bound);
  if (ctx.ops.length && !identified.length) return resolveFieldsByIdentity(vk, vk.names, ctx.ops);
  ctx.fieldMatch = ctx.fieldMatch || new Map();
  const key = vk.peers.join("\u0000");
  if (!ctx.fieldMatch.has(key)) ctx.fieldMatch.set(key, maxFieldMatch(vk.peers, identified).matched);
  const matched = ctx.fieldMatch.get(key);
  if (matched.has(vk.peers.indexOf(vk.names[0]))) return ["✅ Done", `1 of 1 expected fields matched BY NAME on the built page (element name, \`<Name>Field\`, or the bound column; one element per field across the page's ${vk.peers.length} open field(s))`, "ok"];
  return ["⚠ verify", `0/1 expected fields present — missing: ${esc(String(vk.names[0]))} (matched one element per field across the page's ${vk.peers.length} open field(s))`, "unverified"];
}
function resolveFieldsVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${vk.n} expected field(s)`);
  if (Array.isArray(vk.peers) && vk.peers.includes(vk.names?.[0])) return resolveFieldItem(vk, ctx);
  const names = [...new Set(vk.names || [])];
  if (names.length) return resolveFieldsByIdentity(vk, names, ctx.ops);
  const b = ctx.ops.filter((o) => ctx.FIELD_RE.test(o.type || "")).length;
  if (b >= vk.n) return ["✅ Done", `${b} of ${vk.n} expected fields present by TYPE — this deliverable published no expected field names, so identity was not checkable`, "ok"];
  return ["⚠ verify", `${b}/${vk.n} components of a field type present — this deliverable published no expected field names, so identity was not checkable`, "unverified"];
}
// Own fn so `resolveCountVk` gains no nested branch when the D6 tri-state arrives (Sonar CC 15).
function resolveImageVk(vk, ctx) {
  const b = ctx.typeCount("crt.ImageInput");
  if (b >= vk.n) return ["✅ Done", `${b} crt.ImageInput built`, "ok"];
  if (b > 0) return ["⚠ verify", `${b}/${vk.n} crt.ImageInput built`, "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, "the crt.ImageInput count");
  return ["❌ MISSING", "no crt.ImageInput on the built page — the image field was not added", "missing"];
}
// The component types a built page may legitimately use for a checked deliverable, in ONE place so a platform
// rename is a one-line change here rather than a hunt through the resolvers.
//
// TABS: a tab is a `crt.TabContainer` ("Single tab within a TabPanel") inside a `crt.TabPanel`, the only tab
// type the platform builds.
const BUILT_TYPES = {
  tabs: TAB_TYPES,
  details: ["crt.DataGrid"],
};
// a table-emitted componentType, with the SAME tri-state every other count row applies: an absent
// `--built.pages` entry means nobody looked (⚠), a partial count is ⚠, zero built is ❌. Reusing the tri-state
// rather than a bare `hasType` check is what keeps "the verifier never fetched this page" from reading as
// "you failed to build it".
// IDENTITY match, used when every expected element published its name: an element counts only
// when a built component carries its NAME and the expected TYPE. Another component of the same type is not
// evidence — e.g. a panel's `tools` `AddRelatedRecord` button must not close a row that expects the custom
// `Recalculate` button. Own fn so `resolveElementVk` stays under Sonar CC 15.
function resolveElementByIdentity(vk, names, ctx) {
  const named = ctx.ops.filter((o) => o.name);
  if (ctx.ops.length && !named.length) return ["⚠ verify", `identity NOT checked — the built page returned ${ctx.ops.length} component(s) but NOT ONE carries an element name, so none of the ${vk.n} expected ${vk.ctype} could be matched by name; re-run get-page and pass \`bundle.viewConfig\` VERBATIM`, "unverified"];
  const typesOf = (n) => named.filter((o) => o.name === n).map((o) => o.type || "");
  const matched = names.filter((n) => typesOf(n).includes(vk.ctype));
  const wrongType = names.filter((n) => !matched.includes(n) && typesOf(n).length);
  const missing = names.filter((n) => !typesOf(n).length);
  if (matched.length >= vk.n) return ["✅ Done", `${matched.length} ${vk.ctype} built — all ${vk.n} matched BY NAME (${matched.map((n) => esc(n)).join(", ")})`, "ok"];
  const parts = [];
  if (missing.length) parts.push(`missing: ${missing.slice(0, 8).map((n) => esc(n)).join(", ")}${missing.length > 8 ? "…" : ""}`);
  const builtAs = (n) => { const t = typesOf(n).find(Boolean); return t ? "`" + esc(t) + "`" : "an untyped component"; };
  if (wrongType.length) parts.push(wrongType.map((n) => `${esc(n)} is built as ${builtAs(n)}`).join(", "));
  const detail = parts.length ? ` — ${parts.join("; ")}` : "";
  if (matched.length) return ["⚠ verify", `${matched.length}/${vk.n} ${vk.ctype} built (matched by name)${detail}`, "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${vk.ctype} element(s)`);
  const others = ctx.typeCount(vk.ctype);
  const otherNote = others ? ` (${others} other ${vk.ctype} on the page, none carrying an expected name)` : "";
  return ["❌ MISSING", `no ${vk.ctype} built (${vk.n} expected)${detail}${otherNote}`, "missing"];
}
function resolveElementVk(vk, ctx) {
  const names = [...new Set(vk.names || [])];
  if (names.length && names.length === vk.n) return resolveElementByIdentity(vk, names, ctx);
  // No (or incomplete) names published — a hand-built ChangeSet only; the mapper always sets `element`. Count TYPE.
  const b = ctx.typeCount(vk.ctype);
  if (b >= vk.n) return ["✅ Done", `${b} ${vk.ctype} built`, "ok"];
  if (b > 0) return ["⚠ verify", `${b}/${vk.n} ${vk.ctype} built`, "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${vk.ctype} element(s)`);
  return ["❌ MISSING", `no ${vk.ctype} built (${vk.n} expected)`, "missing"];
}
function resolveCountVk(vk, ctx) {
  if (vk.type === "fields") return resolveFieldsVk(vk, ctx);
  if (vk.type === "classic-extras") return resolveClassicExtrasVk(vk, ctx);
  if (vk.type === "image") return resolveImageVk(vk, ctx);
  if (vk.type === "element") return resolveElementVk(vk, ctx);
  const accepted = BUILT_TYPES[vk.type === "tabs" ? "tabs" : "details"];
  const noun = accepted[0]; // what the message names: the spelling a current platform actually builds
  const b = accepted.reduce((n, t) => n + ctx.typeCount(t), 0);
  if (b >= vk.n) return ["✅ Done", `${b} ${noun} built`, "ok"];
  // A related-list row: a built grid names no list, so a shortfall is the page's, never confirmed for this one.
  if (b > 0 && vk.item) return ["⚠ verify", `${b}/${vk.n} ${noun} built for the page's ${vk.n} open related list(s) — a built grid names no list, so which one is missing cannot be told`, "unverified"];
  if (b > 0) return ["⚠ verify", `${b}/${vk.n} ${noun} built`, "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${noun} count`);
  return ["❌ MISSING", `no ${noun} built`, "missing"];
}
// The noun the absent-entry message names, per component kind. Own fn so `resolveComponentVk` gains exactly one
// branch for the D6 tri-state and stays under Sonar CC 15.
const COMPONENT_NOUN = { "dcm-bar": "the DCM case progress bar", "dcm-next": "the crt.NextSteps tab", card: "the card-action button" };
function componentNoun(vk) {
  if (vk.type === "feature") return esc(String(vk.ftype || "the standard feature"));
  return COMPONENT_NOUN[vk.type] || "this page's components";
}
// ROLE/ANALOG matching, now sourced from the SHARED MAPPING TABLE — the repoint that
// ticket's own comment asked for. A planned Classic-derived component type is SATISFIED by the real Freedom
// component whose row declares it: a plan that expected `crt.ContactCommunication` (the ContactCommunication
// ENTITY with a `crt.` prefix, a name no stand resolves) is Done when the built page carries
// `crt.CommunicationOptions`. Without this the analog read ❌ MISSING on a correctly built page. Still matched
// STRICTLY against declared pairs, never a fuzzy family, so a wrong component cannot falsely satisfy a row — and
// the pairs now sit beside the mapping they belong to, with the registry check asserting that a legacy name is one
// the registry does NOT carry.
// The Freedom analog types accepted for a planned component type — the curated pair, or `[]` when none. Own fn so
// both `resolveComponentVk` (matching) and `componentTypesOf` (publishing the expected set) read ONE table.
export function componentAnalogsOf(ftype) {
  return analogsOf(ftype);
}
// ROLE/ANALOG match: the expected component type first, then its curated Freedom analog — a migration
// builds the NATIVE Freedom component, so `crt.CommunicationOptions` satisfies a planned `crt.ContactCommunication`
// row. Own fn so `resolveComponentVk` keeps one level of nesting (Sonar CC 15). The not-checkable (⚠ unverified)
// case is `ctx.entryAbsent`, handled by the caller before this runs — a page the payload cannot see is never ❌.
// A COLLECTION component renders rows, and the rows come from two properties the element itself must carry:
// `columns` (the definitions the platform iterates) and `items` (the collection attribute it binds). Presence of
// the TYPE says nothing about either. A `crt.FileList` built with neither answered `hasType`, closed its row ✅,
// and threw `TypeError: … is not iterable` out of the platform's own column preprocessor the moment the page was
// opened — the preprocessor does `for (const column of viewConfig.columns)` before anything else runs. This is
// the one component check that looks INSIDE the element, because for these two the element alone is not the
// deliverable.
const COLLECTION_PROPS = new Map([["crt.FileList", ["columns", "items"]], ["crt.DataGrid", ["columns", "items"]]]);
const missingCollectionProps = (ctx, type) => {
  const want = COLLECTION_PROPS.get(type);
  if (!want) return null;
  const built = ctx.ops.filter((o) => (o.type || "") === type);
  if (!built.length) return null;
  // ANY complete one satisfies the row: a page may carry several of a type and the plan counts the feature once.
  const gaps = built.map((o) => want.filter((k) => {
    const v = o[k];
    return v == null || (Array.isArray(v) && v.length === 0) || v === "";
  }));
  return gaps.some((g) => !g.length) ? null : [...new Set(gaps.flat())];
};
function resolveFeatureVk(vk, ctx) {
  if (ctx.hasType(vk.ftype)) {
    const gaps = missingCollectionProps(ctx, vk.ftype);
    if (gaps) return ["❌ MISSING", `${vk.ftype} is on the page but carries no ${gaps.map((g) => esc(g)).join(" and no ")} — it renders no rows and the platform throws while reading its column definitions. Add the \`columns\` array (each column an \`id\` GUID, \`code\`, \`caption\`, \`dataValueType\`), bind \`items\` to an \`isCollection\` attribute, and feed that attribute from the element's own entity data source`, "missing"];
    return ["✅ Done", `found ${vk.ftype}`, "ok"];
  }
  const alts = componentAnalogsOf(vk.ftype);
  const analog = alts.find((t) => ctx.hasType(t));
  if (analog) return ["✅ Done", `found ${analog} — the Freedom analog of ${vk.ftype}`, "ok"];
  const also = alts.length ? ` (nor its analog ${alts.map((t) => esc(t)).join("/")})` : "";
  return ["❌ MISSING", `NO ${vk.ftype}${also} on the built page`, "missing"];
}
// An element the LIST TEMPLATE ships is never re-declared, so `hasType` can NEVER see it: it surfaces as a
// type-LESS `merge` keyed by its NAME. Measured on Cases_ListPage, AIPlatformEntityEvents_ListPage and
// DashboardsMigrationLog_ListPage - `{operation:"merge",name:"Dashboards"}` in each, with `crt.Dashboards`
// only in the merged bundle. The type check stays for the hand-added case, which does carry a type.
// Keyed to the LIST page, so `ctx.entryAbsent` has already answered "nobody showed me that page" (⚠,
// never ❌) before this runs. Everything reaching here was measured on the page, so a hard ❌ is honest
// for any template - no guess from the template name needed.
const isRemove = (o) => String(o.operation || "") === "remove";
function resolveInheritableFeature(vk, ctx) {
  if (ctx.hasType(vk.ftype)) return ["✅ Done", `found ${vk.ftype}`, "ok"];
  const nameMatches = (o) => o.name === vk.byName || String(o.name || "").startsWith(vk.byName + "_");
  // A page that DROPS the inherited element still reports it as an op keyed by the same NAME, so matching on
  // the name alone called the one shape this row exists to catch "built". `merge`, `insert` and `move` all
  // leave the element in place; `remove` is the only one that takes it away, and it gets its own verdict.
  const named = ctx.ops.find((o) => !isRemove(o) && nameMatches(o));
  if (named) {
    return ["✅ Done", `\`${esc(named.name)}\` present on the built list page — shipped by \`${esc(vk.viaTpl)}\`, so it carries no \`type\` of its own`, "ok"];
  }
  if (ctx.ops.some((o) => isRemove(o) && nameMatches(o))) {
    return ["❌ MISSING", `\`${esc(vk.byName)}\` is explicitly REMOVED on the built list page — ${esc(vk.ftype)} is the migrator's write target, so there is nowhere for it to write; restore the element`, "missing"];
  }
  return ["❌ MISSING", `NO ${vk.ftype} and no \`${esc(vk.byName)}\` component on the built list page — add the Dashboards tab + container + element to it`, "missing"];
}
export function resolveComponentVk(vk, ctx) {
  const { hasType, parentTpl } = ctx;
  // D6 tri-state, the same one `resolveFormPageVk` / `resolveImageVk` / `resolveCountVk` apply: NO
  // `--built.pages[<key>]` entry means nobody fetched this page, which is NOT the same as fetching it and finding
  // the component absent. Without this branch every COMPONENT row read ❌ MISSING — "you built it wrong" — for a
  // page the verifier simply never looked at, and the builder was sent to rebuild instead of to re-read. This IS
  // R5's not-checkable for an analog component: a page the payload cannot see resolves ⚠ unverified, never MISSING.
  // `false` (reported absent) and a present-but-empty entry still fall through to the hard ❌ below.
  if (ctx.entryAbsent) return absentEntry(ctx, componentNoun(vk));
  if (vk.type === "feature" && vk.byName) return resolveInheritableFeature(vk, ctx);
  if (vk.type === "feature") return resolveFeatureVk(vk, ctx);
  if (vk.type === "dcm-bar") { const ok = hasType("crt.EntityStageProgressBar") || /ProgressBar/i.test(parentTpl); return ok ? ["✅ Done", hasType("crt.EntityStageProgressBar") ? "crt.EntityStageProgressBar built" : `provided by ${esc(parentTpl)}`, "ok"] : ["❌ MISSING", `no crt.EntityStageProgressBar and template is \`${esc(parentTpl)}\``, "missing"]; }
  if (vk.type === "dcm-next") return hasType("crt.NextSteps") ? ["✅ Done", "crt.NextSteps built", "ok"] : ["❌ MISSING", "no crt.NextSteps tab on the built page", "missing"];
  if ((vk.names || []).length) return resolveCustomCardActionVk(vk, ctx);
  return resolveRequestCardActionVk(vk, ctx); // card
}
// A standard Print / Run-process action is Done only when a built element fires its platform request. Any
// crt.Button is not evidence — the template's own Save and Close buttons are ones — and a `remove` op takes the
// element away rather than building it.
function resolveRequestCardActionVk(vk, ctx) {
  if (!vk.request) return ["⚠ verify", "the row names neither the action nor its request — confirm the action is built", "unverified"];
  const carrier = ctx.ops.find((o) => !isRemove(o) && opRequest(o) === vk.request);
  if (carrier) return ["✅ Done", `\`${esc(carrier.name)}\` fires \`${esc(vk.request)}\``, "ok"];
  const relay = relayedRequest(vk.request, ctx);
  if (relay.ok) return ["✅ Done", relay.text, "ok"];
  const why = relay.text ? ` (${relay.text})` : "";
  return ["⚠ verify", `no built element fires \`${esc(vk.request)}\`${why} — wire the action to that request, or confirm it is built`, "unverified"];
}
// One parse of the page's handlers, shared by every row of the page that reads them.
function handlerEntries(ctx) {
  if (ctx._handlerEntries === undefined) ctx._handlerEntries = handlerEntriesByRequest(ctx.handlersSrc);
  return ctx._handlerEntries;
}
// The source of the handler `bodies` and of every module function their calls reach, comments blanked, and the modules
// reached whose source is not filed.
function reachedSources(bodies, ctx) {
  const sources = bodies.map(withoutComments);
  const starts = bodies.flatMap((b) => moduleCallsIn(codeOnly(b), ctx.aliases));
  const { missing } = walkModuleCalls(ctx, starts, (_m, _fn, found) => {
    sources.push(...(found || []));
    return false;
  });
  return { sources, missing };
}
// The elements of the built view config whose click sends `request`, each with its `clicked` configuration as JSON.
const firingElements = (ctx, request) => configView(ctx).components.filter(({ node }) => !isRemove(node) && listedRequests(node).includes(request))
  .map(({ name, node }) => ({ name, clicked: JSON.stringify(node.clicked ?? node.values?.clicked) }));
const hasElement = (ctx, name) => configView(ctx).components.some((c) => c.name === name && !isRemove(c.node));
// A request fired one step removed: a built element fires a custom page request, and that request's handler sends the
// platform request — itself, or through a module the page imports in its `define()` deps, followed through the
// modules THAT module imports, whose sources the payload carries (`--built.modules`). Only the module functions the
// handler calls count, and the functions they call in turn (see `walkModuleCalls`): a module that sends the request
// from some other function does not close the row. `text` on a miss names a module on the way whose source is not in
// the payload, so the reader knows what to add.
function relayedRequest(request, ctx) {
  const entries = handlerEntries(ctx);
  const hits = ctx.ops.filter((o) => !isRemove(o)).flatMap((o) => {
    const fired = opRequest(o);
    // A platform request (`crt.SaveRecordRequest` on the template's Save button) is the platform's own action; a page
    // handler of it is a hook around that action, not the dispatcher of this one, so it is never relayed.
    if (!fired || fired === request || fired.startsWith(PLATFORM_REQUEST_PREFIX)) return [];
    return (entries?.get(fired) || []).map((body) => ({ ...relayFromHandler(body, request, ctx), via: `\`${esc(o.name)}\` fires \`${esc(fired)}\`, whose handler ` }));
  });
  const hit = hits.find((h) => h.ok);
  return hit ? { ok: true, text: hit.via + hit.text } : { ok: false, text: hits.find((h) => h.text)?.text || "" };
}
// What one handler entry does with `request`: sends it, or calls a module function that sends it. Only a
// dependency a `reads/modules/<schema>.js` file can exist for is followed (never `@creatio-devkit/common`), so a miss can
// only name a file that can be added.
function relayFromHandler(body, request, ctx) {
  if (typeSent(withoutComments(body), request)) return { ok: true, text: `sends \`${esc(request)}\`` };
  const walk = walkModuleCalls(ctx, moduleCallsIn(codeOnly(body), ctx.aliases), (_m, _fn, bodies) => bodies?.some((b) => typeSent(b, request)));
  if (walk.hit) return { ok: true, text: `calls ${callPathText(walk.path)}, which sends \`${esc(request)}\`` };
  return { ok: false, text: walk.missing.length ? unfiledModuleText(walk.missing[0]) : "" };
}
const unfiledModuleText = (module) => `a handler reaches module \`${esc(module)}\`, whose source the read-back did not file — add it as \`reads/modules/${esc(module)}.js\``;
// `contractPage.recalculateAmountOnItemsChange` in module `M` → `recalculateAmount` → `contractAmount.recalc…` in module `N`
function callPathText(path) {
  return path.map((c) => (c.via ? `\`${esc(c.via)}.${esc(c.fn)}\` in module \`${esc(c.module)}\`` : `\`${esc(c.fn)}\``)).join(" → ");
}
// A custom `getActions` item is Done only when a built element identifies the action: its name, its caption (the
// raw binding or the resolved text) or its `clicked.request` contains the action name, compared as lowercase letters
// and digits (`CalculateSaasMetricsMenuItem`, caption "Calculate SaaS metrics", `usr.CalculateSaaSMetricsRequest`
// all match `calculateSaaSMetrics`). The match must start AND end on a word boundary of the built text, so an
// element that only contains the name inside a longer word does not close it: "Recalculate SaaS metrics" is not
// `calculateSaaSMetrics`, `PostData` is `post` but `RepostData` is not. When the card also declares a longer hint
// that contains this one (`approve` / `approveAll` / `massApprove`), a text spelling the longer hint closes only
// that one. A `remove` op is not evidence, and neither is an element that cannot trigger an action (see `canCarryAction`). Only ASCII letters and digits are compared, so a Cyrillic or German caption cannot
// close the row — the element name or `clicked.request` must carry the action name. Any crt.Button is not evidence —
// the template's Actions button is one — so no match reads ⚠ verify, never ✅.
function customActionTexts(o, resources) {
  const caption = opCaption(o);
  const texts = [o.name, caption, opRequest(o)];
  if (caption != null) texts.push(builtCaption(caption, resources));
  return texts.filter((t) => typeof t === "string" && t !== "");
}
// The text as `normId` sees it, plus the offsets in it where a word starts or ends: after a separator, at a
// lower→Upper step (`calculate|Saa|S`), and before the last capital of an acronym followed by lowercase
// (`SAAS|Metrics`, `SaaS|Metrics`). An all-caps run with no separator stays one word.
const isUpper = (c) => c >= "A" && c <= "Z";
const isLowerOrDigit = (c) => (c >= "a" && c <= "z") || (c >= "0" && c <= "9");
function wordBounds(text) {
  const str = String(text || "");
  let norm = "";
  let sep = false;
  const bounds = new Set([0]);
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (!isUpper(c) && !isLowerOrDigit(c)) { sep = true; continue; }
    const prev = str[i - 1] || "";
    const next = str[i + 1] || "";
    const camel = isUpper(c) && (isLowerOrDigit(prev) || (isUpper(prev) && next >= "a" && next <= "z"));
    if (sep || camel) bounds.add(norm.length);
    sep = false;
    norm += c.toLowerCase();
  }
  bounds.add(norm.length);
  return { norm, bounds };
}
// `key` occurs in the text starting and ending on word boundaries, and that occurrence is not part of a longer
// sibling key that the text spells on word boundaries: with hints `approve` / `approveAll` / `massApprove`,
// `ApproveAllMenuItem` spells `approveAll` only and `MassApproveMenuItem` spells `massApprove` only.
function insideLongerSibling(norm, bounds, i, key, longer) {
  return longer.some((k) => {
    for (let o = k.indexOf(key); o !== -1; o = k.indexOf(key, o + 1)) {
      const j = i - o;
      if (j >= 0 && norm.startsWith(k, j) && bounds.has(j) && bounds.has(j + k.length)) return true;
    }
    return false;
  });
}
function containsAsWords(text, key, longer = []) {
  const { norm, bounds } = wordBounds(text);
  for (let i = norm.indexOf(key); i !== -1; i = norm.indexOf(key, i + 1)) {
    if (!bounds.has(i) || !bounds.has(i + key.length)) continue;
    if (!insideLongerSibling(norm, bounds, i, key, longer)) return true;
  }
  return false;
}
function builtElementNamesAction(texts, name, siblings = []) {
  const key = normId(name);
  if (key === "") return false;
  const longer = siblings.map(normId).filter((k) => k.length > key.length && k.includes(key));
  return texts.some((t) => containsAsWords(t, key, longer));
}
// Only an element that can trigger an action is evidence for one: a crt.Button, a crt.MenuItem, or any element with a
// `clicked` request. A field, tab or label named or captioned after the action (`PostDate` for `post`) is not. An op
// that carries no type at all (a raw `merge` of an inherited element) is kept, since nothing says what it is. Written
// out for the reason `TAB_TYPES` gives: the component index has no category for an action carrier.
export const ACTION_CARRIER_TYPES = new Set(["crt.Button", "crt.MenuItem"]);
function canCarryAction(o) {
  const type = o.type || o.values?.type;
  return !type || ACTION_CARRIER_TYPES.has(type) || opRequest(o) != null;
}
function resolveCustomCardActionVk(vk, ctx) {
  const resources = entryObject(ctx.page)?.resources;
  // A removed element is evidence the action is absent, never that it is built.
  const builtTexts = ctx.ops.filter((o) => !isRemove(o) && canCarryAction(o)).map((o) => customActionTexts(o, resources));
  const missing = vk.names.filter((n) => !builtTexts.some((texts) => builtElementNamesAction(texts, n, vk.siblings)));
  if (!missing.length) return ["✅ Done", `an element named or captioned for ${vk.names.map(esc).join(", ")} is present — confirm it triggers the action`, "ok"];
  return ["⚠ verify", `no built element's name, caption or request contains ${missing.map(esc).join(", ")} — name the element or its \`clicked.request\` after the action (a caption counts only in ASCII letters, so a localized one cannot match), or confirm it is built`, "unverified"];
}
// BUSINESS RULES. A page's declarative rules do NOT live in its body: each persists as a separate
// BusinessRule_* schema, invisible to `viewConfig`, so the row's evidence is `--built.pages[<key>].businessRules` —
// the read-page-business-rules result (`{ count, rules }`, or a bare `rules` array), NOT a page-body walk. Match is
// by IDENTITY the same way fields match by name: an expected target attribute (a page rule's `element` / an entity
// rule's `targetAttribute`, published in `vk.names`) is SATISFIED when a built rule GOVERNS that column — its
// serialized form carries the attribute as a whole token (a name in its condition/actions), never a loose substring
// (so `Contact` does not match `ContactName`). Shape-agnostic on purpose: the tool contract fixes `name` / `caption`
// / `condition` / `actions` but not their inner shape, so tokenizing the whole rule survives a shape change.
// The rule's tokens, or `null` when the slot was never populated (nobody read the rules). Own fn so `resolveRuleVk`
// stays under Sonar CC 15.
//
// WHAT IS TOKENIZED, and what a token has to look like to count. Two measured defects on one run:
//   · the whole rule was tokenized, `caption` included, so a rule captioned "Employee is visible when Source is
//     Internal recommendation" satisfied the expected identities `Employee` AND `Source` by its prose alone — a
//     false ✅ on a row whose whole point is that the rule GOVERNS the column;
//   · a page rule names the ELEMENT it acts on (`actions[].items: ["RejectReasonField"]`), never the bare column,
//     so `RejectReason` was "missing" while the rule requiring it sat on the stand.
// So only the parts that state what the rule reads and does (`condition`, `actions`) are tokenized, and every
// token is ALSO indexed under its column form: `<Col>Field` → `<Col>`, `PDS_<Col>_<hash>` → `<Col>`. `name` and
// `caption` are labels, and a label that happens to contain a column name is not evidence the rule governs it.
const GOVERNED_KEYS = ["condition", "actions"];
function columnFormsOf(token) {
  const out = [token];
  const field = /^(.+)Field$/.exec(token);
  if (field) out.push(field[1]);
  const pds = /^PDS_(.+)_[0-9a-z]{6,}$/i.exec(token);
  if (pds) out.push(pds[1]);
  return out;
}
// A built element NAME -> the one column it binds (`RequestField` -> `InternalRequest`), from the page's own ops. A
// rule names the ELEMENT it acts on, and `columnFormsOf` is a string rule that can only strip what a token already
// spells (`<Col>Field`, `PDS_<Col>_<hash>`) — it cannot know that `RequestField` governs `InternalRequest`; the
// element's binding can. A name bound to two DIFFERENT columns on one page is ambiguous, so it maps to nothing:
// picking either would let a rule on one column close a row that expects the other. Such a rule still matches
// through `columnFormsOf`, exactly as it would with no map at all.
export function elementColumnsOf(ops) {
  const seen = new Map();
  for (const o of ops || []) {
    if (!o?.name || !o.bound) continue;
    if (!seen.has(o.name)) seen.set(o.name, new Set());
    seen.get(o.name).add(o.bound);
  }
  const out = new Map();
  for (const [name, cols] of seen) if (cols.size === 1) out.set(name, [...cols][0]);
  return out;
}
// A rules read as an array: the bare array, or `{ count, rules }`; null when the slot holds neither.
function rulesIn(built) {
  if (Array.isArray(built)) return built;
  return Array.isArray(built?.rules) ? built.rules : null;
}
function builtRuleTokens(built, elementColumn) {
  const rules = rulesIn(built);
  if (rules == null) return null;
  return rules.map((r) => {
    // A rule with none of the governed keys (an unknown shape) falls back to the whole record, minus its labels —
    // narrowing to nothing would make every such rule match nothing and read as a shortfall the builder cannot fix.
    let governed;
    if (r && typeof r === "object" && GOVERNED_KEYS.some((k) => k in r)) governed = Object.fromEntries(GOVERNED_KEYS.filter((k) => k in r).map((k) => [k, r[k]]));
    else if (r && typeof r === "object") governed = Object.fromEntries(Object.entries(r).filter(([k]) => k !== "caption" && k !== "name"));
    else governed = r;
    const raw = String(JSON.stringify(governed)).match(/[A-Za-z_]\w*/g) || [];
    const forms = raw.flatMap(columnFormsOf);
    for (const t of raw) { const col = elementColumn?.get(t); if (col) forms.push(col); }
    return new Set(forms);
  });
}
// The attributes the user accepted as built another way, quoted: `Amount (D4: “keep it in code”)`.
function decidedRuleText(decided) {
  return Object.entries(decided).map(([a, d]) => `${esc(a)} (${esc(d.decision)}: “${esc(d.quote)}”)`).join(", ");
}
// A rule row whose every attribute the user accepted as built another way closes on those decisions alone; one
// with attributes left is matched on them, and its text names the ones the decisions closed.
export function resolveRuleVk(vk, ctx) {
  const decided = vk.decided || {};
  // A page nobody read, or one reported NOT BUILT, answers for every rule the same way it does without decisions.
  if (ctx.entryAbsent || ctx.page === false) return resolveOpenRules(vk, ctx);
  if (!Object.keys(decided).length) return resolveOpenRules(vk, ctx);
  const text = decidedRuleText(decided);
  const open = [...new Set(vk.names || [])].filter((n) => !Object.hasOwn(decided, n));
  if (!open.length) return ["✅ Done", `every expected business-rule target attribute was built another way on the user's decision: ${text}`, "ok"];
  const [mark, ev, ...rest] = resolveOpenRules({ ...vk, names: open }, ctx);
  return [mark, `${ev}; built another way on the user's decision: ${text}`, ...rest];
}
function resolveOpenRules(vk, ctx) {
  const want = [...new Set(vk.names || [])];
  if (!want.length) return ["⚠ verify", "no expected business-rule identity was published — nothing to match against", "unverified"];
  // D6 tri-state + R5's not-checkable, in this order: no page entry = nobody fetched the page (⚠ unverified);
  // `false` = the page is reported NOT BUILT, so its rules cannot exist (❌ MISSING); an entry with NO
  // `businessRules` slot = the page was fetched but its rules were never READ — NOT-CHECKABLE (⚠ unverified, and
  // said so, distinct from MISSING), the case this ticket adds so a rule the payload cannot see is never a false ❌.
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${want.length} expected business rule(s)`);
  if (ctx.page === false) return ["❌ MISSING", `the page is reported as NOT BUILT, so none of the ${want.length} expected business rule(s) exist`, "missing"];
  const src = ruleSource(vk);
  const tokenSets = builtRuleTokens(entryObject(ctx.page)?.[src.slot], elementColumnsOf(ctx.ops));
  if (tokenSets == null) return ["⚠ verify",
    `${src.subject} NOT checkable — this page entry carries no \`${src.slot}\` slot; run \`${src.read}\` for ${src.target} (or record \`${src.slot}: []\` once you have confirmed it genuinely has none), so the ${want.length} expected rule(s) can be matched`, "unverified"];
  const missing = want.filter((name) => !tokenSets.some((toks) => toks.has(name)));
  const b = want.length - missing.length;
  // A shortfall is ⚠ unverified, not ❌ MISSING — the same conservative choice `resolveFieldsByIdentity` makes for a
  // by-identity match: this ticket's whole point is to STOP built work reading as MISSING, and a rule matched by a
  // whole-token heuristic must not cry ❌ on a rule the builder named so the column token does not literally appear.
  // The count the plan's label carries (`× N` rules) and the count matched here (distinct target attributes) are
  // two different numbers, and a reader shown `2/5` under `× 7` cannot tell which one is short. Name both.
  const built = tokenSets.length;
  if (!missing.length) return ["✅ Done", `${b} of ${want.length} business rule(s) present — each expected target attribute is governed by a built ${src.kind} rule (${b} of ${want.length} target attribute(s), ${built} rule(s) ${src.where})`, "ok"];
  const overflow = missing.length > 8 ? "…" : "";
  const miss = ` — missing: ${missing.slice(0, 8).map((n) => esc(String(n))).join(", ")}${overflow}`;
  return ["⚠ verify", `${b}/${want.length} business rule(s) matched by target attribute (${want.length} distinct target attribute(s) expected across the plan's ${vk.n} rule(s); ${built} rule(s) ${src.where})${miss}`, "unverified"];
}
// Where a rule row's rules are read, and how its verdict names that source: the page's own rules, or the object's.
function ruleSource(vk) {
  if (vk.slot !== ENTITY_RULES_SLOT) {
    return { slot: "businessRules", subject: "business rules", read: "read-page-business-rules", target: "the page", kind: "page", where: "on the built page" };
  }
  const object = vk.entity ? " `" + esc(vk.entity) + "`" : "";
  return { slot: ENTITY_RULES_SLOT, subject: "entity business rules", read: "read-entity-business-rules",
    target: `the object${object} in the target package`, kind: "entity", where: "on the object" };
}
// OBJECT-WIDE CHANGES. An entity rule, a RelatedPage add-on entry and the object's edit card reach every page of the
// object, not only the page the plan rebuilds. `--verify` lists each one the plan carries, and reads the object's own
// rules for any rule the plan did not list: such a rule stands only on the user's `Approves:` answer naming the object
// and the attribute it governs (`approvedEntityRules` in directives.mjs). One the user never approved leaves the run
// incomplete, whatever the rows say.
const objectWideKind = (r) => {
  if (r.vk?.type === "rule" && r.vk.slot === ENTITY_RULES_SLOT) return "entity-rules";
  if (r.vk?.type === "relatedpage") return "related-page";
  return r.confirm?.kind === MIXED_NAVIGATION ? MIXED_NAVIGATION : null;
};
function objectWideEntry(r, row) {
  const kind = objectWideKind(r);
  if (!kind) return null;
  const entity = r.vk?.entity || r.confirm?.item || null;
  return { kind, pageKey: row.pageKey, entity, deliverable: row.deliverable, status: row.status,
    ...(kind === "entity-rules" ? { attributes: [...new Set(r.vk.names || [])] } : {}) };
}
// A rule's identity on its object: its schema name; a rule without one is told apart by its place in the read.
const ruleNameOf = (rule, i) => String(rule?.name || `${rule?.caption || "unnamed rule"} #${i + 1}`);
// Planned entity-rule attributes per object, and the pages whose entry holds that object's rules. A row the user
// declined (`wont-do`), and an attribute the user accepted as built another way, plan no rule on the object — but
// the object is still read, so a rule built against the answer is found.
function addPlannedEntityRules(planned, r, pageKey) {
  if (objectWideKind(r) !== "entity-rules" || !r.vk.entity) return;
  const p = planned.get(r.vk.entity) || { attrs: new Set(), pages: [] };
  const declined = r.status?.kind === STATUS_WONT_DO;
  for (const n of r.vk.names || []) if (!declined && !Object.hasOwn(r.vk.decided || {}, n)) p.attrs.add(n);
  p.pages.push(pageKey);
  planned.set(r.vk.entity, p);
}
// What a rule acts on: the column forms its `actions` name, and whether any action filters a lookup — the only kind
// of entity rule a plan lists. Null for a rule whose actions cannot be read, which is then matched on its whole
// governed text, as the rule rows are.
function ruleTargets(rule) {
  const actions = Array.isArray(rule?.actions) ? rule.actions : null;
  if (!actions?.length) return null;
  const raw = String(JSON.stringify(actions)).match(/[A-Za-z_]\w*/g) || [];
  return { attrs: new Set(raw.flatMap(columnFormsOf)), filters: actions.some((a) => /filter/i.test(String(a?.type || a?.action || ""))) };
}
// The rules read off each object that the plan does not list — a lookup filter on a planned attribute is the plan's,
// any other rule is not — each with the user's answer approving it (`Approves: entity-rule:<Entity>.<Attribute>`
// naming an attribute it acts on), or null. The same object read on two pages is one set of rules.
export function unplannedEntityRules(planned, root, approvals) {
  const out = [];
  for (const [entity, p] of planned) {
    const seen = new Set();
    for (const key of p.pages) {
      const slot = entryObject(root?.pages?.[key])?.[ENTITY_RULES_SLOT];
      const rules = rulesIn(slot) || [];
      (builtRuleTokens(slot) || []).forEach((tokens, i) => {
        const name = ruleNameOf(rules[i], i);
        if (seen.has(name)) return;
        seen.add(name);
        const t = ruleTargets(rules[i]);
        const acted = t ? t.attrs : tokens;
        if ((!t || t.filters) && [...p.attrs].some((a) => acted.has(a))) return;
        const approvedBy = [...acted].map((a) => approvals?.[`entity-rule:${entity}.${a}`]).find(Boolean) || null;
        out.push({ entity, pageKey: key, name, approvedBy });
      });
    }
  }
  return out;
}
function unplannedBanner(unapproved) {
  if (!unapproved.length) return [];
  const named = unapproved.map((u) => "`" + esc(u.name) + "` on `" + esc(u.entity) + "`").join(", ");
  return ["", `> ⛔ **${unapproved.length} entity rule(s) on the object that the plan does not list and no decision approves**: ${named}.`
    + " An entity rule applies on every page and list of its object. Ask the user; record the answer with"
    + " `Approves: entity-rule:<Entity>.<Attribute>` (their own answer, quoted), or remove the rule."];
}
const VK_STRUCTURAL = new Set(["formpage", "template", "mini"]);
const VK_COUNT = new Set(["fields", "tabs", "details", "image", "element", "classic-extras"]);
const VK_COMPONENT = new Set(["feature", "dcm-bar", "dcm-next", "card"]);
const VK_RULE = new Set(["rule"]);
// A REACHABILITY / wiring deliverable (per-type routing, mini-page "+ New" binding, section registration, typed-form
// existence) is a configuration record NOT derivable from a single page's get-page ownBodySummary — but it MUST still
// gate: an unproven one may leave built pages unreachable. So it reads an explicit on-stand EVIDENCE boolean the agent
// supplies in `--built` (e.g. `built.typedRouting`): true → Done; false → MISSING (exit 2); ABSENT → unverified
// (exit 2, NOT "skip") — so `--verify` cannot exit 0 until the wiring is confirmed.
// A WORKPLACE "MOVE" ONLY ADDS. Registering a section into a workplace does not unbind the one it
// was in: on the Applicant run the section sat in "Recruiting" AND still in "My applications" (2 SysModuleInWorkplace
// rows), and a boolean deliverable could not see it, because `true` is the same answer for one binding and for two.
// So a row can declare `expectCount`, and then the payload must carry a COUNT rather than a flag. The count IS the
// deliverable: "bound to exactly one workplace" is checkable, "registered" is not.
// Reported as a number the agent counted on the stand — `{ workplaces: <n>, names: [...] }`; `names` is optional and
// is only ever quoted back to the reader.
// STRICT about the type, like every other acceptance in this engine: a NUMBER, integer, not negative. A string "1"
// is not coerced — an agent that quoted the number has not reported a count this row can gate on, and silently
// accepting the quoted form is how a shape nobody documented becomes load-bearing. Anything else reads ⚠ and the
// row says which object to supply.
function onstandCount(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const n = v.workplaces ?? v.count;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null;
}
const onstandNames = (v) => {
  const names = Array.isArray(v?.names) ? v.names.filter((x) => typeof x === "string" && x.trim()) : [];
  return names.length ? ` (${names.map((x) => esc(x)).join(", ")})` : "";
};
// WHERE THE COUNT CAME FROM, as structure rather than prose. Verify may carry a
// build unit's OWN claimed count forward into this field on a round where its own independent on-stand check is
// skipped or missed — necessary so the row does not stay stuck at `reachability: {}` forever, but it means the
// count in `n` is sometimes a self-report rather than something Verify itself confirmed. Absent `source` on an
// older payload defaults to `"verified"` (this field did not exist before this ticket, and every payload written
// before it came only from Verify's own count).
function onstandSource(v) {
  return v && typeof v === "object" && v.source === "carried-forward" ? "carried-forward" : "verified";
}
// The count-gated form of an `onstand` row. Its own fn so `resolveOnstandVk` stays under Sonar CC 15 and the boolean
// path below is provably untouched for every row that declares no `expectCount`.
// A bare `true` is NOT acceptance here, deliberately: it is exactly the answer that hid the second binding, so it
// reads ⚠ unverified and names the number to supply. That does re-open a row an earlier run closed with `true` —
// which is what adding a gate means, and the row asks for a specific number rather than failing mutely.
function resolveOnstandCountVk(vk, v) {
  const want = vk.expectCount;
  if (v === false) return ["❌ MISSING", `NOT wired (built.${vk.evidence} = false)${vk.miss ? " — " + vk.miss : ""}`, "missing"];
  const n = onstandCount(v);
  if (n === null) {
    return ["⚠ verify", v === true
      ? `registered, but the BINDING COUNT was not reported — a move only ADDS, so \`true\` cannot tell one binding from two; supply \`built.reachability.${vk.evidence} = { "workplaces": <n>, "names": [...] }\` with the rows you actually counted`
      : `not confirmed — supply \`built.reachability.${vk.evidence} = { "workplaces": <n>, "names": [...] }\`, the number of workplace bindings this section actually has`, "unverified", "verifier"];
  }
  if (n === want) return resolveOnstandExactMatch(want, v);
  if (n === 0) return ["❌ MISSING", `bound to NO workplace${vk.miss ? " — " + vk.miss : ""}`, "missing"];
  return ["❌ MISSING", `bound to ${n} workplaces${onstandNames(v)}, expected exactly ${want} — a registration only ADDS, so the previous binding is still there; unbind all but the intended one (this row REPORTS it, the build does not undo it on its own)`, "missing"];
}
// Kept out of `resolveOnstandCountVk` so that function stays under Sonar CC 15.
// The count matches what the row wants; whether that closes the row depends on WHERE the count came from.
function resolveOnstandExactMatch(want, v) {
  if (onstandSource(v) === "carried-forward") {
    return ["⚠ verify", `bound to exactly ${want} workplace${want === 1 ? "" : "s"}${onstandNames(v)} — but this count is CARRIED FORWARD from the build unit's own claim, not independently confirmed by Verify this round; re-run the on-stand check to close this row for real`, "unverified"];
  }
  return ["✅ Done", `bound to exactly ${want} workplace${want === 1 ? "" : "s"}${onstandNames(v)}`, "ok"];
}
// The value an on-stand read records when the stand holds no record to open.
export const NO_RECORD = "no-record";
// The bound-rows form of an `onstand` row: the read lists each row the target package's bindings carry for this
// deliverable, with every OTHER package whose binding carries the same row (`BOUND_ROWS_SHAPE`).
export const BOUND_ROWS_SHAPE = '{ "rows": [{ "schema": "SysModule" | "SysModuleEntity", "id": "<row Id>", "alsoBoundBy": ["<other package>", …] }] }';
// A bare `true` cannot tell one package from two, so it is not acceptance; a row another package also binds is ❌.
function resolveOnstandBoundRowsVk(vk, v) {
  const rows = Array.isArray(v?.rows) ? v.rows.filter((x) => x && typeof x === "object") : null;
  const shape = `\`built.reachability.${vk.evidence} = ${BOUND_ROWS_SHAPE}\`, every row the target package binds with the other packages that bind it too`;
  if (!rows?.length) return ["⚠ verify", `not confirmed — supply ${shape}`, "unverified", "verifier"];
  const shared = rows.filter((x) => Array.isArray(x.alsoBoundBy) && x.alsoBoundBy.some((p) => typeof p === "string" && p.trim()));
  if (shared.length) {
    const quoted = (t) => "`" + esc(t) + "`";
    const list = shared.map((x) => `${esc(x.schema || "?")} ${quoted(x.id || "?")} (also ${x.alsoBoundBy.map(quoted).join(", ")})`).join("; ");
    return ["❌ MISSING", `two packages carry one row: ${list} — remove it from the target package's binding and depend on the package that owns it`, "missing"];
  }
  if (rows.some((x) => !Array.isArray(x.alsoBoundBy))) return ["⚠ verify", `a row has no \`alsoBoundBy\` — supply ${shape}`, "unverified", "verifier"];
  return ["✅ Done", `${rows.length} row(s) bound, none also bound by another package`, "ok"];
}
function resolveOnstandVk(vk, ctx) {
  const v = reachabilityValue(ctx.root, vk.evidence);
  const what = vk.what ? ` — run the on-stand ${vk.what}` : "";
  if (vk.expectCount) return resolveOnstandCountVk(vk, v);
  if (v === NO_RECORD && vk.noRecord) return ["☐ confirm on-stand", `no record on the stand to open — ${vk.noRecord}; a person opens one`, "skip"];
  if (v === false) return ["❌ MISSING", `NOT wired (built.${vk.evidence} = false)${vk.miss ? " — " + vk.miss : ""}`, "missing"];
  if (vk.boundRows) return resolveOnstandBoundRowsVk(vk, v);
  if (v === true) return ["✅ Done", `${vk.evidence} confirmed on-stand`, "ok"];
  return ["⚠ verify", `not confirmed — supply built.${vk.evidence} (true/false)${what}`, "unverified", "verifier"];
}
// --- child page wiring --------------------------------------------------------------------------------------
// Closed by the RelatedPage add-on as the STAND reports it — `get-related-page-addon`'s response copied verbatim
// under `reachability["relatedPage:<Entity>"]` — never by a builder's word. The engine itself matches the entry
// against the child page that was built: the entry's `pageSchemaUId` against `pages[<childKey>].schemaUId` from that
// page's own `get-page`, and the schema names when either side carries no UId.
// The general entries serve the internal audience for every record: no record type, and either no role at all
// (both `role` and `roleName` blank) or the `All employees` role, by name or by its seeded UId. clio names only
// the two seeded audiences, so a custom-role entry reads as `roleName: null` with the role UId in `role` - that
// entry is per-role, not general. Portal, per-role and per-type entries layer on top and do not decide what the
// list opens.
const GENERAL_ROLE = "All employees";
const GENERAL_ROLE_UID = "a29a3ba5-4b0d-de11-9a51-005056c00008";
const blankText = (s) => typeof s !== "string" || !s.trim();
const isGeneralAudience = (p) => (blankText(p.role) && blankText(p.roleName))
  || (typeof p.roleName === "string" && p.roleName.trim().toLowerCase() === GENERAL_ROLE.toLowerCase())
  || (typeof p.role === "string" && p.role.trim().toLowerCase() === GENERAL_ROLE_UID);
const generalRelatedPages = (pages) => pages.filter((p) => p && typeof p === "object" && !p.typeColumnValue
  && isGeneralAudience(p));
const sameUId = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
// Whether an add-on entry opens the built child page: by UId when both sides carry one, by name otherwise.
const opensChild = (p, child) => (child.uid && p.pageSchemaUId ? sameUId(p.pageSchemaUId, child.uid) : p.pageSchemaName === child.name);
// The add-on as read, or a ⚠/❌ verdict when the read cannot answer. Own fn for Sonar CC 15.
function relatedPageRead(vk, v, ctx) {
  const how = vk.query ? ` — run ${vk.query} and copy the response verbatim` : "";
  if (v === undefined || v === null) return { verdict: ["⚠ verify", `the RelatedPage add-on for \`${esc(vk.entity)}\` was not read${how}`, "unverified", "verifier"] };
  if (v === false) return { verdict: ["❌ MISSING", `no RelatedPage add-on for \`${esc(vk.entity)}\` (built.reachability.${vk.evidence} = false) — the related list opens nothing built here`, "missing"] };
  if (typeof v !== "object" || Array.isArray(v) || v.success === false || !Array.isArray(v.pages)) {
    const error = v?.error ? ` (${esc(String(v.error))})` : "";
    return { verdict: ["⚠ verify", `the RelatedPage read for \`${esc(vk.entity)}\` is not a \`get-related-page-addon\` response${error}${how}`, "unverified", "verifier"] };
  }
  const readPkg = typeof v.packageName === "string" ? v.packageName : "";
  // `get-related-page-addon` always echoes the package it read, so a read with no `packageName` cannot prove the
  // add-on sits in the target package: it stays unverified instead of closing on the page match alone.
  const want = packageNameOf(vk.package, ctx?.createdPackage);
  if (vk.package && !readPkg) {
    return { verdict: ["⚠ verify", `the add-on read carries no \`packageName\`, so it cannot confirm the add-on is in \`${esc(want)}\`${how}`, "unverified", "verifier"] };
  }
  if (vk.package && readPkg !== want) {
    return { verdict: ["⚠ verify", `the add-on was read from \`${esc(readPkg)}\`, the plan targets \`${esc(want)}\`${how}`, "unverified", "verifier"] };
  }
  return { pages: generalRelatedPages(v.pages) };
}
// The built child page's schema name, or a verdict when the page cannot be named. Own fn for Sonar CC 15.
function wiredChildSchema(vk, root) {
  const page = vk.childKey ? pageEntryOf(root, vk.childKey) : undefined;
  if (page === false) return { verdict: ["❌ MISSING", `the child page \`${esc(vk.childKey)}\` is reported as NOT BUILT, so there is no page to wire`, "missing"] };
  const name = entryObject(page)?.schemaName;
  const uid = entryObject(page)?.schemaUId;
  if (typeof name === "string" && name) return { name, uid: typeof uid === "string" && uid ? uid : undefined };
  return { verdict: ["⚠ verify", `the built child page \`${esc(vk.childKey || "?")}\` reports no \`schemaName\` — read it with \`get-page\` so the binding can be matched against it`, "unverified", "verifier"] };
}
function resolveRelatedPageVk(vk, ctx) {
  const read = relatedPageRead(vk, reachabilityValue(ctx.root, vk.evidence), ctx);
  if (read.verdict) return read.verdict;
  const opens = read.pages.find((p) => p.isDefault === true);
  if (!opens) {
    const inPkg = vk.package ? ` in \`${esc(vk.package)}\`` : "";
    return ["❌ MISSING", `the RelatedPage add-on for \`${esc(vk.entity)}\` has no default page${inPkg} — the related list opens nothing built here`, "missing"];
  }
  const child = wiredChildSchema(vk, ctx.root);
  if (child.verdict) return child.verdict;
  // A separate add entry overrides the default for Add; with none, the default page serves Add too.
  const adds = read.pages.find((p) => p.isAdd === true) || opens;
  const wrong = [["open-record", opens], ["Add", adds]].filter(([, p]) => !opensChild(p, child));
  if (!wrong.length) return ["✅ Done", `Add and open-record open \`${esc(child.name)}\` (RelatedPage add-on for \`${esc(vk.entity)}\`)`, "ok"];
  const opensWhat = wrong.map(([what, p]) => what + " opens `" + esc(String(p.pageSchemaName || p.pageSchemaUId || "?")) + "`").join(", ");
  return ["❌ MISSING", `${opensWhat}, the built child page is \`${esc(child.name)}\``, "missing"];
}
// --- per-dashboard verification ----------------------------------------------------------------------------
// The plan names every dashboard and its destination, so the gate compares against THAT list: one boolean for
// the whole run lets eleven of twelve close the row and never mentions the twelfth.
// `Skipped` is settled - an already-migrated dashboard returns it, and a deliberate re-run is safe (step 7
// rule 5). `Partially migrated` means the dashboard EXISTS, so it settles the migrated row too.
const DASH_EXISTS = new Set(["Success", "Skipped", "Partially migrated"]);
const DASH_NEED = "supply `built.dashboards` - one entry per dashboard the plan lists, `{ id, status,"
  + " schemaName, package? }`, transcribed from `DashboardMigrationLog`";
const dashStatus = (row) => String(row?.status || "");
const dashNames = (list) => list.map((e) => esc(e.caption || e.id || "?")).join(", ");
function dashReported(vk, ctx) {
  const rows = (Array.isArray(ctx.root?.dashboards) ? ctx.root.dashboards : [])
    .filter((row) => row && typeof row === "object");
  const byId = new Map(rows.map((row) => [String(row.id || ""), row]));
  const expect = Array.isArray(vk.expect) ? vk.expect : [];
  return { byId, expect, unreported: expect.filter((e) => !byId.has(e.id)) };
}
function resolveDashboardsVk(vk, ctx) {
  const { byId, expect, unreported } = dashReported(vk, ctx);
  if (!expect.length) return ["✅ Done", "no dashboard is being migrated", "ok"];
  if (vk.check === "delivery" && vk.unrecorded) {
    return ["⚠ verify", `${vk.unrecorded} dashboard(s) in the plan are written as bare strings - rewrite each as \`{ id, caption, sourcePackage? }\`; as they stand they carry no id, so nothing can check them`, "unverified", "verifier"];
  }
  if (unreported.length) {
    return ["⚠ verify", `${unreported.length} of ${expect.length} dashboard(s) not reported (${dashNames(unreported)}) - ${DASH_NEED}`, "unverified", "verifier"];
  }
  if (vk.check === "migrated") return resolveDashboardsMigrated(expect, byId);
  if (vk.check === "partials") return resolveDashboardsPartials(expect, byId);
  return resolveDashboardsDelivery(expect, byId, ctx);
}
function resolveDashboardsMigrated(expect, byId) {
  const bad = expect.filter((e) => !DASH_EXISTS.has(dashStatus(byId.get(e.id))));
  if (bad.length) {
    return ["❌ MISSING", bad.map((e) => `${esc(e.caption || e.id)}: ${esc(dashStatus(byId.get(e.id)) || "no status")}`).join("; "), "missing"];
  }
  return ["✅ Done", `all ${expect.length} reported by the migrator as Success / Skipped / Partially migrated`, "ok"];
}
// The partials row asserts the CONVERSATION, never the outcome: a dashboard the user knowingly took as it
// stands is closed, one they were never shown is not - which is why an unanswered partial reads unverified
// rather than missing.
function resolveDashboardsPartials(expect, byId) {
  const partial = expect.filter((e) => dashStatus(byId.get(e.id)) === "Partially migrated");
  if (!partial.length) return ["✅ Done", "no dashboard came back Partially migrated", "ok"];
  const open = partial.filter((e) => byId.get(e.id).acceptedByUser !== true);
  if (open.length) {
    return ["⚠ verify", `${dashNames(open)} came back Partially migrated and the user has not answered - show them what is missing and record \`acceptedByUser\``, "unverified", "verifier"];
  }
  return ["✅ Done", `${partial.length} partial outcome(s), each put to the user and accepted`, "ok"];
}
// A packaged dashboard is compared against the package NAME (`packageNameOf`), like a built page; a stand-only one
// (`pkg: ""`) has no package to resolve and stays as planned.
function resolveDashboardsDelivery(expect, byId, ctx) {
  const plannedPkg = (e) => (e.pkg ? packageNameOf(e.pkg, ctx?.createdPackage) : "");
  const wrong = expect.filter((e) => String(byId.get(e.id).package || "") !== plannedPkg(e));
  if (wrong.length) {
    return ["❌ MISSING", wrong.map((e) => `${esc(e.caption || e.id)}: in ${esc(String(byId.get(e.id).package || "no package (user-level)"))}, planned ${esc(plannedPkg(e) || "no package (user-level)")}`).join("; "), "missing"];
  }
  const packaged = expect.filter((e) => e.pkg).length;
  return ["✅ Done", `${packaged} packaged and ${expect.length - packaged} user-level, each where the plan said`, "ok"];
}
const VK_DASHBOARDS = new Set(["dashboards"]);
const VK_ONSTAND = new Set(["onstand"]);
// THE TARGET PACKAGE AS A PACKAGE NAME. A built page and a RelatedPage add-on report a package NAME, but a new-app run
// plans before its package exists, so the plan may carry a note beside the name:
// `UsrOrdersApp (primary package of the new app; created by create-app)`. Compared literally, every page built in
// `UsrOrdersApp` would read MISSING and every add-on read from it unconfirmed. Two sources, in order:
//   1. `created` — the package create-app actually made (`manifest.createdApp.primaryPackage`), recorded after
//      scaffolding and kept out of the plan version, so recording it sends no approved plan back for re-approval;
//   2. the planned value read as a name followed by an optional note — `Name (note)` or `Name — note`.
// A planned value that does not open with a name in that shape is returned as written: a plan that names no
// package still fails the comparison instead of having one guessed for it. The plan's rows keep the value as
// approved, so a task cut before create-app ran does not read as changed once it has.
const PACKAGE_NAME = /^[A-Za-z_]\w*$/;
const NAMED_WITH_NOTE = /^`?([A-Za-z_]\w*)`?\s*(?:\(.*\)|[—–-]\s.*)?$/s;
export function packageNameOf(planned, created = null) {
  if (typeof created === "string" && PACKAGE_NAME.test(created.trim())) return created.trim();
  if (typeof planned !== "string") return planned;
  const named = NAMED_WITH_NOTE.exec(planned.trim());
  return named ? named[1] : planned;
}
// PACKAGE PLACEMENT — the built page's own package, read off THIS page's entry. A page saved into the wrong
// package is built and invisible to the customer's app; nothing in its body shows that, so `get-page`'s page
// metadata (`packageName`) is the source. The row only exists when the plan named a target package.
function resolvePlacementVk(vk, ctx) {
  if (vk.type !== "placement") return unknownVk();
  const pkg = entryObject(ctx.page)?.packageName;
  const want = packageNameOf(vk.exp, ctx.createdPackage);
  if (pkg == null || pkg === "") return ["⚠ verify", `built-page package not reported — confirm the page lives in \`${esc(want)}\``, "unverified"];
  if (pkg === want) return ["✅ Done", `built in \`${esc(want)}\``, "ok"];
  return ["❌ MISSING", `built in \`${esc(String(pkg))}\` but the plan targets \`${esc(want)}\``, "missing"];
}
// THE ENTITY BINDING — read off THIS page's entry, exactly like the package. The two failures it separates are
// different facts and must read differently: a page bound to the WRONG object is a built page that migrates
// nothing (❌ MISSING, and the message names both objects so the repair is obvious), while an entry that does not
// report an entity at all is nobody-looked (⚠ unverified). Never `!value`: an absent field is not a wrong binding.
function resolveEntityVk(vk, ctx) {
  if (vk.type !== "entity") return unknownVk();
  const ent = entryObject(ctx.page)?.entitySchemaName;
  if (ent == null || ent === "") return ["⚠ verify", `built-page entity not reported — record \`entitySchemaName\` (the entity the page's PRIMARY data source is bound to) and confirm it is \`${esc(vk.exp)}\``, "unverified"];
  if (ent === vk.exp) return ["✅ Done", `bound to \`${esc(vk.exp)}\``, "ok"];
  return ["❌ MISSING", `bound to \`${esc(String(ent))}\` but the Classic page's object is \`${esc(vk.exp)}\` — the customer's records live on \`${esc(vk.exp)}\`, so this page migrates nothing`, "missing"];
}
// A process page closes only on its read `modelConfig` naming no primary data source: a bundle read without its
// `modelConfig` says nothing about the data sources, and a primary data source is an object on the page.
function resolveProcessParametersVk(vk, ctx) {
  if (vk.type !== "processparams") return unknownVk();
  if (ctx.page === false) return ["❌ MISSING", "the process page is reported as NOT BUILT", "missing"];
  const page = entryObject(ctx.page);
  if (page?.viewConfig == null) return ["⚠ verify", "the built process page was not read — `get-page` it so its data sources can be checked", "unverified"];
  const mc = entryObject(page.modelConfig);
  if (!mc) return ["⚠ verify", "the read process page carries no `modelConfig` — file it whole so its data sources can be checked", "unverified"];
  const pds = mc.primaryDataSourceName;
  if (pds) {
    const ent = mc.dataSources?.[pds]?.config?.entitySchemaName || page.entitySchemaName;
    const on = ent ? `the object \`${esc(ent)}\`` : `the primary data source \`${esc(pds)}\``;
    return ["❌ MISSING", `bound to ${on} — a process page has no object; bind its fields to the process parameters and remove the primary data source`, "missing"];
  }
  return ["✅ Done", "no primary data source — the fields bind to the process parameters", "ok"];
}
// A CHILD PAGE whose Classic source was never folded: nothing about it is derivable from the plan, so the only
// machine question left is "does a page exist for this key, and does it have any content". Resolved from the
// EXTRACTED CONTENT, never from key presence — `"child:X": {}` (or `{ viewConfig: {} }`) is an empty page, and
// treating the key's existence as proof let an unbuilt child close the gate at exit 0.
// It has its OWN set and an explicit type test. A `VK_STRUCTURAL` ending in a FALLTHROUGH branch with no type
// test would let `childpage` in that set make a stray `miniPageBuilt: true` mark every child page Done.
// `resolveStructuralVk` type-tests all three and falls back to `unknownVk`, and the
// rule stands: never add a type to a set whose last branch is reached without testing the type.
// "Does a page exist under this key, and does it have any content" — D6's tri-state over ONE `--built.pages`
// entry, shared by the two rows that ask exactly that question about a whole page: an unfolded CHILD page (below)
// and the MINI page (`resolveMiniFromPages`). One implementation so the two can never drift into answering the
// same question differently — and so the mini row cannot quietly keep a second, assertion-shaped path.
function resolveBuiltPageEntry(entry, key, noun) {
  if (entry === false) return ["❌ MISSING", `no page built for \`${esc(key)}\` (--built reported it absent)`, "missing"];
  if (entry == null) return ["⚠ verify", `no \`--built.pages["${esc(key)}"]\` entry — get-page ${noun} (or record \`false\` if it was deliberately not built)`, "unverified"];
  const ops = pageOpsOf(entry);
  if (ops.length) return ["✅ Done", `page built — ${ops.length} component(s) returned by get-page`, "ok"];
  return ["⚠ verify", `the \`${esc(key)}\` entry yielded NO components — confirm the page was really built (an empty viewConfig proves nothing)`, "unverified"];
}
function resolveChildPageVk(vk, ctx) {
  if (vk.type !== "childpage") return unknownVk();
  return resolveBuiltPageEntry(ctx.page, ctx.pageKey, "this child page");
}
// EVIDENCE — a deliverable no page body can prove (the page-DESIGN pass, a ⚠ Confirm item). Two independent
// writers must agree before it closes: the read-only verifier files the record under the engine-derived id, and a
// SEPARATE judge marks it convincing. Silence is NOT consent — an absent judge leaves the row unverified, so a
// self-asserted "done" cannot close it; `convincing: false` (or a `false` record) is a hard MISSING.
function resolveEvidenceVk(vk, ctx) {
  if (vk.type !== "evidence") return unknownVk();
  // `part` routes to the split verdict (see `qualityGateRows`). Every OTHER evidence row (a ⚠ Confirm
  // item, an unfolded child page) carries no `part` and keeps the original combined behavior unchanged below.
  if (vk.part === "filed") return resolveEvidenceFiledPart(vk, ctx);
  if (vk.part === "judged") return resolveEvidenceJudgedPart(vk, ctx);
  return resolveEvidenceCombinedVk(vk, ctx);
}
function resolveEvidenceCombinedVk(vk, ctx) {
  const rec = ctx.root?.evidence?.[vk.id];
  const judged = ctx.root?.judge?.[vk.id]?.convincing;
  const need = `\`${esc(vk.id)}\` (needs ${(vk.requires || EVIDENCE_REQUIRES).join(" + ")}${vk.allowNoDiff ? " (or components: [] + noChangesReason)" : ""}) + an independent judge verdict`;
  // A record filed as `false` is the VERIFIER stating the deliverable is genuinely absent, so it is a hard
  // MISSING — the judge never overrides it, because a judge rules on records and does not create them.
  // But it must not be reported as the JUDGE's doing. A live run filed `false` here while the judge, having
  // read the built page, wrote `convincing: true` and named the replacement elements it found by name; the
  // row said "judge verdict filed as `false`" — blaming the judge for a verdict it did not write, and hiding
  // the one signal that actually mattered: the two roles DISAGREE, so one of them is wrong about the page.
  // Surface both, and say which way to resolve it.
  if (rec === false) {
    const why = ctx.root?.judge?.[vk.id]?.why;
    let contradiction = "";
    if (judged === true) {
      const whyText = why ? ` ("${esc(String(why)).slice(0, 240)}")` : "";
      contradiction = ` — NOTE: the judge reviewed it and DISAGREES${whyText}. One of the two is wrong about the built page: re-file the record with what is actually there, or confirm the deliverable really is absent.`;
    }
    return ["❌ MISSING", `evidence record ${need} was FILED AS \`false\` by the verifier — reported genuinely absent${contradiction}`, "missing"];
  }
  if (judged === false) return ["❌ MISSING", `the judge REJECTED the evidence for ${need}${ctx.root.judge[vk.id].why ? " — " + esc(String(ctx.root.judge[vk.id].why)) : ""}`, "missing"];
  if (evidenceComplete(rec, vk.requires, vk.allowNoDiff) && judged === true) return ["✅ Done", `evidence filed under \`${esc(vk.id)}\` and judged convincing`, "ok"];
  if (!evidenceComplete(rec, vk.requires, vk.allowNoDiff)) return ["⚠ verify", `no complete evidence record under ${need}`, "unverified", "verifier"];
  return ["⚠ verify", `evidence filed under \`${esc(vk.id)}\` but NOT judged — a record nobody reviewed is not a closed row`, "unverified", "verifier", { unjudged: vk.id }];
}
// the FILED half in isolation: did the verifier file a complete record? Deliberately silent about the
// judge (that is the other row's question) — reusing `resolveEvidenceCombinedVk`'s wording would have this row's
// status swing on a fact it does not claim to check.
function resolveEvidenceFiledPart(vk, ctx) {
  const rec = ctx.root?.evidence?.[vk.id];
  const need = `\`${esc(vk.id)}\` (needs ${(vk.requires || EVIDENCE_REQUIRES).join(" + ")}${vk.allowNoDiff ? " (or components: [] + noChangesReason)" : ""})`;
  if (rec === false) return ["❌ MISSING", `evidence record ${need} was FILED AS \`false\` by the verifier — reported genuinely absent`, "missing"];
  if (evidenceComplete(rec, vk.requires, vk.allowNoDiff)) return ["✅ Done", `evidence filed under \`${esc(vk.id)}\``, "ok"];
  return ["⚠ verify", `no complete evidence record under ${need}`, "unverified", "verifier", { awaiting: true }];
}
// The judged half with no complete record under it: a verdict filed over nothing is wrong, and no verdict yet is a
// row still waiting for its record (`awaiting`).
function judgedWithoutRecord(judged, need) {
  if (judged === true) {
    return ["⚠ verify", `a verdict was filed under ${need} but no complete evidence record was — there is nothing for it to be about`,
      "unverified", "verifier"];
  }
  return ["⚠ verify", `not judged yet — no complete evidence record has been filed under ${need} for a judge to review`,
    "unverified", "verifier", { awaiting: true }];
}
// the JUDGED half in isolation: did an independent judge find the filed record convincing? A run
// that filed a complete record but was never reviewed reads ⚠ HERE (not ✅, the way a combined row could
// look identical to a run that skipped the design pass) — distinct from "not judged because there is nothing yet
// to judge", which points the reader at the row above instead of at the judge.
function resolveEvidenceJudgedPart(vk, ctx) {
  const rec = ctx.root?.evidence?.[vk.id];
  const judged = ctx.root?.judge?.[vk.id]?.convincing;
  const why = ctx.root?.judge?.[vk.id]?.why;
  const need = `\`${esc(vk.id)}\``;
  if (rec === false) {
    let contradiction = "";
    if (judged === true) {
      const whyText = why ? ` ("${esc(String(why)).slice(0, 240)}")` : "";
      contradiction = ` — NOTE: the judge reviewed it and DISAGREES${whyText}. One of the two is wrong about the built page.`;
    }
    return ["❌ MISSING", `evidence record ${need} was FILED AS \`false\` — there is nothing for a judge to confirm${contradiction}`, "missing"];
  }
  if (judged === false) return ["❌ MISSING", `the judge REJECTED the evidence for ${need}${why ? " — " + esc(String(why)) : ""}`, "missing"];
  // A VERDICT IS ABOUT A RECORD, so there must be one. Checked BEFORE the verdict closes the row, the way the
  // filed half and the combined row already check it: a `convincing: true` filed under an id carrying no complete
  // record closes a row over nothing.
  if (!evidenceComplete(rec, vk.requires, vk.allowNoDiff)) return judgedWithoutRecord(judged, need);
  // A RAISED FINDING IS OWNED BY A DECISION, NOT BY THE RECORD THAT RAISED IT. The row's label allows a finding to
  // be raised rather than fixed, so the question is not whether findings exist but whether anyone took them: the
  // decision log claims a row by naming its published id, and a record that raises findings under a row no
  // decision names leaves the work with nobody. Read only when the engine composed the claim list — a payload
  // assembled before it existed says nothing about ownership and must not be read as saying "none".
  if (judged === true && Array.isArray(ctx.root?.decisionClaims)
      && declaresFindings(rec) && !ctx.root.decisionClaims.includes(vk.id)) {
    return ["⚠ verify", `the record under ${need} raises findings and no decision in \`decisions.md\` /`
      + " `findings.md` names this row — a finding raised rather than fixed is closed by a decision that takes it,"
      + " not by a verdict", "unverified", "verifier"];
  }
  if (judged === true) return ["✅ Done", `judged convincing for ${need}`, "ok"];
  return ["⚠ verify", `evidence filed under ${need} but NOT judged — a record nobody reviewed is not a closed row`, "unverified", "verifier", { unjudged: vk.id }];
}
// Does the record RAISE a finding — one it did not fix, which someone therefore has to own? Only `findingsRaised`
// answers that: `findings` is the pass's own record of what it looked at and settled, and a pass that fixed what it
// found owes nobody a decision. A LIST with entries is the only form that raises anything; the same field is also
// written as prose ("None requiring a fix."), which states no finding to own.
const declaresFindings = (rec) => Array.isArray(rec?.findingsRaised) && rec.findingsRaised.length > 0;
// Is an evidence record complete? Every required field must carry a value of the RIGHT SHAPE, not merely a value.
// The earlier predicate ended in `v != null`, so `components: false`, `components: {}` and `referencePage: 0` all
// counted as a complete record and closed the row — a record that names no page and lists no component proves
// nothing, and the judge is handed junk to bless. Each required field is typed; anything else is incomplete
// (⇒ ⚠ unverified, never a silent pass). Extracted so `resolveEvidenceVk` stays under Sonar CC 15.
const nonBlankString = (v) => typeof v === "string" && v.trim() !== "";
const nonEmptyStringList = (v) => Array.isArray(v) && v.length > 0 && v.every(nonBlankString);
// an evidence row that allows it (today, only `#quality-gates`) accepts an EMPTY `components` list
// as complete, but ONLY paired with a non-blank `noChangesReason` on the same record: the empty list alone still
// proves nothing (that is exactly the silence this shape must not let through), the reason is what earns the pass.
// A row that does NOT set `allowNoDiff` never reaches this branch — `nonEmptyStringList` still gates it alone.
const componentsFieldOk = (v, rec, allowNoDiff) =>
  nonEmptyStringList(v) || (allowNoDiff === true && Array.isArray(v) && v.length === 0 && nonBlankString(rec?.noChangesReason));
// Per-field shape for the fields the engine itself requires. A `requires` entry with no entry here falls back to
// the STRICT generic shape (a non-blank string, or a non-empty list of non-blank strings) — deliberately not an
// "unknown field ⇒ accept" escape, which would reintroduce the same hole under another name.
const EVIDENCE_FIELD_SHAPE = { referencePage: nonBlankString, components: componentsFieldOk };
const evidenceFieldOk = (k, v, rec, allowNoDiff) =>
  (EVIDENCE_FIELD_SHAPE[k] || ((x) => nonBlankString(x) || nonEmptyStringList(x)))(v, rec, allowNoDiff);
function evidenceComplete(rec, requires, allowNoDiff) {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return false;
  return (requires || EVIDENCE_REQUIRES).every((k) => evidenceFieldOk(k, rec[k], rec, allowNoDiff));
}
// LIST-PAGE deliverables, MEASURED off the built page. A column set and a filter bar are IN the page body, so they
// are the same class of check as a form field and get the same treatment: match the expected identities against what
// the page actually carries. Never close a body-answerable row on a filed record — that lets a build agent's own
// claim stand in for the page.
//
// Columns match by their `PDS_*` CODE, which is the grid's own identity for a column (`walkGridColumnCodes`); a
// filter matches by ELEMENT NAME off the ordinary flattened ops, because a quick filter IS a named page item and
// was always visible there. Both keep D6's tri-state: no entry for the page is `⚠ unverified` (nobody looked), a
// page reported absent or built short is `❌ MISSING`, and the message NAMES what is missing so the repair is
// mechanical rather than a re-derivation.
// `vk.columns` pairs each classic column with the `PDS_*` code the ChangeSet emitted for it, so the gate matches the
// EXACT string the builder was told to write — the mapping is never re-derived here, where it could drift from the
// emission side and fail a correctly built page.
function resolveListColumnsVk(vk, ctx) {
  const want = (vk.columns || []).filter((c) => c?.code);
  if (!want.length) return ["⚠ verify", "no expected column set was published — nothing to match against", "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, `the ${want.length} expected list column(s)`);
  // D6's third state: the entry is `false`, i.e. the verifier looked and reports the page as NOT BUILT. Still a hard
  // MISSING, but never described as an empty grid — the repair is to build the page, not to add columns to one.
  if (ctx.page === false) return ["❌ MISSING", `the list page is reported as NOT BUILT, so none of the ${want.length} expected column(s) exist`, "missing"];
  const { codes: built, anchored } = ctx.gridColumns;
  // A page that was fetched but carries NO grid columns at all is a different failure from one missing a few: the
  // grid was never configured, so say that instead of listing every column as individually absent. The two ways of
  // arriving there read differently, because the repair differs: an EMPTY grid is a build defect, whereas a page with
  // no grid node at all is either the wrong page or a payload taken from the wrong source.
  const where = anchored ? ` (\`${LIST_GRID}\` carries no \`columns\`)` : ` (no \`${LIST_GRID}\` node on the page, and no columns anywhere on it — check that this payload is the LIST page)`;
  if (!built.size) return ["❌ MISSING", `NO grid columns on the built list page — the ${want.length} expected column(s) were not configured${where}`, "missing"];
  const missing = want.filter((c) => !built.has(c.code));
  const from = anchored ? "" : ` — NB: matched outside \`${LIST_GRID}\` (no such node on the page), so confirm the grid itself carries them`;
  // Anchored ⇒ a real ✅. Unanchored means the grid was not found at all, which is nearer "wrong payload" than "done",
  // so it reads ⚠ verify — status and outcome agree, as they do for every other row in this file.
  if (!missing.length && anchored) return ["✅ Done", `${want.length} of ${want.length} expected columns matched BY CODE on the built list page`, "ok"];
  if (!missing.length) return ["⚠ verify", `${want.length} of ${want.length} expected columns matched BY CODE${from}`, "unverified"];
  const overflow = missing.length > 8 ? "…" : "";
  const named = missing.slice(0, 8).map((c) => `${esc(String(c.name))} (\`${esc(String(c.code))}\`)`).join(", ");
  return ["❌ MISSING", `${want.length - missing.length}/${want.length} expected columns present — missing: ${named}${overflow}`, "missing"];
}
// The machine rows of the Detail features block: each detail quick filter must be a `crt.QuickFilter` under the name
// the plan published, each field Classic made read-only must be built read-only, and a related list whose Classic
// row actions changed must declare its row toolbar. Every other row of the block is a decision or a build note.
// A detail's names as a related-list check reads them: its element name on the Classic page, and its schema name
// when that differs (`gridForDetail` looks a grid up under either). The schema name is a fallback only while it
// names one detail on the page: two instances of one Classic schema (`Paid` and `Pending`, both `PaymentDetail`)
// are told apart by their element names alone, and `sharedSchema` keeps the schema for the not-found text.
function detailListNames(d, schemaUses) {
  const name = d.element || d.detailSchema;
  if (!d.detailSchema) return { name };
  const uses = schemaUses?.get(d.detailSchema) || 1;
  if (uses > 1) return { name, sharedSchema: { schema: d.detailSchema, uses } };
  return d.detailSchema === name ? { name } : { name, schema: d.detailSchema };
}
function detailSchemaUses(details) {
  const uses = new Map();
  for (const d of details) if (d.detailSchema) uses.set(d.detailSchema, (uses.get(d.detailSchema) || 0) + 1);
  return uses;
}
const sortedListItem = (l) => "`" + esc(l.name) + "` (" + esc(l.column || "column not read") + " " + l.direction + ")";
function detailFeatureCheckRows(cs) {
  const rows = [];
  const toolbarLists = [], unlinked = [], sorted = [];
  const details = (cs.details || []).filter(placed);
  const schemaUses = detailSchemaUses(details);
  for (const d of details) {
    for (const q of d.features?.quickFilters || []) {
      rows.push({ deliverableId: `detail-filter:${q.element}`, label: `Detail quick filter \`${esc(q.element)}\` (${esc(q.kind)}, \`${esc(q.attribute)}\`) on ${detailName(d)}`,
        vk: { type: "detailfilter", n: 1, names: [q.element] } });
    }
    const known = detailListNames(d, schemaUses);
    const dropped = droppedRowActions(d);
    if (dropped.names.length || d.addMode?.rowActionsRemoved?.length || d.addMode?.customAction) toolbarLists.push({ ...known, drop: dropped.requests, noToolbar: dropped.noToolbar });
    if (d.addMode?.rowsOpenNothing) unlinked.push(known);
    if (d.features?.sort) sorted.push({ ...known, column: d.features.sort.column, direction: d.features.sort.direction });
  }
  const quoted = (lists) => lists.map((l) => "`" + esc(l.name) + "`").join(", ");
  if (toolbarLists.length) rows.push({ deliverableId: "detail-row-toolbar", label: `Related lists with changed row actions declare \`rowToolbarItems\` without the actions Classic did not offer: ${quoted(toolbarLists)}`, vk: { type: "rowtoolbar", n: toolbarLists.length, names: toolbarLists.map((l) => l.name), lists: toolbarLists } });
  if (unlinked.length) rows.push({ deliverableId: "detail-row-links", label: `Related lists whose rows open nothing set \`features.cells.disableLinks: true\`: ${quoted(unlinked)}`, vk: { type: "rowlinks", n: unlinked.length, lists: unlinked } });
  if (sorted.length) rows.push({ deliverableId: "detail-sort", label: `Related lists keep Classic's row order in \`sortingConfig.default\`: ${sorted.map(sortedListItem).join(", ")}`, vk: { type: "listsort", n: sorted.length, lists: sorted } });
  const readOnly = (cs.viewConfigDiff || []).filter((o) => isField(o) && o.values?.readOnlyStatic).map((o) => o.name);
  if (readOnly.length) rows.push({ deliverableId: "fields-readonly-static", label: `Fields read-only in Classic built read-only × ${readOnly.length}`, vk: { type: "readonly", n: readOnly.length, names: readOnly } });
  return [...rows, ...inheritedConditionRows(cs), ...unroutedDetailFeatureRows(cs)];
}
// One row per inherited detail whose template layer checks who sees it: the built page's code names each condition,
// or a decision drops them. A detail the user does not build takes its row with it.
function inheritedConditionRows(cs) {
  return (cs.inheritedDetails || []).filter((d) => d.conditions?.length).map((d) => {
    const name = d.schemaName || d.key;
    return { deliverableId: `inherited-condition:${name}`, dropsWith: [`confirm:detail-inherited:${name}`, `confirm:detail-inherited-condition:${name}`],
      label: `Inherited detail \`${esc(name)}\` keeps the conditions of its template layer: ${conditionsText(d.conditions, esc)}`,
      vk: { type: "inheritedcondition", detail: name, conditions: d.conditions.map((c) => ({ kind: c.kind, name: c.name })) } };
  });
}
// A plan row that asks for a decision must reach a builder or a person: its ⚠ Confirm item is what becomes a task
// row, and what a recorded decision closes. A ⚠ decide row whose item is missing from the page's questions would
// leave the feature with no task row and no decision, so it is a row of its own that `--verify` never passes.
function unroutedDetailFeatureRows(cs) {
  const asked = new Set((cs.needsDecision || []).filter((n) => n.kind === DETAIL_FEATURE_KIND).map((n) => n.item));
  return (cs.details || []).filter((d) => !d.unplaced).flatMap((d) => detailFeatureQuestions(d)
    .map((q) => detailFeatureItem(d, q.feature)).filter((item) => !asked.has(item))
    .map((item) => ({ deliverableId: `unrouted:${DETAIL_FEATURE_KIND}:${item}`, label: `Plan row \`${esc(item)}\` asks for a decision but has no ⚠ Confirm item`,
      vk: { type: "unrouted", item } })));
}
// An unrouted plan row is never built and never decided, so nothing on a built page closes it.
function resolveUnroutedVk(vk) {
  return ["❌ MISSING", `the plan row \`${esc(vk.item)}\` was left without a task row or a recorded decision — re-run the plan so it reaches ⚠ Confirm, then build it or record the person's decision`, "missing"];
}
// A field Classic made read-only must be read-only on the built page. A field that is absent is the Fields row's
// failure, not this one's, so it reads unverified here.
function resolveReadonlyVk(vk, ctx) {
  const want = [...new Set(vk.names || [])];
  if (ctx.entryAbsent) return absentEntry(ctx, `the read-only fields ${want.join(", ")}`);
  const byName = new Map(ctx.ops.filter((o) => o.name).map((o) => [o.name, o]));
  const editable = want.filter((n) => byName.has(n) && byName.get(n).readonly !== true);
  if (editable.length) return ["❌ MISSING", `${editable.map((n) => esc(String(n))).join(", ")} built EDITABLE — Classic made ${editable.length > 1 ? "them" : "it"} read-only for every record`, "missing"];
  const absent = want.filter((n) => !byName.has(n));
  if (absent.length) return ["⚠ verify", `${absent.map((n) => esc(String(n))).join(", ")} not found on the built page — the Fields row reports it; read-only not checked`, "unverified"];
  return ["✅ Done", `${want.length} field(s) built read-only, as in Classic`, "ok"];
}
// A related list whose Classic row actions changed must declare its row toolbar (`rowToolbarItems`), or the built list
// shows the standard actions Classic took away.
// The list is found by the Classic detail's element name: the grid named exactly after it, else the one grid named
// `<Detail>` plus a grid suffix (`DataGrid`, `Grid`, `List`, `ListGrid`, `DataTable`). Another grid whose name merely
// starts with it (`Activity` vs `ActivityTypeGrid`) is never matched; two candidates are ambiguous. A list the engine
// cannot find, or cannot tell apart, stays unverified, never Done.
const GRID_TYPE = /DataGrid|DataTable|ListGrid/;
const GRID_NAME_SUFFIX = /^(?:DataGrid|Grid|List|ListGrid|DataTable)$/;
function gridNamedAfter(ops, n) {
  const grids = ops.filter((o) => o.name && GRID_TYPE.test(o.type || ""));
  const exact = grids.filter((o) => o.name === n);
  const found = exact.length ? exact : grids.filter((o) => o.name.startsWith(n) && GRID_NAME_SUFFIX.test(o.name.slice(n.length)));
  if (found.length > 1) return { ambiguous: found.map((o) => o.name) };
  return found.length ? { grid: found[0] } : {};
}
const ambiguousGrids = (w) => esc(String(w.n)) + " (" + w.ambiguous.map((g) => esc(g)).join(", ") + ")";
// A Classic detail has two names: its element on the Classic page (`l.name`) and its schema (`l.schema`, set only when
// it differs). A task card can call the detail by either, so both are looked up, the element name first.
const detailNames = (l) => [...new Set([l.name, l.schema].filter(Boolean).map(String))];
const detailGridLabel = (l) => esc(String(l.name)) + (l.schema && l.schema !== l.name ? ` (schema ${esc(String(l.schema))})` : "");
// The grid of a Classic detail: the grid a build task recorded for it under either of its names (`Grid for <Detail>:
// <Grid>`, the page's records on `ctx.builtGrids`), else the grid named after either name. A recorded name no grid on
// the page carries falls back to the next record, then to the Classic names, and the text says so.
function gridForDetail(ctx, l) {
  // A detail with no element name of its own, whose schema other details on the page share, cannot be told apart.
  if (l.sharedSchema && l.name === l.sharedSchema.schema) return { sharedUnnamed: true };
  const names = detailNames(l);
  const recorded = names.filter((n) => ctx.builtGrids?.get(n)).map((n) => ({ under: n, grid: ctx.builtGrids.get(n) }));
  for (const r of recorded) {
    const grid = ctx.ops.find((o) => o.name === r.grid && GRID_TYPE.test(o.type || ""));
    if (grid) return { grid, recorded: r.grid };
  }
  // A grid found under one name wins over an ambiguous match under the other; the ambiguity names the name it came from.
  const byName = names.map((n) => ({ ...gridNamedAfter(ctx.ops, n), n }));
  const found = byName.find((f) => f.grid) || byName.find((f) => f.ambiguous) || {};
  return { ...found, ...(recorded.length ? { recordedAbsent: recorded[0] } : {}) };
}
function gridNotFoundText(l, found) {
  const shared = l.sharedSchema;
  if (found.sharedUnnamed) return `a detail of ${esc(String(l.name))} has no element name on the Classic page, and ${shared.uses} details on the page use that schema, so its grid cannot be told apart`;
  const after = `no grid named after ${detailGridLabel(l)} on the built page`;
  const rec = found.recordedAbsent;
  const text = rec ? `no grid named \`${esc(rec.grid)}\` (the grid recorded for ${esc(rec.under)}) and ${after}` : after;
  return shared ? `${text} (its schema ${esc(shared.schema)} is used by ${shared.uses} details on the page, so a grid or record under the schema name cannot tell them apart — record it under ${esc(String(l.name))})` : text;
}
// One check over the related lists a vk names (`lists`, or the older `names`): each list's grid is found by the name
// a build task recorded for it or by the Classic detail's names (`gridForDetail`), and `gapOf(grid, list, ctx)`
// returns `{ missing }` for a setting the grid lacks, `{ unverified }` when it cannot tell, or null when the grid
// matches Classic. A list that is missing or ambiguous on the built page stays unverified, never Done.
function resolveDetailGridVk(vk, ctx, what, gapOf) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the related lists' ${what}`);
  const lists = vk.lists || (vk.names || []).map((name) => ({ name }));
  const missing = [];
  const unverified = [];
  let byRecord = 0;
  for (const l of lists) {
    const found = gridForDetail(ctx, l);
    const gap = found.grid ? gapOf(found.grid, l, ctx) : null;
    if (found.recorded) byRecord++;
    if (found.ambiguous) unverified.push(`more than one grid is named after ${ambiguousGrids(found)}`);
    else if (!found.grid) unverified.push(gridNotFoundText(l, found));
    else if (gap?.missing) missing.push(gap.missing);
    else if (gap?.unverified) unverified.push(gap.unverified);
  }
  if (missing.length) return ["❌ MISSING", missing.join("; "), "missing"];
  if (unverified.length) return ["⚠ verify", `${unverified.join("; ")} — confirm the ${what} on the stand, or record the built grid as \`Grid for <Detail>: <Grid>\``, "unverified"];
  const how = byRecord ? `matched by the grid name a build task recorded (${byRecord} of ${lists.length}) and by name` : "matched by name";
  return ["✅ Done", `${lists.length} list(s): ${what} as Classic had, ${how}`, "ok"];
}
// A related list whose Classic row actions changed declares its row toolbar, without any action Classic did not offer
// (a request among `drop`), and with no toolbar shown when no action remains (`features.rows.toolbar: false`).
function rowToolbarGap(grid, l) {
  const n = esc(String(l.name));
  if (!grid.rowToolbar) return { missing: `${n} built without \`rowToolbarItems\` — a list with changed row actions shows the standard ones` };
  const offered = (l.drop || []).filter((r) => (grid.rowToolbarRequests || []).includes(r));
  if (offered.length) return { missing: `${n} still offers ${offered.map((r) => "`" + esc(r) + "`").join(", ")} — Classic did not offer it on a row` };
  return l.noToolbar && grid.rowToolbarOff !== true ? { missing: `${n} shows a row toolbar with no action left (\`features.rows.toolbar\` is not \`false\`)` } : null;
}
const resolveRowToolbarVk = (vk, ctx) => resolveDetailGridVk(vk, ctx, "row toolbars", rowToolbarGap);
// A related list whose rows open nothing does not link its primary column (`features.cells.disableLinks: true`).
const resolveRowLinksVk = (vk, ctx) => resolveDetailGridVk(vk, ctx, "row links", (grid, l) => (grid.linksDisabled === true ? null
  : { missing: `${esc(String(l.name))} built with row links — Classic rows open nothing; set \`features.cells.disableLinks: true\`` }));
// A related list keeps Classic's row order: the attribute its grid binds (`items: "$X"`) carries
// `modelConfig.sortingConfig.default` with the same column first, in the same direction.
function listSortGap(grid, l, ctx) {
  const n = esc(String(l.name));
  if (!l.column) return { unverified: `${n}: the Classic sort column was not read` };
  const attr = typeof grid.items === "string" ? grid.items.replace(/^\$/, "") : null;
  if (!ctx.vmAttributes || !attr) return { unverified: `${n}: the built page's view-model attributes were not reported` };
  const first = ctx.vmAttributes[attr]?.modelConfig?.sortingConfig?.default?.[0];
  if (first && first.columnName === l.column && String(first.direction || "").toLowerCase() === l.direction) return null;
  const actual = first ? `by \`${esc(String(first.columnName))}\` ${esc(String(first.direction))}` : "in the default order";
  return { missing: `${n} loads ${actual}, not \`${esc(l.column)}\` ${l.direction} — set the list's \`sortingConfig.default\`` };
}
const resolveListSortVk = (vk, ctx) => resolveDetailGridVk(vk, ctx, "sort order", listSortGap);
// A filter row needs BOTH halves: the element name AND `crt.QuickFilter`. Name alone closed on any component that
// happened to carry the name — and the control IS the deliverable here, which is why the unit publishes the type.
// The same check serves the list page's filter bar and a related list's quick filter on the form page; only the words
// that name the surface differ.
const FILTER_SURFACE = {
  list: { page: "list page", short: "the registry filter bar is short this filter", lost: "the filter bar needs the quick-filter control, not a field with the same name" },
  detail: { page: "page", short: "the related list is short this quick filter", lost: "the user's filter control is gone; a plain field or a fixed filter does not replace it" },
};
function resolveQuickFilterVk(vk, ctx, surface) {
  const w = FILTER_SURFACE[surface];
  const want = [...new Set(vk.names || [])];
  if (!want.length) return ["⚠ verify", "no expected filter element was published — nothing to match against", "unverified"];
  if (ctx.entryAbsent) return absentEntry(ctx, `the quick filter ${want.join(", ")}`);
  if (ctx.page === false) return ["❌ MISSING", `the ${w.page} is reported as NOT BUILT, so ${want.join(", ")} does not exist`, "missing"];
  const byName = new Map(ctx.ops.filter((o) => o.name).map((o) => [o.name, o.type || ""]));
  const missing = want.filter((n) => !byName.has(n));
  // Present under the right name but the WRONG type is its own failure, and it must not read as absent: the element
  // is there, so the repair is to change its type rather than to add a filter.
  const wrongType = want.filter((n) => byName.has(n) && byName.get(n) !== LIST_FILTER_TYPE);
  if (!missing.length && !wrongType.length) return ["✅ Done", `${want.join(", ")} present on the built ${w.page} as \`${LIST_FILTER_TYPE}\` (matched BY NAME + TYPE)`, "ok"];
  // An op list with no names at all cannot answer identity — that is a payload problem, not a build defect.
  if (ctx.ops.length && !byName.size) return ["⚠ verify", `identity NOT checked — the built ${w.page} returned ${ctx.ops.length} component(s) but NOT ONE carries an element name; re-run get-page and pass \`bundle.viewConfig\` VERBATIM`, "unverified"];
  if (wrongType.length) {
    const built = wrongType.map((n) => esc(String(n)) + " is built as `" + esc(byName.get(n) || "an untyped component") + "`").join(", ");
    return ["❌ MISSING", `${built}, not \`${LIST_FILTER_TYPE}\` — ${w.lost}`, "missing"];
  }
  return ["❌ MISSING", `NO ${missing.map((n) => esc(String(n))).join(", ")} on the built ${w.page} — ${w.short}`, "missing"];
}
const VK_LIST = new Set(["listcolumns", "listfilter"]);
const VK_PLACEMENT = new Set(["placement"]);
const VK_ENTITY = new Set(["entity"]);
const VK_PROCESS_PARAMS = new Set(["processparams"]);
const VK_CHILDPAGE = new Set(["childpage"]);
const VK_EVIDENCE = new Set(["evidence"]);
const unknownVk = () => ["⚠ verify", "confirm on-stand", "unverified"];
// A row that is deliberately NOT a deliverable (an approved cross-section boundary). Resolved BEFORE any
// `vk` lookup and tallied as `skip`, so it can never become MISSING or unverified — there is nothing to build. It
// stays a visible row: a boundary the reader cannot see is a boundary the next round re-litigates.
const naRow = (r) => [`N/A — ${esc(r.na)}`, "not a deliverable of this plan — nothing to build, nothing to check", "skip"];
// An informational row: recorded so the ledger is complete, never a thing to confirm on the stand.
const infoRow = (r) => ["ℹ noted", esc(r.info), "skip"];

// ===== the resolvers that turn "☐ confirm on-stand" rows into machine rows ===========================

// A method/element name in a DEFINITION or CALL position — not a bare mention. Run over `codeOnly` output.
const defOrCall = (code, name) => new RegExp(String.raw`(?:function\s+|\.|\b)${reEsc(name)}\s*[(:=]`).test(code);
// Common platform identifiers that occur as ordinary Freedom handler scaffolding (`next?.handle(request)`,
// `filters: …`, `{ handle: … }`). A name/def/call match on ANY of these is not evidence of a real Classic-method
// port, so the handler row degrades to confirm-on-stand rather than reading a false ✅. Distinctive method names
// (onSaved, setContactInfo, getRequestStatusFilter) are unaffected and still close on a def or a call.
const HANDLER_NAME_DENY = new Set(["init", "save", "open", "close", "load", "handle", "handler", "request", "next", "value", "items", "filters", "filter", "config", "data", "validate"]);
// A handler branch on an attribute change: `request.attributeName === "X"` in any quoting / spacing.
const attrBranchIn = (src, attr) => new RegExp(`attributeName\\s*[=!]==?\\s*["'\`]${reEsc(attr)}["'\`]|["']attributeName["']\\s*:\\s*["']${reEsc(attr)}["']`).test(src);
// HANDLERS. A Freedom port rarely keeps the Classic method name (measured: 2 of 10 on a real run — `setContactInfo`
// became `reloadCommunicationOptions`, a filter method became a declarative filter). So the match is, in order: the
// method name · the caller it was folded under · a handler BRANCH on the method's Classic trigger (the attribute
// whose change ran it, the control it was bound to). None of them ⇒ ⚠ unverified, never MISSING: a port under
// another name is legitimate, and the text says what to record so the row can be judged.
// A handler recognised by one of the method's Classic TRIGGERS: a branch on the attribute whose change ran it, or
// a reference to the control it was bound to. Extracted so resolveHandlerVk stays under Sonar's ceiling.
function handlerTriggerMatch(vk, src, code) {
  for (const t of vk.triggers || []) {
    if (t.kind === "attribute-dependency" && t.attribute && attrBranchIn(src, t.attribute))
      return ["✅ Done", `a handler branches on attribute \`${esc(t.attribute)}\` — the Classic trigger of \`${esc(vk.parent || vk.method)}\``, "ok"];
    if (t.kind === "control" && t.element && defOrCall(code, t.element))
      return ["✅ Done", `a handler names the control \`${esc(t.element)}\` that bound \`${esc(vk.method)}\``, "ok"];
  }
  return null;
}
// The handler source with its comments blanked and its strings kept: a request type is a string, and a request
// named only in a comment is not sent.
// Where the string opened at `i` ends: one past its unescaped closing quote, or -1 when it has none. A `'` or `"`
// string cannot cross a line end; a template literal can. A quote with no twin (`/'/g` in a regex literal) is not
// a string, so the caller keeps scanning after it and the comments that follow are still blanked.
function stringEnd(src, i) {
  const quote = src[i];
  let j = i + 1;
  while (j < src.length && src[j] !== quote) {
    if (src[j] === "\n" && quote !== "`") return -1;
    j += src[j] === "\\" ? 2 : 1;
  }
  return j < src.length ? j + 1 : -1;
}
// Where the comment opened at `i` ends: a line comment at its newline (kept), a block comment past its `*/`.
function commentEnd(src, i) {
  if (src[i + 1] === "/") {
    const eol = src.indexOf("\n", i);
    return eol < 0 ? src.length : eol;
  }
  const close = src.indexOf("*/", i + 2);
  return close < 0 ? src.length : close + 2;
}
const QUOTES = new Set(['"', "'", "`"]);
// One linear pass: a quote opens a string that runs to its unescaped twin, `//` and `/*` open a comment.
function withoutComments(s) {
  const src = String(s);
  const out = [];
  let i = 0;
  while (i < src.length) {
    let end = i + 1;
    const close = QUOTES.has(src[i]) ? stringEnd(src, i) : -1;
    if (close > 0) {
      end = close;
      out.push(src.slice(i, end));
    } else if (src[i] === "/" && (src[i + 1] === "/" || src[i + 1] === "*")) {
      end = commentEnd(src, i);
      out.push(" ");
    } else {
      out.push(src[i]);
    }
    i = end;
  }
  return out.join("");
}
// Is `name` a function the page itself defines (`function name(`, `const name = `, a `name:` / `name(` member)?
const definedIn = (code, name) => new RegExp(String.raw`function\s+${reEsc(name)}\s*\(|\b(?:const|let|var)\s+${reEsc(name)}\s*=|[{,]\s*${reEsc(name)}\s*[:(]`).test(code);
// A request a page sends: a handler's `type: "<request>"` or an element's `request: "<request>"` in the view config.
// A handler DECLARING it (`request: "<request>", handler: …`) only answers it, so the declaration alone is not a
// sender.
const requestLiteral = (request) => String.raw`["'\`]${reEsc(request)}["'\`]`;
// A request sent from code: `type: "<request>"` (an `executeRequest` / `next?.handle` payload).
const typeSent = (src, request) => new RegExp(String.raw`\btype\s*:\s*${requestLiteral(request)}`).test(src);
function requestSent(src, viewConfigJson, request) {
  return typeSent(src, request) || new RegExp(String.raw`"request"\s*:\s*${requestLiteral(request)}`).test(viewConfigJson);
}
const requestDeclared = (src, request) => new RegExp(String.raw`\brequest\s*:\s*["'\`]${reEsc(request)}["'\`]`).test(src);
// What a `Ported as` line may name: a page function (`applyRights`) or a dotted symbol — a request type
// (`usr.SetCanEditRequest`) or `Module.function`. Anything else is named back as not a symbol.
const PAGE_FUNCTION = new RegExp(`^${IDENT}$`);
const PLATFORM_REQUEST_PREFIX = "crt.";
const DOTTED_SYMBOL = new RegExp(String.raw`^(${IDENT})\.(${IDENT})$`);
// A page function: one the page defines, called bare. A platform name (`handle`, `save`) is Freedom scaffolding —
// every handler ends in `next?.handle(request)` — so it names no port.
function pageFunctionVerdict(code, sym) {
  if (HANDLER_NAME_DENY.has(sym)) return { ok: false, text: `\`${esc(sym)}\` is a platform name every handler uses, not a port` };
  if (!definedIn(code, sym)) return { ok: false, text: `the page defines no function \`${esc(sym)}\`` };
  return calledIn(code, sym, true) ? { ok: true, text: `a handler calls \`${esc(sym)}\`` } : { ok: false, text: `no handler calls \`${esc(sym)}\`` };
}
// A dotted symbol that is not a request: a module function, reached when the page declares the module in its
// `define()` deps (`--built.pages[<key>].deps`, get-page's `bundle.deps`, source or array) and a handler calls it —
// as `Module.fn(…)`, or through the name the page's factory gives the module (`bundle.args`: `contractPage.fn(…)`
// for `define(…, ["Module"], function(contractPage) …)`). Past a handler's own calls it is reached through the filed
// module sources (`--built.modules`): a module function a called one calls, in its own module or in a module that
// module imports, page -> module -> module (`walkModuleCalls`).
function moduleFunctionVerdict(sym, [, module, fn], ctx, code) {
  if (!ctx.aliases) return { ok: false, text: `\`${esc(sym)}\` is not a request the page sends, and the page entry carries no \`deps\` (its \`define()\` dependencies) to check it as a module function` };
  const alias = ctx.aliases.get(module);
  // One rule for both spellings: a call of the module's own member, never `x.Module.fn(…)` / `x.contractPage.fn(…)`.
  const via = ctx.aliases.has(module) ? [module, alias].filter(Boolean).find((name) => calledIn(code, `${name}.${fn}`, true)) : null;
  if (via === module) return { ok: true, text: `a handler calls \`${esc(sym)}\` from module \`${esc(module)}\`` };
  if (via) return { ok: true, text: `a handler calls \`${esc(alias)}.${esc(fn)}\` (\`${esc(alias)}\` is module \`${esc(module)}\` in the page's \`define()\`)` };
  // A call reached on the way holds only where the module defines the function, or where its source is not filed and
  // the call is all there is to read: a filed module without `fn` shows the symbol is not there.
  const walk = walkModuleCalls(ctx, moduleCallsIn(code, ctx.aliases), (m, f, bodies) => m === module && f === fn && (bodies === undefined || bodies.length > 0));
  if (walk.hit) return { ok: true, text: `a handler calls ${callPathText(walk.path)}` };
  const unfiled = walk.missing.length ? `; ${unfiledModuleText(walk.missing[0])}` : "";
  if (!ctx.aliases.has(module)) {
    return { ok: false, text: `module \`${esc(module)}\` is not among the page's \`define()\` deps, and no function a handler reaches in the modules they import calls \`${esc(sym)}\`${unfiled}` };
  }
  if (!alias) {
    return { ok: false, text: `no handler calls \`${esc(sym)}\`, and the page entry carries no \`args\` (its \`define()\` parameters) naming the module's local name — pass get-page's bundle whole${unfiled}` };
  }
  return { ok: false, text: `no handler calls \`${esc(sym)}\` or \`${esc(alias)}.${esc(fn)}\`${unfiled}` };
}
// ===== ports that are page configuration, not handler code: a validator, a converter, a dashboard widget ======
// The view-model attributes of a built page by name: get-page's merged `viewModelConfig.attributes`, and the ones a
// `viewModelConfigDiff` merges in (`path: ["attributes"]`, or `values.attributes` at the root).
function pageAttributes(entry) {
  const out = new Map();
  const add = (attrs) => {
    if (!isObj(attrs)) return;
    for (const [k, v] of Object.entries(attrs)) if (isObj(v)) out.set(k, { ...out.get(k), ...v });
  };
  add(entry?.viewModelConfig?.attributes);
  for (const op of Array.isArray(entry?.viewModelConfigDiff) ? entry.viewModelConfigDiff : []) {
    const at = Array.isArray(op?.path) ? op.path.join(".") : "";
    add(at === "attributes" ? op.values : op?.values?.attributes);
  }
  return out;
}
// What the configuration ports read off one built page, built once and kept on the page's verify ctx: the entry, its
// attributes, its view config as JSON (for converter bindings), and its components with each one's children.
function configView(ctx) {
  if (ctx._configView) return ctx._configView;
  const entry = entryObject(ctx.page);
  const components = viewComponents(entry?.viewConfig ?? null);
  const children = new Map();
  for (const c of components) {
    if (!children.has(c.parent)) children.set(c.parent, []);
    children.get(c.parent).push(c);
  }
  ctx._configView = { entry, attributes: pageAttributes(entry), viewJson: JSON.stringify(entry?.viewConfig ?? null), components, children };
  return ctx._configView;
}
// The attributes that carry validator `sym`: an entry of their `validators` whose `type` is the name.
const validatedAttributes = (view, sym) => [...view.attributes]
  .filter(([, a]) => isObj(a.validators) && Object.values(a.validators).some((v) => v?.type === sym)).map(([k]) => k);
// The attributes converter `sym` is applied to: a view-config binding `"$Attribute | sym"`, after other converters
// of the same chain too, with or without a `: parameter`.
function convertedAttributes(view, sym) {
  const re = new RegExp(String.raw`"\$([\w.]+)[^"]*?\|\s*${reEsc(sym)}(?![\w.$])`, "g");
  return [...new Set([...view.viewJson.matchAll(re)].map((m) => m[1]))];
}
const CONFIG_PORTS = [
  { kind: "validator", section: "validators", boundTo: validatedAttributes, unbound: "no view-model attribute lists it under `validators`" },
  { kind: "converter", section: "converters", boundTo: convertedAttributes, unbound: "no view-config binding applies it (`$Attribute | <converter>`)" },
];
// The Classic fields a handler row's port must sit on: the columns its validators guard and the attribute and columns
// of an attribute-dependency trigger. Empty when the Classic source names none.
function intendedFields(vk) {
  const out = new Set(vk.validates || []);
  for (const t of vk.triggers || []) {
    if (t?.attribute) out.add(t.attribute);
    for (const c of t?.columns || []) out.add(c);
  }
  return out;
}
// The names an attribute answers to: its own, and the column its `modelConfig.path` reads (`PDS.Amount` → `Amount`).
function attributeFieldNames(view, attr) {
  const p = view.attributes.get(attr)?.modelConfig?.path;
  return typeof p === "string" && p.includes(".") ? [attr, p.slice(p.indexOf(".") + 1)] : [attr];
}
// A declared port bound to `attrs`, held to the Classic field: ✅ when one of the attributes is that field, ❌ MISSING
// when none is, ⚠ when the Classic source names no field, since a binding to any attribute proves nothing then.
function boundFieldVerdict(view, attrs, fields, lead) {
  if (!fields.size) return { ok: false, onStand: true, text: `${lead} ${codeList(attrs)}, but the Classic method names no field to hold it to — confirm on the stand that it sits on the field the plan names` };
  const onField = attrs.filter((a) => attributeFieldNames(view, a).some((n) => fields.has(n)));
  const wanted = codeList([...fields]);
  if (onField.length) return { ok: true, text: `${lead} ${codeList(onField)}, the Classic field ${wanted}` };
  return { ok: false, missing: true, text: `${lead} ${codeList(attrs)}, not to the Classic field ${wanted}` };
}
// A validator or converter the page declares in its `validators` / `converters` section and binds to an attribute,
// held to the Classic field (`boundFieldVerdict`); `{ ok: false, missing: true, text }` when only one half is on the
// page, null when neither is. A
// platform one (a `crt.` name) is declared by the platform, so being bound is enough; a page entry
// that carries no section at all cannot show the declaration, so a bound name there is unverified, not missing.
function configPortVerdict(sym, ctx, vk = {}) {
  const view = configView(ctx);
  const platform = sym.startsWith(PLATFORM_REQUEST_PREFIX);
  for (const p of CONFIG_PORTS) {
    const attrs = p.boundTo(view, sym);
    const name = `${p.kind} \`${esc(sym)}\``;
    const declared = platform || ctx.customNames?.[p.kind]?.has(sym) === true;
    const how = platform ? `binds platform ${name} on` : `declares ${name} and binds it to`;
    if (declared && attrs.length) return boundFieldVerdict(view, attrs, intendedFields(vk), `the page ${how}`);
    if (declared && !platform) return { ok: false, missing: true, text: `the page declares ${name}, but ${p.unbound}` };
    if (!attrs.length || platform) continue;
    if (view.entry?.[p.section] == null) return { ok: false, text: `${codeList(attrs)} bind ${name}, but the page entry carries no \`${p.section}\` section to show its declaration — pass get-page's bundle whole` };
    return { ok: false, missing: true, text: `${codeList(attrs)} bind ${name}, but the page's \`${p.section}\` section does not declare it` };
  }
  return null;
}
// A dashboard built as widgets has no function: the port is the widget elements in `viewConfig`. A widget is a
// `crt.*Widget` element; a named container (a panel, a grid) stands for the widgets inside it.
const WIDGET_TYPE = /^crt\.\w*Widget$/;
const nodeType = (n) => String(n?.type ?? n?.values?.type ?? "");
// Every component of a view config with the component it sits in: a tree node's parent, or a diff op's `parentName`.
// Array children only, as `walkViewConfig` reads them: a name inside a widget's config is not a component.
function viewComponents(node, parent = null, out = []) {
  if (Array.isArray(node)) {
    for (const n of node) viewComponents(n, parent, out);
    return out;
  }
  if (!isObj(node)) return out;
  const named = node.name == null ? null : String(node.name);
  if (named) out.push({ node, name: named, parent: node.parentName ?? parent });
  for (const v of Object.values(node)) if (Array.isArray(v)) viewComponents(v, named ?? parent, out);
  return out;
}
// The widgets a component is or holds, walked down its children; a name seen twice is walked once.
// The components a component holds, walked down its children in page order; a name seen twice is walked once.
function componentsUnder(view, root) {
  const out = [];
  const seen = new Set([root.name]);
  // Children pushed last-first, so the walk takes them in page order.
  const childrenOf = (name) => [...(view.children.get(name) || [])].reverse();
  const stack = childrenOf(root.name);
  while (stack.length) {
    const c = stack.pop();
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    out.push(c);
    stack.push(...childrenOf(c.name));
  }
  return out;
}
// The entities a widget reads: a `schemaName` / `entitySchemaName` in its config (an indicator, a chart series, a
// pivot), the object of an aggregation variable of a calculated indicator, or, for a list widget bound to
// `items: "$X"`, the entity of the data source attribute `X` loads from.
const SOURCE_KEYS = new Set(["schemaName", "entitySchemaName"]);
function configSources(v, out) {
  if (Array.isArray(v)) {
    for (const x of v) configSources(x, out);
    return out;
  }
  if (!isObj(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    if (SOURCE_KEYS.has(k) && typeof x === "string" && x) out.add(x);
    else if (k === "value" && typeof x === "string" && String(v.typeName).endsWith("AggregationVariableConfig")) out.add(x);
    else configSources(x, out);
  }
  return out;
}
function widgetSources(widget, view) {
  const merged = { ...widget.values, ...widget };
  const out = configSources(merged, new Set());
  const attr = typeof merged.items === "string" ? merged.items.replace(/^\$/, "") : null;
  const ds = attr && view.attributes.get(attr)?.modelConfig?.path;
  const entity = ds && view.entry?.modelConfig?.dataSources?.[ds]?.config?.entitySchemaName;
  if (entity) out.add(entity);
  return [...out];
}
// A `Ported as` symbol that names a view-config element: when it is a widget, or a container holding widgets, and
// every one of them reads a data source, the sources held to the Classic method's queries (`widgetSourceVerdict`);
// `{ ok: false, missing: true }` when a container that is empty or holds only containers has no widget; `{ ok: false }`
// (⚠, not measurable) when a widget is there but the engine reads no data source off its config, since a widget can
// bind data in shapes the engine does not read; null when no element carries the name or it is some other element (a
// button, a field, a container of fields), which is no dashboard port and keeps the code check's reading.
const WIDGET_HOLDER_TYPE = /Container|Panel/;
// A named element that holds no widget is a dashboard short of its widgets only when it is a container that is empty
// or holds nothing but containers. A container of fields or buttons is a layout element some other port may name (a
// visibility rule bound on it), so it is no dashboard port: null, and the row keeps the code check's reading.
function emptyHolderVerdict(root, inside, el) {
  const type = nodeType(root.node);
  const onlyContainers = inside.every((c) => WIDGET_HOLDER_TYPE.test(nodeType(c.node)));
  if (!WIDGET_HOLDER_TYPE.test(type) || !onlyContainers) return null;
  return { ok: false, missing: true, text: `${el} is a \`${esc(type)}\` that holds no widget` };
}
// Widgets that each read a data source, held to the entities the Classic method queries (`vk.queries`): ✅ when every
// widget reads one of them; ❌ MISSING when none does, the dashboard showing other data; ⚠ when only some do, or when
// the Classic method queries no entity the engine reads, since a source alone proves nothing then.
function widgetSourceVerdict(read, expected, intro) {
  const shown = (ws) => ws.map((w) => `\`${esc(w.name)}\` (${esc(w.type)} on ${codeList(w.sources)})`).join(", ");
  if (!expected.size) return { ok: false, onStand: true, text: `${intro}${shown(read)}, but the Classic method queries no entity to hold them to — confirm on the stand that they show the data the plan names` };
  const off = read.filter((w) => !w.sources.some((s) => expected.has(s)));
  const wanted = codeList([...expected]);
  if (!off.length) return { ok: true, text: `${intro}${shown(read)}, reading the Classic method's ${wanted}` };
  if (off.length === read.length) return { ok: false, missing: true, text: `${intro}${shown(read)}, and none reads the Classic method's ${wanted}` };
  return { ok: false, onStand: true, text: `${intro}${shown(read)}; ${codeList(off.map((w) => w.name))} read${off.length > 1 ? "" : "s"} none of the Classic method's ${wanted} — confirm on the stand that it shows the data the plan names` };
}
function widgetPortVerdict(sym, ctx, vk = {}) {
  const view = configView(ctx);
  const root = view.components.find((c) => c.name === sym);
  if (!root) return null;
  const isWidget = (c) => WIDGET_TYPE.test(nodeType(c.node));
  const inside = isWidget(root) ? [] : componentsUnder(view, root);
  const widgets = isWidget(root) ? [root] : inside.filter(isWidget);
  const el = `\`${esc(sym)}\``;
  if (!widgets.length) return emptyHolderVerdict(root, inside, el);
  const read = widgets.map((w) => ({ name: w.name, type: nodeType(w.node), sources: widgetSources(w.node, view) }));
  const blind = read.filter((w) => !w.sources.length);
  if (blind.length) {
    const verb = blind.length > 1 ? "read" : "reads";
    return { ok: false, onStand: true, text: `${codeList(blind.map((w) => w.name))} in ${el} ${verb} no data source the engine can see — confirm on the stand that it shows the data the plan names` };
  }
  const what = widgets.length > 1 ? widgets.length + " widgets" : "the widget";
  const where = root.node === widgets[0].node ? "" : "in " + el + ": ";
  return widgetSourceVerdict(read, new Set(vk.queries || []), `the page shows ${what} ${where}`);
}

// An unparsable file by name: a module, the page's saved body (clio could not parse it), or a section of the bundle.
function unreadableName(s) {
  if (s.startsWith("module ")) return s;
  return s === "body" ? "the page's `body.js`" : "the bundle's `" + s + "`";
}

// One `Ported as (row N): <symbol>` claim against the built page: `{ ok, text }`, with `missing: true` when the
// symbol is a port of a known kind that is short on the page. A symbol counts only when it is on the page AND
// something reaches it — a request some handler or element sends, a page function a handler calls, a module
// function (`Module.fn`) a handler calls from a module the page declares in its `define()` deps, a validator or
// converter the page declares and binds, a dashboard widget that reads data.
function portedSymbolVerdict(sym, ctx, code, vk = {}) {
  const config = configPortVerdict(sym, ctx, vk);
  if (config) return config;
  const verdict = codePortVerdict(sym, ctx, code);
  if (verdict.ok) return verdict;
  const widget = widgetPortVerdict(sym, ctx, vk);
  if (widget) return widget;
  // A Classic validator ported as a Freedom validator the page neither declares nor binds is not on the page. A name
  // whose first segment could be a module the page reaches (no `deps` to tell, or one of them) is a possible
  // `Module.function` port the code check could not measure, so it keeps that reading.
  const first = sym.split(".")[0];
  if (vk.category === "validator" && DOTTED_SYMBOL.test(sym) && ctx.aliases && !ctx.aliases.has(first) && !requestDeclared(ctx._noComments, sym)) {
    return { ok: false, missing: true, text: `the page declares no validator \`${esc(sym)}\` and no attribute binds it, and ${verdict.text}` };
  }
  return verdict;
}
function codePortVerdict(sym, ctx, code) {
  const src = ctx._noComments ?? (ctx._noComments = withoutComments(ctx.handlersSrc));
  if (PAGE_FUNCTION.test(sym)) return pageFunctionVerdict(code, sym);
  const dotted = DOTTED_SYMBOL.exec(sym);
  if (!dotted) return { ok: false, text: `\`${esc(sym)}\` is not a request type, a page function or \`Module.function\`` };
  // Memoized on the page ctx like `_codeOnly`: every dotted symbol of the page reads the same view config.
  const viewConfigJson = ctx._viewConfigJson ?? (ctx._viewConfigJson = JSON.stringify(entryObject(ctx.page)?.viewConfig ?? null));
  if (requestSent(src, viewConfigJson, sym)) return { ok: true, text: `the page sends request \`${esc(sym)}\`` };
  // A platform request (`crt.HandleViewModelInitRequest`, `crt.SaveRecordRequest`) is sent by the platform itself, so
  // a handler that answers it is reached; a custom request is reached only when something on the page sends it.
  if (requestDeclared(src, sym)) {
    return sym.startsWith(PLATFORM_REQUEST_PREFIX) ? { ok: true, text: `a handler answers platform request \`${esc(sym)}\`` }
      : { ok: false, text: `a handler answers \`${esc(sym)}\`, but nothing on the page sends it` };
  }
  return moduleFunctionVerdict(sym, dotted, ctx, code);
}
// The build agent's `Ported as (row N): <symbol>` lines for this row, checked against the built page: `{ verdict }`
// when every named symbol holds (a claim naming one real port and one invented symbol is not a port), `{ failed }`
// with the reason when one does not — ❌ MISSING when a validator, converter or widget it names is short on the
// page, ⚠ verify otherwise — null when the row carries no claim.
function portedAsMatch(vk, ctx, code) {
  const syms = vk.portedAs || [];
  if (!syms.length) return null;
  const verdicts = syms.map((s) => portedSymbolVerdict(s, ctx, code, vk));
  const label = codeList(syms);
  if (verdicts.every((v) => v.ok)) return { verdict: ["✅ Done", `ported as ${label}: ${verdicts.map((v) => v.text).join("; ")}`, "ok"] };
  const why = verdicts.filter((v) => !v.ok).map((v) => v.text).join("; ");
  if (verdicts.some((v) => v.missing)) return { failed: ["❌ MISSING", `\`Ported as\` names ${label}, which is short on the built page: ${why} — build what is short`, "missing"] };
  // A port that is on the page, held to nothing the engine can compare it with, is a stand check, not a wrong symbol.
  if (verdicts.every((v) => v.ok || v.onStand)) return { failed: ["⚠ verify", `\`Ported as\` names ${label}, which the engine cannot hold to the Classic method: ${why}`, "unverified"] };
  return { failed: ["⚠ verify", `\`Ported as\` names ${label}, which does not hold on the built page: ${why} — name the symbol the page actually reaches`, "unverified"] };
}
export function resolveHandlerVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the handler for \`${esc(vk.method)}\``);
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so the handler cannot exist", "missing"];
  if (ctx.handlersSrc == null) return ["☐ confirm on-stand", "handlers not provided — pass get-page's `bundle.handlers` to auto-check this, or confirm the port on the stand", "skip"];
  const src = ctx.handlersSrc;              // RAW — attrBranchIn needs the string literal
  // comments + string literals blanked — for name/def matching. Memoized on the page ctx (verifyCtxFactory caches
  // one ctx per page key), so a page's handler rows strip the source once, not once per row.
  const code = ctx._codeOnly ?? (ctx._codeOnly = codeOnly(src));
  // The build agent's own record of the port is read first: it names the symbol, and the check is whether the
  // page reaches it. Without one, a Classic name counts only when a handler CALLS it — a function that carries the
  // Classic method's name and is never called ports nothing. A record that does not hold still lets the other
  // checks close the row; it is reported only when none of them does.
  const ported = portedAsMatch(vk, ctx, code);
  if (ported?.verdict) return ported.verdict;
  if (!HANDLER_NAME_DENY.has(vk.method) && calledIn(code, vk.method)) return ["✅ Done", `a handler calls \`${esc(vk.method)}\``, "ok"];
  if (vk.parent && calledIn(code, vk.parent)) return ["✅ Done", `ported with \`${esc(vk.parent)}\`, which a handler calls`, "ok"];
  const trigHit = handlerTriggerMatch(vk, src, code);
  if (trigHit) return trigHit;
  return ported?.failed || ["☐ confirm on-stand", handlerOpenText(vk, code), "skip"];
}
// What an unrecognised handler row asks for: the `Ported as` line naming the real port, or, for a port that is not
// code at all (a declarative rule), a `Check on stand` line.
function handlerOpenText(vk, code) {
  const trig = (vk.triggers || []).map((t) => t.attribute || t.element).filter(Boolean).map((x) => `\`${esc(x)}\``).join(", ");
  const parentNote = vk.parent ? ` / \`${esc(vk.parent)}\`` : "";
  const trigNote = trig ? ` (nor a branch on its trigger (${trig}))` : "";
  const definedOnly = !HANDLER_NAME_DENY.has(vk.method) && defOrCall(code, vk.method)
    ? ` A handler defines \`${esc(vk.method)}\` but nothing calls it: a definition is not a port.` : "";
  return `no handler recognised for \`${esc(vk.method)}\`${parentNote}${trigNote}.${definedOnly} Record the port as \`Ported as (row N): <symbol>\` — the request the page sends, or the page function or \`Module.function\` a handler calls; a port that is not code (a declarative rule) is confirmed on the stand with a \`Check on stand\` line`;
}
// What the OTHER built pages of the payload send (`pageSentRequests`): a name their handlers send, or a request in
// their view; never their own `request:` declarations. Each page's set is computed once per payload, so a run of n
// pages parses each page's handlers once, not once per other page.
const SENT_REQUESTS = new WeakMap();
function sentRequestsByPage(root) {
  let byPage = SENT_REQUESTS.get(root);
  if (!byPage) {
    byPage = new Map(Object.entries(root?.pages || {}).filter(([, e]) => e && typeof e === "object")
      .map(([key, e]) => [key, pageSentRequests(typeof e.handlers === "string" ? e.handlers : "", e.viewConfig)]));
    if (root && typeof root === "object") SENT_REQUESTS.set(root, byPage);
  }
  return byPage;
}
export function requestsSentElsewhere(root, pageKey) {
  const out = new Set();
  for (const [key, sent] of sentRequestsByPage(root)) if (key !== pageKey) for (const r of sent) out.add(r);
  return out;
}
// The `Page code` row. Not provided ⇒ not checkable, the same non-gating answer a handler row gives; findings ⇒
// ⚠ verify, which gates the run until the code is fixed or a decision records why it stays. The findings are clio's
// page lint's, on the page's body and the modules it imports; without them (no body filed, no clio with `lint-page`,
// a body clio cannot parse) the row says so and never passes.
export function resolvePageCodeVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, "the page's handler code");
  if (ctx.page === false) return ["☐ confirm on-stand", "the page is reported as NOT BUILT, so it has no code to check", "skip"];
  const entry = entryObject(ctx.page);
  const hasCode = ctx.handlersSrc != null || typeof entry?.validators === "string" || typeof entry?.converters === "string";
  if (!hasCode && typeof entry?.body !== "string") {
    return ["☐ confirm on-stand", "handlers not provided — pass the page's get-page `bundle` (handlers and viewConfig) and its `body.js` to auto-check this", "skip"];
  }
  // One row per page, so one analysis per page; the cell is escaped where the table is rendered.
  const a = analyzePageCode(ctx.handlersSrc);
  if (a.error) return ["⚠ verify", `${a.error} — re-read the page with get-page and check the saved body`, "unverified"];
  const run = qualityRun(ctx.root, vk);
  const page = run.get(ctx.pageKey);
  a.findings = pageCodeFindings(page, requestsSentElsewhere(ctx.root, ctx.pageKey));
  const clioGap = pageCodeGapOf(page, run.clio?.get(ctx.pageKey));
  // A module not measured, or a page clio did not lint or could not parse, holds the row; the findings so far are listed beside it.
  const accepted = acceptedGapOf(page, vk.acceptedImports || [], ctx.pageKey);
  const moduleGap = moduleGapText(accepted.page);
  if (clioGap?.kind === "unread" && !moduleGap && !findingCount(a)) return ["☐ confirm on-stand", clioGap.text, "skip"];
  const gap = [clioGap?.text, moduleGap].filter(Boolean).join("; ");
  if (gap) return ["⚠ verify", [gap, ...findingPhrases(a, esc)].join("; "), "unverified"];
  if (!findingCount(a)) {
    if (accepted.taken.length) return acceptedImportCell(accepted.taken);
    return ["✅ Done", `${a.handlers.length} handler(s): clio's page lint finds no function too long, no helper declared twice and no request nobody sends`, "ok"];
  }
  return ["⚠ verify", `${findingPhrases(a, esc).join("; ")} — fix the code (run \`engine/codemap.mjs\` on the saved get-page response to see the map), or record a \`D<N>\` decision for a deliberate exception (a request sent only from a module outside the built pages is one)`, "unverified"];
}
export function resolveVmAttrVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the view-model attribute \`${esc(vk.name)}\``);
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so the attribute cannot exist", "missing"];
  // A documented-OPTIONAL slot (BUILT_SHAPE / SKILL.md): absent ⇒ NON-gating confirm-on-stand, symmetric with
  // resolveHandlerVk's `handlersSrc == null` branch. `⚠ unverified` here would gate the run (exit 2) on every plan
  // with a virtual attribute whose payload predates the reads contract — a false hard block, not a false green.
  if (!ctx.vmAttrs) return ["☐ confirm on-stand", "view-model attributes not provided — pass get-page's `bundle.viewModelConfig` to auto-check this, or confirm the attribute on the stand", "skip"];
  if (ctx.vmAttrs.has(vk.name)) return ["✅ Done", `\`${esc(vk.name)}\` is a view-model attribute of the built page`, "ok"];
  // The bare-name leg requires a FIELD type: a `crt.Button` / container / menu item that merely shares the
  // attribute's name is not a binding, and must not close the row (the `bound` and `<Name>Field` legs already
  // target field bindings). `crt.ComboBox` and the other real field types still pass.
  if (ctx.ops.some((o) => (o.name === vk.name && VERIFY_FIELD_RE.test(o.type || "")) || o.bound === vk.name || o.name === `${vk.name}Field`)) return ["✅ Done", `\`${esc(vk.name)}\` is bound by a field on the built page`, "ok"];
  return ["⚠ verify", `\`${esc(vk.name)}\` is not among the built page's view-model attributes — if it was ported another way (a bound column, a converter), record it`, "unverified"];
}
// The words of a plan caption that identify a tab, matched against the built tab's caption binding or name:
// "Basic information" is carried by `BasicInformationTabCaption`; words under 3 letters are noise.
const captionWords = (c) => String(c || "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).map((w) => w.toLowerCase());
const normId = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Split a caption binding / element name into words on camelCase and non-alphanumeric boundaries, lower-cased.
const tokensOf = (s) => String(s || "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w.toLowerCase());
// 3 = the caption's words appear CONTIGUOUSLY in the container's caption or name (BasicInformation… for "Basic
// information"); 2 = every caption word is a token of the container; 0 = no match. Token boundaries, not raw
// substrings, so "Contact" does not match inside "ContactAndAccount" by accident when a better tab exists.
function tabMatch(container, caption) {
  const words = captionWords(caption);
  if (!words.length) return 0;
  const joined = words.join("");
  if (normId(container.caption).includes(joined) || normId(container.name).includes(joined)) return 3;
  const toks = new Set([...tokensOf(container.caption), ...tokensOf(container.name)]);
  return words.every((w) => toks.has(w)) ? 2 : 0;
}
// Truthy when a TAB holds exactly the fields the plan puts on it, by the Fields row's identity rule (`maxFieldMatch`):
// every plan field and no other field. A tab is a candidate whose type or name contains `Tab` (resolveLayoutTab)
// that is a `crt.TabContainer` or a direct child of a `crt.TabPanel`. Related lists and widgets do not count. A tab also holding another tab's fields is no match, whichever row resolves first.
const TAB_BY_FIELDS = 1;
function holdsAllFields(container, names) {
  const want = [...new Set(names || [])];
  const isTab = container.type === "crt.TabContainer" || container.parentType === "crt.TabPanel";
  const ops = container.fieldOps || [];
  if (!want.length || !isTab || ops.length !== want.length) return 0;
  return maxFieldMatch(want, ops).matched.size === want.length ? TAB_BY_FIELDS : 0;
}
// A region judged against a built container's contents — extracted so resolveLayoutVk stays under Sonar's ceiling.
function judgeRegion(c, where, vk, want) {
  // Nothing machine-measurable (no fields, lists or recognised widgets) must NOT read ✅ — an empty `short` would
  // otherwise report an unchecked region as confirmed and feed the COMPLETE verdict.
  if (!vk.fields && !vk.lists && !(vk.widgets || []).length) return ["☐ confirm on-stand", "this region row carries nothing machine-measurable (no fields, lists or recognised widgets) — confirm the placement on the stand", "skip"];
  const short = [];
  if (vk.fields && c.fields.length < vk.fields) short.push(`${c.fields.length}/${vk.fields} fields`);
  if (vk.lists && c.lists.length < vk.lists) short.push(`${c.lists.length}/${vk.lists} related lists`);
  for (const w of vk.widgets || []) if (!c.widgets.includes(w)) short.push(`no ${w}`);
  if (!short.length) return ["✅ Done", `${where}: ${want.join(" · ") || "present"}`, "ok"];
  return ["⚠ verify", `${where}: ${short.join(", ")}`, "unverified"];
}
// The header region is judged on WIDGETS only (fields/lists live in the body), against the page's flat ops.
function resolveLayoutHeader(vk, ctx) {
  // Judged on WIDGETS only; the header's fields/lists are covered by the page-wide Fields / Related-lists rows.
  // A header row with no recognised widget has nothing to machine-confirm here — say so rather than read ✅.
  if (!(vk.widgets || []).length) return ["☐ confirm on-stand", "this header row carries no recognised widget to check — its fields are covered by the page-wide Fields row; confirm the header placement on the stand", "skip"];
  const present = new Set(ctx.ops.map((o) => o.type));
  const missW = (vk.widgets || []).filter((w) => !present.has(w));
  if (!missW.length) return ["✅ Done", `header widgets: ${(vk.widgets || []).join(" · ")}`, "ok"];
  const noList = missW.map((w) => "no " + w).join(", ");
  return ["⚠ verify", `header: ${noList}`, "unverified"];
}
export function resolveLayoutVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, "this region of the page");
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so the region cannot exist", "missing"];
  const want = [];
  if (vk.fields) want.push(`${vk.fields} field${vk.fields === 1 ? "" : "s"}`);
  if (vk.lists) want.push(`${vk.lists} related list${vk.lists === 1 ? "" : "s"}`);
  for (const w of vk.widgets || []) want.push(w);
  const judge = (c, where) => judgeRegion(c, where, vk, want);
  if (vk.region === "header") return resolveLayoutHeader(vk, ctx);
  // A payload with NO containers at all (the legacy flat `ops` shape, or a viewConfig with no container nodes)
  // cannot place anything: measure the region against the page as a whole and say so, rather than fail every
  // region row of a page whose fields and grids are all present.
  if (!ctx.containers.length) {
    const whole = collectLayout(ctx.ops.map((o) => ({ type: o.type, name: o.name })), { fields: [], lists: [], widgets: [] });
    return judge(whole, "on the page as a whole (the payload carries no containers, so the region itself could not be located)");
  }
  if (vk.region === "side") {
    const side = ctx.containers.filter((c) => /Side|Profile/i.test(c.name)).sort((a, b) => b.fields.length - a.fields.length)[0];
    if (!side) return ["⚠ verify", "no side-profile container (`Side*` / `*Profile*`) on the built page", "unverified"];
    return judge(side, `in \`${esc(side.name)}\``);
  }
  return resolveLayoutTab(vk, ctx, judge);
}
// The case widgets have gated rows of their own (`buildCoverageRows`), so a Layout row does not report them absent.
const CASE_WIDGETS = new Set(["crt.EntityStageProgressBar", "crt.NextSteps"]);
// The tab branch of resolveLayoutVk, extracted so the parent stays under Sonar's cognitive-complexity ceiling.
// `judge` is the parent's closure (it reads vk.fields/lists/widgets), passed in unchanged.
function resolveLayoutTab(vk, ctx, judge) {
  if (!captionWords(vk.caption).length) return ["⚠ verify", "this tab row carries no caption to match a built tab by — a plan gap, not a build gap", "unverified"];
  const tabs = ctx.containers.filter((c) => /Tab/.test(c.type) || /Tab/.test(c.name));
  const size = (c) => c.fields.length + c.lists.length + c.widgets.length;
  const wantCount = (vk.fields || 0) + (vk.lists || 0) + (vk.widgets || []).length;
  // Claim at most one container per region row (the discipline resolveFieldsByIdentity uses for fields), so two
  // similarly-captioned tabs cannot both close against one big built tab. Ties: best fit, then higher score.
  ctx.claimedContainers = ctx.claimedContainers || new Set();
  const unclaimed = (c) => !ctx.claimedContainers.has(c.name);
  const bestFit = (a, b) => (b.score - a.score) || (Math.abs(size(a.c) - wantCount) - Math.abs(size(b.c) - wantCount));
  const claim = (c, how) => { ctx.claimedContainers.add(c.name); return judge(c, `in tab \`${esc(c.name)}\`${how}`); };
  // 1. The caption, resolved through the page's resources, or the raw binding's key words.
  const byCaption = (c) => Math.max(tabMatch(c, vk.caption), tabMatch({ ...c, caption: c.rawCaption }, vk.caption));
  const captioned = tabs.map((c) => ({ c, score: byCaption(c) })).filter((x) => x.score > 0 && unclaimed(x.c)).sort(bestFit);
  if (captioned.length) return claim(captioned[0].c, "");
  // 2. A row that publishes its field names: the tab holding exactly those fields, by the Fields row's identity rule.
  if ((vk.names || []).length) {
    const holders = tabs.map((c) => ({ c, score: holdsAllFields(c, vk.names) })).filter((x) => x.score > 0 && unclaimed(x.c)).sort(bestFit);
    if (holders.length) return claim(holders[0].c, ` (caption "${esc(holders[0].c.caption)}" differs; matched by the ${vk.names.length} plan field(s) it holds)`);
  }
  // 3. A row with no field names (related lists, widgets): a CONTENT FIT, accepted only when UNAMBIGUOUS — exactly
  // one unclaimed non-`crt.TabPanel` tab whose content count is EXACTLY the want and whose region satisfies it.
  // A tab holding the want among more content, or two tabs that fit exactly, do not qualify.
  const fits = (vk.names || []).length ? []
    : tabs.filter((c) => c.type !== "crt.TabPanel" && unclaimed(c) && size(c) === wantCount && judge(c, "")[2] === "ok");
  if (fits.length === 1) return claim(fits[0], " (matched by content — its caption did not word-match)");
  // 4. A widget no other row asks for, and it is nowhere on the page: the page lacks it, whichever tab was meant.
  const absent = (vk.widgets || []).filter((w) => !CASE_WIDGETS.has(w) && !ctx.hasType(w));
  if (absent.length) return ["⚠ verify", `no ${absent.join(", no ")} on the built page`, "unverified"];
  // 5. No match: which tab holds these is a placement fact to confirm on the stand, not a machine failure that
  // spawns a repair against a correctly built page. The page-wide Fields / Related-lists rows still gate whether
  // the CONTENT exists at all.
  const tabList = tabs.length ? `: ${tabs.map((t) => esc(t.name)).join(", ")}` : "";
  let why = "and no single tab fits its content exactly";
  if ((vk.names || []).length) why = `and no unclaimed tab holds exactly its ${vk.names.length} fields`;
  else if (fits.length > 1) why = "and more than one tab could hold it by content";
  return ["☐ confirm on-stand", `no built tab matched the plan caption "${esc(vk.caption)}" by words, ${why} — confirm on the stand which tab holds these among ${tabs.length} tab container(s)${tabList}`, "skip"];
}
// The template's native card controls, by the element name AND the kind of component that can be one.
// Names as camelCase TOKEN sequences, never raw substrings: `Tag` matches `TagSelect` (tokens ["tag","select"]) but
// NOT `StageProgressBar` (["stage","progress","bar"] — "tag" is only a substring of "stage", never a token).
// The kind keeps a container or field that happens to share the name out: a reload is an element that can fire an
// action (`canCarryAction`), a tag control is a `crt.TagSelect`. An op with no type at all (a `merge` of the
// template's own control) is kept, since nothing says what it is.
const isTagControl = (o) => { const type = o.type || o.values?.type; return !type || type === "crt.TagSelect"; };
const CARD_NATIVE_CONTROLS = new Map([
  ["ReloadData", { seqs: [["reload"]], accepts: canCarryAction }],
  ["Tag", { seqs: [["tag"]], accepts: isTagControl }],
]);   // a Map, not an object literal, so a schema-derived name like `constructor` cannot reach Object.prototype
// A contiguous token subsequence match (`["reload"]` inside `["reload","data","menu","item"]`).
function tokenSeqIn(tokens, seq) {
  for (let i = 0; i + seq.length <= tokens.length; i++) {
    if (seq.every((s, j) => tokens[i + j] === s)) return true;
  }
  return false;
}
export function resolveCardNativeVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, "the native card actions");
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so the card actions cannot exist", "missing"];
  const built = ctx.ops.filter((o) => !isRemove(o)).map((o) => ({ op: o, toks: tokensOf(o.name) }));
  const all = vk.names || [];
  // An unknown native name falls back to its OWN camelCase tokens on an action carrier — boundary-safe, never a
  // raw substring.
  const missing = all.filter((n) => {
    const { seqs, accepts } = CARD_NATIVE_CONTROLS.get(n) || { seqs: [tokensOf(n)], accepts: canCarryAction };
    return !built.some(({ op, toks }) => accepts(op) && seqs.some((seq) => seq.length && tokenSeqIn(toks, seq)));
  });
  if (!missing.length) return ["✅ Done", `${all.length} native card control(s) present by element name`, "ok"];
  return ["⚠ verify", `${all.length - missing.length}/${all.length} native card controls found by element name — missing: ${missing.map(esc).join(", ")}`, "unverified"];
}
// The pages the table shows, each once; `run` is the run itself, not a page.
const builtPageKeys = (groups) => [...new Set(groups.map((g) => g.pageKey).filter((k) => k && k !== "run"))];
// THE CODE QUALITY GROUPS are verify-only: one per page the table already shows, appended when the built pages are
// checked. They measure how the plan's rows were written and add no row of their own to build, so they stay out of
// `checklistGroups` — the plan, the task cut, a split's coverage and every task's digest never see them. An open one
// still becomes a repair task, because those are cut from the verify rows.
function codeQualityGroups(planGroups, opts, root) {
  return builtPageKeys(planGroups).map((k) => pageGroup(k, "Code quality", codeQualityRows(opts, k, root), opts));
}
// THE PAGE LAYOUT GROUPS, verify-only like the code-quality ones: one row per page, on whether its blocks of fields
// are as high as their fields. A list page holds no block of fields.
function pageLayoutGroups(planGroups, opts) {
  const rows = [{ deliverableId: "layout:block-height", label: "[layout] block-height — each block of fields is as high as its fields", vk: { type: "blockheight" } }];
  return builtPageKeys(planGroups).filter(holdsBlocks).map((k) => pageGroup(k, "Page layout", rows, opts));
}
export function resolveBlockHeightVk(vk, ctx) {
  const viewConfig = entryObject(ctx.page)?.viewConfig;
  if (!viewConfig) return ["☐ confirm on-stand", "the page was not read back or is reported as NOT BUILT, so its block heights were not checked", "skip"];
  const found = stretchedBlocks(viewConfig, (n) => VERIFY_FIELD_RE.test(n.type || ""));
  if (!found.length) return ["✅ Done", "no row that shares the window's height holds a block of fields above another block", "ok"];
  const named = found.map((f) => `\`${esc(f.grid)}\` (\`rows: ${esc(JSON.stringify(f.rows))}\`) stretches ${f.blocks.map((b) => "`" + esc(b) + "`").join(", ")}`);
  return ["⚠ verify", `${named.join("; ")} — set \`"rows": "${CONTENT_ROWS}"\` on the container, or record a decision (\`--decide D<N>\`) that accepts it`, "unverified"];
}
// SERVER CODE GROUPS, verify-only like the code-quality ones: one per page whose build task created a C# schema
// (`Schema created:`), one row per rule, holding that page's schemas. The sources come from the read-back
// (`built.serverSchemas`, filed as `reads/schemas/<Schema>.cs`), with the existing schemas a task compared with.
// A schema whose task named a page the plan does not have goes to the plan's main page (else its first page).
// Owners are resolved against the WHOLE plan and only then narrowed to `scopePageKey`, so a page's rows are the same
// in the single-page view and in the full sweep.
function serverCodeGroups(planGroups, opts, scopePageKey = null) {
  const created = Array.isArray(opts.createdSchemas) ? opts.createdSchemas : [];
  const planKeys = [...new Set(planGroups.map((g) => g.pageKey).filter((k) => k && k !== "run"))];
  const fallback = planKeys.includes("main") ? "main" : planKeys[0] || "main";
  const pageOf = (c) => (planKeys.includes(c.pageKey) ? c.pageKey : fallback);
  const pageKeys = [...new Set(created.map(pageOf))];
  const groups = pageKeys.map((k) => pageGroup(k, "Server code", serverCodeRows(opts, created.filter((c) => pageOf(c) === k).map((c) => c.name)), opts));
  return scopeGroups(groups, scopePageKey);
}
function serverCodeRows(opts, schemas) {
  // A created schema carries the stand's `SchemaNamePrefix`, which is not the team's request namespace.
  const prefix = opts.projectConventions?.schemaNamePrefix || null;
  const constantsGuids = opts.constantsGuids || [];
  // Without a recorded stand prefix the prefix row is a check to make by hand (`manualCheck`), never a note that passes.
  const byHand = { when: "on-stand" };
  return CSHARP_ROW_RULES.map(({ rule, label }) => ({ deliverableId: `server-code:${rule}`, label: `[server-code] ${rule} — ${label}`,
    vk: { type: "servercode", rule, schemas, prefix, constantsGuids, ...(rule === CSHARP_RULES.schemaPrefix && !prefix ? { manualCheck: byHand } : {}) } }));
}
const schemaList = (names) => names.map((n) => "`" + esc(n) + "`").join(", ");
// One lint of a page's schemas per payload, shared by its five rows (the rows of a page carry the same inputs).
const SERVER_LINT = new WeakMap();
function serverLintOf(root, vk) {
  const owner = root && typeof root === "object" ? root : SERVER_LINT;
  if (!SERVER_LINT.has(owner)) SERVER_LINT.set(owner, new Map());
  const cache = SERVER_LINT.get(owner);
  const key = JSON.stringify([vk.schemas, vk.prefix, [...vk.constantsGuids].sort((a, b) => String(a).localeCompare(String(b)))]);
  if (!cache.has(key)) cache.set(key, lintServerSchemas(root?.serverSchemas, vk.schemas, { prefix: vk.prefix, constantsGuids: vk.constantsGuids }));
  return cache.get(key);
}
export function resolveServerCodeVk(vk, ctx) {
  if (vk.rule === CSHARP_RULES.schemaPrefix && !vk.prefix) {
    return ["☐ confirm on-stand", "the run recorded no stand schema prefix (`projectConventions.schemaNamePrefix`, the `SchemaNamePrefix` system setting), so the schema names were not checked — confirm each carries that prefix", "skip"];
  }
  const run = serverLintOf(ctx.root, vk);
  if (run.unread.length) {
    return ["⚠ verify", `${schemaList(run.unread)} not read back — read each source off the stand and copy it whole to \`reads/schemas/<Schema>.cs\`, then re-run`, "unverified"];
  }
  if (isClioSchemaRule(vk.rule) && run.clioGap) return ["⚠ verify", run.clioGap.text, "unverified"];
  const found = vk.schemas.flatMap((n) => run.byName.get(n) || []).filter((f) => f.rule === vk.rule);
  const blocking = found.filter((f) => !f.advisory);
  const noted = found.filter((f) => f.advisory);
  if (blocking.length) return ["⚠ verify", `${blocking.length} finding(s): ${listQualityFindings(blocking)} — fix the schema, or record a decision (\`--decide D<N>\`) that accepts it`, "unverified"];
  if (noted.length) return ["ℹ noted", `${noted.length} noted, not blocking: ${listQualityFindings(noted)}`, "skip"];
  return ["✅ Done", `${vk.schemas.length} schema(s) the tasks recorded as \`Schema created:\` checked: ${schemaList(vk.schemas)}`, "ok"];
}
// The code-quality rows of one page, one per rule. The constants modules' record ids travel in the row itself, so the
// resolver needs nothing but the built root.
function codeQualityRows(opts, pageKey, root) {
  const run = qualityRunOf(opts);
  // A rule whose check needs something the run did not record says so on its own row.
  const notes = { [QUALITY_RULES.guidLiteral]: opts.projectConventions ? "" : "the constants-module check was skipped: the run recorded no `projectConventions`." };
  return QUALITY_ROW_RULES.flatMap(({ rule, label, manualCheck }) => {
    const row = { deliverableId: `quality:${rule}`, label: `[code-quality] ${rule} — ${label}`,
      vk: { type: "quality", rule, ...run, note: notes[rule] || "", ...(manualCheck ? { manualCheck } : {}) } };
    if (rule !== QUALITY_RULES.handlerWithoutNext) return [row];
    return [row, ...chainEndingRequests(root, pageKey, run).map((request) => ({
      deliverableId: `quality:${rule}:${request}`,
      label: `[code-quality] ${rule} — \`${request}\` ${label.replace(/^every handler /, "")}`,
      vk: { ...row.vk, request },
    }))];
  });
}
// A handler that ends the chain gets a row of its own, keyed by its request: the decision that accepts it (a save
// that must not reach the platform save) then closes that handler's row only, and a handler added later that drops
// `next` opens a new row instead of passing under the old decision. The shared row keeps a handler with no literal
// request.
function chainEndingRequests(root, pageKey, run) {
  if (!root || !pageKey) return [];
  const page = qualityRun(root, run).get(pageKey);
  const requests = (page?.findings || []).filter((f) => f.rule === QUALITY_RULES.handlerWithoutNext && f.request).map((f) => f.request);
  return [...new Set(requests)].sort((a, b) => a.localeCompare(b));
}
const QUALITY_LISTED = 5;
// The Code quality rules a client module's code can break. A module not measured holds these rows only: the rules about
// a page's handlers and resources (nested functions, helpers copied between pages, unused strings) read no module.
const MODULE_QUALITY_RULES = new Set([QUALITY_RULES.catchLogOnly, QUALITY_RULES.numericComparisonType,
  QUALITY_RULES.sequentialAwaits, QUALITY_RULES.guidLiteral, QUALITY_RULES.planCodeInComment,
  QUALITY_RULES.uncheckedWriteResult, QUALITY_RULES.pagedReadLoop, QUALITY_RULES.catchDiscardsError,
  QUALITY_RULES.rightsReadNotBatched, QUALITY_RULES.classicApiInFreedomCode, QUALITY_RULES.fixedWaitBeforeRead,
  QUALITY_RULES.fieldChangeSavesRecord, QUALITY_RULES.undocumentedPlatformApi, QUALITY_RULES.undocumentedSdkMember,
  QUALITY_RULES.repeatedBlockInModule, QUALITY_RULES.unknownClioRule]);
// A blocking finding is the BUILDER's to fix — or the user's to accept, by a decision — never a pass. An advisory one is noted. A page that was not read, or is reported
// not built, has no code to measure: the page's own rows already block on that, so these rows only say so.
// What one Code quality row reads. A page-side rule reads the page's own lint only (null when the bundle has no code).
// A module rule also reads the run's module record for the page — kept apart, so a module finding or an unreadable
// module never changes a page-side row, and a page without code of its own can still own a module's findings.
function qualityRecord(run, pageKey, rule) {
  const page = run.get(pageKey);
  if (!MODULE_BODY_RULES.includes(rule)) return page ? { findings: page.findings, unreadable: page.unreadable, notChecked: page.notChecked || [] } : null;
  const mod = runModuleLint(run, pageKey);
  return { findings: [...(page?.findings || []), ...mod.findings], unreadable: [...(page?.unreadable || []), ...mod.unreadable], notChecked: [] };
}
// A row's findings as one cell: the first few with their place, and how many more.
function listQualityFindings(fs) {
  return fs.slice(0, QUALITY_LISTED).map((f) => `${f.section}${f.line ? " line " + f.line : ""}: ${esc(f.text)}`).join("; ")
    + (fs.length > QUALITY_LISTED ? `; and ${fs.length - QUALITY_LISTED} more` : "");
}
// A module not measured holds the row, and what the measured code already shows is listed beside it, with the row's note.
function moduleGapCell(gap, note, blocking, noted) {
  const parts = [gap, note || "",
    blocking.length ? `${blocking.length} finding(s) in the code measured so far: ${listQualityFindings(blocking)}` : "",
    noted.length ? `${noted.length} noted, not blocking: ${listQualityFindings(noted)}` : ""];
  return ["⚠ verify", parts.filter(Boolean).join("; "), "unverified"];
}
// The cell of a page with no code to check: not in `--built`, or reported as not built. Null when it has code.
function noPageCodeCell(ctx) {
  if (ctx.entryAbsent) return ["☐ confirm on-stand", `no \`--built.pages["${esc(ctx.pageKey)}"]\` entry — the page's code is checked once the page is read`, "skip"];
  if (ctx.page === false) return ["☐ confirm on-stand", "the page is reported as NOT BUILT, so there is no code to check", "skip"];
  return null;
}
export function resolveQualityVk(vk, ctx) {
  const absent = noPageCodeCell(ctx);
  if (absent) return absent;
  const run = qualityRun(ctx.root, vk);
  const page = run.get(ctx.pageKey);
  if (CLIO_ROW_RULES.has(vk.rule)) {
    const held = clioRowGap(vk.rule, run.clio?.get(ctx.pageKey));
    if (held) return held;
  }
  const rec = qualityRecord(run, ctx.pageKey, vk.rule);
  if (!rec) return ["☐ confirm on-stand", "the bundle carries no `handlers` / `validators` / `converters` — pass get-page's `bundle.json` whole to auto-check the page's code", "skip"];
  if (rec.notChecked.includes(vk.rule)) {
    return ["☐ confirm on-stand", "the page has handlers but its bundle carries no `deps` or no schema name, so its own module could not be checked — pass get-page's `bundle.json` and `meta.json` whole", "skip"];
  }
  if (rec.unreadable.length) return ["⚠ verify", `${rec.unreadable.map(unreadableName).join(", ")} could not be parsed, so the code was not checked`, "unverified"];
  const found = rec.findings.filter((f) => f.rule === vk.rule
    && (vk.rule !== QUALITY_RULES.handlerWithoutNext || (f.request || null) === (vk.request || null)));
  return qualityFindingsCell(vk, page, ctx.pageKey, found);
}
// A Code quality row's cell from its findings: held by a module not measured, blocked by a finding, noted, a person's
// check for an accepted unreadable import, or done.
function qualityFindingsCell(vk, page, pageKey, found) {
  const blocking = found.filter((f) => !f.advisory);
  const noted = found.filter((f) => f.advisory);
  const note = vk.note ? vk.note + " " : "";
  const moduleRule = MODULE_QUALITY_RULES.has(vk.rule) || MODULE_BODY_RULES.includes(vk.rule);
  const accepted = moduleRule ? acceptedGapOf(page, vk.acceptedImports || [], pageKey) : { page, taken: [] };
  const gap = moduleRule ? moduleGapText(accepted.page) : null;
  if (gap) return moduleGapCell(gap, vk.note, blocking, noted);
  const listed = listQualityFindings;
  if (blocking.length) {
    return ["⚠ verify", `${blocking.length} finding(s): ${listed(blocking)} — fix the code, or record a decision (\`--decide D<N>\`) that accepts it`, "unverified"];
  }
  // An accepted unreadable import outranks a note: the module is unmeasured, so the row stays a person's check.
  if (accepted.taken.length) return acceptedImportCell(accepted.taken, noted);
  if (vk.manualCheck && noted.length) return manualCheckCell(vk.manualCheck, noted);
  if (noted.length) return ["ℹ noted", `${note}${noted.length} noted, not blocking: ${listed(noted)}`, "skip"];
  if (note) return ["ℹ noted", note.trim(), "skip"];
  return ["✅ Done", "none on the built page", "ok"];
}
// What a clio row says when clio's findings for the page are not there to read: the body was not filed (a hand
// check, never a pass), clio has no `lint-page` (blocking, with the command that updates it), or clio failed
// (blocking). A rule clio did not run on the page says why. Null when the row reads clio's findings.
function clioRowGap(rule, result) {
  const gap = clioGapOf(result);
  if (gap) return gap.kind === "unread" ? ["☐ confirm on-stand", gap.text, "skip"] : ["⚠ verify", gap.text, "unverified"];
  const reason = skippedReason(result, rule);
  return reason ? ["☐ confirm on-stand", `clio's page lint did not run this rule: ${esc(reason)}`, "skip"] : null;
}
// A rule whose findings are right as built but need a look by hand at some later point (`manualCheck` on its row rule):
// the row lists them and joins the manual checks, never blocking.
function manualCheckCell(check, found) {
  return [`☐ confirm ${check.when}`, `${found.length} ${check.what}: ${listQualityFindings(found)} — ${check.action}`, "skip"];
}
// The list page's checked module rows: only the constants modules its own record ids map to (the section's define()
// list is the list analyzer's, carried by the section's member worklist).
function listModuleRows(result, opts) {
  const required = requiredModulesOf(result.pageRecordIds?.list, opts.projectConventions);
  return moduleDepRows(null, opts.projectConventions, required).filter((r) => r.vk);
}
// The namespace row of one page. Absent when the run recorded no conventions (the plan is gated on them anyway).
function conventionRows(opts) {
  const c = opts.projectConventions;
  if (!c) return [];
  const prefixes = prefixesOf(c);
  const shown = [...new Set(Object.values(prefixes))].map((p) => `\`${esc(p)}.\``).join(" / ");
  return [{ deliverableId: "conventions:namespace", label: `Custom requests, validators and converters use the project namespace ${shown}`,
    vk: { type: "namespace", prefixes } }];
}
// A custom name outside the confirmed namespace is the BUILDER's to fix (rename it) or the user's to accept (a
// decision closes the row through the task folder), never a pass.
export function resolveNamespaceVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, "the page's custom names");
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so its names cannot be checked", "missing"];
  if (!ctx.customNames) return ["☐ confirm on-stand", "the bundle carries no `handlers` / `validators` / `converters` — pass get-page's `bundle.json` whole to auto-check the namespace", "skip"];
  const foreign = foreignNames(ctx.customNames, vk.prefixes || {});
  const named = foreign.map((f) => f.kind + " `" + esc(f.name) + "`").join(", ");
  if (foreign.length) return ["⚠ verify", `outside the project namespace: ${named} — rename it, or record a decision (\`--decide D<N>\`) that accepts it`, "unverified"];
  const total = NAME_KINDS.reduce((n, k) => n + ctx.customNames[k].size, 0);
  return ["✅ Done", `${total} request/validator/converter name(s) on the built page, none outside the project namespace`, "ok"];
}
// A declared project module the Classic page used: the built page imports it, or a decision says why it does not.
export function resolveModuleDepVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the import of \`${esc(vk.module)}\``);
  if (ctx.page === false) return ["❌ MISSING", "the page is reported as NOT BUILT, so it imports nothing", "missing"];
  if (!ctx.deps) return ["☐ confirm on-stand", "the bundle carries no `deps` — pass get-page's `bundle.json` whole to auto-check the page's SCHEMA_DEPS", "skip"];
  if (ctx.deps.includes(vk.module)) return ["✅ Done", `\`${esc(vk.module)}\` is in the built page's SCHEMA_DEPS`, "ok"];
  return ["⚠ verify", `\`${esc(vk.module)}\` is not in the built page's SCHEMA_DEPS (${ctx.deps.length ? ctx.deps.map(esc).join(", ") : "none"}) — import it where the page uses its values, or record a decision (\`--decide D<N>\`) why this page does not need it`, "unverified"];
}
// Whether the page code names a ported condition: the operation, setting or feature code; for a service, the service
// AND its method together (`Svc/Method` in a URL, `Svc.Method` in code), so two services that share a method name are
// told apart.
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
function conditionNamed(text, c) {
  const dot = c.kind === "service" ? c.name.lastIndexOf(".") : -1;
  if (dot < 0) return text.includes(c.name);
  return new RegExp(String.raw`${escapeRegExp(c.name.slice(0, dot))}[/.]${escapeRegExp(c.name.slice(dot + 1))}\b`).test(text);
}
// An inherited detail's conditions: each one's code is named in the built page's handlers or body, or a decision drops them.
export function resolveInheritedConditionVk(vk, ctx) {
  if (ctx.entryAbsent) return absentEntry(ctx, `the conditions of \`${esc(vk.detail)}\``);
  if (ctx.page === false) return ["☐ confirm on-stand", "the page is reported as NOT BUILT, so it has no code to check", "skip"];
  const entry = entryObject(ctx.page);
  const code = [ctx.handlersSrc, typeof entry?.body === "string" ? entry.body : null].filter((s) => s != null);
  if (!code.length) return ["☐ confirm on-stand", "handlers not provided — pass the page's get-page `bundle` (handlers) or its `body.js` to auto-check this", "skip"];
  const text = code.join("\n");
  // a `visible` binding leaves no name to look for: the Freedom page names its own attribute
  const checks = vk.conditions.filter((c) => c.kind !== VISIBLE_BINDING);
  if (!checks.length) return ["☐ confirm on-stand", `\`${esc(vk.detail)}\` is hidden in Classic by a \`visible\` binding alone, which leaves no name to find in the page code — confirm on the page who sees the list, or record a decision (\`--decide D<N>\`) that drops the condition`, "skip"];
  const missing = checks.filter((c) => !conditionNamed(text, c));
  if (!missing.length) return ["✅ Done", `the page code names every condition of \`${esc(vk.detail)}\`: ${checks.map((c) => esc(c.name)).join(", ")}`, "ok"];
  return ["⚠ verify", `the page code does not name ${missing.map((c) => "`" + esc(c.name) + "`").join(", ")} — port the condition to the page that shows \`${esc(vk.detail)}\`, or record a decision (\`--decide D<N>\`) that drops it`, "unverified"];
}
// The code of the built page without its comments, or null when the read-back carries none.
function pageCode(ctx) {
  const body = entryObject(ctx.page)?.body;
  const source = ctx.handlersSrc ?? (typeof body === "string" ? body : null);
  return source === null ? null : withoutComments(source);
}
// S3776 — the dispatch is a table, not a ladder of ifs: a category set → its resolver, then the four single-type
// resolvers by name. Same order and behaviour, one lookup each. (The sets are disjoint, so order among them is moot.)
const VK_CATEGORY = [[VK_STRUCTURAL, resolveStructuralVk], [VK_COUNT, resolveCountVk], [VK_COMPONENT, resolveComponentVk],
  [VK_RULE, resolveRuleVk], [VK_DASHBOARDS, resolveDashboardsVk], [VK_ONSTAND, resolveOnstandVk],
  [VK_PLACEMENT, resolvePlacementVk], [VK_ENTITY, resolveEntityVk], [VK_PROCESS_PARAMS, resolveProcessParametersVk], [VK_CHILDPAGE, resolveChildPageVk], [VK_EVIDENCE, resolveEvidenceVk]];
const VK_BY_TYPE = new Map([["detailfilter", (vk, ctx) => resolveQuickFilterVk(vk, ctx, "detail")], ["readonly", resolveReadonlyVk], ["rowtoolbar", resolveRowToolbarVk], ["rowlinks", resolveRowLinksVk], ["listsort", resolveListSortVk],
  ["handler", resolveHandlerVk], ["pagecode", resolvePageCodeVk], ["vmattr", resolveVmAttrVk], ["layout", resolveLayoutVk], ["cardnative", resolveCardNativeVk],
  ["relatedpage", resolveRelatedPageVk], ["namespace", resolveNamespaceVk], ["moduledep", resolveModuleDepVk], ["inheritedcondition", resolveInheritedConditionVk], ["quality", resolveQualityVk], ["servercode", resolveServerCodeVk], ["blockheight", resolveBlockHeightVk],
  ["unrouted", resolveUnroutedVk], ["premise", resolvePremiseVk], ["adjustment", resolveAdjustmentVk],
  ...[...PROCESS_VK_RESOLVERS, ...LAUNCHED_VK_RESOLVERS, ...OPEN_EDIT_VK_RESOLVERS].map(([t, fn]) => [t, (vk, ctx) => fn(vk, ctx, { absentEntry, esc, opRequest, sendsRequestList, pageCode })]),
  ...PROCESS_RETURN_VK_RESOLVERS.map(([t, fn]) => [t, (vk, ctx) => fn(vk, ctx, { absentEntry, esc, reEsc, typeSent, handlerEntries, reachedSources, firingElements, hasElement, unfiledModuleText })])]);
export function resolveVk(vk, ctx) {
  if (!vk) return ["☐ confirm on-stand", "not derivable from get-page — confirm (render / on-stand query)", "skip"];
  if (VK_LIST.has(vk.type)) return vk.type === "listcolumns" ? resolveListColumnsVk(vk, ctx) : resolveQuickFilterVk(vk, ctx, "list");
  for (const [set, fn] of VK_CATEGORY) if (set.has(vk.type)) return fn(vk, ctx);
  const direct = VK_BY_TYPE.get(vk.type);
  return direct ? direct(vk, ctx) : unknownVk();
}

// --- the `--built` payload, read per page ------------------------------------------------------------------
// `--built.pages[<key>]` is what clio `get-page` returned for ONE page: `{ viewConfig, packageName,
// parentSchemaName }`, or `false` when the page is genuinely absent. `viewConfig` comes VERBATIM from the
// response `bundle` — the MERGED page, template included. Deliberately not the page's own body: an element the
// TEMPLATE provides is touched with `operation: "merge"` and carries NO type (see
// `tests/fixtures/test1_form_page_live.js`), so a check fed the own body could never confirm Feed, FileList,
// ApprovalList, ContactCommunication or the DCM bar — they would read ❌ MISSING on a correctly built page.
const entryObject = (e) => (e && typeof e === "object" ? e : null);
// `bundle.viewConfig` is a JSON TREE (`items` nesting) — plain JSON, no parser involved. Walk it into the flat
// `{name, type}` op list every resolver already counts. Nodes carry no `parentName`; that is safe, because no
// resolver reads one (fields and table-emitted elements match on `name`, everything else counts `type`).
// The page attribute a FIELD component binds to, read off the node's own binding (`control: "$Contact"` for an
// input, `value` / `checked` for the value-bound kinds). It is the field's COLUMN identity as the built page states
// it, and the identity leg of the fields row (`resolveFieldsByIdentity`) matches on it beside the element name —
// see that function for why the name alone was not enough. Returns null for anything that is not a `$` binding.
// `PDS_<Column>_<hash>` is the attribute name the Interface Designer mints (a page built in the Designer, or one
// whose fields were added there after the build): the column sits between the prefix and the hash, so it is
// unwrapped to the bare column here.
//
// `PDS_<Column>` with NO hash unwraps to `<Column>` too. It is the shape a page built by an agent carries — every
// binding in `fixtures/applicants-recorded/` is `$PDS_<Column>` or `$<Column>`, none hashed — and for a field whose
// element name does not carry its column (`RoleInCompanyField` bound `$PDS_Job`) the binding is its only identity.
//
// A name with no `PDS_` prefix is compared as written — the builder chose it.
export function boundAttributeOf(node) {
  const b = [node.control, node.value, node.checked].find((v) => typeof v === "string" && v.startsWith("$"));
  if (!b) return null;
  const attr = b.slice(1);
  const hashed = /^PDS_(.+)_[0-9a-z]{6,}$/i.exec(attr);
  if (hashed) return hashed[1];
  const bare = /^PDS_(.+)$/i.exec(attr);
  return bare ? bare[1] : attr;
}
// A node's caption and `clicked.request`, under every shape the op list carries: flat on a walked node, under
// `values` on a diff op. The same readers serve the walk and the raw `ops` payload, so both paths match alike.
const firstString = (...vs) => vs.find((v) => typeof v === "string");
function opCaption(o) { return firstString(o.caption, o.values?.caption); }
// `clicked` written as a list of requests, even of one.
const sendsRequestList = (o) => Array.isArray(o.clicked ?? o.values?.clicked);
const listedRequests = (o) => [o.clicked ?? o.values?.clicked].flat().map((r) => r?.request).filter((r) => typeof r === "string");
function opRequest(o) { return firstString(o.request, o.clicked?.request, o.values?.clicked?.request); }
// One node flattened into the op list. `{name, type}` is the whole flattening for every other check; a COLLECTION
// component keeps `columns` (grid data a name/type walk goes past) and the `items` BINDING (a string like `"$Items"`,
// never the children array); a FIELD keeps `bound` (the column identity the fields row reads). Extracted so
// walkViewConfig stays under Sonar's cognitive-complexity ceiling.
// A grid's row settings: a declared `rowToolbarItems` and the requests its items send, the row toolbar switched off,
// the primary-column links switched off, and rows edited in place with or without their own Save panel.
function gridRowSettings(props) {
  const items = Array.isArray(props.rowToolbarItems) ? props.rowToolbarItems : null;
  const f = props.features || {};
  return { ...(items ? { rowToolbar: true, rowToolbarRequests: items.map((i) => i?.clicked?.request).filter(Boolean) } : {}),
    ...(f.rows?.toolbar === false ? { rowToolbarOff: true } : {}), ...(f.cells?.disableLinks === true ? { linksDisabled: true } : {}),
    ...gridEditing(f.editable) };
}
// Only an explicit `floatingEditPanel: true` counts as the row Save panel: the default is not stated where the build
// can read it.
const gridEditing = (e) => (e?.enable === true ? { editable: true, ...(e.floatingEditPanel === true ? { rowSave: true } : {}) } : {});
function pushWalkNode(node, out) {
  const cols = columnsOf(node);
  const bound = [node.items, node.values?.items].find((v) => typeof v === "string");
  const attr = boundAttributeOf(node);
  // `caption` and `clicked.request` identify a menu item whose element name does not spell its action.
  const caption = opCaption(node);
  const request = opRequest(node);
  // `readonly` (either spelling) and a declared `rowToolbarItems` are what the Detail features rows measure.
  const props = { ...node.values, ...node };
  const readonly = props.readonly === true || props.readOnly === true;
  out.push({ name: node.name, type: node.type, ...(cols ? { columns: cols } : {}), ...(bound ? { items: bound } : {}), ...(attr ? { bound: attr } : {}),
    ...(caption ? { caption } : {}), ...(request ? { request } : {}), ...(sendsRequestList(node) ? { requestList: true, requests: listedRequests(node) } : {}), ...(node.visible === false ? { visible: false } : {}), ...(typeof node.visible === "string" ? { visibleWhen: node.visible } : {}), ...(readonly ? { readonly } : {}), ...gridRowSettings(props) });
}
function walkViewConfig(node, out = []) {
  if (Array.isArray(node)) { for (const n of node) { walkViewConfig(n, out); } return out; }
  if (!node || typeof node !== "object") return out;
  // A node carrying a `name` OR a `type` is a component (the childpage structural row treats any returned node as
  // proof the page was built).
  if (node.name != null || node.type != null) pushWalkNode(node, out);
  // Recurse into ARRAY children only — component lists (`items`, `menuItems`, `menu`, `actions`, toolbar rows, …);
  // walking `items` alone left native controls under other arrays invisible (a built `ReloadDataMenuItem` read as
  // missing). Object-valued keys hold CONFIG (`clicked`, `params`, `layoutConfig`, `_filterOptions`, series specs),
  // not components, so a `name` buried in config never enters the op list and cannot widen a name-based check.
  // `columns` is grid DATA, read separately (columnsOf / findGridNodes).
  for (const k of Object.keys(node)) {
    if (k === "columns") continue;
    if (Array.isArray(node[k])) walkViewConfig(node[k], out);
  }
  return out;
}
// GRID COLUMNS are the one deliverable a `{name, type}` flattening cannot see: a Freedom list page keeps them as
// DATA inside the grid's own op (`DataTable` carries `values.columns: [{ code: "PDS_<Col>", … }]`), not as page
// items with a name and a type, and `walkViewConfig` skips the `columns` key on purpose, so it walks past them.
//
// Read them from the NODE THE CHANGESET TARGETS (`LIST_GRID`), never from wherever a `columns` array turns up: a
// stock list page ships `DataTable_Summaries` beside the grid, and a detail on the page can carry its own columns, so
// a page-wide search closes this deliverable on another node's data — including on a grid whose own `columns` is
// empty. Fall back to the page-wide read ONLY when no such node exists, and tell the caller which read it got, so the
// verdict can say so instead of implying the grid was found.
function collectColumnCodes(cols, out) {
  for (const c of cols || []) { const code = c?.code ?? c?.name; if (typeof code === "string" && code.trim()) out.add(code.trim()); }
  return out;
}
// A node's own columns, under either shape: `values.columns` on a diff op, `columns` on a rendered node.
function columnsOf(node) {
  if (Array.isArray(node?.columns)) return node.columns;
  if (Array.isArray(node?.values?.columns)) return node.values.columns;
  return null;
}
// Every node named `LIST_GRID`, under either shape (a diff op's `values.columns`, a rendered node's `columns`).
function findGridNodes(node, out = []) {
  if (Array.isArray(node)) {
    for (const n of node) { findGridNodes(n, out); }
    return out;
  }
  if (!node || typeof node !== "object") return out;
  if (node.name === LIST_GRID && columnsOf(node)) out.push(node);
  for (const v of Object.values(node)) if (v && typeof v === "object") findGridNodes(v, out);
  return out;
}
function walkGridColumnCodes(node, out = new Set()) {
  if (Array.isArray(node)) {
    for (const n of node) { walkGridColumnCodes(n, out); }
    return out;
  }
  if (!node || typeof node !== "object") return out;
  const cols = columnsOf(node);
  collectColumnCodes(cols, out);
  for (const v of Object.values(node)) if (v && typeof v === "object") walkGridColumnCodes(v, out);
  return out;
}
// `{ codes, anchored }` — `anchored` is true when the codes came from the grid node itself.
function pageGridColumnsOf(entry) {
  const e = entryObject(entry);
  if (!e) return { codes: new Set(), anchored: false };
  const root = e.viewConfig != null ? e.viewConfig : e.ops;
  const grids = findGridNodes(root);
  if (grids.length) {
    const codes = new Set();
    for (const g of grids) collectColumnCodes(columnsOf(g), codes);
    return { codes, anchored: true };
  }
  return { codes: walkGridColumnCodes(root), anchored: false };
}
// This page's record. `pages` ABSENT ⇒ the single-page payload shape: the whole object IS the main page (what the
// direct `renderVerify(result, opts, built)` callers supply). The fallback is keyed on `pages` being absent and
// NEVER on the ENTRY being absent: once a map is supplied, an omitted key stays "not checked" (unverified) —
// falling back to the root there would resolve a CHILD's counts against the MAIN page's components, which is the
// exact false green this gate exists to close.
function pageEntryOf(root, pageKey) {
  if (!entryObject(root.pages)) return pageKey === "main" ? root : undefined;
  return root.pages[pageKey];
}
function pageOpsOf(entry) {
  const e = entryObject(entry);
  if (!e) return [];
  if (e.viewConfig != null) return walkViewConfig(e.viewConfig);
  return Array.isArray(e.ops) ? e.ops : [];
}
// REACHABILITY is ROOT-level data (a RelatedPage binding / the app menu — a config record, not a page body), so
// it is read off the payload itself, never off a page entry. Canonical home is `reachability`; a payload that
// carries the boolean at the top level still resolves, but ONLY where `reachability` says nothing about that key
// — `reachability.<k> === false` is a hard MISSING and must never be overturned by a stale root-level `true`.
function reachabilityValue(root, key) {
  const v = root?.reachability?.[key];
  return v === undefined ? root?.[key] : v;
}
// `crt.RadioGroup` and `crt.IconRadioButton` are field controls (a RADIO_GROUP column binds through either); the
// group's `crt.RadioGroupItem` option children are NOT fields — the anchored match keeps them out.
const VERIFY_FIELD_RE = /^crt\.(Input|ComboBox|DateTimePicker|Checkbox|NumberInput|MoneyInput|ColorEdit|TextArea|MultilineInput|PhoneInput|EmailInput|RadioGroup|IconRadioButton)$/;
// ONE ctx per page (D8). It carries BOTH this page's record and the payload ROOT: `placement` and every
// count/structural check read the PAGE (so a child's field count can never be closed by the parent's
// components), while `onstand` / `evidence` / `childpage` read the ROOT (reachability, evidence and judge
// records are run-level, not page-level). `parentTpl` has NO plan fallback — reading the PLANNED template here
// let `dcm-bar` show ✅ Done off a template nobody built while the `template` row went ⚠ on the same input.
// the built page's CONTAINERS, each with the fields / related lists / widgets it holds (all descendants):
// what the `layout` vk measures a region against. `caption` is the raw binding (`#ResourceString(…TabCaption)#`),
// matched loosely by the caption words the plan published.
const LAYOUT_FIELD_RE = /^crt\.(Input|ComboBox|DateTimePicker|Checkbox|NumberInput|MoneyInput|ColorEdit|TextArea|MultilineInput|RichTextEdit|ImageInput|PhoneInput|EmailInput|RadioGroup|IconRadioButton)$/;
// The widgets a region can hold besides fields and related lists. Written out for the reason `TAB_TYPES` gives: the
// component index has no category for them (two carry one, `media` and `communication`, which other types share).
export const LAYOUT_WIDGETS = new Set(["crt.Feed", "crt.EntityStageProgressBar", "crt.NextSteps", "crt.FileList", "crt.CommunicationOptions", "crt.ApprovalList", "crt.Approval", "crt.Timeline"]);
function collectLayout(node, acc) {
  if (Array.isArray(node)) { for (const n of node) { collectLayout(n, acc); } return acc; }
  if (!node || typeof node !== "object") return acc;
  const t = String(node.type || "");
  if (LAYOUT_FIELD_RE.test(t)) {
    acc.fields.push(node.name);
    if (acc.fieldOps) { const attr = boundAttributeOf(node); acc.fieldOps.push({ name: node.name, type: t, ...(attr ? { bound: attr } : {}) }); }
  }
  else if (t === "crt.DataGrid") acc.lists.push(node.name);
  else if (LAYOUT_WIDGETS.has(t)) acc.widgets.push(t);
  return collectLayout(node.items, acc);
}
// A caption macro resolves through the page's own `resources` when the payload carries them: get-page's
// `bundle.resources` (`{ strings: { <key>: { "en-US": … } } }`, en-US first — the culture the plan's captions are
// read in) or a flat `{ <key>: "<text>" }`. Otherwise, or for a key they do not hold, the raw binding is kept.
function resourceText(resources, key) {
  if (!resources || typeof resources !== "object") return undefined;
  const flat = Object.hasOwn(resources, key) ? resources[key] : undefined;
  if (typeof flat === "string") return flat;
  const strings = resources.strings && typeof resources.strings === "object" ? resources.strings : {};
  const byCulture = Object.hasOwn(strings, key) ? strings[key] : undefined;
  if (typeof byCulture === "string") return byCulture;
  if (!byCulture || typeof byCulture !== "object") return undefined;
  return typeof byCulture["en-US"] === "string" ? byCulture["en-US"] : Object.values(byCulture).find((v) => typeof v === "string");
}
function builtCaption(raw, resources) {
  const text = String(raw ?? "");
  const hit = resourceText(resources, captionKeyOf(text));
  return hit?.trim() ? hit : text;
}
// True when a node's subtree holds ANOTHER named container — read off the real tree, so an ancestor tab can be told
// from the group's own leaf container without inferring nesting from field-set overlap.
function isContainerNode(node) {
  return !!(node && typeof node === "object" && node.name && Array.isArray(node.items) && /Container|Tab|Panel/.test(String(node.type || "")));
}
function subtreeHasContainer(node) {
  if (Array.isArray(node)) return node.some(subtreeHasContainer);
  if (!node || typeof node !== "object") return false;
  if (isContainerNode(node)) return true;
  return subtreeHasContainer(node.items);
}
function pageContainersOf(entry) {
  const e = entryObject(entry);
  const out = [];
  if (e?.viewConfig == null) return out;
  const walk = (node, parentType) => {
    if (Array.isArray(node)) { for (const n of node) { walk(n, parentType); } return; }
    if (!node || typeof node !== "object") return;
    if (isContainerNode(node)) {
      // `caption` is the resolved text; `rawCaption` keeps the binding, whose key words still identify the tab.
      // `hasNestedContainer` is the real-tree nesting flag — an ancestor tab has one, the group's own leaf does not.
      out.push({ name: String(node.name), type: String(node.type || ""), parentType, caption: builtCaption(node.caption, e.resources),
        rawCaption: String(node.caption ?? ""), hasNestedContainer: (node.items || []).some(subtreeHasContainer),
        ...collectLayout(node.items, { fields: [], fieldOps: [], lists: [], widgets: [] }) });
    }
    walk(node.items, String(node.type || ""));
  };
  walk(e.viewConfig, "");
  return out;
}
export function verifyCtx(root, pageKey, reconcileMode = null) {
  const page = pageEntryOf(root, pageKey);
  const ops = pageOpsOf(page);
  const typeCount = (t) => ops.filter((o) => (o.type || "") === t).length;
  const entry = entryObject(page);
  // `handlers` is get-page's `bundle.handlers` — the page's handler SOURCE, a string (a parsed array is accepted
  // too); `vmAttrs` are `bundle.viewModelConfig.attributes` keys. Both OPTIONAL: absent ⇒ that row is not checkable.
  let handlersSrc = null;
  if (entry?.handlers != null) handlersSrc = typeof entry.handlers === "string" ? entry.handlers : JSON.stringify(entry.handlers);
  const vmAttributes = entry?.viewModelConfig?.attributes && typeof entry.viewModelConfig.attributes === "object" ? entry.viewModelConfig.attributes : null;
  const vmAttrs = vmAttributes ? new Set(Object.keys(vmAttributes)) : null;
  const aliases = moduleAliases(entry);
  return {
    pageKey, page, root, ops, typeCount, handlersSrc, vmAttrs,
    // the view-model attributes themselves, for a related list's sort order
    vmAttributes,
    // The page's SCHEMA_DEPS and custom names (get-page's `bundle.deps` / `handlers` / `validators` / `converters`),
    // read for the project-conventions rows; null when the bundle did not carry them.
    deps: aliases && [...aliases.keys()],
    // Each `define()` dependency and the local name the page's factory gives it (`bundle.args`); null without deps.
    aliases,
    // `--built.modules`: the source of each custom module the pages import, keyed by schema name (get-page of the
    // module, its `body.js`), comments already blanked. Read only to follow a request a page handler hands to it.
    modules: moduleSourcesOf(root),
    customNames: bundleCustomNames(entry, handlersSrc),
    containers: pageContainersOf(page),
    // the frozen reconcile mode (from the task folder, or null). Only `classic-layout` turns on the EXTRA-field
    // check in resolveFieldsByIdentity: a field CONTROL on the built page that is not in the plan is a base field
    // the mode was supposed to REMOVE. null (overlay / no reconcile / verify without --tasks) skips it.
    reconcileMode,
    // The built page's GRID COLUMN codes — read once per page, like `ops`, so the list-column resolver measures the
    // page instead of trusting a report about it. `.anchored` says whether they came from the grid node itself.
    gridColumns: pageGridColumnsOf(page),
    // D6 tri-state, decided ONCE here where `pageEntryOf`'s three outcomes are still distinguishable: `undefined`
    // = no entry (nobody looked) · `false` = reported absent · an object = looked at, whatever it contained. Past
    // `pageOpsOf` the first two are both `[]` and no resolver can tell them apart any more.
    entryAbsent: page === undefined,
    hasType: (t) => typeCount(t) > 0,
    FIELD_RE: VERIFY_FIELD_RE,
    parentTpl: entryObject(page)?.parentSchemaName || "",
  };
}
// Built once per payload (every page's ctx shares it): the root-level module sources, comments blanked.
const MODULE_SOURCES = new WeakMap();
function moduleSourcesOf(root) {
  const m = root?.modules;
  if (!m || typeof m !== "object" || Array.isArray(m)) return new Map();
  if (!MODULE_SOURCES.has(root)) {
    MODULE_SOURCES.set(root, new Map(Object.entries(m).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, withoutComments(v)])));
  }
  return MODULE_SOURCES.get(root);
}
// `createdPackage` is the run's, not a page's: every page and add-on is compared against the package create-app made.
// `builtGrids` is the run's `Grid for <Detail>: <Grid>` records by page; each page's ctx carries its own.
function verifyCtxFactory(root, reconcileMode = null, createdPackage = null, builtGrids = null) {
  const cache = new Map();
  return (pageKey) => {
    if (!cache.has(pageKey)) cache.set(pageKey, { ...verifyCtx(root, pageKey, reconcileMode), createdPackage, builtGrids: builtGrids?.get(pageKey) || null });
    return cache.get(pageKey);
  };
}
// Per-page AND total tallies. Per-page matters because the table now spans a whole page TREE: "3 missing" with no
// page attribution tells a builder to re-check everything, when only one child page is short.
// Each page also keeps its OPEN ROWS — the rows that are not ✅, with the very Deliverable / Status / Evidence
// text the table shows. That text is the repair instruction ("missing: Amount", "built in `X` but the plan targets
// `Y`", "filed but NOT judged"), and until now the only way to get it was to read the Markdown: the machine return
// carried three integers per page and the stderr line carried at most six pages. A caller scheduling repair rounds
// had to transcribe a table — the "verdict asserted, not computed" failure this gate exists to remove.
// `complete` conflates two states that need opposite responses: a shortfall THIS BUILDER can close in
// its own context, and a row only a separate read-only verifier/judge can file. `buildComplete` is the build-only
// axis, so a page whose sole open rows are unfiled evidence reports its BUILD as done while those rows stay visible
// on their own. `complete` is kept exactly as before (missing||unverified) for the post-hoc `--verify` CLI verdict
// (AC7/AC8), which still treats an unconfirmed row as a reason not to call the page done.
//
// The axis is keyed on the row's OWNER, not on its `missing`/`unverified` label. Keying it on the label
// is wrong in the dangerous direction — `resolveFieldsByIdentity` returns `unverified` for ANY field count below
// expected including `0/N`, `resolveCountVk` returns it for any partial component count, and "no `--built.pages`
// entry" / "re-run get-page and pass viewConfig VERBATIM" are `unverified` too. All of those are the builder's own,
// named, actionable work, and a page with none of its expected fields reported `buildComplete: true`.
function verifyTally() {
  const t = { missing: 0, unverified: 0, builderOpen: 0, pages: {} };
  t.add = (pageKey, outcome, row, owner) => {
    const p = t.pages[pageKey] || (t.pages[pageKey] = { missing: 0, unverified: 0, builderOpen: 0, complete: true, buildComplete: true, openRows: [] });
    if (outcome !== "missing" && outcome !== "unverified") return;
    t[outcome]++; p[outcome]++; p.complete = false;
    // `builderOpen` is the count that matches the axis — how many open rows this builder can actually act on. The
    // scoped exit-2 diagnostic reports THIS, not `missing`: a `0/N expected fields` page has `missing: 0` and would
    // otherwise announce "0 MISSING deliverable(s)" while exiting 2, which reads as a broken gate.
    if (owner !== "verifier") { p.buildComplete = false; p.builderOpen++; t.builderOpen++; }
    p.openRows.push(row);
  };
  return t;
}
// D12 — exit 2 is NOT one condition, and the two it conflates need opposite responses. `verifyIncomplete` says MY
// BUILD is short: build the missing pieces, file the evidence, re-verify. `gate` / `structure` / `coverage` say
// the PLAN is incomplete — they fire in every mode, describe the MANIFEST, and no amount of building clears them;
// re-running `--verify` in a loop against them costs time and never converges. Name which one this run hit.
export function planGaps(result) {
  if (declinesObject(result?.openEditPage)) return []; // the user declined the build these gaps would stop
  const g = [];
  if (result?.gate?.blocked) g.push(`gate BLOCKED (${(result.gate.reasons || []).length} correctness signal(s))`);
  if (result?.structure?.complete === false) g.push(`structure INCOMPLETE (${(result.structure.issues || []).length} missing input(s))`);
  if (result?.coverage?.complete === false) g.push(`coverage INCOMPLETE (${(result.coverage.issues || []).length} unaccounted member(s))`);
  // A row whose body provably lives in another schema, described by its wiring card alone.
  const wiringOnly = result?.behaviourIndex?.wiringOnly || [];
  if (wiringOnly.length) g.push(`behaviourIndex wiring-only (${wiringOnly.length} row(s) missing the body card: ${wiringOnly.join(", ")})`);
  // the LIST deliverable's own gate. Without this leg `listGate.blocked` was prose in the plan's
  // `### List page` block and nothing else: `planGaps` stayed `[]`, so the CLI exited 0 and every consumer that
  // gates on `planGaps.length` (the engine README's own contract, the freedom-build-executor) treated a list
  // page built from an unreadable section `diff` as buildable. Same shape as the legs above so no caller changes.
  if (result?.listGate?.blocked) g.push(`list gate BLOCKED (${(result.listGate.reasons || []).length} section-evidence gap(s))`);
  if ((result?.statusIssues || []).length) g.push(`deliverableStatus INVALID (${result.statusIssues.map(statusIssueText).join("; ")})`);
  if ((result?.noDeliverableIssues || []).length) g.push(`decisionsWithoutDeliverable INVALID (${result.noDeliverableIssues.map(noDeliverableIssueText).join("; ")})`);
  if ((result?.provenanceIssues || []).length) g.push(`decisions.md provenance INVALID (${result.provenanceIssues.map(provenanceIssueText).join("; ")})`);
  g.push(...planQuestionGaps(result));
  return g;
}
// One `deliverableStatus` issue: the key, what is wrong, and the ids that correct it.
function statusIssueText(x) {
  const idsLabel = { [STATUS_ISSUE.related]: "needs a status", [STATUS_ISSUE.twice]: "keep one of" }[x.kind] || "valid ids";
  const ids = (x.valid || []).length ? ` — ${idsLabel}: ${x.valid.join(", ")}` : "";
  return `\`${x.key}\` ${x.problem}${ids}`;
}
const noDeliverableIssueText = (x) => `\`${x.key}\` ${x.problem}`;
// THE VERDICT SPEAKS FOR THE WHOLE RUN, because it is the one sanctioned status line and is read as the answer.
// A mis-filed record blocks the run without touching a row, so a verdict computed from rows alone would read
// positive beside the banner that blocks it.
function verifyVerdict(missing, unverified, orphans = 0, unapproved = 0) {
  if (missing > 0) return `⛔ **INCOMPLETE — ${missing} machine-checked deliverable(s) MISSING from YOUR BUILD** (build them / file the evidence, then re-verify)`;
  if (unverified > 0) return `⚠ **${unverified} machine row(s) not confirmed** — resolve before calling it done`;
  if (orphans > 0) return `⛔ **EVIDENCE MIS-FILED — ${orphans} record(s) filed under id(s) this run does not publish** (re-file them under the id each row names, or drop a key the plan no longer has)`;
  if (unapproved > 0) return `⛔ **${unapproved} entity rule(s) on the object that the plan does not list and no decision approves** (ask the user, or remove the rule)`;
  return `✅ **All machine-checkable deliverables present on the built page** (still confirm the ☐ agent rows)`;
}
// The PLAN-gap banner (D12), stated separately from the build verdict so the two are never read as one condition.
function planGapBanner(result) {
  const gaps = planGaps(result);
  if (!gaps.length) return [];
  return ["", `> ⛔ **PLAN-level gap — NOT buildable-out-of:** ${gaps.join(" · ")}. This describes the plan/manifest, not your build: the CLI exits 2 for it in EVERY mode, and re-running \`--verify\` can never clear it. Return it to the caller; fix the manifest and re-plan.`];
}

function resolveRowKinds(r, ctxFor, key) {
  if (r.na) return naRow(r);
  if (r.status?.kind === STATUS_WONT_DO) return [`Won't do — ${esc(r.status.decision || "?")}`, "a planning decision (`manifest.deliverableStatus`) — nothing to build, nothing to check", "skip"];
  if (r.info) return infoRow(r);
  const ctx = ctxFor(key);
  return withTextCheck(resolveVk(r.vk, ctx), r.vk, ctx);
}
// The built page's strings as `{ key: { culture: text } }`: get-page's `resources.strings`, and a flat
// `{ key: text }` read as en-US. Null when the payload carries no `resources`.
export function builtStringsOf(page) {
  const res = entryObject(page)?.resources;
  if (!res || typeof res !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(res)) if (typeof v === "string") out[k] = { "en-US": v };
  const strings = res.strings && typeof res.strings === "object" ? res.strings : {};
  for (const [k, v] of Object.entries(strings)) {
    if (typeof v === "string") out[k] = { "en-US": v };
    else if (v && typeof v === "object") out[k] = v;
  }
  return out;
}
// THE KEY THE PAGE BUILT THE CAPTION UNDER. The plan names a resource key derived from the Classic one, but the page
// may keep the text under the key its element is built with (`<Element>ExpansionPanel_title` for a related list's
// `<Detail>_Caption`). One built key stands in for one plan key, and only when it carries the plan's text in EVERY
// culture the plan lists: a key the plan expects for another text, a key already standing in for another caption,
// and a key matching in some cultures only are other strings that happen to share words, not this caption.
function substituteKey(built, t, taken) {
  const cultures = Object.entries(t.cultures || {});
  if (!cultures.length) return null;
  return Object.keys(built).find((k) => !taken.has(k)
    && cultures.every(([culture, want]) => built[k]?.[culture] === want)) || null;
}
// A row's Classic texts against the built page, culture by culture. A key the built page does not carry is matched
// through `substituteKey`, and absent in every culture when no key stands in for it; a payload with no `resources`
// is `unread`. A key the page does carry is compared by text: the same key with other words is a changed caption.
export function textMismatches(texts, ctx) {
  const built = builtStringsOf(ctx.page);
  const differ = [], absent = [], substituted = [];
  if (!built) return { differ, absent, substituted, unread: true };
  const taken = new Set((texts || []).map((t) => t.key));
  for (const t of texts || []) {
    const own = built[t.key];
    const sub = own ? null : substituteKey(built, t, taken);
    if (sub) { taken.add(sub); substituted.push(`\`${t.key}\` as \`${sub}\``); continue; }
    for (const [culture, want] of Object.entries(t.cultures || {})) {
      if (typeof own?.[culture] !== "string") absent.push(`\`${t.key}\` ${culture}`);
      else if (own[culture] !== want) differ.push(`\`${t.key}\` ${culture} "${own[culture]}" ≠ Classic "${want}"`);
    }
  }
  return { differ, absent, substituted };
}
// A text that differs from Classic in any culture fails the row; a Classic culture the built page does not carry
// leaves a passing row unverified, and so does a built page read without its strings. Rows already MISSING or not
// machine-checked keep their verdict.
function withTextCheck(verdict, vk, ctx) {
  const [, ev, outcome] = verdict;
  if (!vk?.texts?.length || (outcome !== "ok" && outcome !== "unverified")) return verdict;
  const { differ, absent, substituted, unread } = textMismatches(vk.texts, ctx);
  if (unread && outcome === "ok") return ["⚠ verify", `${ev}; built page carries no \`resources\` to compare ${vk.texts.length} Classic text(s) against`, "unverified", ...verdict.slice(3)];
  if (differ.length) return ["❌ MISSING", `${ev}; built text differs from Classic: ${differ.join("; ")}`, "missing", ...verdict.slice(3)];
  if (absent.length && outcome === "ok") return ["⚠ verify", `${ev}; built page has no text in ${absent.join(", ")}`, "unverified", ...verdict.slice(3)];
  if (substituted.length) return [verdict[0], `${ev}; caption text kept under the page's own key: ${substituted.join(", ")}`, ...verdict.slice(2)];
  return verdict;
}
// The row types that lint what the run built: a finding that does not block is a note, not a check to make by hand.
const BUILT_LINT_TYPES = new Set(["quality", "servercode", "blockheight"]);
function rowKindOf(r, outcome, mark) {
  if (r.na) return "na";
  if (r.info) return "info";
  if (mark === ACCEPTED_IMPORT_MARK) return "confirm";
  // A Code quality row that does not block is a note about the page's code, never a plan item to confirm by hand —
  // except a rule with a manual check whose findings it lists (`manualCheckCell`).
  if (outcome === "skip" && BUILT_LINT_TYPES.has(r.vk?.type)) {
    return r.vk.manualCheck && mark === `☐ confirm ${r.vk.manualCheck.when}` ? "confirm" : "info";
  }
  if (outcome === "skip") return "confirm";
  return r.vk ? "machine" : "confirm";
}
const verifyRowOwner = (o) => (o === "verifier" ? "verifier" : "builder");
// One verify row: resolve it, tally it, and return the JSON row + the table line — extracted so renderVerify's
// double loop stays under Sonar's cognitive-complexity ceiling.
function buildVerifyRow(r, g, ctxFor, tally, rowNo) {
  const key = r.pageKey || g.pageKey || "main";
  const [mark, ev, outcome, owner, reason] = resolveRowKinds(r, ctxFor, key);
  // A filed record still waiting for its verdict names that record, so its repair goes to a judge by id.
  const idPart = { ...(r.id ? { id: r.id } : {}), ...(reason?.unjudged ? { unjudgedRecord: reason.unjudged } : {}) };
  // The open-row record carries the SAME cells the reader sees, plus the row number and the evidence id — so a
  // caller repairing from the JSON and a human reading the table look at one text, not a paraphrase.
  tally.add(key, outcome, { n: rowNo, deliverable: r.label, status: mark, evidence: ev, outcome, owner: verifyRowOwner(owner), ...idPart }, owner);
  const row = { n: rowNo, pageKey: key, group: g.title, deliverable: r.label, status: mark, evidence: ev, outcome,
    kind: rowKindOf(r, outcome, mark), vkType: r.vk?.type || null, owner: verifyRowOwner(owner), ...idPart,
    // An evidence row still waiting for its record or its verdict, as opposed to one whose record or verdict is wrong.
    ...(reason?.awaiting ? { awaiting: true } : {}) };
  return { row, tableLine: `| ${rowNo} | ${r.label} | ${mark} | ${esc(ev)} |` };
}
// AC 12: the LIST of rows to verify comes from the TASK REGISTRY, not the plan walk. The check
// mechanics stay identical — the resolvers, the `get-page` reads and the machine/judge/hand split are
// unchanged — but a row the registry closed by decision (`wont-do` / `postponed` / `not-applicable`) is
// not in the list, so it never becomes MISSING. The plan is still the source of verification descriptors
// (`vk`, `na`, `info`, kind), which are too heavy to carry inside a markdown task file.
//
// `decidedKeys` is a Set<string> keyed as `${pageKey}::${normalizeVerifyLabel(label)}`. When null (a bare
// `--verify` without `--tasks`, or an engine test that predates the flag), renderVerify falls back to the
// plan walk unchanged — no registry means no filter, and every plan row is measured as before.
export const normalizeVerifyLabel = (s) => String(s || "").replaceAll("ˋ", "`").replace(/\s+/g, " ").trim();
export const verifyRowKey = (pageKey, label) => `${pageKey}::${normalizeVerifyLabel(label)}`;
// The evidence/judge keys a payload carries that the engine does not publish. Sorted so two runs over the same
// folder name them in the same order, and deduped across the two maps — one mis-named id is one fault, not two.
function orphanEvidenceKeys(root, derived) {
  const seen = new Set();
  for (const map of [root?.evidence, root?.judge]) {
    if (!map || typeof map !== "object") continue;
    for (const k of Object.keys(map)) if (!derived.has(k)) seen.add(k);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}
function orphanBanner(orphans) {
  if (!orphans.length) return [];
  const named = orphans.slice(0, 12).map((k) => "`" + esc(k) + "`").join(", ");
  const rest = orphans.length > 12 ? ` (+${orphans.length - 12} more)` : "";
  return ["", `> ⛔ **${orphans.length} evidence/judge record(s) filed under id(s) this run does not publish**`
    + ` — nothing reads them and the design pass they record counts for nothing: ${named}${rest}.`
    + " Either the id was invented — re-file under the id the row names, and where several tasks share one page key"
    + " take the collision to the user rather than appending a suffix — or the plan moved and the key belongs to a row"
    + " this run no longer publishes, which is settled by dropping it, not by building anything."];
}
// The OPEN per-item rows of each page — not `na`, not a `wont-do` status, not closed by a recorded decision: the
// page-level field match and related-list count run over these alone.
function pageItemPeers(groups, decidedKeys) {
  const out = new Map();
  for (const g of groups) for (const r of g.rows) {
    const page = r.pageKey || g.pageKey || "main";
    if (!r.vk?.item || r.na || r.status?.kind === STATUS_WONT_DO || decidedKeys?.has(verifyRowKey(page, r.label))) continue;
    if (!out.has(page)) out.set(page, { fields: [], lists: 0 });
    if (r.vk.type === "fields") out.get(page).fields.push(r.vk.names[0]);
    else if (r.vk.type === "details") out.get(page).lists++;
  }
  return out;
}
function withPagePeers(r, peers) {
  const p = r.vk?.item ? peers.get(r.pageKey || "main") : null;
  if (!p) return r;
  if (r.vk.type === "fields") return { ...r, vk: { ...r.vk, peers: p.fields } };
  return r.vk.type === "details" ? { ...r, vk: { ...r.vk, n: p.lists } } : r;
}
// The build agent's `Ported as (row N): <symbol>` record reaches a handler row's `vk`, keyed like `decidedKeys`
// (`verifyRowKey`), so the resolver checks the named symbol against the built page.
function withPortedAs(r, page, portedAs) {
  const syms = r.vk?.type === "handler" ? portedAs?.get(verifyRowKey(page, r.label)) : null;
  return syms?.length ? { ...r, vk: { ...r.vk, portedAs: syms } } : r;
}
// DECISION PREMISES (see `premisesOf`). Each question that told the user a fact about the Classic page is held to a
// judge's ruling on that fact, read against the Classic source the entry cites. The rows are the run's, not a page's:
// no build task owns them, so they are checked here and never cut into the task folder.
function premiseGroups(result, opts) {
  if (opts.scopePageKey) return [];
  const rows = (result.premises || []).map((p) => ({ deliverableId: premiseId(p.id),
    label: `Decision \`${esc(p.id)}\` — the question stated a Classic fact: “${esc(p.asked)}”. Classic source: ${p.source ? esc(p.source) : "none cited"}`,
    vk: { type: "premise", id: premiseId(p.id), decision: p.id, source: p.source, supersededBy: p.supersededBy } }));
  return rows.length ? [pageGroup("main", "Decision premises", rows, opts)] : [];
}
// A premise closes only on a judge's ruling that the Classic source bears the statement out. A false premise is a
// MISSING row: the answer rests on a fact that does not hold, so the question is asked again with the fact corrected.
// That re-ask (`Re-asks: D<N>` on the user's new answer) SUPERSEDES the original premise, whatever its ruling: the
// decision now rests on the new question, whose corrected statement is its own premise row for the judge.
function resolvePremiseVk(vk, ctx) {
  if (vk.supersededBy) {
    return ["✅ Superseded", `\`${esc(vk.decision)}\` was asked again with the Classic fact corrected in \`${esc(vk.supersededBy)}\` (\`Re-asks: ${esc(vk.decision)}\`) — the corrected statement is checked as \`${esc(premiseId(vk.supersededBy))}\``, "ok"];
  }
  if (!vk.source) return ["❌ MISSING", `\`${esc(vk.decision)}\` states a Classic fact but cites no \`Classic source:\` — add the Classic read it comes from`, "missing"];
  const verdict = ctx.root?.judge?.[vk.id];
  const why = verdict?.why ? ` — ${esc(String(verdict.why))}` : "";
  if (verdict?.convincing === true) return ["✅ Done", `the judge checked the statement against ${esc(vk.source)} and found it true${why}`, "ok"];
  if (verdict?.convincing === false) {
    return ["❌ MISSING", `the judge found the statement FALSE against ${esc(vk.source)}${why} — ask \`${esc(vk.decision)}\` again with the Classic fact corrected, and record the new answer with \`Re-asks: ${esc(vk.decision)}\``, "missing"];
  }
  return ["⚠ verify", `no judge ruling under \`${esc(vk.id)}\` — a judge reads ${esc(vk.source)} and rules whether the statement holds`, "unverified", "verifier"];
}
// PLAN ADJUSTMENTS. Each item of the plan's `Adjustments` list is a deliverable the generated tables do not carry,
// so `--verify --tasks` checks it like any other plan item: an `A<N> — …` bullet is `A<N>`, a numbered `N. **Title**`
// item is `Adjustment N`. The page cannot show an adjustment's text, so the row closes on the build agent's record,
// `Adjustment (A11): built — …`. Recorded not built, it reads ❌ MISSING. With no record it reads ❌ MISSING too when the
// run's task files ask every build agent for the record (`opts.adjustmentRecordsAsked`), and ⚠ verify in a run whose
// task files do not, since there a builder that wrote no record cannot be told from one that skipped the item.
// The id part of an item, then the text after its separator (`—`, `–`, `:`, `-`), read in two linear steps.
const ADJUSTMENT_BULLET_ID = /^[-*][ \t]+\**(A\d+)\**/;
const ADJUSTMENT_SEPARATOR = /^[\s—–:-]+/;
const ADJUSTMENT_NUMBERED = /^(\d+)\.[ \t]+\*\*([^*\n]+)\*\*(.*)$/;
function adjustmentItem(line) {
  const bullet = ADJUSTMENT_BULLET_ID.exec(line);
  if (bullet) {
    const rest = line.slice(bullet[0].length);
    const sep = ADJUSTMENT_SEPARATOR.exec(rest);
    const text = sep ? rest.slice(sep[0].length).trim() : "";
    return text ? { id: bullet[1], text } : null;
  }
  const numbered = ADJUSTMENT_NUMBERED.exec(line);
  return numbered ? { id: "Adjustment " + numbered[1], text: (numbered[2] + numbered[3]).trim() } : null;
}
export function planAdjustments(planText) {
  return adjustmentsSection(planText || "").split(/\r?\n/).map((line) => adjustmentItem(line.trim())).filter(Boolean);
}
const briefText = (s, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
function adjustmentGroups(opts) {
  if (opts.scopePageKey || !opts.adjustments?.length) return [];
  const rows = opts.adjustments.map((a) => ({ deliverableId: `adjustment:${a.id}`,
    label: `Plan adjustment \`${esc(a.id)}\` — ${esc(briefText(a.text))}`,
    vk: { type: "adjustment", id: a.id, record: opts.adjustmentRecords?.get(a.id) || null, asked: opts.adjustmentRecordsAsked === true } }));
  return [pageGroup("main", "Plan adjustments", rows, opts)];
}
// `wont-do` and `postponed` hold only with the decision that settled them; `not-applicable` only with its reason.
const DECISION_CITED = /\bD\d+\b/;
function resolveAdjustmentVk(vk) {
  const rec = vk.record;
  const id = `\`${esc(vk.id)}\``;
  if (!rec) return unrecordedAdjustment(vk, id);
  const where = esc(rec.file || "a task");
  const why = esc(rec.text || "");
  const tail = why ? ": " + why : "";
  if (rec.outcome === "built") return ["✅ Done", `recorded built on ${where}${tail}`, "ok"];
  if (rec.outcome === "not-applicable" && why) return [`N/A — ${why}`, `recorded not applicable on ${where}`, "skip"];
  if ((rec.outcome === "wont-do" || rec.outcome === "postponed") && DECISION_CITED.test(rec.text || "")) {
    return [`${rec.outcome} — ${why}`, `settled by the decision cited on ${where}`, "skip"];
  }
  return ["❌ MISSING", `${id} ${adjustmentShortfall(rec.outcome)} on ${where}${tail}`, "missing"];
}
// The record line for an adjustment, in the id form the record parser reads: `A11`, or `3` for `Adjustment 3`.
const adjustmentRecordId = (id) => String(id).replace(/^Adjustment\s+/, "");
function unrecordedAdjustment(vk, id) {
  const line = `\`Adjustment (${esc(adjustmentRecordId(vk.id))}): built — <where>\``;
  if (vk.asked) return ["❌ MISSING", `no build task recorded ${id}, though every task of this run asks for the record — build it and write ${line}, or record why it is not built`, "missing"];
  return ["⚠ verify", `no build task recorded ${id}, and this run's task files predate the adjustment record — the task that built it writes ${line}, or records why it is not built`, "unverified"];
}
// Why a recorded adjustment does not close: recorded not built, or settled without the reason / decision it needs.
function adjustmentShortfall(outcome) {
  if (outcome === "not-built") return "recorded NOT BUILT";
  const needs = outcome === "not-applicable" ? "reason" : "decision cited";
  return "recorded `" + esc(outcome) + "` with no " + needs;
}
// Rows of the run rather than of a page: a premise closes only on the judge's ruling and an adjustment only on the
// build agent's record, so neither is closed by a task decision or handed to a page's repair round.
const RUN_ROW_TYPES = new Set(["premise", "adjustment"]);
const isRunRow = (r) => RUN_ROW_TYPES.has(r.vk?.type);
const isPremiseRow = (r) => r.vk?.type === "premise";
// The record id a row publishes — an evidence row's or a premise's — or null.
const publishedRecordId = (r) => ((r.vk?.type === "evidence" || isPremiseRow(r)) && r.vk.id) || null;
// A task's recorded decision closes plan rows; a run row does not.
const tallyOf = (r, planTally, runTally) => (isRunRow(r) ? runTally : planTally);
const closedByTaskDecision = (r, page, decidedKeys) => !isRunRow(r) && !!decidedKeys?.has(verifyRowKey(page, r.label));
export function renderVerify(result, opts = {}, built = {}, decidedKeys = null) {
  const root = entryObject(built) || {};
  opts = { ...opts, acceptedImports: acceptedImportsOf(opts, root) };
  const ctxFor = verifyCtxFactory(root, opts.reconcileMode || null, opts.createdPackage || null, opts.builtGrids || null);
  const tally = verifyTally();
  // `opts.scopePageKey` narrows the table AND the verdict to ONE page — the in-context single-unit gate's view
  // of the run, the same scoping `renderChecklist` already applies. The UNSCOPED sweep is the post-hoc gate and is
  // the same row set the full table renders, so the two never disagree about a page; scoping only drops OTHER pages'
  // rows, leaving the kept page's rows (and thus its tally) identical.
  const allPlanGroups = checklistGroups(result, opts);
  const planGroups = opts.scopePageKey ? scopeGroups(allPlanGroups, opts.scopePageKey) : allPlanGroups;
  // The premise rows are the run's, not a page's: only the unscoped sweep carries them, and they count toward its
  // verdict through a tally of their own — never a page's open rows, which become a builder's repair round, while a
  // false premise is answered by asking the person again.
  const premiseTally = verifyTally();
  const premises = premiseGroups(result, opts);
  const groups = declinesObject(result.openEditPage) ? planGroups
    : [...planGroups, ...codeQualityGroups(planGroups, opts, root), ...pageLayoutGroups(planGroups, opts), ...serverCodeGroups(allPlanGroups, opts, opts.scopePageKey), ...premises, ...adjustmentGroups(opts)];
  const L = []; let n = 0;
  // EVERY row, not only the open ones: the final report the orchestrated run closes on needs the
  // ☐ confirm-on-stand rows (they are the manual follow-up list) and the ✅ count (what was confirmed), which the
  // per-page open-row tally by design does not keep. Same cells the table shows, same row numbers.
  const rows = [];
  // AC 12: rows the registry has closed by decision. Collected so the caller can render them on
  // the report's Carry-over section (postponed) or as decided boundaries (wont-do / not-applicable) —
  // nothing is dropped in silence; the LIST just changes source.
  const decided = [];
  const objectWide = [];
  const plannedRules = new Map();
  const derivedEvidenceIds = new Set();
  const peers = pageItemPeers(groups, decidedKeys);
  // One plan row: decided rows are set aside, every other row is resolved into the table and the collections.
  const verifyOne = (g, r0) => {
    // The row's OWN page (a whole-run task's rows carry it), else the group's page — same rule
    // `buildVerifyRow` applies inside.
    const rowPage = r0.pageKey || g.pageKey || "main";
    const r = withPortedAs(withPagePeers(r0, peers), rowPage, opts.portedAs);
    // Registered whether or not the row is decided below: a decided row is still a PLAN row, so its
    // evidence id is one the run publishes, and an evidence record under it is not an orphan.
    const evidenceId = publishedRecordId(r);
    if (evidenceId) derivedEvidenceIds.add(evidenceId);
    if (closedByTaskDecision(r, rowPage, decidedKeys)) {
      decided.push({ n: ++n, pageKey: rowPage, group: g.title, deliverable: r.label });
      return;
    }
    const { row, tableLine } = buildVerifyRow(r, g, ctxFor, tallyOf(r, tally, premiseTally), ++n);
    rows.push(row);
    L.push(tableLine);
    const ow = objectWideEntry(r, row);
    if (ow) objectWide.push(ow);
    addPlannedEntityRules(plannedRules, r, rowPage);
  };
  for (const g of groups) {
    L.push("", `**${g.title}**`, "", "| # | Deliverable | Status | Evidence (built page) |", "| --- | --- | --- | --- |");
    for (const r0 of g.rows) verifyOne(g, r0);
  }
  // A RECORD FILED WHERE THE ENGINE NEVER LOOKS IS NOT A RECORD. The ids are engine-derived and written into the
  // skeletons, so a key matching none of them resolves to nothing and the design pass it records counts for
  // nothing. A RUN-level fault, never rows: it is the FILING that is wrong, not the build, and a row count these
  // keys never entered must not carry them. Only on an UNSCOPED sweep — a scoped view renders one page's rows, so
  // every other page's id would read as an orphan of the scope rather than of the run.
  const orphans = opts.scopePageKey ? [] : orphanEvidenceKeys(root, derivedEvidenceIds);
  const unplanned = unplannedEntityRules(plannedRules, root, opts.objectWideApprovals);
  const unapproved = unplanned.filter((u) => !u.approvedBy);
  const { builderOpen, pages } = tally;
  const missing = tally.missing + premiseTally.missing;
  const unverified = tally.unverified + premiseTally.unverified;
  const verdict = verifyVerdict(missing, unverified, orphans.length, unapproved.length);
  const unapprovedBanner = unplannedBanner(unapproved);
  const decidedBanner = decided.length
    ? [`> ℹ ${decided.length} plan row(s) closed by a recorded decision are OUT of this table — the task registry`
        + " is the single source of what is owed. See the migration result report's Carry-over"
        + " section for the postponed ones and section 2 for the wont-do / not-applicable ones."]
    : [];
  const md = ["### ✅ Plan-vs-Done — VERIFIED against the built page", "",
    `> SAME grouped control table as \`--checklist\`, Status AUTO-FILLED from the built page(s) (\`get-page\` → \`bundle.viewConfig\`, keyed per page in \`--built.pages\`). Structural rows are machine-checked and drive the verdict; \`☐ confirm on-stand\` rows are surfaced for the agent — not machine-gated. ${verdict}`,
    ...decidedBanner,
    ...planGapBanner(result),
    ...orphanBanner(orphans),
    ...unapprovedBanner,
    ...L, "", `**Verdict:** ${verdict}`, ...planGapBanner(result), ...orphanBanner(orphans), ...unapprovedBanner].join("\n");
  return { markdown: md, missing, unverified, builderOpen,
    complete: missing === 0 && unverified === 0 && orphans.length === 0 && unapproved.length === 0, orphans, pages, rows, decided,
    objectWide: { rows: objectWide, unplanned } };
}
