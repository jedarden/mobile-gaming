/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPortalConfig } from '../../vite.portal.config.js';

const originalTouchPoints = Object.getOwnPropertyDescriptor(navigator, 'maxTouchPoints');
const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, 'userAgent');

afterEach(() => {
  delete window.CrazyGames;
  if (originalTouchPoints) Object.defineProperty(navigator, 'maxTouchPoints', originalTouchPoints);
  else delete navigator.maxTouchPoints;
  if (originalUserAgent) Object.defineProperty(navigator, 'userAgent', originalUserAgent);
  else delete navigator.userAgent;
  vi.doUnmock('@portal/adapter');
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('portal device compliance', () => {
  it('prefers CrazyGames systemInfo over conflicting touch and user agent hints', async () => {
    const device = { type: 'desktop' };
    window.CrazyGames = {
      SDK: {
        init: vi.fn(async () => ({ environment: 'crazygames' })),
        user: { systemInfo: { device } },
      },
    };
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Linux; Android 12; Pixel 6)',
    });

    vi.resetModules();
    const adapter = await import('../../src/portal/adapters/crazygames.js');
    vi.doMock('@portal/adapter', () => adapter);
    const portal = await import('../../src/portal/portal.js');
    const { isMobile } = await import('../../src/shared/capabilities.js');
    await adapter.init();

    expect(portal.deviceType()).toBe('desktop');
    expect(isMobile()).toBe(false);
    device.type = 'tablet';
    expect(isMobile()).toBe(true);
    device.type = 'mobile';
    expect(isMobile()).toBe(true);
  });

  it.each(['crazygames', 'none'])('adds every body selection rule to %s builds', (portal) => {
    const config = createPortalConfig({ game: 'water-sort', portal });
    const transform = config.plugins.find((plugin) => plugin.name === 'portal-html-transform');
    const html = transform.transformIndexHtml.handler('<html><head></head><body></body></html>');
    expect(html).toMatch(/body\s*\{[^}]*-webkit-user-select:\s*none;[^}]*-moz-user-select:\s*none;[^}]*-ms-user-select:\s*none;[^}]*user-select:\s*none;/);
    if (portal === 'crazygames') {
      expect(html.indexOf('crazygames-sdk-v3.js')).toBeLessThan(html.indexOf('<style>'));
    }
  });
});
