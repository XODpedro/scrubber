'use strict';
// Finds QR codes (jsQR) and barcodes (ZXing) in an image, so they can be hidden.
// QR codes often hold links with secret keys in them.
const jsQR = require('jsqr');

const r = (b) => ({ x: Math.max(0, b.x), y: Math.max(0, b.y), w: b.w, h: b.h });

/** Grey copy, for barcode scanning and for painting out what was already found. */
function grey(rgba, w, h) {
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return g;
}

function describe(text) {
  if (!text) return '';
  if (/^https?:\/\//i.test(text)) return /[?&#](k|key|token|sig|code|s|session|auth)=/i.test(text) ? 'link with a key' : 'link';
  if (/^WIFI:/i.test(text)) return 'Wi-Fi password';
  if (/^BEGIN:VCARD/i.test(text)) return 'contact card';
  if (/^otpauth:/i.test(text)) return '2FA secret';
  return 'text';
}

function findQr(rgba, w, h, max = 8) {
  const data = new Uint8ClampedArray(rgba); // painted over as codes are found, to find the next one
  const out = [];
  for (let n = 0; n < max; n++) {
    let q = null;
    try { q = jsQR(data, w, h, { inversionAttempts: 'attemptBoth' }); } catch { q = null; }
    if (!q) break;
    const L = q.location, pts = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    // Corners are module centres of the finder patterns: add a few modules all round.
    const pad = Math.max(4, ((x1 - x0) + (y1 - y0)) / 2 / 12);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w, x1 + pad); y1 = Math.min(h, y1 + pad);
    out.push({ type: 'qr', category: 'code', label: 'QR code' + (describe(q.data) ? ` (${describe(q.data)})` : ''), text: q.data.slice(0, 200), box: r({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }) });
    // Paint it a flat mid grey so the next search can't find it again.
    for (let y = y0 | 0; y < Math.ceil(y1); y++) for (let x = x0 | 0; x < Math.ceil(x1); x++) { const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = 128; }
  }
  return out;
}

let zx = null;
function zxing() {
  if (zx === null) {
    try {
      const Z = require('@zxing/library');
      const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.CODE_93, Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.ITF, Z.BarcodeFormat.CODABAR, Z.BarcodeFormat.PDF_417, Z.BarcodeFormat.DATA_MATRIX, Z.BarcodeFormat.AZTEC]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      zx = { Z, hints };
    } catch { zx = false; }
  }
  return zx;
}

/** Barcodes (1D, PDF417, Data Matrix, Aztec). One at a time, painting each out, like the QR codes. */
function findBarcodes(rgba, w, h, max = 6) {
  const z = zxing();
  if (!z) return [];
  const { Z, hints } = z;
  const g = grey(rgba, w, h);
  const out = [];
  for (let n = 0; n < max; n++) {
    let res = null;
    try {
      const src = new Z.RGBLuminanceSource(g, w, h);
      const reader = new Z.MultiFormatReader();
      res = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src)), hints);
    } catch { res = null; }
    if (!res) break;
    const pts = res.getResultPoints() || [];
    if (!pts.length) break;
    let x0 = Math.min(...pts.map((p) => p.getX())), x1 = Math.max(...pts.map((p) => p.getX()));
    let y0 = Math.min(...pts.map((p) => p.getY())), y1 = Math.max(...pts.map((p) => p.getY()));
    if (y1 - y0 < 4) {
      // 1D codes report one scan line: grow up and down while the rows still look the same.
      const row = Math.round((y0 + y1) / 2), a = Math.max(0, Math.floor(x0)), b = Math.min(w, Math.ceil(x1));
      const same = (y) => { let d = 0; for (let x = a; x < b; x++) if ((g[y * w + x] < 128) !== (g[row * w + x] < 128)) d++; return d / Math.max(1, b - a) < 0.12; };
      let t = row; while (t > 0 && same(t - 1)) t--;
      let u = row; while (u < h - 1 && same(u + 1)) u++;
      y0 = t; y1 = u + 1;
    }
    const pad = Math.max(6, (x1 - x0) * 0.06);
    x0 = Math.max(0, x0 - pad); x1 = Math.min(w, x1 + pad); y0 = Math.max(0, y0 - pad / 2); y1 = Math.min(h, y1 + pad / 2);
    out.push({ type: 'barcode', category: 'code', label: 'Barcode', text: String(res.getText() || '').slice(0, 200), box: r({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }) });
    for (let y = y0 | 0; y < Math.ceil(y1); y++) for (let x = x0 | 0; x < Math.ceil(x1); x++) g[y * w + x] = 255;
  }
  return out;
}

module.exports = { findQr, findBarcodes, describe };
