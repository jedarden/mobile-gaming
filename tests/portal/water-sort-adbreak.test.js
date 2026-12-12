/**
 * Water Sort × portal facade integration — the DN-8 ad-break contract.
 *
 * Drives the REAL game module, REAL shared/retry.js and REAL portal facade
 * over a fake adapter (plan §4: the fake adapter is the game-side oracle):
 *   - boot brackets (init → loadingStart … loadingStop, §6.5)
 *   - levels 1-2 complete → no midgame request; levels 3 and 4 → midgame at
 *     the WIN overlay's Next press (3-level session grace)
 *   - HUD prev/next never reaches the adapter (DN-8)
 *   - next level loads ≤ 500 ms after adBreak resolves 'unavailable'
 *   - a double-click on Next during a pending ad advances exactly one level
 *
 * Runs in the repo's default node vitest environment (the virtual
 * '@portal/adapter' mock only intercepts there — vite cannot statically
 * resolve the portal-build alias in the jsdom environment) with a jsdom
 * document installed as the globals the game code reads.
 */
import { JSDOM } from 'jsdom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Fake adapter, virtual: '@portal/adapter' only exists in portal builds; the
// test binds it here exactly as vite.portal.config.js would.
const h = vi.hoisted(() => ({
  adapter: {
    capabilities: { ads: true, rewarded: true, cloudSave: false, score: false, share: false },
    init: vi.fn(() => Promise.resolve()),
    loadingStart: vi.fn(),
    loadingStop: vi.fn(),
    gameReady: vi.fn(),
    gameplayStart: vi.fn(),
    gameplayStop: vi.fn(),
    happyTime: vi.fn(),
    requestAd: vi.fn(() => Promise.resolve('unavailable')),
    rewardedAvailable: vi.fn(() => Promise.resolve(false)),
    onPause: vi.fn(),
    onResume: vi.fn(),
    onAudioChange: vi.fn(),
    reportScore: vi.fn(),
    getLocale: vi.fn(() => Promise.resolve('en-US')),
  },
  // Cross-method SDK call order (Scenario 1: init resolves before any other
  // SDK call; loadingStart/loadingStop bracket boot).
  sdkCalls: [],
}));

// Same shape rule as portal-facade.test.js: the vitest alias resolves this
// specifier to the none adapter, so the mock carries its default export too.
vi.mock('@portal/adapter', () => ({ ...h.adapter, default: h.adapter }), { virtual: true });

// In-memory storage backend (StorageManager semantics the game and the
// RetryOverlay failure counter actually use).
const store = vi.hoisted(() => ({ map: new Map() }));
vi.mock('../../src/shared/storage.js', () => {
  const map = store.map;
  const storage = {
    get: (key, defaultValue = null) => (map.has(key) ? map.get(key) : defaultValue),
    set: (key, value) => { map.set(key, value); return true; },
    delete: (key) => map.delete(key),
    clear: () => map.clear(),
  };
  return {
    storage,
    get: (key, d) => storage.get(key, d),
    set: (key, v) => storage.set(key, v),
    del: (key) => storage.delete(key),
    clear: () => storage.clear(),
    isStorageAvailable: () => true,
    initStorage: async () => true,
    getSettings: () => ({
      soundEnabled: false,
      hapticEnabled: false,
      reducedMotion: false,
      reducedMotionSetByUser: true,
      colorBlind: false,
    }),
    updateSettings: () => ({}),
    getGameStats: () => ({ lastLevel: 0, played: 0, completed: 0, stars: 0 }),
    updateGameStats: async () => ({}),
  };
});

// Environmental modules the game imports. None of them is under test here;
// keeping them out removes Phaser/WebAudio/MediaRecorder surface from jsdom.
vi.mock('../../src/shared/meta.js', () => ({ awardLevelComplete: async () => ({}) }));
vi.mock('../../src/shared/accessibility.js', () => ({
  initAccessibility: () => {},
  announce: () => {},
  isReducedMotionEnabled: () => false,
}));
vi.mock('../../src/shared/color-blind.js', () => ({ isColorBlindEnabled: () => false }));
vi.mock('../../src/shared/daily.js', () => ({
  completeDailyChallenge: () => {},
  getGameDailySeed: () => 'daily-seed',
  isGameDailyCompleted: () => false,
}));
vi.mock('../../src/shared/level-nav.js', () => ({
  createLevelNav: () => ({
    strip: { style: {} },
    setCurrentLevel: () => {},
    completeLevel: () => {},
    completeDaily: () => {},
    destroy: () => {},
  }),
  getLevelProgress: () => ({}),
  resetLevelProgress: () => {},
  cleanupAll: () => {},
}));
// Daily mode generates its level through the real generator; bind it to the
// same one-pour fixture so the daily win drives the identical tap chain.
vi.mock('../../src/games/water-sort/generator.js', () => ({
  generateLevel: () => ({
    id: 'ws-adbreak-daily',
    difficulty: 0.5,
    optimal: 1,
    tubes: [['red'], ['red', 'red', 'red'], []],
    maxSegments: 4,
  }),
}));
vi.mock('../../src/games/water-sort/renderer.js', () => ({
  createRenderer: () => ({
    setReducedMotion: () => {},
    setColorBlindMode: () => {},
    setHintTube: () => {},
    resize: () => {},
    render: () => {},
    animatePour: async () => {},
    triggerTubePop: () => {},
  }),
}));
vi.mock('../../src/games/water-sort/input.js', () => ({
  createInput: () => ({ init: () => {}, destroy: () => {} }),
}));
vi.mock('../../src/shared/haptics.js', () => ({ haptic: () => {} }));
vi.mock('../../src/shared/audio.js', () => ({
  playSound: () => {},
  setSoundEnabled: () => {},
  resumeAudio: () => {},
  suspendAudio: () => {},
}));
vi.mock('../../src/shared/adaptive.js', () => ({ recordLevel: () => {} }));
vi.mock('../../src/shared/hints.js', () => ({
  createHintSession: () => ({ destroy: () => {}, showHint: () => {}, level: 0 }),
  getHintTokens: () => 3,
}));
vi.mock('../../src/shared/share.js', () => ({
  quickShare: () => {},
  generateShareText: () => '',
}));
vi.mock('../../src/shared/gameplay-share.js', () => ({
  createSolveRecorder: () => ({
    start: () => {},
    stop: () => {},
    isCapturing: () => false,
    shareSolve: () => {},
  }),
}));
vi.mock('../../src/shared/lifecycle.js', () => ({ setupPuzzleVisibilityHandler: () => {} }));

// The portal-bound modules load dynamically (after the virtual adapter mock
// is registered) exactly like tests/portal/portal-facade.test.js does.
let portal;
let ResultType;
let domWindow;

beforeAll(async () => {
  // One jsdom window per file. Its globals are installed BEFORE the imports:
  // game.js registers its DOMContentLoaded bootstrap at module scope, so the
  // document must exist by import time. The stubs are re-installed each test
  // because afterEach unstubAllGlobals also removes them (with the fetch stub).
  domWindow = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'http://localhost/games/water-sort/',
    pretendToBeVisual: true,
  }).window;
  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);

  ({ ResultType } = await import('../../src/shared/retry.js'));
  portal = await import('../../src/portal/portal.js');
  await import('../../src/games/water-sort/game.js');
});

const LIFECYCLE_METHODS = [
  'init', 'loadingStart', 'loadingStop', 'gameReady',
  'gameplayStart', 'gameplayStop', 'happyTime',
];

// Every level is a one-pour win: pour tube 0's single red segment onto the
// three reds in tube 1 — tube 1 completes (four uniform), tube 0 empties, so
// every non-empty tube is full and uniform (state.checkWin).
const LEVELS = [1, 2, 3, 4].map((n) => ({
  id: `ws-adbreak-${n}`,
  difficulty: 0.05,
  optimal: 1,
  tubes: [['red'], ['red', 'red', 'red'], []],
  maxSegments: 4,
}));

function installDom() {
  document.body.innerHTML = `
    <div class="game-container">
      <div id="hud">
        <span id="level-display"></span>
        <span id="moves-display"></span>
        <span id="tubes-display"></span>
        <span id="level-progress"></span>
        <button id="btn-undo"></button>
        <button id="btn-restart"></button>
        <button id="btn-prev"></button>
        <button id="btn-next"></button>
        <button id="btn-sound"></button>
        <button id="btn-settings"></button>
        <button id="btn-hint"></button>
        <button id="btn-share"></button>
      </div>
      <canvas id="game-canvas"></canvas>
      <div id="win-overlay"></div>
      <div>
        <button id="btn-replay"></button>
        <button id="btn-next-level"></button>
      </div>
      <div id="settings-overlay">
        <input id="setting-sound" type="checkbox" />
        <input id="setting-haptic" type="checkbox" />
        <input id="setting-motion" type="checkbox" />
        <input id="setting-color-blind" type="checkbox" />
        <button id="btn-close-settings"></button>
      </div>
    </div>`;
}

/** Boot one game through the module's real DOMContentLoaded bootstrap. */
async function bootGame() {
  window.__wsGame = undefined;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await vi.waitFor(() => {
    expect(window.__wsGame).toBeDefined();
    expect(window.__wsGame.levels).toHaveLength(LEVELS.length);
    expect(window.__wsGame.state).not.toBeNull();
    expect(window.__wsGame.state.status).toBe('playing');
  });
  return window.__wsGame;
}

/** Complete the current level through the real tap → pour → win chain. */
async function winCurrentLevel(game) {
  game.handleTubeTap(0); // select tube 0
  game.handleTubeTap(1); // pour its two blue segments into the empty tube 1
  await vi.waitFor(() => {
    expect(game.state.status).toBe('won');
    expect(game.retryOverlay.isVisible).toBe(true);
    expect(game.retryOverlay.resultType).toBe(ResultType.WIN);
  });
}

/**
 * Press the WIN overlay's Next Level button — the DN-8 ad-break point — and
 * wait for the transition to settle (overlay hidden, no ad pending).
 */
async function pressNext(game) {
  const btn = game.retryOverlay.element.querySelector('[data-action="next"]');
  expect(btn, 'WIN overlay renders a Next Level button').toBeTruthy();
  btn.click();
  await vi.waitFor(() => {
    expect(game.retryOverlay.isVisible).toBe(false);
    expect(game.retryOverlay.adPending).toBe(false);
  });
}

beforeEach(() => {
  store.map.clear();
  portal.resetSession();
  h.sdkCalls.length = 0;

  // restoreMocks resets implementations between tests; reinstall everything.
  for (const name of LIFECYCLE_METHODS) {
    h.adapter[name].mockReset();
    h.adapter[name].mockImplementation(() => { h.sdkCalls.push(name); });
  }
  h.adapter.init.mockImplementation(() => {
    h.sdkCalls.push('init');
    return Promise.resolve();
  });
  h.adapter.requestAd.mockReset();
  h.adapter.requestAd.mockImplementation(() => Promise.resolve('unavailable'));
  h.adapter.rewardedAvailable.mockReset();
  h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(false));
  h.adapter.getLocale.mockReset();
  h.adapter.getLocale.mockImplementation(() => Promise.resolve('en-US'));

  // jsdom globals before installDom: both the DOM fixture and the game read
  // them. (Hook order is registration order; there is a single beforeEach.)
  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);

  // Non-daily URL by default; the daily test pushes ?daily=true onto the
  // shared jsdom window and this reset keeps the mode from leaking.
  domWindow.history.pushState({}, '', '/games/water-sort/');

  installDom();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => LEVELS })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('water-sort portal ad break (DN-8)', () => {
  it('brackets boot init → loadingStart … loadingStop, with gameplay on level start', async () => {
    const game = await bootGame();

    // init resolves before any other SDK call (Scenario 1).
    expect(h.sdkCalls[0]).toBe('init');
    expect(h.sdkCalls).toContain('loadingStart');
    expect(h.sdkCalls.indexOf('loadingStart')).toBeGreaterThan(0);
    // First level start is gameplay; the loading bracket closes after it.
    expect(h.sdkCalls).toContain('gameplayStart');
    expect(h.sdkCalls.indexOf('loadingStop')).toBeGreaterThan(h.sdkCalls.indexOf('gameplayStart'));
    expect(game.currentLevelIndex).toBe(0);
  });

  it('emits session, level, hint, abandon, completion and ad events in order', async () => {
    vi.stubGlobal('localStorage', domWindow.localStorage);
    vi.stubEnv('VITE_PORTAL', 'fake');
    domWindow.localStorage.removeItem('mg:global:analytics');
    const game = await bootGame();
    const events = () => JSON.parse(domWindow.localStorage.getItem('mg:global:analytics') || '[]');
    expect(events().map(({ name }) => name)).toEqual(['session_start', 'level_start']);
    game.hintSession.showHint = () => true;
    game.hintSession.level = 1;
    game.showHint();
    game.restartLevel();
    await winCurrentLevel(game);
    await pressNext(game);
    expect(events().map(({ name }) => name)).toEqual([
      'session_start', 'level_start', 'hint_used', 'level_abandon',
      'level_start', 'level_complete', 'ad_midgame', 'level_start',
    ]);
    expect(events().find(({ name }) => name === 'level_abandon').props.reason).toBe('restart');
    expect(events().find(({ name }) => name === 'ad_midgame').props.result).toBe('skipped-policy');
    expect(events().every(({ gameId, portal }) => gameId === 'water-sort' && portal === 'fake')).toBe(true);
  });

  it('emits level_fail when a pour leaves no legal move', async () => {
    vi.stubGlobal('localStorage', domWindow.localStorage);
    vi.stubEnv('VITE_PORTAL', 'fake');
    domWindow.localStorage.removeItem('mg:global:analytics');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => Array.from({ length: 4 }, () => ({
      id: 'dead-end', optimal: 1, maxSegments: 2,
      tubes: [['red', 'blue'], ['blue'], ['red', 'green']],
    })) })));
    const game = await bootGame();
    game.handleTubeTap(0);
    game.handleTubeTap(1);
    await vi.waitFor(() => expect(game.state.status).toBe('stuck'));
    const events = JSON.parse(domWindow.localStorage.getItem('mg:global:analytics') || '[]');
    expect(events.map(({ name }) => name)).toEqual(['session_start', 'level_start', 'level_fail']);
    expect(events[2]).toMatchObject({ levelId: 1, props: { moves: 1 } });
  });

  it('requests no midgame for levels 1-2 and the midgame at Next after levels 3 and 4', async () => {
    const game = await bootGame();

    // Levels 1-2: inside the three-level session grace.
    await winCurrentLevel(game);
    expect(h.adapter.gameplayStop).toHaveBeenCalled(); // overlay opens → gameplay stops
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(1);
    expect(h.adapter.requestAd).not.toHaveBeenCalled();

    await winCurrentLevel(game);
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(2);
    expect(h.adapter.requestAd).not.toHaveBeenCalled();

    // Level 3: grace exhausted → midgame requested at the Next press.
    await winCurrentLevel(game);
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(3);
    expect(h.adapter.requestAd).toHaveBeenCalledTimes(1);
    expect(h.adapter.requestAd).toHaveBeenCalledWith('midgame', expect.any(Object));

    // Level 4: every subsequent level-complete transition may break again.
    await winCurrentLevel(game);
    await pressNext(game);
    await vi.waitFor(() => expect(h.adapter.requestAd).toHaveBeenCalledTimes(2));
    expect(h.adapter.requestAd).toHaveBeenCalledWith('midgame', expect.any(Object));
    // Gameplay resumes on the reloaded level.
    expect(h.adapter.gameplayStart).toHaveBeenCalledTimes(4);
    // Regular level wins are never a happyTime moment (daily only).
    expect(h.adapter.happyTime).not.toHaveBeenCalled();
  });

  it('never reaches the adapter from HUD navigation (DN-8)', async () => {
    const game = await bootGame();

    // Straight HUD navigation at boot.
    document.getElementById('btn-next').click();
    expect(game.currentLevelIndex).toBe(1);

    // HUD navigation while a WIN overlay is up (the break point is the
    // overlay's own Next button, not the HUD).
    await winCurrentLevel(game);
    document.getElementById('btn-next').click();
    expect(game.currentLevelIndex).toBe(2);

    document.getElementById('btn-prev').click();
    expect(game.currentLevelIndex).toBe(1);
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });

  it('loads the next level within 500 ms of adBreak resolving unavailable', async () => {
    const game = await bootGame();
    await winCurrentLevel(game); await pressNext(game);
    await winCurrentLevel(game); await pressNext(game);
    expect(h.adapter.requestAd).not.toHaveBeenCalled();

    let resolvedAt = 0;
    h.adapter.requestAd.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 40));
      resolvedAt = performance.now();
      return 'unavailable';
    });

    let loadedAt = 0;
    const realStartLevel = game.startLevel.bind(game);
    game.startLevel = (index) => {
      loadedAt = performance.now();
      return realStartLevel(index);
    };

    await winCurrentLevel(game);
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(3);
    expect(resolvedAt).toBeGreaterThan(0);
    expect(loadedAt).toBeGreaterThanOrEqual(resolvedAt);
    expect(loadedAt - resolvedAt).toBeLessThanOrEqual(500);
  });

  it('advances exactly one level when Next is double-clicked during a pending ad', async () => {
    const game = await bootGame();
    await winCurrentLevel(game); await pressNext(game);
    await winCurrentLevel(game); await pressNext(game);

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    h.adapter.requestAd.mockImplementation(() => gate.then(() => 'shown'));

    await winCurrentLevel(game);
    const nextBtn = game.retryOverlay.element.querySelector('[data-action="next"]');
    expect(nextBtn).toBeTruthy();
    const before = game.currentLevelIndex;

    nextBtn.click();
    nextBtn.click(); // second press while the ad break is pending → dropped

    release('shown');
    await vi.waitFor(() => expect(game.currentLevelIndex).toBe(before + 1));
    expect(h.adapter.requestAd).toHaveBeenCalledTimes(1);

    // No queued advance materialises after the pending ad settles.
    await new Promise((r) => setTimeout(r, 25));
    expect(game.currentLevelIndex).toBe(before + 1);
    expect(game.retryOverlay.adPending).toBe(false);
  });

  it('stops gameplay for the settings menu and resumes on close', async () => {
    const game = await bootGame();

    document.getElementById('btn-settings').click();
    expect(h.adapter.gameplayStop).toHaveBeenCalled();

    document.getElementById('btn-close-settings').click();
    // Resumed: the last SDK gameplay call is a start, not a stop.
    const gameplayCalls = h.sdkCalls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    expect(gameplayCalls[gameplayCalls.length - 1]).toBe('gameplayStart');
  });

  it('stops gameplay when the stuck overlay opens', async () => {
    const game = await bootGame();

    game.showRetryOverlay(ResultType.STUCK, { moves: 4 });
    expect(game.retryOverlay.isVisible).toBe(true);
    expect(game.retryOverlay.resultType).toBe(ResultType.STUCK);
    // The stuck overlay renders no Next button: no navigation, no ad break.
    expect(game.retryOverlay.element.querySelector('[data-action="next"]')).toBeNull();
    const lastSdkCall = h.sdkCalls[h.sdkCalls.length - 1];
    expect(lastSdkCall).toBe('gameplayStop');
  });

  it('resumes gameplay when the stuck overlay\'s Undo returns to play', async () => {
    const game = await bootGame();

    // One pour (tube 0's red onto the empty tube 2) gives history an undoable
    // entry without winning: tube 1 still holds three reds.
    game.handleTubeTap(0);
    game.handleTubeTap(2);
    await vi.waitFor(() => {
      expect(game.state.moves).toBe(1);
      expect(game.animating).toBe(false);
    });

    // The real dead-end flow marks the state stuck before the overlay opens
    // (checkAfterMove → status 'stuck' → showRetryOverlay); mirror that.
    game.state.status = 'stuck';
    game.showRetryOverlay(ResultType.STUCK, { moves: 1 });
    const undoBtn = game.retryOverlay.element.querySelector('[data-action="undo"]');
    expect(undoBtn, 'stuck overlay renders an Undo button').toBeTruthy();
    undoBtn.click();

    await vi.waitFor(() => expect(game.retryOverlay.isVisible).toBe(false));
    expect(game.state.status).toBe('playing');
    const gameplayCalls = h.sdkCalls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    expect(gameplayCalls[gameplayCalls.length - 1]).toBe('gameplayStart');
  });

  it('fires happyTime exactly once for a completed daily challenge and never for regular wins', async () => {
    domWindow.history.pushState({}, '', '/games/water-sort/?daily=true');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await vi.waitFor(() => {
      expect(window.__wsGame).toBeDefined();
      expect(window.__wsGame.isDailyMode).toBe(true);
      expect(window.__wsGame.state?.status).toBe('playing');
    });
    const game = window.__wsGame;

    expect(h.adapter.happyTime).not.toHaveBeenCalled();
    await winCurrentLevel(game);
    // Completing the daily challenge is the one happyTime moment (§6.5).
    expect(h.adapter.happyTime).toHaveBeenCalledTimes(1);

    // The daily WIN overlay's Next advances no level and is not an ad break.
    await pressNext(game);
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
    expect(h.adapter.happyTime).toHaveBeenCalledTimes(1);
  });
});
