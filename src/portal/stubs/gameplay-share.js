/**
 * Portal build stub for src/shared/gameplay-share.js (plan DN-7, bead
 * mobgame-93405a3b).
 *
 * Aliasing gameplay-share out of portal builds removes the recorder,
 * video-overlay and qrcode-generator chain (MediaRecorder/MP4 muxing is
 * dead code on a portal and pulls a large muxer dependency into the
 * bundle). Same exported names as the real module; the recorder this
 * returns reports "never capturing" so callers keep taking their
 * no-capture paths. Wired in vite.portal.config.js, portal builds only.
 */

export function createSolveRecorder() {
  return {
    start: () => Promise.resolve(false),
    shareSolve: () => Promise.resolve(null),
    stop: () => {},
    isCapturing: () => false,
    outputCanvas: null,
  };
}

export default { createSolveRecorder };
