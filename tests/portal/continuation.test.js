// Unit tests for portal level continuation (plan §1.1 DN-1, bead mobgame-64caa809).
//
// createContinuation() must:
//   - hand out curated levels untouched up to the corpus size
//   - generate every level number past the corpus deterministically with
//     seed = level number (level N is identical for every player/session)
//   - run at the tier matching the hardest curated difficulty
//   - only serve levels that pass the generator's own validateLevel()
//
// The fixtures use the REAL water-sort generator and the REAL committed
// levels.json (the corpus the portal build ships), so "levels 31-60 all pass
// validateLevel()" is checked against exactly what players would get.

import { describe, it, expect, afterEach, vi } from 'vitest';
import levels from '../../src/games/water-sort/levels.json';
import * as generator from '../../src/games/water-sort/generator.js';
import { validateLevel } from '../../src/games/water-sort/generator.js';
import {
  continuationEnabled,
  hardestCuratedDifficulty,
  tierForDifficulty,
  createContinuation,
} from '../../src/portal/continuation.js';

const CURATED_COUNT = levels.length; // 30 committed water-sort levels

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('continuationEnabled', () => {
  it('is off for the site build (VITE_PORTAL undefined)', () => {
    vi.stubEnv('VITE_PORTAL', undefined);
    expect(continuationEnabled()).toBe(false);
  });

  it('is on for every portal build', () => {
    vi.stubEnv('VITE_PORTAL', 'crazygames');
    expect(continuationEnabled()).toBe(true);
    vi.stubEnv('VITE_PORTAL', 'youtube');
    expect(continuationEnabled()).toBe(true);
  });
});

describe('hardest curated tier', () => {
  it('finds the hardest difficulty in the curated corpus', () => {
    expect(hardestCuratedDifficulty(levels)).toBe(0.2);
  });

  it('returns null for a corpus without difficulty fields', () => {
    expect(hardestCuratedDifficulty([{ tubes: [] }, { tubes: [] }])).toBeNull();
  });

  it('maps the hardest curated difficulty to the nearest endless tier', () => {
    // Water sort is a float-difficulty game: tier 2 maps to 0.19, the
    // closest ladder point to the curated hardest (0.2).
    expect(tierForDifficulty('water-sort', 0.2)).toBe(2);
  });

  it('maps string difficulties to the lowest matching tier', () => {
    expect(tierForDifficulty('parking-escape', 'medium')).toBe(4);
    expect(tierForDifficulty('unknown-game', 'nope')).toBeNull();
    expect(tierForDifficulty('water-sort', null)).toBeNull();
  });
});

describe('createContinuation (real water-sort generator + corpus)', () => {
  it('serves curated levels untouched up to the corpus size', () => {
    const cont = createContinuation({ gameId: 'water-sort', generator, levels });
    expect(cont.curatedCount).toBe(CURATED_COUNT);
    expect(cont.levelFor(1)).toBe(levels[0]);
    expect(cont.levelFor(CURATED_COUNT)).toBe(levels[CURATED_COUNT - 1]);
    expect(cont.levelFor(0)).toBeUndefined();
    expect(cont.levelFor(3.5)).toBeUndefined();
  });

  it('levels 31-60 all generate and pass validateLevel()', () => {
    const cont = createContinuation({ gameId: 'water-sort', generator, levels });
    const ids = new Set();
    for (let n = CURATED_COUNT + 1; n <= 60; n++) {
      const level = cont.levelFor(n);
      expect(level, `level ${n} generates`).not.toBeNull();
      expect(validateLevel(level).valid, `level ${n} passes validateLevel`).toBe(true);
      // Board shape the game's createInitialState depends on.
      expect(level.tubes.length).toBeGreaterThan(0);
      expect(level.maxSegments).toBeGreaterThan(0);
      ids.add(level.id);
    }
    // 30 distinct level numbers → 30 distinct boards (seed = level number).
    expect(ids.size).toBe(60 - CURATED_COUNT);
  });

  it('generated level N is identical across two sessions', () => {
    const a = createContinuation({ gameId: 'water-sort', generator, levels });
    const b = createContinuation({ gameId: 'water-sort', generator, levels });
    for (const n of [CURATED_COUNT + 1, CURATED_COUNT + 7, 101]) {
      expect(a.levelFor(n), `level ${n} across sessions`).toEqual(b.levelFor(n));
    }
    // And stable within one session (no drift between calls).
    expect(a.levelFor(CURATED_COUNT + 1)).toEqual(a.levelFor(CURATED_COUNT + 1));
  });

  it('seeds generation with the level number (level N ↔ seed N)', () => {
    const cont = createContinuation({ gameId: 'water-sort', generator, levels });
    const n = CURATED_COUNT + 1;
    // The generator embeds the seed in the level id.
    expect(cont.levelFor(n).id).toBe(`ws-gen-${n}`);
  });

  it('runs at the tier matching the hardest curated difficulty', () => {
    const cont = createContinuation({ gameId: 'water-sort', generator, levels });
    expect(cont.tier).toBe(tierForDifficulty('water-sort', 0.2));
  });
});

describe('createContinuation (validation ladder)', () => {
  // A fake generator proves the validateLevel() gate deterministically:
  // seed 45 yields an unsolvable board, the retry seed (45 + 7919) a good
  // one — levelFor must walk the ladder and return only validated levels.
  const VALID = { id: 'valid', tubes: [['red', 'blue', 'red'], ['blue', 'red', 'blue'], []], maxSegments: 3 };
  const fakeGenerator = {
    generateLevel: (seed) => (seed === 45 ? { id: 'broken', tubes: [['red'], ['red']], maxSegments: 1 } : VALID),
    validateLevel: (level) => ({ valid: level.id !== 'broken' }),
  };

  it('never returns a level the generator rejects', () => {
    const cont = createContinuation({ gameId: 'water-sort', generator: fakeGenerator, levels });
    const level = cont.levelFor(45);
    expect(level).not.toBeNull();
    expect(level.id).toBe('valid');
    expect(fakeGenerator.validateLevel(level).valid).toBe(true);
  });

  it('returns null when no seed on the ladder validates', () => {
    const allBroken = {
      generateLevel: () => ({ id: 'broken', tubes: [['red'], ['red']], maxSegments: 1 }),
      validateLevel: () => ({ valid: false }),
    };
    const cont = createContinuation({ gameId: 'water-sort', generator: allBroken, levels });
    expect(cont.levelFor(50)).toBeNull();
  });
});
