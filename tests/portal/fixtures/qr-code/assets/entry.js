// QR encoder usage — banned in portal bundles (checker qr-code).
export function makeQr(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL();
}
