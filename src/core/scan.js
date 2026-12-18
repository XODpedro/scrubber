'use strict';
// One scan: read the text, find what's sensitive in it, and find QR codes and barcodes.
const { detectLines } = require('./detect');
const { findQr, findBarcodes } = require('./codes');

/**
 * @param {{ rgba: Uint8Array, width: number, height: number }} img
 * @param {import('./ocr').Ocr} ocr
 * @param {{ categories?: object, machine?: object, custom?: string[] }} opts
 */
async function scan(img, ocr, opts = {}, onProgress) {
  const { rgba, width: w, height: h } = img;
  const on = (c) => !opts.categories || opts.categories[c] !== false;
  const t0 = Date.now();
  const codes = [];
  if (on('code')) { codes.push(...findQr(rgba, w, h)); codes.push(...findBarcodes(rgba, w, h)); }
  const tc = Date.now();
  const { lines, scale } = await ocr.read(rgba, w, h, onProgress);
  const text = detectLines(lines, opts);
  // OCR reads noise inside QR codes; nothing found there needs its own box.
  const inside = (b) => codes.some((c) => b.x >= c.box.x - 2 && b.y >= c.box.y - 2 && b.x + b.w <= c.box.x + c.box.w + 2 && b.y + b.h <= c.box.y + c.box.h + 2);
  const findings = [...text.filter((f) => !inside(f.box)), ...codes].map((f, i) => ({ id: 'f' + i, ...f }));
  return { findings, lines, ms: { codes: tc - t0, ocr: Date.now() - tc }, scale };
}

module.exports = { scan };
