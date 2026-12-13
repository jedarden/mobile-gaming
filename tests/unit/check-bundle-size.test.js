import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, describe, expect, it } from 'vitest';

import {
  BUDGETS,
  calculateBundleSize,
  evaluateBudgets,
  GAMES_2D,
  GAMES_3D,
  getInitialJsReferences,
  getTotalSize,
} from '../../scripts/check-bundle-size.js';

const ALL_GAMES = [...GAMES_2D, ...GAMES_3D];

/**
 * Build an entry-chunk map with plausible entries for every game, so
 * evaluateBudgets tests only need to override the game under test.
 */
function greenEntryChunks(overrides = {}) {
  const chunks = {};
  for (const game of ALL_GAMES) {
    chunks[game] = [`/assets/${game}-entry.js`, '/assets/vendor-shared.js'];
  }
  return { ...chunks, ...overrides };
}

/** Asset sizes matching greenEntryChunks (10KB per game entry + one shared vendor chunk). */
function greenAssetSizes() {
  const sizes = { 'vendor-shared.js': 20 };
  for (const game of ALL_GAMES) {
    sizes[`${game}-entry.js`] = 10;
  }
  return sizes;
}

function greenInput(overrides = {}) {
  return {
    entryChunks: greenEntryChunks(),
    assetSizes: greenAssetSizes(),
    totalJsSize: 100,
    cssTotal: 10,
    ...overrides,
  };
}

describe('bundle-size budget thresholds', () => {
  it('matches the budgets documented in CLAUDE.md, README and CI docs', () => {
    expect(BUDGETS).toEqual({
      totalJsKb: 3000,
      initialGzipKb: 500,
      cssKb: 150,
    });
  });
});

describe('getTotalSize', () => {
  const assetsDir = join(mkdtempSync(join(tmpdir(), 'bundle-size-test-')), 'assets');

  afterAll(() => {
    rmSync(join(assetsDir, '..'), { recursive: true, force: true });
  });

  it('sums apparent bytes of matching files as 1024-byte KB', () => {
    mkdirSync(assetsDir, { recursive: true });
    writeFileSync(join(assetsDir, 'phaser-abc.js'), 'a'.repeat(2048));
    writeFileSync(join(assetsDir, 'hub-def.js'), 'b'.repeat(1024));
    writeFileSync(join(assetsDir, 'game-shell.css'), 'c'.repeat(3000));
    writeFileSync(join(assetsDir, 'sw.js.map'), '{}');

    expect(getTotalSize(assetsDir, '.js')).toBe(3);
    expect(getTotalSize(assetsDir, '.css')).toBeCloseTo(3000 / 1024, 5);
  });

  it('returns null when the assets directory is missing', () => {
    expect(getTotalSize(join(assetsDir, 'does-not-exist'), '.js')).toBeNull();
  });
});

describe('bundle-size initial graph accounting', () => {
  it('collects entry scripts and modulepreloads without duplicate requests', () => {
    const html = `
      <script type="module" src="/assets/game-abc.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor.js">
      <link href="/assets/vendor.js" rel="modulepreload">
      <link rel="modulepreload" href="/assets/levels.json">
    `;

    expect(getInitialJsReferences(html)).toEqual([
      '/assets/game-abc.js',
      '/assets/vendor.js',
    ]);
  });

  it('sums the deduplicated initial graph, including shared vendor chunks', () => {
    const assetSizes = {
      'game-abc.js': 12.5,
      'shared.js': 8.25,
      'phaser-123.js': 330,
    };

    expect(calculateBundleSize([
      '/assets/game-abc.js',
      '/assets/phaser-123.js',
      '/assets/shared.js',
      '/assets/phaser-123.js?cache=1',
    ], assetSizes)).toEqual({
      total: 350.75,
      details: [
        { filename: 'game-abc.js', size: 12.5 },
        { filename: 'phaser-123.js', size: 330 },
        { filename: 'shared.js', size: 8.25 },
      ],
      missing: [],
    });
  });

  it('reports referenced-but-absent chunks as missing instead of silently skipping them', () => {
    const assetSizes = { 'game-abc.js': 12.5 };

    expect(calculateBundleSize([
      '/assets/game-abc.js',
      '/assets/ghost-chunk.js',
      '/assets/ghost-chunk.js?etag=1',
    ], assetSizes)).toEqual({
      total: 12.5,
      details: [{ filename: 'game-abc.js', size: 12.5 }],
      missing: [
        { reference: '/assets/ghost-chunk.js', filename: 'ghost-chunk.js' },
      ],
    });
  });
});

describe('evaluateBudgets — green build output', () => {
  it('passes every game when all entries resolve and budgets hold', () => {
    const { results, failures, totalJsPassed, cssPassed } = evaluateBudgets(greenInput());

    expect(failures).toEqual([]);
    expect(totalJsPassed).toBe(true);
    expect(cssPassed).toBe(true);
    expect(results).toHaveLength(ALL_GAMES.length);
    expect(results.every((result) => result.passed)).toBe(true);
  });
});

describe('evaluateBudgets — budget breaches', () => {
  it('fails when total generated JavaScript exceeds the budget', () => {
    const { failures, totalJsPassed } = evaluateBudgets(greenInput({ totalJsSize: 3000.1 }));

    expect(totalJsPassed).toBe(false);
    expect(failures).toEqual([
      {
        label: 'total generated JavaScript (uncompressed)',
        total: 3000.1,
        budget: 3000,
      },
    ]);
  });

  it('fails when total generated CSS exceeds the budget', () => {
    const { failures, cssPassed } = evaluateBudgets(greenInput({ cssTotal: 150.5 }));

    expect(cssPassed).toBe(false);
    expect(failures).toEqual([
      {
        label: 'total generated CSS (uncompressed)',
        total: 150.5,
        budget: 150,
      },
    ]);
  });

  it('fails a game whose initial gzip graph exceeds the per-game budget', () => {
    const entryChunks = greenEntryChunks();
    const assetSizes = greenAssetSizes();
    assetSizes['water-sort-entry.js'] = 600;

    const { results, failures } = evaluateBudgets({ entryChunks, assetSizes, totalJsSize: 100, cssTotal: 10 });

    expect(failures).toEqual([
      {
        label: 'initial gzip JavaScript for water-sort (2D)',
        total: 620,
        budget: 500,
        details: [
          { filename: 'water-sort-entry.js', size: 600 },
          { filename: 'vendor-shared.js', size: 20 },
        ],
      },
    ]);
    expect(results.find((result) => result.game === 'water-sort').passed).toBe(false);
  });
});

describe('evaluateBudgets — build-output integrity', () => {
  it('fails a game whose entry HTML references no JavaScript', () => {
    const entryChunks = greenEntryChunks({ 'water-sort': [] });

    const { results, failures } = evaluateBudgets({ ...greenInput(), entryChunks });

    expect(failures).toEqual([
      {
        label: 'initial JavaScript graph for water-sort (2D) — dist/water-sort/index.html references no JavaScript entry',
        integrity: true,
      },
    ]);
    expect(results.find((result) => result.game === 'water-sort').passed).toBe(false);
  });

  it('fails a game whose initial graph references a chunk dist/assets does not contain', () => {
    const entryChunks = greenEntryChunks({
      'water-sort': ['/assets/water-sort-entry.js', '/assets/ghost-chunk.js'],
    });

    const { failures } = evaluateBudgets({ ...greenInput(), entryChunks });

    expect(failures).toEqual([
      {
        label: 'initial JavaScript graph for water-sort (2D) — /assets/ghost-chunk.js is missing from dist/assets',
        integrity: true,
      },
    ]);
  });

  it('fails a game with no parsed entry HTML at all', () => {
    const entryChunks = greenEntryChunks();
    delete entryChunks['giant-runner'];

    const { results, failures } = evaluateBudgets({ ...greenInput(), entryChunks });

    expect(failures).toEqual([
      {
        label: 'build output for giant-runner — dist/giant-runner/index.html missing or unreadable',
        integrity: true,
      },
    ]);
    expect(results.find((result) => result.game === 'giant-runner')).toBeUndefined();
  });
});

describe('gate game list', () => {
  it('covers exactly the game directories under src/games, with no 2D/3D overlap', () => {
    const gamesDir = fileURLToPath(new URL('../../src/games', import.meta.url));
    const actual = readdirSync(gamesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    expect(actual.length).toBeGreaterThan(0);
    expect([...ALL_GAMES].sort()).toEqual(actual);
    expect(new Set(ALL_GAMES).size).toBe(ALL_GAMES.length);
  });
});
