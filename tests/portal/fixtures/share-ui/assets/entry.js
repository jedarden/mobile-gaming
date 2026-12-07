// Web Share call — banned in portal bundles (checker share-ui).
export async function shareResult(payload) {
  return navigator.share({ title: 'Fixture', text: payload });
}
