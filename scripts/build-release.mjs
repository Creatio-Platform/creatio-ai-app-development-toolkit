#!/usr/bin/env node
// Builds the portable skill set: every skill of portable/wrappers and portable/procedures, laid out flat as
// <out>/skills/<name>/, plus <out>/index.json (name, kind, version, minimum clio version, article ids, decision
// points and a SHA-256 of each skill folder). Nothing from toolkit/ goes into the set.
//
// Every portable skill carries a skill.json manifest that matches scripts/skill-manifest.schema.json: its name is
// the folder name and the SKILL.md name, its kind matches the folder it sits in, and every article id it lists is
// read by the skill. With --knowledge <file> every listed id must exist in that clio-knowledge bundle, and every
// bundle article the skill reads must be listed. The file is the manifest.json of a release bundle or the
// repository's bundle-source.json; both list resources[].itemId.
//
// A skill names each of its decision points in its text as decision point `<id>`, and its skill.json lists
// exactly those ids (R13): the host reads the question and the options from the manifest and decides how to ask.
//
// Usage:
//   node scripts/build-release.mjs [--out dist/portable-skills] [--knowledge <file>]   build the set
//   node scripts/build-release.mjs --check [--json] [--knowledge <file>]               check the manifests only
//   node scripts/build-release.mjs --check-built <dir> [--json] [--knowledge <file>]   check a built set
//   --root <dir> reads another source tree (the tests use it).
// The archive and its checksum are made by the release workflow, not here.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = path.join(SCRIPT_DIR, "skill-manifest.schema.json");
const DEFAULT_OUT = path.join("dist", "portable-skills");
const MANIFEST_FILE = "skill.json";
const SKILL_FILE = "SKILL.md";
const INDEX_FILE = "index.json";
const INDEX_FORMAT = 1;
const INDEX_FIELDS = ["name", "kind", "version", "minClioVersion", "articles", "decisionPoints"];

// The portable layer: each folder gives the kind of the skills directly under it.
const PORTABLE_LAYERS = [
  { folder: "portable/wrappers", kind: "wrapper" },
  { folder: "portable/procedures", kind: "procedure" },
];
const PORTABLE_KINDS = new Set(PORTABLE_LAYERS.map((layer) => layer.kind));

// The filter of installer/build_plugin.py (shutil.ignore_patterns), so a skill folder is built identically into
// both artifacts: it applies to files and folders alike, and ignores case on Windows as fnmatch does there.
const SKIPPED_NAMES = ["__pycache__", "node_modules"];
const SKIPPED_SUFFIXES = [".pyc"];
const FOLD_CASE = process.platform === "win32";

const ANNOTATIONS = new Set(["$schema", "$id", "title", "description"]);
const SUPPORTED = new Set([
  "type", "enum", "const", "pattern", "required", "properties", "additionalProperties", "items", "uniqueItems",
  "if", "then", "else", "not",
]);
const SUBSCHEMA_KEYS = ["items", "if", "then", "else", "not"];

// A keyword this validator does not know would pass silently, so the schema may not use one anywhere.
export function assertSupported(schema, where = "(schema)") {
  if (!isObject(schema)) throw new Error(`${where}: a schema is an object`);
  for (const key of Object.keys(schema)) {
    if (!ANNOTATIONS.has(key) && !SUPPORTED.has(key)) throw new Error(`unsupported schema keyword: ${key} at ${where}`);
  }
  if ("additionalProperties" in schema && schema.additionalProperties !== false) {
    throw new Error(`${where}: additionalProperties supports only false`);
  }
  for (const key of SUBSCHEMA_KEYS) {
    if (key in schema) assertSupported(schema[key], `${where}.${key}`);
  }
  for (const [name, sub] of Object.entries(schema.properties ?? {})) assertSupported(sub, `${where}.properties.${name}`);
}

export function validate(schema, value, where = "") {
  assertSupported(schema);
  return check(schema, value, where);
}

function check(schema, value, where) {
  const errors = [];
  const at = where || "(root)";
  for (const key of Object.keys(schema)) {
    switch (key) {
      case "type": {
        const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
        if (actual !== schema.type) errors.push(`${at}: expected ${schema.type}, got ${actual}`);
        break;
      }
      case "enum":
        if (!schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
        break;
      case "const":
        if (value !== schema.const) errors.push(`${at}: expected ${JSON.stringify(schema.const)}`);
        break;
      case "pattern":
        if (typeof value === "string" && !new RegExp(schema.pattern, "u").test(value)) {
          errors.push(`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`);
        }
        break;
      case "required":
        if (isObject(value)) {
          for (const name of schema.required) {
            if (!Object.hasOwn(value, name)) errors.push(`${at}: missing ${name}`);
          }
        }
        break;
      case "properties":
        if (isObject(value)) {
          for (const [name, sub] of Object.entries(schema.properties)) {
            if (Object.hasOwn(value, name)) errors.push(...check(sub, value[name], join(where, name)));
          }
        }
        break;
      case "additionalProperties":
        if (isObject(value)) {
          for (const name of Object.keys(value)) {
            if (!Object.hasOwn(schema.properties ?? {}, name)) errors.push(`${at}: unknown field ${name}`);
          }
        }
        break;
      case "items":
        if (Array.isArray(value)) value.forEach((item, i) => errors.push(...check(schema.items, item, join(where, String(i)))));
        break;
      case "uniqueItems":
        if (schema.uniqueItems && Array.isArray(value)) {
          const seen = new Set(value.map((item) => JSON.stringify(item)));
          if (seen.size !== value.length) errors.push(`${at}: items are not unique`);
        }
        break;
      case "if": {
        const branch = check(schema.if, value, where).length === 0 ? schema.then : schema.else;
        if (branch) errors.push(...check(branch, value, where));
        break;
      }
      case "not":
        if (check(schema.not, value, where).length === 0) errors.push(`${at}: matches a shape the schema forbids (${JSON.stringify(schema.not)})`);
        break;
      default:
        break;
    }
  }
  return errors;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function join(where, name) {
  return where ? `${where}.${name}` : name;
}

function posix(...parts) {
  return parts.join("/");
}

function skipped(name) {
  const folded = FOLD_CASE ? name.toLowerCase() : name;
  return SKIPPED_NAMES.includes(folded) || SKIPPED_SUFFIXES.some((suffix) => folded.endsWith(suffix));
}

export function portableSkills(root) {
  const skills = [];
  for (const layer of PORTABLE_LAYERS) {
    const base = path.join(root, ...layer.folder.split("/"));
    if (!fs.existsSync(base)) continue;
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith(".")) {
        skills.push({ name: entry.name, kind: layer.kind, source: posix(layer.folder, entry.name) });
      }
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}

export function knowledgeIds(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data.resources)) throw new Error(`${file} lists no resources[]`);
  return {
    libraryId: data.libraryId ?? null,
    libraryVersion: data.libraryVersion ?? null,
    ids: new Set(data.resources.map((resource) => resource.itemId)),
  };
}

function frontmatterName(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return null;
    const match = /^name:\s*['"]?([^'"\s]+)['"]?\s*$/.exec(line);
    if (match) return match[1];
  }
  return null;
}

// The article ids a skill's text reads. A call is `get-guidance name=<id>`, `get-guidance <id>` inside one code
// span, or `get-guidance` with name `<id>`; every call names an article the manifest lists. An id alone in a code
// span ("the `branding` guidance") is a read only when the bundle has an article of that id, so a tool name or a
// field name in a code span is never taken for an article. `name=list` asks for the catalog, not an article.
const ID = "([a-z0-9]+(?:[.-][a-z0-9]+)*)";
const CODE_SPAN = new RegExp(`\`${ID}\``, "g");
const CALLS = [
  new RegExp(`get-guidance\\s+name=["'\`]?${ID}`, "g"),
  new RegExp(`\`get-guidance\\s+["']?${ID}["']?\``, "g"),
  new RegExp(`get-guidance\`?\\s+with\\s+name\\s+["'\`]${ID}`, "g"),
];
const CATALOG = new Set(["list"]);

function skillText(folder) {
  return filesOf(folder)
    .filter((rel) => rel.endsWith(".md"))
    .map((rel) => fs.readFileSync(path.join(folder, ...rel.split("/")), "utf8"))
    .join("\n");
}

export function readIds(text) {
  const spans = new Set([...text.matchAll(CODE_SPAN)].map((match) => match[1]));
  const calls = new Set(CALLS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1])));
  for (const id of CATALOG) calls.delete(id);
  return { spans, calls };
}

function articleProblems(rel, manifest, text, knowledge) {
  const problems = [];
  const add = (message) => problems.push({ rule: "article", path: rel, text: message });
  const { spans, calls } = readIds(text);
  const listed = new Set(manifest.articles);
  for (const id of manifest.articles) {
    if (!spans.has(id) && !calls.has(id)) add(`article ${id} is listed, but the skill never reads it`);
    if (knowledge && !knowledge.ids.has(id)) add(`article ${id} is not in clio-knowledge ${knowledge.libraryVersion ?? ""}`.trim());
  }
  const read = new Set([...calls, ...(knowledge ? [...spans].filter((id) => knowledge.ids.has(id)) : [])]);
  for (const id of [...read].filter((r) => !listed.has(r)).sort()) {
    add(`article ${id} is read by the skill, but not listed`);
    if (knowledge && !knowledge.ids.has(id)) add(`article ${id} is not in clio-knowledge ${knowledge.libraryVersion ?? ""}`.trim());
  }
  return problems;
}

const DECISION_POINT = /[Dd]ecision\s+point\s+`([a-z0-9]+(?:-[a-z0-9]+)*)`/gu;

export function readDecisionPoints(text) {
  return new Set([...text.matchAll(DECISION_POINT)].map((match) => match[1]));
}

// The schema cannot count items or compare fields, so these checks are here: ids unique, two options or more with
// unique ids, and the ids listed exactly as the skill text names them.
function decisionProblems(rel, manifest, text) {
  const problems = [];
  const add = (message) => problems.push({ rule: "decision", path: rel, text: message });
  const points = Array.isArray(manifest.decisionPoints) ? manifest.decisionPoints : [];
  const listed = new Set();
  for (const point of points) {
    if (listed.has(point.id)) add(`decision point ${point.id} is listed more than once`);
    listed.add(point.id);
    const options = Array.isArray(point.options) ? point.options : [];
    if (options.length < 2) add(`decision point ${point.id} has fewer than two options`);
    if (new Set(options.map((option) => option.id)).size !== options.length) add(`decision point ${point.id} repeats an option id`);
  }
  const named = readDecisionPoints(text);
  for (const id of [...listed].sort()) {
    if (!named.has(id)) add(`decision point ${id} is listed, but the skill never names it`);
  }
  for (const id of [...named].filter((n) => !listed.has(n)).sort()) add(`decision point ${id} is named by the skill, but not listed`);
  return problems;
}

// Problems carry a rule: "manifest" for a missing or wrong manifest, "article" for an article id that is not in
// the bundle or that the skill reads without listing it, "decision" for decision points that do not match the text.
export function checkManifests(root, schema, knowledge) {
  const problems = [];
  const manifests = new Map();
  const skills = portableSkills(root);
  const seen = new Map();
  for (const skill of skills) {
    if (seen.has(skill.name)) {
      problems.push({ rule: "manifest", path: skill.source, text: `the name ${skill.name} is also ${seen.get(skill.name)}` });
    }
    seen.set(skill.name, skill.source);
  }
  for (const skill of skills) {
    const folder = path.join(root, ...skill.source.split("/"));
    const rel = posix(skill.source, MANIFEST_FILE);
    const skillFile = path.join(folder, SKILL_FILE);
    if (!fs.existsSync(skillFile)) {
      problems.push({ rule: "manifest", path: posix(skill.source, SKILL_FILE), text: "no SKILL.md" });
    } else if (frontmatterName(fs.readFileSync(skillFile, "utf8")) !== skill.name) {
      problems.push({ rule: "manifest", path: posix(skill.source, SKILL_FILE), text: `the frontmatter name is not ${skill.name}` });
    }
    const file = path.join(folder, MANIFEST_FILE);
    if (!fs.existsSync(file)) {
      problems.push({ rule: "manifest", path: rel, text: "no skill.json" });
      continue;
    }
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      problems.push({ rule: "manifest", path: rel, text: `not JSON: ${error.message}` });
      continue;
    }
    const errors = validate(schema, manifest);
    if (isObject(manifest)) {
      if (manifest.name !== skill.name) errors.push(`name ${JSON.stringify(manifest.name)} is not the folder name ${skill.name}`);
      if (manifest.kind !== skill.kind) errors.push(`kind ${JSON.stringify(manifest.kind)} does not match ${skill.source.split("/").slice(0, 2).join("/")} (${skill.kind})`);
    }
    for (const text of errors) problems.push({ rule: "manifest", path: rel, text });
    if (errors.length > 0) continue;
    manifests.set(skill.name, manifest);
    const text = skillText(folder);
    problems.push(...articleProblems(rel, manifest, text, knowledge));
    problems.push(...decisionProblems(rel, manifest, text));
  }
  const version = skills.length > 0 && fs.existsSync(path.join(root, ".claude-plugin", "plugin.json")) ? toolkitVersion(root) : null;
  for (const [name, manifest] of manifests) {
    if (version && manifest.version !== version) {
      problems.push({ rule: "manifest", path: posix(seen.get(name), MANIFEST_FILE), text: `version ${manifest.version} is not the Toolkit version ${version}` });
    }
  }
  return { problems, manifests };
}

function refuseLink(file) {
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`symbolic link in the skill sources: ${file}`);
}

// Relative POSIX paths of the files to copy, with the build_plugin filter applied.
function filesOf(dir, prefix = "") {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skipped(entry.name)) continue;
    const full = path.join(dir, entry.name);
    refuseLink(full);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...filesOf(full, rel));
    else found.push(rel);
  }
  return found;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// One hash per skill folder: each file as "<relative path> NUL <SHA-256 of its bytes>", sorted by path.
function folderHash(folder) {
  const lines = filesOf(folder).sort().map((rel) => `${rel}\0${sha256(fs.readFileSync(path.join(folder, ...rel.split("/"))))}\n`);
  return sha256(lines.join(""));
}

function copySkill(source, target) {
  refuseLink(source);
  for (const rel of filesOf(source)) {
    const to = path.join(target, ...rel.split("/"));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(source, ...rel.split("/")), to);
  }
  return folderHash(target);
}

function toolkitVersion(root) {
  const file = path.join(root, ".claude-plugin", "plugin.json");
  return JSON.parse(fs.readFileSync(file, "utf8")).version;
}

export function build(root, out, manifests, knowledge) {
  if (fs.existsSync(out) && fs.readdirSync(out).length > 0) throw new Error(`${out} is not empty`);
  const sources = portableSkills(root);
  if (sources.length === 0) throw new Error(`no portable skill under ${root}`);
  const version = toolkitVersion(root);
  const skills = [];
  for (const skill of sources) {
    const manifest = manifests.get(skill.name);
    const folder = posix("skills", skill.name);
    const hash = copySkill(path.join(root, ...skill.source.split("/")), path.join(out, "skills", skill.name));
    skills.push({ ...Object.fromEntries(INDEX_FIELDS.map((field) => [field, manifest[field]])), path: folder, sha256: hash });
  }
  const index = { format: INDEX_FORMAT, version, skills };
  if (knowledge) index.knowledge = { libraryId: knowledge.libraryId, libraryVersion: knowledge.libraryVersion };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, INDEX_FILE), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}

// A built set holds index.json and skills/ only; each skill folder holds a SKILL.md and a valid portable
// skill.json, and the index lists exactly those folders with their manifest fields and folder hashes.
export function checkBuilt(out, schema, knowledge) {
  const problems = [];
  const add = (where, text) => problems.push({ rule: "built", path: where, text });
  if (!fs.existsSync(out)) {
    add(".", "the built set does not exist");
    return problems;
  }
  for (const entry of fs.readdirSync(out)) {
    if (entry !== INDEX_FILE && entry !== "skills") add(entry, "not part of a portable skill set");
  }
  let index = null;
  try {
    index = JSON.parse(fs.readFileSync(path.join(out, INDEX_FILE), "utf8"));
  } catch {
    add(INDEX_FILE, "no readable index.json");
  }
  const skillsDir = path.join(out, "skills");
  const children = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir, { withFileTypes: true }) : [];
  for (const child of children.filter((e) => !e.isDirectory())) add(posix("skills", child.name), "not a skill folder");
  const folders = children.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  if (folders.length === 0) add("skills", "no skill folder");
  const indexed = Array.isArray(index?.skills) ? index.skills : [];
  const entries = new Map(indexed.map((entry) => [entry?.name, entry]));
  if (entries.size !== indexed.length) add(INDEX_FILE, "lists a skill more than once");
  if (index && index.format !== INDEX_FORMAT) add(INDEX_FILE, `format is not ${INDEX_FORMAT}`);
  const listed = [...entries.keys()].sort();
  if (index && JSON.stringify(listed) !== JSON.stringify(folders)) add(INDEX_FILE, `lists ${listed.join(", ")}; the set holds ${folders.join(", ")}`);
  for (const name of folders) {
    const folder = path.join(skillsDir, name);
    const where = posix("skills", name);
    const skillFile = path.join(folder, SKILL_FILE);
    if (!fs.existsSync(skillFile) || !fs.lstatSync(skillFile).isFile()) add(where, "no SKILL.md");
    else if (frontmatterName(fs.readFileSync(skillFile, "utf8")) !== name) add(posix(where, SKILL_FILE), `the frontmatter name is not ${name}`);
    let manifest;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(folder, MANIFEST_FILE), "utf8"));
    } catch {
      add(where, "no readable skill.json");
      continue;
    }
    for (const text of validate(schema, manifest)) add(posix(where, MANIFEST_FILE), text);
    if (manifest?.name !== name) add(posix(where, MANIFEST_FILE), `name is not ${name}`);
    if (!PORTABLE_KINDS.has(manifest?.kind)) add(posix(where, MANIFEST_FILE), `kind ${JSON.stringify(manifest?.kind)} is not portable`);
    if (Array.isArray(manifest?.articles)) {
      for (const problem of articleProblems(posix(where, MANIFEST_FILE), manifest, skillText(folder), knowledge)) add(problem.path, problem.text);
    }
    for (const problem of decisionProblems(posix(where, MANIFEST_FILE), manifest ?? {}, skillText(folder))) add(problem.path, problem.text);
    const entry = entries.get(name);
    if (!entry) continue;
    for (const field of INDEX_FIELDS) {
      if (JSON.stringify(entry[field]) !== JSON.stringify(manifest?.[field])) add(INDEX_FILE, `${name}.${field} differs from its skill.json`);
    }
    if (index.version !== manifest?.version) add(INDEX_FILE, `${name} is not at the set version ${index.version}`);
    if (entry.path !== where) add(INDEX_FILE, `${name}.path is not ${where}`);
    if (entry.sha256 !== folderHash(folder)) add(INDEX_FILE, `${name}.sha256 is not the hash of ${where}`);
  }
  return problems;
}

function parseArgs(argv) {
  const args = { root: path.resolve(SCRIPT_DIR, ".."), out: null, knowledge: null, "check-built": null, check: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") args.check = true;
    else if (arg === "--json") args.json = true;
    else if (["--root", "--out", "--knowledge", "--check-built"].includes(arg)) {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      args[arg.slice(2)] = value;
      i += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  args.root = path.resolve(args.root);
  args.out = path.resolve(args.out ?? path.join(args.root, DEFAULT_OUT));
  return args;
}

function report(args, problems, extra = {}) {
  if (args.json) process.stdout.write(`${JSON.stringify({ problems, ...extra })}\n`);
  else for (const problem of problems) console.error(`${problem.path}: ${problem.text}`);
}

function main(argv) {
  const args = parseArgs(argv);
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
  assertSupported(schema);
  const knowledge = args.knowledge ? knowledgeIds(args.knowledge) : null;
  if (args["check-built"]) {
    const problems = checkBuilt(path.resolve(args["check-built"]), schema, knowledge);
    report(args, problems);
    if (problems.length === 0 && !args.json) console.log(`portable skill set: OK${knowledge ? `, clio-knowledge ${knowledge.libraryVersion}` : ""}`);
    return problems.length > 0 ? 1 : 0;
  }
  const { problems, manifests } = checkManifests(args.root, schema, knowledge);
  report(args, problems, { knowledge: knowledge && knowledge.libraryVersion });
  if (problems.length > 0) return 1;
  if (args.check) {
    if (!args.json) console.log(`skill manifests: OK (${manifests.size} portable skill(s)${knowledge ? `, clio-knowledge ${knowledge.libraryVersion}` : ""})`);
    return 0;
  }
  const index = build(args.root, args.out, manifests, knowledge);
  console.log(`${args.out} (${index.skills.length} skill(s), version ${index.version})`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
