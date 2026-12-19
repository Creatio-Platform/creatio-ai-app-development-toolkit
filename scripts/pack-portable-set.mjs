#!/usr/bin/env node
// Packs a portable skill set built by scripts/build-release.mjs into the release archive, a zip whose bytes depend
// only on the set's files, so the same commit always gives the same archive and the same SHA-512. The set's
// index.json and skills/ sit at the root of the archive.
//
// What makes the bytes repeatable: files only (no folder entries), in code-unit order of their paths; every entry
// stored, not deflated, because deflate output differs between zlib builds; one fixed time (1980-01-01 00:00, the
// earliest a zip can hold); Unix mode 0644, or 0755 for an executable file; no extra field and no comment. A link, a
// name outside printable ASCII or one NTFS cannot hold, two names that differ only in letter case, and anything
// needing ZIP64 are refused: the Accelerator's reader refuses them too, and a bad file should fail the release, not
// the host.
//
// Usage: node scripts/pack-portable-set.mjs <set-dir> <archive.zip>
// The archive must not exist yet. The release workflow publishes it with its SHA-512.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const INDEX_FILE = "index.json";
const LOCAL_HEADER = 0x04034b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const MADE_BY_UNIX = (3 << 8) | 30;
const NEEDS_VERSION = 10;
const STORED = 0;
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;
const TYPE_FILE = 0o100000;
const MAX_ENTRIES = 0xffff;
const MAX_OFFSET = 0xffffffff;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/u;
const NTFS_ILLEGAL = /[<>:"|?*\\]/u;
const DOS_DEVICES = new Set(["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$",
  ...[..."123456789"].flatMap((digit) => [`COM${digit}`, `LPT${digit}`])]);

// Code unit order, as build-release.mjs sorts paths for the folder hashes.
function byText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// Relative POSIX paths of every file under dir; a link or any entry that is neither a file nor a folder is refused.
function filesUnder(dir, prefix = "") {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw new Error(`symbolic link in the set: ${rel}`);
    if (entry.isDirectory()) found.push(...filesUnder(path.join(dir, entry.name), rel));
    else if (entry.isFile()) found.push(rel);
    else throw new Error(`not a file or a folder: ${rel}`);
  }
  return found;
}

// Windows opens a device of that name in any folder, reading the part as Win32 trims it: trailing spaces and dots,
// then the stem before the first dot (`CON .txt`, `nul.md`). String steps, not a pattern, so no name backtracks.
function isDevice(part) {
  let end = part.length;
  while (end > 0 && (part[end - 1] === " " || part[end - 1] === ".")) end -= 1;
  const trimmed = part.slice(0, end);
  const dot = trimmed.indexOf(".");
  return DOS_DEVICES.has((dot === -1 ? trimmed : trimmed.slice(0, dot)).trimEnd().toUpperCase());
}

// Why a relative path is not a name the Accelerator unpacks, or undefined when it is one.
function nameProblem(rel) {
  if (!PRINTABLE_ASCII.test(rel)) return "a name outside printable ASCII";
  const part = rel.split("/").find((p) => NTFS_ILLEGAL.test(p) || p.endsWith(".") || p.endsWith(" ") || isDevice(p));
  return part === undefined ? undefined : `${JSON.stringify(part)} is not a name NTFS holds`;
}

function localHeader(name, data, crc) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(LOCAL_HEADER, 0);
  header.writeUInt16LE(NEEDS_VERSION, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(STORED, 8);
  header.writeUInt16LE(DOS_TIME, 10);
  header.writeUInt16LE(DOS_DATE, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(data.length, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, name]);
}

function directoryEntry(entry) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(DIRECTORY_ENTRY, 0);
  header.writeUInt16LE(MADE_BY_UNIX, 4);
  header.writeUInt16LE(NEEDS_VERSION, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(STORED, 10);
  header.writeUInt16LE(DOS_TIME, 12);
  header.writeUInt16LE(DOS_DATE, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.size, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(entry.name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(((TYPE_FILE | entry.mode) << 16) >>> 0, 38);
  header.writeUInt32LE(entry.offset, 42);
  return Buffer.concat([header, entry.name]);
}

function endOfDirectory(count, size, offset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(END_OF_DIRECTORY, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

// Windows reports no executable bit, so a set packed there is all 0644; the release packs on Linux.
function modeOf(file) {
  return (fs.statSync(file).mode & 0o111) === 0 ? 0o644 : 0o755;
}

// The archive's bytes for the set in dir.
export function packSet(dir) {
  if (!fs.existsSync(path.join(dir, INDEX_FILE))) throw new Error(`${dir} has no ${INDEX_FILE}: not a built portable skill set`);
  const names = filesUnder(dir).sort(byText);
  if (names.length >= MAX_ENTRIES) throw new Error(`${names.length} files need ZIP64, which the archive does not use`);
  const parts = [];
  const entries = [];
  const byFolded = new Map();
  let offset = 0;
  for (const rel of names) {
    const problem = nameProblem(rel);
    if (problem) throw new Error(`${problem}: ${JSON.stringify(rel)}`);
    const other = byFolded.get(rel.toLowerCase());
    if (other !== undefined) throw new Error(`${JSON.stringify(rel)} differs from ${JSON.stringify(other)} only in letter case`);
    byFolded.set(rel.toLowerCase(), rel);
    const file = path.join(dir, ...rel.split("/"));
    const data = fs.readFileSync(file);
    const name = Buffer.from(rel, "ascii");
    const entry = { name, size: data.length, crc: crc32(data), mode: modeOf(file), offset };
    const header = localHeader(name, data, entry.crc);
    parts.push(header, data);
    entries.push(entry);
    offset += header.length + data.length;
    if (offset >= MAX_OFFSET) throw new Error("the set needs ZIP64, which the archive does not use");
  }
  const directory = Buffer.concat(entries.map(directoryEntry));
  if (offset + directory.length >= MAX_OFFSET) throw new Error("the set needs ZIP64, which the archive does not use");
  return Buffer.concat([...parts, directory, endOfDirectory(entries.length, directory.length, offset)]);
}

function main(argv) {
  if (argv.length !== 2) throw new Error("usage: node scripts/pack-portable-set.mjs <set-dir> <archive.zip>");
  const [dir, archive] = argv.map((arg) => path.resolve(arg));
  const relative = path.relative(dir, archive);
  if (!relative.startsWith("..") && !path.isAbsolute(relative)) throw new Error(`${archive} is inside the set it packs`);
  const bytes = packSet(dir);
  fs.writeFileSync(archive, bytes, { flag: "wx" });
  console.log(`${archive} (${bytes.length} bytes)`);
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
