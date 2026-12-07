// Shared library for the portal packager and checker CLIs
// (scripts/portal-package.js, scripts/portal-check.js).
//
// Layout conventions (plan §6/§14): a portal build lives at
// `release/<portal>/<game>/`; a packaged bundle is
// `release/<game>-<portal>-<version>+<sha7>.zip` plus a sidecar
// `release/<name>.manifest.json`. `release/` is a build-output dir (plan §7.2,
// gitignored) so packaged zips never dirty the working tree.
//
// `checkerVersion` (plan §7.1) is the semantic version of the rule set a
// manifest was produced under. Bump when a rule, threshold or manifest schema
// changes.
export const CHECKER_VERSION = '1.1.0';

// Rule ids (plan §14). Array order defines report order. `total-size` …
// `sdk-foreign` are the first rule set (bead mobgame-436d178b and
// mobgame-448e4329); `file-name` … `navigator-language` are the second
// (bead mobgame-87af068f). The remaining YouTube-only rules of §14
// (page-visibility, local-storage-progress, web-worker, esc-prevent-default)
// belong to later portal beads.
export const RULE_IDS = [
  'total-size',
  'initial-size',
  'file-size',
  'file-count',
  'file-name',
  'absolute-path',
  'external-url',
  'extra-script-origin',
  'sdk-missing',
  'sdk-foreign',
  'service-worker',
  'pwa-manifest',
  'share-ui',
  'qr-code',
  'clipboard',
  'fullscreen-button',
  'levels-fetch',
  'navigator-language',
];

// Budgets (plan §12). 1024-byte KB/MiB, matching scripts/check-bundle-size.js.
export const LIMITS = {
  TOTAL_SIZE: 5 * 1024 * 1024,
  INITIAL_GZ: 500 * 1024,
  FILE_SIZE_HARD: 30 * 1024 * 1024,
  FILE_SIZE_WARN: 512 * 1024,
  FILE_COUNT: 50,
};

// Known portal SDKs. `origin` matches any bundle reference; `script` is the
// exact URL a build for that portal must reference (sdk-missing). A build
// must reference only its own portal's SDK (sdk-foreign).
export const PORTAL_SDKS = {
  crazygames: {
    origin: 'sdk.crazygames.com',
    script: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  },
  youtube: {
    origin: 'www.youtube.com/game_api',
    script: 'https://www.youtube.com/game_api/v1',
  },
  poki: { origin: 'game-cdn.poki.com', script: null },
  gamepix: { origin: 'sdk.gamepix.com', script: null },
};

// Portal ids accepted on --portal. `none` is the plain site build; `fake` is
// the test-adapter build (no external SDK). Unknown ids are a usage error.
export const PORTAL_IDS = ['none', 'fake', ...Object.keys(PORTAL_SDKS)];

// --- filesystem helpers -----------------------------------------------------

import { readFileSync, readdirSync, statSync } from 'fs';
import { join, dirname, posix } from 'path';
import { gzipSync } from 'zlib';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';

// Walk `dir`; return [{ path, bytes }] with posix-relative paths, sorted.
export function walkDir(dir) {
  const out = [];
  const visit = (abs, rel) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) visit(join(abs, e.name), relPath);
      else if (e.isFile()) out.push({ path: relPath, bytes: statSync(join(abs, e.name)).size });
    }
  };
  visit(dir, '');
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}

// Read one bundle file as text; null when missing/unreadable.
export function readTextFile(rootDir, relPath) {
  try {
    return readFileSync(join(rootDir, relPath), 'utf8');
  } catch {
    return null;
  }
}

// Read one bundle file as bytes; null when missing/unreadable.
export function readBinaryFile(rootDir, relPath) {
  try {
    return readFileSync(join(rootDir, relPath));
  } catch {
    return null;
  }
}

// --- gzip / hash helpers ----------------------------------------------------

export function gzipSize(buf) {
  return gzipSync(buf).length;
}

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

// --- comment stripping ------------------------------------------------------

// Strip /* */ comments (license banners included). Line comments are handled
// by the string-aware JS scanner; CSS never has line comments.
export function stripBlockComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Remove JS line and block comments while preserving strings and template
// literals byte-for-byte, so banned-API token scans (share-ui, clipboard,
// …) never fire inside a comment but do fire on real usages — including a
// usage written as a string, like 'serviceWorker' in navigator. Comment
// bytes become spaces, keeping the rest of the scan position-stable.
export function stripJsComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += ' '.repeat(stop - i);
      i = stop;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      const stop = close === -1 ? n : close + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const start = i;
      i += 1;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === c) { i += 1; break; }
        // A raw newline ends an unterminated single-line string; template
        // literals may span lines.
        if (c !== '`' && src[i] === '\n') break;
        i += 1;
      }
      out += src.slice(start, i);
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

// Comment-stripped text for banned-API token scans, per file extension.
// HTML loses <!-- --> comments (extractHtmlRefs's rule), CSS loses block
// comments, JS loses line/block comments string-aware (stripJsComments).
export function stripScanComments(path, content) {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'html' || ext === 'htm') return content.replace(/<!--[\s\S]*?-->/g, '');
  if (ext === 'css') return stripBlockComments(content);
  if (['js', 'mjs', 'cjs'].includes(ext)) return stripJsComments(content);
  return content;
}

const SCRIPT_SRC_RE = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

// src values of <script> tags in one HTML document, comments stripped — a
// commented-out script tag cannot load. Used by the extra-script-origin rule.
export function extractScriptSrcs(html) {
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  SCRIPT_SRC_RE.lastIndex = 0;
  let m;
  while ((m = SCRIPT_SRC_RE.exec(cleaned)) !== null) {
    const value = m[1] ?? m[2] ?? m[3] ?? '';
    if (value !== '') out.push(value);
  }
  return out;
}

// --- JS string-literal scanner ---------------------------------------------
//
// Extracts string-literal values from JS while skipping comments, so URLs in
// comments and license banners (e.g. Phaser's ~1,559 URLs) never become
// findings. Regex literals are detected with the standard operator heuristic;
// a mis-detected division only risks a harmless false negative.
//
// Each literal also carries its *position context*: the trailing code token
// before the quote — the callee when the literal sits in an argument list
// (`fetch(`, `xhr.open(`), the assignment target when it follows `=`
// (`.src =`, `location.href =`). Plan §14 scopes external-url to literals
// that can request or navigate; extractJsRefs keeps only those.

const REGEX_PRECEDERS = new Set([
  '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}',
  ';', '*', '%', '<', '>', '~', '^', '-', '+',
]);

// A `/` starts a regex literal when it follows an operator, a keyword like
// `return`, an opening template substitution, or nothing (start of input).
function regexAllowedAfter(ch, word) {
  if (ch === '' || ch === '\n') return true;
  if (REGEX_PRECEDERS.has(ch)) return true;
  return ['return', 'typeof', 'case', 'in', 'of', 'instanceof', 'new', 'delete', 'void', 'do', 'else', 'yield', 'await'].includes(word);
}

// Collect string literals as { value, ctx }; template-literal static parts
// are collected too (their ctx is the position of the opening backtick);
// `${...}` substitutions are scanned recursively.
export function scanJsLiterals(src, depth = 0) {
  const strings = [];
  const n = src.length;
  let i = 0;
  // Last non-space code char, and the trailing identifier word if any.
  let lastCh = '';
  let lastWord = '';
  const templateStack = [];
  while (i < n) {
    const c = src[i];
    if (templateStack.length > 0) {
      const top = templateStack[templateStack.length - 1];
      if (c === '\\') { top.buf += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') {
        templateStack.pop();
        strings.push({ value: top.buf, ctx: jsRequestContext(src, top.start) });
        lastCh = 's';
        lastWord = '';
        i += 1;
        continue;
      }
      if (c === '$' && src[i + 1] === '{') {
        const end = findSubstitutionEnd(src, i + 2, n, 0);
        if (end > i + 2) {
          const inner = src.slice(i + 2, end - 1);
          if (depth < 8) strings.push(...scanJsLiterals(inner, depth + 1));
        }
        i = Math.min(end, n);
        lastCh = 's';
        lastWord = '';
        continue;
      }
      top.buf += c;
      i += 1;
      continue;
    }
    // code mode
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      i = close === -1 ? n : close + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      const quoteStart = i;
      let buf = '';
      i += 1;
      while (i < n) {
        if (src[i] === '\\') { buf += src[i + 1] ?? ''; i += 2; continue; }
        if (src[i] === c) { i += 1; break; }
        buf += src[i];
        i += 1;
      }
      strings.push({ value: buf, ctx: jsRequestContext(src, quoteStart) });
      lastCh = 's';
      lastWord = '';
      continue;
    }
    if (c === '`') {
      templateStack.push({ buf: '', start: i });
      i += 1;
      continue;
    }
    if (c === '/' && regexAllowedAfter(lastCh, lastWord)) {
      // Skip a regex literal: `\` escapes, `[...]` may hold unescaped `/`.
      i += 1;
      let inClass = false;
      let closed = false;
      while (i < n) {
        const rc = src[i];
        if (rc === '\\') { i += 2; continue; }
        if (rc === '[') inClass = true;
        else if (rc === ']') inClass = false;
        else if (rc === '/' && !inClass) { closed = true; i += 1; break; }
        else if (rc === '\n') { closed = false; break; }
        i += 1;
      }
      if (closed) { lastCh = 's'; lastWord = ''; i += 1; continue; }
      // division, not a regex: fall through with the `/` still unconsumed
      lastCh = '/';
      lastWord = '';
      i += 1;
      continue;
    }
    if (c === '\n') {
      lastCh = '\n';
      lastWord = '';
      i += 1;
      continue;
    }
    if (/\s/.test(c)) { i += 1; continue; }
    lastCh = c;
    lastWord = /[A-Za-z0-9_$]/.test(c) ? lastWord + c : c;
    i += 1;
  }
  return strings;
}

// All string-literal values, position-agnostic (data strings included).
export function extractJsStrings(src) {
  return scanJsLiterals(src).map((s) => s.value);
}

// Trailing code token before the literal opening at src[quoteStart]: the
// callee name when the literal sits in an argument list (after `(` or `,`,
// stepping back over balanced groups and sibling arguments, so the second
// argument of open('GET', url) still resolves to open), the assignment
// target when it follows `=`. Any other position — operand, object value,
// array element — yields '', i.e. data, not a request.
export function jsRequestContext(src, quoteStart) {
  let i = quoteStart - 1;
  const skipSpace = () => {
    while (i >= 0 && /\s/.test(src[i])) i -= 1;
  };
  skipSpace();
  if (i < 0) return '';
  const c = src[i];
  if (c === '=') {
    i -= 1;
    skipSpace();
  } else if (c === ',' || c === '(') {
    let depth = 0;
    while (i >= 0) {
      const ch = src[i];
      if (ch === ')' || ch === ']') depth += 1;
      else if (ch === '(' || ch === '[') {
        if (depth === 0) { i -= 1; break; }
        depth -= 1;
      }
      i -= 1;
    }
    skipSpace();
  } else {
    return '';
  }
  let end = i + 1;
  while (i >= 0 && /[A-Za-z0-9_$.]/.test(src[i])) i -= 1;
  return src.slice(i + 1, end);
}

// plan §14: a JS literal counts for external-url only where it can request
// or navigate — fetch / XHR (.open) / dynamic import() / script.src /
// window.open / location (href, replace, assign, plain assignment). Callers
// keep their names through minification, so the trailing token survives.
const REQUEST_CONTEXT_RES = [
  /(?:^|[^A-Za-z0-9_$])fetch$/,
  /(?:^|[^A-Za-z0-9_$])open$/,
  /(?:^|[^A-Za-z0-9_$])import$/,
  /(?:^|\.)src$/,
  /(?:^|\.)href$/,
  /(?:^|[^A-Za-z0-9_$])location$/,
  /(?:^|[^A-Za-z0-9_$])location\.replace$/,
  /(?:^|[^A-Za-z0-9_$])location\.assign$/,
];

export function isRequestContext(ctx) {
  return REQUEST_CONTEXT_RES.some((re) => re.test(ctx));
}

// String literals from JS source whose position can request or navigate.
export function extractJsRefs(src) {
  return scanJsLiterals(src)
    .filter((s) => isRequestContext(s.ctx))
    .map((s) => s.value);
}

// Index just past the `}` closing a template substitution, skipping strings,
// templates, comments and nested braces. Depth-bounded recursion for nested
// substitutions; a URL inside them is found by the recursive scan instead.
function findSubstitutionEnd(src, i, n, depth) {
  let braceDepth = 1;
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"') {
      i += 1;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === c) { break; }
        i += 1;
      }
      i += 1;
      continue;
    }
    if (c === '`') {
      const end = findTemplateEnd(src, i, n);
      i = end;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      i = close === -1 ? n : close + 2;
      continue;
    }
    if (c === '{') braceDepth += 1;
    else if (c === '}') {
      braceDepth -= 1;
      if (braceDepth === 0) return i + 1;
    }
    i += 1;
  }
  return n;
}

function findTemplateEnd(src, i, n) {
  i += 1;
  while (i < n) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') return i + 1;
    if (src[i] === '$' && src[i + 1] === '{') {
      i = findSubstitutionEnd(src, i + 2, n, 0);
      continue;
    }
    i += 1;
  }
  return n;
}

// --- reference extractors (HTML / CSS) --------------------------------------

const HTML_REF_RE = /\s(src|href|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

// HTML src/href/srcset attribute values as [{ attr, value }]. Comments are
// stripped first — a commented-out link cannot navigate (plan §14: never
// comments).
export function extractHtmlRefs(html) {
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  HTML_REF_RE.lastIndex = 0;
  let m;
  while ((m = HTML_REF_RE.exec(cleaned)) !== null) {
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    if (value !== '') out.push({ attr: m[1].toLowerCase(), value });
  }
  return out;
}

// Individual URL candidates from one attr value (srcset lists several).
export function htmlRefCandidates(value, attr) {
  if (attr !== 'srcset') return [value];
  return value.split(',').map((part) => part.trim().split(/\s+/)[0]).filter(Boolean);
}

// True for values naming an external origin (absolute http(s) or
// protocol-relative). The URL itself is the short reason in findings.
export function isExternalRef(value) {
  return /^https?:\/\/\S/.test(value) || /^\/\/[a-z0-9]/i.test(value);
}

// XML namespaces are identifiers, not fetchable references.
export function isXmlNamespaceRef(value) {
  return /^https?:\/\/(www\.)?w3\.org\//.test(value);
}

// Which portal's SDK does a reference belong to, if any?
export function classifySdkRef(value) {
  for (const [portal, def] of Object.entries(PORTAL_SDKS)) {
    if (def.origin && value.includes(def.origin)) return portal;
  }
  return null;
}

// --- entry graph ------------------------------------------------------------
//
// The initial-download set: the entry index.html plus everything it pulls
// before first paint — script src, modulepreload and stylesheet links, local
// url() targets, and static import chains. Dynamic import() chunks are
// lazy and stay outside the graph (plan §12 initial download).

// Resolve an attr/url() value to a bundle-relative path; null when it is not
// a local file reference (fragment, scheme, external, missing file).
export function resolveLocalRef(value, exists) {
  if (value === '' || value.startsWith('#')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null; // data:, mailto:, …
  if (isExternalRef(value)) return null;
  const clean = value.split('#')[0].split('?')[0];
  if (clean === '') return null;
  const parts = [];
  for (const seg of clean.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  const normalized = parts.join('/');
  for (const candidate of [normalized, `${normalized}.js`]) {
    if (candidate !== '' && exists(candidate)) return candidate;
  }
  return null;
}

// Static import/export-from specifiers in bundled (minified) JS.
export function extractStaticImports(js) {
  const out = [];
  const patterns = [
    /\bimport\s[^;]{0,300}?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bexport\b[^;]{0,300}?\bfrom\s*['"]([^'"]+)['"]/g,
  ];
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(js)) !== null) {
      if (m[1]) out.push(m[1]);
    }
  }
  return [...new Set(out)];
}

// BFS from the entry HTML over local references. Returns the graph paths, or
// null when there is no root index.html to start from. CSS url() targets
// resolve relative to the CSS file's own directory.
export function resolveEntryGraph(rootDir, files) {
  const byPath = new Set(files.map((f) => f.path));
  if (!byPath.has('index.html')) return null;
  const graph = new Set(['index.html']);
  const queue = ['index.html'];
  const seenImports = new Set();
  const enqueue = (value, baseDir) => {
    const local = resolveLocalRef(value, (p) => byPath.has(p));
    if (local && !graph.has(local)) {
      graph.add(local);
      queue.push(local);
    }
  };
  // Join a relative candidate onto the referencing file's directory, so CSS
  // url() targets inside assets/ resolve against assets/ and not the root.
  const enqueueFrom = (value, baseDir) => {
    if (isExternalRef(value)) return;
    enqueue(posix.join(baseDir ?? '', value));
  };
  while (queue.length > 0) {
    const path = queue.shift();
    const ext = path.slice(path.lastIndexOf('.') + 1);
    if (ext === 'html') {
      for (const { attr, value } of extractHtmlRefs(readTextFile(rootDir, path) ?? '')) {
        for (const cand of htmlRefCandidates(value, attr)) enqueue(cand);
      }
    } else if (ext === 'css') {
      const cleaned = stripBlockComments(readTextFile(rootDir, path) ?? '');
      for (const { value } of extractCssRefs(cleaned)) {
        enqueueFrom(value, posix.dirname(path));
      }
    } else if (ext === 'js' || ext === 'mjs') {
      const js = readTextFile(rootDir, path) ?? '';
      for (const spec of extractStaticImports(js)) {
        if (!spec.startsWith('./') && !spec.startsWith('../')) continue;
        const resolved = posix.normalize(posix.join(posix.dirname(path), spec));
        if (byPath.has(resolved) && !seenImports.has(resolved)) {
          seenImports.add(resolved);
          enqueue(resolved);
        }
      }
    }
  }
  return graph;
}

// --- version / git helpers --------------------------------------------------

// Parse portal/games.json text (null when absent or invalid).
export function parseGamesJson(text) {
  if (text === null || text === undefined) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

// Bundle version for one game per DN-10: games.<game>.version. null when the
// games.json or the game entry is missing — callers fall back to '0.0.0'.
export function resolveVersionFromGamesJson(data, game) {
  const version = data?.games?.[game]?.version;
  return typeof version === 'string' && version.trim() !== '' ? version.trim() : null;
}

// Read portal/games.json from a repo root (null when absent or invalid).
export function readPortalGamesJson(repoRoot) {
  try {
    return parseGamesJson(readFileSync(join(repoRoot, 'portal', 'games.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Resolve the bundle version for a game: portal/games.json when present,
// else '0.0.0' (plan DN-10).
export function resolveVersion(repoRoot, game) {
  return resolveVersionFromGamesJson(readPortalGamesJson(repoRoot), game) ?? '0.0.0';
}

// HEAD sha of the repo containing `cwd`; null outside a git repo.
export function resolveGitSha(cwd) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

// --- formatting helpers -----------------------------------------------------

export function fmtKB(bytes) {
  return `${Math.round(bytes / 1024)} KB`;
}

export function fmtMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// CSS references that can request (after comment stripping): url() targets
// and @import targets (plan §14). Quoted strings elsewhere — content:,
// font names — are display data, not requests. A target is reported once
// even when @import url() matches both patterns.
export function extractCssRefs(css) {
  const cleaned = stripBlockComments(css);
  const out = [];
  const seen = new Set();
  const push = (attr, v) => {
    const value = (v ?? '').trim();
    if (value === '' || seen.has(value)) return;
    seen.add(value);
    out.push({ attr, value });
  };
  const urlRe = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;
  let m;
  while ((m = urlRe.exec(cleaned)) !== null) push('url', m[2]);
  const importRe = /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)/gi;
  while ((m = importRe.exec(cleaned)) !== null) push('import', m[2] ?? m[4]);
  return out;
}
