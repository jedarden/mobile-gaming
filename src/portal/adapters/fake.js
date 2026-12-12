/**
 * Deterministic adapter used by unit and smoke tests.
 *
 * `scriptAdOutcomes` accepts values such as `shown`, `unavailable`, an SDK
 * error code, `pending` (to exercise the facade watchdog), or a function that
 * receives the callback object. The queue is consumed one request at a time.
 */

export const capabilities = {
  ads: true,
  rewarded: true,
  cloudSave: false,
  score: false,
  share: false,
};

export const calls = [];
export const adOutcomes = [];

const pauseCallbacks = [];
const resumeCallbacks = [];
const audioCallbacks = [];

function record(method, ...args) {
  calls.push({ method, args });
}

export function reset() {
  calls.length = 0;
  adOutcomes.length = 0;
  pauseCallbacks.length = 0;
  resumeCallbacks.length = 0;
  audioCallbacks.length = 0;
}

export function scriptAdOutcomes(...outcomes) {
  adOutcomes.push(...outcomes.flat());
}

export const setAdOutcomes = scriptAdOutcomes;

export function init() {
  record('init');
  return Promise.resolve();
}

export function loadingStart() { record('loadingStart'); }
export function loadingStop() { record('loadingStop'); }
export function gameReady() { record('gameReady'); }
export function gameplayStart() { record('gameplayStart'); }
export function gameplayStop() { record('gameplayStop'); }
export function happyTime() { record('happyTime'); }
export function reportScore(value) { record('reportScore', value); }

export function requestAd(kind, callbacks = {}) {
  record('requestAd', kind);
  const outcome = adOutcomes.length > 0 ? adOutcomes.shift() : 'unavailable';

  if (outcome === 'pending' || outcome === 'hang') {
    return new Promise(() => {});
  }

  if (typeof outcome === 'function') {
    return Promise.resolve(outcome(callbacks, kind));
  }

  return new Promise((resolve) => {
    queueMicrotask(() => {
      if (outcome === 'shown' || outcome === 'granted' || outcome === true) {
        callbacks.adStarted?.();
        callbacks.adFinished?.();
        resolve(kind === 'rewarded' ? 'granted' : 'shown');
        return;
      }

      if (outcome === 'not-completed') {
        callbacks.adError?.('not-completed');
        resolve('not-completed');
        return;
      }

      callbacks.adError?.(typeof outcome === 'string' ? outcome : 'other');
      resolve('unavailable');
    });
  });
}

export const adBreak = requestAd;

export function rewarded(placement, callbacks) {
  record('rewarded', placement);
  return requestAd('rewarded', callbacks);
}

export function rewardedAvailable() {
  record('rewardedAvailable');
  return Promise.resolve(true);
}

export function onPause(callback) {
  record('onPause');
  if (typeof callback === 'function') pauseCallbacks.push(callback);
}

export function onResume(callback) {
  record('onResume');
  if (typeof callback === 'function') resumeCallbacks.push(callback);
}

export function onAudioChange(callback) {
  record('onAudioChange');
  if (typeof callback === 'function') audioCallbacks.push(callback);
}

export function emitPause() {
  for (const callback of pauseCallbacks) callback();
}

export function emitResume() {
  for (const callback of resumeCallbacks) callback();
}

export function emitAudioChange(enabled) {
  for (const callback of audioCallbacks) callback(enabled);
}

export function getLocale() {
  record('getLocale');
  return Promise.resolve('en-US');
}

export default {
  capabilities,
  calls,
  adOutcomes,
  reset,
  scriptAdOutcomes,
  setAdOutcomes,
  init,
  loadingStart,
  loadingStop,
  gameReady,
  gameplayStart,
  gameplayStop,
  happyTime,
  requestAd,
  adBreak,
  rewarded,
  rewardedAvailable,
  onPause,
  onResume,
  onAudioChange,
  emitPause,
  emitResume,
  emitAudioChange,
  reportScore,
  getLocale,
};
