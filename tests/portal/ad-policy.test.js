import { describe, expect, it } from 'vitest';
import { isMidgameAllowed } from '../../src/portal/ad-policy.js';

describe('portal ad policy', () => {
  it('has no midgame ad before three completed levels', () => {
    expect(isMidgameAllowed({ levelsCompletedThisSession: 0 })).toBe(false);
    expect(isMidgameAllowed({ levelsCompletedThisSession: 2 })).toBe(false);
    expect(isMidgameAllowed({ levelsCompletedThisSession: 3 })).toBe(true);
  });

  it('blocks ads during play and when rewarded was offered on the transition', () => {
    expect(isMidgameAllowed({ levelsCompletedThisSession: 3, inPlay: true })).toBe(false);
    expect(isMidgameAllowed({
      levelsCompletedThisSession: 3,
      rewardedOfferedThisTransition: true,
    })).toBe(false);
  });
});
