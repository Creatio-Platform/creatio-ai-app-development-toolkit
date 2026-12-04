// THE PLAN'S LAYOUT. The plan is the document the user approves, so it reads as business scope first: each related
// list in one block with what users can do with it, a plain-words Won't do, the reference data builders use in one
// closing `### Technical details` section, and no instruction meant for the agent.
// Imported and run by `run-mapper.mjs`, which hands it its `check` and the shared fixtures so the tally stays one number.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderDesignSpec, TECHNICAL_DETAILS_HEADING, adjustmentsSection } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { conventionsTaskLines } from "../../skills/classic-to-freedom-migration/engine/conventions.mjs";
import { withCarriedAdjustments, planAgentNote } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";
import { planLayoutManifest } from "./plan-layout-fixture.mjs";

// Lines from `heading` up to the next heading of the same or a higher level.
function sectionOf(plan, heading) {
  const lines = plan.split("\n");
  const at = lines.indexOf(heading);
  if (at < 0) return "";
  const level = heading.match(/^#+/)[0].length;
  const end = lines.findIndex((l, i) => i > at && /^#+ /.test(l) && l.match(/^#+/)[0].length <= level);
  return lines.slice(at, end < 0 ? undefined : end).join("\n");
}
const lastSectionHeading = (plan) => plan.split("\n").findLast((l) => l.startsWith("### "));

export function runPlanLayoutChecks({ check, runMigration, runMigrate, CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS, FULL_PLACEMENT, FULL_CONVENTIONS, FIX }) {
  const manifest = planLayoutManifest({ CLEAN_SEED, FULL_PLANMETA, FULL_SIGNALS, FULL_PLACEMENT, FULL_CONVENTIONS });
  const conventions = manifest.projectConventions;
  const run = runMigration(manifest, { baseDir: FIX });
  const plan = run.plan;
  const heading = (re) => plan.split("\n").findIndex((l) => re.test(l));

  // AC 1 — Technical details closes the plan and holds the conventions and the record ids; nothing earlier does.
  const tech = sectionOf(plan, TECHNICAL_DETAILS_HEADING);
  check("plan layout: the plan ends with `### Technical details`, which holds Project conventions; neither appears earlier",
    () => lastSectionHeading(plan) === TECHNICAL_DETAILS_HEADING && /^#### Project conventions$/m.test(tech) && /\| Request prefix \| `ab\.` \|/.test(tech)
      && plan.indexOf("Project conventions") > plan.indexOf(TECHNICAL_DETAILS_HEADING) && !/^### Project conventions/m.test(plan),
    () => plan.split("\n").filter((l) => /^#{3,5} /.test(l)));
  check("plan layout: Technical details opens with one sentence in user terms",
    () => /^> Reference data for the people and agents who build the pages/m.test(tech) && !/manifest\./.test(tech.split("\n")[2] || ""),
    () => tech.slice(0, 400));
  const unresolved = runMigration({ ...manifest, projectConventions: undefined }, { baseDir: FIX }).plan;
  check("plan layout: unresolved conventions are still reported under Technical details, at the end",
    () => lastSectionHeading(unresolved) === TECHNICAL_DETAILS_HEADING && /#### Project conventions\n- ⚠ not resolved/.test(sectionOf(unresolved, TECHNICAL_DETAILS_HEADING)),
    () => unresolved.slice(-400));
  check("plan layout: the conventions block of a build or fix task file is unchanged",
    () => conventionsTaskLines(conventions, String).join("\n") === [
      "## Project conventions", "",
      "<!-- ENGINE-OWNED: the conventions approved with the plan. They override any generic guidance that names `usr.`. -->", "",
      "- **Custom requests:** in the `ab.` namespace — never `usr.` unless that is the prefix here. Keep the request names the plan gives (a button's or menu item's is `ab.<Element>Clicked`); name a new one in the same namespace.",
      "- **Validators / converters:** `" + conventions.validatorPrefix + ".` / `" + conventions.converterPrefix + ".`.",
      "- **Helper modules:** `AbHelper` — reuse what they already provide instead of writing it again.",
      "- **Constants modules:** `AbConstants` — reference existing record ids through them: add the module to the page's SCHEMA_DEPS and use the named value; never paste a GUID. The plan's *Project conventions* section maps each id to its path. An id the module does not hold is NOT added to it: the module belongs to the project and its own pages import it. Ask (`Decision needed`), or add the id to a module this run created (the page's own module) — a write to a constants module the run did not create needs the user's answer approving it (`Approves: write:schema:<Module>@<Package>:add:<Member>`) and a `Stand change` line.",
      "- Freedom pages CAN import these client-unit modules: list the module in SCHEMA_DEPS and take it as a factory argument.", "",
    ].join("\n"),
    () => conventionsTaskLines(conventions, String));

  // AC 2 — each related list is read in one block: its mapping and what users can do with it.
  const mappings = sectionOf(plan, "### Child page mappings");
  const stageBlock = sectionOf(plan, '#### Child page: Stage — opened by detail "StageDetail"');
  check("plan layout: the plan's form page has no `#### Detail features` table",
    () => !/^#### Detail features$/m.test(plan) && heading(/^### Child page mappings$/) > 0,
    () => plan.split("\n").filter((l) => /Detail features/.test(l)));
  check("plan layout: a related list's block holds its features, right under its mapping heading and wiring",
    () => /\*\*What users can do with this list:\*\*\n\n\| Feature \| Classic \| Freedom \|\n\| --- \| --- \| --- \|\n\| Tools menu \| standard/.test(stageBlock)
      && stageBlock.indexOf("What users can do") < stageBlock.indexOf("###### Layout"),
    () => stageBlock.slice(0, 900));
  check("plan layout: an inherited detail with no child page gets a block of its own",
    () => /^#### Related list: VendorLogDetail — inherited from the template\n\n\*\*What users can do with this list:\*\*[\s\S]*?\| Inherited detail \| declared by the template layer `Vendor\.Logging` \|/m.test(mappings),
    () => mappings.split("\n").filter((l) => /Related list:|Inherited/.test(l)));
  check("plan layout: a folded child's own related list is read in a block under the child, not in a table of the child's form",
    () => /^##### Child page: StageNote — opened by detail "StageNoteDetail"$/m.test(stageBlock)
      && !/^#{4,6} Detail features$/m.test(stageBlock) && /\| Tools menu \| standard/.test(stageBlock.slice(stageBlock.search(/^##### Child page: StageNote/m))),
    () => stageBlock.split("\n").filter((l) => /^#{4,6} /.test(l)));
  check("plan layout: Child page mappings opens with one sentence in user terms",
    () => mappings.startsWith("### Child page mappings\n\n> Each related list on the form, in one block"), () => mappings.slice(0, 200));
  check("plan layout: the standalone design spec keeps its one Detail features table",
    () => /^#### Detail features$/m.test(renderDesignSpec(run, {})), () => renderDesignSpec(run, {}).split("\n").filter((l) => l.startsWith("#### ")));

  // AC 3 — Won't do in plain words; the decisions that drop nothing are not listed.
  const wontDo = sectionOf(plan, "### Won't do");
  check("plan layout: a cross-section boundary reads as a sentence naming the card that stays Classic and why, its key last",
    () => /^- `InternalRequest` card stays Classic — it belongs to the `Internal requests` section, and the related list "RequestDetail" keeps opening it \(`main#page:boundary`\)$/m.test(wontDo)
      && /^> What this migration leaves out, and why\./m.test(wontDo) && !/Cross-section boundaries \(/.test(wontDo)
      && /^- StageNote — no separate page \(read\/attach-only\) \(`child:Stage#child-page:StageNoteDetail`\)$/m.test(wontDo),
    () => wontDo);

  // AC 4 — no agent instruction in the plan; the CLI says it.
  check("plan layout: a complete plan carries no instruction meant for the agent",
    () => !/<FILL:/.test(plan) && !/VERBATIM/i.test(plan) && !/manifest\.planMeta/.test(plan) && !/Supply the plan values/.test(plan),
    () => plan.split("\n").filter((l) => /VERBATIM|manifest\.planMeta|<FILL:/i.test(l)));
  check("plan layout: the agent note counts the `<FILL: …>` slots left, and drops 'present' for a blocked plan",
    () => /2 `<FILL: …>` slot\(s\) remain: supply each one as its text says/.test(planAgentNote("a <FILL: x> b <FILL: y>"))
      && /No `<FILL: …>` slot remains\. Present the plan file VERBATIM/.test(planAgentNote("done"))
      && !/Present the plan/.test(planAgentNote("done", true)) && /right before `### Technical details`/.test(planAgentNote("done")),
    () => [planAgentNote("a <FILL: x>"), planAgentNote("done", true)]);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "c2f_layout_"));
  try {
    const mf = path.join(base, "manifest.json");
    fs.writeFileSync(mf, JSON.stringify(manifest));
    const out = path.join(base, "plan.md");
    const written = runMigrate([mf, "--plan", "--out", out], { cwd: FIX });
    const printed = runMigrate([mf, "--plan"], { cwd: FIX });
    check("plan layout: `--plan --out` prints the agent note after the wrote-to line; without --out it goes to stderr, never into the plan on stdout",
      () => /wrote plan to [^\n]+\nmigrate\.mjs: No `<FILL: …>` slot remains\./.test(written.stdout) && !/VERBATIM/.test(fs.readFileSync(out, "utf8"))
        && /migrate\.mjs: No `<FILL: …>` slot remains\./.test(printed.stderr) && !/slot remains/.test(printed.stdout),
      () => ({ written: written.stdout.slice(-500), stderr: printed.stderr.slice(-500) }));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }

  // AC 5 — the agent's Adjustments sit right before Technical details.
  const ADJ = "### Adjustments\n\n1. **Keep the Notes tab** — the user asked for it.";
  const carried = withCarriedAdjustments(plan, `${plan}\n\n${ADJ}\n`);
  check("plan layout: Adjustments appended after Technical details are carried to right before it, once",
    () => carried.includes(`${ADJ}\n\n${TECHNICAL_DETAILS_HEADING}\n`) && carried.split("### Adjustments").length === 2
      && withCarriedAdjustments(plan, carried) === carried && adjustmentsSection(carried) === ADJ,
    () => carried.slice(-600));
  const lateItem = "2. **Drop the Fax field** — not used.";
  const lateHeading = "### Adjustments\n\n3. **Rename the Stages tab** — asked by the user.";
  const withLate = withCarriedAdjustments(plan, `${carried}\n\n${lateItem}\n`);
  const withLateHeading = withCarriedAdjustments(plan, `${carried}\n\n${lateHeading}\n`);
  check("plan layout: an item or an Adjustments block appended after Technical details, once Adjustments sit before it, is carried too — nothing is dropped",
    () => withLate.includes(`${ADJ}\n\n${lateItem}\n\n${TECHNICAL_DETAILS_HEADING}\n`) && withCarriedAdjustments(plan, withLate) === withLate
      && withLateHeading.includes(`${ADJ}\n\n${lateHeading}\n\n${TECHNICAL_DETAILS_HEADING}\n`) && lastSectionHeading(withLateHeading) === TECHNICAL_DETAILS_HEADING,
    () => ({ withLate: withLate.slice(-700), withLateHeading: withLateHeading.slice(-700) }));
  check("plan layout: numbered items appended after Technical details with no heading are carried under an Adjustments heading",
    () => adjustmentsSection(`${plan}\n\n${lateItem}\n`) === `### Adjustments\n\n${lateItem}`,
    () => adjustmentsSection(`${plan}\n\n${lateItem}\n`));

  // AC 2 on a typed run: the root's related lists are read in their blocks; the shared base form has no table.
  const typedRun = runMigration({ ...manifest, typedPages: [{ schema: "ParTypePage", bindOnly: true }] }, { baseDir: FIX });
  const shared = sectionOf(typedRun.plan, "### Shared form (base) — bind-only type(s) bind to this by Type");
  check("plan layout: a typed run reads the root's related lists in their blocks, and the shared base form has no Detail features table",
    () => shared.length > 0 && !/^#{4,6} Detail features$/m.test(shared)
      && /\*\*What users can do with this list:\*\*/.test(sectionOf(typedRun.plan, '#### Child page: Stage — opened by detail "StageDetail"')),
    () => typedRun.plan.split("\n").filter((l) => /^#{3,5} /.test(l) || l.includes("What users can do")));

  // AC 2 — a list is found by its caption; a list with no child entity still gets a block of its own.
  const captioned = runMigration({ ...manifest, resources: { StagesDetailCaptionOnPage: "Stages" },
    schemas: [{ pkg: "P", body: manifest.schemas[0].body.replace("details:{", 'details:{Extra:{schemaName:"ExtraDetail"},')
      .replace("]};});", ',{operation:"insert",name:"Extra",parentName:"T",propertyName:"items",values:{itemType:2}}]};});') }] }, { baseDir: FIX }).plan;
  check("plan layout: a captioned list's features sit in its child block, and a list with no child entity gets a `Related list:` block",
    () => /\*\*What users can do with this list:\*\*/.test(sectionOf(captioned, '#### Child page: Stage — opened by detail "Stages"'))
      && /^#### Related list: ExtraDetail — no child page of its own$/m.test(captioned),
    () => captioned.split("\n").filter((l) => /^#{4} /.test(l)));

  // Two related lists with the same caption: each child block takes the features of its own list, in page order.
  const twin = runMigration({ ...manifest, resources: { StagesDetailCaptionOnPage: "Lists", RequestsDetailCaptionOnPage: "Lists" },
    detailSchemas: { ...manifest.detailSchemas, RequestDetail: { ...manifest.detailSchemas.RequestDetail,
      body: manifest.detailSchemas.RequestDetail.body.replace("diff:[]", 'methods:{isMultiSelectVisible:function(){return false;}},diff:[]') } } }, { baseDir: FIX }).plan;
  const stageTwin = sectionOf(twin, '#### Child page: Stage — opened by detail "Lists"');
  const requestTwin = sectionOf(twin, '#### Child page: InternalRequest — opened by detail "Lists"');
  check("plan layout: two lists with the same caption — each child block holds its own list's features, once, and no `Related list:` block is left over",
    () => /What users can do with this list/.test(stageTwin) && !/Multi-select/.test(stageTwin)
      && /\| Multi-select \| switched off/.test(requestTwin) && (twin.match(/\| Multi-select \| switched off/g) || []).length === 1
      && !/^#### Related list: Lists/m.test(twin),
    () => ({ stage: stageTwin.slice(0, 600), request: requestTwin.slice(0, 600) }));

  // AC 6 — the layout is not part of the plan version.
  check("plan layout: the plan version of this manifest is the one the earlier layout produced",
    () => run.planVersion === PINNED_PLAN_VERSION, () => run.planVersion);
}
// The plan version of this manifest. It hashes the manifest, never the rendered layout, so a change to how the plan
// is laid out leaves it as it is.
const PINNED_PLAN_VERSION = "plan-4aa7cf8faa3e";
