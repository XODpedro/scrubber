'use strict';
// Opens the app under Playwright, takes screenshots into docs-dev/ and fails on page errors.
//   xvfb-run -a node scripts/ui-check.js [path/to/playwright] [path/to/electron-binary] [app dir]
const path = require('path');
const fs = require('fs');
const os = require('os');
const pw = require(process.argv[2] || 'playwright');
const root = path.join(__dirname, '..');
const exe = process.argv[3] || path.join(root, 'node_modules', 'electron', 'dist', 'electron');
const appArg = process.argv[4] === 'none' ? [] : [process.argv[4] || root];
const out = path.join(root, 'docs-dev');
fs.mkdirSync(out, { recursive: true });

async function run(env, fn) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scrubber-ui-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ custom: ['Maria Silva'] }));
  const app = await pw._electron.launch({ executablePath: exe, args: ['--no-sandbox', ...appArg], env: { ...process.env, SCRUBBER_PROFILE: profile, ...env } });
  const errors = [];
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(1280, 800); });
  await page.waitForTimeout(600);
  try { await fn(page, app); } finally {
    const log = path.join(profile, 'log.txt');
    if (fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8').split('\n').slice(-8).join('\n'));
    await app.close();
  }
  if (errors.length) { console.error('PAGE ERRORS:\n' + errors.join('\n')); process.exitCode = 1; }
}

(async () => {
  const img = path.join(root, 'test', 'fixtures', process.env.IMG || 'terminal.png');
  await run({}, async (page) => {
    await page.screenshot({ path: path.join(out, 'empty.png') });
    console.log('empty ok');
  });
  const saveTo = path.join(out, 'exported.png');
  if (fs.existsSync(saveTo)) fs.rmSync(saveTo);
  await run({ SCRUBBER_OPEN: img, SCRUBBER_SAVE_TO: saveTo, SCRUBBER_MACHINE: 'paand@LAPTOP-6RIHA6CR' }, async (page, app) => {
    await page.waitForFunction(() => window.__scrubber && window.__scrubber.state.img && !window.__scrubber.state.scanning && window.__scrubber.state.findings.length, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => window.__scrubber.state.findings.map((f) => `${f.type}: ${f.text}`));
    console.log('findings', st.length, st);
    console.log('count:', await page.textContent('#count'));
    await page.screenshot({ path: path.join(out, 'editor.png') });
    // flash an item, draw a manual box, try every style
    await page.click('#groups li .t');
    const box = await page.locator('#view').boundingBox();
    await page.mouse.move(box.x + 120, box.y + box.height - 120); await page.mouse.down();
    await page.mouse.move(box.x + 260, box.y + box.height - 80, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, 'editor-flash.png') });
    for (const s of ['blur', 'box']) { await page.click(`#style button[data-s=${s}]`); await page.waitForTimeout(150); await page.screenshot({ path: path.join(out, `style-${s}.png`) }); }
    await page.click('#style button[data-s=pixelate]');
    await page.click('#settingsBtn'); await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(out, 'settings.png') });
    await page.keyboard.press('Escape');
    // network must be blocked
    const net = await app.evaluate(async ({ net }) => { try { await net.fetch('https://example.com'); return 'reached'; } catch { return 'blocked'; } });
    console.log('network:', net);
    if (net !== 'blocked') process.exitCode = 1;
    await page.click('#copyBtn'); await page.waitForTimeout(400);
    const clip = await app.evaluate(({ clipboard }) => clipboard.readImage().getSize());
    console.log('clipboard image:', clip);
    if (!clip.width) process.exitCode = 1;
    await page.click('#saveBtn');
    for (let i = 0; i < 50 && !fs.existsSync(saveTo); i++) await page.waitForTimeout(100);
    console.log('exported', fs.existsSync(saveTo) ? fs.statSync(saveTo).size + ' bytes' : 'MISSING');
    if (!fs.existsSync(saveTo)) process.exitCode = 1;
  });
})().catch((e) => { console.error(e); process.exit(1); });
