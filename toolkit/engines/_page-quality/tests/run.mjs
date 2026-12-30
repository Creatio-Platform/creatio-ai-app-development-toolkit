// Checks of the shared page-quality engine: the modules that lint a Freedom UI page (`quality`, `nearcopy`,
// `runtime-rules`, `clio-lint`) and the readers they stand on (`ast`, `bundle`) form one closed set that a
// consumer other than the Classic→Freedom migration can import. The set is reached through the paths below, the
// way a second skill reaches it. Zero dependencies (node built-ins only).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker } from "../../classic-to-freedom/tests/_testkit.mjs";

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "engine");
const { check, counts } = checker();
const load = (file) => import(pathToFileURL(path.join(ENGINE, file)).href);

const { getAcornParse } = await load("ast.mjs");
const parse = getAcornParse();

// Every module specifier a file imports or re-exports, read from its syntax tree: static declarations, `import("...")` anywhere
// in the file and `require("...")` calls. A specifier that is not a string literal is listed as `<dynamic>`.
const specifiersOf = (file) => {
  if (!fs.existsSync(path.join(ENGINE, file))) return [];
  const ast = parse(fs.readFileSync(path.join(ENGINE, file), "utf8"), { ecmaVersion: "latest", sourceType: "module" });
  const out = ast.body
    .filter((s) => s.type === "ImportDeclaration" || ((s.type === "ExportNamedDeclaration" || s.type === "ExportAllDeclaration") && s.source))
    .map((s) => s.source.value);
  const specifierOf = (arg) => (arg?.type === "Literal" && typeof arg.value === "string" ? arg.value : "<dynamic>");
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "ImportExpression") out.push(specifierOf(node.source));
    if (node.type === "CallExpression" && node.callee?.type === "Identifier" && node.callee.name === "require") out.push(specifierOf(node.arguments[0]));
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  };
  visit(ast);
  return out;
};
const closureOf = (roots) => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of specifiersOf(file)) if (spec.startsWith("./")) visit(spec.slice(2));
  };
  roots.forEach(visit);
  return [...seen].sort((a, b) => (a < b ? -1 : Number(a > b)));
};

const SHARED_ROOTS = ["quality.mjs", "nearcopy.mjs", "runtime-rules.mjs", "clio-lint.mjs", "bundle.mjs", "modulewalk.mjs"];
const SHARED_SET = ["ast.mjs", "bundle.mjs", "clio-lint.mjs", "modulewalk.mjs", "nearcopy.mjs", "processes.mjs", "quality.mjs", "runtime-rules.mjs", "sourcetext.mjs", "verify-vendor.mjs"];
const MIGRATION_ONLY = ["engine.mjs", "conventions.mjs", "mapper.mjs", "designspec.mjs", "codemap.mjs", "migrate.mjs"];

console.log("\n— the closure of the shared set");
const closure = closureOf(SHARED_ROOTS);
check("every shared module exists", () => SHARED_ROOTS.every((f) => fs.existsSync(path.join(ENGINE, f))), () => SHARED_ROOTS.filter((f) => !fs.existsSync(path.join(ENGINE, f))));
for (const file of MIGRATION_ONLY) {
  check(`the shared set does not reach ${file}`, () => !closure.includes(file), () => closure);
}
check("the shared set is exactly the modules listed for it", () => JSON.stringify(closure) === JSON.stringify(SHARED_SET), () => closure);
check("the shared modules import only their siblings and node built-ins",
  () => SHARED_SET.every((f) => specifiersOf(f).every((s) => s.startsWith("./") || s.startsWith("node:"))),
  () => SHARED_SET.map((f) => [f, specifiersOf(f).filter((s) => !s.startsWith("./") && !s.startsWith("node:"))]).filter(([, bad]) => bad.length));

console.log("\n— the surface a consumer imports");
const SURFACE = {
  "ast.mjs": ["getAcornParse", "parseDefineModule", "parseJsExpression", "walkAstBounded", "staticPropKey", "isFnNode", "isFunction", "childNodesOf", "lineOf", "endLineOf", "stringSlots"],
  "bundle.mjs": ["GUID_RE", "NAME_KINDS", "DEFAULT_REQUEST_PREFIX", "MODULE_SCHEMA_NAME", "normalizePrefix", "prefixesOf", "bundleDeps", "bundleArgs", "moduleAliases",
    "moduleShape", "handlerEntriesByRequest", "bundleCustomNames", "foreignNames", "memberKey", "importedModulesOf", "moduleSection"],
  "modulewalk.mjs": ["moduleCallsIn", "walkModuleCalls"],
  "sourcetext.mjs": ["reEsc", "codeOnly", "calledIn", "IDENT"],
  "nearcopy.mjs": ["nearCopies", "literalConstantsOf", "reimplementedExports", "bindingNames"],
  "runtime-rules.mjs": ["SDK_SURFACE_RULE", "undocumentedSdkFindings"],
  "quality.mjs": ["QUALITY_RULES", "lintPageQuality", "lintModuleQuality", "lintRunQuality"],
};
for (const [file, names] of Object.entries(SURFACE)) {
  let mod = null;
  try { mod = await load(file); } catch { mod = null; }
  for (const name of names) check(`${file} exports ${name}`, () => mod != null && name in mod);
}

console.log("\n— the lint options a second consumer sets");
{
  const { lintPageQuality, lintPage, lintModuleQuality, lintRunQuality, QUALITY_RULES } = await load("quality.mjs");
  const handlers = "[{ request: 'usr.Go', handler: async (request, next) => { // D8 AC-3 see card C04\n return next?.handle(request); } }]";
  const entry = { handlers };
  const moduleSrc = 'define("Mod", [], function () { // D8 AC-3\n return { go: function () { return 1; } }; });';
  const codes = (page) => page.findings.filter((f) => f.rule === QUALITY_RULES.planCodeInComment).length;

  check("plan codes in page comments are reported by default", () => codes(lintPageQuality(entry)) === 1);
  check("planCodes:false drops the plan-code check on a page", () => codes(lintPageQuality(entry, { planCodes: false })) === 0);
  check("planCodes:false keeps the page's other findings", () => {
    const withResource = { ...entry, resources: { strings: { Unused: "text" } } };
    return lintPageQuality(withResource, { planCodes: false }).findings.some((f) => f.rule === QUALITY_RULES.unusedResourceString);
  });
  check("plan codes in module comments are reported by default", () => codes(lintModuleQuality("Mod", moduleSrc)) === 1);
  check("planCodes:false drops the plan-code check on a module", () => codes(lintModuleQuality("Mod", moduleSrc, { planCodes: false })) === 0);

  const runCodes = (options) => {
    const run = lintRunQuality({ P: { ...entry, deps: '["Mod"]' } }, { Mod: moduleSrc }, new Set(), true, new Set(), options);
    return codes(run.get("P"));
  };
  check("a run reports the plan codes of its pages and modules by default", () => runCodes(undefined) === 2, () => runCodes(undefined));
  check("planCodes:false reaches every page and module of a run", () => runCodes({ planCodes: false }) === 0, () => runCodes({ planCodes: false }));

  check("lintPageQuality has no result for a page without code", () => lintPageQuality({ viewConfig: {} }) === null);
  check("lintPage gives a page without code an empty result", () => {
    const page = lintPage({ viewConfig: {} });
    return page?.findings.length === 0 && page.unreadable.length === 0;
  });
  check("lintPage reports an unused resource string of a page without code", () => {
    const page = lintPage({ viewConfig: {}, resources: { strings: { Unused: "text" } } });
    return page.findings.some((f) => f.rule === QUALITY_RULES.unusedResourceString);
  }, () => lintPage({ viewConfig: {}, resources: { strings: { Unused: "text" } } }));
  check("lintPage lints a page with code the way lintPageQuality does", () => JSON.stringify(lintPage(entry).findings) === JSON.stringify(lintPageQuality(entry).findings));
  check("lintPage has no result for a value that is not an entry", () => lintPage(null) === null && lintPage("x") === null);
}

console.log("\n— the module walk");
{
  const { moduleCallsIn, walkModuleCalls } = await load("modulewalk.mjs");
  const modules = new Map([
    ["UsrA", 'define("UsrA", ["UsrB"], function (B) { function go() { return B.deep(); } return { go: go }; });'],
    ["UsrB", 'define("UsrB", [], function () { return { deep: function () { return 1; }, other: function () { return 2; } }; });'],
  ]);
  const ctx = { modules, aliases: new Map([["UsrA", "A"]]) };
  const starts = moduleCallsIn("A.go();", ctx.aliases);
  check("moduleCallsIn names the module function a page calls through its alias", () => JSON.stringify(starts) === JSON.stringify([{ module: "UsrA", fn: "go", via: "A" }]), () => starts);
  const hit = walkModuleCalls(ctx, starts, (m, fn) => m === "UsrB" && fn === "deep");
  check("walkModuleCalls follows a module's call into the module it imports", () => hit.hit === true && hit.path.map((c) => `${c.module}.${c.fn}`).join(">") === "UsrA.go>UsrB.deep", () => hit);
  const miss = walkModuleCalls(ctx, starts, (m, fn) => m === "UsrB" && fn === "other");
  check("walkModuleCalls does not reach a function nothing calls", () => miss.hit === false && miss.missing.length === 0, () => miss);
  const unfiled = walkModuleCalls({ modules: new Map(), aliases: ctx.aliases }, starts, () => false);
  check("walkModuleCalls names a module whose source is not filed", () => unfiled.hit === false && unfiled.missing.join() === "UsrA", () => unfiled);
}

console.log("\n— how a command-line tool is started");
{
  const { launchOf, runTool } = await load("processes.mjs");
  const env = { SystemRoot: String.raw`C:\Windows` };
  const words = ["lint-page", "--entity", 'a "b" & c'];
  const direct = (exe, platform) => JSON.stringify(launchOf(exe, words, env, platform)) === JSON.stringify({ file: exe, args: words, options: {} });
  check("an .exe on Windows is started directly, with its arguments untouched", () => direct(String.raw`C:\Tools\clio.exe`, "win32"));
  check("a tool on macOS or Linux is started directly, whatever its extension", () => direct("/usr/local/bin/clio", "darwin") && direct("/opt/tools/clio.cmd", "linux"));

  const lineOf = (exe, args) => launchOf(exe, args, env, "win32").args.at(-1);
  const CLIO_CMD = String.raw`C:\Tools\clio.cmd`;
  const viaCmd = launchOf(CLIO_CMD, ["info"], env, "win32");
  check("a .cmd on Windows is started through the cmd.exe of the Windows folder, its command line passed as written",
    () => viaCmd.file === String.raw`C:\Windows\System32\cmd.exe` && viaCmd.options.windowsVerbatimArguments === true
      && viaCmd.args.slice(0, -1).join(" ") === "/d /e:on /v:off /s /c" && viaCmd.args.at(-1) === String.raw`""C:\Tools\clio.cmd" "info""`, () => viaCmd);
  check("a .bat, and an extension in capitals, are batch files too",
    () => [String.raw`C:\Tools\clio.bat`, String.raw`C:\Tools\CLIO.CMD`].every((exe) => launchOf(exe, [], env, "win32").args.at(-1) === `""${exe}""`));
  check("cmd.exe is named by its full path when the environment names no Windows folder",
    () => launchOf(CLIO_CMD, [], {}, "win32").file === String.raw`C:\Windows\System32\cmd.exe`);
  const quoted = {
    "a space and the characters cmd.exe reads as operators": [String.raw`C:\R & D (1)\a|b<c>d^e`, String.raw`"C:\R & D (1)\a|b<c>d^e"`],
    "a quote is doubled": ['a "b" c', '"a ""b"" c"'],
    "backslashes are doubled before a quote and at the end only": [String.raw`a\b\"c\\`, String.raw`"a\b\\""c\\\\"`],
    "a percent sign names no variable": ["%PATH% 100%", '"%%cd:~,%PATH%%cd:~,% 100%%cd:~,%"'],
    "an empty argument stays an argument": ["", '""'],
  };
  for (const [name, [arg, expected]] of Object.entries(quoted)) {
    check(`an argument for a batch file is quoted: ${name}`, () => lineOf(CLIO_CMD, [arg]) === `""${CLIO_CMD}" ${expected}"`, () => lineOf(CLIO_CMD, [arg]));
  }
  const refuses = (arg) => { try { launchOf(CLIO_CMD, [arg], env, "win32"); return false; } catch (e) { return /line break/.test(e.message); } };
  check("an argument with a line break or a NUL is refused for a batch file: cmd.exe would end the command there",
    () => ["a\nwhoami", "a\r\nwhoami", "a\0b"].every(refuses));

  // Every process an engine starts goes through `runTool`, so a batch file works for each of them.
  const engines = path.join(ENGINE, "..", "..");
  const starters = fs.readdirSync(engines).map((name) => path.join(engines, name, "engine")).filter((dir) => fs.existsSync(dir))
    .flatMap((dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".mjs")).map((f) => path.join(dir, f)))
    .filter((file) => /["'](?:node:)?child_process["']/.test(fs.readFileSync(file, "utf8")));
  check("processes.mjs is the only engine module that starts a process", () => starters.map((f) => path.basename(f)).join() === "processes.mjs", () => starters);

  // The real cmd.exe: a batch file that hands its arguments on to a program, which answers with what it was given.
  if (process.platform === "win32") {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "run-tool-"));
    try {
      const dir = path.join(base, "R & D 100% ^!(1)");
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, "echo.mjs"), "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
      const tool = path.join(dir, "tool.cmd");
      fs.writeFileSync(tool, `@echo off\r\nsetlocal EnableExtensions DisableDelayedExpansion\r\n"${process.execPath}" "%~dp0echo.mjs" %*\r\n`);
      const given = ["lint-page", "", "two words", "a&whoami", "a|b", "<in >out", "^caret^", "(x)", "!PATH!", "%PATH%", "%", "100%", "%%", "%cd%",
        'say "hi"', '"', '"&whoami&"', '" & whoami & "', '%PATH%"&whoami', String.raw`C:\dir with space\ `.trim(), String.raw`\\server\share\"x"\\`, "a=b,c;d", "Привіт, світе", "--flag=%TEMP%"];
      const r = runTool(tool, given, { encoding: "utf8" });
      check("a batch file and the program it starts get every argument as it was given",
        () => r.status === 0 && r.stdout === JSON.stringify(given), () => ({ status: r.status, error: r.error?.message, out: r.stdout, err: r.stderr }));
      // cmd.exe takes 8191 characters. A longer line must fail, never run with a part of the arguments.
      const long = runTool(tool, Array.from({ length: 200 }, () => "x".repeat(60)), { encoding: "utf8" });
      check("a command line longer than cmd.exe takes fails and starts nothing", () => !long.error && long.status !== 0 && long.stdout === "",
        () => ({ status: long.status, error: long.error?.message, out: long.stdout?.slice(0, 200), err: long.stderr }));
      const refused = runTool(tool, ["a\nwhoami"], { encoding: "utf8" });
      check("an argument that cannot be passed on starts nothing and is answered as an error", () => /line break/.test(refused.error?.message) && refused.stdout === "", () => refused);
    } finally {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  } else {
    console.log("  – skipped off Windows: a batch file run by the real cmd.exe");
  }
}

console.log(`\n=================\nPAGE-QUALITY GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
