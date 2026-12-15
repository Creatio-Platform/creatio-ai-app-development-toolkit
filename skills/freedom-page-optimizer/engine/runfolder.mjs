// The run folder `.freedom-page-optimizer/<Schema>/<timestamp>/` and the documents in it. A run never reads the live
// `.clio-pages/` again once `original/` has its copy: `get-page` replaces that folder on every call.
import fs from "node:fs";
import path from "node:path";

export const pathsOf = (run) => ({
  run,
  original: path.join(run, "original"),
  originalBody: path.join(run, "original", "body.js"),
  findings: path.join(run, "findings.json"),
  findingsMd: path.join(run, "findings.md"),
  proposals: path.join(run, "proposals.json"),
  proposalsMd: path.join(run, "proposals.md"),
  approvals: path.join(run, "approvals.json"),
  changesets: path.join(run, "changesets"),
  worklog: path.join(run, "worklog.md"),
  report: path.join(run, "report.md"),
});

// The files of one change set.
export const changeSetPathsOf = (run, id) => {
  const dir = path.join(pathsOf(run).changesets, id);
  return { dir, change: path.join(dir, "change.json"), candidate: path.join(dir, "candidate.body.js"), readback: path.join(dir, "readback.body.js") };
};

export const readJson = (file, fallback = undefined) => {
  if (!fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${file} does not exist`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
};

export function writeJson(file, doc) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

// One dated line in `worklog.md`.
export function worklog(run, text, at) {
  const file = pathsOf(run).worklog;
  fs.mkdirSync(run, { recursive: true });
  fs.appendFileSync(file, `- ${at} ${text}\n`);
}

// The change sets of a run, oldest first: `[{ id, dir, change }]`.
export function changeSetsOf(run) {
  const dir = pathsOf(run).changesets;
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /^cs-\d+$/.test(n)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
    .map((id) => ({ id, dir: path.join(dir, id), change: readJson(path.join(dir, id, "change.json")) }));
}

export const nextChangeSetId = (run) => `cs-${changeSetsOf(run).length + 1}`;
