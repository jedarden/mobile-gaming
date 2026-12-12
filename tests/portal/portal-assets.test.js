import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { assetDirectory, assetFileName, loadAssetSpec } from '../../scripts/portal-assets.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SPEC = loadAssetSpec('water-sort', 'crazygames', ROOT);
const OUTPUT = assetDirectory('water-sort', 'crazygames', ROOT);

describe('portal store asset dimensions', () => {
  it('keeps the CrazyGames asset dimensions in the catalog', () => {
    const catalog = JSON.parse(readFileSync(join(ROOT, 'portal', 'games.json'), 'utf8'));
    expect(catalog.games['water-sort'].assets.crazygames).toEqual({
      covers: SPEC.covers,
      screenshots: SPEC.screenshots,
    });
  });

  it('asserts every generated PNG file dimension', async () => {
    // release/ is intentionally gitignored. The asset command creates these
    // files before this test is run in the asset acceptance workflow; normal
    // source-only test runs have no generated release artifacts to inspect.
    if (!existsSync(OUTPUT)) return;
    for (const [kind, items] of [['cover', SPEC.covers], ['screenshot', SPEC.screenshots]]) {
      for (const item of items) {
        const path = join(OUTPUT, assetFileName(kind, item));
        expect(existsSync(path), path).toBe(true);
        const metadata = await sharp(path).metadata();
        expect(metadata.format, path).toBe('png');
        expect(metadata.width, path).toBe(item.width);
        expect(metadata.height, path).toBe(item.height);
      }
    }
  });
});
