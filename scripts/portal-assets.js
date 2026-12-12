#!/usr/bin/env node
// Generate CrazyGames store covers and gameplay reference screenshots.
//
// Usage:
//   npm run portal:assets -- --game water-sort --portal crazygames
//
// The bundle is built into the ignored release/ tree, then opened in a local
// Playwright browser. Screenshots are taken at the asset dimensions declared
// in portal/games.json. Covers are composed from the landscape gameplay render
// with sharp and add only the game's title; they contain no portal branding or
// QR code.

import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { build } from 'vite';
import { createPortalConfig } from '../vite.portal.config.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export function parseArgs(argv) {
  const args = { game: null, portal: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--game' || arg === '--portal') {
      args[arg.slice(2)] = argv[++i];
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!args.game || !args.portal) throw new Error('--game and --portal are required');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args.game) ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args.portal)) {
    throw new Error('game and portal must be lowercase names');
  }
  return args;
}

export function loadAssetSpec(game, portal, root = ROOT) {
  const catalog = JSON.parse(readFileSync(join(root, 'portal', 'games.json'), 'utf8'));
  const entry = catalog.games?.[game];
  const spec = entry?.assets?.[portal];
  if (!entry) throw new Error(`unknown game "${game}"`);
  if (!entry.enabled.includes(portal)) {
    throw new Error(`${game} is not enabled for portal "${portal}"`);
  }
  if (!spec || !Array.isArray(spec.covers) || !Array.isArray(spec.screenshots)) {
    throw new Error(`no asset spec for ${game}/${portal}`);
  }
  validateDimensions(spec.covers, 'cover');
  validateDimensions(spec.screenshots, 'screenshot');
  return { title: entry.title, ...spec };
}

function validateDimensions(items, kind) {
  const names = new Set();
  for (const item of items) {
    if (!item || typeof item.name !== 'string' || names.has(item.name) ||
        !Number.isInteger(item.width) || !Number.isInteger(item.height) ||
        item.width <= 0 || item.height <= 0) {
      throw new Error(`invalid ${kind} asset specification`);
    }
    names.add(item.name);
  }
}

export function assetFileName(kind, item) {
  return kind === 'cover'
    ? `cover-${item.name}.png`
    : `screenshot-${item.width}x${item.height}.png`;
}

export function assetDirectory(game, portal, root = ROOT) {
  return join(root, 'release', 'assets', portal, game);
}

function staticServer(root) {
  return createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (file !== root && !file.startsWith(`${root}${sep}`)) {
      response.writeHead(403).end();
      return;
    }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      response.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream');
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
}

async function assertPngDimensions(path, expected) {
  const metadata = await sharp(path).metadata();
  if (metadata.format !== 'png' || metadata.width !== expected.width || metadata.height !== expected.height) {
    throw new Error(
      `${relative(ROOT, path)} is ${metadata.width}x${metadata.height} ${metadata.format ?? 'unknown'}, ` +
      `expected ${expected.width}x${expected.height} PNG`,
    );
  }
}

async function renderScreenshots(bundle, outputDir, spec) {
  const server = staticServer(bundle);
  let browser;
  let context;
  try {
    await new Promise((resolveServer, rejectServer) => {
      server.once('error', rejectServer);
      server.listen(0, '127.0.0.1', resolveServer);
    });
    const launch = { headless: true };
    if (process.env.PORTAL_SMOKE_CHROMIUM) launch.executablePath = process.env.PORTAL_SMOKE_CHROMIUM;
    browser = await chromium.launch(launch);
    context = await browser.newContext({
      viewport: { width: spec.screenshots[0].width, height: spec.screenshots[0].height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const address = server.address();
    const url = `http://127.0.0.1:${address.port}/?mgTrace=1&useLocalSdk=true`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    await page.waitForFunction(() => window.__wsGame?.state?.status === 'playing', null, { timeout: 15_000 });
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#game-canvas');
      return canvas?.width > 0 && canvas?.height > 0;
    }, null, { timeout: 15_000 });

    for (const screenshot of spec.screenshots) {
      await page.setViewportSize({ width: screenshot.width, height: screenshot.height });
      await page.waitForTimeout(100);
      const path = join(outputDir, assetFileName('screenshot', screenshot));
      await page.screenshot({ path, animations: 'disabled' });
      await assertPngDimensions(path, screenshot);
    }
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    await new Promise((resolveServer) => server.close(resolveServer));
  }
}

function escapeXml(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[character]));
}

function coverOverlay(width, height, title) {
  const titleSize = Math.round(Math.min(width, height) * 0.115);
  const baseline = Math.round(height * 0.17);
  return Buffer.from(`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#081127" stop-opacity="0.84"/>
        <stop offset="1" stop-color="#081127" stop-opacity="0"/>
      </linearGradient>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="${Math.max(3, Math.round(titleSize * 0.08))}"/>
        <feOffset dy="${Math.max(4, Math.round(titleSize * 0.1))}"/>
        <feComponentTransfer><feFuncA type="linear" slope="0.65"/></feComponentTransfer>
        <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <rect width="${width}" height="${Math.round(height * 0.34)}" fill="url(#top)"/>
    <text x="${Math.round(width / 2)}" y="${baseline}" text-anchor="middle"
      fill="#ffffff" stroke="#10214c" stroke-width="${Math.max(2, Math.round(titleSize * 0.035))}"
      paint-order="stroke" font-family="Arial, Helvetica, sans-serif" font-size="${titleSize}px"
      font-weight="800" letter-spacing="${Math.max(1, Math.round(titleSize * 0.02))}px" filter="url(#shadow)">${escapeXml(title)}</text>
  </svg>`);
}

async function composeCovers(outputDir, spec) {
  const source = join(outputDir, assetFileName('screenshot', { width: 1920, height: 1080 }));
  if (!existsSync(source)) throw new Error('landscape 1920x1080 screenshot is required to compose covers');
  for (const cover of spec.covers) {
    const path = join(outputDir, assetFileName('cover', cover));
    await sharp(source)
      .resize(cover.width, cover.height, { fit: 'cover', position: 'centre' })
      .composite([{ input: coverOverlay(cover.width, cover.height, spec.title) }])
      .png()
      .toFile(path);
    await assertPngDimensions(path, cover);
  }
}

export async function generateAssets({ game, portal, root = ROOT } = {}) {
  const spec = loadAssetSpec(game, portal, root);
  const bundle = join(root, 'release', portal, game);
  const outputDir = assetDirectory(game, portal, root);
  mkdirSync(outputDir, { recursive: true });
  await build(createPortalConfig({ game, portal, root, outDir: bundle }));
  await renderScreenshots(bundle, outputDir, spec);
  await composeCovers(outputDir, spec);
  return {
    outputDir,
    screenshots: spec.screenshots.map((item) => join(outputDir, assetFileName('screenshot', item))),
    covers: spec.covers.map((item) => join(outputDir, assetFileName('cover', item))),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const result = await generateAssets(args);
    console.log(`portal-assets: PASS ${args.game}/${args.portal}`);
    console.log(`assets: ${relative(ROOT, result.outputDir)}`);
    console.log(`screenshots: ${result.screenshots.length}; covers: ${result.covers.length}`);
  } catch (error) {
    console.error(`portal-assets: ${error.message}`);
    process.exitCode = 1;
  }
}
