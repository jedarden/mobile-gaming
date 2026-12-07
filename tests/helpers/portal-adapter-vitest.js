/**
 * Vitest binding for '@portal/adapter' (vitest.config.js resolve.alias).
 *
 * The alias must NOT point straight at src/portal/adapters/none.js:
 * vi.mock('@portal/adapter', ...) registers its fake under the
 * alias-resolved module id, which would also replace the real 'none'
 * adapter inside portal.js's own relative import (`./adapters/none.js`)
 * — breaking the downgrade-to-none tests. This shim re-exports none.js
 * unchanged under a separate module id, giving tests the same site-build
 * fallback behaviour while leaving the real adapter file mockable-free.
 */
export {
  capabilities,
  init,
  loadingStart,
  loadingStop,
  gameReady,
  gameplayStart,
  gameplayStop,
  happyTime,
  reportScore,
  requestAd,
  adBreak,
  rewarded,
  rewardedAvailable,
  onPause,
  onResume,
  onAudioChange,
  getLocale,
} from '../../src/portal/adapters/none.js';
export { default } from '../../src/portal/adapters/none.js';
