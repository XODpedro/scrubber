// End to end: reads the fake screenshots in test/fixtures with the real, offline OCR and
// checks the important things are found. Usage: node test/ocr.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { Ocr } = require('../src/core/ocr');
const { scan } = require('../src/core/scan');

const opts = { machine: { user: 'paand', host: 'LAPTOP-6RIHA6CR', names: [] }, custom: ['Maria Silva', 'Pedro Andrade'] };
const CASES = {
  'terminal.png': [
    ['path', /^paand$/, 6], ['machine', /LAPTOP/], ['ipv4', /192\.168\.1\.37/], ['ipv4', /84\.91\.203\.17/],
    ['mac', /3C-52-82-4A-9B-1F/], ['token', /^ghp/], ['url-secret', /9f3a7c2e81b44d0f/], ['email', /maria\.silva@example\.com/],
    ['phone', /\+351 912 345 678/], ['postal', /9000-216/], ['nif', /123456789/], ['custom', /Maria Silva/], ['qr', /\?k=9f3a7c2e81b44d0f/],
  ],
  'editor.png': [
    ['token', /^AK(?:)IAQ7XR2MZ4WB5LNP3D$/], ['token', /^xoxb-/], ['token', /^ey.{30,}/], ['password', /^Tr.ub4d+or-77$/], ['path', /^pedro$/],
    ['ipv4', /10\.0\.4\.21/], ['ipv6', /2001:db8/], ['card', /4539 1488 0343 6467/], ['iban', /^PT50/], ['phone', /291 234 567/],
    ['password', /^QmFzZTY/], ['email', /ana\.r@mail\.pt/], ['barcode', /ORDER-2026-55821/],
  ],
  // 12 px text on a dark 1920x1080 screen
  'small.png': [
    ['email', /pedro\.andrade@outlook\.pt/], ['custom', /Pedro Andrade/], ['ipv4', /213\.13\.146\.142/], ['ipv4', /192\.168\.0\.104/],
    ['token', /^sk-proj-/], ['path', /^pedro$/], ['phone', /934 567 890/], ['nif', /501964843/], ['postal', /9050-012/], ['url-secret', /^Zt81/],
  ],
};
// Things in the fixtures that must NOT be hidden (versions, dates, times, prices, ports).
const NEVER = /2\.4\.1|2026-03-14|12:30:45|1\.0\.0\.1234|8080|30000|1 234,56|55821$/;

(async () => {
  const ocr = new Ocr();
  let failed = 0;
  for (const [file, want] of Object.entries(CASES)) {
    const png = PNG.sync.read(fs.readFileSync(path.join(__dirname, 'fixtures', file)));
    const r = await scan({ rgba: png.data, width: png.width, height: png.height }, ocr, opts);
    console.log(`${file}: ${r.findings.length} found, codes ${r.ms.codes} ms, OCR ${r.ms.ocr} ms (x${r.scale})`);
    for (const [type, re, n = 1] of want) {
      const hits = r.findings.filter((f) => f.type === type && re.test(f.text));
      if (hits.length < n) { failed++; console.error(`  MISSED ${type} ${re} (${hits.length}/${n})`); }
    }
    for (const f of r.findings) {
      if (f.type !== 'barcode' && NEVER.test(f.text)) { failed++; console.error(`  WRONG  ${f.type} ${JSON.stringify(f.text)}`); }
      const b = f.box;
      try {
        assert.ok(b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0 && b.x + b.w <= png.width + 1 && b.y + b.h <= png.height + 1, 'box inside the image');
        if (!['qr', 'barcode'].includes(f.type)) assert.ok(b.h >= 6 && b.h <= 40, `text box height ${b.h}`);
      } catch (e) { failed++; console.error(`  BAD BOX ${f.type} ${JSON.stringify(b)}: ${e.message}`); }
    }
  }
  await ocr.stop();
  console.log(failed ? `${failed} problems` : 'OK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
