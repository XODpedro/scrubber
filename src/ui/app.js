'use strict';
/* global scrub, Redact */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const COLORS = {
  email: '#7fb595', network: '#c7a464', secret: '#cf8383', path: '#8fb3c9', machine: '#b39fd3', phone: '#d9a172',
  money: '#e0c36a', id: '#9fc7b8', address: '#c9a3b8', custom: '#7fc0c0', code: '#a3abdb', face: '#d8a0c0', manual: '#d3d8d6',
};
const HINTS = {
  email: 'name@example.com', network: 'IPv4, IPv6, MAC', secret: 'GitHub, OpenAI, AWS, Google, Slack, JWT, ?key= links',
  path: 'C:\\Users\\you, /Users/you, /home/you', machine: 'user name, computer name', phone: '+351 912 345 678, 912 345 678',
  money: 'checked with Luhn and IBAN checksums', id: 'Portuguese NIF, checksum checked', address: 'like 9000-216',
  custom: 'the words you add above', code: 'hidden whatever they hold', face: 'uses the face detector built into Windows and macOS',
};

const S = {
  meta: null, settings: null, cats: [],
  img: null, src: null, name: '', path: '',
  findings: [], scanning: false, gen: 0,
  clean: document.createElement('canvas'),
  view: { k: 1, ox: 0, oy: 0 }, drag: null, hover: null, flash: null,
};
const cv = $('view'), ctx = cv.getContext('2d');

/* ---------- start ---------- */
(async () => {
  const m = await scrub.meta();
  S.meta = m; S.settings = m.settings; S.cats = m.categories;
  document.body.classList.add(m.platform === 'darwin' ? 'mac' : m.platform === 'win32' ? 'win' : 'linux');
  $('ver').textContent = 'v' + m.version;
  if (m.platform === 'darwin') $('emptyTitle').textContent = 'Drop a screenshot, paste it (⌘V) or open a file';
  $('machineInfo').innerHTML = `Always looked for: your user name <b>${esc(m.machine.user || '–')}</b> and this computer's name <b>${esc(m.machine.host || '–')}</b>.`;
  buildSettings();
  setStyle(S.settings.style, false);
  if (m.start) openPath(m.start);
})();

/* ---------- opening ---------- */
async function openPath(p) {
  const r = await scrub.read(p);
  if (!r || r.error) return toast(r ? r.error : 'Could not open it', true);
  load(r.bytes, r.name, r.path);
}
async function load(bytes, name, filePath) {
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes])); } catch { return toast("That file isn't an image Scrubber can read", true); }
  if (bmp.width * bmp.height > 60e6) return toast('That image is too big', true);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(bmp, 0, 0);
  S.img = bmp; S.src = cx.getImageData(0, 0, c.width, c.height); S.name = name || 'screenshot.png'; S.path = filePath || '';
  S.findings = []; S.flash = null;
  $('fileName').textContent = S.name + `  ·  ${bmp.width} × ${bmp.height}`;
  document.body.classList.add('has-image');
  show('editor');
  fit(); redraw(); list();
  scan();
}
async function scan() {
  const gen = ++S.gen;
  S.scanning = true; busy('Reading the text…'); list();
  const res = await scrub.scan({ rgba: S.src.data, width: S.src.width, height: S.src.height });
  if (gen !== S.gen) return;
  S.scanning = false; busy(null);
  if (!res || res.error) { toast(res ? res.error : 'Scan failed', true); list(); return; }
  const manual = S.findings.filter((f) => f.type === 'manual');
  S.findings = [...res.findings.map((f) => ({ ...f, on: true })), ...manual];
  await faces(gen);
  update();
}
let progressTimer = null;
scrub.onProgress((p) => { if (S.scanning) { clearTimeout(progressTimer); busy(`Reading the text… ${p}%`); } });
scrub.onOpenPath((p) => openPath(p));

/** Faces: only with the face detector built into the system (Windows, macOS). Nothing is downloaded. */
async function faces(gen) {
  if (!S.settings.categories.face || !('FaceDetector' in window)) return;
  try {
    // eslint-disable-next-line no-undef
    const det = new FaceDetector({ fastMode: false, maxDetectedFaces: 30 });
    const list = await det.detect(S.img);
    if (gen !== S.gen) return;
    S.findings = S.findings.filter((f) => f.type !== 'face');
    list.forEach((fc, i) => {
      const b = fc.boundingBox, p = b.width * 0.18;
      S.findings.push({ id: 'face' + i, type: 'face', category: 'face', label: 'Face', text: 'Face ' + (i + 1), on: true, box: { x: Math.max(0, b.x - p), y: Math.max(0, b.y - p * 1.4), w: b.width + 2 * p, h: b.height + 2.4 * p } });
    });
  } catch (e) { console.warn('face detection', e); }
}

async function redetect() {
  if (!S.img || S.scanning) return;
  const r = await scrub.redetect();
  if (!r) return;
  const key = (f) => `${f.type}|${f.text}|${Math.round(f.box.x)}|${Math.round(f.box.y)}`;
  const was = new Map(S.findings.map((f) => [key(f), f.on]));
  const keep = S.findings.filter((f) => f.type === 'manual');
  S.findings = [...r.findings.map((f) => ({ ...f, on: was.has(key(f)) ? was.get(key(f)) : true })), ...keep];
  await faces(S.gen);
  update();
}

/* ---------- drawing ---------- */
function fit() {
  const r = $('stage').getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  if (!S.img) return;
  const pad = 24, W = S.img.width, H = S.img.height;
  const k = Math.min((r.width - pad * 2) / W, (r.height - pad * 2 - 18) / H, 2);
  S.view = { k, ox: (r.width - W * k) / 2, oy: Math.max(pad, (r.height - 18 - H * k) / 2) };
}
function update() { Redact.renderClean(S.clean, S.img, S.src, S.findings, S.settings.style); redraw(); list(); }
function redraw() {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.img) return;
  const { k, ox, oy } = S.view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(S.clean.width ? S.clean : S.img, ox, oy, S.img.width * k, S.img.height * k);
  ctx.strokeStyle = '#ffffff14'; ctx.lineWidth = 1; ctx.strokeRect(ox - 0.5, oy - 0.5, S.img.width * k + 1, S.img.height * k + 1);
  const now = performance.now();
  for (const f of S.findings) {
    const a = Redact.area(f, S.img.width, S.img.height);
    const x = ox + a.x * k, y = oy + a.y * k, w = a.w * k, h = a.h * k;
    const c = COLORS[f.category] || '#d3d8d6';
    const flashing = S.flash && S.flash.ids.has(f.id) && now - S.flash.t < 1400;
    const hov = S.hover === f.id || (S.hoverSet && S.hoverSet.has(f.id));
    ctx.save();
    ctx.strokeStyle = c;
    ctx.lineWidth = flashing ? 3 : hov ? 2 : 1.5;
    if (!f.on) { ctx.setLineDash([4, 3]); ctx.globalAlpha = 0.85; }
    if (flashing) {
      const t = (now - S.flash.t) / 1400;
      ctx.shadowColor = c; ctx.shadowBlur = 14;
      ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.cos(t * Math.PI * 3));
      ctx.fillStyle = c + '33'; ctx.fillRect(x, y, w, h);
    } else if (hov) { ctx.fillStyle = c + '22'; ctx.fillRect(x, y, w, h); }
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.restore();
  }
  if (S.drag && S.drag.moved) {
    const d = S.drag, x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
    ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#d3d8d6'; ctx.lineWidth = 1.5; ctx.fillStyle = '#d3d8d614';
    ctx.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); ctx.strokeRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0)); ctx.restore();
  }
  if (S.flash && now - S.flash.t < 1400) requestAnimationFrame(redraw);
}
new ResizeObserver(() => { fit(); redraw(); }).observe($('stage'));

/* ---------- side panel ---------- */
function list() {
  const fs = S.findings, on = fs.filter((f) => f.on).length;
  if (!S.img) return;
  if (S.scanning) { $('count').textContent = 'Reading the text…'; $('countSub').textContent = 'Usually a few seconds. Nothing is uploaded.'; }
  else if (!fs.length) { $('count').textContent = 'Found nothing to hide'; $('countSub').textContent = 'Drag on the image to hide something by hand.'; }
  else {
    $('count').innerHTML = `Found <b>${fs.length}</b> ${fs.length === 1 ? 'thing' : 'things'} to hide`;
    $('countSub').textContent = on === fs.length ? 'All hidden. Untick anything you want to keep.' : `${on} hidden · ${fs.length - on} left visible`;
  }
  $('copyBtn').disabled = $('saveBtn').disabled = !S.img;
  const g = $('groups');
  S.rows = new Map();
  if (!fs.length) { g.innerHTML = S.scanning ? '' : '<div class="none">Scrubber reads text, QR codes and barcodes. Handwriting and very small text can be missed: check the image before you share it.</div>'; return; }
  let html = '';
  for (const c of S.cats) {
    const items = rows(fs.filter((f) => f.category === c.id));
    if (!items.length) continue;
    const n = items.reduce((a, r) => a + r.list.length, 0);
    html += `<h3><span class="sw" style="background:${COLORS[c.id]}"></span>${esc(c.label)}<small>${n}</small></h3><ul>`;
    for (const r of items) {
      const f = r.list[0], on = r.list.every((x) => x.on), some = r.list.some((x) => x.on);
      const hl = r.list.some((x) => x.id === S.hover);
      html += `<li data-key="${esc(r.key)}" class="${some ? '' : 'off'}${hl ? ' hl' : ''}"><input type="checkbox" class="ck" style="--c:${COLORS[c.id]}" ${on ? 'checked' : ''} aria-label="Hide ${esc(f.label)}"><span class="t">${esc(f.text || f.label)}</span><span class="l">${esc(f.label)}${r.list.length > 1 ? ` · ${r.list.length} times` : ''}</span></li>`;
    }
    html += '</ul>';
  }
  g.innerHTML = html;
  for (const el of g.querySelectorAll('li .ck')) { const r = S.rows.get(el.closest('li').dataset.key); el.indeterminate = r.list.some((x) => x.on) && !r.list.every((x) => x.on); }
}
/** The same thing found several times ("paand" in six paths) is one row in the list. */
function rows(items) {
  const m = new Map();
  for (const f of items) {
    const key = f.type === 'manual' || f.type === 'face' || f.type === 'qr' || f.type === 'barcode' ? f.id : `${f.type}|${String(f.text).toLowerCase().replace(/\s+/g, '')}`;
    if (!m.has(key)) m.set(key, { key, list: [] });
    m.get(key).list.push(f);
  }
  for (const [k, v] of m) S.rows.set(k, v);
  return [...m.values()];
}
S.rows = new Map();
$('groups').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-key]');
  if (!li) return;
  const r = S.rows.get(li.dataset.key);
  if (!r) return;
  if (e.target.classList.contains('ck')) { for (const f of r.list) f.on = e.target.checked; update(); return; }
  S.flash = { ids: new Set(r.list.map((f) => f.id)), t: performance.now() }; redraw();
});
$('groups').addEventListener('mouseover', (e) => { const li = e.target.closest('li[data-key]'); const r = li && S.rows.get(li.dataset.key); const id = r ? r.list[0].id : null; S.hoverSet = r ? new Set(r.list.map((f) => f.id)) : null; if (id !== S.hover) { S.hover = id; redraw(); } });
$('groups').addEventListener('mouseleave', () => { S.hover = null; S.hoverSet = null; redraw(); });

/* ---------- canvas: click a box, drag a new one ---------- */
const toImg = (e) => { const r = cv.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top, x: (e.clientX - r.left - S.view.ox) / S.view.k, y: (e.clientY - r.top - S.view.oy) / S.view.k }; };
function hit(p) {
  let best = null;
  for (const f of S.findings) {
    const a = Redact.area(f, S.img.width, S.img.height);
    if (p.x >= a.x && p.y >= a.y && p.x <= a.x + a.w && p.y <= a.y + a.h && (!best || a.w * a.h < best.a)) best = { f, a: a.w * a.h };
  }
  return best && best.f;
}
cv.addEventListener('mousedown', (e) => {
  if (!S.img || e.button !== 0) return;
  const p = toImg(e);
  S.drag = { x0: p.sx, y0: p.sy, x1: p.sx, y1: p.sy, ix: p.x, iy: p.y, moved: false };
});
window.addEventListener('mousemove', (e) => {
  if (!S.img) return;
  const p = toImg(e);
  if (S.drag) {
    S.drag.x1 = p.sx; S.drag.y1 = p.sy;
    if (Math.abs(p.sx - S.drag.x0) + Math.abs(p.sy - S.drag.y0) > 5) S.drag.moved = true;
    redraw(); return;
  }
  if (e.target !== cv) return;
  const f = hit(p), id = f ? f.id : null;
  cv.classList.toggle('over', !!f);
  if (id !== S.hover) { S.hover = id; S.hoverSet = null; redraw(); list(); }
});
window.addEventListener('mouseup', (e) => {
  const d = S.drag; S.drag = null;
  if (!d || !S.img) return;
  const p = toImg(e);
  if (d.moved) {
    const W = S.img.width, H = S.img.height;
    const x0 = Math.max(0, Math.min(d.ix, p.x)), y0 = Math.max(0, Math.min(d.iy, p.y));
    const x1 = Math.min(W, Math.max(d.ix, p.x)), y1 = Math.min(H, Math.max(d.iy, p.y));
    if (x1 - x0 >= 3 && y1 - y0 >= 3) {
      const n = S.findings.filter((f) => f.type === 'manual').length + 1;
      S.findings.push({ id: 'm' + Date.now().toString(36), type: 'manual', category: 'manual', label: 'Added by hand', text: `Box ${n}`, on: true, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } });
      update();
    } else redraw();
    return;
  }
  if (e.target !== cv) return;
  const f = hit(p);
  if (!f) return;
  // A box drawn by hand goes away; a found one is switched off (click again to hide it again).
  if (f.type === 'manual') S.findings = S.findings.filter((x) => x !== f);
  else f.on = !f.on;
  S.hover = null; update();
});

/* ---------- hide style ---------- */
function setStyle(s, save = true) {
  S.settings.style = s;
  for (const b of $('style').querySelectorAll('button')) { b.classList.toggle('on', b.dataset.s === s); b.setAttribute('aria-checked', b.dataset.s === s); }
  if (save) scrub.setSettings({ style: s });
  if (S.img) update();
}
$('style').addEventListener('click', (e) => { const b = e.target.closest('button[data-s]'); if (b) setStyle(b.dataset.s); });

/* ---------- export ---------- */
async function cleanPng() {
  Redact.renderClean(S.clean, S.img, S.src, S.findings, S.settings.style);
  const blob = await new Promise((r) => S.clean.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
async function copyClean() {
  if (!S.img) return;
  const r = await scrub.copy(await cleanPng());
  toast(r && r.ok ? 'Clean image copied. Paste it anywhere.' : (r && r.error) || 'Could not copy', !(r && r.ok));
}
async function saveClean() {
  if (!S.img) return;
  const r = await scrub.save(await cleanPng(), S.name, S.path);
  if (r && r.ok) toast('Saved ' + r.path.split(/[\\/]/).pop());
  else if (r && r.error) toast(r.error, true);
}
$('copyBtn').onclick = copyClean;
$('saveBtn').onclick = saveClean;

/* ---------- settings ---------- */
function buildSettings() {
  $('custom').value = (S.settings.custom || []).join('\n');
  let html = '';
  for (const c of S.cats) {
    if (c.id === 'manual') continue;
    const dis = c.id === 'face' && !('FaceDetector' in window);
    const hint = dis ? 'Not available on this system' : HINTS[c.id] || '';
    html += `<label class="${dis ? 'dis' : ''}"><input type="checkbox" class="ck" style="--c:${COLORS[c.id]}" data-c="${c.id}" ${S.settings.categories[c.id] && !dis ? 'checked' : ''} ${dis ? 'disabled' : ''}><span>${esc(c.label)}${c.id === 'face' ? ' (experimental)' : ''}</span><small>${esc(hint)}</small></label>`;
  }
  $('toggles').innerHTML = html;
}
$('toggles').addEventListener('change', async (e) => {
  const c = e.target.dataset.c;
  if (!c) return;
  S.settings = await scrub.setSettings({ categories: { [c]: e.target.checked } });
  if (c === 'face' && !e.target.checked) S.findings = S.findings.filter((f) => f.type !== 'face');
  redetect();
});
let customTimer = null;
$('custom').addEventListener('input', () => {
  clearTimeout(customTimer);
  customTimer = setTimeout(async () => { S.settings = await scrub.setSettings({ custom: $('custom').value.split('\n') }); redetect(); }, 400);
});
function openSettings(on) { $('sheet').hidden = !on; if (on) $('custom').focus(); }
$('settingsBtn').onclick = () => openSettings($('sheet').hidden);
$('sheetClose').onclick = () => openSettings(false);
$('sheet').addEventListener('mousedown', (e) => { if (e.target === $('sheet')) openSettings(false); });

/* ---------- open, paste, drop ---------- */
async function pick() { const r = await scrub.pick(); if (r && r.error) toast(r.error, true); else if (r) load(r.bytes, r.name, r.path); }
$('openBtn').onclick = pick; $('openBig').onclick = pick;
$('ghLink').onclick = (e) => { e.preventDefault(); scrub.openUrl('https://github.com/XODpedro/scrubber'); };

async function paste() {
  const r = await scrub.pasteImage();
  if (r) load(r.bytes, r.name, '');
  else toast('No image on the clipboard. Take a screenshot first (Win+Shift+S, ⌘⇧4 or PrtSc).');
}
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const typing = e.target.closest && e.target.closest('textarea, input[type=text]');
  if (e.key === 'Escape' && !$('sheet').hidden) { openSettings(false); return; }
  if (!mod || typing) return;
  const k = e.key.toLowerCase();
  if (k === 'v') { e.preventDefault(); paste(); }
  else if (k === 'o') { e.preventDefault(); pick(); }
  else if (k === 's' && S.img) { e.preventDefault(); saveClean(); }
  else if (k === 'c' && S.img && !String(window.getSelection())) { e.preventDefault(); copyClean(); }
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove('dragging');
  const file = [...(e.dataTransfer.files || [])].find((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name));
  if (!file) return toast('Drop an image (PNG, JPG, WebP, GIF or BMP)', true);
  load(new Uint8Array(await file.arrayBuffer()), file.name, scrub.pathFor(file));
});

/* ---------- bits ---------- */
function show(v) { for (const s of document.querySelectorAll('.view')) s.classList.toggle('on', s.id === v); }
function busy(text) { $('busy').classList.toggle('on', !!text); if (text) $('busyText').textContent = text; }
let toastTimer = null;
function toast(msg, bad) {
  const t = $('toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
// For the UI check script.
window.__scrubber = { state: S, cleanPng, setStyle, openSettings };
