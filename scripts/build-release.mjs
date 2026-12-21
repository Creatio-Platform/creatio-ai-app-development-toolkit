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
// The release archive is packed from the built set by scripts/pack-portable-set.mjs; its SHA-512 is taken by the release
// workflow.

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
const SKIPPED_NAMES = new Set(["__pycache__", "node_modules"]);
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
  if ("type" in schema && typeof schema.type !== "string") throw new Error(`${where}: type supports only a single type name`);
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

function typeOf(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

// One check per keyword: each returns the errors of its keyword alone; "then" and "else" are applied by "if".
const KEYWORDS = {
  type(schema, value, where, at) {
    const actual = typeOf(value);
    return actual === schema.type ? [] : [`${at}: expected ${schema.type}, got ${actual}`];
  },
  enum(schema, value, where, at) {
    return schema.enum.includes(value) ? [] : [`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`];
  },
  const(schema, value, where, at) {
    return value === schema.const ? [] : [`${at}: expected ${JSON.stringify(schema.const)}`];
  },
  pattern(schema, value, where, at) {
    if (typeof value !== "string" || new RegExp(schema.pattern, "u").test(value)) return [];
    return [`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`];
  },
  required(schema, value, where, at) {
    if (!isObject(value)) return [];
    return schema.required.filter((name) => !Object.hasOwn(value, name)).map((name) => `${at}: missing ${name}`);
  },
  properties(schema, value, where) {
    if (!isObject(value)) return [];
    return Object.entries(schema.properties)
      .filter(([name]) => Object.hasOwn(value, name))
      .flatMap(([name, sub]) => check(sub, value[name], join(where, name)));
  },
  additionalProperties(schema, value, where, at) {
    if (!isObject(value)) return [];
    const known = schema.properties ?? {};
    return Object.keys(value).filter((name) => !Object.hasOwn(known, name)).map((name) => `${at}: unknown field ${name}`);
  },
  items(schema, value, where) {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item, i) => check(schema.items, item, join(where, String(i))));
  },
  uniqueItems(schema, value, where, at) {
    if (!schema.uniqueItems || !Array.isArray(value)) return [];
    const seen = new Set(value.map((item) => JSON.stringify(item)));
    return seen.size === value.length ? [] : [`${at}: items are not unique`];
  },
  if(schema, value, where) {
    const branch = check(schema.if, value, where).length === 0 ? schema.then : schema.else;
    return branch ? check(branch, value, where) : [];
  },
  not(schema, value, where, at) {
    if (check(schema.not, value, where).length > 0) return [];
    return [`${at}: matches a shape the schema forbids (${JSON.stringify(schema.not)})`];
  },
};

function check(schema, value, where) {
  const at = where || "(root)";
  return Object.keys(schema).flatMap((key) => (Object.hasOwn(KEYWORDS, key) ? KEYWORDS[key](schema, value, where, at) : []));
}

// Code unit order, as a bare sort() gives it and as Python's sorted() gives it for these names.
function byText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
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
  return SKIPPED_NAMES.has(folded) || SKIPPED_SUFFIXES.some((suffix) => folded.endsWith(suffix));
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
// span, or `get-guidance` with name `<id>` (also with `name` set to `<id>`); every call names an article the manifest lists. An id alone in a code
// span ("the `branding` guidance") is a read only when the bundle has an article of that id, so a tool name or a
// field name in a code span is never taken for an article. `name=list` asks for the catalog, not an article.
const ID = "([a-z0-9]+(?:[.-][a-z0-9]+)*)";
const CODE_SPAN = new RegExp(`\`${ID}\``, "g");
const CALLS = [
  new RegExp(`get-guidance\\s+name=["'\`]?${ID}`, "g"),
  new RegExp(`\`get-guidance\\s+["']?${ID}["']?\``, "g"),
  new RegExp(`get-guidance\`?\\s+with\\s+\`?name\`?\\s+(?:set\\s+to\\s+)?["'\`]${ID}`, "g"),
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
  for (const id of [...read].filter((r) => !listed.has(r)).sort(byText)) {
    add(`article ${id} is read by the skill, but not listed`);
    if (knowledge && !knowledge.ids.has(id)) add(`article ${id} is not in clio-knowledge ${knowledge.libraryVersion ?? ""}`.trim());
  }
  return problems;
}

const DECISION_POINT = /[Dd]ecision\s+point\s+`([^`\n]+)`/gu;
const DECISION_POINT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export function readDecisionPoints(text) {
  return new Set([...text.matchAll(DECISION_POINT)].map((match) => match[1]));
}

// The schema cannot count items or compare fields, so these checks are here: ids unique, two options or more with
// unique ids, and the ids listed exactly as the skill text names them.
function decisionProblems(rel, manifest, text) {
  const problems = [];
  const add = (message) => problems.push({ rule: "decision", path: rel, text: message });
  const isObject = (value) => value !== null && typeof value === "object";
  // A null or non-object entry is a schema problem, reported by validate; checking it here would throw.
  const points = Array.isArray(manifest?.decisionPoints) ? manifest.decisionPoints.filter(isObject) : [];
  const listed = new Set();
  for (const point of points) {
    if (listed.has(point.id)) add(`decision point ${point.id} is listed more than once`);
    listed.add(point.id);
    const options = Array.isArray(point.options) ? point.options.filter(isObject) : [];
    if (options.length < 2) add(`decision point ${point.id} has fewer than two options`);
    if (new Set(options.map((option) => option.id)).size !== options.length) add(`decision point ${point.id} repeats an option id`);
  }
  const named = readDecisionPoints(text);
  for (const id of [...named].filter((n) => !DECISION_POINT_ID.test(n)).sort(byText)) {
    add(`decision point ${id} is named by the skill, but is not a valid id (lowercase words joined by hyphens)`);
    named.delete(id);
  }
  for (const id of [...listed].sort(byText)) {
    if (!named.has(id)) add(`decision point ${id} is listed, but the skill never names it`);
  }
  for (const id of [...named].filter((n) => !listed.has(n)).sort(byText)) add(`decision point ${id} is named by the skill, but not listed`);
  return problems;
}

// Problems carry a rule: "manifest" for a missing or wrong manifest, "article" for an article id that is not in
// the bundle or that the skill reads without listing it, "decision" for decision points that do not match the text.
export function checkManifests(root, schema, knowledge) {
  const skills = portableSkills(root);
  const { problems, sources } = duplicateNames(skills);
  const manifests = new Map();
  for (const skill of skills) {
    const result = skillProblems(root, skill, schema, knowledge);
    problems.push(...result.problems);
    if (result.manifest) manifests.set(skill.name, result.manifest);
  }
  problems.push(...versionProblems(root, skills, manifests, sources));
  return { problems, manifests };
}

function manifestProblem(where, text) {
  return { rule: "manifest", path: where, text };
}

function duplicateNames(skills) {
  const problems = [];
  const sources = new Map();
  for (const skill of skills) {
    if (sources.has(skill.name)) problems.push(manifestProblem(skill.source, `the name ${skill.name} is also ${sources.get(skill.name)}`));
    sources.set(skill.name, skill.source);
  }
  return { problems, sources };
}

function skillFileProblems(folder, source, name) {
  const where = posix(source, SKILL_FILE);
  const skillFile = path.join(folder, SKILL_FILE);
  if (!fs.existsSync(skillFile)) return [manifestProblem(where, "no SKILL.md")];
  if (frontmatterName(fs.readFileSync(skillFile, "utf8")) !== name) return [manifestProblem(where, `the frontmatter name is not ${name}`)];
  return [];
}

function readManifest(file) {
  if (!fs.existsSync(file)) return { error: "no skill.json" };
  try {
    return { manifest: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (error) {
    return { error: `not JSON: ${error.message}` };
  }
}

function manifestErrors(schema, manifest, skill) {
  const errors = validate(schema, manifest);
  if (!isObject(manifest)) return errors;
  if (manifest.name !== skill.name) errors.push(`name ${JSON.stringify(manifest.name)} is not the folder name ${skill.name}`);
  if (manifest.kind !== skill.kind) {
    errors.push(`kind ${JSON.stringify(manifest.kind)} does not match ${skill.source.split("/").slice(0, 2).join("/")} (${skill.kind})`);
  }
  return errors;
}

// The problems of one source skill, and its manifest when that manifest is valid.
function skillProblems(root, skill, schema, knowledge) {
  const folder = path.join(root, ...skill.source.split("/"));
  const rel = posix(skill.source, MANIFEST_FILE);
  const problems = skillFileProblems(folder, skill.source, skill.name);
  const { manifest, error } = readManifest(path.join(folder, MANIFEST_FILE));
  if (error) return { problems: [...problems, manifestProblem(rel, error)], manifest: null };
  const errors = manifestErrors(schema, manifest, skill);
  if (errors.length > 0) return { problems: [...problems, ...errors.map((text) => manifestProblem(rel, text))], manifest: null };
  const text = skillText(folder);
  return { problems: [...problems, ...articleProblems(rel, manifest, text, knowledge), ...decisionProblems(rel, manifest, text)], manifest };
}

function versionProblems(root, skills, manifests, sources) {
  if (skills.length === 0 || !fs.existsSync(path.join(root, ".claude-plugin", "plugin.json"))) return [];
  const version = toolkitVersion(root);
  if (!version) return [];
  return [...manifests]
    .filter(([, manifest]) => manifest.version !== version)
    .map(([name, manifest]) => manifestProblem(posix(sources.get(name), MANIFEST_FILE), `version ${manifest.version} is not the Toolkit version ${version}`));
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

// One hash per skill folder: the SHA-256 of the lines "<path>\0<hex SHA-256 of the file>\n", one per file, joined
// with nothing between them; <path> is relative to the folder with / separators, and the lines are in code-unit order.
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
  if (!fs.existsSync(file)) throw new Error(`no .claude-plugin/plugin.json under ${root}: the set takes its version from it`);
  return JSON.parse(fs.readFileSync(file, "utf8")).version;
}

function copyIndexed(root, out, skill, manifest) {
  const hash = copySkill(path.join(root, ...skill.source.split("/")), path.join(out, "skills", skill.name));
  return { ...Object.fromEntries(INDEX_FIELDS.map((field) => [field, manifest[field]])), path: posix("skills", skill.name), sha256: hash };
}

export function build(root, out, manifests, knowledge) {
  if (fs.existsSync(out) && fs.readdirSync(out).length > 0) throw new Error(`${out} is not empty`);
  const sources = portableSkills(root);
  if (sources.length === 0) throw new Error(`no portable skill under ${root}`);
  const version = toolkitVersion(root);
  let skills;
  try {
    skills = sources.map((skill) => copyIndexed(root, out, skill, manifests.get(skill.name)));
  } catch (error) {
    // out was empty: a failed build leaves it empty again, so the next run is not refused.
    fs.rmSync(path.join(out, "skills"), { recursive: true, force: true });
    throw error;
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
  if (!fs.existsSync(out)) return [builtProblem(".", "the built set does not exist")];
  const problems = fs.readdirSync(out)
    .filter((entry) => entry !== INDEX_FILE && entry !== "skills")
    .map((entry) => builtProblem(entry, "not part of a portable skill set"));
  const { index, error } = readIndex(out);
  if (error) problems.push(builtProblem(INDEX_FILE, error));
  const skillsDir = path.join(out, "skills");
  const children = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir, { withFileTypes: true }) : [];
  for (const child of children.filter((e) => !e.isDirectory())) problems.push(builtProblem(posix("skills", child.name), "not a skill folder"));
  const folders = children.filter((e) => e.isDirectory()).map((e) => e.name).sort(byText);
  if (folders.length === 0) problems.push(builtProblem("skills", "no skill folder"));
  const entries = indexEntries(index, folders, problems);
  problems.push(...knowledgeProblems(index, knowledge));
  for (const name of folders) {
    problems.push(...builtSkillProblems(path.join(skillsDir, name), name, { schema, knowledge, index, entry: entries.get(name) }));
  }
  return problems;
}

// A set built with --knowledge names its bundle; checked with another bundle, it was not validated against this one.
function knowledgeProblems(index, knowledge) {
  const claimed = index?.knowledge;
  if (!knowledge || !claimed) return [];
  return ["libraryId", "libraryVersion"]
    .filter((field) => claimed[field] !== knowledge[field])
    .map((field) => builtProblem(INDEX_FILE, `knowledge.${field} ${JSON.stringify(claimed[field])} is not the bundle's ${JSON.stringify(knowledge[field])}`));
}

function builtProblem(where, text) {
  return { rule: "built", path: where, text };
}

function readIndex(out) {
  try {
    const index = JSON.parse(fs.readFileSync(path.join(out, INDEX_FILE), "utf8"));
    if (index === null || typeof index !== "object" || Array.isArray(index)) {
      return { index: null, error: "index.json is not a JSON object" };
    }
    return { index };
  } catch {
    return { index: null, error: "no readable index.json" };
  }
}

// The index's entries by name; problems of the index as a whole go into problems.
function indexEntries(index, folders, problems) {
  const indexed = Array.isArray(index?.skills) ? index.skills : [];
  const entries = new Map(indexed.map((entry) => [entry?.name, entry]));
  if (entries.size !== indexed.length) problems.push(builtProblem(INDEX_FILE, "lists a skill more than once"));
  if (!index) return entries;
  if (index.format !== INDEX_FORMAT) problems.push(builtProblem(INDEX_FILE, `format is not ${INDEX_FORMAT}`));
  const listed = [...entries.keys()].sort(byText);
  if (JSON.stringify(listed) !== JSON.stringify(folders)) {
    problems.push(builtProblem(INDEX_FILE, `lists ${listed.join(", ")}; the set holds ${folders.join(", ")}`));
  }
  return entries;
}

function builtSkillFileProblems(folder, name, where) {
  const skillFile = path.join(folder, SKILL_FILE);
  if (!fs.existsSync(skillFile) || !fs.lstatSync(skillFile).isFile()) return [builtProblem(where, "no SKILL.md")];
  if (frontmatterName(fs.readFileSync(skillFile, "utf8")) !== name) return [builtProblem(posix(where, SKILL_FILE), `the frontmatter name is not ${name}`)];
  return [];
}

function builtManifestProblems(folder, name, manifest, schema, knowledge) {
  const rel = posix("skills", name, MANIFEST_FILE);
  const problems = validate(schema, manifest).map((text) => builtProblem(rel, text));
  if (manifest?.name !== name) problems.push(builtProblem(rel, `name is not ${name}`));
  if (!PORTABLE_KINDS.has(manifest?.kind)) problems.push(builtProblem(rel, `kind ${JSON.stringify(manifest?.kind)} is not portable`));
  if (Array.isArray(manifest?.articles)) {
    problems.push(...articleProblems(rel, manifest, skillText(folder), knowledge).map((problem) => builtProblem(problem.path, problem.text)));
  }
  problems.push(...decisionProblems(rel, manifest, skillText(folder)).map((problem) => builtProblem(problem.path, problem.text)));
  return problems;
}

function entryProblems(folder, name, manifest, index, entry) {
  const where = posix("skills", name);
  const problems = INDEX_FIELDS
    .filter((field) => JSON.stringify(entry[field]) !== JSON.stringify(manifest?.[field]))
    .map((field) => builtProblem(INDEX_FILE, `${name}.${field} differs from its skill.json`));
  if (index.version !== manifest?.version) problems.push(builtProblem(INDEX_FILE, `${name} is not at the set version ${index.version}`));
  if (entry.path !== where) problems.push(builtProblem(INDEX_FILE, `${name}.path is not ${where}`));
  if (entry.sha256 !== folderHash(folder)) problems.push(builtProblem(INDEX_FILE, `${name}.sha256 is not the hash of ${where}`));
  return problems;
}

function builtSkillProblems(folder, name, { schema, knowledge, index, entry }) {
  const where = posix("skills", name);
  const problems = builtSkillFileProblems(folder, name, where);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(folder, MANIFEST_FILE), "utf8"));
  } catch {
    return [...problems, builtProblem(where, "no readable skill.json")];
  }
  problems.push(...builtManifestProblems(folder, name, manifest, schema, knowledge));
  if (entry) problems.push(...entryProblems(folder, name, manifest, index, entry));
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

function knowledgeNote(knowledge) {
  return knowledge ? `, clio-knowledge ${knowledge.libraryVersion}` : "";
}

function runCheckBuilt(args, schema, knowledge) {
  const problems = checkBuilt(path.resolve(args["check-built"]), schema, knowledge);
  report(args, problems);
  if (problems.length > 0) return 1;
  if (!args.json) console.log(`portable skill set: OK${knowledgeNote(knowledge)}`);
  return 0;
}

function main(argv) {
  const args = parseArgs(argv);
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8"));
  assertSupported(schema);
  const knowledge = args.knowledge ? knowledgeIds(args.knowledge) : null;
  if (args["check-built"]) return runCheckBuilt(args, schema, knowledge);
  const { problems, manifests } = checkManifests(args.root, schema, knowledge);
  report(args, problems, { knowledge: knowledge?.libraryVersion ?? null });
  if (problems.length > 0) return 1;
  if (args.check) {
    if (!args.json) console.log(`skill manifests: OK (${manifests.size} portable skill(s)${knowledgeNote(knowledge)})`);
    return 0;
  }
  const index = build(args.root, args.out, manifests, knowledge);
  console.log(`${args.out} (${index.skills.length} skill(s), version ${index.version})`);
  return 0;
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
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exitCode = 1;
  }
}
