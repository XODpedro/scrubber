'use strict';
// Renders the fake screenshots used by the tests (needs Playwright; the PNGs are committed).
//   node test/fixtures/make.js /path/to/playwright
const path = require('path');
const QRCode = require('qrcode');
const pw = require(process.argv[2] || 'playwright');

const TOKEN = 'gh' + 'p_4fK9xQ2mZr7LwT1vB8nYc3HdE6sJpA0uRk5G';
const QR_URL = 'https://landrop.local:47821/?k=9f3a7c2e81b44d0f';

function page1(qr) {
  return `<!doctype html><html><head><style>
  body { margin:0; width:1280px; height:800px; background:#1f2327; font-family:"DejaVu Sans",sans-serif; display:flex; gap:16px; padding:16px; box-sizing:border-box; }
  .term { flex: 1.15; background:#0c0c0c; color:#cccccc; font: 15px/1.5 "DejaVu Sans Mono", monospace; border-radius:8px; padding:14px 16px; white-space:pre; overflow:hidden; }
  .term .t { color:#9cdcfe } .term .g { color:#6a9955 }
  .web { flex: 1; background:#ffffff; color:#1d1d1f; border-radius:8px; padding:20px 24px; font-size:15px; line-height:1.55; overflow:hidden; }
  .url { background:#f1f3f4; border-radius:16px; padding:6px 14px; font-size:14px; color:#333; margin-bottom:16px; white-space:nowrap; overflow:hidden; }
  h2 { margin:6px 0 10px; font-size:20px } .row { margin: 2px 0 } .mu { color:#666 }
  img { display:block; margin-top:14px; width:150px; height:150px; image-rendering:pixelated }
  </style></head><body>
  <div class="term"><span class="t">Windows PowerShell</span>
PS C:\\Users\\paand\\Downloads> hostname
LAPTOP-6RIHA6CR
PS C:\\Users\\paand\\Downloads> ipconfig | findstr IPv4
   IPv4 Address. . . . . . . . : 192.168.1.37
PS C:\\Users\\paand\\Downloads> getmac
   Physical Address: 3C-52-82-4A-9B-1F
PS C:\\Users\\paand\\Downloads> git remote -v
origin  https://${TOKEN}@github.com/acme/app.git
PS C:\\Users\\paand\\Downloads> curl ifconfig.me
84.91.203.17
PS C:\\Users\\paand\\Downloads> <span class="g"># done</span>
</div>
  <div class="web">
    <div class="url">${QR_URL.replace('landrop.local:47821', 'files.example.com')}&amp;view=1</div>
    <h2>Order confirmation</h2>
    <div class="row">Name: Maria Silva</div>
    <div class="row">Email: maria.silva@example.com</div>
    <div class="row">Phone: +351 912 345 678</div>
    <div class="row">Address: Rua das Flores 12, 9000-216 Funchal</div>
    <div class="row">NIF: 123456789</div>
    <div class="row mu">Thanks for your order! We will ship it soon.</div>
    <img src="${qr}">
  </div>
  </body></html>`;
}

function page2(barcode) {
  return `<!doctype html><html><head><style>
  body { margin:0; width:1366px; height:768px; background:#f3f3f3; font-family:"DejaVu Sans",sans-serif; display:grid; grid-template-columns: 1fr 470px; gap:14px; padding:14px; box-sizing:border-box; color:#222 }
  .ed { background:#ffffff; border:1px solid #ddd; border-radius:6px; font: 14px/1.6 "DejaVu Sans Mono", monospace; padding:10px 14px; white-space:pre; overflow:hidden }
  .ed .c { color:#008000 } .ed .k { color:#0000ff } .ed .s { color:#a31515 }
  .card { background:#fff; border:1px solid #ddd; border-radius:6px; padding:18px 20px; font-size:14px; line-height:1.6 }
  .chat { background:#2b2d31; color:#dbdee1; border-radius:6px; padding:12px 16px; font-size:14px; line-height:1.6; margin-top:12px }
  h3 { margin:0 0 8px; font-size:16px } img { width:440px; height:70px; display:block; margin-top:10px }
  </style></head><body>
  <div class="ed"><span class="c"># config/settings.py  (do not commit!)</span>
<span class="k">AWS_ACCESS_KEY_ID</span> = <span class="s">"AK${''}IAQ7XR2MZ4WB5LNP3D"</span>
<span class="k">SLACK_TOKEN</span> = <span class="s">"xo${''}xb-2048-7731-Hq7vT2pLmX9kWd4R"</span>
<span class="k">DB_PASSWORD</span> = <span class="s">"Tr0ub4dor-77"</span>
<span class="k">SESSION</span> = <span class="s">"ey${''}JhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.tX9pQ2vB7mK4rL8sN1cW"</span>
<span class="k">LOG_DIR</span> = <span class="s">"/home/pedro/app/logs"</span>
<span class="k">SERVER</span> = <span class="s">"10.0.4.21"</span>   <span class="c"># gateway 2001:db8:85a3::8a2e:370:7334</span>
<span class="c"># version 2.4.1, released 2026-03-14 at 12:30:45</span>
<span class="c"># build 1.0.0.1234, port 8080, timeout 30000</span>
</div>
  <div>
    <div class="card"><h3>Payment</h3>
      Card: 4539 1488 0343 6467<br>
      IBAN: PT50 0002 0123 1234 5678 9015 4<br>
      Total: 1 234,56 EUR - order #55821<br>
      Call us: 291 234 567<br>
      <img src="${barcode}">
    </div>
    <div class="chat"><b>ana_r</b> pedro, send me the link again?<br><b>pedro</b> https://share.example.org/f/Kz81?token=QmFzZTY0LXNlY3JldA<br><b>ana_r</b> thanks! my mail is ana.r@mail.pt</div>
  </div>
  </body></html>`;
}

function page3() {
  // Small text on a big, dark screen: the hard case.
  const rows = [
    'Connected to pedro.andrade@outlook.pt as Pedro Andrade',
    'Remote: 213.13.146.142  Local: 192.168.0.104  Gateway: 192.168.0.1',
    'API key: sk' + '-proj-Xh3K9mQ2vB7pL4rN8sT1wY6zA0cD5eF',
    'Saved to /Users/pedro/Library/Application Support/app/config.json',
    'Phone +351 934 567 890 · NIF 501964843 · 9050-012 Funchal',
    'Share link: https://drive.example.com/s/a8F3kQ?key=Zt81mNq4Pw2xLr7c',
  ];
  return `<!doctype html><html><head><style>
  body { margin:0; width:1920px; height:1080px; background:#1e1f22; color:#c9cdd2; font: 12px/1.45 "DejaVu Sans", sans-serif; }
  .side { position:absolute; left:0; top:0; bottom:0; width:240px; background:#2b2d31 }
  .main { position:absolute; left:260px; top:40px; right:300px }
  .main div { margin: 0 0 6px }
  </style></head><body><div class="side"></div><div class="main">${rows.map((r) => `<div>${r}</div>`).join('')}</div></body></html>`;
}

(async () => {
  const qr = await QRCode.toDataURL(QR_URL, { margin: 2, scale: 6 });
  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await page.setContent(page1(qr));
  await page.screenshot({ path: path.join(__dirname, 'terminal.png') });
  await page.setViewportSize({ width: 1366, height: 768 });
  const bc = 'data:image/svg+xml;base64,' + require('fs').readFileSync(path.join(__dirname, 'barcode.svg')).toString('base64');
  await page.setContent(page2(bc));
  await page.screenshot({ path: path.join(__dirname, 'editor.png') });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.setContent(page3());
  await page.screenshot({ path: path.join(__dirname, 'small.png') });
  await browser.close();
  console.log('ok');
})();
