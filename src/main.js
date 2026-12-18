'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, session, clipboard, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Ocr } = require('./core/ocr');
const { scan } = require('./core/scan');
const { detectLines, CATEGORIES } = require('./core/detect');

const BG = '#0d0e0e';
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;
let win = null, settings = null, ocr = null;
let last = null;   // the last scan's OCR lines and codes, so changing a setting doesn't read the image again

if (process.env.SCRUBBER_PROFILE) app.setPath('userData', path.resolve(process.env.SCRUBBER_PROFILE));
// A short log in the settings folder, to see what happened if the window never shows.
let logFile = null;
function log(...a) {
  try {
    if (!logFile) { logFile = path.join(app.getPath('userData'), 'log.txt'); if (fs.existsSync(logFile) && fs.statSync(logFile).size > 200_000) fs.rmSync(logFile); }
    fs.appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`);
  } catch {}
}
process.on('uncaughtException', (e) => log('uncaught', e));
process.on('unhandledRejection', (e) => log('unhandled', e));

const firstCopy = app.requestSingleInstanceLock();
log('start', { version: app.getVersion(), firstCopy, platform: process.platform });
if (!firstCopy) app.quit();
// Opening Scrubber again (or opening an image with it) brings the running window back.
app.on('second-instance', (_e, argv) => {
  if (!win || win.isDestroyed()) { if (settings) createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  const file = imageArg(argv);
  if (file) push('open-path', file);
});
function imageArg(argv) { return argv.slice(1).find((a) => !a.startsWith('-') && IMAGE_EXT.test(a) && fs.existsSync(a)) || null; }

/* ---------- settings ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch {}
  if (!['pixelate', 'blur', 'box'].includes(s.style)) s.style = 'pixelate';
  if (!Array.isArray(s.custom)) s.custom = [];
  const cats = {};
  for (const c of CATEGORIES) cats[c.id] = c.id === 'face' ? false : true;
  s.categories = { ...cats, ...(s.categories || {}) };
  return s;
}
function saveSettings() { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { log('save settings', e); } }

/** This computer's own names, looked for in every screenshot. */
function machine() {
  // Test hook: pretend to be another computer ("paand@LAPTOP-6RIHA6CR").
  if (process.env.SCRUBBER_MACHINE) { const [u, h] = process.env.SCRUBBER_MACHINE.split('@'); return { user: u || '', host: h || '', names: [] }; }
  let user = '';
  try { user = os.userInfo().username || ''; } catch {}
  const host = os.hostname().replace(/\.(local|lan|home|localdomain)$/i, '');
  const names = new Set();
  if (process.env.COMPUTERNAME) names.add(process.env.COMPUTERNAME);
  const home = path.basename(os.homedir() || '');
  if (home && home.toLowerCase() !== user.toLowerCase()) names.add(home);
  // "Pedros-MacBook-Pro" is shown as "Pedro's MacBook Pro" in macOS.
  const mac = /^(.+?)s?-(MacBook(?:-(?:Pro|Air))?|iMac|Mac-mini|Mac-Studio|Mac-Pro)(?:-\d+)?$/i.exec(host);
  if (mac) { names.add(`${mac[1]}'s ${mac[2].replace(/-/g, ' ')}`); names.add(mac[1]); }
  if (user) for (const k of ['PC', 'Mac', 'Laptop', 'Computer']) names.add(`${user}'s ${k}`);
  return { user, host, names: [...names].filter(Boolean) };
}
function detectOpts() { return { categories: settings.categories, custom: settings.custom, machine: machine() }; }

/* ---------- window ---------- */
function createWindow() {
  const mac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 860, minHeight: 560,
    title: 'Screenshot Scrubber', backgroundColor: BG, show: false,
    titleBarStyle: mac ? 'hiddenInset' : 'hidden',
    titleBarOverlay: mac ? false : { color: BG, symbolColor: '#8a918f', height: 44 },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => { win.show(); log('window shown'); });
  // Fallback: show it even if the page is slow to paint.
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) { log('show fallback'); win.show(); } }, 3000);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/github\.com\/XODpedro\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, d) => log('renderer gone', d));
  win.on('closed', () => { win = null; });
}
const push = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

/* ---------- files ---------- */
function readImage(p) {
  if (typeof p !== 'string' || !IMAGE_EXT.test(p)) return { error: 'Not an image (PNG, JPG, WebP, GIF or BMP)' };
  try {
    const st = fs.statSync(p);
    if (st.size > 80 * 1024 * 1024) return { error: 'That image is too big' };
    return { name: path.basename(p), path: p, bytes: fs.readFileSync(p) };
  } catch (e) { return { error: 'Could not open it: ' + e.message }; }
}

/* ---------- IPC ---------- */
ipcMain.handle('app:meta', () => {
  const start = process.env.SCRUBBER_OPEN || imageArg(process.argv);
  return { platform: process.platform, version: app.getVersion(), settings, categories: CATEGORIES, machine: machine(), start: start ? path.resolve(start) : null };
});
ipcMain.handle('settings:set', (_e, patch) => {
  if (!patch || typeof patch !== 'object') return settings;
  if (['pixelate', 'blur', 'box'].includes(patch.style)) settings.style = patch.style;
  if (Array.isArray(patch.custom)) settings.custom = [...new Set(patch.custom.map((w) => String(w).trim().slice(0, 80)).filter(Boolean))].slice(0, 200);
  if (patch.categories && typeof patch.categories === 'object') for (const c of CATEGORIES) if (typeof patch.categories[c.id] === 'boolean') settings.categories[c.id] = patch.categories[c.id];
  saveSettings();
  return settings;
});
ipcMain.handle('file:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open a screenshot', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  return r.canceled ? null : readImage(r.filePaths[0]);
});
ipcMain.handle('file:read', (_e, p) => readImage(p));
ipcMain.handle('clipboard:image', () => {
  const img = clipboard.readImage();
  return img.isEmpty() ? null : { name: 'Pasted image.png', bytes: img.toPNG() };
});

ipcMain.handle('scan', async (_e, img) => {
  if (!img || !img.rgba || !(img.width > 0) || !(img.height > 0) || img.rgba.length !== img.width * img.height * 4) return { error: 'Bad image' };
  const t0 = Date.now();
  try {
    if (!ocr) ocr = new Ocr({ langDir: path.join(app.getPath('userData'), 'tessdata') });
    let lastP = -1;
    const res = await scan({ rgba: img.rgba, width: img.width, height: img.height }, ocr, { ...detectOpts(), categories: { ...settings.categories, code: true } }, (p) => {
      const v = Math.round(p * 100); if (v !== lastP) { lastP = v; push('scan-progress', v); }
    });
    last = { lines: res.lines, codes: res.findings.filter((f) => f.category === 'code') };
    log('scan', { w: img.width, h: img.height, found: res.findings.length, ms: Date.now() - t0, ocrMs: res.ms.ocr });
    return { findings: filtered(res.findings), ms: Date.now() - t0 };
  } catch (e) {
    log('scan failed', e);
    return { error: 'Could not read the text: ' + String(e && e.message || e) };
  }
});
function filtered(findings) { return findings.filter((f) => settings.categories[f.category] !== false); }
// Settings changed: find things again in the text already read.
ipcMain.handle('redetect', () => {
  if (!last) return null;
  return { findings: filtered([...detectLines(last.lines, detectOpts()), ...last.codes]).map((f, i) => ({ id: 'r' + Date.now().toString(36) + i, ...f })) };
});

function cleanName(name) { return (String(name || 'screenshot').replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'screenshot') + '-clean.png'; }
ipcMain.handle('export:save', async (_e, bytes, name, fromPath) => {
  if (!(bytes instanceof Uint8Array)) return { error: 'Nothing to save' };
  let file = process.env.SCRUBBER_SAVE_TO || null;   // tests save without a dialog
  if (!file) {
    const dir = typeof fromPath === 'string' && fs.existsSync(path.dirname(fromPath)) ? path.dirname(fromPath) : app.getPath('pictures');
    const r = await dialog.showSaveDialog(win, { title: 'Save the clean image', defaultPath: path.join(dir, cleanName(name)), filters: [{ name: 'PNG image', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    file = r.filePath;
  }
  try { fs.writeFileSync(file, Buffer.from(bytes)); return { ok: true, path: file }; } catch (e) { return { error: 'Could not save: ' + e.message }; }
});
ipcMain.handle('export:copy', (_e, bytes) => {
  if (!(bytes instanceof Uint8Array)) return { error: 'Nothing to copy' };
  const img = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (img.isEmpty()) return { error: 'Could not copy' };
  clipboard.writeImage(img);
  return { ok: true };
});
ipcMain.handle('show', (_e, p) => { if (typeof p === 'string' && /\.png$/i.test(p) && fs.existsSync(p)) shell.showItemInFolder(p); });
ipcMain.handle('open:url', (_e, url) => { if (/^https:\/\/github\.com\/XODpedro\//.test(url)) shell.openExternal(url); });

/* ---------- app ---------- */
// Nothing ever leaves this computer: the window can't reach the network at all.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
// The browser's built-in face detector (Windows and macOS), used for the optional "Faces" toggle.
app.commandLine.appendSwitch('enable-experimental-web-platform-features');

app.whenReady().then(() => {
  if (!firstCopy) return;
  settings = loadSettings(); saveSettings();
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => { log('blocked', d.url.slice(0, 80)); cb({ cancel: true }); });
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));
  log('ready');
  createWindow();
  // Load the OCR engine in the background so the first scan is quicker.
  setTimeout(() => { if (!ocr) ocr = new Ocr({ langDir: path.join(app.getPath('userData'), 'tessdata') }); ocr.start().then(() => log('ocr ready')).catch((e) => log('ocr start failed', e)); }, 300);
});
app.on('window-all-closed', () => {
  log('quit');
  if (ocr) ocr.stop().catch(() => {});
  app.quit();
  // Never stay running without a window.
  setTimeout(() => app.exit(0), 1500).unref();
});
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
