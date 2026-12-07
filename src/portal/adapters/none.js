const capabilities = Object.freeze({
  ads: false,
  rewarded: false,
  cloudSave: false,
  score: false,
  share: false,
});

const noop = () => {};

export { capabilities };

export function init() {
  return Promise.resolve();
}

export const loadingStart = noop;
export const loadingStop = noop;
export const gameReady = noop;
export const gameplayStart = noop;
export const gameplayStop = noop;
export const happyTime = noop;
export const reportScore = noop;

export function requestAd() {
  return Promise.resolve('unavailable');
}

export const adBreak = requestAd;
export const rewarded = requestAd;

export function rewardedAvailable() {
  return Promise.resolve(false);
}

export const onPause = noop;
export const onResume = noop;
export const onAudioChange = noop;

export function getLocale() {
  return Promise.resolve(
    typeof navigator !== 'undefined' && navigator.language
      ? navigator.language
      : 'en-US',
  );
}

export default {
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
  reportScore,
  getLocale,
  capabilities,
};
