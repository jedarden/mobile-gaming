/**
 * Portal build stub for the qrcode-generator package (plan DN-7, bead
 * mobgame-93405a3b).
 *
 * The real package is only reached from shared/video-overlay.js's dynamic
 * import; aliasing it here keeps a QR encoder out of portal bundles
 * (portals ban QR/share surfaces). Same call shape: the default export is
 * a factory whose QR models every module as empty, so callers get
 * well-formed empty outputs instead of throwing. Wired in
 * vite.portal.config.js, portal builds only.
 */

function createStubQr() {
  const qr = {
    addData: () => qr,
    make: () => {},
    getModuleCount: () => 0,
    isDark: () => false,
    createDataURL: () => '',
    createImgTag: () => '',
    createSvgTag: () => '',
    createASCII: () => '',
    createTableCell: () => '',
  };
  return qr;
}

function qrcode() {
  return createStubQr();
}

qrcode.stringToBytes = (text) => Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);

export default qrcode;
