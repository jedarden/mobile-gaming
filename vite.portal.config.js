// Single-game portal build configuration (plan §6.4 DN-2/DN-3, §9 Phase 0;
// bead mobgame-93405a3b).
//
// Consumed programmatically by scripts/portal-build.js via
// createPortalConfig({ game, portal, [root], [outDir] }); deliberately not
// usable as a `vite --config` file — the game/portal pair is a build-time
// argument, not a config-file global.
//
// Layout (DN-3): root = repo, single input src/games/<game>/index.html (the
// game's ../../styles/*.css links must resolve), base './', outDir
// release/<portal>/<game>. The flatten plugin then moves the emitted
// src/games/<game>/index.html to the bundle root and copies the game's
// runtime files (levels.json) beside it — the same shape as the site's
// flattenSrcOutput(), minus everything site-specific.
//
// publicDir: false — the site public/ holds sw.js, manifest.json, og/,
// _headers and _redirects, none of which a portal bundle may ship; the
// game's runtime files are copied explicitly instead.
//
// HTML transform: strips site-only markup (PWA manifest link,
// apple-mobile-web-app meta, OG/twitter meta, inline service-worker
// registration — the HTML half of portalStrip()) and every element marked
// data-portal-strip (site-only UI: the Back link and share buttons — bead
// mobgame-87af068f), then injects the portal SDK <script> as the FIRST
// element in <head> and portal-only body selection rules.
//
// Aliases (DN-2/DN-7): '@portal/adapter' resolves to
// src/portal/adapters/<portal>.js so exactly one adapter enters the graph;
// the share/recorder/QR modules resolve to no-op stubs in src/portal/stubs/.

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

// Portal SDK loader script per portal, injected as the first element of
// <head>. Portals without an entry get no injection (none/fake; poki and
// gamepix until their adapters exist). URLs must stay in sync with the
// PORTAL_SDKS table in scripts/portal-lib.js (checker rules sdk-missing and
// sdk-foreign match on these).
export const PORTAL_SDK_SCRIPTS = {
  crazygames: 'https://sdk.crazygames.com/crazygames-sdk-v3.js',
  youtube: 'https://www.youtube.com/game_api/v1',
};

// DN-7: modules no-op'd in portal builds. The real modules would pull the
// Web Share API, MediaRecorder, mp4-muxer and the QR encoder into the
// bundle. Keyed by repo-relative path; matched on resolved ids, so any
// importer depth ('../../shared/share.js', './share.js') redirects.
export const PORTAL_STUB_MODULES = [
  'src/shared/share.js',
  'src/shared/gameplay-share.js',
  'src/shared/daily-share.js',
  'src/shared/recorder.js',
];

// Bare packages stubbed like the modules above.
export const PORTAL_STUB_PACKAGES = ['qrcode-generator'];

// Files each game fetches at runtime from its bundle root; copied next to
// the flattened index.html (Vite only copies imported assets, and levels.json
// is fetched by URL).
export const GAME_RUNTIME_FILES = ['levels.json'];

const stubPathFor = (relOrPkg) => {
  const base = relOrPkg.split('/').pop();
  return join(REPO_ROOT, 'src', 'portal', 'stubs', base.endsWith('.js') ? base : `${base}.js`);
};

// --- plugins ----------------------------------------------------------------

// DN-7 module redirects. resolve.alias cannot express these: it matches raw
// import specifiers, while the real module is reached through relative
// specifiers that differ per importer depth. Resolve the specifier normally,
// then swap the id when it lands on a stubbed module.
function portalStubAliases() {
  const stubbed = new Map(
    PORTAL_STUB_MODULES.map((rel) => [rel, stubPathFor(rel)]),
  );
  return {
    name: 'portal-stub-aliases',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!importer) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (!resolved) return null;
      const id = resolved.id.replaceAll('\\', '/');
      for (const [rel, stub] of stubbed) {
        if (id.endsWith(`/${rel}`)) return { id: stub };
      }
      return null;
    },
  };
}

// Site-only markup that must not reach a portal bundle (plan §9 Phase 0:
// the HTML half of portalStrip()). Order-independent attribute matching;
// commented-out markup is left alone — it cannot ship in a minified bundle.
const SITE_ONLY_MARKUP_RE = [
  /<link\b[^>]*\brel=["']manifest["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname=["']apple-mobile-web-app[^"']*["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bproperty=["']og:[^"']*["'][^>]*>\s*/gi,
  /<meta\b[^>]*\bname=["']twitter:[^"']*["'][^>]*>\s*/gi,
];

export function stripSiteOnlyMarkup(html) {
  let out = html;
  for (const re of SITE_ONLY_MARKUP_RE) out = out.replace(re, '');
  // Inline service-worker registration: any src-less <script> whose body
  // references serviceWorker goes; external module scripts are untouched.
  out = out.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (whole, attrs, body) => (
    /\bsrc\s*=/i.test(attrs) || !/serviceWorker/i.test(body) ? whole : ''
  ));
  return out;
}

// HTML void elements: a data-portal-strip on one removes just the tag.
const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

// Elements marked data-portal-strip are site-only UI (the Back link, the
// header share button, the daily-share button) and must not reach a portal
// bundle — portals ban external navigation links and share surfaces (plan
// §6.4, bead mobgame-87af068f). The attribute is inert on the site: no site
// CSS or JS reads it.
//
// A marked element is removed whole (open tag through its closer). Marked
// elements must not nest their own tag name — true for every current use
// (<a>…<span>…</span></a>, <button>…<span>…</span></button>); on a missing
// closer the original markup is kept rather than corrupting the page.
// Commented-out markup is not special-cased: it cannot ship in a minified
// bundle and no commented element carries the attribute today.
export function removePortalStripElements(html) {
  const out = [];
  const openRe = /<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*\bdata-portal-strip\b[^>]*>/g;
  let last = 0;
  let m;
  while ((m = openRe.exec(html)) !== null) {
    const [open, tag] = m;
    out.push(html.slice(last, m.index));
    const name = tag.toLowerCase();
    if (VOID_ELEMENTS.has(name)) {
      last = openRe.lastIndex;
      continue;
    }
    const closerRe = new RegExp(`</${name}\\s*>`, 'i');
    const rest = html.slice(openRe.lastIndex);
    const closer = closerRe.exec(rest);
    if (!closer) {
      // Malformed: keep the open tag and continue scanning after it.
      out.push(open);
      last = openRe.lastIndex;
      continue;
    }
    last = openRe.lastIndex + closer.index + closer[0].length;
  }
  out.push(html.slice(last));
  return out.join('');
}

export function injectPortalSdk(html, portal) {
  const src = PORTAL_SDK_SCRIPTS[portal];
  if (!src) return html;
  const tag = `<script src="${src}"></script>`;
  // FIRST element in <head>: portals load the SDK before any game code.
  return html.replace(/<head\b[^>]*>/i, (open) => `${open}\n  ${tag}`);
}

const PORTAL_SELECTION_STYLE = `<style>
  body {
    -webkit-user-select: none;
    -moz-user-select: none;
    -ms-user-select: none;
    user-select: none;
  }
</style>`;

export function injectPortalSelectionStyle(html) {
  return html.replace(/<\/head\s*>/i, (close) => `${PORTAL_SELECTION_STYLE}\n${close}`);
}

function portalHtmlTransform({ portal }) {
  return {
    name: 'portal-html-transform',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return injectPortalSelectionStyle(
          injectPortalSdk(removePortalStripElements(stripSiteOnlyMarkup(html)), portal),
        );
      },
    },
  };
}

// DN-3 flatten: the emitted HTML lands at <outDir>/src/games/<game>/index.html
// because the input lives under src/games/ (root = repo, so ../../styles links
// resolve). Move it to the bundle root, drop the empty src/ tree, and copy the
// game's runtime fetches beside it.
//
// base './' makes Vite compute asset URLs relative to that emitted depth
// (../../../assets/…). The site's flatten gets away with a plain move only
// because its default base '/' emits root-absolute URLs; here the move must
// collapse the ../ chain onto the bundle-root assets/ dir or the page would
// resolve its bundle outside release/<portal>/<game>/.
function flattenPortalOutput({ game, runtimeFiles = GAME_RUNTIME_FILES }) {
  let outDir = '';
  let root = '';
  return {
    name: 'flatten-portal-output',
    configResolved(config) {
      root = config.root;
      outDir = isAbsolute(config.build.outDir)
        ? config.build.outDir
        : resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const emitted = join(outDir, 'src', 'games', game, 'index.html');
      if (existsSync(emitted)) {
        const html = readFileSync(emitted, 'utf8')
          .replace(/(?:\.\.\/)+assets\//g, './assets/');
        mkdirSync(outDir, { recursive: true });
        writeFileSync(join(outDir, 'index.html'), html);
        rmSync(emitted);
      }
      rmSync(join(outDir, 'src'), { recursive: true, force: true });

      const srcGame = join(root, 'src', 'games', game);
      for (const name of runtimeFiles) {
        const file = join(srcGame, name);
        if (existsSync(file)) copyFileSync(file, join(outDir, name));
      }
    },
  };
}

// Levels data inlining (plan §6.4 "inline levels.json as a module import in
// portal builds", bead mobgame-87af068f). Portals ban runtime data fetches —
// YouTube's CSP keeps connect-src at 'self' and remote level fetching is
// banned outright — while the site build keeps fetching levels.json.
//
// Every game entry loads levels with exactly `fetch(LEVELS_URL)` and reads
// `.json()` off the awaited result. The transform swaps that one call for a
// Response-shaped shim around a static JSON import, so each game's
// loadLevels() body (try/catch, fallback) is untouched and the entry chunk
// carries the parsed data with no `levels.json` fetch literal left in the
// bundle.
const LEVELS_FETCH_TOKEN = 'fetch(LEVELS_URL)';

export function inlineLevelsFetch(code) {
  if (!code.includes(LEVELS_FETCH_TOKEN)) return null;
  return {
    code: [
      "import __PORTAL_LEVELS__ from './levels.json';",
      'const __PORTAL_LEVELS_RESPONSE__ = { json: () => Promise.resolve(__PORTAL_LEVELS__) };',
      code.replaceAll(LEVELS_FETCH_TOKEN, '__PORTAL_LEVELS_RESPONSE__'),
    ].join('\n'),
    map: null,
  };
}

function portalInlineLevels({ game }) {
  const dirNeedle = `/src/games/${game}/`;
  return {
    name: 'portal-inline-levels',
    enforce: 'pre',
    transform(code, id) {
      const path = id.split('?')[0].replaceAll('\\', '/');
      if (!path.includes(dirNeedle)) return null;
      return inlineLevelsFetch(code);
    },
  };
}

// --- config factory ---------------------------------------------------------

export function createPortalConfig({ game, portal, root, outDir } = {}) {
  if (!game) throw new Error('portal build: --game <name> is required');
  if (!portal) throw new Error('portal build: --portal <id> is required');

  const configRoot = root ?? REPO_ROOT;
  const entry = join(configRoot, 'src', 'games', game, 'index.html');
  if (!existsSync(entry)) {
    throw new Error(`portal build: unknown game "${game}" (no ${entry})`);
  }
  const adapter = join(REPO_ROOT, 'src', 'portal', 'adapters', `${portal}.js`);
  if (!existsSync(adapter)) {
    throw new Error(`portal build: no adapter for portal "${portal}" (expected ${adapter})`);
  }

  return {
    // Never let build() also load the site's vite.config.js: its multi-entry
    // input and flattenSrcOutput plugin are site-specific and would pollute
    // the portal bundle (version.json, every game's levels.json, hub copy).
    configFile: false,
    root: configRoot,
    base: './',
    publicDir: false,
    define: {
      VITE_PORTAL: JSON.stringify(portal),
      'import.meta.env.VITE_PORTAL': JSON.stringify(portal),
    },
    resolve: {
      alias: [
        // DN-2: exactly one adapter module enters the graph.
        { find: '@portal/adapter', replacement: adapter },
        ...PORTAL_STUB_PACKAGES.map((pkg) => ({
          find: pkg,
          replacement: stubPathFor(pkg),
        })),
      ],
    },
    build: {
      outDir: outDir ?? join('release', portal, game),
      emptyOutDir: true,
      // Parity with the site build; the CI bundle gate enforces the budget.
      chunkSizeWarningLimit: 3000,
      rollupOptions: {
        input: {
          [game]: entry,
        },
      },
    },
    plugins: [
      portalStubAliases(),
      portalInlineLevels({ game }),
      portalHtmlTransform({ portal }),
      flattenPortalOutput({ game }),
    ],
  };
}

export default createPortalConfig;
