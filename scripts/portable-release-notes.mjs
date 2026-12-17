#!/usr/bin/env node
// Writes the portable skill set's part of the GitHub Release notes: the archive and its SHA-512, the set version, the
// clio-knowledge release its article ids were checked against, each skill with its kind, version and minimum clio
// version, and what changed against the portable archive of the previous release. A skill is changed when a file of
// its folder was added, removed or altered; its skill.json is compared without its version, which every release moves.
//
// Usage:
//   node scripts/portable-release-notes.mjs --set <dir> --archive <file name> --sha512 <hex> [--previous <dir>]
// <dir> is a built set (scripts/build-release.mjs); --previous is the previous release's portable archive, unpacked.
// Without --previous the notes say this is the first release of the set.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const INDEX_FILE = "index.json";
const MANIFEST_FILE = "skill.json";
const SHA512 = /^[0-9a-f]{128}$/u;
const LISTED_FILES = 5;

function byText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function readIndex(dir) {
  const index = JSON.parse(fs.readFileSync(path.join(dir, INDEX_FILE), "utf8"));
  if (!Array.isArray(index?.skills) || typeof index.version !== "string") throw new Error(`${dir}/${INDEX_FILE} is not a portable set index`);
  return index;
}

function filesUnder(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`symbolic link in a portable set: ${rel}`);
    if (entry.isDirectory()) found.push(...filesUnder(path.join(dir, entry.name), rel));
    else found.push(rel);
  }
  return found;
}

function withoutVersion(bytes) {
  const manifest = JSON.parse(bytes.toString("utf8"));
  delete manifest.version;
  return JSON.stringify(manifest);
}

function sameFile(rel, before, after) {
  if (rel === MANIFEST_FILE) {
    try {
      return withoutVersion(before) === withoutVersion(after);
    } catch {
      return before.equals(after);
    }
  }
  return before.equals(after);
}

// The paths of a skill folder that differ between two sets, in code-unit order.
export function changedFiles(beforeDir, afterDir) {
  const before = new Set(filesUnder(beforeDir));
  const after = new Set(filesUnder(afterDir));
  const changed = [];
  const read = (dir, rel) => fs.readFileSync(path.join(dir, ...rel.split("/")));
  for (const rel of new Set([...before, ...after])) {
    const inBoth = before.has(rel) && after.has(rel);
    if (!inBoth || !sameFile(rel, read(beforeDir, rel), read(afterDir, rel))) changed.push(rel);
  }
  return changed.sort(byText);
}

function code(text) {
  return `\`${text}\``;
}

function changeCell(files) {
  if (files.length === 0) return "unchanged";
  const listed = files.slice(0, LISTED_FILES).map(code).join(", ");
  const more = files.length > LISTED_FILES ? ` and ${files.length - LISTED_FILES} more` : "";
  return `changed: ${listed}${more}`;
}

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

// A skill's folder by its name, never by a path an index gives: the previous archive is read, not trusted.
function skillDir(setDir, name) {
  if (!SKILL_NAME.test(name)) throw new Error(`${JSON.stringify(name)} is not a skill name`);
  return path.join(setDir, "skills", name);
}

function intro(index, archive, sha512) {
  const checksumFile = `${archive}.sha512`;
  const knowledge = index.knowledge?.libraryVersion ? `; its article ids are checked against clio-knowledge ${index.knowledge.libraryVersion}` : "";
  return [
    "### 🧳 Portable skill set",
    "",
    `The archive ${code(archive)} holds the skills of \`portable/\` for hosts that load skills without the Toolkit, such as the AI Accelerator: \`index.json\` and \`skills/<name>/\` at its root. Set version ${index.version}${knowledge}.`,
    "",
    `SHA-512 (also in ${code(checksumFile)}):`,
    "",
    "```",
    sha512,
    "```",
    "",
  ];
}

// What a skill of the set is against the previous one: new, unchanged, or changed with the files that changed.
function sinceCell(skill, set, previous, beforeSkills) {
  const old = beforeSkills.get(skill.name);
  if (!old) return "new";
  return changeCell(changedFiles(skillDir(previous, old.name), skillDir(set, skill.name)));
}

function table(index, set, previous, before) {
  const beforeSkills = new Map((before?.skills ?? []).map((skill) => [skill.name, skill]));
  const header = ["Skill", "Kind", "Version", "Minimum clio"];
  if (before) header.push(`Since ${before.version}`);
  const rows = [...index.skills].sort((a, b) => byText(a.name, b.name)).map((skill) => {
    const row = [code(skill.name), skill.kind, skill.version, skill.minClioVersion];
    if (before) row.push(sinceCell(skill, set, previous, beforeSkills));
    return `| ${row.join(" | ")} |`;
  });
  return [`| ${header.join(" | ")} |`, `|${header.map(() => " --- |").join("")}`, ...rows, ""];
}

function outro(index, before) {
  if (!before) return ["This is the first release of the portable skill set.", ""];
  const names = new Set(index.skills.map((skill) => skill.name));
  const removed = before.skills.map((skill) => skill.name).filter((name) => !names.has(name)).sort(byText);
  return removed.length > 0 ? [`Removed since ${before.version}: ${removed.map(code).join(", ")}.`, ""] : [];
}

export function releaseNotes({ set, archive, sha512, previous }) {
  if (!SHA512.test(sha512)) throw new Error("--sha512 needs the archive's SHA-512 as 128 lowercase hex digits");
  const index = readIndex(set);
  const before = previous ? readIndex(previous) : null;
  return [...intro(index, archive, sha512), ...table(index, set, previous, before), ...outro(index, before)].join("\n");
}

function parseArgs(argv) {
  const args = { set: null, archive: null, sha512: null, previous: null };
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i]?.replace(/^--/u, "");
    const value = argv[i + 1];
    if (!argv[i]?.startsWith("--") || !Object.hasOwn(args, name)) throw new Error(`unknown argument: ${argv[i]}`);
    if (!value || value.startsWith("--")) throw new Error(`${argv[i]} needs a value`);
    args[name] = value;
  }
  for (const name of ["set", "archive", "sha512"]) {
    if (!args[name]) throw new Error(`--${name} is required`);
  }
  return args;
}

// Node resolves symlinks for import.meta.url but not for argv[1], and Windows paths differ in drive-letter case.
function isEntryPoint(argv1) {
  if (!argv1) return false;
  const canonical = (file) => {
    const real = fs.realpathSync(path.resolve(file));
    return process.platform === "win32" ? real.toLowerCase() : real;
  };
  try {
    return canonical(argv1) === canonical(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1])) {
  try {
    process.stdout.write(releaseNotes(parseArgs(process.argv.slice(2))));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
