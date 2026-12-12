#!/usr/bin/env node
// Phase 0 portal smoke: exercise the release bundle and the real CrazyGames
// SDK on localhost. Artifacts are retained under ignored release/.portal-smoke/.
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';
import { createPortalConfig } from '../vite.portal.config.js';
import { solve } from '../tests/solvers/water-sort-solver.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const CRAZYGAMES_SCREENSHOT_VIEWPORTS = [
  { width: 907, height: 510 },
  { width: 1216, height: 684 },
  { width: 1077, height: 606 },
  { width: 821, height: 462 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
  { width: 1536, height: 864 },
  { width: 1280, height: 720 },
  { width: 800, height: 450 },
  { width: 1080, height: 607 },
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
};

export function parseArgs(argv) {
  const args = { game: null, portal: null, adapter: null, blockSdk: false, json: false, screenshots: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--game' || arg === '--portal' || arg === '--adapter') {
      args[arg.slice(2)] = argv[++i];
    } else if (arg === '--block-sdk') args.blockSdk = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--screenshots') args.screenshots = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!args.game || !args.portal) throw new Error('--game and --portal are required');
  if (!/^[a-z0-9-]+$/.test(args.game) || !/^[a-z0-9-]+$/.test(args.portal)) {
    throw new Error('game and portal must be lowercase names');
  }
  if (args.adapter && args.adapter !== 'fake') throw new Error('only --adapter fake is supported');
  if (args.blockSdk && (args.portal !== 'crazygames' || args.adapter)) {
    throw new Error('--block-sdk requires the real crazygames adapter');
  }
  return args;
}

async function inspectViewport(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.game-container');
    if (!root) return { scrollbars: ['.game-container is missing'], clipped: [], canvasIssues: [] };

    const candidates = [root, ...root.querySelectorAll('*')];
    const clipped = candidates.flatMap((element) => {
      // The level strip deliberately scrolls its dots horizontally. Its
      // scrollable contents may extend beyond the strip, but the strip itself
      // must remain inside the iframe.
      if (element !== root && element.closest('.mg-level-nav')) return [];
      const style = globalThis.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || element.getAttribute('aria-hidden') === 'true') {
        return [];
      }
      const rect = element.getBoundingClientRect();
      if (!rect.width && !rect.height) return [];
      const outside = rect.left < -1 || rect.top < -1 || rect.right > globalThis.innerWidth + 1 || rect.bottom > globalThis.innerHeight + 1;
      return outside ? [{ selector: element.id ? `#${element.id}` : `.${element.className || element.tagName.toLowerCase()}`, rect: {
        left: Math.round(rect.left * 100) / 100,
        top: Math.round(rect.top * 100) / 100,
        right: Math.round(rect.right * 100) / 100,
        bottom: Math.round(rect.bottom * 100) / 100,
      } }] : [];
    });

    const scrollbars = [];
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
        document.body.scrollWidth > document.body.clientWidth + 1) scrollbars.push('horizontal');
    if (document.documentElement.scrollHeight > document.documentElement.clientHeight + 1 ||
        document.body.scrollHeight > document.body.clientHeight + 1) scrollbars.push('vertical');
    const canvases = [...document.querySelectorAll('canvas')];
    const canvasIssues = [];
    if (canvases.length !== 1) canvasIssues.push(`expected one canvas, found ${canvases.length}`);
    const gameCanvas = document.querySelector('#game-canvas');
    if (!gameCanvas || gameCanvas.width <= 0 || gameCanvas.height <= 0) {
      canvasIssues.push('#game-canvas is not a live canvas');
    }
    return { scrollbars, clipped, canvasIssues };
  });
}

function staticServer(root) {
  const server = createServer((request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { response.writeHead(400).end(); return; }
    const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (file !== root && !file.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end(); return;
    }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      response.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
      createReadStream(file).pipe(response);
    } catch { response.writeHead(404).end(); }
  });
  return server;
}

export function harHosts(har) {
  return [...new Set(har.log.entries.map(({ request }) => new URL(request.url).hostname))].sort();
}

export function assessCallLog(log, { blockSdk = false, fake = false } = {}) {
  const errors = [];
  const methods = log.map((entry) => entry.method);
  const init = methods.indexOf('init');
  const loadStart = methods.indexOf('loadingStart');
  const stop = methods.indexOf('loadingStop');
  const start = methods.indexOf('gameplayStart');
  if (init < 0 || loadStart < init || stop < loadStart || start < init) {
    errors.push('init, loadingStart, loadingStop and gameplayStart are out of order');
  }
  const midgame = log.filter((entry) => entry.method === 'requestAd' && entry.args?.[0] === 'midgame');
  if (blockSdk) {
    if (!log.some((entry) => entry.method === 'portal_error' && entry.args?.[0]?.stage === 'init')) {
      errors.push('missing portal_error at init');
    }
    if (midgame.length) errors.push('SDK ad requested while blocked');
  } else if (!fake && midgame.length !== 1) {
    errors.push(`expected one real SDK midgame request after level 3, saw ${midgame.length}`);
  }
  return errors;
}

async function playLevel(page, index) {
  await page.waitForFunction((wanted) => {
    const game = window.__wsGame;
    return game?.currentLevelIndex === wanted && game.state?.status === 'playing' && !game.animating;
  }, index, { timeout: 15_000 });
  const state = await page.evaluate(() => {
    const { state: current } = window.__wsGame;
    return { tubes: current.tubes.map((tube) => [...tube.segments]), maxSegments: current.maxSegments };
  });
  const moves = solve(state);
  if (!moves?.length) throw new Error(`level ${index + 1} has no nonempty solution`);
  for (const [from, to] of moves) {
    await page.evaluate(([source, destination]) => {
      window.__wsGame.handleTubeTap(source);
      window.__wsGame.handleTubeTap(destination);
    }, [from, to]);
    await page.waitForFunction(() => !window.__wsGame.animating, null, { timeout: 15_000 });
  }
  await page.waitForFunction(() => {
    const game = window.__wsGame;
    return game?.state?.status === 'won' && game.retryOverlay?.isVisible && game.retryOverlay.resultType === 'win';
  }, null, { timeout: 15_000 });
  return moves.length;
}

async function run(args) {
  const bundlePortal = args.adapter === 'fake' ? 'fake' : args.portal;
  const bundle = join(ROOT, 'release', bundlePortal, args.game);
  if (args.adapter === 'fake') {
    // The adapter is selected at build time. Build a separate ignored bundle
    // for the fake oracle; never mutate the real portal release being checked.
    try {
      const config = createPortalConfig({ game: args.game, portal: 'fake', outDir: bundle });
      config.logLevel = 'silent';
      await build(config);
    } catch (cause) {
      return { exit: 2, error: `fake adapter build failed: ${cause.message}` };
    }
  }
  if (!existsSync(join(bundle, 'index.html'))) {
    return { exit: 2, error: `bundle missing: ${relative(ROOT, bundle)}; run portal:build first` };
  }
  if (args.game !== 'water-sort') return { exit: 2, error: `no smoke driver for ${args.game}` };

  const artifactRoot = join(ROOT, 'release', '.portal-smoke');
  mkdirSync(artifactRoot, { recursive: true });
  const artifactDir = mkdtempSync(join(artifactRoot, `${bundlePortal}-${args.game}-`));
  const harPath = join(artifactDir, 'network.har');
  const server = staticServer(bundle);
  let browser, context, page;
  const consoleOutput = [];
  const requestFailures = [];
  const timings = {};
  let sdkResponse = null;
  const started = Date.now();
  let exit = 1;
  let error = null;
  let callLog = [];
  let events = [];
  let levelResults = [];
  const screenshots = [];
  const viewportChecks = [];
  let sdkEnvironment = null;
  let navigationStarted = 0;
  try {
    await new Promise((ok, fail) => server.once('error', fail).listen(0, ok));
    const launch = { headless: true };
    if (process.env.PORTAL_SMOKE_CHROMIUM) launch.executablePath = process.env.PORTAL_SMOKE_CHROMIUM;
    try { browser = await chromium.launch(launch); }
    catch (cause) {
      return { exit: 2, error: `Chromium unavailable: ${cause.message}`, artifactDir };
    }
    context = await browser.newContext({ recordHar: { path: harPath, mode: 'full', content: 'omit' } });
    page = await context.newPage();
    page.on('console', (message) => consoleOutput.push({ type: message.type(), text: message.text() }));
    page.on('pageerror', (cause) => consoleOutput.push({ type: 'pageerror', text: cause.message }));
    page.on('requestfailed', (request) => requestFailures.push({ url: request.url(), error: request.failure()?.errorText }));
    page.on('response', (response) => {
      if (new URL(response.url()).hostname === 'sdk.crazygames.com') sdkResponse = response.status();
    });
    if (args.blockSdk) await page.route('**/sdk.crazygames.com/**', (route) => route.abort('failed'));
    const url = `http://localhost:${server.address().port}/?mgTrace=1`;
    navigationStarted = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    if (args.blockSdk) {
      await page.waitForFunction(() => window.__mgPortalLog?.some(
        (entry) => entry.method === 'portal_error' && entry.args?.[0]?.stage === 'init',
      ), null, { timeout: 5_000 });
      timings.fallbackMs = Date.now() - navigationStarted;
    }
    await page.waitForFunction(() => window.__wsGame?.state?.status === 'playing', null, { timeout: 15_000 });
    timings.bootMs = Date.now() - started;
    if (args.screenshots) {
      const screenshotDir = join(ROOT, 'test-results', 'portal-smoke', `${args.game}-${args.portal}`);
      mkdirSync(screenshotDir, { recursive: true });
      const originalViewport = page.viewportSize();
      const viewportProblems = [];
      for (const viewport of CRAZYGAMES_SCREENSHOT_VIEWPORTS) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(100);
        const check = await inspectViewport(page);
        const screenshotPath = join(screenshotDir, `${viewport.width}x${viewport.height}.png`);
        await page.screenshot({ path: screenshotPath });
        const result = { ...viewport, ...check, path: relative(ROOT, screenshotPath) };
        screenshots.push(result);
        viewportChecks.push(result);
        if (check.scrollbars.length || check.clipped.length || check.canvasIssues.length) {
          viewportProblems.push(`${viewport.width}x${viewport.height}: ${[
            ...check.scrollbars.map((kind) => `${kind} scrollbar`),
            ...check.clipped.map(({ selector, rect }) => `${selector} clipped (${JSON.stringify(rect)})`),
            ...check.canvasIssues,
          ].join(', ')}`);
        }
      }
      if (originalViewport) await page.setViewportSize(originalViewport);
      if (viewportProblems.length) throw new Error(`viewport fit failed: ${viewportProblems.join('; ')}`);
    }
    if (args.portal === 'crazygames' && !args.adapter && !args.blockSdk) {
      if (sdkResponse !== 200) {
        exit = 2;
        throw new Error(`CrazyGames SDK unreachable (HTTP ${sdkResponse ?? 'no response'})`);
      }
      const hook = await page.evaluate(() => {
        const sdk = window.CrazyGames?.SDK;
        if (typeof sdk?.ad?.requestAd !== 'function') return { hooked: false, environment: sdk?.environment ?? null };
        const original = sdk.ad.requestAd;
        sdk.ad.requestAd = function (...args) {
          window.__mgPortalLog.push({ method: 'requestAd', args: [args[0]], source: 'sdk' });
          return original.apply(this, args);
        };
        return { hooked: sdk.ad.requestAd !== original, environment: sdk.environment ?? null };
      });
      sdkEnvironment = hook.environment;
      if (!hook.hooked) throw new Error('could not instrument real SDK requestAd');
      if (sdkEnvironment !== 'local') throw new Error(`expected CrazyGames local environment, saw ${sdkEnvironment}`);
    }
    for (let index = 0; index < (args.blockSdk ? 2 : 3); index += 1) {
      const moves = await playLevel(page, index);
      const before = await page.evaluate(() => window.__mgPortalLog.filter((entry) => entry.method === 'requestAd').length);
      if (before) throw new Error(`midgame request before level ${index + 1} Next`);
      await page.locator('.mg-retry-overlay.mg-visible [data-action="next"]').click();
      await page.waitForFunction((wanted) => window.__wsGame?.currentLevelIndex === wanted &&
        window.__wsGame.state?.status === 'playing', index + 1, { timeout: 35_000 });
      const after = await page.evaluate(() => window.__mgPortalLog.filter((entry) => entry.method === 'requestAd').length);
      if (index < 2 && after) throw new Error(`midgame request after level ${index + 1}`);
      if (index === 2 && !args.adapter && after !== 1) throw new Error(`expected SDK midgame request after level 3, saw ${after}`);
      levelResults.push({ level: index + 1, moves, adRequestsAfterNext: after, nextMs: Date.now() - started });
    }
    callLog = await page.evaluate(() => window.__mgPortalLog ?? []);
    events = await page.evaluate(() => {
      try {
        return JSON.parse(localStorage.getItem('mg:global:analytics') || '[]')
          .filter((event) => event.name && event.gameId === 'water-sort');
      } catch { return []; }
    });
    const problems = assessCallLog(callLog, { blockSdk: args.blockSdk, fake: !!args.adapter });
    for (let levelId = 1; levelId <= (args.blockSdk ? 2 : 3); levelId += 1) {
      const start = events.findIndex((event) => event.name === 'level_start' && event.levelId === levelId);
      const complete = events.findIndex((event) => event.name === 'level_complete' && event.levelId === levelId);
      if (start < 0 || complete <= start) problems.push(`missing ordered funnel events for level ${levelId}`);
    }
    if (!args.blockSdk) {
      const complete = events.findIndex((event) => event.name === 'level_complete' && event.levelId === 3);
      const ad = events.findIndex((event) => event.name === 'ad_midgame' && event.levelId === 3 && event.props?.result !== 'skipped-policy');
      const next = events.findIndex((event) => event.name === 'level_start' && event.levelId === 4);
      if (complete < 0 || ad <= complete || next <= ad) problems.push('missing level 3 complete → midgame result → level 4 start funnel');
    }
    if (problems.length) throw new Error(problems.join('; '));
    if (args.blockSdk && timings.fallbackMs > 5_000) throw new Error(`fallback took ${timings.fallbackMs} ms`);
    exit = 0;
  } catch (cause) {
    error = cause.message;
    if (page && !callLog.length) {
      try { callLog = await page.evaluate(() => window.__mgPortalLog ?? []); } catch { /* page unavailable */ }
    }
    if (!args.blockSdk && !args.adapter && (sdkResponse === null || sdkResponse >= 400) &&
        /Timeout|timed out|SDK|Navigation/i.test(error)) exit = 2;
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    await new Promise((ok) => server.close(ok));
  }
  timings.totalMs = Date.now() - started;
  const har = existsSync(harPath) ? JSON.parse(readFileSync(harPath, 'utf8')) : null;
  const hosts = har ? harHosts(har) : [];
  const foreign = hosts.filter((host) => host !== 'localhost' && host !== 'sdk.crazygames.com');
  if (foreign.length) { exit = 1; error = `foreign HAR hosts: ${foreign.join(', ')}`; }
  if (args.blockSdk && !requestFailures.some(({ url }) => new URL(url).hostname === 'sdk.crazygames.com')) {
    exit = 1; error = 'blocked SDK route was not exercised';
  }
  return { exit, error, bundle: relative(ROOT, bundle), artifactDir, harPath,
    harHosts: hosts, sdkResponse, sdkEnvironment, callLog, events, levelResults,
    screenshots, viewportChecks, console: consoleOutput, requestFailures, timings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch (cause) { console.error(`portal-smoke: ${cause.message}`); process.exitCode = 2; }
  if (args) {
    const result = await run(args);
    if (args.json) console.log(JSON.stringify(result));
    else {
      console.log(`portal-smoke: ${result.exit === 0 ? 'PASS' : 'FAIL'} ${args.game}/${args.portal}`);
      if (result.error) console.error(`portal-smoke: ${result.error}`);
      if (result.harPath) console.log(`HAR: ${result.harPath}`);
      if (result.screenshots?.length) {
        console.log(`screenshots: ${result.screenshots.map(({ path }) => path).join(', ')}`);
      }
      if (result.callLog) console.log(`calls: ${result.callLog.map(({ method }) => method).join(' → ')}`);
    }
    process.exitCode = result.exit;
  }
}
