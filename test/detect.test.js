// The detector on plain text: every kind of thing it should find, and things it must leave alone.
//   node test/detect.test.js
const assert = require('assert');
const d = require('../src/core/detect');

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${e.message}`); }
}
const opts = { machine: { user: 'paand', host: 'LAPTOP-6RIHA6CR', names: ["paand's PC"] }, custom: ['Maria Silva', 'Acme Lda'] };
const find = (text, o = opts) => d.findInText(text, o).map((f) => `${f.type}:${f.text}`);
const has = (text, expected, o) => { const got = find(text, o); assert.ok(got.includes(expected), `${JSON.stringify(text)}\n  expected ${expected}\n  got ${JSON.stringify(got)}`); };
const none = (text, o) => { const got = find(text, o); assert.deepStrictEqual(got, [], `${JSON.stringify(text)} should find nothing, got ${JSON.stringify(got)}`); };

/* checksums */
test('luhn', () => { assert.ok(d.luhn('4111111111111111')); assert.ok(d.luhn('4539148803436467')); assert.ok(!d.luhn('4111111111111112')); });
test('iban', () => { assert.ok(d.ibanValid('PT50 0002 0123 1234 5678 9015 4')); assert.ok(d.ibanValid('GB82WEST12345698765432')); assert.ok(!d.ibanValid('PT50 0002 0123 1234 5678 9015 5')); });
test('nif', () => { assert.ok(d.nifValid('123456789')); assert.ok(d.nifValid('501964843')); assert.ok(!d.nifValid('123456780')); assert.ok(!d.nifValid('412345678')); });

/* emails */
test('email', () => { has('Email: maria.silva@example.com', 'email:maria.silva@example.com'); has('<ana.r+news@mail.pt>', 'email:ana.r+news@mail.pt'); });
test('email: not a decorator or a version', () => { none('@media screen and (max-width: 600px)'); none('npm i electron@33.4.11'); });

/* network */
test('ipv4', () => { has('IPv4 Address. . . : 192.168.1.37', 'ipv4:192.168.1.37'); has('curl -> 84.91.203.17', 'ipv4:84.91.203.17'); has('10.0.4.21/24', 'ipv4:10.0.4.21/24'); });
test('ipv4: OCR noise', () => has('192.168.l.2O', 'ipv4:192.168.l.2O'));
test('ipv4: not versions, dates, loopback', () => { none('version 1.2.3.4.5'); none('localhost 127.0.0.1'); none('mask 255.255.255.0'); none('v2.4.1 released 2026-03-14'); });
test('ipv6', () => { has('gateway 2001:db8:85a3::8a2e:370:7334', 'ipv6:2001:db8:85a3::8a2e:370:7334'); has('fe80::1c2b:3d4e:5f60:7a8b%12', 'ipv6:fe80::1c2b:3d4e:5f60:7a8b%12'); });
test('ipv6: not times', () => { none('at 12:30:45'); none('ratio 16:9'); none('std::vector'); });
test('mac', () => { has('Physical Address: 3C-52-82-4A-9B-1F', 'mac:3C-52-82-4A-9B-1F'); has('ether a4:83:e7:1b:22:9c', 'mac:a4:83:e7:1b:22:9c'); });

/* secrets */
test('github', () => { has('origin https://gh' + 'p_4fK9xQ2mZr7LwT1vB8nYc3HdE6sJpA0uRk5G@github.com/a/b', 'token:gh' + 'p_4fK9xQ2mZr7LwT1vB8nYc3HdE6sJpA0uRk5G'); has('token gi' + 'thub_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP', 'token:gi' + 'thub_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOP'); });
test('github: underscore read as a space', () => has('ghp 4fK9xQ2mZr7LwT1vB8nYc3HdE6sJpA0uRk5G', 'token:ghp 4fK9xQ2mZr7LwT1vB8nYc3HdE6sJpA0uRk5G'));
test('openai / anthropic', () => { has('OPENAI_API_KEY=sk' + '-proj-AbCdEf0123456789GhIjKlMnOp', 'token:sk' + '-proj-AbCdEf0123456789GhIjKlMnOp'); has('key sk' + '-ant-api03-abcdefghijklmnopqrstuvwxyz012345', 'token:sk' + '-ant-api03-abcdefghijklmnopqrstuvwxyz012345'); });
test('aws, google, slack, stripe', () => {
  has('AWS_ACCESS_KEY_ID = "AK' + 'IAQ7XR2MZ4WB5LNP3D"', 'token:AK' + 'IAQ7XR2MZ4WB5LNP3D');
  has('maps key AI' + 'zaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY', 'token:AI' + 'zaSyD-9tSrke72PouQMnMX-a7eZSW0jkFMBWY');
  has('"xo' + 'xb-2048-7731-Hq7vT2pLmX9kWd4R"', 'token:xo' + 'xb-2048-7731-Hq7vT2pLmX9kWd4R');
  has('sk' + '_live_51HqLyjWDarjtT1zdp7dc', 'token:sk' + '_live_51HqLyjWDarjtT1zdp7dc');
});
test('jwt (also with OCR noise)', () => {
  has('Bearer ey' + 'JhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.tX9pQ2vB7mK4rL8sN1cW', 'token:ey' + 'JhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9.tX9pQ2vB7mK4rL8sN1cW');
  has('eylhbGci0iJIUzI1INiJl9.eyJzdWIi0iIOMiJ9.tX9pQ2vB7mK4rL8sNlcW', 'token:eylhbGci0iJIUzI1INiJl9.eyJzdWIi0iIOMiJ9.tX9pQ2vB7mK4rL8sNlcW');
});
test('long hex / base64 secrets', () => { has('secret 9b1f8e2c7d4a6b3e0f5c8d2a1b7e4f60', 'token:9b1f8e2c7d4a6b3e0f5c8d2a1b7e4f60'); has('X7pQ2vB7mK4rL8sN1cWz9Yt3Fh6Jd0Ga5Ue', 'token:X7pQ2vB7mK4rL8sN1cWz9Yt3Fh6Jd0Ga5Ue'); });
test('secrets in links', () => {
  has('https://files.example.com/?k=9f3a7c2e81b44d0f&view=1', 'url-secret:9f3a7c2e81b44d0f');
  has('https://s3.amazonaws.com/b/f.pdf?X-Amz-Signature=abc123def456&x=1', 'url-secret:abc123def456');
  has('https://app.example.com/reset?token=QmFzZTY0LXNlY3JldA', 'url-secret:QmFzZTY0LXNlY3JldA');
  has('https://bob:hunter22@example.com/', 'url-secret:bob:hunter22');
  none('https://example.com/?view=1&lang=en&page=2');
});
test('password = value', () => { has('DB_PASSWORD = "Tr0ub4dor-77"', 'password:Tr0ub4dor-77'); has('senha: abc123xyz', 'password:abc123xyz'); none('Forgot your password?'); });

/* paths */
test('paths with a user name', () => {
  has('PS C:\\Users\\paand\\Downloads> ls', 'path:paand');
  has('/Users/pedro/Desktop/file.txt', 'path:pedro');
  has('LOG_DIR = "/home/ana/app/logs"', 'path:ana');
  none('C:\\Users\\Public\\Documents');
});

/* phones, money, ids, addresses */
test('phones', () => { has('Phone: +351 912 345 678', 'phone:+351 912 345 678'); has('ligue 912345678', 'phone:912345678'); has('Call us: 291 234 567', 'phone:291 234 567'); has('+1 (415) 555-0132', 'phone:+1 (415) 555-0132'); });
test('cards and IBANs', () => { has('Card: 4539 1488 0343 6467', 'card:4539 1488 0343 6467'); has('IBAN: PT50 0002 0123 1234 5678 9015 4', 'iban:PT50 0002 0123 1234 5678 9015 4'); none('Order 1234 5678 9012 3456'); });
test('NIF', () => { has('NIF: 123456789', 'nif:123456789'); none('NIF: 123456780'); });
test('postal code', () => { has('Rua das Flores 12, 9000-216 Funchal', 'postal:9000-216'); none('released 2026-03-14'); });

/* this computer, own words */
test('this computer', () => {
  has('LAPTOP-6RIHA6CR', 'machine:LAPTOP-6RIHA6CR');
  has('LAPTOP -6RIHAGCR', 'machine:LAPTOP -6RIHAGCR');       // OCR split and 6 read as G
  has("Connected to paand's PC", "machine:paand's PC");
  has('paand@LAPTOP-6RIHA6CR:~$', 'machine:paand');
  none('the panda ate', opts);
});
test('own words', () => { has('Name: Maria Silva', 'custom:Maria Silva'); has('MARIA  SILVA', 'custom:MARIA  SILVA'); has('Acme Lda, Funchal', 'custom:Acme Lda'); none('Mariana Silvares'); });
test('categories can be turned off', () => { none('mail me at a@b.com', { categories: { email: false } }); });

/* nothing in normal text */
test('normal text', () => {
  none('Thanks for your order! We will ship it soon.');
  none('# version 2.4.1, released 2026-03-14 at 12:30:45');
  none('# build 1.0.0.1234, port 8080, timeout 30000');
  none('Total: 1 234,56 EUR - order #55821');
  none('The quick brown fox jumps over the lazy dog 1234567');
  none('const veryLongVariableNameForTheThingWeNeed = useCallback()');
});

/* boxes */
test('boxes: a match inside a word covers its part of the word', () => {
  const line = { bbox: { x0: 0, y0: 0, x1: 240, y1: 20 }, words: [{ text: 'PS', bbox: { x0: 0, y0: 0, x1: 20, y1: 20 } }, { text: 'C:\\Users\\paand\\Downloads>', bbox: { x0: 30, y0: 0, x1: 240, y1: 20 } }] };
  const f = d.detectLines([line], opts);
  assert.strictEqual(f.length, 1);
  const b = f[0].box, cw = 210 / 25;
  assert.ok(b.x <= 30 + 9 * cw && b.x >= 30 + 7 * cw, 'starts near "paand": ' + b.x);
  assert.ok(b.x + b.w >= 30 + 14 * cw && b.x + b.w <= 30 + 16 * cw, 'ends near "paand": ' + (b.x + b.w));
});
test('boxes: a match over several words joins their boxes', () => {
  const words = ['Phone:', '+351', '912', '345', '678'].map((t, i) => ({ text: t, bbox: { x0: i * 60, y0: 10, x1: i * 60 + 50, y1: 26 } }));
  const f = d.detectLines([{ bbox: { x0: 0, y0: 10, x1: 290, y1: 26 }, words }], opts);
  assert.strictEqual(f[0].type, 'phone');
  assert.deepStrictEqual(f[0].box, { x: 60, y: 10, w: 230, h: 16 });
});
test('boxes: pieces of one line are joined', () => {
  const lines = [
    { bbox: { x0: 0, y0: 0, x1: 100, y1: 16 }, words: [{ text: 'PASSWORD', bbox: { x0: 0, y0: 0, x1: 80, y1: 16 } }, { text: '=', bbox: { x0: 90, y0: 0, x1: 100, y1: 16 } }] },
    { bbox: { x0: 120, y0: 1, x1: 220, y1: 16 }, words: [{ text: '"hunter22x"', bbox: { x0: 120, y0: 1, x1: 220, y1: 16 } }] },
  ];
  const f = d.detectLines(lines, opts);
  assert.strictEqual(f.length, 1); assert.strictEqual(f[0].text, 'hunter22x');
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
