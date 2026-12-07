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
  extractScriptSrcs,
  fmtKB,
  fmtMB,
  gzipSize,
  htmlRefCandidates,
  isExternalRef,
  isXmlNamespaceRef,
  readBinaryFile,
  readTextFile,
  resolveEntryGraph,
  stripJsComments,
  stripScanComments,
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

  // Portal bundle analyzers (YouTube's) reject file names outside a safe
  // charset: every path segment must match ^[a-zA-Z0-9._-]+$ — no spaces,
  // '+', ';' or other shell/CSP-hostile characters (plan §14, bead
  // mobgame-87af068f).
  'file-name': (ctx) => ctx.files.flatMap(({ path }) => {
    const bad = path.split('/').filter((seg) => !/^[a-zA-Z0-9._-]+$/.test(seg));
    if (bad.length === 0) return [];
    return [finding('file-name', 'error', path, `file name segment(s) ${bad.map((s) => `"${trunc(s, 40)}"`).join(', ')} do not match ^[a-zA-Z0-9._-]+$`)];
  }),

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

  // HTML <script src> values: bundle-relative, or exactly the expected
  // portal SDK loader. external-url allows any reference on the SDK's
  // ORIGIN; this rule is script-element-specific (plan §14): the only
  // external script a bundle may load is that portal's own SDK script — no
  // second tag, no other path on the SDK origin, and nothing external at
  // all for none/fake builds.
  'extra-script-origin': (ctx) => {
    const expected = ctx.expectedSdk?.script ?? null;
    const out = [];
    for (const [path, content] of ctx.texts) {
      const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
      if (ext !== 'html' && ext !== 'htm') continue;
      const seen = new Set();
      for (const src of extractScriptSrcs(content)) {
        if (!isExternalRef(src)) continue;
        if (expected && (src === expected || src.split(/[?#]/)[0] === expected)) continue;
        const key = src;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(finding('extra-script-origin', 'error', path, `external <script src> "${trunc(src)}" is not the expected ${ctx.expectedPortal} SDK script`));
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

  // --- banned-API rules (plan §14, bead mobgame-87af068f) --------------------
  //
  // Each fires on a banned token in comment-stripped scanned text (never in
  // a comment), on a banned file name, or on banned HTML markup. Tokens are
  // matched on minification-stable shapes: property accesses like
  // navigator.share survive minifiers verbatim.

  // A service worker outlives the page and would keep running off-portal;
  // bundles ship neither one nor any registration call.
  'service-worker': (ctx) => bannedFindings(ctx, 'service-worker', {
    tokenRe: /\bserviceWorker\b/,
    fileNames: ['sw.js', 'service-worker.js', 'serviceworker.js'],
    detail: (path) => `references the service worker API (navigator.serviceWorker); portal bundles must not register one`,
    fileDetail: (name) => `"${name}" is a service worker script; portal bundles must not ship one`,
  }),

  // No PWA install surface: no manifest file, no manifest link, no
  // manifest.json reference.
  'pwa-manifest': (ctx) => bannedFindings(ctx, 'pwa-manifest', {
    tokenRe: /\bmanifest\.json\b/,
    fileNames: ['manifest.json'],
    htmlPattern: /<link\b[^>]*\brel=["']manifest["'][^>]*>/i,
    detail: () => `references manifest.json; portal bundles must not carry the site's PWA manifest`,
    fileDetail: (name) => `"${name}" is a PWA manifest; portal bundles must not ship one`,
    htmlDetail: (path) => `<link rel="manifest"> in ${path}; portal bundles must not carry the site's PWA manifest`,
  }),

  // Share UI: navigator.share in code, or share-button markup in HTML
  // (header share buttons, data-action="share"). Deliberately HTML-only for
  // markup: runtime-hidden share templates survive as dead JS strings even
  // when correctly gated (RetryOverlay), and the API token is the real ban.
  'share-ui': (ctx) => bannedFindings(ctx, 'share-ui', {
    tokenRe: /navigator\.(?:webkit)?share\b/,
    htmlPattern: /(?:\bid=["'][^"']*btn-share[^"']*["']|\bdata-action=["']share["']|\baria-label=["'][^"']*share[^"']*["'])/i,
    detail: () => `calls navigator.share; portal builds must not offer sharing`,
    htmlDetail: () => `share button markup; portal builds must not offer sharing`,
  }),

  // QR codes (and graphics resembling them) are banned outright by YouTube;
  // no QR encoder module or qrcode identifier may ship.
  'qr-code': (ctx) => bannedFindings(ctx, 'qr-code', {
    tokenRe: /qrcode/i,
    detail: (path) => `QR-code code in ${path}; portals ban QR codes`,
  }),

  // Clipboard access is banned except in response to an explicit paste; the
  // build ships no clipboard path at all (shared/share.js, the only module
  // allowed to touch it on the site, is aliased out of portal builds).
  'clipboard': (ctx) => bannedFindings(ctx, 'clipboard', {
    tokenRe: /\bclipboard\.(?:writeText|readText|read)\b|navigator\.clipboard\b/,
    detail: () => `accesses the clipboard; portals ban clipboard access`,
  }),

  // No fullscreen button: the site's game shell owns viewport UI; portal
  // bundles render inside the portal's own player frame.
  'fullscreen-button': (ctx) => bannedFindings(ctx, 'fullscreen-button', {
    tokenRe: /\b(?:webkit|moz|ms)?[Rr]equestFullscreen\b/,
    detail: () => `calls requestFullscreen; portal builds must not enter fullscreen`,
  }),

  // Game data is bundled, not fetched: no request-capable literal may
  // target levels.json (plan §6.4 "inline levels.json as a module import in
  // portal builds"). Reuses the request-only extraction from external-url,
  // so comments and data strings never fire.
  'levels-fetch': (ctx) => {
    const out = [];
    for (const [path, refs] of ctx.refs) {
      const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
      if (!['js', 'mjs', 'cjs'].includes(ext)) continue;
      for (const { value } of refs) {
        if (/levels\.json(?:[?#].*)?$/i.test(value)) {
          out.push(finding('levels-fetch', 'error', path, `runtime fetch of "${trunc(value)}" — levels data must be inlined in portal builds`));
        }
      }
    }
    return out;
  },

  // YouTube-only (plan §14): navigator.language / navigator.languages are
  // banned; a youtube build must read locale through the facade getLocale
  // (SDK getLanguage). Other portals permit it — the none fallback adapter
  // uses navigator.language by design, so this rule no-ops everywhere else.
  'navigator-language': (ctx) => {
    if (ctx.expectedPortal !== 'youtube') return [];
    const out = [];
    for (const [path, content] of ctx.texts) {
      const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
      if (!['js', 'mjs', 'cjs'].includes(ext)) continue;
      if (/navigator\.languages?\b/.test(stripJsComments(content))) {
        out.push(finding('navigator-language', 'error', path, `reads navigator.language(s); a youtube build must use the SDK's getLanguage (facade getLocale)`));
      }
    }
    return out;
  },
};

// Shared engine for the banned-API rules. Scans comment-stripped text of
// every scanned file (stripScanComments), one finding per file per shape:
// tokenRe hit, banned file basename, banned HTML pattern.
function bannedFindings(ctx, rule, { tokenRe, fileNames = [], htmlPattern = null, detail, fileDetail, htmlDetail }) {
  const out = [];
  if (fileNames.length > 0) {
    const banned = new Set(fileNames.map((n) => n.toLowerCase()));
    for (const f of ctx.files) {
      const base = f.path.slice(f.path.lastIndexOf('/') + 1).toLowerCase();
      if (banned.has(base)) out.push(finding(rule, 'error', f.path, fileDetail(base)));
    }
  }
  const isHtml = (p) => /\.(html?|htm)$/i.test(p);
  for (const [path, content] of ctx.texts) {
    const stripped = stripScanComments(path, content);
    if (tokenRe && tokenRe.test(stripped)) out.push(finding(rule, 'error', path, detail(path)));
    if (htmlPattern && isHtml(path) && htmlPattern.test(stripped)) {
      out.push(finding(rule, 'error', path, htmlDetail(path)));
    }
  }
  return out;
}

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
  const { texts, refs } = scanBundle(bundleDir, files);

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
    texts,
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
