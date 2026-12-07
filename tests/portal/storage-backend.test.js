/**
 * Portal storage backend — plan §6.1 DN-5, §7.1 portal save, EC-06.
 *
 * Covers the acceptance set for mobgame-98d5dd63:
 *  - backend swap reaches hints.js tokens (module-level backend)
 *  - allow-list filtering (replay/history/site keys dropped)
 *  - size refusal with a 2x fixture + portal_error{stage:'save-size'}
 *  - no localStorage writes under the CrazyGames backend (spy)
 *  - round-trip of Water Sort progress through a stubbed SDK.data
 *  - portal.init() installs the backend before the game runs
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ─── localStorage spy (must be installed before any default-backend call) ────
// Same shape as the storage.test.js mock; implementations are re-bound in
// beforeEach because the vitest config runs restoreMocks.

let _lsStore = {};

const localStorageSpy = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(() => { _lsStore = {}; }),
  get length() { return Object.keys(_lsStore).length; },
  key: vi.fn(),
};

Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageSpy,
  writable: true,
  configurable: true,
});

function rebindLocalStorage() {
  _lsStore = {};
  localStorageSpy.getItem.mockImplementation((k) => _lsStore[k] ?? null);
  localStorageSpy.setItem.mockImplementation((k, v) => { _lsStore[k] = String(v); });
  localStorageSpy.removeItem.mockImplementation((k) => { delete _lsStore[k]; });
  localStorageSpy.key.mockImplementation((i) => Object.keys(_lsStore)[i] ?? null);
}

// ─── stubbed CrazyGames SDK.data ─────────────────────────────────────────────

function createStubSdkData() {
  const store = new Map();
  return {
    store,
    getItem: vi.fn((k) => (store.has(k) ? store.get(k) : null)),
    setItem: vi.fn((k, v) => { store.set(k, String(v)); }),
    removeItem: vi.fn((k) => { store.delete(k); }),
  };
}

// ─── module loading / window plumbing ────────────────────────────────────────

let portalLog;

async function loadModules() {
  vi.resetModules();
  const storage = await import('../../src/shared/storage.js');
  const backend = await import('../../src/portal/storage-backend.js');
  return { storage, backend };
}

function installCrazyBackend(sdkData, modules, options) {
  modules.storage.setStorageBackend(modules.backend.createCrazyGamesBackend({
    sdkData: () => sdkData,
    ...options,
  }));
}

beforeEach(() => {
  rebindLocalStorage();
  portalLog = [];
  globalThis.window = {
    location: { href: 'https://portal.test/game/?mgTrace=1' },
    __mgPortalLog: portalLog,
  };
});

afterEach(() => {
  delete globalThis.window;
  vi.unstubAllEnvs();
});

// ─── default backend ─────────────────────────────────────────────────────────

describe('storage backend plumbing', () => {
  it('defaults to localStorage and validates the backend shape', async () => {
    const { storage, backend } = await loadModules();

    expect(storage.set('settings', { sound: true })).toBe(true);
    expect(localStorageSpy.setItem).toHaveBeenCalledWith('mg:settings', expect.any(String));
    expect(storage.get('settings')).toEqual({ sound: true });

    expect(() => storage.setStorageBackend({ getItem: () => null })).toThrow(TypeError);
    // Reset accepts null and restores the default.
    storage.setStorageBackend(null);
    expect(storage.getStorageBackend()).toHaveProperty('keys');
    expect(backend.isAllowedStorageKey('mg:settings')).toBe(true);
  });

  it('isAllowedStorageKey matches progress keys and rejects site-only keys', async () => {
    const { backend } = await loadModules();
    const { isAllowedStorageKey } = backend;

    // Per-game progress (StorageManager doubles the mg: prefix).
    expect(isAllowedStorageKey('mg:mg:water-sort:progress')).toBe(true);
    expect(isAllowedStorageKey('mg:mg:giant-runner:state')).toBe(true);
    expect(isAllowedStorageKey('mg:mg:bus-jam:progress')).toBe(true);
    // Fixed allow-list.
    expect(isAllowedStorageKey('mg:settings')).toBe(true);
    expect(isAllowedStorageKey('mg:stats')).toBe(true);
    expect(isAllowedStorageKey('mg:hint-tokens')).toBe(true);
    expect(isAllowedStorageKey('mg:rewarded-grants')).toBe(true);

    // Dropped: replay/history, analytics, daily, meta, scores, site chrome.
    expect(isAllowedStorageKey('mg:playHistory')).toBe(false);
    expect(isAllowedStorageKey('mg:gameRing')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:daily')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:meta')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:global:analytics')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:water-sort:scores')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:water-sort:progress:evil')).toBe(false);
    expect(isAllowedStorageKey('mg:mg:Water-Sort:progress')).toBe(false);
    expect(isAllowedStorageKey('settings')).toBe(false);
    expect(isAllowedStorageKey('mg:')).toBe(false);
  });
});

// ─── CrazyGames backend through StorageManager ───────────────────────────────

describe('CrazyGames SDK.data backend', () => {
  it('routes hint tokens through the module-level backend into SDK.data', async () => {
    const sdkData = createStubSdkData();
    const modules = await loadModules();
    installCrazyBackend(sdkData, modules);
    // hints.js constructs its OWN StorageManager at import time — the swap
    // must reach it through the module-level backend, not instance state.
    const hints = await import('../../src/shared/hints.js');

    expect(hints.getHintTokens()).toBe(5);
    expect(hints.spendHintToken()).toBe(true);
    expect(hints.getHintTokens()).toBe(4);

    const raw = sdkData.store.get('mg:hint-tokens');
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw).data.count).toBe(4);
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();
  });

  it('stores only allow-listed keys; replay/history/site writes are dropped', async () => {
    const sdkData = createStubSdkData();
    const modules = await loadModules();
    const { storage } = modules;
    installCrazyBackend(sdkData, modules);

    expect(storage.set('mg:water-sort:progress', { currentLevelIndex: 2 })).toBe(true);
    expect(storage.set('settings', { soundEnabled: true })).toBe(true);
    expect(storage.set('stats', { 'water-sort': { lastLevel: 2 } })).toBe(true);
    expect(storage.set('rewarded-grants', { date: '2026-12-07', count: 1 })).toBe(true);

    // Dropped keys — portal_error-free silent no-ops that never reach SDK.data.
    storage.set('mg:daily', { streak: 4 });
    storage.set('playHistory', { 'water-sort': 3 });
    storage.set('gameRing', ['water-sort', 'bus-jam']);
    storage.set('mg:global:analytics', [{ n: 'level_complete' }]);
    storage.set('mg:water-sort:scores', { 0: 120 });

    const stored = Array.from(sdkData.store.keys()).sort();
    expect(stored).toEqual([
      'mg:mg:water-sort:progress',
      'mg:portal-save-index',
      'mg:rewarded-grants',
      'mg:settings',
      'mg:stats',
    ].sort());
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();
  });

  it('never touches localStorage for any StorageManager operation (spy)', async () => {
    const sdkData = createStubSdkData();
    const modules = await loadModules();
    const { storage } = modules;
    installCrazyBackend(sdkData, modules);

    // Module-level convenience functions (the default manager)...
    storage.set('settings', { a: 1 });
    storage.get('settings');
    storage.get('never-written', 'fallback');
    storage.del('settings');
    storage.set('stats', {});
    storage.clear();
    // ...and a fresh instance (how hints.js uses it), including the
    // class-level getUsage()/clear() enumeration paths.
    const sm = new storage.StorageManager();
    sm.set('hint-tokens', { date: '2026-12-07', count: 3 });
    expect(sm.getUsage()).toBeGreaterThan(0);
    sm.clear();

    expect(localStorageSpy.getItem).not.toHaveBeenCalled();
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();
    expect(localStorageSpy.removeItem).not.toHaveBeenCalled();
    expect(localStorageSpy.key).not.toHaveBeenCalled();
    expect(localStorageSpy.clear).not.toHaveBeenCalled();
  });

  it('refuses writes that would take the SDK total past 64 KiB (2x fixture)', async () => {
    const sdkData = createStubSdkData();
    const modules = await loadModules();
    const { storage, backend } = modules;
    installCrazyBackend(sdkData, modules);

    const half = 'x'.repeat(32 * 1024); // ~half the budget per wrapped value
    expect(storage.set('mg:water-sort:progress', half)).toBe(true);
    expect(sdkData.store.has('mg:mg:water-sort:progress')).toBe(true);

    // Second half-size write on another game would take the total to ~2x the
    // budget: refused, traced as portal_error{stage:'save-size'}, and the
    // first (last good) save stays intact.
    expect(storage.set('mg:brain-teaser:progress', half)).toBe(true); // returns true: session-cached
    expect(sdkData.store.has('mg:mg:brain-teaser:progress')).toBe(false);
    expect(sdkData.store.get('mg:mg:water-sort:progress')).toContain('xxxx');
    expect(portalLog).toContainEqual(expect.objectContaining({
      method: 'portal_error',
      args: [expect.objectContaining({ stage: 'save-size' })],
    }));

    // A single 2x-budget value is refused on its own.
    const double = 'y'.repeat(backend.SAVE_BUDGET_BYTES * 2);
    storage.set('settings', double);
    expect(sdkData.store.has('mg:settings')).toBe(false);

    // Removal still works and frees budget for a later write.
    storage.del('mg:water-sort:progress');
    expect(storage.set('mg:brain-teaser:progress', half)).toBe(true);
    expect(sdkData.store.has('mg:mg:brain-teaser:progress')).toBe(true);
  });

  it('round-trips Water Sort progress across a reload through stubbed SDK.data', async () => {
    const sdkData = createStubSdkData();

    // Session 1: the game entry right after portal.init() installed the backend.
    {
      const modules = await loadModules();
      const { storage } = modules;
      installCrazyBackend(sdkData, modules);

      // game.js saveGameState() shape (mid-level board on level 3).
      storage.set('mg:water-sort:progress', {
        currentLevelIndex: 3,
        isDailyMode: false,
        tubes: [{ id: 0, segments: [1, 2] }],
        maxSegments: 4,
        moves: 5,
        selectedTube: null,
        historyDepth: 2,
      });
      // game.js loadProgress()/saveProgress() run through the stats helpers.
      storage.updateGameStats('water-sort', { lastLevel: 3 });
      storage.updateGameStats('water-sort', { played: 1, completed: 1, stars: 3 });
    }

    // Session 2: fresh modules (a reload) over the same SDK storage.
    const modules2 = await loadModules();
    installCrazyBackend(sdkData, modules2);
    const stats = modules2.storage.getGameStats('water-sort');
    expect(stats.lastLevel).toBe(3);
    expect(stats.completed).toBe(1);
    expect(stats.stars).toBe(3);

    const saved = modules2.storage.get('mg:water-sort:progress', null);
    expect(saved).not.toBeNull();
    expect(saved.currentLevelIndex).toBe(3);
    expect(saved.tubes).toEqual([{ id: 0, segments: [1, 2] }]);
    expect(saved.moves).toBe(5);
  });

  it('degrades to reads-without-saves when the SDK data module is missing', async () => {
    const modules = await loadModules();
    const { storage, backend } = modules;
    storage.setStorageBackend(backend.createCrazyGamesBackend({ sdkData: () => undefined }));

    expect(storage.get('settings', 'default')).toBe('default');
    expect(storage.set('settings', { a: 1 })).toBe(true); // session-cached
    expect(storage.get('settings')).toEqual({ a: 1 });
    expect(new storage.StorageManager().getUsage()).toBe(0);
    expect(() => storage.clear()).not.toThrow();
  });
});

// ─── install point ───────────────────────────────────────────────────────────

describe('installStorageBackend', () => {
  it("portal.init() installs the crazygames backend before the game is constructed", async () => {
    vi.stubEnv('VITE_PORTAL', 'crazygames');
    const sdkData = createStubSdkData();
    let sdkInitCalls = 0;
    globalThis.window = {
      CrazyGames: {
        SDK: {
          init: vi.fn(async () => { sdkInitCalls += 1; return { environment: 'crazygames' }; }),
          data: sdkData,
          game: {},
          ad: {},
          user: {},
        },
      },
      location: { href: 'https://portal.test/game/?mgTrace=1' },
      __mgPortalLog: portalLog,
    };

    vi.resetModules();
    const portal = await import('../../src/portal/portal.js');
    // The vitest alias binds the none adapter (site parity), so init()
    // resolves without the SDK — irrelevant here: the storage backend is
    // chosen by VITE_PORTAL, not by the bound adapter.
    const pending = portal.init();

    // The backend must be live already — the game entry constructs the game
    // right after portal.init() resolves, and its first writes must reach
    // SDK.data, never localStorage, even while init is still settling.
    const storage = await import('../../src/shared/storage.js');
    storage.set('settings', { via: 'portal-init' });
    expect(sdkData.store.has('mg:settings')).toBe(true);
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();

    await pending;
    expect(portalLog.map((e) => e.method)).toContain('storage-backend');
  });

  it("leaves the localStorage default for the site and a Phase 2 hook for youtube", async () => {
    const { storage, backend } = await loadModules();
    expect(backend.installStorageBackend()).toBe('default');
    expect(storage.set('settings', { site: true })).toBe(true);
    expect(localStorageSpy.setItem).toHaveBeenCalledWith('mg:settings', expect.any(String));

    vi.stubEnv('VITE_PORTAL', 'youtube');
    expect(backend.installStorageBackend()).toBe('youtube');
    // Phase 2 hook: the localStorage default is retained until the ytgame
    // backend exists — writes still land in localStorage.
    expect(storage.set('settings', { still: 'local' })).toBe(true);
    expect(localStorageSpy.setItem).toHaveBeenCalledWith('mg:settings', expect.stringContaining('still'));
  });
});
