/**
 * Portal build stub for src/shared/recorder.js (plan DN-7, bead
 * mobgame-93405a3b).
 *
 * Aliasing recorder out of portal builds drops its mp4-muxer dependency and
 * all MediaRecorder/captureStream code from the bundle. Same exported names
 * as the real module; every capability predicate reports "unsupported" so
 * callers keep taking their no-recording paths. Wired in
 * vite.portal.config.js, portal builds only.
 */

export function hasVideoEncoderSupport() {
  return false;
}

export function hasVP9Support() {
  return false;
}

export function hasH264WebMSupport() {
  return false;
}

export function getBestMimeType() {
  return '';
}

export function createOutputCanvas() {
  return null;
}

export function calculateGamePosition() {
  return null;
}

export function initAudioCapture() {
  return null;
}

export function getAudioDestination() {
  return null;
}

export function startCapture() {}

export function startRecording() {
  return Promise.resolve(false);
}

export function stopRecording() {
  return Promise.resolve(null);
}

export function getRecordingDuration() {
  return 0;
}

export function isActive() {
  return false;
}

export function getBufferedChunks() {
  return [];
}

export function getBufferedDuration() {
  return 0;
}

export function captureBuffer() {
  return Promise.resolve(null);
}

export function convertToMP4() {
  return Promise.resolve(null);
}

export function encodeToMP4() {
  return Promise.resolve(null);
}

export function getSupportedFormat() {
  return null;
}

export function cleanup() {}

export function getStatus() {
  return {
    active: false,
    recording: false,
    passive: false,
    duration: 0,
    bufferedDuration: 0,
    bufferedChunks: 0,
  };
}

export default {
  hasVideoEncoderSupport,
  hasVP9Support,
  hasH264WebMSupport,
  getBestMimeType,
  createOutputCanvas,
  calculateGamePosition,
  initAudioCapture,
  getAudioDestination,
  startCapture,
  startRecording,
  stopRecording,
  getRecordingDuration,
  isActive,
  getBufferedChunks,
  getBufferedDuration,
  captureBuffer,
  convertToMP4,
  encodeToMP4,
  getSupportedFormat,
  cleanup,
  getStatus,
};
