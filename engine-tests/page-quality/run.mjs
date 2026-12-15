// Checks of the shared page-quality engine: the modules that lint a Freedom UI page (`quality`, `nearcopy`,
// `runtime-rules`, `clio-lint`) and the readers they stand on (`ast`, `bundle`) form one closed set that a
// consumer other than the Classic→Freedom migration can import. The set is reached through the paths below, the
// way a second skill reaches it. Zero dependencies (node built-ins only).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker } from "../classic-to-freedom/_testkit.mjs";

const ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "skills", "classic-to-freedom-migration", "engine");
const { check, counts } = checker();
const load = (file) => import(pathToFileURL(path.join(ENGINE, file)).href);

const { getAcornParse } = await load("ast.mjs");
const parse = getAcornParse();

// Every module specifier a file imports or re-exports, read from its syntax tree.
const specifiersOf = (file) => {
  if (!fs.existsSync(path.join(ENGINE, file))) return [];
  const ast = parse(fs.readFileSync(path.join(ENGINE, file), "utf8"), { ecmaVersion: "latest", sourceType: "module" });
  return ast.body
    .filter((s) => s.type === "ImportDeclaration" || ((s.type === "ExportNamedDeclaration" || s.type === "ExportAllDeclaration") && s.source))
    .map((s) => s.source.value);
};
const closureOf = (roots) => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of specifiersOf(file)) if (spec.startsWith("./")) visit(spec.slice(2));
  };
  roots.forEach(visit);
  return [...seen].sort();
};

const SHARED_ROOTS = ["quality.mjs", "nearcopy.mjs", "runtime-rules.mjs", "clio-lint.mjs", "bundle.mjs"];
const SHARED_SET = ["ast.mjs", "bundle.mjs", "clio-lint.mjs", "diagnostics.mjs", "nearcopy.mjs", "quality.mjs", "runtime-rules.mjs", "verify-vendor.mjs"];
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
  "nearcopy.mjs": ["nearCopies", "literalConstantsOf", "reimplementedExports", "bindingNames"],
  "runtime-rules.mjs": ["SDK_SURFACE_RULE", "undocumentedSdkFindings"],
  "quality.mjs": ["QUALITY_RULES", "lintPageQuality", "lintModuleQuality", "lintRunQuality"],
};
for (const [file, names] of Object.entries(SURFACE)) {
  let mod = null;
  try { mod = await load(file); } catch { mod = null; }
  for (const name of names) check(`${file} exports ${name}`, () => mod != null && name in mod);
}

console.log(`\n=================\nPAGE-QUALITY GOLDEN: ${counts.pass} passed, ${counts.fail} failed`);
process.exit(counts.fail ? 1 : 0);
