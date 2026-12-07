/**
 * Level continuation past the curated corpus (plan §1.1 DN-1, bead mobgame-64caa809).
 *
 * Portal builds never dead-end at the last `levels.json` level: average
 * playtime — the first CrazyGames Basic Launch metric — must not be capped by
 * the hand-authored corpus (Water Sort stops at level 30 today). Instead the
 * game continues with levels from its own `generator.js`, driven through
 * `shared/endless.js` `createEndlessSession`, at the tier matching the
 * hardest curated level, so the difficulty the player meets at level N+1 is
 * the one the curated set topped out at.
 *
 * Determinism is the contract: level N is generated with seed = N (level
 * numbers are 1-based), so level N is identical for every player, every
 * session and every device. Every generated level is additionally checked
 * with the generator's own `validateLevel()` before it is handed out.
 *
 * The site build keeps its finite corpus unchanged: only vite.portal.config.js
 * defines `VITE_PORTAL`, so an undefined value means site semantics — the
 * same rule `share-policy.js` uses. Nothing in this module runs for the site.
 */

import { createEndlessSession, tierToParams } from '../shared/endless.js';

/** Retry ladder length when a generated level fails validateLevel(). */
const MAX_ATTEMPTS = 8;

/**
 * Prime stride between retry seeds. The primary seed is always the level
 * number itself; retries offset by a prime stride so a retry for level N can
 * never alias the primary seed of another level (which would serve two
 * identical consecutive boards).
 */
const ATTEMPT_SEED_STRIDE = 7919;

/**
 * Tier used when the curated corpus carries no recognisable difficulty at
 * all (no chosen game is in that state today). The endless ladder's top tier
 * is the conservative choice: continuation is never easier than the ladder.
 */
const DEFAULT_TIER = 10;

/**
 * Is this a portal build (any portal)? Same site/portal rule as
 * share-policy.js: read at call time so tests can stub the env per case.
 *
 * @returns {boolean} True when generated continuation is active.
 */
export function continuationEnabled() {
  return import.meta.env?.VITE_PORTAL !== undefined;
}

/**
 * The hardest difficulty present in a game's curated corpus.
 *
 * @param {Array<{difficulty?: number|string}>} levels - Curated levels.
 * @returns {number|string|null} The hardest difficulty value, or null when
 *   the corpus has no numeric/string difficulty field.
 */
export function hardestCuratedDifficulty(levels) {
  let hardest = null;
  for (const level of levels) {
    const d = level?.difficulty;
    if (d === null || d === undefined) continue;
    if (hardest === null || d > hardest) hardest = d;
  }
  return hardest;
}

/**
 * Invert the endless tier ladder for one game: find the tier whose mapped
 * difficulty is closest to a target difficulty.
 *
 * Float-difficulty games (water-sort, bus-jam) get the nearest tier by
 * absolute distance; string-difficulty games (e.g. parking-escape) get the
 * lowest tier whose mapped difficulty string equals the target.
 *
 * @param {string} gameId
 * @param {number|string|null} difficulty - Target (usually the hardest
 *   curated difficulty).
 * @returns {number|null} Tier 1-10, or null when nothing matches.
 */
export function tierForDifficulty(gameId, difficulty) {
  if (difficulty === null || difficulty === undefined) return null;

  if (typeof difficulty !== 'number') {
    for (let tier = 1; tier <= 10; tier++) {
      if (tierToParams(gameId, tier).difficulty === difficulty) return tier;
    }
    return null;
  }

  let bestTier = null;
  let bestDistance = Infinity;
  for (let tier = 1; tier <= 10; tier++) {
    const mapped = tierToParams(gameId, tier).difficulty;
    if (typeof mapped !== 'number') continue;
    const distance = Math.abs(mapped - difficulty);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTier = tier;
    }
  }
  return bestTier;
}

/**
 * Check a generated level with the generator's own validator.
 * Generators without a validateLevel export are trusted (their
 * generateLevel is expected to self-validate); every chosen game exports it.
 *
 * @param {Object} generator - Injected generator module.
 * @param {Object} level
 * @returns {boolean}
 */
function solvable(generator, level) {
  if (typeof generator.validateLevel !== 'function') return true;
  return generator.validateLevel(level)?.valid === true;
}

/**
 * Create the level continuation for one game.
 *
 * @param {Object} options
 * @param {string} options.gameId - Game identifier (endless.js key).
 * @param {Object} options.generator - The game's generator module, injected
 *   for testability exactly as createEndlessSession takes it.
 * @param {Array<Object>} options.levels - The curated corpus (levels.json),
 *   used both for curated hand-off and for the hardest-tier derivation.
 * @returns {{levelFor: (n: number) => (Object|null|undefined), curatedCount: number, tier: number}}
 */
export function createContinuation({ gameId, generator, levels = [] }) {
  const curatedCount = levels.length;
  const tier = tierForDifficulty(gameId, hardestCuratedDifficulty(levels)) ?? DEFAULT_TIER;
  const cache = new Map();

  /**
   * Get the level with the given 1-based level number.
   *
   * Curated levels come from the corpus untouched. Level numbers beyond the
   * corpus generate deterministically through createEndlessSession: a fresh
   * session at levelIndex 0 seeded with the level number makes the session's
   * first nextLevel() generate from exactly that seed at the curated tier
   * (endless.js uses seed = sessionSeed + levelIndex + attempt).
   *
   * @param {number} levelNumber - 1-based absolute level number.
   * @returns {Object|null|undefined} The level, null when generation could
   *   not produce a solvable board, undefined for invalid level numbers.
   */
  function levelFor(levelNumber) {
    if (!Number.isInteger(levelNumber) || levelNumber < 1) return undefined;
    if (levelNumber <= curatedCount) return levels[levelNumber - 1];
    if (cache.has(levelNumber)) return cache.get(levelNumber);

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const sessionSeed = levelNumber + attempt * ATTEMPT_SEED_STRIDE;
      const session = createEndlessSession(gameId, generator, {
        sessionSeed,
        initialTier: tier,
      });
      const level = session.nextLevel();
      if (level && solvable(generator, level)) {
        cache.set(levelNumber, level);
        return level;
      }
    }
    return null;
  }

  return { levelFor, curatedCount, tier };
}

export default { continuationEnabled, hardestCuratedDifficulty, tierForDifficulty, createContinuation };
