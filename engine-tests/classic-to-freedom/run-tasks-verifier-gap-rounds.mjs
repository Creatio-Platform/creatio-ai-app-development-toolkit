// A row only a person can confirm opens no repair round. The build agent built it and marked it
// `Verifier gap (row N)` beside a `Check on stand (row N)` line: `--verify` cannot read it off the page, so a sub-agent
// sent to it could only file the same record again. The row is reported as a stand check instead. A marker on a
// ❌ MISSING row, or without its `Check on stand` line, changes nothing: the row still gets its round.
// Imported and run by `run-tasks.mjs`, which hands it its `check`, `tmp` and the gate-clean `RUN` / `OPTS`.
import fs from "node:fs";
import path from "node:path";
import { syncTaskDir, syncRepairDir } from "../../skills/classic-to-freedom-migration/engine/tasks.mjs";
import { repairRoundLines } from "../../skills/classic-to-freedom-migration/engine/migrate.mjs";

const verifyRow = (n, deliverable, outcome) => ({ n, deliverable, outcome, owner: "builder",
  status: outcome === "missing" ? "❌ MISSING" : "⚠ verify",
  evidence: outcome === "missing" ? "not on the built page" : "no grid named after OrdersDetail on the built page" });

export function runVerifierGapRoundChecks({ check, tmp, RUN, OPTS }) {
  // The first page-writing task of the plan, its first row: the row a build agent marks.
  const folder = (name, notes, outcome, extra = {}) => {
    const dir = tmp(name);
    const set = syncTaskDir(dir, RUN, OPTS);
    const task = set.tasks.find((t) => t.writesTo && t.rows?.length);
    const row = task.rows[0];
    const file = path.join(dir, task.file);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/## Notes\n/, `## Notes\n\n${notes}\n`));
    const pageKey = row.pageKey || task.pageKey;
    const res = syncRepairDir(dir, RUN, { [pageKey]: { openRows: [{ ...verifyRow(1, row.label, outcome), ...extra }] } }, OPTS);
    const roundText = res.written.map((t) => fs.readFileSync(path.join(dir, t.file), "utf8")).join("\n");
    fs.rmSync(dir, { recursive: true, force: true });
    return { res, label: row.label, task, roundText };
  };
  const GAP = "- Verifier gap (row 1): the list is built under another name the engine does not know";
  const CHECK = "- Check on stand (row 1): open the record → the Orders list shows its rows without the Copy action";

  const marked = folder("gap-marked", `${GAP}\n${CHECK}`, "unverified");
  check("repair: a ⚠ row marked `Verifier gap` with its `Check on stand` line opens NO round — it is held as a stand check, naming the row, its task and the check",
    () => marked.res.written.length === 0 && marked.res.personChecks.length === 1
      && marked.res.personChecks[0].row.deliverable === marked.label && marked.res.personChecks[0].task.file === marked.task.file
      && /Orders list shows its rows/.test(marked.res.personChecks[0].check),
    () => ({ written: marked.res.written.map((t) => t.file), held: marked.res.personChecks }));
  const lines = repairRoundLines({ ...marked.res, awaiting: [], awaitingClose: [] }, "<dir>", "verify").join("\n");
  check("repair: the round report says the marked row is a stand check and that no round was opened — never the empty-folder message",
    () => /CHECK ON STAND — 1 row\(s\)/.test(lines) && /No round was opened for them/.test(lines) && !/wrote \d+ repair task/.test(lines),
    () => lines);

  const noCheck = folder("gap-no-check", GAP, "unverified");
  check("repair: a `Verifier gap` line without its `Check on stand` line holds nothing — the row gets its round",
    () => noCheck.res.written.length === 1 && noCheck.res.personChecks.length === 0,
    () => ({ written: noCheck.res.written.map((t) => t.file), held: noCheck.res.personChecks }));
  check("repair: the round's task records an import get-page cannot return as `Unreadable import:` and forbids removing the import or pasting its value to clear the hold",
    () => /`Unreadable import: <Module> — <why get-page cannot return it>`/.test(noCheck.roundText)
      && /Never remove the import, or paste the value it\s+gives \(a record id is never a GUID literal\), to clear the hold/.test(noCheck.roundText),
    () => noCheck.roundText.split("\n").filter((l) => /Unreadable import|Never remove the import/.test(l)));
  const missing = folder("gap-missing", `${GAP}\n${CHECK}`, "missing");
  check("repair: a marker on a ❌ MISSING row holds nothing — a miss is build work whatever the notes say",
    () => missing.res.written.length === 1 && missing.res.personChecks.length === 0,
    () => ({ written: missing.res.written.map((t) => t.file), held: missing.res.personChecks }));
  const judged = [folder("gap-verifier-owned", `${GAP}\n${CHECK}`, "unverified", { owner: "verifier" }),
    folder("gap-unjudged", `${GAP}\n${CHECK}`, "unverified", { unjudgedRecord: "evidence:x" })];
  check("repair: a marker on a row only a judge closes (owned by the verifier, or a record nobody judged) holds nothing — the row gets its round",
    () => judged.every((j) => j.res.written.length === 1 && j.res.personChecks.length === 0),
    () => judged.map((j) => ({ written: j.res.written.map((t) => t.file), held: j.res.personChecks })));
}
