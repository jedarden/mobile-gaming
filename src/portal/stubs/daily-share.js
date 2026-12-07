/**
 * Portal build stub for src/shared/daily-share.js (plan DN-7, bead
 * mobgame-93405a3b).
 *
 * Portal builds alias daily-share.js to this module: no share-card canvas
 * rendering, Web Share calls or downloads enter the bundle. Same exported
 * names as the real module; every share action resolves without doing
 * anything. Wired in vite.portal.config.js, portal builds only.
 */

export function generateDailyShareCard() {
  return Promise.resolve(null);
}

export function generateDailyShareText() {
  return '';
}

export function shareDailyResult() {
  return Promise.resolve(false);
}

export function downloadDailyCard() {
  return Promise.resolve(false);
}

export const MoveQuality = {};

export function getMoveQualityEnum() {
  return MoveQuality;
}

export default {
  generateDailyShareCard,
  generateDailyShareText,
  shareDailyResult,
  downloadDailyCard,
  MoveQuality,
  getMoveQualityEnum,
};
