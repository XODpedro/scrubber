'use strict';
// Draws the clean image: every box that is on gets pixelated, blurred or covered.
// Strong on purpose: pixel blocks are at least 1.4x the text height, so the text can't be
// rebuilt from them, and "blur" is pixelation first, then a blur on top.
(function () {
  const TEXT = new Set(['email', 'ipv4', 'ipv6', 'mac', 'token', 'url-secret', 'password', 'path', 'machine', 'phone', 'card', 'iban', 'nif', 'postal', 'custom']);

  /** The area really covered: text boxes get a margin, so no letter edge peeks out. */
  function area(f, W, H) {
    const b = f.box;
    let px = 0, py = 0;
    if (TEXT.has(f.type)) { px = Math.max(2, Math.round(b.h * 0.12)); py = Math.max(2, Math.round(b.h * 0.22)); }
    const x = Math.max(0, Math.floor(b.x - px)), y = Math.max(0, Math.floor(b.y - py));
    const x1 = Math.min(W, Math.ceil(b.x + b.w + px)), y1 = Math.min(H, Math.ceil(b.y + b.h + py));
    return { x, y, w: Math.max(1, x1 - x), h: Math.max(1, y1 - y) };
  }
  function blockSize(f, a) {
    if (TEXT.has(f.type)) return Math.max(6, Math.ceil(f.box.h * 1.4));
    if (f.type === 'qr' || f.type === 'barcode') return Math.max(8, Math.ceil(Math.min(a.w, a.h) / 5));
    if (f.type === 'face') return Math.max(8, Math.ceil(Math.min(a.w, a.h) / 6));
    // Drawn by hand: we don't know the text size, so blocks as tall as the box (one line), up to 160 px.
    return Math.max(20, Math.min(160, Math.ceil(Math.min(a.w, a.h))));
  }

  function pixelate(ctx, src, W, a, B) {
    const d = src.data;
    for (let by = a.y; by < a.y + a.h; by += B) {
      for (let bx = a.x; bx < a.x + a.w; bx += B) {
        const ex = Math.min(bx + B, a.x + a.w), ey = Math.min(by + B, a.y + a.h);
        let r = 0, g = 0, b = 0, n = 0;
        const step = Math.max(1, Math.floor(B / 12));
        for (let y = by; y < ey; y += step) for (let x = bx; x < ex; x += step) { const i = (y * W + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        ctx.fillStyle = `rgb(${(r / n) | 0},${(g / n) | 0},${(b / n) | 0})`;
        ctx.fillRect(bx, by, ex - bx, ey - by);
      }
    }
  }

  function blur(ctx, a, B) {
    const r = Math.max(4, Math.round(B * 0.6)), m = r * 2;
    const t = document.createElement('canvas');
    t.width = a.w + m * 2; t.height = a.h + m * 2;
    const tc = t.getContext('2d');
    // Mirror the area's own pixels outward, so the blur doesn't pull in the surroundings' colours.
    tc.drawImage(ctx.canvas, a.x, a.y, a.w, a.h, 0, 0, t.width, t.height);
    tc.drawImage(ctx.canvas, a.x, a.y, a.w, a.h, m, m, a.w, a.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(a.x, a.y, a.w, a.h); ctx.clip();
    ctx.filter = `blur(${r}px)`;
    ctx.drawImage(t, a.x - m, a.y - m);
    ctx.drawImage(t, a.x - m, a.y - m);
    ctx.restore();
  }

  /**
   * @param {HTMLCanvasElement} out  same size as the image
   * @param {ImageBitmap|HTMLCanvasElement} img
   * @param {ImageData} src  the image's pixels
   * @param {Array} findings  [{ type, box, on }]
   * @param {'pixelate'|'blur'|'box'} style
   */
  function renderClean(out, img, src, findings, style) {
    const W = src.width, H = src.height;
    if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
    const ctx = out.getContext('2d', { willReadFrequently: false });
    ctx.filter = 'none';
    ctx.drawImage(img, 0, 0);
    for (const f of findings) {
      if (!f.on) continue;
      const a = area(f, W, H), B = blockSize(f, a);
      if (style === 'box') { ctx.fillStyle = '#0b0c0c'; ctx.fillRect(a.x, a.y, a.w, a.h); continue; }
      pixelate(ctx, src, W, a, B);
      if (style === 'blur') blur(ctx, a, B);
    }
    return out;
  }

  window.Redact = { renderClean, area, blockSize };
})();
