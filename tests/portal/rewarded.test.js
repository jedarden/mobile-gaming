/**
 * Rewarded hint-token offer on the STUCK/FAIL RetryOverlay (plan §3, §6.1,
 * DN-6, EC-03, EC-13) — game-side contract over a fake adapter.
 *
 * Drives the REAL shared/retry.js, REAL portal/rewarded.js, REAL shared/hints.js
 * and REAL portal facade over a scripted adapter (plan §4: the fake adapter is
 * the game-side oracle). Covers the mobgame-b480e8db acceptance items that are
 * not degraded-mode (those live in tests/portal/ad-degraded.test.js):
 *   - never rendered on the WIN overlay (DN-6)
 *   - rendered on STUCK/FAIL when tokens < 3 and rewardedAvailable()
 *   - grant only on the SDK success path, recorded in mg:rewarded-grants
 *   - daily cap: the offer stops after 3 grants in a day (EC-13)
 *   - equal computed styling for "Watch ad: +3 hints" and "No thanks" (jsdom)
 *   - overlay input blocked while the rewarded ad is pending (EC-04 rule)
 *   - a transition that rendered the offer gets no midgame from the facade
 *
 * Runs in the repo's default node vitest environment with a jsdom document
 * installed as the globals the overlay reads (same shape rule as
 * water-sort-adbreak.test.js; the virtual '@portal/adapter' mock only
 * intercepts in this environment).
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
    rewardedAvailable: vi.fn(() => Promise.resolve(true)),
    onPause: vi.fn(),
    onResume: vi.fn(),
    onAudioChange: vi.fn(),
    reportScore: vi.fn(),
    getLocale: vi.fn(() => Promise.resolve('en-US')),
  },
}));

// Same shape rule as portal-facade.test.js: the vitest alias resolves the
// specifier to the none adapter, so the mock carries its default export too.
vi.mock('@portal/adapter', () => ({ ...h.adapter, default: h.adapter }), { virtual: true });

// Environmental module the overlay imports; nothing under test here.
vi.mock('../../src/shared/audio.js', async (importOriginal) => ({
  ...(await importOriginal()),
  playSound: vi.fn(),
}));

// In-memory physical store (DN-5 backend shape) — the real storage.js runs,
// so mg:rewarded-grants persistence is exercised for real.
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

/** Drive the real hints API to an exact balance (no private cache poking). */
function setTokens(n) {
  while (hints.getHintTokens() > 0) hints.spendHintToken();
  if (n > 0) hints.addHintTokens(n);
}

/** Microtask flush: every await in the render/grant chain is a microtask. */
function flushMicrotasks() {
  return new Promise((resolve) => queueMicrotask(resolve));
}

/** Run the whole click → facade → adapter → message chain to completion. */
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

async function waitForOffer(overlay) {
  const offer = await settledOffer(overlay);
  expect(offer, 'rewarded offer renders on this overlay').toBeTruthy();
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

  // restoreMocks resets implementations between tests; reinstall everything.
  h.adapter.requestAd.mockReset();
  h.adapter.requestAd.mockImplementation(() => Promise.resolve('unavailable'));
  h.adapter.rewardedAvailable.mockReset();
  h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(true));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('rewarded offer placement (DN-6)', () => {
  it('records an offer and the fake adapter result', async () => {
    vi.stubEnv('VITE_PORTAL', 'fake');
    vi.stubGlobal('localStorage', domWindow.localStorage);
    domWindow.localStorage.removeItem('mg:global:analytics');
    const telemetry = await import('../../src/portal/telemetry.js');
    telemetry.setGame('water-sort');
    telemetry.setLevel(2);
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);
    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await settleChain();
    const events = JSON.parse(domWindow.localStorage.getItem('mg:global:analytics') || '[]');
    expect(events.map(({ name }) => name)).toEqual(['ad_rewarded_offer', 'ad_rewarded']);
    expect(events[1]).toMatchObject({ levelId: 2, props: { result: 'unavailable' } });
  });
  it('renders on the STUCK overlay when tokens are low and rewarded ads are available', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);

    const offer = await waitForOffer(overlay);
    const watch = offer.querySelector('[data-portal-rewarded-action="watch"]');
    const decline = offer.querySelector('[data-portal-rewarded-action="decline"]');
    expect(watch.textContent).toContain('Watch ad: +3 hints');
    expect(decline.textContent).toBe('No thanks');
    // Video icon beside the label (CrazyGames rewarded rule).
    expect(watch.querySelector('svg')).toBeTruthy();
  });

  it('renders on the FAIL (loss) overlay as well', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.LOSS);
    await waitForOffer(overlay);
  });

  it('never renders on the WIN overlay', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.WIN);
    const offer = await settledOffer(overlay);
    expect(offer).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });

  it('clears a stale offer when the overlay re-shows for another result', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    await waitForOffer(overlay);

    overlay.show(ResultType.WIN);
    expect(overlay.element.querySelector('[data-portal-rewarded]')).toBeNull();
  });

  it('does not render when the player already holds the reward balance', async () => {
    setTokens(3); // REWARD_TOKENS — the ad would not add value
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    expect(await settledOffer(overlay)).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });

  it('does not render when rewardedAvailable() resolves false (site/none build)', async () => {
    h.adapter.rewardedAvailable.mockImplementation(() => Promise.resolve(false));
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    expect(await settledOffer(overlay)).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });
});

describe('rewarded offer styling (equal buttons)', () => {
  it('styles the watch and decline buttons identically (computed style diff)', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);

    const watch = offer.querySelector('[data-portal-rewarded-action="watch"]');
    const decline = offer.querySelector('[data-portal-rewarded-action="decline"]');

    // Identical classes → identical rules in the real browser cascade.
    expect(watch.className).toBe(decline.className);
    expect(watch.style.cssText).toBe(decline.style.cssText);

    // Every property jsdom computes must match across the two buttons.
    const sa = domWindow.getComputedStyle(watch);
    const sb = domWindow.getComputedStyle(decline);
    const diffs = [];
    for (let i = 0; i < sa.length; i++) {
      const prop = sa[i];
      if (sa.getPropertyValue(prop) !== sb.getPropertyValue(prop)) diffs.push(prop);
    }
    expect(diffs).toEqual([]);

    // The shared presentation is real, not vacuous: jsdom's cascade applies
    // the palette from the overlay's <style> block.
    expect(sa.getPropertyValue('color')).toBe('rgb(255, 255, 255)');
    expect(sa.getPropertyValue('padding')).toBe('16px 24px');
  });
});

describe('reward grant (EC-03, EC-13)', () => {
  function scriptGrant() {
    h.adapter.requestAd.mockImplementation(async (kind, callbacks = {}) => {
      callbacks.adStarted?.();
      callbacks.adFinished?.();
      return kind === 'rewarded' ? 'granted' : 'shown';
    });
  }

  it('grants +3 tokens only on the SDK success path and records the grant', async () => {
    setTokens(0);
    scriptGrant();
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);

    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await vi.waitFor(() => expect(hints.getHintTokens()).toBe(3));

    expect(h.adapter.requestAd).toHaveBeenCalledWith('rewarded', expect.any(Object));
    expect(rewarded.grantsToday()).toBe(1);
    // mg:rewarded-grants persisted through the real storage stack (DN-5).
    expect(JSON.parse(store.map.get('mg:rewarded-grants'))).toEqual({
      v: 1,
      data: { date: new Date().toISOString().slice(0, 10), count: 1 },
    });
    // Reward delivered: the offer folds away, the overlay stays for its own buttons.
    expect(overlay.element.querySelector('[data-portal-rewarded]')).toBeNull();
    expect(overlay.isVisible).toBe(true);
    expect(overlay.adPending).toBe(false);
  });

  it('shows "Ad not completed" for 2 s on an early close, with no grant', async () => {
    setTokens(0);
    h.adapter.requestAd.mockImplementation(async (_kind, callbacks = {}) => {
      callbacks.adError?.('not-completed');
      return 'not-completed';
    });

    vi.useFakeTimers();
    try {
      const overlay = makeOverlay();
      overlay.show(ResultType.STUCK);
      const offer = await waitForOffer(overlay);
      offer.querySelector('[data-portal-rewarded-action="watch"]').click();
      await settleChain();

      const message = offer.querySelector('[data-portal-rewarded-message]');
      expect(message.hidden).toBe(false);
      expect(message.textContent).toBe('Ad not completed');
      expect(hints.getHintTokens()).toBe(0);
      expect(rewarded.grantsToday()).toBe(0);

      vi.advanceTimersByTime(2000);
      expect(message.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops offering after three grants in a day (daily cap)', async () => {
    for (let grant = 1; grant <= 3; grant++) {
      setTokens(0);
      scriptGrant();
      const overlay = makeOverlay();
      overlay.show(ResultType.STUCK);
      const offer = await waitForOffer(overlay);
      offer.querySelector('[data-portal-rewarded-action="watch"]').click();
      await vi.waitFor(() => expect(rewarded.grantsToday()).toBe(grant));
    }

    expect(rewarded.grantsToday()).toBe(3);
    expect(rewarded.dailyCapReached()).toBe(true);

    // The fourth offer of the day never renders, so no fourth ad runs.
    setTokens(0);
    h.adapter.requestAd.mockClear();
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    expect(await settledOffer(overlay)).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
  });

  it('blocks overlay input while the rewarded ad is pending and releases after', async () => {
    setTokens(0);
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    h.adapter.requestAd.mockImplementation(async (kind, callbacks = {}) => {
      await gate;
      callbacks.adStarted?.();
      callbacks.adFinished?.();
      return kind === 'rewarded' ? 'granted' : 'shown';
    });

    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);
    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await flushMicrotasks();

    // EC-04 rule on the rewarded path: no queued transition under the ad.
    expect(overlay.adPending).toBe(true);
    overlay.element.querySelector('[data-action="retry"]').click();
    expect(overlay.onRetry).not.toHaveBeenCalled();

    release();
    await vi.waitFor(() => expect(hints.getHintTokens()).toBe(3));
    expect(overlay.adPending).toBe(false);
    expect(overlay.element.querySelector('[data-portal-rewarded]')).toBeNull();

    // Released: the overlay's own buttons carry the transition again.
    overlay.element.querySelector('[data-action="retry"]').click();
    expect(overlay.onRetry).toHaveBeenCalledTimes(1);
  });

  it('declining folds the offer away with no request and no grant', async () => {
    setTokens(0);
    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);

    offer.querySelector('[data-portal-rewarded-action="decline"]').click();
    expect(overlay.element.querySelector('[data-portal-rewarded]')).toBeNull();
    expect(h.adapter.requestAd).not.toHaveBeenCalled();
    expect(hints.getHintTokens()).toBe(0);
    expect(rewarded.grantsToday()).toBe(0);
  });
});

describe('rewarded transition vs midgame (§3)', () => {
  it('a transition that rendered the offer gets no midgame from the facade', async () => {
    setTokens(0);
    h.adapter.requestAd.mockImplementation(async (kind, callbacks = {}) => {
      callbacks.adStarted?.();
      callbacks.adFinished?.();
      return kind === 'rewarded' ? 'granted' : 'shown';
    });

    const overlay = makeOverlay();
    overlay.show(ResultType.STUCK);
    const offer = await waitForOffer(overlay);
    offer.querySelector('[data-portal-rewarded-action="watch"]').click();
    await vi.waitFor(() => expect(hints.getHintTokens()).toBe(3));

    // The same transition may not also break for a midgame (DN-6/§3): the
    // facade saw the rewarded offer and refuses the midgame request.
    const result = await portal.adBreak('level-complete', { levelsCompletedThisSession: 5 });
    expect(result).toBe('skipped-policy');
    expect(h.adapter.requestAd).not.toHaveBeenCalledWith('midgame', expect.any(Object));
  });
});
