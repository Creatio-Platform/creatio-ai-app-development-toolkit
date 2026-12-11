// clio's C# schema lint as the goldens see it: every report a golden asks for is read from
// `fixtures/clio-lint/csharp/goldens.json`, one entry per schema source and prefix, recorded from a live
// `clio lint-page --schema`. The goldens never start clio; `clio-lint-conformance.mjs --rules csharp`, run by hand,
// compares every recording with a live clio.
//
// A source with no recording answers as a clio that failed, naming the schema, so a golden that adds a schema fails
// until it is recorded. To record: `CLIO_LINT_RECORD=<clio executable> node <runner>`. Each missing report is then
// taken from that clio and the file is rewritten when the process exits.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runClioLintSchemas, setClioSchemaLintRunner } from "../../skills/classic-to-freedom-migration/engine/clio-lint.mjs";

export const SCHEMA_RECORDINGS = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "clio-lint", "csharp", "goldens.json");

export const recordingKey = (name, prefix, text) =>
  `${name}|${prefix || ""}|${crypto.createHash("sha256").update(String(text)).digest("hex").slice(0, 16)}`;

export function readRecordings() {
  return fs.existsSync(SCHEMA_RECORDINGS) ? JSON.parse(fs.readFileSync(SCHEMA_RECORDINGS, "utf8")) : { recordings: [] };
}

// One schema linted by a live clio, as it is recorded: `file` cut to its base name.
export function liveSchemaReport(clio, name, prefix, text) {
  const saved = process.env.PATH;
  process.env.PATH = `${path.dirname(path.resolve(clio))}${path.delimiter}${saved || ""}`;
  try {
    const res = runClioLintSchemas({ schemas: [{ name, text }], prefix });
    if (res.status !== "ok") return res;
    return { status: "ok", report: { findings: res.report.findings.map((f) => ({ ...f, file: path.basename(String(f.file).replaceAll("\\", "/")) })),
      skipped: res.report.skipped || [] } };
  } finally { process.env.PATH = saved; }
}

// Installs the recorded runner; returns the function that puts the previous runner back.
export function useRecordedSchemaLint() {
  const file = readRecordings();
  const byKey = new Map(file.recordings.map((r) => [r.key, r]));
  const recordWith = process.env.CLIO_LINT_RECORD;
  let added = 0;
  const previous = setClioSchemaLintRunner((job) => {
    const findings = [];
    const skipped = [];
    for (const s of job.schemas) {
      const key = recordingKey(s.name, job.prefix, s.text);
      if (!byKey.has(key) && recordWith) {
        const live = liveSchemaReport(recordWith, s.name, job.prefix, s.text);
        if (live.status !== "ok") return live;
        byKey.set(key, { key, name: s.name, prefix: job.prefix || null, source: s.text, report: live.report });
        added += 1;
      }
      const rec = byKey.get(key);
      if (!rec) return { status: "failed", detail: `no recorded clio report for schema \`${s.name}\` — record it with CLIO_LINT_RECORD=<clio>` };
      findings.push(...rec.report.findings);
      skipped.push(...rec.report.skipped);
    }
    return { status: "ok", report: { findings, skipped } };
  });
  if (recordWith) {
    process.on("exit", () => {
      if (!added) return;
      const recordings = [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
      fs.mkdirSync(path.dirname(SCHEMA_RECORDINGS), { recursive: true });
      fs.writeFileSync(SCHEMA_RECORDINGS, JSON.stringify({ recordings }, null, 2) + "\n");
    });
  }
  return () => setClioSchemaLintRunner(previous);
}
