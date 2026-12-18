'use strict';
// Finds personal and secret things in text. Pure JS, no Electron, so it runs in tests too.
//
//   findInText(text, opts)  -> [{ type, category, label, start, end, text }]
//   detectLines(lines, opts) -> [{ id, type, category, label, text, box }]
//
// `lines` comes from the OCR: [{ text, words: [{ text, bbox: { x0, y0, x1, y1 } }] }].

/* ---------- categories ---------- */
const CATEGORIES = [
  { id: 'email', label: 'Email addresses' },
  { id: 'network', label: 'IP and MAC addresses' },
  { id: 'secret', label: 'Keys, tokens and secret links' },
  { id: 'path', label: 'Paths with your user name' },
  { id: 'machine', label: 'This computer\'s names' },
  { id: 'phone', label: 'Phone numbers' },
  { id: 'money', label: 'Card numbers and IBANs' },
  { id: 'id', label: 'Tax numbers (NIF)' },
  { id: 'address', label: 'Postal codes' },
  { id: 'custom', label: 'Your own words' },
  { id: 'code', label: 'QR codes and barcodes' },
  { id: 'face', label: 'Faces' },
  { id: 'manual', label: 'Added by hand' },
];
const TYPE_CATEGORY = {
  email: 'email', ipv4: 'network', ipv6: 'network', mac: 'network',
  token: 'secret', 'url-secret': 'secret', password: 'secret',
  path: 'path', machine: 'machine', phone: 'phone', card: 'money', iban: 'money',
  nif: 'id', postal: 'address', custom: 'custom', qr: 'code', barcode: 'code', face: 'face', manual: 'manual',
};

/* ---------- checksums ---------- */
function luhn(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return digits.length > 0 && sum % 10 === 0;
}
const IBAN_LEN = { PT: 25, ES: 24, FR: 27, DE: 22, GB: 22, IT: 27, NL: 18, BE: 16, IE: 22, LU: 20, CH: 21, AT: 20, PL: 28, BR: 29, SE: 24, DK: 18, NO: 15, FI: 18 };
function ibanValid(raw) {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (IBAN_LEN[s.slice(0, 2)] && IBAN_LEN[s.slice(0, 2)] !== s.length) return false;
  const re = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const c of re) {
    const v = c >= 'A' ? String(c.charCodeAt(0) - 55) : c;
    for (const d of v) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}
function nifValid(raw) {
  const s = raw.replace(/\D/g, '');
  if (!/^[1235689]\d{8}$/.test(s) && !/^(45|70|71|72|74|75|77|79|90|91|98|99)\d{7}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += (s.charCodeAt(i) - 48) * (9 - i);
  let check = 11 - (sum % 11);
  if (check >= 10) check = 0;
  return check === s.charCodeAt(8) - 48;
}
function entropy(s) {
  const f = {};
  for (const c of s) f[c] = (f[c] || 0) + 1;
  let h = 0;
  for (const k in f) { const p = f[k] / s.length; h -= p * Math.log2(p); }
  return h;
}

/* ---------- OCR clean-up ---------- */
// Same length as the input, so positions still line up with the words.
// O→0 and l/I/|→1, but only right next to a digit ("192.168.l.2O" → "192.168.1.20").
function digitFold(t) {
  const a = t.split('');
  const isD = (c) => c >= '0' && c <= '9';
  const map = { O: '0', o: '0', D: '0', l: '1', I: '1', '|': '1' };
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < a.length; i++) {
      const near = (k, step) => isD(a[k] || '') || ((a[k] === '.' || a[k] === ':' || a[k] === '-') && isD(a[k + step] || ''));
      if (map[a[i]] && (near(i - 1, -1) || near(i + 1, 1))) {
        // Don't turn real words into numbers: only when the run around it is mostly digits.
        let d = 0, l = 0;
        for (let j = Math.max(0, i - 3); j <= Math.min(a.length - 1, i + 3); j++) { if (isD(a[j])) d++; else if (/[A-Za-z]/.test(a[j])) l++; }
        if (d >= 2 && d > l) a[i] = map[a[i]];
      }
    }
  }
  return a.join('');
}
// For comparing names: lower case, and letters OCR often swaps with digits made equal.
const FOLD = { o: '0', q: '0', i: '1', l: '1', '|': '1', '!': '1', z: '2', s: '5', g: '6', b: '8', '–': '-', '—': '-', '’': "'", '‘': "'" };
function nameFold(t) { let o = ''; for (const c of t.toLowerCase()) o += FOLD[c] || c; return o; }

function levenshtein(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/* ---------- rules ---------- */
const SECRET_PARAMS = 'k|key|apikey|api_key|api-key|access_key|accesskey|token|access_token|refresh_token|id_token|auth|authkey|auth_token|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token|password|passwd|pass|pwd|secret|client_secret|session|sessionid|session_id|sid|jsessionid|phpsessid|code|otp|invite|ticket|hash|share|s';
const RE = {
  email: /(?<![\w.+\/-])(?<!:\/\/[^\s@/]*)[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}(?![\w-])/g,
  url: /\b(?:https?|ftp|wss?):\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+/gi,
  ipv4: /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\/\d{1,2})?(?![\w]|\.\d)/g,
  ipv6: /(?<![\w:.])(?:[0-9A-Fa-f]{1,4}:){1,7}(?::|(?::[0-9A-Fa-f]{1,4}){1,7}|[0-9A-Fa-f]{1,4})(?:%[\w]+)?(?![\w:])/g,
  mac: /(?<![\w:-])(?:[0-9A-Fa-f]{2}([:-]))(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}(?![\w:-])|(?<![\w.])[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4}\.[0-9A-Fa-f]{4}(?![\w.])/g,
  path: /(?:(?<![A-Za-z])[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+|(?<![\w.])\/(?:Users|home)\/|\\\\[\w.-]+\\Users\\)([^\\/\s:*?"<>|]{1,64})/gi,
  phoneIntl: /(?<![\w+])(?:\+|00)[1-9]\d{0,2}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]?\d{2,4}){1,4}(?![\w])/g,
  phonePt: /(?<![\w.,/-])(?:9[1236]\d|2\d\d)(?:[ .]?\d{3}){2}(?![\w.,/-]|\s?\d)/g,
  card: /(?<![\w.-])\d{4}(?:[ -]?\d{2,4}){2,4}(?:[ -]?\d{1,3})?(?![\w.])/g,
  iban: /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g,
  nif: /(?<![\w.,/-])\d{3}[ .]?\d{3}[ .]?\d{3}(?![\w.,/-]|\s?\d)/g,
  postal: /(?<![\w.,/-])\d{4}-\d{3}(?![\w-]|\.\d)/g,
  password: /(?<![A-Za-z])(?:password|passwd|pwd|pass|passphrase|secret|token|api[_ -]?key|apikey|access[_ -]?key|client[_ -]?secret|session(?:[_ -]?id)?|cookie|auth|bearer|private[_ -]?key|credentials?|senha|palavra-passe)(?![A-Za-z])\s*[:=]\s*(["']?)([^\s"',;]{3,})\1/gi,
};
const TOKEN_RULES = [
  ['GitHub token', /(?<![\w])(?:gh[pousr][_ ]?[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g],
  ['OpenAI / Anthropic key', /(?<![\w-])sk-(?:proj-|ant-(?:api\d\d-)?|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ['AWS key', /(?<![A-Z0-9])(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}(?![A-Z0-9])/g],
  ['Google API key', /(?<![\w-])AIza[0-9A-Za-z_-]{35}/g],
  ['Slack token', /(?<![\w-])xox[abposr]-[A-Za-z0-9-]{10,}/g],
  ['Stripe key', /(?<![\w])(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  // OCR often reads the J of "eyJ" as l, I or 1.
  ['JWT', /(?<![\w-])ey[JIl1|][A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{8,})?/g],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['Secret (hex)', /(?<![A-Za-z0-9])[a-fA-F0-9]{32,}(?![A-Za-z0-9])/g],
  ['Secret', /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{32,}={0,2}(?![A-Za-z0-9+/_=-])/g],
];
const SKIP_PATH_USERS = /^(public|default|default user|all users|shared|guest|\$\{?user\}?|%username%|<user>|username|user|you|yourname|name|\*|\.\.\.)$/i;

function looksLikeSecret(s) {
  if (s.length < 32) return false;
  if ((s.match(/\//g) || []).length > 3) return false;   // a path, not a key
  if (/^[a-z_-]+$/i.test(s) && !/\d/.test(s)) return false; // long identifier
  const kinds = (/[a-z]/.test(s) ? 1 : 0) + (/[A-Z]/.test(s) ? 1 : 0) + (/\d/.test(s) ? 1 : 0);
  return kinds >= 3 && entropy(s) > 4.0;
}
function ipv4Label(ip) {
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)) return 'Local IP address';
  return 'Public IP address';
}
function ipv4Skip(ip) {
  const p = ip.split('/')[0].split('.').map(Number);
  return p[0] === 127 || p[0] === 0 || p[0] === 255 || p.every((x) => x === 0) || (p[0] >= 224);
}

function* matches(re, text) { re.lastIndex = 0; let m; while ((m = re.exec(text))) { if (m[0] === '') { re.lastIndex++; continue; } yield m; } }

/** Names of this computer and person to look for: [{ text, kind }] */
function needleList(opts) {
  const out = [];
  const m = opts.machine || {};
  const add = (t, kind) => { t = String(t || '').trim(); if (t.length >= 3 && !out.some((n) => n.text.toLowerCase() === t.toLowerCase())) out.push({ text: t, kind }); };
  if (m.host) add(m.host, 'Computer name');
  for (const n of m.names || []) add(n, 'Computer name');
  if (m.user && !SKIP_PATH_USERS.test(m.user)) add(m.user, 'Your user name');
  return out;
}

function findNeedle(text, needle, fuzzy) {
  const out = [];
  const ft = nameFold(text), fn = nameFold(needle).replace(/\s+/g, ' ');
  const wordc = /[a-z0-9]/;
  const free = (s, e) => !wordc.test(ft[s - 1] || ' ') && !wordc.test(ft[e] || ' ');
  // Spaces don't count: OCR often splits "LAPTOP-6RIHA6CR" into "LAPTOP -6RIHA6CR".
  let c = '';
  const at = [];
  for (let i = 0; i < ft.length; i++) if (!/\s/.test(ft[i])) { c += ft[i]; at.push(i); }
  const cn = fn.replace(/\s/g, '');
  if (!cn) return out;
  for (let i = c.indexOf(cn); i !== -1; i = c.indexOf(cn, i + 1)) {
    const s = at[i], e = at[i + cn.length - 1] + 1;
    if (free(s, e)) out.push([s, e]);
  }
  // A little OCR slack for long names (host names like LAPTOP-6RIHA6CR).
  if (fuzzy && !out.length && cn.length >= 7) {
    const max = cn.length >= 12 ? 2 : 1;
    for (let i = 0; i < c.length; i++) {
      if (i > 0 && wordc.test(c[i - 1]) && at[i - 1] === at[i] - 1) continue;   // start at a word start
      let best = null;
      for (let L = cn.length - max; L <= cn.length + max; L++) {
        if (i + L > c.length || L < 1) continue;
        const d = levenshtein(c.slice(i, i + L), cn, max);
        if (d <= max && (!best || d < best.d)) best = { d, L };
      }
      if (best) {
        const s = at[i], e = at[i + best.L - 1] + 1;
        if (free(s, e)) { out.push([s, e]); i += best.L - 1; }
      }
    }
  }
  return out;
}

/** Everything sensitive in one line of text. */
function findInText(text, opts = {}) {
  const on = (cat) => !opts.categories || opts.categories[cat] !== false;
  const found = [];
  const add = (type, start, end, label, prio = 5) => {
    if (end <= start) return;
    found.push({ type, category: TYPE_CATEGORY[type], label, start, end, text: text.slice(start, end), prio });
  };
  const num = digitFold(text);

  if (on('secret')) {
    for (const [label, re] of TOKEN_RULES) {
      for (const m of matches(re, text)) {
        // Trim slashes and dashes around it ("https://ghp_…" starts after the "//").
        const lead = /^[/_-]*/.exec(m[0])[0].length, v = m[0].slice(lead).replace(/[/_-]+$/, '');
        if ((label === 'Secret' && !looksLikeSecret(v)) || (label === 'Secret (hex)' && /^\d+$/.test(v))) continue;
        add('token', m.index + lead, m.index + lead + v.length, label, label.startsWith('Secret') ? 3 : 9);
      }
    }
    for (const m of matches(RE.url, text)) {
      const u = m[0].replace(/[).,;:!?\]]+$/, '');
      // user:password@host
      const cred = /^[a-z]+:\/\/([^/@\s:]+)(?::([^/@\s]+))?@/i.exec(u);
      if (cred) { const s = m.index + u.indexOf(cred[1]); add('url-secret', s, s + (cred[2] ? cred[1].length + 1 + cred[2].length : cred[1].length), 'Login in a link', 8); }
      const q = new RegExp(`([?&#;])(${SECRET_PARAMS})=([^&#\\s]+)`, 'gi');
      for (const p of matches(q, u)) {
        if (p[3].length < 3 || /^(true|false|1|0|yes|no|en|pt)$/i.test(p[3])) continue;
        const s = m.index + p.index + p[1].length + p[2].length + 1;
        add('url-secret', s, s + p[3].length, 'Secret in a link', 8);
      }
    }
    for (const m of matches(RE.password, text)) {
      const s = m.index + m[0].length - m[2].length - m[1].length;
      add('password', s, s + m[2].length, 'Password or secret', 8);
    }
  }
  if (on('email')) for (const m of matches(RE.email, text)) add('email', m.index, m.index + m[0].length, 'Email address', 7);
  if (on('path')) {
    for (const m of matches(RE.path, text)) {
      const name = m[1];
      if (SKIP_PATH_USERS.test(name)) continue;
      const s = m.index + m[0].length - name.length;
      add('path', s, s + name.length, 'User name in a path', 7);
    }
  }
  if (on('network')) {
    for (const m of matches(RE.mac, num)) add('mac', m.index, m.index + m[0].length, 'MAC address', 7);
    for (const m of matches(RE.ipv4, num)) if (!ipv4Skip(m[0])) add('ipv4', m.index, m.index + m[0].length, ipv4Label(m[0]), 7);
    for (const m of matches(RE.ipv6, text)) {
      const v = m[0];
      const groups = v.split(':').filter(Boolean);
      // Not times (12:30:45) or ratios: needs "::", a hex letter, or many groups.
      if (!(v.includes('::') && groups.length >= 2) && !(groups.length >= 5) && !(/[a-f]/i.test(v) && groups.length >= 3)) continue;
      if (/^::?1?$/.test(v) || /^fe80::?$/i.test(v)) continue;
      add('ipv6', m.index, m.index + v.length, /^f[cd]|^fe80/i.test(v) ? 'Local IPv6 address' : 'IPv6 address', 6);
    }
  }
  if (on('money')) {
    for (const m of matches(RE.card, num)) {
      const d = m[0].replace(/\D/g, '');
      if (d.length >= 13 && d.length <= 19 && luhn(d) && !/^(\d)\1+$/.test(d)) add('card', m.index, m.index + m[0].length, 'Card number', 8);
    }
    for (const m of matches(RE.iban, text)) {
      if (ibanValid(m[0])) add('iban', m.index, m.index + m[0].length, 'IBAN', 8);
    }
  }
  if (on('phone')) {
    for (const m of matches(RE.phoneIntl, num)) {
      const d = m[0].replace(/\D/g, '');
      if (d.length >= 9 && d.length <= 15) add('phone', m.index, m.index + m[0].length, 'Phone number', 6);
    }
    for (const m of matches(RE.phonePt, num)) add('phone', m.index, m.index + m[0].length, 'Phone number', 5);
  }
  if (on('id')) for (const m of matches(RE.nif, num)) if (nifValid(m[0])) add('nif', m.index, m.index + m[0].length, 'Tax number (NIF)', 4);
  if (on('address')) for (const m of matches(RE.postal, num)) add('postal', m.index, m.index + m[0].length, 'Postal code', 4);

  if (on('machine')) for (const n of needleList(opts)) for (const [s, e] of findNeedle(text, n.text, true)) add('machine', s, e, n.kind, 6);
  if (on('custom')) {
    for (const w of opts.custom || []) {
      const t = String(w || '').trim();
      if (t.length < 2) continue;
      for (const [s, e] of findNeedle(text, t, t.length >= 7)) add('custom', s, e, 'Your word: ' + t, 6);
    }
  }
  return dedupe(found).map((f) => ({ ...f, text: text.slice(f.start, f.end) }));
}

// Overlapping finds: keep the strongest; a weaker one fully inside a stronger one goes.
function dedupe(list) {
  list.sort((a, b) => b.prio - a.prio || (b.end - b.start) - (a.end - a.start));
  const out = [];
  for (const f of list) {
    const clash = out.find((o) => f.start < o.end && o.start < f.end);
    if (clash) {
      if (f.start >= clash.start && f.end <= clash.end) continue;
      // Partial overlap: grow the kept one rather than leave a piece showing.
      if (clash.prio >= f.prio) { clash.start = Math.min(clash.start, f.start); clash.end = Math.max(clash.end, f.end); continue; }
    }
    out.push(f);
  }
  for (const f of out) delete f.prio;
  return out.sort((a, b) => a.start - b.start);
}

/* ---------- OCR lines → boxes ---------- */
/** Builds the text of a line with each word's character range. */
function lineLayout(line) {
  let text = '';
  const spans = [];
  for (const w of line.words) {
    const t = String(w.text || '');
    if (!t) continue;
    if (text) text += ' ';
    spans.push({ start: text.length, end: text.length + t.length, w });
    text += t;
  }
  return { text, spans };
}

/** The box that covers characters [start, end) of the line. */
function boxFor(spans, start, end) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sp of spans) {
    if (sp.end <= start || sp.start >= end) continue;
    const b = sp.w.bbox, n = sp.end - sp.start, cw = (b.x1 - b.x0) / n;
    const a = Math.max(start, sp.start) - sp.start, z = Math.min(end, sp.end) - sp.start;
    // Characters aren't all the same width, so a part of a word gets a bit extra each side,
    // more the further it is from the word's ends (the guess drifts along long words).
    const slack = (k) => cw * Math.max(0.6, 0.08 * Math.min(k, n - k));
    const px0 = a === 0 ? b.x0 : Math.max(b.x0, b.x0 + cw * a - slack(a));
    const px1 = z === n ? b.x1 : Math.min(b.x1, b.x0 + cw * z + slack(z));
    x0 = Math.min(x0, px0); x1 = Math.max(x1, px1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
  }
  if (!isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** OCR (sparse mode) cuts a line at wide gaps ("KEY =    "value""): join pieces that sit side by side. */
function mergeLines(lines) {
  const ls = lines.filter((l) => l.words && l.words.length && l.bbox).map((l) => ({ ...l, words: [...l.words], bbox: { ...l.bbox } }));
  ls.sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const out = [];
  for (const l of ls) {
    const h = l.bbox.y1 - l.bbox.y0;
    const host = out.find((o) => {
      const oh = o.bbox.y1 - o.bbox.y0;
      const overlap = Math.min(o.bbox.y1, l.bbox.y1) - Math.max(o.bbox.y0, l.bbox.y0);
      const gap = l.bbox.x0 - o.bbox.x1;
      return overlap > 0.6 * Math.min(h, oh) && Math.max(h, oh) < 1.8 * Math.min(h, oh) && gap > -2 && gap < 2.5 * Math.max(h, oh);
    });
    if (host) {
      host.words.push(...l.words);
      host.bbox = { x0: Math.min(host.bbox.x0, l.bbox.x0), y0: Math.min(host.bbox.y0, l.bbox.y0), x1: Math.max(host.bbox.x1, l.bbox.x1), y1: Math.max(host.bbox.y1, l.bbox.y1) };
      host.text = host.words.map((w) => w.text).join(' ');
    } else out.push(l);
  }
  return out.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
}

function detectLines(lines, opts = {}) {
  const out = [];
  for (const line of mergeLines(lines)) {
    const { text, spans } = lineLayout(line);
    if (!text) continue;
    const lh = line.bbox ? line.bbox.y1 - line.bbox.y0 : 0;
    for (const f of findInText(text, opts)) {
      const box = boxFor(spans, f.start, f.end);
      if (!box) continue;
      // Words of one line can have different heights ("y" vs "x"): use the full line height.
      if (line.bbox && lh > box.h) { box.y = Math.min(box.y, line.bbox.y0); box.h = Math.max(box.y + box.h, line.bbox.y1) - box.y; }
      out.push({ type: f.type, category: f.category, label: f.label, text: f.text, box });
    }
  }
  return out;
}

module.exports = { CATEGORIES, TYPE_CATEGORY, findInText, detectLines, mergeLines, lineLayout, boxFor, luhn, ibanValid, nifValid, digitFold, nameFold, levenshtein, looksLikeSecret };
