// The run folder `.freedom-page-optimizer/<Schema>/<timestamp>/` and the documents in it. A run never reads the live
// `.clio-pages/` again once `original/` has its copy: `get-page` replaces that folder on every call.
import fs from "node:fs";
import path from "node:path";
import { MODULE_SCHEMA_NAME } from "../../classic-to-freedom-migration/engine/bundle.mjs";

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

// The root every default run folder is made under, and the shapes of the names joined into it. A schema name comes from the
// page itself (its meta, bundle or `define(...)`), so it is checked before it becomes a folder: a name that is not an
// identifier, or a path that leaves the root, is refused rather than written outside it.
export const RUN_ROOT = ".freedom-page-optimizer";
const TIMESTAMP = /^\d{8}T\d{6}Z$/;

export function checkSchemaName(name) {
  if (typeof name !== "string" || !MODULE_SCHEMA_NAME.test(name)) throw new Error(`the schema name ${JSON.stringify(name)} is not an identifier; it cannot name a run folder`);
  return name;
}

export function checkTimestamp(value) {
  if (typeof value !== "string" || !TIMESTAMP.test(value)) throw new Error(`the timestamp ${JSON.stringify(value)} is not of the form YYYYMMDDTHHMMSSZ`);
  return value;
}

// `path.join(base, ...names)`, refused when the result is not inside `base`.
export function joinInside(base, ...names) {
  const joined = path.join(base, ...names);
  const relative = path.relative(path.resolve(base), path.resolve(joined));
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`${joined} is not inside ${base}`);
  return joined;
}

// The files of one change set.
export const changeSetPathsOf = (run, id) => {
  const dir = path.join(pathsOf(run).changesets, id);
  return { dir, change: path.join(dir, "change.json"), base: path.join(dir, "base.body.js"), candidate: path.join(dir, "candidate.body.js"), readback: path.join(dir, "readback.body.js") };
};

// Makes the folder of a new change set whole or not at all: its body files and `change.json` are written into a fresh staging
// folder that is then renamed into place, so an interrupted prepare leaves no `cs-N` folder without its `change.json`. A staging
// folder left behind is not a change set: `changeSetsOf` does not list it.
export function createChangeSet(run, id, { base, candidate, change }) {
  const files = changeSetPathsOf(run, id);
  fs.mkdirSync(path.dirname(files.dir), { recursive: true });
  const staging = fs.mkdtempSync(`${files.dir}.staging-`);
  fs.writeFileSync(path.join(staging, path.basename(files.base)), base);
  fs.writeFileSync(path.join(staging, path.basename(files.candidate)), candidate);
  writeJson(path.join(staging, path.basename(files.change)), change);
  fs.renameSync(staging, files.dir);
  return files;
}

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
