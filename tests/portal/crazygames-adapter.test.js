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
});
