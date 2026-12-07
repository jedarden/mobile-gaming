// Clipboard write — banned in portal bundles (checker clipboard).
export async function copyLink(url) {
  await navigator.clipboard.writeText(url);
  return true;
}
