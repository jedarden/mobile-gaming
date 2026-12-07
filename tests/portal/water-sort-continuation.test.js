/**
 * Water Sort × portal continuation — the DN-1 integration contract (plan §1.1,
 * bead mobgame-64caa809).
 *
 * Drives the REAL game module, REAL shared/retry.js, REAL portal facade, REAL
 * water-sort generator and REAL shared/endless.js over the vitest 'none'
 * adapter shim, with VITE_PORTAL stubbed exactly as vite.portal.config.js
 * defines it for a portal build:
 *   - after the last curated level, the WIN overlay's Next loads a solvable
 *     generated level (seed = level number, hardest curated tier) and the
 *     game keeps advancing instead of stopping
 *   - the HUD shows "Level N" with no total while continuation is active,
 *     and the site build (VITE_PORTAL undefined) keeps "N / total" and its
 *     disabled Next at the corpus end
 *   - saved progress past the corpus resumes through shared/storage.js
 *   - generated level N is identical across two sessions
 *
 * Runs in the repo's default node vitest environment with a jsdom document
 * installed as the globals the game code reads (same harness contract as
 * water-sort-adbreak.test.js).
 */
import { JSDOM } from 'jsdom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateLevel } from '../../src/games/water-sort/generator.js';

// In-memory storage backend (StorageManager semantics the game, the level
// progress and the RetryOverlay failure counter actually use). The stats
// entry is read/write so tests can preset saved progress before boot.
const STATS_KEY = 'game-stats:water-sort';
const store = vi.hoisted(() => ({ map: new Map() }));
vi.mock('../../src/shared/storage.js', () => {
  const map = store.map;
  const storage = {
    get: (key, defaultValue = null) => (map.has(key) ? map.get(key) : defaultValue),
    set: (key, value) => { map.set(key, value); return true; },
    delete: (key) => map.delete(key),
    clear: () => map.clear(),
  };
  const defaultStats = () => ({ lastLevel: 0, played: 0, completed: 0, stars: 0 });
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
    getGameStats: () => map.get(STATS_KEY) ?? defaultStats(),
    updateGameStats: async (_gameId, patch) => {
      const cur = map.get(STATS_KEY) ?? defaultStats();
      map.set(STATS_KEY, { ...cur, ...patch });
      return map.get(STATS_KEY);
    },
  };
});

// Environmental modules the game imports. None of them is under test here;
// keeping them out removes Phaser/WebAudio/MediaRecorder surface from jsdom.
// The generator stays REAL — continuation is exactly the generator contract.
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
  copyTextToClipboard: async () => false,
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

// The game module loads dynamically (after the mocks are registered) exactly
// like tests/portal/water-sort-adbreak.test.js does.
let ResultType;
let domWindow;

beforeAll(async () => {
  // One jsdom window per file. Its globals are installed BEFORE the imports:
  // game.js registers its DOMContentLoaded bootstrap at module scope, so the
  // document must exist by import time.
  domWindow = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'http://localhost/games/water-sort/',
    pretendToBeVisual: true,
  }).window;
  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);

  ({ ResultType } = await import('../../src/shared/retry.js'));
  await import('../../src/portal/portal.js');
  await import('../../src/games/water-sort/game.js');
});

// Three curated one-pour levels: pour tube 0's single red segment onto the
// three reds in tube 1 — tube 1 completes (four uniform), tube 0 empties, so
// every non-empty tube is full and uniform (state.checkWin). difficulty 0.2
// mirrors the committed corpus, so continuation runs at its real tier.
const LEVELS = [1, 2, 3].map((n) => ({
  id: `ws-cont-curate-${n}`,
  difficulty: 0.2,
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
  game.handleTubeTap(1); // pour its red segment onto the three reds
  await vi.waitFor(() => {
    expect(game.state.status).toBe('won');
    expect(game.retryOverlay.isVisible).toBe(true);
    expect(game.retryOverlay.resultType).toBe(ResultType.WIN);
  });
}

/**
 * Press the WIN overlay's Next Level button and wait for the transition to
 * settle (overlay hidden, no ad pending).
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
  // 'fake' is a real portal flavour (vite.portal.config.js --portal fake):
  // VITE_PORTAL is defined, so continuation is active, while the storage
  // backend stays the default (the crazygames backend needs the live SDK —
  // the smoke run exercises that path).
  vi.stubEnv('VITE_PORTAL', 'fake');

  // jsdom globals before installDom: both the DOM fixture and the game read
  // them. (Hook order is registration order; there is a single beforeEach.)
  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);

  domWindow.history.pushState({}, '', '/games/water-sort/');

  installDom();
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => LEVELS })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('water-sort portal continuation (DN-1)', () => {
  it('after the last curated level, Next loads a solvable generated level', async () => {
    const game = await bootGame();
    expect(game.continuation).toBeTruthy();

    // Play the whole curated corpus through the real win → Next chain.
    await winCurrentLevel(game);
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(1);

    await winCurrentLevel(game);
    await pressNext(game);
    expect(game.currentLevelIndex).toBe(2);

    // Last curated level: on the site this is where the game stops.
    await winCurrentLevel(game);
    expect(document.getElementById('btn-next').disabled).toBe(false);
    await pressNext(game);

    // Crossed the boundary: index 3 == level 4, beyond the 3 curated levels.
    expect(game.currentLevelIndex).toBe(3);
    expect(game.levels).toHaveLength(3); // curated corpus untouched
    expect(game.state.status).toBe('playing');

    // The generated level is solvable by the generator's own validator.
    const generated = game.getLevel(3);
    expect(generated).toBeTruthy();
    expect(validateLevel(generated).valid).toBe(true);
    // The live board IS the generated level.
    expect(game.state.tubes.map((t) => [...t.segments])).toEqual(generated.tubes);

    // Portal HUD: "Level N" with no total, and Next stays usable.
    expect(document.getElementById('level-progress').textContent).toBe('Level 4');
    expect(document.getElementById('level-display').textContent).toBe('4');
    expect(document.getElementById('btn-next').disabled).toBe(false);

    // Continuation is endless: HUD Next advances again without a win.
    document.getElementById('btn-next').click();
    expect(game.currentLevelIndex).toBe(4);
    expect(game.state.status).toBe('playing');
    expect(document.getElementById('level-progress').textContent).toBe('Level 5');
    const next = game.getLevel(4);
    expect(validateLevel(next).valid).toBe(true);
  });

  it('generated level N is identical across two sessions', async () => {
    // Session 1: reach level 31 (index 30) through its continuation.
    const game1 = await bootGame();
    const first = game1.getLevel(30);
    expect(first).toBeTruthy();

    // Session 2: a fresh boot of the same portal build.
    const game2 = await bootGame();
    const second = game2.getLevel(30);

    // Same level number → byte-identical board for every player/session.
    expect(second).toEqual(first);
    expect(validateLevel(second).valid).toBe(true);

    // Distinct level numbers stay distinct (seed = level number).
    expect(game2.getLevel(31).id).not.toBe(second.id);
  });

  it('resumes saved progress past the curated corpus through shared/storage.js', async () => {
    // A returning player who left off on level 34 (index 33).
    store.map.set(STATS_KEY, { lastLevel: 33, played: 33, completed: 33, stars: 60 });
    const game = await bootGame();

    expect(game.currentLevelIndex).toBe(33);
    expect(game.state.status).toBe('playing');
    expect(document.getElementById('level-progress').textContent).toBe('Level 34');
    expect(document.getElementById('level-display').textContent).toBe('34');
    expect(validateLevel(game.getLevel(33)).valid).toBe(true);

    // Progress keeps persisting through the same shared/storage.js path:
    // saving after a generated level writes the index back unchanged for the
    // next session.
    await game.saveProgress();
    expect(store.map.get(STATS_KEY).lastLevel).toBe(33);
  });

  it('site build (VITE_PORTAL undefined) is unchanged: stops at the corpus end', async () => {
    vi.stubEnv('VITE_PORTAL', undefined);
    const game = await bootGame();

    expect(game.continuation).toBeNull();
    expect(document.getElementById('level-progress').textContent).toBe('Level 1 / 3');

    // Saved progress beyond the corpus clamps to the last curated level.
    store.map.set(STATS_KEY, { lastLevel: 33, played: 33, completed: 33, stars: 60 });
    const clamped = await bootGame();
    expect(clamped.currentLevelIndex).toBe(2);
    expect(document.getElementById('level-progress').textContent).toBe('Level 3 / 3');
    expect(document.getElementById('btn-next').disabled).toBe(true);

    // Next on the final curated win does not advance.
    await winCurrentLevel(clamped);
    expect(document.getElementById('btn-next').disabled).toBe(true);
    await pressNext(clamped);
    expect(clamped.currentLevelIndex).toBe(2);
    expect(clamped.state.status).toBe('won');
  });
});
