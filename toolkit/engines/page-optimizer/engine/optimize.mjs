#!/usr/bin/env node
// `optimize`: the steps of applying approved proposals, one command each, over a run folder made by `page-quality --propose`.
// Each command that needs an answer from the stand reads it from a file the agent saved from the clio tool's response, so the
// run folder holds the whole record and a resumed run continues from it.
//
//   approve --run <dir> --proposal <id>... [--by <name>]
//   materialize --run <dir> --proposal <id> [--edits <edits.json>]        (the suggested edit when no file is given)
//   open-effects --run <dir> [--facts <facts.json>]                      (does opening the page write? what the runtime check needs)
//   open-gate --run <dir> --facts <facts.json>                           (the gates that must hold before the page is opened)
//   prepare --run <dir> --facts <facts.json> [--proposal <id>]           (one approved proposal as a change set; every gate; nothing is written)
//   checkpoint --run <dir>                                               (the checksum and body hash the next change set is pinned to)
//   record-dry-run --run <dir> --changeset <id> --response <file>
//   before-write --run <dir> --changeset <id>                            (the candidate is still the body that was dry-run)
//   record-write --run <dir> --changeset <id> --response <file>
//   record-readback --run <dir> --changeset <id> --body-file <file> [--checksum <value>]
//   record-verification --run <dir> --changeset <id> --validate <file> --runtime <file>
//   record-rollback --run <dir> --changeset <id> --response <file> --body-file <file> [--checksum <value>]
//   confirm-check --run <dir> --proposal <id>...
//   status --run <dir>      report --run <dir>
//
// Exit codes: 0 done, 2 the step was refused or failed (the output says why), 1 the command line or the run folder is unusable.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { approve, checkBeforeWrite, confirmChecks, currentCheckpoint, openEffectsOf, openGate, prepare, recordDryRun, recordReadback, recordRollback, recordVerification, recordWrite } from "./apply.mjs";
import { EXIT } from "./contracts.mjs";
import { analyseSnapshot, materialize, saveProposals } from "./proposals.mjs";
import { renderReport } from "./report.mjs";
import { changeSetsOf, pathsOf, readJson } from "./runfolder.mjs";

const MULTI = new Set(["--proposal"]);
const VALUED = new Set(["--run", "--proposal", "--by", "--edits", "--facts", "--changeset", "--response", "--body-file", "--checksum", "--validate", "--runtime"]);
const read = readJson;
const text = (file) => fs.readFileSync(file, "utf8");

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const out = { command };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!VALUED.has(a)) throw new Error(`unknown argument ${a}`);
    if (i + 1 >= rest.length) throw new Error(`${a} needs a value`);
    const key = a.slice(2);
    i += 1;
    if (MULTI.has(a)) {
      out[key] ||= [];
      out[key].push(rest[i]);
    } else out[key] = rest[i];
  }
  if (!out.run) throw new Error("--run is required");
  return out;
}

const need = (args, ...names) => { for (const n of names) if (!args[n]) throw new Error(`--${n} is required`); };

const commands = {
  approve: (a) => { need(a, "proposal"); return approve(a.run, a.proposal, { by: a.by || null }); },
  materialize: (a) => {
    need(a, "proposal");
    if (a.proposal.length > 1) throw new Error("materialize takes one --proposal");
    const p = pathsOf(a.run);
    const doc = read(p.proposals);
    const proposal = doc.proposals.find((x) => x.id === a.proposal[0]);
    if (!proposal) return { ok: false, failures: [`${a.proposal[0]}: there is no such proposal`] };
    const made = materialize(analyseSnapshot(a.run), proposal, a.edits ? read(a.edits) : "suggested");
    if (!made.ok) return { ok: false, failures: made.problems };
    doc.proposals[doc.proposals.indexOf(proposal)] = made.proposal;
    saveProposals(a.run, doc);
    return { ok: true, diffHash: made.proposal.diffHash, diff: made.proposal.diffText };
  },
  "open-effects": (a) => {
    const c = openEffectsOf(a.run, a.facts ? read(a.facts).currentLayers : undefined);
    const needsAuthorization = c.writesOnOpen || c.unknown;
    return { ok: true, ...c, needsAuthorization, needsTestRecord: true, note: needsAuthorization
      ? "opening this page may write: do not open it until the developer authorizes it and names a designated test record (facts.runtimeAuthorization = { authorized: true, testRecordId })"
      : "opening this page writes nothing, but the runtime check still opens only a designated test record: the developer names it (facts.runtimeAuthorization = { testRecordId })" };
  },
  "open-gate": (a) => { need(a, "facts"); return openGate(a.run, read(a.facts)); },
  "before-write": (a) => { need(a, "changeset"); return checkBeforeWrite(a.run, a.changeset); },
  prepare: (a) => {
    need(a, "facts");
    if (a.proposal?.length > 1) throw new Error("prepare takes one --proposal: each change set holds one proposal");
    return prepare(a.run, { facts: read(a.facts), proposalId: a.proposal?.[0] ?? null });
  },
  checkpoint: (a) => ({ ok: true, ...currentCheckpoint(a.run) }),
  "record-dry-run": (a) => { need(a, "changeset", "response"); return recordDryRun(a.run, a.changeset, read(a.response)); },
  "record-write": (a) => { need(a, "changeset", "response"); return recordWrite(a.run, a.changeset, read(a.response)); },
  "record-readback": (a) => { need(a, "changeset", "body-file"); return recordReadback(a.run, a.changeset, { body: text(a["body-file"]), checksum: a.checksum || null }); },
  "record-verification": (a) => { need(a, "changeset", "validate", "runtime"); return recordVerification(a.run, a.changeset, { validate: read(a.validate), runtimeAfter: read(a.runtime) }); },
  "record-rollback": (a) => { need(a, "changeset", "response", "body-file"); return recordRollback(a.run, a.changeset, { response: read(a.response), body: text(a["body-file"]), checksum: a.checksum || null }); },
  "confirm-check": (a) => { need(a, "proposal"); return confirmChecks(a.run, a.proposal); },
  status: (a) => {
    const p = pathsOf(a.run);
    return { ok: true, proposals: read(p.proposals).proposals.map(({ id, tier, status, title }) => ({ id, tier, status, title })),
      changeSets: changeSetsOf(a.run).map(({ change }) => ({ id: change.id, status: change.status, proposals: change.proposalIds })) };
  },
  report: (a) => {
    const p = pathsOf(a.run);
    fs.writeFileSync(p.report, renderReport({ findings: read(p.findings), proposals: read(p.proposals), changeSets: changeSetsOf(a.run) }));
    return { ok: true, report: p.report };
  },
};

const CONSOLE_IO = Object.freeze({ log: console.log, error: console.error });

export function main(argv, io = CONSOLE_IO) {
  let args;
  try {
    if (!commands[argv[0]]) throw new Error(`unknown command ${argv[0] ?? "(none)"}; one of ${Object.keys(commands).join(", ")}`);
    args = parseArgs(argv);
  } catch (e) { io.error(`optimize: ${e.message}`); return EXIT.unreadable; }
  try {
    const result = commands[args.command](args);
    io.log(JSON.stringify(result, null, 2));
    return result.ok === false ? EXIT.findings : EXIT.clean;
  } catch (e) {
    io.error(`optimize: ${e.message}`);
    return EXIT.unreadable;
  }
}

// The entry point is compared by real path: a symlinked folder (the temporary folder of macOS) must still run the command.
const isEntryPoint = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isEntryPoint()) process.exitCode = main(process.argv.slice(2));
