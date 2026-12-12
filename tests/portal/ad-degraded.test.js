/**
 * Ads unavailable — Basic Launch `adsDisabled`, adblock, mid-session failures
 * (plan Scenario 2, EC-03; bead mobgame-b480e8db acceptance).
 *
 * The fake adapter is scripted to deny the rewarded format entirely
 * (`rewardedAvailable()` → false, the gate the real adapters resolve false on
 * adsDisabled/adblock/not-enrolled) and to fail ad requests with SDK error
 * codes. Expected: the rewarded button is not rendered, nothing is granted,
 * no message blames the player's adblocker, and the overlay/transition never
 * freezes — the next action completes immediately after a failed request.
 *
 * Same environment shape as tests/portal/rewarded.test.js: the repo's default
 * node vitest environment with a jsdom document installed as the globals the
 * overlay reads, and the adapter bound through a virtual '@portal/adapter'
 * mock.
 */
import { JSDOM } from 'jsdom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
}));

vi.mock('@portal/adapter', () => ({ ...h.adapter, default: h.adapter }), { virtual: true });

vi.mock('../../src/shared/audio.js', async (importOriginal) => ({
  ...(await importOriginal()),
  playSound: vi.fn(),
}));

const store = { map: new Map() };
const memoryBackend = {
  getItem: (key) => (store.map.has(key) ? store.map.get(key) : null),
  setItem: (key, value) => {
    store.map.set(key, String(value));
  },
  removeItem: (key) => {
    store.map.delete(key);
  },
  keys: () => Array.from(store.map.keys()),
};

let domWindow;
let ResultType;
let RetryOverlay;
let portal;
let rewarded;
let hints;
let storage;
let setStorageBackend;

beforeAll(async () => {
  domWindow = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'http://localhost/games/water-sort/',
    pretendToBeVisual: true,
  }).window;
  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);

  ({ ResultType, RetryOverlay } = await import('../../src/shared/retry.js'));
  portal = await import('../../src/portal/portal.js');
  rewarded = await import('../../src/portal/rewarded.js');
  hints = await import('../../src/shared/hints.js');
  ({ storage, setStorageBackend } = await import('../../src/shared/storage.js'));
});

function makeOverlay(overrides = {}) {
  return new RetryOverlay({
    container: document.body,
    gameId: 'water-sort',
    levelIndex: 0,
    onRetry: vi.fn(),
    onNext: vi.fn(),
    onSkip: vi.fn(),
    onHint: vi.fn(),
    onShare: vi.fn(),
    onUndo: vi.fn(),
    ...overrides,
  });
}

function setTokens(n) {
  while (hints.getHintTokens() > 0) hints.spendHintToken();
  if (n > 0) hints.addHintTokens(n);
}

function flushMicrotasks() {
  return new Promise((resolve) => queueMicrotask(resolve));
}

/** Run the whole click → facade → adapter → grant chain to completion. */
async function settleChain(rounds = 40) {
  for (let i = 0; i < rounds; i++) await flushMicrotasks();
}

async function settledOffer(overlay, rounds = 60) {
  let offer = null;
  for (let i = 0; i < rounds && !offer; i++) {
    await flushMicrotasks();
    offer = overlay.element.querySelector('[data-portal-rewarded]');
  }
  return offer;
}

beforeEach(() => {
  store.map.clear();
  storage.cache.clear();
  storage.accessOrder = [];
  setStorageBackend(memoryBackend);
  portal.resetSession();

  vi.stubGlobal('window', domWindow);
  vi.stubGlobal('document', domWindow.document);
  vi.stubGlobal('Event', domWindow.Event);
  document.body.innerHTML = '';

  h.adapter.requestAd.mockReset();
  h.adapter.requestAd.mockImplementation(() => Promise.resolve('unavailable'));
  h.adapter.rewardedAvailable.mockReset();
  h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(false));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('rewarded format unavailable (Scenario 2)', () => {
  it('renders no rewarded offer on adsDisabled (Basic Launch) and stays usable', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);

    expect(await settledOffer(overlay)).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
    expect(hints.getHintTokens()).toBe(0);
    expect(rewarded.grantsToday()).toBe(0);

    // Nothing froze: the overlay's own buttons work immediately.
    overlay.element.querySelector('[data-action="retry"]').click();
    expect(overlay.onRetry).toHaveBeenCalledTimes(1);
    expect(overlay.adPending).toBe(false);
  });

  it('renders no rewarded offer under adblock, and no copy blames the adblocker', async () => {
    // The real adapter resolves rewardedAvailable() false when hasAdblock()
    // is true; the gate is identical to adsDisabled.
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);

    expect(await settledOffer(overlay)).toBeNull();
    expect(/adblock/i.test(overlay.element.textContent)).toBe(false);
  });

  it('renders no rewarded offer on the WIN overlay when ads are unavailable', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.WIN);
    expect(await settledOffer(overlay)).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });

  it('a rewarded ad that errors mid-flight (adsDisabled) grants nothing and does not freeze', async () => {
    // The format looked available when the offer rendered, but the request
    // fails like the SDK's adsDisabled/adblock error codes do.
    h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(true));
    h.adapter.requestAd.mockImplementation(async (_kind, callbacks = {}) => {
      callbacks.adError?.('adsDisabled');
      return 'unavailable';
    });

    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await settledOffer(overlay);
    expect(offer).toBeTruthy();

    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await settleChain();

    expect(hints.getHintTokens()).toBe(0);
    expect(rewarded.grantsToday()).toBe(0);
    expect(overlay.adPending).toBe(false);

    // EC-03: the failure message shows, without naming the adblocker.
    const message = offer.querySelector('[data-portal-rewarded-message]');
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe('Ad not completed');
    expect(/adblock/i.test(overlay.element.textContent)).toBe(false);

    // The overlay stays interactive right after the failed request.
    overlay.element.querySelector('[data-action="retry"]').click();
    expect(overlay.onRetry).toHaveBeenCalledTimes(1);
  });

  it('an early-closed rewarded ad grants nothing (EC-03)', async () => {
    h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(true));
    h.adapter.requestAd.mockImplementation(async (_kind, callbacks = {}) => {
      callbacks.adError?.('not-completed');
      return 'not-completed';
    });

    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await settledOffer(overlay);
    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await settleChain();

    expect(hints.getHintTokens()).toBe(0);
    expect(rewarded.grantsToday()).toBe(0);
    expect(offer.querySelector('[data-portal-rewarded-message]').hidden).toBe(false);
  });

  it('a midgame request on an ads-disabled session still resolves promptly', async () => {
    // Degraded WIN transitions must not hang on the failed request: the
    // facade maps every SDK error to a resolved result (Scenario 2 "each
    // next level loads ≤ 500 ms after the failed request").
    setTokens(0);
    const startedAt = Date.now();
    const result = await portal.adBreak('level-complete', { levelsCompletedThisSession: 5 });
    const elapsed = Date.now() - startedAt;

    expect(result).toBe('unavailable');
    expect(elapsed).toBeLessThanOrEqual(500);
    expect(h.adapter.requestAd).toHaveBeenCalledWith('midgame', expect.any(Object));
  });
});
