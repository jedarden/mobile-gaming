import { describe, expect, it } from 'vitest';

import {
  calculateBundleSize,
  getInitialJsReferences,
} from '../../scripts/check-bundle-size.js';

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
