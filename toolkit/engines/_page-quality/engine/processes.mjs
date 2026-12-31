// Helpers for the command-line tools the engines start: where a tool is on PATH, how it is started, and the first line
// of what it reported.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

// A tool is spawned by the absolute path found on PATH, never by bare name (Sonar S4036): this is the same lookup the
// shell does, so it finds the clio the plugin starts as its MCP server.
export function findOnPath(name, env = process.env, platform = process.platform) {
  const exts = platform === "win32" ? (env.PATHEXT || ".EXE;.CMD").split(";").filter(Boolean) : [""];
  for (const dir of (env.PATH || env.Path || "").split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext.toLowerCase());
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
  }
  return null;
}

// How a tool `findOnPath` returned is started, as `{ file, args, options }` for `spawnSync`. A Windows batch file (a
// `clio.cmd` a host puts first on PATH) is no program: only cmd.exe runs one, and Node refuses to spawn it by itself.
// Everything else is started directly.
export function launchOf(exe, args, env = process.env, platform = process.platform) {
  if (platform !== "win32" || !/\.(?:cmd|bat)$/i.test(exe)) return { file: exe, args, options: {} };
  const line = [exe, ...args].map(quoteForBatch).join(" ");
  // `/d`: no AutoRun command of the machine runs first. `/e:on` and `/v:off`: `%name:~,%` works and `!name!` is plain
  // text, whatever the machine's defaults. `/s`: cmd.exe drops the outer pair of quotes and keeps the line as it is.
  return { file: cmdExeOf(env), args: ["/d", "/e:on", "/v:off", "/s", "/c", `"${line}"`], options: { windowsVerbatimArguments: true } };
}

const cmdExeOf = (env) => path.win32.join(env.SystemRoot || String.raw`C:\Windows`, "System32", "cmd.exe");

// One word of a cmd.exe command line. The word is read three times: by cmd.exe, by cmd.exe again where the batch file
// hands its arguments on (`%*`), and by the program it starts. Inside quotes cmd.exe takes `& | < > ^ ( )` as text; a
// quote is doubled, so both cmd.exe and the program read one quote and stay inside the word; backslashes before a quote
// are doubled for the program. `%` names a variable even inside quotes: `%cd:~,%`, always empty, parts it from the name.
// A line break would end the command, so a word that holds one is refused.
function quoteForBatch(word) {
  if (/[\r\n\0]/.test(word)) throw new Error("an argument with a line break cannot be passed to a batch file");
  let out = "";
  let backslashes = 0;
  for (const ch of word) {
    if (ch === '"') out += "\\".repeat(backslashes) + '"';
    if (ch === "%") out += "%%cd:~,";
    out += ch;
    backslashes = ch === "\\" ? backslashes + 1 : 0;
  }
  return `"${out}${"\\".repeat(backslashes)}"`;
}

// Runs a tool `findOnPath` returned and waits for it. The answer is `spawnSync`'s, also for arguments that cannot be
// passed on (`error`).
export function runTool(exe, args, options = {}) {
  let launch;
  try {
    launch = launchOf(exe, args);
  } catch (error) {
    return { error, status: null, stdout: "", stderr: "" };
  }
  return spawnSync(launch.file, launch.args, { ...options, ...launch.options });
}

// The first non-empty line of a tool's output, without its `[LEVEL] - ` prefix.
export const firstErrorLine = (text) => (text || "").split(/\r?\n/).map((l) => l.replace(/^\s*\[\w+\]\s*-\s*/, "").trim()).find(Boolean) || "no output";
