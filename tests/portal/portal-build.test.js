// Unit and end-to-end tests for the single-game portal build (bead
// mobgame-93405a3b): vite.portal.config.js — the DN-2 @portal/adapter alias,
// the DN-7 share/recorder/QR stub aliases, the strip + SDK injection HTML
// transform, and the DN-3 flatten to the bundle root — plus the
// scripts/portal-build.js CLI entry.
//
// Real builds run the same code paths into a temp --out dir, so release/
// stays owned by the developer loop (`npm run portal:build`). The synthetic
// mini game proves alias resolution end to end in a real Vite build without
// paying for Phaser; the water-sort run is the Phase 0 acceptance shape.

import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import {
  PORTAL_SDK_SCRIPTS,
  PORTAL_STUB_MODULES,
  REPO_ROOT,
  createPortalConfig,
  injectPortalSdk,
  inlineLevelsFetch,
  removePortalStripElements,
  stripSiteOnlyMarkup,
} from '../../vite.portal.config.js';

const ROOT = REPO_ROOT;
const CLI = join(ROOT, 'scripts', 'portal-build.js');
const SOURCE_HTML = readFileSync(join(ROOT, 'src/games/water-sort/index.html'), 'utf8');

const TMP_ROOT = mkdtempSync(join(tmpdir(), 'portal-build-test-'));
afterAll(() => {
  rmSync(TMP_ROOT, { recursive: true, force: true });
});

function aliasEntry(config, find) {
  return config.resolve.alias.find((a) => a.find === find);
}

function pluginByName(config, name) {
  return config.plugins.find((p) => p && p.name === name);
}

// Bundle assets of a built dir as one JS string.
function bundleJs(outDir) {
  const assets = join(outDir, 'assets');
  return readdirSync(assets)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(assets, f), 'utf8'))
    .join('\n');
}

// Bundled asset refs (script src, link href) must resolve INSIDE the bundle
// root: no root-absolute paths (base './') and no ../ escapes (the flatten
// moves index.html three levels up, so an unrewritten ../../../assets/… link
// would point outside release/<portal>/<game>/). Site <a> nav links are not
// asset refs — the strip bead owns those.
function expectBundledAssetRefsLocal(html) {
  for (const tag of html.matchAll(/<(script|link)\b[^>]*>/g)) {
    for (const attr of ['src', 'href']) {
      const m = tag[0].match(new RegExp(`\\b${attr}="([^"]+)"`));
      if (!m) continue;
      expect(m[1].startsWith('/'), `root-absolute ${attr}: ${m[1]}`).toBe(false);
      expect(m[1].startsWith('..'), `ref escapes bundle root: ${m[1]}`).toBe(false);
    }
  }
}

function expectSdkFirstInHead(html, portal) {
  const head = html.slice(html.indexOf('<head'));
  const sdkIdx = head.indexOf(`<script src="${PORTAL_SDK_SCRIPTS[portal]}"`);
  expect(sdkIdx).toBeGreaterThan(-1);
  expect(sdkIdx).toBeLessThan(head.indexOf('<meta'));
}

// --- config factory ---------------------------------------------------------

describe('createPortalConfig: build shape (DN-3)', () => {
  it('single input, relative base, release/<portal>/<game> outDir, no public dir', () => {
    const c = createPortalConfig({ game: 'water-sort', portal: 'crazygames' });
    expect(c.configFile).toBe(false);
    expect(c.root).toBe(ROOT);
    expect(c.base).toBe('./');
    expect(c.publicDir).toBe(false);
    expect(c.build.outDir).toBe(join('release', 'crazygames', 'water-sort'));
    expect(c.build.rollupOptions.input).toEqual({
      'water-sort': join(ROOT, 'src', 'games', 'water-sort', 'index.html'),
    });
  });

  it('defines VITE_PORTAL for the selected portal', () => {
    const c = createPortalConfig({ game: 'water-sort', portal: 'fake' });
    expect(c.define.VITE_PORTAL).toBe('"fake"');
    expect(c.define['import.meta.env.VITE_PORTAL']).toBe('"fake"');
  });

  it('honors a custom root and outDir (used by tests and later release tooling)', () => {
    const root = join(TMP_ROOT, 'shape-root');
    const entryDir = join(root, 'src', 'games', 'mini');
    mkdirSync(entryDir, { recursive: true });
    writeFileSync(join(entryDir, 'index.html'), '<!DOCTYPE html><html><head></head><body></body></html>\n');
    const c = createPortalConfig({ root, game: 'mini', portal: 'none', outDir: join(TMP_ROOT, 'shape-out') });
    expect(c.root).toBe(root);
    expect(c.build.rollupOptions.input).toEqual({ mini: join(root, 'src', 'games', 'mini', 'index.html') });
    expect(c.build.outDir).toBe(join(TMP_ROOT, 'shape-out'));
  });
});

describe('createPortalConfig: @portal/adapter alias (DN-2)', () => {
  for (const portal of ['none', 'fake', 'crazygames']) {
    it(`resolves @portal/adapter to the ${portal} adapter`, () => {
      const c = createPortalConfig({ game: 'water-sort', portal });
      expect(aliasEntry(c, '@portal/adapter').replacement).toBe(
        join(ROOT, 'src', 'portal', 'adapters', `${portal}.js`),
      );
    });
  }
});

describe('createPortalConfig: DN-7 stub aliases', () => {
  it('aliases the qrcode-generator package to the stub', () => {
    const c = createPortalConfig({ game: 'water-sort', portal: 'crazygames' });
    expect(aliasEntry(c, 'qrcode-generator').replacement).toBe(
      join(ROOT, 'src', 'portal', 'stubs', 'qrcode-generator.js'),
    );
  });

  it('redirects the four share/recorder modules at resolve time', () => {
    const c = createPortalConfig({ game: 'water-sort', portal: 'crazygames' });
    expect(PORTAL_STUB_MODULES).toEqual([
      'src/shared/share.js',
      'src/shared/gameplay-share.js',
      'src/shared/daily-share.js',
      'src/shared/recorder.js',
    ]);
    expect(pluginByName(c, 'portal-stub-aliases')).toBeTruthy();
    expect(pluginByName(c, 'portal-html-transform')).toBeTruthy();
    expect(pluginByName(c, 'flatten-portal-output')).toBeTruthy();
  });
});

describe('createPortalConfig: argument validation', () => {
  it('rejects missing game, missing portal and unknown games', () => {
    expect(() => createPortalConfig({})).toThrow(/--game/);
    expect(() => createPortalConfig({ game: 'water-sort' })).toThrow(/--portal/);
    expect(() => createPortalConfig({ game: 'no-such-game', portal: 'none' })).toThrow(/unknown game "no-such-game"/);
  });

  it('rejects a portal whose adapter does not exist yet (youtube arrives in Phase 2)', () => {
    expect(() => createPortalConfig({ game: 'water-sort', portal: 'youtube' }))
      .toThrow(/no adapter for portal "youtube"/);
  });
});

// --- HTML transform ---------------------------------------------------------

describe('stripSiteOnlyMarkup (HTML half of portalStrip)', () => {
  it('removes the PWA manifest link, apple/OG/twitter meta and the SW registration script', () => {
    const out = stripSiteOnlyMarkup(SOURCE_HTML);
    expect(out).not.toMatch(/rel=["']manifest["']/);
    expect(out).not.toContain('/manifest.json');
    expect(out).not.toMatch(/apple-mobile-web-app/);
    expect(out).not.toMatch(/property=["']og:/);
    expect(out).not.toMatch(/name=["']twitter:/);
    expect(out).not.toMatch(/serviceWorker/);
    expect(out).not.toContain('/sw.js');
  });

  it('keeps viewport, title, stylesheets and the game module script', () => {
    const out = stripSiteOnlyMarkup(SOURCE_HTML);
    expect(out).toContain('name="viewport"');
    expect(out).toContain('<title>Water Sort');
    expect(out).toContain('name="theme-color"');
    expect(out).toContain('../../styles/reset.css');
    expect(out).toMatch(/<script type="module" src="game\.js"><\/script>/);
  });
});

describe('removePortalStripElements (data-portal-strip, bead mobgame-87af068f)', () => {
  it('removes marked elements whole, including their children', () => {
    const html = [
      '<body>',
      '<a href="../../" class="back-link" aria-label="Back to games" data-portal-strip><span aria-hidden="true">&larr;</span> Back</a>',
      '<h1>Game</h1>',
      '<button id="btn-share" aria-label="Share this puzzle" data-portal-strip><span aria-hidden="true">🔗</span></button>',
      '<button id="btn-settings">Settings</button>',
      '</body>',
    ].join('\n');
    const out = removePortalStripElements(html);
    expect(out).not.toContain('back-link');
    expect(out).not.toContain('btn-share');
    expect(out).not.toContain('data-portal-strip');
    expect(out).toContain('<h1>Game</h1>');
    expect(out).toContain('<button id="btn-settings">Settings</button>');
  });

  it('removes marked void elements as bare tags and leaves unmarked siblings', () => {
    const html = '<body><img src="./icon.png" data-portal-strip><span>keep</span><br><p data-portal-strip>x</p></body>';
    const out = removePortalStripElements(html);
    expect(out).not.toContain('img');
    expect(out).not.toContain('<p');
    expect(out).toContain('<span>keep</span>');
    expect(out).toContain('<br>');
  });

  it('keeps malformed markup (no closing tag) rather than truncating the page', () => {
    const html = '<body><div data-portal-strip>unclosed<span>after</span></body>';
    expect(removePortalStripElements(html)).toBe(html);
  });

  it('removes the marked elements from the real water-sort page (site links and share button)', () => {
    const out = removePortalStripElements(SOURCE_HTML);
    expect(out).not.toMatch(/back-link|btn-share/);
    expect(out).toContain('btn-sound');
    expect(out).toContain('btn-settings');
  });
});

describe('inlineLevelsFetch (levels.json as a module import, bead mobgame-87af068f)', () => {
  it('replaces fetch(LEVELS_URL) with a bundled-data Response shim and nulls on absence', () => {
    const game = [
      "const LEVELS_URL = './levels.json';",
      'async loadLevels() {',
      '  const response = await fetch(LEVELS_URL);',
      '  this.levels = await response.json();',
      '}',
    ].join('\n');
    const out = inlineLevelsFetch(game);
    expect(out).not.toBeNull();
    expect(out.code).toContain("import __PORTAL_LEVELS__ from './levels.json';");
    expect(out.code).not.toContain('fetch(LEVELS_URL)');
    expect(out.code).toContain('__PORTAL_LEVELS_RESPONSE__;');
    // The loader body is untouched: response.json() keeps working.
    expect(out.code).toContain('this.levels = await response.json();');
    expect(inlineLevelsFetch('const unrelated = 1;')).toBeNull();
  });

  it('replaces every occurrence (multi-fetch entry)', () => {
    const out = inlineLevelsFetch('a = fetch(LEVELS_URL); b = fetch(LEVELS_URL);');
    expect(out.code.match(/__PORTAL_LEVELS_RESPONSE__/g)).toHaveLength(3); // 1 def + 2 uses
  });
});

describe('injectPortalSdk', () => {
  it('injects the crazygames SDK script as the FIRST element in <head>', () => {
    const out = injectPortalSdk(stripSiteOnlyMarkup(SOURCE_HTML), 'crazygames');
    expectSdkFirstInHead(out, 'crazygames');
  });

  it('injects nothing for none/fake', () => {
    for (const portal of ['none', 'fake']) {
      expect(injectPortalSdk(SOURCE_HTML, portal)).toBe(SOURCE_HTML);
    }
  });
});

// --- DN-7 stub modules ------------------------------------------------------

describe('DN-7 stubs: same export names and types as the real modules', () => {
  it.each([
    ['../../src/portal/stubs/share.js', '../../src/shared/share.js'],
    ['../../src/portal/stubs/gameplay-share.js', '../../src/shared/gameplay-share.js'],
    ['../../src/portal/stubs/daily-share.js', '../../src/shared/daily-share.js'],
    ['../../src/portal/stubs/recorder.js', '../../src/shared/recorder.js'],
  ])('%s', async (stubSpec, realSpec) => {
    const real = await import(realSpec);
    const stub = await import(stubSpec);
    for (const key of Object.keys(real)) {
      expect(stub, `stub is missing export "${key}"`).toHaveProperty(key);
      expect(typeof stub[key], `export "${key}" changed type`).toBe(typeof real[key]);
    }
  });

  it('share actions resolve without doing anything', async () => {
    const stub = await import('../../src/portal/stubs/share.js');
    await expect(stub.quickShare({ text: 'nope' })).resolves.toBe(false);
    await expect(stub.showShareOverlay({})).resolves.toBe(false);
    expect(stub.getAvailablePlatforms()).toEqual([]);
    expect(stub.generateShareText()).toBe('portal-stub:share-text');

    const gameplay = await import('../../src/portal/stubs/gameplay-share.js');
    const recorder = gameplay.createSolveRecorder({ canvas: {}, gameName: 'water-sort' });
    expect(recorder.isCapturing()).toBe(false);
    await expect(recorder.start()).resolves.toBe(false);
    await expect(recorder.shareSolve({})).resolves.toBeNull();
    recorder.stop();
  });

  it('qrcode-generator stub keeps the package factory shape', async () => {
    const mod = await import('../../src/portal/stubs/qrcode-generator.js');
    expect(typeof mod.default).toBe('function');
    const qr = mod.default();
    qr.addData('hello');
    qr.make();
    expect(qr.getModuleCount()).toBe(0);
    expect(qr.isDark(0, 0)).toBe(false);
    expect(qr.createDataURL()).toBe('');
    expect(mod.default.stringToBytes('AB')).toEqual([65, 66]);
  });
});

// --- end-to-end builds ------------------------------------------------------

// Synthetic one-module game: proves alias resolution, flatten, strip and SDK
// injection in a real Vite build without paying for Phaser.
function makeMiniRoot() {
  const root = join(TMP_ROOT, 'mini');
  mkdirSync(join(root, 'src/games/mini'), { recursive: true });
  mkdirSync(join(root, 'src/styles'), { recursive: true });
  mkdirSync(join(root, 'src/shared'), { recursive: true });
  writeFileSync(join(root, 'src/styles/site.css'), '.mini { color: red; }\n');
  // Stand-in for the real share module: its marker must NOT reach the bundle
  // (the stub redirect swaps this module for src/portal/stubs/share.js).
  writeFileSync(
    join(root, 'src/shared/share.js'),
    'export function generateShareText() { return "portal-real:share-text"; }\n'
      + 'export default { generateShareText };\n',
  );
  writeFileSync(join(root, 'src/games/mini/levels.json'), '{"levels":[1]}\n');
  writeFileSync(
    join(root, 'src/games/mini/main.js'),
    [
      "import adapter from '@portal/adapter';",
      "import { generateShareText } from '../../shared/share.js';",
      "globalThis.__miniProbe = { caps: adapter.capabilities, initFn: adapter.init, stubText: generateShareText() };",
      // Same levels-loading shape as the real games: the portal build must
      // inline this fetch into a bundled JSON import (bead mobgame-87af068f).
      "const LEVELS_URL = './levels.json';",
      'fetch(LEVELS_URL).then((r) => r.json()).then((d) => { globalThis.__miniLevels = d; });',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(root, 'src/games/mini/index.html'),
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Mini Portal Fixture</title>
  <link rel="manifest" href="/manifest.json">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta property="og:title" content="Mini">
  <meta property="og:image" content="https://example.com/og.png">
  <meta name="twitter:card" content="summary">
  <link rel="stylesheet" href="../../styles/site.css">
</head>
<body>
  <a href="../" class="back-link" aria-label="Back to games" data-portal-strip>Back</a>
  <div id="app"></div>
  <button id="btn-share" aria-label="Share this puzzle" data-portal-strip>Share</button>
  <script type="module" src="main.js"></script>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js');
    }
  </script>
</body>
</html>
`,
  );
  return root;
}

describe('portal build end-to-end: mini game with the crazygames adapter', () => {
  it('lands index.html at the bundle root with the adapter and stubs aliased in', async () => {
    const root = makeMiniRoot();
    const outDir = join(TMP_ROOT, 'mini-out');
    await build(createPortalConfig({ root, game: 'mini', portal: 'crazygames', outDir }));

    // DN-3: index.html AT the bundle root, no src/ tree left behind, and the
    // runtime levels.json copied beside it.
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(existsSync(join(outDir, 'src'))).toBe(false);
    expect(readFileSync(join(outDir, 'levels.json'), 'utf8')).toContain('"levels"');

    // The ../../styles link resolved and was bundled.
    expect(readdirSync(join(outDir, 'assets')).some((f) => f.endsWith('.css'))).toBe(true);

    // Only relative asset URLs, SDK script first in <head>.
    expectBundledAssetRefsLocal(html);
    expectSdkFirstInHead(html, 'crazygames');

    // Site-only markup stripped, including data-portal-strip elements
    // (bead mobgame-87af068f): no Back link, no share button, no attribute.
    expect(html).not.toContain('manifest.json');
    expect(html).not.toMatch(/serviceWorker|apple-mobile-web-app|og:|twitter:/);
    expect(html).not.toContain('data-portal-strip');
    expect(html).not.toMatch(/back-link|btn-share/);

    // DN-2: the crazygames adapter entered the graph, the fake one did not.
    const js = bundleJs(outDir);
    expect(js).toContain('CrazyGames');
    expect(js).not.toContain('scriptAdOutcomes');

    // DN-7: share.js resolved to the stub, not the synthetic real module.
    expect(js).toContain('portal-stub:share-text');
    expect(js).not.toContain('portal-real:share-text');

    // levels.json inlined as a module import: the data object is in the
    // chunk, no levels.json fetch literal remains (bead mobgame-87af068f).
    expect(js).toMatch(/\{levels:/);
    expect(js).not.toContain('levels.json');
  }, 120_000);
});

describe('portal-build CLI: water-sort crazygames (Phase 0 acceptance shape)', () => {
  it('builds the real game into a bundle-root index.html with stubs aliased in', () => {
    const outDir = join(TMP_ROOT, 'water-sort-out');
    const r = spawnSync(
      'node',
      [CLI, '--game', 'water-sort', '--portal', 'crazygames', '--out', outDir],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(r.status).toBe(0);

    const html = readFileSync(join(outDir, 'index.html'), 'utf8'); // bundle root, not src/games/…
    expect(existsSync(join(outDir, 'src'))).toBe(false);
    expect(existsSync(join(outDir, 'levels.json'))).toBe(true);
    expectBundledAssetRefsLocal(html);
    expectSdkFirstInHead(html, 'crazygames');
    expect(html).not.toContain('manifest.json');
    expect(html).not.toMatch(/serviceWorker|apple-mobile-web-app|og:|twitter:/);
    // data-portal-strip: the real Back link and share button are gone
    // (bead mobgame-87af068f) while the source carries them.
    expect(SOURCE_HTML).toContain('data-portal-strip');
    expect(html).not.toContain('data-portal-strip');
    expect(html).not.toMatch(/back-link|btn-share/);

    // DN-7 on the real game graph: the share stub's marker is in, the real
    // share module's platform deep-links and the recorder's muxer are out.
    const js = bundleJs(outDir);
    expect(js).toContain('portal-stub:share-text');
    expect(js).not.toContain('tiktok://');
    expect(js).not.toContain('ArrayBufferTarget');
    // No clipboard, no levels fetch, no share API on the real graph either.
    expect(js).not.toMatch(/navigator\.share|clipboard\.writeText|qrcode/);
    expect(js).not.toContain('levels.json');
    // The inlined data is there: the first curated level id (levels.json).
    expect(js).toContain('"ws-');
  }, 240_000);

  it('exits 2 with a named cause for unknown portal, unknown game, adapter-less portal', () => {
    const cases = [
      ['bogus', 'water-sort', /unknown portal "bogus"/],
      ['crazygames', 'no-such-game', /unknown game "no-such-game"/],
      ['youtube', 'water-sort', /no adapter for portal "youtube"/],
    ];
    for (const [portal, game, pattern] of cases) {
      const r = spawnSync(
        'node',
        [CLI, '--game', game, '--portal', portal, '--out', join(TMP_ROOT, 'unused')],
        { cwd: ROOT, encoding: 'utf8' },
      );
      expect(r.status, `${game}/${portal} should exit 2`).toBe(2);
      expect(r.stderr).toMatch(pattern);
    }
  });
});
