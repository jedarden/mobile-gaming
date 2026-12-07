#!/usr/bin/env node
// Portal bundle packager (plan §7.1/§14, bead mobgame-436d178b).
//
// Zips a portal build dir into release/<game>-<portal>-<version>+<sha7>.zip
// with a generated portal-manifest.json inside, plus a sidecar
// release/<name>.manifest.json. Prints the zip path.
//
// Usage:
//   node scripts/portal-package.js --game <g> --portal <p> [--json]
//   node scripts/portal-package.js --dir <d> --portal <p> [--game <g>]
//       [--out <dir>] [--json]
//
// --out redirects the zip + sidecar away from release/ (used by tests and
// release tooling). Version comes from portal/games.json (DN-10) when present,
// else 0.0.0. The zip is store-only (method 0) with a fixed DOS timestamp, so
// it is deterministic for identical inputs and can be inspected with plain
// zlib-level parsing — no archive dependency.
//
// Findings never print file contents — only rule, path and a short reason.

import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs';
import { basename, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  CHECKER_VERSION,
  gzipSize,
  readBinaryFile,
  resolveEntryGraph,
  resolveGitSha,
  resolveVersion,
  sha256,
  walkDir,
} from './portal-lib.js';

const USAGE = `usage: node scripts/portal-package.js (--game <g> --portal <p> | --dir <d> --portal <p>) [--game <g>] [--out <dir>] [--json]
  writes <out|release>/<game>-<portal>-<version>+<sha7>.zip (+ sidecar .manifest.json)`;

// --- store-only zip writer --------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Write a store-only zip (method 0, fixed 1980-01-01 DOS timestamp) from
// [{ name, data }] entries. Deterministic for identical inputs.
export function writeZip(zipPath, entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const u16 = (v) => Buffer.from([v & 0xff, (v >>> 8) & 0xff]);
  const u32 = (v) => Buffer.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const asciiName = /^[\x20-\x7e]*$/.test(name);
    const flags = asciiName ? 0 : 0x0800;
    const crc = crc32(data);
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(flags), u16(0),
      u16(0), u16(0), u32(crc), u32(data.length), u32(data.length),
      u16(nameBuf.length), u16(0), nameBuf,
    ]);
    chunks.push(local, data);
    central.push(Buffer.concat([
      u32(0x02014b50), u16(0x031e), u16(20), u16(flags), u16(0),
      u16(0), u16(0), u32(crc), u32(data.length), u32(data.length),
      u16(nameBuf.length), u16(0), u16(0), u16(0), u16(0),
      u32((0o100644 << 16) >>> 0), u32(offset), nameBuf,
    ]));
    offset += local.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(centralBuf.length), u32(offset), u16(0),
  ]);
  writeFileSync(zipPath, Buffer.concat([...chunks, centralBuf, eocd]));
}

// --- packaging --------------------------------------------------------------

function parseArgs(argv) {
  const args = { json: false, game: null, portal: null, dir: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--game') args.game = argv[(i += 1)];
    else if (a === '--portal') args.portal = argv[(i += 1)];
    else if (a === '--dir') args.dir = argv[(i += 1)];
    else if (a === '--out') args.out = argv[(i += 1)];
    else return null;
  }
  return args;
}

function usageError(message) {
  console.error(`portal-package: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

// Build the portal-manifest.json entity (plan §7.1): one entry per bundle
// file with raw size, gzipped size and sha256, plus the aggregate fields.
// initialGzBytes is filled in by the caller (needs the entry graph).
export function buildManifest({ game, portal, version, gitSha, dir, files }) {
  const filesStat = files.map((f) => {
    const data = readBinaryFile(dir, f.path);
    return {
      path: f.path,
      bytes: f.bytes,
      gzBytes: data === null ? 0 : gzipSize(data),
      sha256: data === null ? '' : sha256(data),
    };
  });
  return {
    game,
    portal,
    version,
    gitSha,
    builtAt: new Date().toISOString(),
    files: filesStat,
    totalBytes: filesStat.reduce((s, f) => s + f.bytes, 0),
    initialGzBytes: null,
    fileCount: filesStat.length,
    checkerVersion: CHECKER_VERSION,
  };
}

// --- main -------------------------------------------------------------------

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args === null) usageError('unknown argument');
  const { game, portal, dir, out, json } = args;
  if (!game && !dir) usageError('need --game <g> --portal <p>, or --dir <d>');
  if (!portal) usageError('--portal is required (e.g. none, crazygames)');

  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const buildDir = dir ? resolve(dir) : join(repoRoot, 'release', portal, game);
  if (!existsSync(buildDir) || !statSync(buildDir).isDirectory()) {
    console.error(`portal-package: build dir not found: ${buildDir}`);
    process.exit(2);
  }
  const reportedGame = game ?? basename(buildDir);
  const version = resolveVersion(repoRoot, reportedGame);
  const gitSha = resolveGitSha(repoRoot);
  const sha7 = gitSha ? gitSha.slice(0, 7) : 'unknown';
  if (!gitSha) console.error('portal-package: warning: not a git checkout; gitSha is null and the zip name uses "unknown"');

  const files = walkDir(buildDir);
  if (files.length === 0) usageError(`build dir is empty: ${buildDir}`);

  const manifest = buildManifest({ game: reportedGame, portal, version, gitSha, dir: buildDir, files });
  const graph = resolveEntryGraph(buildDir, files);
  manifest.initialGzBytes = graph === null
    ? null
    : [...graph].reduce((s, p) => {
      const data = readBinaryFile(buildDir, p);
      return s + (data === null ? 0 : gzipSize(data));
    }, 0);

  const name = `${reportedGame}-${portal}-${version}+${sha7}`;
  const outDir = out ? resolve(out) : join(repoRoot, 'release');
  mkdirSync(outDir, { recursive: true });
  const zipPath = join(outDir, `${name}.zip`);

  const entries = files.map((f) => ({ name: f.path, data: readBinaryFile(buildDir, f.path) }));
  entries.push({ name: 'portal-manifest.json', data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8') });
  writeZip(zipPath, entries);
  const sidecarPath = join(outDir, `${name}.manifest.json`);
  writeFileSync(sidecarPath, `${JSON.stringify(manifest, null, 2)}\n`);

  if (json) {
    console.log(JSON.stringify({
      zipPath,
      manifestPath: sidecarPath,
      game: reportedGame,
      portal,
      version,
      gitSha,
      builtAt: manifest.builtAt,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
      initialGzBytes: manifest.initialGzBytes,
    }));
  } else {
    console.log(zipPath);
  }
}

main();
