// PLAN ADJUSTMENTS ARE CHECKED ROWS. Each item of the plan's `Adjustments` list (an `A<N> — …` bullet or a numbered
// `N. **Title**` item) becomes a `--verify` row of the run, closed only by a build agent's `Adjustment (A<N>): …`
// record: built reads ✅, a reasoned not-applicable and a decision-cited wont-do / postponed are settled, an
// adjustment recorded not built reads ❌ MISSING, and one no task recorded reads ⚠ verify. The rows belong to the run:
// they never become a page's open rows, so no repair round is opened for them.
// Imported and run by `run-mapper.mjs`, which hands it its `check`, `renderVerify` and a gate-clean run.
import { planAdjustments } from "../../skills/classic-to-freedom-migration/engine/designspec.mjs";
import { adjustmentRecords } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";

const PLAN = [
  "## Overview", "", "Generated tables.", "",
  "## Adjustments", "",
  "Corrections and additions to the generated tables above.", "",
  "**Products list:**",
  "- A1 — The list loads all rows of the order (no \"load more\").",
  "- A2 — Row-level required rules from the Classic card apply to inline adds of the list too.",
  "- **A3** — A process page has no section, so there is no Run process menu.",
  "4. **Keep the Notes tab** — the Classic tab stays where it was.",
  "",
  "### Technical details", "", "- engine notes",
].join("\n");

export function runPlanAdjustmentChecks({ check, renderVerify, run, opts }) {
  const items = planAdjustments(PLAN);
  check("plan adjustments: every item of the plan's Adjustments list is read — `A<N> — …` bullets (also bold ids) and numbered `N. **Title**` items, nothing from the prose or the other sections",
    () => items.map((a) => a.id).join(",") === "A1,A2,A3,Adjustment 4" && /Row-level required rules/.test(items[1].text) && /Keep the Notes tab/.test(items[3].text),
    () => items);
  const recs = adjustmentRecords({ tasks: [
    { file: "task-build.md", notes: "## Notes\n- Adjustment (A1): built — `ProductsList` loads every row (no paging)\n- Adjustment (a3): not-applicable — no section, no Run process menu\n- Adjustment (4): wont-do — D9 keeps the template's tabs" },
    { file: "task-repair-round1.md", repairRound: 1, notes: "Adjustment (A3): built — later round" },
    { file: "task-plain.md", notes: "Adjustment (A3): not-built — an earlier round's record does not win over a later round" },
    { file: "task-prose.md", notes: "The adjustment (A2) was discussed with the user." },
  ] });
  check("plan adjustments: `Adjustment (<id>): <outcome> — …` records are read per adjustment (a numbered item as `Adjustment N`, the id in any case), a later repair round wins, and prose is no record",
    () => recs.get("A1")?.outcome === "built" && recs.get("A3")?.outcome === "built" && recs.get("A3").file === "task-repair-round1.md"
      && recs.get("Adjustment 4")?.outcome === "wont-do" && !recs.has("A2"),
    () => [...recs]);

  // The golden: one built and one unbuilt adjustment report one confirmed and one MISSING.
  const golden = renderVerify(run, { ...opts, adjustments: planAdjustments(PLAN).slice(0, 3), adjustmentRecords: adjustmentRecords({ tasks: [
    { file: "task-build.md", notes: "Adjustment (A1): built — `ProductsList` loads every row\nAdjustment (A2): not-built — inline add skips the card's required rules" }] }) }, {});
  const rowOf = (id) => golden.rows.find((r) => r.vkType === "adjustment" && r.deliverable.includes(`\`${id}\``));
  const baseline = renderVerify(run, opts, {});
  check("plan adjustments (golden): a plan with one built and one unbuilt adjustment reports one ✅ confirmed and one ❌ MISSING, and the MISSING adds to the run's missing count",
    () => rowOf("A1")?.status === "✅ Done" && /recorded built on task-build\.md/.test(rowOf("A1").evidence)
      && rowOf("A2")?.status === "❌ MISSING" && /recorded NOT BUILT on task-build\.md/.test(rowOf("A2").evidence)
      && golden.missing === baseline.missing + 1 && /Plan adjustment `A2`/.test(golden.markdown),
    () => ({ rows: golden.rows.filter((r) => r.vkType === "adjustment"), missing: [golden.missing, baseline.missing] }));
  check("plan adjustments: an adjustment no task recorded reads ⚠ verify, not ❌ — a builder that does not write the record cannot be told from one that skipped the item",
    () => rowOf("A3")?.status === "⚠ verify" && rowOf("A3").outcome === "unverified" && /no build task recorded `A3`/.test(rowOf("A3").evidence)
      && golden.unverified === baseline.unverified + 1,
    () => rowOf("A3"));
  const pageOpenRows = Object.values(golden.pages || {}).flatMap((p) => p.openRows || []);
  check("plan adjustments: the open adjustment rows never become a page's open rows, so no repair round is opened for them",
    () => golden.pages && !pageOpenRows.some((r) => /Plan adjustment/.test(r.deliverable)), () => pageOpenRows.map((r) => r.deliverable));

  const settled = renderVerify(run, { ...opts, adjustments: planAdjustments(PLAN), adjustmentRecords: adjustmentRecords({ tasks: [{ file: "t.md", notes: [
    "Adjustment (A1): not-built — the list widget cannot page off",
    "Adjustment (A2): wont-do — the user said no",
    "Adjustment (A3): not-applicable — no section, so no Run process menu",
    "Adjustment (4): postponed — D9 moves it to the next release",
  ].join("\n") }] }) }, {});
  const st = (id) => settled.rows.find((r) => r.vkType === "adjustment" && r.deliverable.includes(`\`${id}\``))?.outcome;
  check("plan adjustments: recorded NOT BUILT and a wont-do that cites no decision read ❌ MISSING; a reasoned not-applicable and a postponed citing `D<N>` are settled, never a miss",
    () => st("A1") === "missing" && st("A2") === "missing" && st("A3") === "skip" && st("Adjustment 4") === "skip",
    () => settled.rows.filter((r) => r.vkType === "adjustment"));
  const scoped = renderVerify(run, { ...opts, scopePageKey: "main", adjustments: items }, {});
  check("plan adjustments: the rows belong to the run, not a page — a single-page scoped verify carries none",
    () => !scoped.rows.some((r) => r.vkType === "adjustment"), () => scoped.rows.filter((r) => r.vkType === "adjustment"));
}
