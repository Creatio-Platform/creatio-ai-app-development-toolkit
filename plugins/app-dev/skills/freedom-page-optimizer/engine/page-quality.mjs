#!/usr/bin/env node
// `page-quality`: analyse an existing Freedom UI page and write `findings.json` and `findings.md` into a run folder.
//
//   node page-quality.mjs --input <.clio-pages/Schema | body.js> [--modules <dir>] [--layers <hierarchy.json>]
//                         [--out <run folder>] [--include-agent-codes] [--no-clio] [--propose]
//   node page-quality.mjs --scope <folder of page folders> [--out <folder>] ...
//
// Exit codes: 0 no finding of severity medium or higher, 2 findings, 1 the input could not be read.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyse, analyseAll } from "./analyse.mjs";
import { CONTRACT_VERSION, EXIT, validateDocument } from "./contracts.mjs";
import { pageInput, readModuleDir, readPageFolder } from "./inputs.mjs";
import { buildProposals, refreshProposals, saveProposals } from "./proposals.mjs";
import { renderFindings } from "./report.mjs";
import { RUN_ROOT, checkSchemaName, checkTimestamp, joinInside, pathsOf, readJson, writeJson } from "./runfolder.mjs";
import { isPageBody } from "./sections.mjs";

const USAGE = "usage: page-quality.mjs (--input <page folder|body.js> | --scope <folder>) [--modules <dir>] [--layers <file>] [--out <dir>] [--include-agent-codes] [--no-clio] [--propose]";
const FLAGS = new Set(["--include-agent-codes", "--no-clio", "--propose"]);
const VALUED = new Set(["--input", "--scope", "--modules", "--layers", "--out", "--timestamp", "--environment"]);

export function parseArgs(argv) {
  const out = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (FLAGS.has(a)) out.flags.add(a);
    else if (VALUED.has(a)) {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      i += 1;
      out[a.slice(2)] = argv[i];
    } else throw new Error(`unknown argument ${a}`);
  }
  if (Boolean(out.input) === Boolean(out.scope)) throw new Error("give exactly one of --input and --scope");
  return out;
}

// `20260101T120000Z`: the current time to the second, or the `--timestamp` given, which must have the same shape.
const stamp = (override) => checkTimestamp(override || `${new Date().toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`);

// The run folder: `original/` is a copy of the input files, so later steps never read the live `.clio-pages/` again.
export function writeRunFolder(out, folder, doc, analysis = null) {
  fs.mkdirSync(path.join(out, "original"), { recursive: true });
  for (const name of ["body.js", "bundle.json", "meta.json"]) {
    const from = path.join(folder.dir, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(out, "original", name));
  }
  writeJson(pathsOf(out).findings, doc);
  fs.writeFileSync(pathsOf(out).findingsMd, renderFindings(doc));
  if (analysis) writeProposals(out, analysis);
}

// `proposals.json` and `proposals.md`, with the status a previous run of the same folder recorded kept where the proposal is the same.
export function writeProposals(out, analysis) {
  const doc = refreshProposals(readJson(pathsOf(out).proposals, null), buildProposals(analysis));
  saveProposals(out, doc, analysis.doc.findings);
}

function runOptions(args) {
  return { includeAgentCodes: args.flags.has("--include-agent-codes"), clio: !args.flags.has("--no-clio") };
}

function runInput(args) {
  const modules = args.modules ? readModuleDir(args.modules) : {};
  const { input, folder } = pageInput(args.input, { modules, layersFile: args.layers || null, environment: args.environment || null });
  const analysis = analyse(input, runOptions(args));
  const { doc } = analysis;
  const out = args.out || joinInside(RUN_ROOT, checkSchemaName(doc.page.schemaName), stamp(args.timestamp));
  writeRunFolder(out, folder, doc, args.flags.has("--propose") ? analysis : null);
  return { out, doc };
}

// The exit code of a scope: the worst exit of its pages.
function scopeExit(rows) {
  if (rows.some((r) => r.summary.exit === EXIT.unreadable)) return EXIT.unreadable;
  return rows.some((r) => r.summary.exit === EXIT.findings) ? EXIT.findings : EXIT.clean;
}

// A folder of a scope that holds a page: its body has a page's marker, or only its saved bundle is there.
const holdsPage = (folder) => (folder.body == null ? folder.bundle != null : isPageBody(folder.body));

// Every page folder under `--scope`, each analysed with the modules of the whole folder in reach.
function runScope(args) {
  const root = args.scope;
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(root, e.name)).sort();
  const modules = readModuleDir(root);
  const pages = dirs.map((dir) => readPageFolder(dir)).filter(holdsPage);
  const inputs = pages.map((f) => pageInput(f.dir, { modules, environment: args.environment || null }));
  const results = analyseAll(inputs.map((x) => x.input), { ...runOptions(args), wholeRun: true });
  const base = args.out || joinInside(RUN_ROOT, "scope", stamp(args.timestamp));
  // Every name is checked before the first page is written, so a refused name leaves no part of the scope behind.
  const outs = results.map((r) => joinInside(base, checkSchemaName(r.doc.page.schemaName)));
  const rows = results.map((r, i) => {
    const out = outs[i];
    writeRunFolder(out, inputs[i].folder, r.doc, args.flags.has("--propose") ? r : null);
    return { schemaName: r.doc.page.schemaName, out, summary: r.doc.summary };
  });
  writeJson(path.join(base, "scope.json"), { contract: CONTRACT_VERSION, kind: "scope", pages: rows });
  return { out: base, exit: scopeExit(rows), rows };
}

const CONSOLE_IO = Object.freeze({ log: console.log, error: console.error });

export function main(argv, io = CONSOLE_IO) {
  let args;
  try { args = parseArgs(argv); } catch (e) { io.error(`${e.message}\n${USAGE}`); return EXIT.unreadable; }
  try {
    if (args.scope) {
      const r = runScope(args);
      io.log(`scope: ${r.rows.length} page(s) analysed, results in ${r.out}`);
      return r.exit;
    }
    const { out, doc } = runInput(args);
    const check = validateDocument("findings", doc);
    if (!check.ok) throw new Error(`findings.json does not match the contract: ${check.errors.slice(0, 3).join("; ")}`);
    io.log(`${doc.page.schemaName}: ${doc.summary.high} high, ${doc.summary.medium} medium, ${doc.summary.low} low, ${doc.summary.info} info (${doc.mode}${doc.partial ? ", partial" : ""}); results in ${out}`);
    return doc.summary.exit;
  } catch (e) {
    io.error(`page-quality: ${e.message}`);
    return EXIT.unreadable;
  }
}

// The entry point is compared by real path: a symlinked folder (the temporary folder of macOS) must still run the command.
const isEntryPoint = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isEntryPoint()) process.exitCode = main(process.argv.slice(2));
