import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  BUDGETS,
  calculateBundleSize,
  getInitialJsReferences,
  getTotalSize,
} from '../../scripts/check-bundle-size.js';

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
    });
  });
});
