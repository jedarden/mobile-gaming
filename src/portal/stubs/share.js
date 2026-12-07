/**
 * Portal build stub for src/shared/share.js (plan DN-7, bead mobgame-93405a3b).
 *
 * Portal builds alias share.js to this module: no Web Share API, platform
 * deep-link, download or share-overlay code may enter a portal bundle
 * (portals ban outbound share surfaces; the checker greps the bundle).
 * Same exported names as the real module — every share action resolves
 * without doing anything. Wired in vite.portal.config.js, portal builds only.
 */

export function hasWebShareSupport() {
  return false;
}

export function hasFileShareSupport() {
  return false;
}

export function isMobile() {
  return false;
}

export function getAvailablePlatforms() {
  return [];
}

export function shareViaWebAPI() {
  return Promise.resolve(false);
}

export function shareToPlatform() {
  return Promise.resolve(false);
}

export function downloadVideo() {
  return Promise.resolve(false);
}

export function copyTextToClipboard() {
  return Promise.resolve(false);
}

export function createShareOverlay() {
  return null;
}

export function showShareOverlay() {
  return Promise.resolve(false);
}

export function hideShareOverlay() {}

// The marker literal doubles as bundle-level proof that the stub (not the
// real module) was aliased in: tests/portal/portal-build.test.js greps the
// built bundle for it and for real-module strings such as 'tiktok://'.
export function generateShareText() {
  return 'portal-stub:share-text';
}

export function quickShare() {
  return Promise.resolve(false);
}

export const PLATFORMS = {};

export default {
  hasWebShareSupport,
  hasFileShareSupport,
  isMobile,
  getAvailablePlatforms,
  shareViaWebAPI,
  shareToPlatform,
  copyTextToClipboard,
  downloadVideo,
  createShareOverlay,
  showShareOverlay,
  hideShareOverlay,
  generateShareText,
  quickShare,
  PLATFORMS,
};
