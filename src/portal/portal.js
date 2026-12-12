import * as boundAdapter from '@portal/adapter';
import noneAdapter from './adapters/none.js';
import { isMidgameAllowed } from './ad-policy.js';
import { installStorageBackend } from './storage-backend.js';
import { setPortalMuted, setAdPlaying, setPortalPaused } from '../shared/audio.js';
import * as telemetry from './telemetry.js';

const INIT_TIMEOUT_MS = 5_000;
const AD_WATCHDOG_MS = 30_000;

let adapter = boundAdapter;
let initPromise = null;
let adInFlight = false;
let levelsCompletedThisSession = 0;
let inPlay = false;
let rewardedOfferedThisTransition = false;

export const capabilities = {};
syncCapabilities(adapter);

function syncCapabilities(source) {
  const next = source?.capabilities ?? noneAdapter.capabilities;
  for (const key of Object.keys(capabilities)) delete capabilities[key];
  Object.assign(capabilities, next);
  if (!Object.hasOwn(capabilities, 'share')) capabilities.share = false;
}

function traceEnabled() {
  try {
    if (typeof window === 'undefined') return false;
    const location = window.location ?? {};
    const href = location.href ?? `http://localhost/${location.search ?? ''}`;
    return new URL(href, 'http://localhost/').searchParams.get('mgTrace') === '1';
  } catch {
    return false;
  }
}

function trace(method, args = []) {
  if (!traceEnabled() || typeof window === 'undefined') return;
  if (!Array.isArray(window.__mgPortalLog)) window.__mgPortalLog = [];
  window.__mgPortalLog.push({ method, args: Array.from(args) });
}

function recordPortalError(stage, error) {
  const props = {
    stage,
    message: error instanceof Error ? error.message : String(error),
  };
  trace('portal_error', [props]);
  telemetry.emit('portal_error', props);
}

function downgrade(stage, error) {
  recordPortalError(stage, error);
  adapter = noneAdapter;
  syncCapabilities(adapter);
  setPortalMuted(false);
  setPortalPaused(false);
  setAdPlaying(false);
}

function invoke(method, args = [], fallback) {
  trace(method, args);
  try {
    const fn = adapter?.[method];
    if (typeof fn !== 'function') return fallback;
    return fn(...args);
  } catch (error) {
    downgrade(method, error);
    return fallback;
  }
}

function invokeVoid(method, ...args) {
  invoke(method, args, undefined);
}

function invokeAd(kind, callbacks) {
  const fn = adapter?.requestAd ?? adapter?.adBreak;
  if (typeof fn !== 'function') return Promise.resolve('unavailable');
  try {
    return Promise.resolve(fn.call(adapter, kind, callbacks));
  } catch (error) {
    return Promise.reject(error);
  }
}

function guardedAd(kind, resultForSuccess) {
  let watchdog;
  let completed = false;
  const request = invokeAd(kind, {
    adStarted: () => { if (!completed) setAdPlaying(true); },
    adFinished: () => { if (!completed) setAdPlaying(false); },
    adError: () => { if (!completed) setAdPlaying(false); },
  });

  const watchdogPromise = new Promise((resolve) => {
    watchdog = setTimeout(() => resolve('unavailable'), AD_WATCHDOG_MS);
  });

  return Promise.race([request, watchdogPromise])
    .then((result) => {
      clearTimeout(watchdog);
      if (result === 'shown' || result === 'granted') return resultForSuccess;
      return result;
    })
    .catch((error) => {
      clearTimeout(watchdog);
      downgrade(`ad:${kind}`, error);
      return 'unavailable';
    }).finally(() => {
      completed = true;
      setAdPlaying(false);
    });
}

export function init() {
  trace('init');
  if (initPromise) return initPromise;

  // DN-5 (plan §6.1): install the portal storage backend first — before the
  // adapter initialises and before the game entry constructs the game — so
  // every StorageManager (shared/hints.js constructs its own) routes through
  // the module-level backend from its first read. Backend calls reach the SDK
  // lazily, so installing before adapter init is safe; when the SDK is
  // unavailable (EC-01) reads return null and writes are refused, keeping
  // progress out of localStorage even in the degraded path.
  trace('storage-backend', [installStorageBackend()]);

  initPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (failed, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (failed) downgrade('init', error);
      else {
        syncCapabilities(adapter);
        // The adapter owns portal event sources. Audio keeps independent gates
        // so portal changes never overwrite the player's sound preference.
        invokeVoid('onAudioChange', (enabled) => setPortalMuted(!enabled));
        invokeVoid('onPause', () => setPortalPaused(true));
        invokeVoid('onResume', () => setPortalPaused(false));
      }
      resolve();
    };

    const timeout = setTimeout(() => finish(true, new Error('portal init timed out')), INIT_TIMEOUT_MS);
    try {
      if (typeof adapter?.init !== 'function') {
        finish(true, new Error('portal adapter has no init method'));
        return;
      }
      Promise.resolve(adapter.init()).then(
        () => finish(false),
        (error) => finish(true, error),
      );
    } catch (error) {
      finish(true, error);
    }
  });
  return initPromise;
}

export function loadingStart() { invokeVoid('loadingStart'); }
export function loadingStop() { invokeVoid('loadingStop'); }
export function gameReady() { invokeVoid('gameReady'); }
export function gameplayStart() {
  inPlay = true;
  invokeVoid('gameplayStart');
}
export function gameplayStop() {
  inPlay = false;
  invokeVoid('gameplayStop');
}
export function happyTime() { invokeVoid('happyTime'); }
export function reportScore(value) { invokeVoid('reportScore', value); }

export function adBreak(reason = 'level-complete', state = {}) {
  trace('adBreak', [reason, state]);
  const recorded = (result) => {
    telemetry.emit('ad_midgame', { result });
    return result;
  };
  if (adInFlight) return Promise.resolve(recorded('busy'));
  if (reason !== 'level-complete') return Promise.resolve(recorded('skipped-policy'));
  if (typeof state.levelsCompletedThisSession === 'number') {
    levelsCompletedThisSession = state.levelsCompletedThisSession;
  } else {
    levelsCompletedThisSession += 1;
  }
  if (typeof state.inPlay === 'boolean') inPlay = state.inPlay;
  if (typeof state.rewardedOfferedThisTransition === 'boolean') {
    rewardedOfferedThisTransition = state.rewardedOfferedThisTransition;
  }

  if (!isMidgameAllowed({
    inPlay,
    levelsCompletedThisSession,
    rewardedOfferedThisTransition,
  })) {
    rewardedOfferedThisTransition = false;
    return Promise.resolve(recorded('skipped-policy'));
  }
  adInFlight = true;
  return guardedAd('midgame', 'shown').then(recorded).finally(() => {
    adInFlight = false;
    rewardedOfferedThisTransition = false;
  });
}

export function rewarded(placement = 'hint-tokens', state = {}) {
  trace('rewarded', [placement, state]);
  const recorded = (result) => {
    telemetry.emit('ad_rewarded', { result, placement });
    return result;
  };
  if (adInFlight) return Promise.resolve(recorded('busy'));
  rewardedOfferedThisTransition = true;
  adInFlight = true;
  return guardedAd('rewarded', 'granted').then((result) => {
    if (result === 'shown') return 'granted';
    return result === 'granted' ? 'granted' : (result || 'unavailable');
  }).then(recorded).finally(() => {
    adInFlight = false;
  });
}

export function rewardedAvailable() {
  trace('rewardedAvailable');
  if (typeof adapter?.rewardedAvailable !== 'function') return Promise.resolve(false);
  try {
    const result = adapter.rewardedAvailable();
    return Promise.resolve(result).catch((error) => {
      downgrade('rewardedAvailable', error);
      return false;
    });
  } catch (error) {
    downgrade('rewardedAvailable', error);
    return Promise.resolve(false);
  }
}

export function onPause(callback) { invokeVoid('onPause', callback); }
export function onResume(callback) { invokeVoid('onResume', callback); }
export function onAudioChange(callback) { invokeVoid('onAudioChange', callback); }
export function getLocale() {
  trace('getLocale');
  try {
    return Promise.resolve(adapter?.getLocale?.() ?? 'en-US').catch((error) => {
      downgrade('getLocale', error);
      return 'en-US';
    });
  } catch (error) {
    downgrade('getLocale', error);
    return Promise.resolve('en-US');
  }
}

export function deviceType() {
  return invoke('deviceType', [], undefined);
}

// Test/integration code can provide the state that the game already knows;
// this does not add a timer or another policy authority.
export function setAdPolicyState(state = {}) {
  if (typeof state.inPlay === 'boolean') inPlay = state.inPlay;
  if (typeof state.levelsCompletedThisSession === 'number') {
    levelsCompletedThisSession = state.levelsCompletedThisSession;
  }
  if (typeof state.rewardedOfferedThisTransition === 'boolean') {
    rewardedOfferedThisTransition = state.rewardedOfferedThisTransition;
  }
}

export function resetSession() {
  levelsCompletedThisSession = 0;
  inPlay = false;
  rewardedOfferedThisTransition = false;
  adInFlight = false;
}

export default {
  init,
  loadingStart,
  loadingStop,
  gameReady,
  gameplayStart,
  gameplayStop,
  happyTime,
  adBreak,
  rewarded,
  rewardedAvailable,
  onPause,
  onResume,
  onAudioChange,
  reportScore,
  getLocale,
  deviceType,
  setAdPolicyState,
  resetSession,
  capabilities,
};
