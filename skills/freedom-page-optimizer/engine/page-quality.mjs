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
import { EXIT, validateDocument } from "./contracts.mjs";
import { pageInput, readModuleDir, readPageFolder } from "./inputs.mjs";
import { buildProposals, refreshProposals, renderProposals } from "./proposals.mjs";
import { renderFindings } from "./report.mjs";
import { splitBody } from "./sections.mjs";

const USAGE = "usage: page-quality.mjs (--input <page folder|body.js> | --scope <folder>) [--modules <dir>] [--layers <file>] [--out <dir>] [--include-agent-codes] [--no-clio] [--propose]";
const FLAGS = new Set(["--include-agent-codes", "--no-clio", "--propose"]);
const VALUED = new Set(["--input", "--scope", "--modules", "--layers", "--out", "--timestamp", "--environment"]);

export function parseArgs(argv) {
  const out = { flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (FLAGS.has(a)) out.flags.add(a);
    else if (VALUED.has(a)) { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); out[a.slice(2)] = argv[++i]; }
    else throw new Error(`unknown argument ${a}`);
  }
  if (!out.input === !out.scope) throw new Error("give exactly one of --input and --scope");
  return out;
}

const stamp = (override) => (override || new Date().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "Z"));

// The run folder: `original/` is a copy of the input files, so later steps never read the live `.clio-pages/` again.
export function writeRunFolder(out, folder, doc, analysis = null) {
  fs.mkdirSync(path.join(out, "original"), { recursive: true });
  for (const name of ["body.js", "bundle.json", "meta.json"]) {
    const from = path.join(folder.dir, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(out, "original", name));
  }
  fs.writeFileSync(path.join(out, "findings.json"), `${JSON.stringify(doc, null, 2)}\n`);
  fs.writeFileSync(path.join(out, "findings.md"), renderFindings(doc));
  if (analysis) writeProposals(out, analysis);
}

// `proposals.json` and `proposals.md`, with the status a previous run of the same folder recorded kept where the proposal is the same.
export function writeProposals(out, analysis) {
  const file = path.join(out, "proposals.json");
  const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  const doc = refreshProposals(previous, buildProposals(analysis));
  const check = validateDocument("proposals", doc);
  if (!check.ok) throw new Error(`proposals.json does not match the contract: ${check.errors.slice(0, 3).join("; ")}`);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
  fs.writeFileSync(path.join(out, "proposals.md"), renderProposals(doc, analysis.doc.findings));
}

function runOptions(args) {
  return { includeAgentCodes: args.flags.has("--include-agent-codes"), clio: !args.flags.has("--no-clio") };
}

function runInput(args) {
  const modules = args.modules ? readModuleDir(args.modules) : {};
  const { input, folder } = pageInput(args.input, { modules, layersFile: args.layers || null, environment: args.environment || null });
  const analysis = analyse(input, runOptions(args));
  const { doc } = analysis;
  const out = args.out || path.join(".freedom-page-optimizer", doc.page.schemaName, stamp(args.timestamp));
  writeRunFolder(out, folder, doc, args.flags.has("--propose") ? analysis : null);
  return { out, doc };
}

// Every page folder under `--scope`, each analysed with the modules of the whole folder in reach.
function runScope(args) {
  const root = args.scope;
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(root, e.name)).sort();
  const modules = readModuleDir(root);
  const pages = dirs.map((dir) => readPageFolder(dir)).filter((f) => f.body != null && splitBody(f.body).sections.handlers);
  const inputs = pages.map((f) => pageInput(f.dir, { modules, environment: args.environment || null }));
  const results = analyseAll(inputs.map((x) => x.input), { ...runOptions(args), wholeRun: true });
  const base = args.out || path.join(".freedom-page-optimizer", "scope", stamp(args.timestamp));
  const rows = results.map((r, i) => {
    const out = path.join(base, r.doc.page.schemaName);
    writeRunFolder(out, inputs[i].folder, r.doc, args.flags.has("--propose") ? r : null);
    return { schemaName: r.doc.page.schemaName, out, summary: r.doc.summary };
  });
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "scope.json"), `${JSON.stringify({ contract: 1, kind: "scope", pages: rows }, null, 2)}\n`);
  const exit = rows.some((r) => r.summary.exit === EXIT.unreadable) ? EXIT.unreadable : (rows.some((r) => r.summary.exit === EXIT.findings) ? EXIT.findings : EXIT.clean);
  return { out: base, exit, rows };
}

export function main(argv, io = { log: console.log, error: console.error }) {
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
