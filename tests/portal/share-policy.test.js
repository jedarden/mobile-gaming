// Unit tests for the share-UI gate (plan §6.4 DN-7, bead mobgame-87af068f).
//
// shareUiAllowed() must keep share UI on the SITE unconditionally (the site
// is not a portal build: only vite.portal.config.js defines VITE_PORTAL) and
// gate it on portal.capabilities.share for portal builds. Without that
// distinction every portal gate would strip the feature off the site build
// too, because the site's none adapter advertises all-false capabilities.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { shareUiAllowed } from '../../src/portal/share-policy.js';
import * as portal from '../../src/portal/portal.js';

afterEach(() => {
  vi.unstubAllEnvs();
  // Restore the capabilities object the portal facade exported (tests write
  // into it to simulate adapter syncs).
  portal.capabilities.share = false;
});

describe('shareUiAllowed', () => {
  it('site build (VITE_PORTAL undefined): allowed even with all-false capabilities', () => {
    vi.stubEnv('VITE_PORTAL', undefined);
    portal.capabilities.share = false;
    expect(shareUiAllowed()).toBe(true);
  });

  it('portal build with share capability: allowed', () => {
    vi.stubEnv('VITE_PORTAL', 'crazygames');
    portal.capabilities.share = true;
    expect(shareUiAllowed()).toBe(true);
  });

  it('portal build without share capability: not allowed (crazygames/fake/none shape)', () => {
    vi.stubEnv('VITE_PORTAL', 'crazygames');
    portal.capabilities.share = false;
    expect(shareUiAllowed()).toBe(false);
  });
});
