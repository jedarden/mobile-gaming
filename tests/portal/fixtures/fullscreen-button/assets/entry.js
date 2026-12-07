// Fullscreen entry — banned in portal bundles (checker fullscreen-button).
export function goFullscreen() {
  return document.documentElement.requestFullscreen();
}
