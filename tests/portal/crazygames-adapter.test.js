import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  delete globalThis.window;
});

async function loadAdapter() {
  vi.resetModules();
  return import('../../src/portal/adapters/crazygames.js');
}

describe('CrazyGames SDK v3 adapter', () => {
  it('initializes before game lifecycle calls and maps the SDK methods', async () => {
    const calls = [];
    const sdk = {
      init: vi.fn(async () => {
        calls.push('init');
        return { environment: 'crazygames' };
      }),
      game: {
        loadingStart: vi.fn(() => calls.push('loadingStart')),
        loadingStop: vi.fn(() => calls.push('loadingStop')),
        gameplayStart: vi.fn(() => calls.push('gameplayStart')),
        gameplayStop: vi.fn(() => calls.push('gameplayStop')),
        happytime: vi.fn(() => calls.push('happytime')),
      },
      ad: { requestAd: vi.fn() },
      user: { systemInfo: { locale: 'fr-FR' } },
    };
    globalThis.window = { CrazyGames: { SDK: sdk } };
    const adapter = await loadAdapter();

    await adapter.init();
    adapter.loadingStart();
    adapter.loadingStop();
    adapter.gameplayStart();
    adapter.gameplayStop();
    adapter.happyTime();

    expect(calls).toEqual([
      'init', 'loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'happytime',
    ]);
    expect(await adapter.getLocale()).toBe('fr-FR');
  });

  it.each(['adsDisabled', 'unfilled', 'adblock', 'adCooldown', 'other'])('resolves every adError code as unavailable (%s)', async (code) => {
      const sdk = {
        init: vi.fn(async () => ({ environment: 'crazygames' })),
        ad: {
          requestAd: vi.fn((_kind, callbacks) => callbacks.adError(code)),
          hasAdblock: vi.fn(async () => false),
        },
      };
      globalThis.window = { CrazyGames: { SDK: sdk } };
      const adapter = await loadAdapter();
      await adapter.init();
      const seen = [];
      await expect(adapter.requestAd('midgame', { adError: (value) => seen.push(value) }))
        .resolves.toBe('unavailable');
      expect(seen).toEqual([code]);
      expect(await adapter.rewardedAvailable()).toBe(true);
    });

  it('treats a disabled SDK environment as the none adapter', async () => {
    const sdk = {
      init: vi.fn(async () => ({ environment: 'disabled' })),
      game: { loadingStart: vi.fn() },
      ad: { requestAd: vi.fn() },
    };
    globalThis.window = { CrazyGames: { SDK: sdk } };
    const adapter = await loadAdapter();
    await adapter.init();
    adapter.loadingStart();
    expect(adapter.capabilities.ads).toBe(false);
    expect(sdk.game.loadingStart).not.toHaveBeenCalled();
    await expect(adapter.requestAd('midgame')).resolves.toBe('unavailable');
  });

  it('reads device type from systemInfo only after an enabled SDK initializes', async () => {
    const device = { type: 'desktop' };
    const sdk = {
      init: vi.fn(async () => ({ environment: 'crazygames' })),
      user: { systemInfo: { device } },
    };
    globalThis.window = { CrazyGames: { SDK: sdk } };
    const adapter = await loadAdapter();
    expect(adapter.deviceType()).toBeUndefined();
    await adapter.init();
    expect(adapter.deviceType()).toBe('desktop');
    device.type = 'tablet';
    expect(adapter.deviceType()).toBe('tablet');
  });

  it('reports the initial audio setting and each SDK settings change as enabled booleans', async () => {
    let settingsChanged;
    const sdk = {
      init: vi.fn(async () => ({ environment: 'crazygames' })),
      game: {
        settings: { muteAudio: true },
        addSettingsChangeListener: vi.fn((listener) => { settingsChanged = listener; }),
      },
    };
    globalThis.window = { CrazyGames: { SDK: sdk } };
    const adapter = await loadAdapter();
    const earlyListener = vi.fn();
    adapter.onAudioChange(() => { throw new Error('consumer failed'); });
    adapter.onAudioChange(earlyListener);
    await expect(adapter.init()).resolves.toBeUndefined();
    expect(earlyListener).toHaveBeenLastCalledWith(false);
    expect(sdk.game.addSettingsChangeListener).toHaveBeenCalledOnce();

    const lateListener = vi.fn();
    adapter.onAudioChange(lateListener);
    expect(lateListener).toHaveBeenLastCalledWith(false);
    settingsChanged({ muteAudio: false });
    expect(earlyListener).toHaveBeenLastCalledWith(true);
    expect(lateListener).toHaveBeenLastCalledWith(true);
    settingsChanged({ muteAudio: true });
    expect(lateListener).toHaveBeenLastCalledWith(false);
  });
});
