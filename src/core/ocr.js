'use strict';
// Reads the text of an image with tesseract.js, fully offline: the worker, the WebAssembly
// core and the language data all come from this app's own files.
const path = require('path');
const { createWorker, PSM, OEM } = require('tesseract.js');

/** Where tesseract's files are. The worker thread can't read inside app.asar, so it lives in app.asar.unpacked. */
function defaultPaths() {
  const unpacked = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  const tdir = path.dirname(require.resolve('tesseract.js/package.json'));
  const data = (lang) => path.join(path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), '4.0.0_best_int');
  return {
    workerPath: unpacked(path.join(tdir, 'src', 'worker-script', 'node', 'index.js')),
    // Read by this process (which can read inside app.asar) and copied out, so these stay packed.
    langPaths: { eng: data('eng'), por: data('por') },
  };
}

/* ---------- image prep ---------- */
// Grey, bigger, and always dark text on a light background.
// Tesseract reads 20-40 px tall text best; screenshots are often 11-16 px.
function prepare(rgba, w, h, scale) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;

  // Dark areas (terminals, dark themes) get flipped, so the whole image looks like a page.
  // Decided per tile from the tile's most common (background) brightness.
  const T = 24, tw = Math.ceil(w / T), th = Math.ceil(h / T);
  const dark = new Float32Array(tw * th);
  const hist = new Uint32Array(16);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    hist.fill(0);
    for (let y = ty * T; y < Math.min(h, ty * T + T); y += 2) for (let x = tx * T; x < Math.min(w, tx * T + T); x += 2) hist[g[y * w + x] >> 4]++;
    let best = 0; for (let k = 1; k < 16; k++) if (hist[k] > hist[best]) best = k;
    dark[ty * tw + tx] = best < 8 ? 1 : 0;
  }
  // Smooth the decision a little so a lone tile inside a panel follows its neighbours.
  const sm = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = tx + dx, y = ty + dy;
      if (x >= 0 && y >= 0 && x < tw && y < th) { s += dark[y * tw + x] * (dx || dy ? 1 : 2); n += dx || dy ? 1 : 2; }
    }
    sm[ty * tw + tx] = s / n > 0.5 ? 1 : 0;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sm[((y / T) | 0) * tw + ((x / T) | 0)]) g[y * w + x] = 255 - g[y * w + x];

  if (scale === 1) return { g, w, h };
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const o = new Uint8Array(W * H);
  for (let Y = 0; Y < H; Y++) {
    const fy = Math.min(h - 1, Math.max(0, (Y + 0.5) / scale - 0.5)), y0 = fy | 0, y1 = Math.min(h - 1, y0 + 1), ay = fy - y0;
    for (let X = 0; X < W; X++) {
      const fx = Math.min(w - 1, Math.max(0, (X + 0.5) / scale - 0.5)), x0 = fx | 0, x1 = Math.min(w - 1, x0 + 1), ax = fx - x0;
      const a = g[y0 * w + x0] + (g[y0 * w + x1] - g[y0 * w + x0]) * ax;
      const b = g[y1 * w + x0] + (g[y1 * w + x1] - g[y1 * w + x0]) * ax;
      o[Y * W + X] = a + (b - a) * ay;
    }
  }
  return { g: o, w: W, h: H };
}
function pgm({ g, w, h }) { return Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`, 'ascii'), Buffer.from(g.buffer, g.byteOffset, g.byteLength)]); }
function pickScale(w, h) { const m = Math.max(w, h); return m <= 1400 ? 2.5 : m <= 2200 ? 2 : m <= 3400 ? 1.5 : 1; }

/* ---------- OCR ---------- */
function prepareLangDir(dir, langs, from) {
  const fs = require('fs');
  fs.mkdirSync(dir, { recursive: true });
  for (const code of langs) {
    const src = path.join(from[code], code + '.traineddata.gz'), dst = path.join(dir, code + '.traineddata.gz');
    const size = fs.statSync(src).size;
    if (!fs.existsSync(dst) || fs.statSync(dst).size !== size) { fs.copyFileSync(src, dst + '.tmp'); fs.renameSync(dst + '.tmp', dst); }
  }
}

class Ocr {
  constructor(opts = {}) {
    this.paths = { ...defaultPaths(), ...opts };
    this.langs = opts.langs || ['eng', 'por'];
    this.worker = null;
    this.progress = null;
  }
  async start() {
    if (this.worker) return this.worker;
    if (!this.starting) {
      // tesseract takes one langPath, but each language lives in its own package folder,
      // so they are copied once into one folder (the app's settings folder).
      const langDir = this.paths.langDir || path.join(require('os').tmpdir(), 'scrubber-tessdata');
      prepareLangDir(langDir, this.langs, this.paths.langPaths);
      this.starting = (async () => {
        const w = await createWorker(this.langs, OEM.LSTM_ONLY, {
          workerPath: this.paths.workerPath,
          langPath: langDir,
          cacheMethod: 'none', gzip: true,
          logger: (m) => { if (this.progress && m.status === 'recognizing text') this.progress(m.progress); },
          errorHandler: (e) => { this.lastError = e; },
        });
        await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '0', user_defined_dpi: '150' });
        this.worker = w;
        return w;
      })();
    }
    return this.starting;
  }
  /** rgba: Uint8Array/Uint8ClampedArray of w*h*4. Returns lines in image pixels. */
  async read(rgba, w, h, onProgress) {
    const worker = await this.start();
    const scale = pickScale(w, h);
    const img = pgm(prepare(rgba, w, h, scale));
    this.progress = onProgress || null;
    const t0 = Date.now();
    const { data } = await worker.recognize(img, {}, { blocks: true, text: false, hocr: false, tsv: false });
    this.progress = null;
    const lines = [];
    const k = 1 / scale;
    const bb = (b) => ({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
    for (const bl of data.blocks || []) for (const p of bl.paragraphs || []) for (const l of p.lines || []) {
      const words = (l.words || []).filter((x) => x.text && x.text.trim()).map((x) => ({ text: x.text, confidence: x.confidence, bbox: bb(x.bbox) }));
      if (words.length) lines.push({ text: words.map((x) => x.text).join(' '), bbox: bb(l.bbox), words });
    }
    return { lines, ms: Date.now() - t0, scale };
  }
  async stop() { const w = this.worker; this.worker = null; this.starting = null; if (w) await w.terminate().catch(() => {}); }
}

module.exports = { Ocr, prepare, pickScale, defaultPaths };
