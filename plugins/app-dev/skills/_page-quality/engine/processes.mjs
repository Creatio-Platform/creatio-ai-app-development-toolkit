// Helpers for the command-line tools the engines start: where a tool is on PATH and the first line of what it reported.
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

// The first non-empty line of a tool's output, without its `[LEVEL] - ` prefix.
export const firstErrorLine = (text) => (text || "").split(/\r?\n/).map((l) => l.replace(/^\s*\[\w+\]\s*-\s*/, "").trim()).find(Boolean) || "no output";
