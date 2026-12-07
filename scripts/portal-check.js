#!/usr/bin/env node
// Portal bundle checker — first rule set (plan §12/§14, beads mobgame-436d178b
// and mobgame-448e4329).
//
// Usage:
//   node scripts/portal-check.js --game <g> --portal <p> [--json] [--rules a,b]
//   node scripts/portal-check.js --dir <d> --portal <p> [--game <g>] [--json] [--rules a,b]
//
// `--game` selects bundle mode: every rule runs against the single-game build
// at release/<portal>/<game> (or the explicit --dir). Without --game the run
// targets a multi-game site build, where per-bundle budgets do not apply, so
// only the SDK rules run (plan §14: "the site dist/ is checked only with
// --rules sdk-missing,sdk-foreign"). --rules restricts any run to the named
// rules.
//
// Exit codes: 0 pass · 1 rule violation · 2 usage error or build missing.
// Findings never print file contents — only rule, path and a short reason.

import { existsSync, statSync } from 'fs';
import { basename, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  LIMITS,
  PORTAL_IDS,
  RULE_IDS,
  classifySdkRef,
  extractCssRefs,
  extractHtmlRefs,
  extractJsRefs,
  fmtKB,
  fmtMB,
  gzipSize,
  htmlRefCandidates,
  isExternalRef,
  isXmlNamespaceRef,
  readBinaryFile,
  readTextFile,
  resolveEntryGraph,
  walkDir,
  PORTAL_SDKS,
} from './portal-lib.js';

const USAGE = `usage: node scripts/portal-check.js (--game <g> --portal <p> | --dir <d> --portal <p>) [--json] [--rules <a,b>]
  bundle mode (--game): all rules vs release/<portal>/<game> or --dir
  site mode (no --game): sdk-missing + sdk-foreign vs --dir
  exit: 0 pass, 1 violation, 2 usage/build missing`;

// --- argument parsing -------------------------------------------------------

function parseArgs(argv) {
  const args = { json: false, rules: null, game: null, portal: null, dir: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--game') args.game = argv[(i += 1)];
    else if (a === '--portal') args.portal = argv[(i += 1)];
    else if (a === '--dir') args.dir = argv[(i += 1)];
    else if (a === '--rules') args.rules = argv[(i += 1)];
    else return null;
  }
  return args;
}

function usageError(message) {
  console.error(`portal-check: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

// --- scan -------------------------------------------------------------------

// Read every scanned-text file once. Returns { texts, refs } where refs maps
// path -> [{ attr, value }]. JS contributes only literals in positions that
// can request or navigate (plan §14); HTML/CSS contribute their ref
// attributes / url()+@import targets, comments stripped.
function scanBundle(dir, files) {
  const texts = new Map();
  const refs = new Map();
  for (const f of files) {
    const ext = f.path.slice(f.path.lastIndexOf('.') + 1).toLowerCase();
    const isText = ['html', 'htm', 'css', 'js', 'mjs', 'cjs'].includes(ext);
    if (!isText) continue;
    const content = readTextFile(dir, f.path);
    if (content === null) continue;
    texts.set(f.path, content);
    if (ext === 'css') refs.set(f.path, extractCssRefs(content));
    else if (ext === 'html' || ext === 'htm') refs.set(f.path, extractHtmlRefs(content));
    else refs.set(f.path, extractJsRefs(content).map((v) => ({ attr: 'str', value: v })));
  }
  return { texts, refs };
}

// --- rules ------------------------------------------------------------------

const trunc = (s, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const finding = (rule, severity, file, detail) => ({ rule, severity, file, detail });

// Each rule: (ctx) => findings[]. ctx carries the scan results and mode.
const RULES = {
  'total-size': (ctx) => {
    const total = ctx.totalBytes;
    if (total > LIMITS.TOTAL_SIZE) {
      return [finding('total-size', 'error', '(bundle)', `total ${fmtMB(total)} exceeds the 5 MB bundle budget`)];
    }
    return [];
  },

  'initial-size': (ctx) => {
    const graph = ctx.entryGraph;
    if (graph === null) {
      return [finding('initial-size', 'error', 'index.html', 'no root index.html; cannot compute the initial-download graph')];
    }
    const gz = [...graph].reduce((sum, p) => {
      const data = readBinaryFile(ctx.dir, p);
      return sum + (data === null ? 0 : gzipSize(data));
    }, 0);
    ctx.initialGzBytes = gz;
    if (gz > LIMITS.INITIAL_GZ) {
      return [finding('initial-size', 'error', '(bundle)', `entry graph ${fmtKB(gz)} gz exceeds the 500 KB budget`)];
    }
    return [];
  },

  'file-size': (ctx) => ctx.files.flatMap(({ path, bytes }) => {
    if (bytes >= LIMITS.FILE_SIZE_HARD) {
      return [finding('file-size', 'error', path, `${fmtMB(bytes)} reaches the 30 MiB hard limit`)];
    }
    if (bytes > LIMITS.FILE_SIZE_WARN) {
      return [finding('file-size', 'warning', path, `${fmtKB(bytes)} raw exceeds the 512 KiB warning threshold`)];
    }
    return [];
  }),

  'file-count': (ctx) => (ctx.files.length > LIMITS.FILE_COUNT
    ? [finding('file-count', 'error', '(bundle)', `${ctx.files.length} files exceeds the 50-file bundle budget`)]
    : []),

  // HTML src/href/srcset starting with '/' (vite must emit relative paths).
  'absolute-path': (ctx) => {
    const out = [];
    for (const [path, refs] of ctx.refs) {
      const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
      if (ext !== 'html' && ext !== 'htm') continue;
      const seen = new Set();
      for (const { attr, value } of refs) {
        if (attr !== 'src' && attr !== 'href' && attr !== 'srcset') continue;
        for (const cand of htmlRefCandidates(value, attr)) {
          if (!cand.startsWith('/')) continue;
          const key = `${attr} ${cand}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(finding('absolute-path', 'error', path, `absolute ${attr} "${trunc(cand)}" must be bundle-relative (vite base './')`));
        }
      }
    }
    return out;
  },

  // http(s)/protocol-relative references outside the bundle's allowed SDK
  // origin. Only request/navigate-capable positions reach here (plan §14):
  // HTML src/href/srcset, CSS url()+@import, JS fetch/XHR .open/import()/
  // script.src/window.open/location. Comments and license banners never do
  // (string-aware scanner); XML namespaces are identifiers, not fetches.
  'external-url': (ctx) => {
    const out = [];
    const allowedOrigin = ctx.allowedSdkOrigin;
    for (const [path, refs] of ctx.refs) {
      for (const { attr, value } of refs) {
        for (const cand of htmlRefCandidates(value, attr)) {
          if (!isExternalRef(cand)) continue;
          if (isXmlNamespaceRef(cand)) continue;
          if (allowedOrigin && cand.includes(allowedOrigin)) continue;
          out.push(finding('external-url', 'error', path, `external reference "${trunc(cand)}" (only ${allowedOrigin ?? 'no external origin'} is allowed)`));
        }
      }
    }
    return out;
  },

  // A build for a portal with a required script URL must reference it.
  'sdk-missing': (ctx) => {
    const { portal, expectedSdk, sdkRefs } = ctx;
    if (!expectedSdk) return []; // none/fake: absence is expected (sdk-foreign enforces it)
    const refs = sdkRefs.get(portal) ?? [];
    const satisfied = expectedSdk.script
      ? refs.some((r) => r.value.split(/[?#]/)[0] === expectedSdk.script || r.value.includes(expectedSdk.script))
      : refs.length > 0;
    if (!satisfied) {
      const want = expectedSdk.script ?? `the ${portal} SDK (${expectedSdk.origin})`;
      return [finding('sdk-missing', 'error', '(bundle)', `no reference to ${want} in the bundle`)];
    }
    return [];
  },

  // A build may reference only its own portal's SDK; a 'none' build none.
  'sdk-foreign': (ctx) => {
    const { expectedPortal, sdkRefs } = ctx;
    const out = [];
    for (const [refPortal, refs] of sdkRefs) {
      if (refPortal === expectedPortal) continue;
      const files = [...new Set(refs.map((r) => r.file))];
      for (const file of files) {
        out.push(finding('sdk-foreign', 'error', file, `references the ${refPortal} SDK; a ${expectedPortal} build may reference only ${expectedPortal === 'none' ? 'no portal SDK' : `the ${expectedPortal} SDK`}`));
      }
    }
    return out;
  },
};

// --- main -------------------------------------------------------------------

function runChecks(ctx, activeRules) {
  const findings = [];
  for (const rule of activeRules) {
    findings.push(...RULES[rule](ctx));
  }
  findings.sort((a, b) => {
    const r = RULE_IDS.indexOf(a.rule) - RULE_IDS.indexOf(b.rule);
    if (r !== 0) return r;
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    return a.detail < b.detail ? -1 : a.detail > b.detail ? 1 : 0;
  });
  return findings;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args === null) usageError('unknown argument');
  const { game, portal, dir, json, rules } = args;
  if (!game && !dir) usageError('need --game <g> --portal <p>, or --dir <d>');
  if (!portal) usageError('--portal is required (e.g. none, crazygames)');
  if (!PORTAL_IDS.includes(portal)) usageError(`unknown portal "${portal}" (known: ${PORTAL_IDS.join(', ')})`);

  const repoRoot = fileURLToPath(new URL('..', import.meta.url));
  const bundleDir = dir ? resolve(dir) : join(repoRoot, 'release', portal, game);
  if (!existsSync(bundleDir) || !statSync(bundleDir).isDirectory()) {
    console.error(`portal-check: build dir not found: ${bundleDir}`);
    process.exit(2);
  }

  // `fake` is the test-adapter build; it is checked as a 'none' build.
  const expectedPortal = portal === 'fake' ? 'none' : portal;
  const expectedSdk = expectedPortal === 'none' ? null : PORTAL_SDKS[expectedPortal] ?? null;

  const reportedGame = game ?? basename(bundleDir);

  const activeRules = rules
    ? rules.split(',').map((r) => r.trim()).filter(Boolean)
    : game ? RULE_IDS : ['sdk-missing', 'sdk-foreign'];
  const unknown = activeRules.filter((r) => !RULES[r]);
  if (unknown.length > 0) usageError(`unknown rule(s): ${unknown.join(', ')}`);

  const files = walkDir(bundleDir);
  const { refs } = scanBundle(bundleDir, files);

  // SDK references across all scanned files, grouped by owning portal.
  const sdkRefs = new Map();
  for (const [path, fileRefs] of refs) {
    for (const { value } of fileRefs) {
      const owner = classifySdkRef(value);
      if (owner === null) continue;
      if (!sdkRefs.has(owner)) sdkRefs.set(owner, []);
      sdkRefs.get(owner).push({ file: path, value });
    }
  }

  const ctx = {
    dir: bundleDir,
    files,
    refs,
    portal,
    totalBytes: files.reduce((s, f) => s + f.bytes, 0),
    entryGraph: activeRules.includes('initial-size') ? resolveEntryGraph(bundleDir, files) : null,
    expectedSdk,
    expectedPortal,
    allowedSdkOrigin: expectedSdk ? expectedSdk.origin : null,
    sdkRefs,
  };

  const findings = runChecks(ctx, activeRules);
  const errors = findings.filter((f) => f.severity === 'error');
  const pass = errors.length === 0;

  if (json) {
    console.log(JSON.stringify({ game: reportedGame, portal, pass, findings }));
  } else {
    for (const f of findings) {
      console.log(`${f.rule.toUpperCase()} ${f.file}: ${f.detail}`);
    }
    const warn = findings.length - errors.length;
    console.log(`${errors.length} error(s), ${warn} warning(s): ${pass ? 'PASS' : 'FAIL'} — ${reportedGame}/${portal} (${activeRules.join(',')})`);
  }
  process.exit(pass ? 0 : 1);
}

main();
