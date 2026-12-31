// WHAT THE RESULT HANDS A PERSON TO DO BY HAND. Two things the run leaves to a person whatever its verdict:
//   - every read-only binding on a built page that an edit of its Read-only setting in the Freedom Designer would
//     replace with a fixed value — a check after each Designer edit of that page;
//   - every process step that opens the page and that the run did not re-point (the user declined or never answered,
//     the process branches on the step's result, or the re-point did not verify) — a recipe complete enough to do it
//     without the run: the process and its active version, the step, the new page, the page ← process parameter
//     mapping and the completing buttons.
import { baseTabText, esc, pagesWithBaseTabsLeft } from "./designspec.mjs";
import { DESIGNER_READONLY_CHECK, QUALITY_RULES } from "../../_page-quality/engine/quality.mjs";
import { clioRunOf } from "../../_page-quality/engine/clio-lint.mjs";
import { completesStep, expectedValidate, stepBehaviour } from "./process-page.mjs";

const cell = (s) => esc(String(s ?? ""));
// A value as a code span, verbatim: `esc` drops characters a binding needs (`$`), and a list item is no table cell.
const codeSpan = (s) => "`" + String(s ?? "").replaceAll("`", "'").replaceAll(/\s+/g, " ") + "`";
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Every Designer-fragile binding of every built page, page by page, as clio's page lint found them; nothing when no
// built page has one.
export function designerBindingsSection(built, pageName) {
  const clio = built?.pages && typeof built.pages === "object" ? clioRunOf(built) : new Map();
  const pages = [...clio].map(([key, res]) => ({ key, bindings: readonlyBindingsOf(res) })).filter((p) => p.bindings.length);
  const total = pages.reduce((n, p) => n + p.bindings.length, 0);
  if (!total) return [];
  const L = ["", `## Manual checks after a Designer edit (${total})`, "",
    `${plural(total, "read-only binding")}: ${DESIGNER_READONLY_CHECK.what}. ${DESIGNER_READONLY_CHECK.action[0].toUpperCase()}${DESIGNER_READONLY_CHECK.action.slice(1)}.`, ""];
  for (const p of pages) {
    const listed = p.bindings.map((b) => codeSpan(b.element) + " read-only while " + codeSpan(b.binding)).join("; ");
    L.push(`- ${pageName(p.key)}: ${listed}`);
  }
  return L;
}

// The read-only bindings clio reported on one page's own body.
const readonlyBindingsOf = (res) => (res?.status === "ok" ? res.findings : [])
  .filter((f) => f.rule === QUALITY_RULES.designerReadonlyBinding && !f.module && typeof f.element === "string")
  .map((f) => ({ element: f.element, binding: String(f.binding ?? "") }));

// The reasons the plan recorded for leaving a step to a person (process-steps.mjs).
const manualReasons = (step) => step.move?.manual || (step.resultBranches ? [{ why: "the process branches on this step's result" }] : []);
// Why a step needs the recipe, or null for a step the run re-pointed and verified.
function repointGap(step, verifyRows) {
  const manual = manualReasons(step);
  if (manual.length) return `${manual.map((m) => cell(m.why)).join("; ")}, so the run does not re-point it`;
  if (step.consent === "declined") return "the user declined the re-point";
  if (step.consent !== "approved") return "the re-point was never approved";
  if (step.timerStart && step.timerConsent !== "approved") return "the process starts on a timer, and the user did not approve moving it";
  const row = verifyRows.find((r) => String(r.deliverable || "").startsWith("[process step]")
    && String(r.deliverable).includes(step.process) && String(r.deliverable).includes(step.element));
  return row && row.outcome !== "ok" ? "the re-point did not verify on the stand" : null;
}
// The record a Freedom page opens on goes into its data source's parameter. The page parameter that carried the record's
// id in Classic is not on the Freedom page, so no line maps it.
const recordLine = (step) => "     - the parameter of the page's data source (`describe-business-process` names it in `preconfiguredPage.dataSources` once the step opens the new page) ← "
  + (step.recordFrom ? `process parameter \`${cell(step.recordFrom)}\`` : "the record the step is connected to");
function mappingLines(step, info) {
  const passesRecord = !!info.object && step.record === "passed";
  const kept = info.parameters || [];
  const carriesRecord = (m) => passesRecord && !kept.includes(m.page) && (m.process === step.recordFrom || m.page === info.records?.[0]?.parameter);
  const record = passesRecord ? [recordLine(step)] : [];
  if (step.parameters.length) return [...record, ...step.parameters.filter((m) => !carriesRecord(m)).map((m) => `     - page parameter \`${cell(m.page)}\` ← process parameter \`${cell(m.process)}\``)];
  return [...record, ...(record.length && !kept.length ? [] : unrecordedMapping(kept))];
}
function unrecordedMapping(names) {
  const head = "     - ⚠ the mapping was not recorded: read it from the step with `describe-business-process` and map each page parameter from the process parameter the Classic page received";
  return [head, ...names.map((n) => `     - page parameter \`${cell(n)}\` ← ?`)];
}
// Every button that ends the step, then what each old button's connectors name from now on.
function buttonLines(step, info) {
  const buttons = info.buttons || [];
  const completing = buttons.map((b) => ({ freedom: b.freedom, behaviour: stepBehaviour(b, step) })).filter((b) => completesStep(b.behaviour))
    .map((b) => `     - \`${cell(b.freedom)}\` completes the step, validate ${expectedValidate(b.behaviour)}`);
  const pairs = (step.move?.pairs || []).map((p) => `     - old button \`${cell(p.result)}\` → Freedom button \`${cell(p.freedom)}\` — set the result of every connector that uses it`);
  const unpaired = (step.move?.unpaired || []).map((name) => `     - old button \`${cell(name)}\` → ? — ask which Freedom button stands for it`);
  const tags = !pairs.length && step.resultBranches ? buttons.filter((b) => b.tag)
    .map((b) => `     - Classic tag \`${cell(b.tag)}\` → Freedom button \`${cell(b.freedom)}\` — change every condition on \`${cell(b.tag)}\` to it`) : [];
  return [...completing, ...pairs, ...unpaired, ...tags];
}
// One recipe per process step the run did not re-point; nothing when every step was re-pointed and verified.
export function processRepointSection(info, verifyRows, pageName) {
  const steps = (info?.steps || []).map((s) => ({ s, why: repointGap(s, verifyRows || []) })).filter((x) => x.why);
  if (!steps.length) return [];
  const page = pageName("main");
  const L = ["", `## Process steps to re-point by hand (${steps.length})`, "",
    "The run did not re-point these steps to the Freedom page, so the process still opens the Classic page there."
      + " Each recipe below is complete: do it in the Process Designer, or with clio's process tools.", ""];
  for (const { s, why } of steps) {
    const version = s.activeVersion ? `its active version (${cell(s.activeVersion)})` : "its ACTIVE version (read it with `describe-business-process`)";
    const target = s.saveTo ? ` in the package \`${cell(s.saveTo)}\`` : "";
    const caption = s.caption ? " (" + cell(s.caption) + ")" : "";
    L.push(`### \`${cell(s.process)}\` / \`${cell(s.element)}\`${caption} — ${why}`, "",
      ...manualReasons(s).filter((m) => m.todo).map((m) => `- ${cell(m.why)}: ${cell(m.todo)}.`), "",
      `1. Open the process \`${cell(s.process)}\` from ${version} and save it as a new version${target} (\`modify-business-process-as-new-version\`).`,
      `2. In the step \`${cell(s.element)}\`, replace the Classic page with ${page}.`,
      "3. Map the parameters:", ...mappingLines(s, info),
      s.resultBranches || s.move?.pairs?.length ? "4. Select the completing buttons and map the step's results:" : "4. Select the completing buttons:", ...buttonLines(s, info),
      "5. Activate the new version (`set-active-business-process-version`). To undo, activate the previous version; running instances stay on the version they started in.", "");
  }
  return L;
}

// The Classic base tabs no page of the run carries, page by page; nothing when every page accounts for its own.
export function baseTabsSection(result, built, pageName) {
  const pages = pagesWithBaseTabsLeft(result, built);
  if (!pages.length) return [];
  const lines = pages.flatMap((p) => p.tabs.map((t) => `- ${pageName(p.pageKey)}: ${baseTabText(t)}`));
  return ["", `## Classic base tabs not migrated (${lines.length})`, "", ...lines];
}

const classicStepLine = (s) => {
  const element = s.element ? " / `" + cell(s.element) + "`" : "";
  const note = s.note ? ` (${cell(s.note)})` : "";
  return `- \`${cell(s.process)}\`${element} — ${s.text}${note}`;
};
// The steps that keep a Classic screen whatever the run does; nothing when none was found.
export function classicStepsSection(steps) {
  if (!steps?.length) return [];
  return ["", `## Process steps that stay Classic (${steps.length})`, "",
    "These steps were found in the processes the run read. They are not migrated: no Freedom page replaces them.", "",
    ...steps.map(classicStepLine)];
}
