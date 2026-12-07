import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadGames, validateGames } from '../../scripts/portal-games.js';
import { resolveVersionFromGamesJson } from '../../scripts/portal-lib.js';

const catalog = JSON.parse(readFileSync(fileURLToPath(new URL('../../portal/games.json', import.meta.url)), 'utf8'));

describe('portal release catalog schema 1', () => {
  it('validates the committed catalog and supplies the packager version', () => {
    expect(validateGames(catalog)).toEqual([]);
    expect(loadGames()).toEqual([{ game: 'water-sort', portal: 'crazygames' }]);
    expect(resolveVersionFromGamesJson(catalog, 'water-sort')).toBe('1.0.0');
    expect(catalog.games['water-sort'].controls.keyboard).toBe(
      '1-9 and 0 select tubes, U undo, R restart, H hint',
    );
  });

  it.each(['1.0', 'v1.0.0', '01.0.0', '1.02.0', '1.0.03', ''])
  ('rejects malformed semver %s', (version) => {
    const changed = structuredClone(catalog);
    changed.games['water-sort'].version = version;
    expect(validateGames(changed)).toContain('water-sort: version must be semver');
  });

  it.each(['unknown', 'none', 'fake'])('rejects non-publishing portal %s', (portal) => {
    const changed = structuredClone(catalog);
    changed.games['water-sort'].enabled = [portal];
    expect(validateGames(changed)).toContain(`water-sort: unknown portal ${portal}`);
  });

  it('rejects duplicate enabled portals and incompatible schema versions', () => {
    const changed = structuredClone(catalog);
    changed.games['water-sort'].enabled.push('crazygames');
    expect(validateGames(changed)).toContain('water-sort: duplicate portal crazygames');
    changed.schema = 2;
    expect(validateGames(changed)).toContain('expected schema 1 with a games object');
  });
});
