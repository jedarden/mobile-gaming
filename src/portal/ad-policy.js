/**
 * Pure ad-placement policy.
 *
 * The facade owns any session bookkeeping and timing. This module deliberately
 * has no timers or mutable state so callers can use it for every transition.
 */

export const MIN_LEVELS_BEFORE_MIDGAME = 3;

/**
 * Return whether a midgame ad may be requested for this transition.
 *
 * @param {object} state
 * @param {boolean} state.inPlay
 * @param {number} state.levelsCompletedThisSession
 * @param {boolean} state.rewardedOfferedThisTransition
 */
export function isMidgameAllowed({
  inPlay = false,
  levelsCompletedThisSession = 0,
  rewardedOfferedThisTransition = false,
} = {}) {
  return !inPlay
    && levelsCompletedThisSession >= MIN_LEVELS_BEFORE_MIDGAME
    && !rewardedOfferedThisTransition;
}

// Friendly aliases keep the pure predicate easy to discover without creating
// separate policy implementations.
export const canRequestMidgame = isMidgameAllowed;
export const canShowMidgame = isMidgameAllowed;

export default isMidgameAllowed;
