#!/usr/bin/env node

/**
 * Bundle size CI gate — the single bundle-budget assertion for this repo.
 *
 * The CI build step (mobile-gaming-ci WorkflowTemplate), the local CI mirror
 * (scripts/local-ci-verify.sh) and the definition-of-done verifier all run
 * this script (`npm run test:bundle-size`) so every surface enforces the same
 * documented thresholds:
 * - Total generated JavaScript: ≤3,000KB uncompressed
 * - Each game's initial JavaScript: ≤500KB gzipped
 * - Total generated CSS: ≤150KB uncompressed
 *
 * The total JavaScript budget includes the shared Phaser and Three.js vendor
 * chunks Rollup emits automatically for the 2D and 3D game groups. The
 * per-entry budget protects page-load size while allowing those framework
 * chunks to remain shared and independently cacheable.
 *
 * The gate also fails on build-output integrity problems that would
 * otherwise silently pass the numeric budgets: a game entry whose HTML
 * references no JavaScript, or references a chunk that dist/assets does not
 * contain. A budget number computed over an incomplete graph is not a pass.
 *
 * Usage: node scripts/check-bundle-size.js
 */

import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = join(__dirname, '..', 'dist');

// Documented budgets (KB). Exported so the unit tests can pin the thresholds
// that CLAUDE.md, README.md and docs/ci-baseline-expectations.md promise.
export const BUDGETS = {
  // Total generated JavaScript (uncompressed, 1024-byte KB), including the
  // shared Phaser/Three.js vendor chunks.
  totalJsKb: 3000,
  // Each game's initial JavaScript: the entry module plus its eagerly loaded
  // modulepreload graph (gzipped).
  initialGzipKb: 500,
  // Total generated CSS (uncompressed).
  cssKb: 150,
};

// 2D games use Phaser, 3D games use Three.js. Exported so the unit tests can
// pin the gate's game list against the actual src/games/ directory — a new
// game directory must land here or it ships unmonitored.
export const GAMES_2D = [
  'pull-the-pin',
  'water-sort',
  'brain-teaser',
  'parking-escape',
  'bus-jam',
  'merge-games',
  'satisfying-asmr',
  'save-the-character',
];

export const GAMES_3D = [
  'crowd-runner',
  'bridge-race',
  'giant-runner',
  'jelly-shift',
  'makeover-run',
];

/**
 * Get gzipped size of a file in KB
 */
function getGzipSize(filePath) {
  try {
    return gzipSync(readFileSync(filePath)).length / 1024; // bytes to KB
  } catch (err) {
    return null;
  }
}

function getAttribute(tag, attribute) {
  const match = tag.match(new RegExp(`\\b${attribute}\\s*=\\s*["']([^"']+)["']`, 'i'));
  return match?.[1] ?? null;
}

/**
 * Read the JavaScript files Vite marks as part of an entry's initial graph.
 *
 * Vite emits the entry module as a script and its eagerly loaded dependencies
 * as modulepreload links. The references are deduplicated because a dependency
 * can be present in both sets in hand-authored or older generated HTML.
 */
export function getInitialJsReferences(html) {
  const references = [];
  const seen = new Set();
  const addReference = (reference) => {
    if (!reference || seen.has(reference)) return;
    if (!reference.split(/[?#]/, 1)[0].endsWith('.js')) return;
    seen.add(reference);
    references.push(reference);
  };

  for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
    addReference(getAttribute(match[0], 'src'));
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    if (getAttribute(tag, 'rel')?.toLowerCase() === 'modulepreload') {
      addReference(getAttribute(tag, 'href'));
    }
  }

  return references;
}

/**
 * Parse Vite's build output from the manifest to get chunks for each entry point
 */
function getEntryChunks() {
  // Vite doesn't generate a manifest by default, so we parse the HTML files
  const entries = {};

  for (const game of [...GAMES_2D, ...GAMES_3D]) {
    const htmlPath = join(distDir, game, 'index.html');
    try {
      const html = readFileSync(htmlPath, 'utf8');
      entries[game] = getInitialJsReferences(html);
    } catch (err) {
      // Leave the game out of the map; evaluateBudgets reports it as an
      // integrity failure instead of this parser exiting silently-ok paths.
      console.error(`Failed to read ${htmlPath}: ${err.message}`);
    }
  }

  // Also check the hub
  const hubPath = join(distDir, 'hub', 'index.html');
  try {
    const html = readFileSync(hubPath, 'utf8');
    entries.hub = getInitialJsReferences(html);
  } catch (err) {
    // Hub may not exist in all builds
  }

  return entries;
}

/**
 * Get all JS files in the assets directory with their sizes
 */
function getAssetSizes() {
  const assetsDir = join(distDir, 'assets');
  const files = {};

  try {
    for (const file of readdirSync(assetsDir)) {
      if (file.endsWith('.js')) {
        const filePath = join(assetsDir, file);
        const gzipSize = getGzipSize(filePath);
        if (gzipSize !== null) {
          files[file] = gzipSize;
        }
      }
    }
  } catch (err) {
    // Assets directory may not exist yet
  }

  return files;
}

/**
 * Calculate the total uncompressed size of generated assets with the given
 * extension (e.g. '.js' or '.css') in dist/assets.
 */
export function getTotalSize(assetsDir, extension) {
  let totalBytes = 0;

  try {
    for (const file of readdirSync(assetsDir)) {
      if (file.endsWith(extension)) {
        totalBytes += readFileSync(join(assetsDir, file)).length;
      }
    }
  } catch (err) {
    return null;
  }

  return totalBytes / 1024;
}

/**
 * Calculate the total uncompressed size of generated JavaScript assets.
 */
function getTotalJsSize() {
  return getTotalSize(join(distDir, 'assets'), '.js');
}

/**
 * Calculate the total uncompressed size of generated CSS assets, plus the
 * per-file sizes needed to make a failure actionable.
 */
function getCssTotals() {
  const assetsDir = join(distDir, 'assets');
  const files = [];

  try {
    for (const file of readdirSync(assetsDir)) {
      if (file.endsWith('.css')) {
        files.push({
          filename: file,
          size: readFileSync(join(assetsDir, file)).length / 1024,
        });
      }
    }
  } catch (err) {
    return { total: null, files: [] };
  }

  const total = files.reduce((sum, { size }) => sum + size, 0);
  return { total, files };
}

/**
 * Calculate total bundle size for an entry point
 * from the deduplicated JavaScript files in its initial module graph.
 *
 * Files referenced by the entry's HTML but absent from assetSizes are
 * reported in `missing` instead of being silently skipped — a missing chunk
 * must fail the gate, not shrink the total.
 */
export function calculateBundleSize(entryScripts, assetSizes) {
  let total = 0;
  const details = [];
  const missing = [];
  const seenFiles = new Set();

  for (const script of entryScripts) {
    // Extract filename from path (e.g., "../assets/game-abc123.js" -> "game-abc123.js")
    const filename = script.split(/[?#]/, 1)[0].split('/').pop();
    if (!filename || seenFiles.has(filename)) continue;
    seenFiles.add(filename);

    const size = assetSizes[filename];
    if (size === undefined) {
      missing.push({ reference: script, filename });
      continue;
    }

    total += size;
    details.push({ filename, size });
  }

  return { total, details, missing };
}

/**
 * Evaluate the bundle budgets and build-output integrity against parsed
 * build output. Pure — no I/O, no process.exit — so the exact decisions the
 * CI gate makes are pinned by tests/unit/check-bundle-size.test.js.
 *
 * Failures are either budget breaches ({ label, total, budget }) or
 * integrity failures ({ label, integrity: true }): build output too
 * incomplete for a budget number to be meaningful (a game entry with no
 * JavaScript at all, or a referenced chunk dist/assets does not contain).
 */
export function evaluateBudgets({ entryChunks, assetSizes, totalJsSize, cssTotal }) {
  const failures = [];
  const results = [];

  const totalJsPassed = totalJsSize <= BUDGETS.totalJsKb;
  if (!totalJsPassed) {
    failures.push({
      label: 'total generated JavaScript (uncompressed)',
      total: totalJsSize,
      budget: BUDGETS.totalJsKb,
    });
  }

  const cssPassed = cssTotal <= BUDGETS.cssKb;
  if (!cssPassed) {
    failures.push({
      label: 'total generated CSS (uncompressed)',
      total: cssTotal,
      budget: BUDGETS.cssKb,
    });
  }

  for (const game of [...GAMES_2D, ...GAMES_3D]) {
    const scripts = entryChunks[game];
    if (!scripts) {
      failures.push({
        label: `build output for ${game} — dist/${game}/index.html missing or unreadable`,
        integrity: true,
      });
      continue;
    }

    const is2D = GAMES_2D.includes(game);
    const { total, details, missing } = calculateBundleSize(scripts, assetSizes);
    const budget = BUDGETS.initialGzipKb;
    const type = is2D ? '2D' : '3D';

    const passed = total <= budget && scripts.length > 0 && missing.length === 0;
    results.push({ game, type, total, budget, passed, details, missing });

    if (total > budget) {
      failures.push({
        label: `initial gzip JavaScript for ${game} (${type})`,
        total,
        budget,
        details,
      });
    }
    if (scripts.length === 0) {
      failures.push({
        label: `initial JavaScript graph for ${game} (${type}) — dist/${game}/index.html references no JavaScript entry`,
        integrity: true,
      });
    }
    for (const { reference } of missing) {
      failures.push({
        label: `initial JavaScript graph for ${game} (${type}) — ${reference} is missing from dist/assets`,
        integrity: true,
      });
    }
  }

  return { results, failures, totalJsPassed, cssPassed };
}

/**
 * Main check function
 */
function checkBundleSizes() {
  const entryChunks = getEntryChunks();
  const assetSizes = getAssetSizes();
  const totalJsSize = getTotalJsSize();
  const css = getCssTotals();

  if (totalJsSize === null) {
    console.error('Failed to calculate total JavaScript bundle size');
    process.exit(1);
  }
  if (css.total === null) {
    console.error('Failed to calculate total CSS bundle size');
    process.exit(1);
  }

  const { results, failures, totalJsPassed, cssPassed } = evaluateBudgets({
    entryChunks,
    assetSizes,
    totalJsSize,
    cssTotal: css.total,
  });

  console.log(`\n📦 Total JavaScript: ${totalJsSize.toFixed(1)}KB / ${BUDGETS.totalJsKb}KB${totalJsPassed ? '' : ` (${(totalJsSize - BUDGETS.totalJsKb).toFixed(1)}KB over)`}`);
  console.log(`🎨 Total CSS: ${css.total.toFixed(1)}KB / ${BUDGETS.cssKb}KB${cssPassed ? '' : ` (${(css.total - BUDGETS.cssKb).toFixed(1)}KB over)`}`);

  // Print results
  console.log('\n📊 Initial JavaScript Bundle Size Report (gzip)\n');

  for (const result of results) {
    const status = result.passed ? '✅' : '❌';
    const overBudget = result.total > result.budget
      ? ` (${(result.total - result.budget).toFixed(1)}KB over)`
      : '';
    const vendorFiles = result.details
      .filter(({ filename }) => /(?:phaser|three-setup)/i.test(filename))
      .map(({ filename }) => filename)
      .join(', ');
    const vendorSummary = vendorFiles ? `; includes ${vendorFiles}` : '';
    console.log(`${status} ${result.game.padEnd(20)} ${result.type}  ${result.total.toFixed(1).padStart(6)}KB / ${result.budget}KB${overBudget} (${result.details.length} JS assets${vendorSummary})`);

    // Show breakdown if verbose or if it failed
    if (!result.passed) {
      for (const detail of result.details) {
        console.log(`   └─ ${detail.filename.padEnd(35)} ${detail.size.toFixed(1).padStart(6)}KB`);
      }
      for (const { reference } of result.missing) {
        console.log(`   └─ ${reference.padEnd(35)} missing from dist/assets`);
      }
    }
  }

  // CSS failure breakdown: name the heaviest stylesheets so the offender is
  // identifiable without rerunning anything.
  if (!cssPassed) {
    console.log('\n❌ CSS breakdown (heaviest first)');
    for (const { filename, size } of [...css.files].sort((a, b) => b.size - a.size).slice(0, 5)) {
      console.log(`   └─ ${filename.padEnd(35)} ${size.toFixed(1).padStart(6)}KB`);
    }
  }

  // Exit with error if any failures
  if (failures.length > 0) {
    console.log(`\n❌ Bundle size check failed — ${failures.length} check(s) failed:\n`);
    for (const failure of failures) {
      if (failure.integrity) {
        console.log(`  - ${failure.label}`);
      } else {
        const over = failure.total - failure.budget;
        console.log(`  - ${failure.label}: ${failure.total.toFixed(1)}KB / ${failure.budget}KB (${over.toFixed(1)}KB over)`);
      }
    }
    console.log('\nTips to reduce bundle size:');
    console.log('  - Use dynamic import() for code-splitting');
    console.log('  - Remove unused dependencies');
    console.log('  - Configure Vite manual chunks for better sharing');
    console.log('  - For Phaser: use Phaser Compressor to strip unused subsystems');
    process.exit(1);
  }

  console.log('\n✅ All bundle sizes within budget!\n');
}

// Run the check when invoked as a CLI, while keeping the graph helpers
// importable by focused unit tests.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  checkBundleSizes();
}
