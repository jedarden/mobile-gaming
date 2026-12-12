const NONE_CAPABILITIES = Object.freeze({
  ads: false,
  rewarded: false,
  cloudSave: false,
  score: false,
  share: false,
});

const SDK_CAPABILITIES = Object.freeze({
  ads: true,
  rewarded: true,
  cloudSave: true,
  score: false,
  share: false,
});

let sdk = null;
let environment = 'disabled';
let initialized = false;
let disabled = true;
let capabilities = NONE_CAPABILITIES;

const pauseCallbacks = [];
const resumeCallbacks = [];
const audioCallbacks = [];
let audioEnabled = true;

function getSdk() {
  return typeof window !== 'undefined' ? window.CrazyGames?.SDK : undefined;
}

function environmentFrom(initResult) {
  if (typeof initResult === 'string') return initResult;
  if (initResult && typeof initResult.environment === 'string') return initResult.environment;
  if (typeof sdk?.environment === 'string') return sdk.environment;
  if (typeof sdk?.getEnvironment === 'function') return sdk.getEnvironment();
  return 'crazygames';
}

function isDisabledEnvironment(value) {
  return value === 'disabled';
}

export { capabilities };

export async function init() {
  sdk = getSdk();
  if (!sdk || typeof sdk.init !== 'function') {
    throw new Error('CrazyGames SDK is unavailable');
  }

  const result = await sdk.init();
  environment = await environmentFrom(result);
  disabled = isDisabledEnvironment(environment);
  initialized = true;
  capabilities = disabled ? NONE_CAPABILITIES : SDK_CAPABILITIES;
  audioEnabled = true;

  if (disabled) return;

  const notifyAudio = (settings) => {
    audioEnabled = !(settings?.muteAudio ?? sdk.game?.settings?.muteAudio ?? false);
    for (const callback of audioCallbacks) {
      try { callback(audioEnabled); } catch { /* One listener must not block others. */ }
    }
  };
  notifyAudio(sdk.game?.settings);
  sdk.game?.addSettingsChangeListener?.(notifyAudio);
}

function canUseSdk() {
  return initialized && !disabled && sdk;
}

function callGame(method) {
  if (!canUseSdk()) return;
  const fn = sdk.game?.[method];
  if (typeof fn === 'function') fn.call(sdk.game);
}

export function loadingStart() { callGame('loadingStart'); }
export function loadingStop() { callGame('loadingStop'); }
export function gameReady() {}
export function gameplayStart() { callGame('gameplayStart'); }
export function gameplayStop() { callGame('gameplayStop'); }
export function happyTime() { callGame('happytime'); }
export function reportScore() {}

/**
 * Adapt CrazyGames' callback-style ad API to a result promise.
 * Every SDK adError, including cooldown and adblock, is a normal unavailable
 * result. Exceptions still reject so the facade can downgrade the adapter.
 */
export function requestAd(kind, callbacks = {}) {
  if (!canUseSdk() || typeof sdk.ad?.requestAd !== 'function') {
    return Promise.resolve('unavailable');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      sdk.ad.requestAd(kind, {
        adStarted: () => callbacks.adStarted?.(),
        adFinished: () => {
          callbacks.adFinished?.();
          finish(kind === 'rewarded' ? 'granted' : 'shown');
        },
        adError: (code) => {
          callbacks.adError?.(code);
          finish('unavailable');
        },
      });
    } catch (error) {
      reject(error);
    }
  });
}

export const adBreak = requestAd;
export const rewarded = requestAd;

export async function rewardedAvailable() {
  if (!canUseSdk()) return false;
  if (typeof sdk.ad?.hasAdblock !== 'function') return true;
  return !(await sdk.ad.hasAdblock());
}

export function onPause(callback) {
  if (typeof callback === 'function') pauseCallbacks.push(callback);
}

export function onResume(callback) {
  if (typeof callback === 'function') resumeCallbacks.push(callback);
}

export function onAudioChange(callback) {
  if (typeof callback !== 'function') return;
  audioCallbacks.push(callback);
  if (initialized) {
    try { callback(audioEnabled); } catch { /* A consumer must not break adapter setup. */ }
  }
}

export function deviceType() {
  return canUseSdk() ? sdk.user?.systemInfo?.device?.type : undefined;
}

export function getLocale() {
  const locale = sdk?.user?.systemInfo?.locale;
  if (locale) return Promise.resolve(locale);
  return Promise.resolve(
    typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US',
  );
}

export function getEnvironment() {
  return environment;
}

export default {
  get capabilities() { return capabilities; },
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
  deviceType,
  reportScore,
  getLocale,
  getEnvironment,
};
