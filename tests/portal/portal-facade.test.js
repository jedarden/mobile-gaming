import { beforeEach, describe, expect, it, vi } from 'vitest';

const adapterState = vi.hoisted(() => ({
  capabilities: { ads: true, rewarded: true, cloudSave: false, score: false, share: false },
  init: vi.fn(() => Promise.resolve()),
  loadingStart: vi.fn(),
  loadingStop: vi.fn(),
  gameReady: vi.fn(),
  gameplayStart: vi.fn(),
  gameplayStop: vi.fn(),
  happyTime: vi.fn(),
  requestAd: vi.fn(() => Promise.resolve('shown')),
  rewardedAvailable: vi.fn(() => Promise.resolve(true)),
  onPause: vi.fn(),
  onResume: vi.fn(),
  onAudioChange: vi.fn(),
  reportScore: vi.fn(),
  getLocale: vi.fn(() => Promise.resolve('en-US')),
}));

// The vitest config aliases '@portal/adapter' to the real none adapter (site
// parity), so the mock must mirror the original module's export shape —
// including its default export — for vitest's namespace validation.
vi.mock('@portal/adapter', () => ({ ...adapterState, default: adapterState }), { virtual: true });

async function loadPortal() {
  vi.resetModules();
  return import('../../src/portal/portal.js');
}

function setUrl(url) {
  globalThis.window = { ...globalThis.window, location: { href: url } };
}

beforeEach(() => {
  vi.useRealTimers();
  for (const fn of Object.values(adapterState)) {
    if (typeof fn?.mockReset === 'function') fn.mockReset();
  }
  adapterState.capabilities = {
    ads: true, rewarded: true, cloudSave: false, score: false, share: false,
  };
  adapterState.init.mockResolvedValue(undefined);
  adapterState.requestAd.mockResolvedValue('shown');
  adapterState.rewardedAvailable.mockResolvedValue(true);
  adapterState.getLocale.mockResolvedValue('en-US');
  delete globalThis.window;
});

describe('portal facade', () => {
  it('applies the three-level grace, in-play guard, and rewarded-exclusive transition', async () => {
    const portal = await loadPortal();
    expect(await portal.adBreak('level-complete')).toBe('skipped-policy');
    expect(await portal.adBreak('level-complete')).toBe('skipped-policy');
    expect(await portal.adBreak('level-complete', { inPlay: true })).toBe('skipped-policy');
    expect(await portal.adBreak('level-complete', {
      inPlay: false,
      levelsCompletedThisSession: 3,
      rewardedOfferedThisTransition: true,
    })).toBe('skipped-policy');
    expect(adapterState.requestAd).not.toHaveBeenCalled();

    expect(await portal.adBreak('level-complete', {
      inPlay: false,
      levelsCompletedThisSession: 3,
    })).toBe('shown');
    expect(adapterState.requestAd).toHaveBeenCalledWith('midgame', expect.any(Object));
  });

  it('returns busy across ad methods while one ad is in flight', async () => {
    let resolveAd;
    adapterState.requestAd.mockImplementationOnce(() => new Promise((resolve) => {
      resolveAd = resolve;
    }));
    const portal = await loadPortal();
    const pending = portal.adBreak('level-complete', { levelsCompletedThisSession: 3 });
    expect(await portal.rewarded()).toBe('busy');
    expect(await portal.adBreak('level-complete', { levelsCompletedThisSession: 3 })).toBe('busy');
    resolveAd('shown');
    expect(await pending).toBe('shown');
    expect(adapterState.requestAd).toHaveBeenCalledTimes(1);
  });

  it('uses the 30-second watchdog for a lost ad callback', async () => {
    vi.useFakeTimers();
    adapterState.requestAd.mockImplementation(() => new Promise(() => {}));
    const portal = await loadPortal();
    const pending = portal.adBreak('level-complete', { levelsCompletedThisSession: 3 });
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(pending).resolves.toBe('unavailable');
  });

  it('falls back to none after an init exception or five-second timeout', async () => {
    adapterState.init.mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers();
    const portal = await loadPortal();
    const pending = portal.init();
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toBeUndefined();
    expect(portal.capabilities.ads).toBe(false);
    expect(await portal.adBreak('level-complete', { levelsCompletedThisSession: 3 }))
      .toBe('unavailable');
  });

  it('downgrades on adapter exceptions and traces only with the runtime query switch', async () => {
    const portal = await loadPortal();
    setUrl('https://example.test/game?mgTrace=1');
    adapterState.loadingStart.mockImplementation(() => { throw new Error('boom'); });
    portal.loadingStart();
    expect(portal.capabilities.ads).toBe(false);
    expect(window.__mgPortalLog.map((entry) => entry.method)).toEqual([
      'loadingStart', 'portal_error',
    ]);

    setUrl('https://example.test/game');
    portal.loadingStop();
    expect(window.__mgPortalLog).toHaveLength(2);
  });
});
