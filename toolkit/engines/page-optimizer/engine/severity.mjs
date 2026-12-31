// How serious a finding is for a developer who owns the page. The shared lint reports every rule the migration cares about;
// the optimizer reports to a developer, so each rule has a severity here and the ones that only matter to an agent that
// wrote the page against a plan are off by default.
import { SEVERITIES } from "./contracts.mjs";
import { QUALITY_RULES as Q } from "../../_page-quality/engine/quality.mjs";
import { CLIO_RULES as C, UNKNOWN_CLIO_RULE } from "../../_page-quality/engine/clio-lint.mjs";

// A page that breaks at run time, or loses data, or hides a failure.
const HIGH = [C.handlerWithoutNext, C.uncheckedWriteResult, C.classicApiInFreedomCode, C.fieldChangeSavesRecord,
  Q.recordReloadLosesParameters, Q.listReloadAfterRowUpdate];
// Code that works today and costs the developer later.
const MEDIUM = [C.catchLogOnly, C.catchDiscardsError, C.numericComparisonType, C.sequentialAwaits, C.guidLiteral,
  C.requestWithoutSender, C.pagedReadLoop, C.rightsReadNotBatched, C.designerReadonlyBinding, C.widgetFilterPinnedRecord,
  C.generatedIdNotUnique, C.fixedWaitBeforeRead, C.undocumentedPlatformApi, C.functionTooLong, C.nestedFunctions,
  Q.undocumentedSdkMember];
// Structure and duplication.
const LOW = [C.duplicateInPage, C.repeatedBlockInModule, Q.duplicateAcrossPages, Q.duplicateHandlerAcrossPages,
  Q.duplicateAcrossModules, Q.sharedValueInTwoModules, Q.unusedModuleExport, Q.wrappedCallInlined,
  Q.sharedExportReimplemented, Q.unusedResourceString, Q.pageWithoutModule];
const INFO = [Q.planCodeInComment, UNKNOWN_CLIO_RULE];

const TABLE = new Map([
  ...HIGH.map((r) => [r, "high"]), ...MEDIUM.map((r) => [r, "medium"]),
  ...LOW.map((r) => [r, "low"]), ...INFO.map((r) => [r, "info"]),
]);
const ORDER = SEVERITIES;
// Sections whose code is configuration, not executable code: a GUID there is data the platform reads.
const CONFIG_SECTIONS = new Set(["viewConfigDiff", "viewModelConfigDiff", "modelConfigDiff", "viewConfig", "viewModelConfig", "modelConfig", "resources"]);

export const severityRules = () => [...TABLE.keys()];

// The severity of one finding: its rule's, lowered one level when the finding is advisory, and `info` for a GUID in a
// configuration section.
export function severityOf(finding) {
  if (finding.rule === C.guidLiteral && CONFIG_SECTIONS.has(finding.section)) return "info";
  const base = TABLE.get(finding.rule) || "info";
  if (!finding.advisory) return base;
  return ORDER[Math.min(ORDER.indexOf(base) + 1, ORDER.length - 1)];
}

export const rankOfSeverity = (severity) => ORDER.indexOf(severity);

// The severity from which a finding makes a run exit 2 and a change that adds one is refused.
export const BLOCKING_SEVERITY = "medium";
export const blocks = (severity) => rankOfSeverity(severity) <= rankOfSeverity(BLOCKING_SEVERITY);
