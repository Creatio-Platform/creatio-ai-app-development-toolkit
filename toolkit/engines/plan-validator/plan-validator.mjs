import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export class WorkflowError extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowError";
  }
}

export const ROLES_HEADING = "## 2. Roles and Permissions";
export const UX_HEADING = "## 6. UX Expectations";
export const ANALYTICS_HEADING = "## 7. Analytics";
export const PORTAL_HEADING = "## 8. Portal section";
export const EXTERNAL_ACCESS_OPERATIONS = Object.freeze(["read", "create", "edit", "delete"]);
export const EXTERNAL_RECORD_SCOPE_VALUES = Object.freeze(["own contact", "own account", "all"]);
export const EXTERNAL_AUDIENCE_ROLE = "All external users";
export const OBJECT_MODEL_HEADING = "## 3. Object Model";
export const EDGE_CASES_HEADING = "## 8. Edge Cases and Exceptions";
export const EDGE_CASES_HEADING_WITH_PORTAL = "## 9. Edge Cases and Exceptions";

export const REQUIRED_REQUIREMENTS_SECTIONS = Object.freeze([
  "## 1. Business Outcome",
  ROLES_HEADING,
  OBJECT_MODEL_HEADING,
  "## 4. Lifecycle and Statuses",
  "## 5. Business Logic",
  UX_HEADING,
  ANALYTICS_HEADING,
  EDGE_CASES_HEADING,
]);
export const REQUIRED_REQUIREMENTS_MARKERS = Object.freeze(["Minimum to create:"]);
export const DASHBOARD_MIN_WIDGETS = 5;
export const HOME_PAGE_KINDS = ["Decision center", "My day", "State of affairs", "Flow", "Start page"];

const EXIT_INTERNAL_ERROR = 70;
const SPACE_CHARS = String.raw`\p{White_Space}\x1c-\x1f`;
const SPACE = `[${SPACE_CHARS}]`;
const NONSPACE = `[^${SPACE_CHARS}]`;
const DIGIT = String.raw`\p{Nd}`;
const WORD = String.raw`[\p{L}\p{N}_]`;
const LINE_START = String.raw`(?<![^\n])`;
const LINE_END = String.raw`(?![^\n])`;
const LINE_TEXT = String.raw`[^\n]`;
const HORIZONTAL_SPACE = String.raw`[ \t]`;
const BULLET_PREFIX = `[${SPACE_CHARS}\\-*>#\x60]*`;
const INLINE_PREFIX = `[${SPACE_CHARS}\\-*\x60]*`;
const VALUE = `(?<value>${LINE_TEXT}*)`;

// Match label case variants while keeping Unicode word boundaries case-sensitive.
function foldAscii(text) {
  const extra = { i: "İı", k: "K", s: "ſ" };
  return text.replace(/[a-z]/gi, (letter) => {
    const lower = letter.toLowerCase();
    return `[${lower}${letter.toUpperCase()}${extra[lower] ?? ""}]`;
  });
}

function bulletLabel(label, suffix = "") {
  return new RegExp(`${LINE_START}${BULLET_PREFIX}${foldAscii(label)}:${suffix}`, "u");
}

function singleLineLabel(label) {
  return new RegExp(`^[ \\t\\-*>#\x60]*${foldAscii(label)}:${VALUE}(?=\\n?$)`, "u");
}

export const PORTAL_HEADING_RE = new RegExp(String.raw`${LINE_START}## 8\. Portal section${SPACE}*${LINE_END}`, "u");
export const PORTAL_SECTIONS_LABEL_RE = bulletLabel("portal sections");
export const EXTERNAL_ACCESS_LABEL_RE = bulletLabel("external access", `${VALUE}${LINE_END}`);
export const EXTERNAL_WORKPLACE_LABEL_RE = singleLineLabel("external workplace");
export const EXTERNAL_RECORD_SCOPE_LABEL_RE = bulletLabel("external record scope", `${VALUE}${LINE_END}`);
export const PORTAL_HEADING_NEAR_MISS_RE = new RegExp(
  String.raw`${LINE_START}#{1,6}${HORIZONTAL_SPACE}*${DIGIT}+\.?${HORIZONTAL_SPACE}*${foldAscii("portal")}(?!${WORD})${LINE_TEXT}*${LINE_END}`,
  "u",
);
export const PORTAL_SECTIONS_COUNT_RE = bulletLabel("portal sections", `${HORIZONTAL_SPACE}*\x60?(?<count>${DIGIT}+)`);
export const ROLES_TO_CREATE_LABEL_RE = singleLineLabel("roles to create");
export const USERS_TO_CREATE_LABEL_RE = singleLineLabel("users to create");

const OBJECT_HEADING_PREFIX = String.raw`${LINE_START}${SPACE}*#{3,6}${SPACE}+3\.${DIGIT}+${SPACE}+`;
export const OBJECT_HEADING_RE = new RegExp(`${OBJECT_HEADING_PREFIX}(Section object|Object):`, "u");
export const LOOKUPS_HEADING_RE = new RegExp(`${OBJECT_HEADING_PREFIX}Lookups${SPACE}*${LINE_END}`, "u");
export const SECTION_OBJECT_HEADING_RE = new RegExp(`${OBJECT_HEADING_PREFIX}Section object:`, "u");
const TABLE_CELL_SEPARATOR = String.raw`${SPACE}*\|${SPACE}*`;
export const TABLE_HEADER_RE = new RegExp(
  String.raw`${LINE_START}${TABLE_CELL_SEPARATOR}${["Title", "Code", "Description", "Data type", "Required", "Default"]
    .map(foldAscii).join(TABLE_CELL_SEPARATOR)}${SPACE}*\|`,
  "u",
);
const LIST_LABEL_PREFIX = foldAscii("list ");
const LIST_LABEL_TYPES = `${foldAscii("columns")}|${foldAscii("filters")}`;
export const UX_CARRIER_RE = new RegExp(`^[${SPACE_CHARS}-]*${LIST_LABEL_PREFIX}(${LIST_LABEL_TYPES}):`, "u");
export const LIST_COLUMNS_LABEL_RE = new RegExp(String.raw`${LINE_START}[${SPACE_CHARS}\-*>#]*${foldAscii("list columns")}:`, "u");
export const RETIRED_LIST_LABEL_RE = new RegExp(
  String.raw`${LINE_START}[${SPACE_CHARS}\-*>#]*${foldAscii("default ")}${LIST_LABEL_PREFIX}(?:${LIST_LABEL_TYPES}):`,
  "u",
);
export const CHECKLIST_SOURCE_RE = new RegExp(
  String.raw`(?:^|\n)${SPACE}*(?:${foldAscii("source")}${SPACE}*[:=]${SPACE}*["']?(?:${foldAscii("confirmed")}|${foldAscii("assumed")})["']?` +
    `|${foldAscii("confirmed")}${SPACE}*:|${foldAscii("assumed")}${SPACE}*:|${foldAscii("complete")}${SPACE}*=${SPACE}*${foldAscii("true")})`,
  "u",
);

export const SURFACE_HEADING_RE = new RegExp(
  `${LINE_START}${BULLET_PREFIX}(${foldAscii("Section")}|${foldAscii("Related list")})(?!${WORD})(?=${SPACE}+${NONSPACE})`,
  "u",
);
export const INLINE_INTERACTION_RE = new RegExp(
  `${LINE_START}${INLINE_PREFIX}${foldAscii("add/edit:")}${SPACE}*${foldAscii("inline")}(?!${WORD})`,
  "u",
);
export const PAGE_FORM_LABEL_RE = new RegExp(
  `${LINE_START}${INLINE_PREFIX}(?:${["form fields", "form groups", "add page", "edit page"].map(foldAscii).join("|")}):`,
  "u",
);

const ANALYTICS_HEADING_PREFIX = String.raw`${LINE_START}${SPACE}*#{3,6}${SPACE}+7\.`;
export const ANALYTICS_SECTION_SUBHEADING_RE = new RegExp(
  `${ANALYTICS_HEADING_PREFIX}1${SPACE}+${foldAscii("Section analytics")}(?!${WORD})`,
  "u",
);
export const ANALYTICS_WORKPLACE_SUBHEADING_RE = new RegExp(
  `${ANALYTICS_HEADING_PREFIX}2${SPACE}+${foldAscii("Workplace analytics")}(?!${WORD})`,
  "u",
);
const NONEMPTY_VALUE = `${HORIZONTAL_SPACE}*${NONSPACE}`;
export const DASHBOARD_LABEL_RE = bulletLabel("dashboard", NONEMPTY_VALUE);
export const DASHBOARD_WIDGETS_LABEL_RE = bulletLabel("widgets", NONEMPTY_VALUE);
export const DASHBOARD_SCOPE_LABEL_RE = bulletLabel("scope", NONEMPTY_VALUE);
export const DASHBOARD_WIDGETS_START_RE = bulletLabel("widgets", `${HORIZONTAL_SPACE}*`);
export const DASHBOARD_ACCESS_RIGHTS_RE = new RegExp(
  `${LINE_START}${BULLET_PREFIX}${foldAscii("access rights")}:${HORIZONTAL_SPACE}*All Employees${HORIZONTAL_SPACE}*${LINE_END}`,
  "iu",
);
export const ACCESS_RIGHTS_LABEL_RE = bulletLabel("access rights");
export const HOME_PAGE_LABEL_RE = bulletLabel("home page", NONEMPTY_VALUE);
export const HOME_PAGE_KIND_RE = bulletLabel("kind", `${HORIZONTAL_SPACE}*(?:${HOME_PAGE_KINDS.map(foldAscii).join("|")})(?!${WORD})`);
export const SECTION_DASHBOARD_GROUP_RE = new RegExp(
  `${LINE_START}${SPACE}*#{3,6}${HORIZONTAL_SPACE}+${NONSPACE}${LINE_TEXT}*(?<!${WORD})${foldAscii("section dashboards")}(?!${WORD})`,
  "u",
);

const TITLE_RE = new RegExp(`${LINE_START}# ${LINE_TEXT}+ - Requirements${LINE_END}`, "u");
const LINE_SEPARATOR_CHARS = String.raw`\x1c-\x1e`;
const LINE_BREAK_RE = new RegExp(String.raw`\r\n|[\n\r\v\f${LINE_SEPARATOR_CHARS}\x85\u2028\u2029]`, "u");
const TRIM_START_RE = new RegExp(`^${SPACE}+`, "u");
const TRIM_END_RE = new RegExp(`${SPACE}+$`, "u");
const DECIMAL_DIGIT_RE = new RegExp(DIGIT, "u");

function splitLines(text) {
  const lines = text.split(LINE_BREAK_RE);
  if (lines.at(-1) === "") {
    lines.pop();
  }
  return lines;
}

function trim(text) {
  return text.replace(TRIM_START_RE, "").replace(TRIM_END_RE, "");
}

function indentation(line) {
  // Indentation characters each occupy one code unit.
  return TRIM_START_RE.exec(line)?.[0].length ?? 0;
}

function extractSection(text, startHeading, endHeading) {
  let capture = false;
  const captured = [];
  for (const line of splitLines(text)) {
    const heading = line.replace(TRIM_END_RE, "");
    if (heading === startHeading) {
      capture = true;
      continue;
    }
    if (capture && heading === endHeading) {
      break;
    }
    if (capture) {
      captured.push(line);
    }
  }
  return captured.join("\n");
}

function labeledBlocks(text, startRe) {
  const matches = Array.from(text.matchAll(new RegExp(startRe.source, `${startRe.flags}g`)));
  return matches.map((match, index) => text.slice(match.index, matches[index + 1]?.index));
}

function checkUxCarriers(sectionText, objectModelLower, label) {
  for (const line of splitLines(sectionText)) {
    const match = UX_CARRIER_RE.exec(line);
    if (!match) {
      continue;
    }
    const titles = line.slice(match[0].length).split(",").map(trim).filter(Boolean);
    for (const title of titles) {
      if (title !== "Name" && !objectModelLower.includes(title.toLowerCase())) {
        throw new WorkflowError(`Requirements doc failed: ${label} title '${title}' must have a carrier in section 3 object model`);
      }
    }
  }
}

function* surfaceBlocks(sectionText, kind) {
  const lines = splitLines(sectionText);
  for (const [index, line] of lines.entries()) {
    const match = SURFACE_HEADING_RE.exec(line);
    if (!match || match[1].toLowerCase() !== kind) {
      continue;
    }
    const indent = indentation(line);
    let end = index + 1;
    // A surface owns only the lines indented under its heading.
    for (; end < lines.length; end++) {
      if (trim(lines[end]) && indentation(lines[end]) <= indent) {
        break;
      }
    }
    yield [trim(line), lines.slice(index + 1, end).join("\n")];
  }
}

function hasLabeledValue(text, labelRe) {
  const lines = splitLines(text);
  for (const [index, line] of lines.entries()) {
    const match = labelRe.exec(line);
    if (!match) {
      continue;
    }
    if (trim(match.groups.value)) {
      return true;
    }
    const following = lines.slice(index + 1).find((next) => trim(next)) ?? "";
    if (indentation(following) > indentation(line) && trim(trim(following).replace(/^[-*]+/, ""))) {
      return true;
    }
  }
  return false;
}

function headingLineRe(heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return new RegExp(`${LINE_START}${escaped}${HORIZONTAL_SPACE}*${LINE_END}`, "u");
}

// Strips leading and trailing backtick runs in linear time.
function stripBackticks(value) {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === "`") {
    start++;
  }
  while (end > start && value[end - 1] === "`") {
    end--;
  }
  return value.slice(start, end);
}

function trimLabelValue(value) {
  return trim(stripBackticks(trim(value)));
}

function labelValue(match) {
  return match ? trimLabelValue(match.groups.value).toLowerCase() : "";
}

function decimalCount(digits) {
  let result = "";
  for (const digit of digits) {
    const code = digit.codePointAt(0);
    let start = code;
    // Consecutive decimal digit sets each run from zero to nine.
    while (start > 0 && DECIMAL_DIGIT_RE.test(String.fromCodePoint(start - 1))) {
      start--;
    }
    result += (code - start) % 10;
  }
  return result.replace(/^0+(?=\d)/, "");
}

function validatePortalSection(portalText, section2Text) {
  if (!PORTAL_SECTIONS_LABEL_RE.test(portalText)) {
    throw new WorkflowError("Requirements doc failed: section 8 Portal section must state a 'portal sections:' line (how many sections are exposed to external users, named)");
  }
  const countMatch = PORTAL_SECTIONS_COUNT_RE.exec(portalText);
  if (!countMatch) {
    throw new WorkflowError("Requirements doc failed: section 8 'portal sections:' must start with the number of exposed sections, e.g. 'portal sections: 2 (Requests, Knowledge Base)'");
  }
  if (!hasLabeledValue(portalText, EXTERNAL_WORKPLACE_LABEL_RE)) {
    throw new WorkflowError("Requirements doc failed: section 8 Portal section must state an 'external workplace:' line (a new Portal or Self-service workplace, or a named existing one)");
  }
  const blocks = Array.from(surfaceBlocks(portalText, "section"));
  if (!blocks.length) {
    throw new WorkflowError("Requirements doc failed: section 8 Portal section must describe each exposed section in its own 'Section <name>' block");
  }
  const { count } = countMatch.groups;
  if (decimalCount(count) !== String(blocks.length)) {
    throw new WorkflowError(`Requirements doc failed: section 8 says 'portal sections: ${count}' but describes ${blocks.length} 'Section <name>' block(s)`);
  }
  for (const [heading, block] of blocks) {
    validatePortalBlock(heading, block);
  }
  if (!section2Text.includes(EXTERNAL_AUDIENCE_ROLE)) {
    throw new WorkflowError(`Requirements doc failed: section 2 Roles and Permissions must carry the external audience ('${EXTERNAL_AUDIENCE_ROLE}') when section 8 Portal section is present`);
  }
}

function validatePortalBlock(heading, block) {
  const access = EXTERNAL_ACCESS_LABEL_RE.exec(block);
  if (!access) {
    throw new WorkflowError(`Requirements doc failed: section 8 Portal section block '${heading}' must state its own 'external access:' level (default read)`);
  }
  const operations = labelValue(access).split(",").map(trimLabelValue);
  if (!operations.every((operation) => EXTERNAL_ACCESS_OPERATIONS.includes(operation))) {
    throw new WorkflowError(
      `Requirements doc failed: section 8 Portal section block '${heading}' has 'external access: ${trim(access.groups.value)}'; list operations from ` +
      EXTERNAL_ACCESS_OPERATIONS.join(", ") + ", comma-separated",
    );
  }
  const scope = EXTERNAL_RECORD_SCOPE_LABEL_RE.exec(block);
  if (!EXTERNAL_RECORD_SCOPE_VALUES.includes(labelValue(scope))) {
    const found = scope ? `'external record scope: ${trim(scope.groups.value)}'` : "no 'external record scope:' line";
    throw new WorkflowError(
      `Requirements doc failed: section 8 Portal section block '${heading}' has ${found}; state exactly one of ` +
      EXTERNAL_RECORD_SCOPE_VALUES.join(", ") + " (which records external users may see — decided with the developer, no default)",
    );
  }
}

function countWidgets(block) {
  const match = DASHBOARD_WIDGETS_START_RE.exec(block);
  if (!match) {
    return 0;
  }
  // Widgets can wrap across lines and end at the next blank line.
  const [widgets] = block.slice(match.index + match[0].length).split(/\n[ \t]*\n/, 1);
  return widgets.split(";").filter((widget) => trim(widget)).length;
}

function validateDocShape(text) {
  if (!TITLE_RE.test(text)) {
    throw new WorkflowError("Requirements doc failed: title must match '# <AppName> - Requirements'");
  }
  for (const section of REQUIRED_REQUIREMENTS_SECTIONS) {
    // The presence of the portal determines the number of Edge Cases.
    if (section !== EDGE_CASES_HEADING && !text.includes(section)) {
      throw new WorkflowError(`Requirements doc failed: missing required section: ${section}`);
    }
  }
  for (const marker of REQUIRED_REQUIREMENTS_MARKERS) {
    if (!text.includes(marker)) {
      throw new WorkflowError(`Requirements doc failed: missing required marker: ${marker}`);
    }
  }
  if (RETIRED_LIST_LABEL_RE.test(text)) {
    throw new WorkflowError("Requirements doc failed: retired label 'default list columns:'/'default list filters:' is no longer accepted; use 'list columns:' / 'list filters:' (drop the 'default ' prefix)");
  }
}

function validateRoles(section2Text) {
  for (const [label, labelRe] of [["roles to create:", ROLES_TO_CREATE_LABEL_RE], ["users to create:", USERS_TO_CREATE_LABEL_RE]]) {
    if (!hasLabeledValue(section2Text, labelRe)) {
      throw new WorkflowError(`Requirements doc failed: section 2 Roles and Permissions must state '${label}' with the planned items or 'none'`);
    }
  }
}

// Returns the Portal section text (or undefined without a portal) and the Edge Cases heading in force.
function validatePortalLayout(text, section2Text) {
  const portalMatch = PORTAL_HEADING_RE.exec(text);
  const nearMiss = portalMatch ? null : PORTAL_HEADING_NEAR_MISS_RE.exec(text);
  if (nearMiss) {
    throw new WorkflowError(`Requirements doc failed: '${trim(nearMiss[0])}' looks like the Portal section but the heading must be exactly '${PORTAL_HEADING}'`);
  }
  const edgeCasesHeading = portalMatch ? EDGE_CASES_HEADING_WITH_PORTAL : EDGE_CASES_HEADING;
  const edgeCasesMatch = headingLineRe(edgeCasesHeading).exec(text);
  if (!edgeCasesMatch) {
    throw new WorkflowError(`Requirements doc failed: missing required section: ${edgeCasesHeading}`);
  }
  if (!portalMatch) {
    return { portalText: undefined, edgeCasesHeading };
  }
  if (headingLineRe(EDGE_CASES_HEADING).test(text)) {
    throw new WorkflowError(`Requirements doc failed: with '${PORTAL_HEADING}' present, Edge Cases is '${EDGE_CASES_HEADING_WITH_PORTAL}' only; remove the leftover '${EDGE_CASES_HEADING}'`);
  }
  if (portalMatch.index > edgeCasesMatch.index) {
    throw new WorkflowError(`Requirements doc failed: '${PORTAL_HEADING}' must come before '${EDGE_CASES_HEADING_WITH_PORTAL}'`);
  }
  const portalText = extractSection(text, PORTAL_HEADING, edgeCasesHeading);
  validatePortalSection(portalText, section2Text);
  return { portalText, edgeCasesHeading };
}

function validateObjectBlocks(section3Text) {
  const objectBlocks = labeledBlocks(section3Text, OBJECT_HEADING_RE);
  if (!objectBlocks.length) {
    throw new WorkflowError("Requirements doc failed: section 3 must contain at least one Section object or Object heading");
  }
  for (const block of objectBlocks) {
    const heading = trim(splitLines(block).find((line) => trim(line)) ?? "");
    for (const marker of ["Title:", "Code:", "Primary display field:", "Description:"]) {
      if (!block.includes(marker)) {
        throw new WorkflowError(`Requirements doc failed: object block starting at '${heading}' is missing metadata marker '${marker}'`);
      }
    }
    if (!TABLE_HEADER_RE.test(block)) {
      throw new WorkflowError(`Requirements doc failed: object block starting at '${heading}' must include its own field table`);
    }
  }
}

function validateInlineRelatedLists(section6Text) {
  for (const [, block] of surfaceBlocks(section6Text, "related list")) {
    if (INLINE_INTERACTION_RE.test(block) && PAGE_FORM_LABEL_RE.test(block)) {
      throw new WorkflowError("Requirements doc failed: an inline related list must not also list form fields / form groups / add page / edit page (inline add/edit happens in the grid; those labels imply a separate page)");
    }
  }
}

export function validateRequirementsDoc(text) {
  validateDocShape(text);
  const section6Text = extractSection(text, UX_HEADING, ANALYTICS_HEADING);
  if (!LIST_COLUMNS_LABEL_RE.test(section6Text)) {
    throw new WorkflowError("Requirements doc failed: missing required marker: list columns: (in section 6 UX Expectations)");
  }
  const section2Text = extractSection(text, ROLES_HEADING, OBJECT_MODEL_HEADING);
  validateRoles(section2Text);
  if (!SECTION_OBJECT_HEADING_RE.test(text)) {
    throw new WorkflowError("Requirements doc failed: missing 'Section object' subsection in section 3");
  }
  if (!LOOKUPS_HEADING_RE.test(text)) {
    throw new WorkflowError("Requirements doc failed: missing Lookups subsection in section 3");
  }

  const { portalText, edgeCasesHeading } = validatePortalLayout(text, section2Text);
  const hasPortal = portalText !== undefined;
  const section3Text = extractSection(text, OBJECT_MODEL_HEADING, "## 4. Lifecycle and Statuses");
  const section7Text = extractSection(text, ANALYTICS_HEADING, hasPortal ? PORTAL_HEADING : edgeCasesHeading);
  validateObjectBlocks(section3Text);

  const [businessPlan] = text.split("## Technical Implementation Handoff", 1);
  const checklistMatch = CHECKLIST_SOURCE_RE.exec(businessPlan);
  if (checklistMatch) {
    throw new WorkflowError(`Requirements doc failed: forbidden service marker detected: '${trim(checklistMatch[0])}'`);
  }
  const objectModelLower = section3Text.toLowerCase();
  checkUxCarriers(section6Text, objectModelLower, "UX");
  if (hasPortal) {
    checkUxCarriers(portalText, objectModelLower, "Portal");
  }
  validateInlineRelatedLists(section6Text);
  validateAnalytics(section7Text);
}

// Each Analytics subsection ends at the next subsection heading or the end of Analytics.
function splitAnalytics(text) {
  const sectionHeading = ANALYTICS_SECTION_SUBHEADING_RE.exec(text);
  if (!sectionHeading) {
    throw new WorkflowError("Requirements doc failed: section 7 Analytics is missing its '### 7.1 Section analytics' subsection");
  }
  const workplaceHeading = ANALYTICS_WORKPLACE_SUBHEADING_RE.exec(text);
  if (!workplaceHeading) {
    throw new WorkflowError("Requirements doc failed: section 7 Analytics is missing its '### 7.2 Workplace analytics' subsection");
  }
  const sectionText = text.slice(sectionHeading.index + sectionHeading[0].length,
    workplaceHeading.index > sectionHeading.index ? workplaceHeading.index : text.length);
  const workplaceText = text.slice(workplaceHeading.index + workplaceHeading[0].length,
    sectionHeading.index > workplaceHeading.index ? sectionHeading.index : text.length);
  return { sectionText, workplaceText };
}

function validateDashboardGroups(sectionText) {
  const firstGroup = SECTION_DASHBOARD_GROUP_RE.exec(sectionText);
  if (!firstGroup) {
    throw new WorkflowError("Requirements doc failed: section 7.1 Section analytics must group dashboards by section under a '#### <Section> section dashboards' heading (so it is explicit which section hosts each dashboard), not a flat list");
  }
  if (DASHBOARD_LABEL_RE.test(sectionText.slice(0, firstGroup.index))) {
    throw new WorkflowError("Requirements doc failed: every section 7.1 dashboard must sit under a '#### <Section> section dashboards' heading — a 'dashboard:' appears before the first grouping heading");
  }
  for (const group of labeledBlocks(sectionText, SECTION_DASHBOARD_GROUP_RE)) {
    if (!DASHBOARD_LABEL_RE.test(group)) {
      throw new WorkflowError("Requirements doc failed: every '#### <Section> section dashboards' heading in section 7.1 must have at least one 'dashboard:' under it (no empty grouping headings)");
    }
  }
}

function validateDashboard(dashboard) {
  if (!DASHBOARD_SCOPE_LABEL_RE.test(dashboard)) {
    throw new WorkflowError("Requirements doc failed: every dashboard in section 7.1 Section analytics must state a non-empty 'scope:' line (what the dashboard shows / the question it answers)");
  }
  if (!DASHBOARD_WIDGETS_LABEL_RE.test(dashboard)) {
    throw new WorkflowError("Requirements doc failed: every dashboard in section 7.1 Section analytics must list a non-empty 'widgets:' line");
  }
  if (countWidgets(dashboard) < DASHBOARD_MIN_WIDGETS) {
    throw new WorkflowError(`Requirements doc failed: every dashboard in section 7.1 Section analytics must list at least ${DASHBOARD_MIN_WIDGETS} widgets (a metric band plus charts/lists), separated by ';'`);
  }
  if (!DASHBOARD_ACCESS_RIGHTS_RE.test(dashboard)) {
    throw new WorkflowError("Requirements doc failed: every dashboard in section 7.1 Section analytics must state 'access rights: All Employees' (dashboard access is a static default — every dashboard is created visible to All Employees; the role a dashboard is for drives its content, not its access)");
  }
}

function validateHomePage(workplaceText) {
  if (DASHBOARD_LABEL_RE.test(workplaceText)) {
    throw new WorkflowError("Requirements doc failed: section 7.2 Workplace analytics is the app's home page (a single page), not dashboards — describe it as one 'home page:' with its widgets, not 'dashboard:' blocks");
  }
  if (ACCESS_RIGHTS_LABEL_RE.test(workplaceText)) {
    throw new WorkflowError("Requirements doc failed: the app home page (section 7.2) has no per-page 'access rights:' — its audience is the workplace it is bound to; remove the access-rights line");
  }
  const homePages = labeledBlocks(workplaceText, HOME_PAGE_LABEL_RE);
  if (homePages.length !== 1) {
    throw new WorkflowError("Requirements doc failed: section 7.2 Workplace analytics must describe exactly one 'home page:' (the app's single home page) with its widgets");
  }
  const [homePage] = homePages;
  if (!DASHBOARD_SCOPE_LABEL_RE.test(homePage)) {
    throw new WorkflowError("Requirements doc failed: the section 7.2 home page must state a non-empty 'scope:' line (what the home page shows / the question it answers)");
  }
  if (!DASHBOARD_WIDGETS_LABEL_RE.test(homePage)) {
    throw new WorkflowError("Requirements doc failed: the section 7.2 home page must list its 'widgets:'");
  }
  if (!HOME_PAGE_KIND_RE.test(homePage)) {
    throw new WorkflowError(`Requirements doc failed: the section 7.2 home page must state its 'kind:', one of ${HOME_PAGE_KINDS.join(", ")} (the kind, not a number of widgets, says which blocks the page needs)`);
  }
}

function validateAnalytics(text) {
  const { sectionText, workplaceText } = splitAnalytics(text);
  const dashboards = labeledBlocks(sectionText, DASHBOARD_LABEL_RE);
  if (!dashboards.length) {
    throw new WorkflowError("Requirements doc failed: section 7.1 Section analytics must contain at least one 'dashboard:' (per-section dashboards are mandatory, not just a grouping heading)");
  }
  validateDashboardGroups(sectionText);
  for (const dashboard of dashboards) {
    validateDashboard(dashboard);
  }
  validateHomePage(workplaceText);
}

// A plan saved by Windows PowerShell 5.1 is UTF-16LE with a byte order mark; every other plan is UTF-8.
function decodePlan(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  return new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
}

async function readPlan(path) {
  if (path !== undefined) {
    return readFile(path);
  }
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function runCli(args) {
  if (args.length > 1) {
    console.error("Usage: node plan-validator.mjs [path]");
    process.exitCode = 2;
    return;
  }

  let bytes;
  try {
    bytes = await readPlan(args[0]);
  } catch (error) {
    if (!error?.code) {
      throw error;
    }
    console.error(`Unable to read '${args[0] ?? "stdin"}': ${error.code}`);
    process.exitCode = 2;
    return;
  }

  const content = decodePlan(bytes);
  try {
    validateRequirementsDoc(content.replace(/\r\n?/g, "\n"));
  } catch (error) {
    if (!(error instanceof WorkflowError)) {
      throw error;
    }
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  console.log("Business Plan validation PASSED");
}

// The CLI runs only when this file is the entry point, compared after resolving symlinks on both sides.
function isEntryPoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  try {
    await runCli(process.argv.slice(2));
  } catch (error) {
    const message = error?.message ?? String(error);
    console.error(`Internal validator error: ${message}`.replaceAll(/[\r\n\u2028\u2029]+/g, " "));
    process.exitCode = EXIT_INTERNAL_ERROR;
  }
}
