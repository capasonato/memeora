'use strict';
// Memora — QR audio guestbook server. Zero runtime dependencies (Node 22+, node:sqlite).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const sqlite = require('node:sqlite');
// Node renamed this class DatabaseSync -> Database (DEP0210). Accept both names so the
// same code runs on Node 22 (only DatabaseSync) and Node 26 (Database, DatabaseSync deprecated).
const Database = sqlite.Database || sqlite.DatabaseSync;
const qrcode = require('./lib/qrcode.js');
const transcribe = require('./lib/transcribe.js');
const dialin = require('./lib/dialin.js');
const themes = require('./lib/themes.js');
const billing = require('./lib/billing.js');

const ROOT = __dirname;
// Configuration. Variables are MEMORA_*; the older EK_* names are still read so an
// existing deployment keeps working after the rename.
const env = (name, fallback) => {
  const v = process.env['MEMORA_' + name] !== undefined ? process.env['MEMORA_' + name] : process.env['EK_' + name];
  return v === undefined || v === '' ? fallback : v;
};
const DATA_DIR = env('DATA', path.join(ROOT, 'data'));
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const PHOTO_DIR = path.join(MEDIA_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const BASE_URL = String(env('BASE_URL', '')).replace(/\/$/, '');
const MAX_AUDIO = Number(env('MAX_AUDIO', 30 * 1024 * 1024));
const RETENTION_DAYS = Number(env('RETENTION_DAYS', 365));
// Human label for the same number, so every page says the same thing.
const RETENTION_LABEL = RETENTION_DAYS % 365 === 0
  ? (RETENTION_DAYS / 365) + (RETENTION_DAYS === 365 ? ' year' : ' years')
  : RETENTION_DAYS + ' days';

fs.mkdirSync(MEDIA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'memora.db'));
db.exec(`PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, pw TEXT NOT NULL, name TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, kind TEXT, welcome TEXT, theme TEXT NOT NULL DEFAULT 'classic', status TEXT NOT NULL DEFAULT 'open', closes_at TEXT, created_at TEXT NOT NULL, closed_at TEXT, max_seconds INTEGER NOT NULL DEFAULT 120);
CREATE TABLE IF NOT EXISTS questions (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL, position INTEGER NOT NULL, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS recordings (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, question_id INTEGER, mime TEXT NOT NULL, bytes INTEGER NOT NULL, duration_ms INTEGER, created_at TEXT NOT NULL, guest_name TEXT, ip_hash TEXT, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_rec_event ON recordings(event_id, deleted);
CREATE INDEX IF NOT EXISTS idx_q_event ON questions(event_id, position);
`);

// additive migrations for v1.1
function addColumn(table, column, decl) {
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`); } catch (e) { /* already there */ }
}
addColumn('recordings', 'client_key', 'TEXT');
addColumn('recordings', 'transcript', 'TEXT');
addColumn('recordings', 'transcript_status', "TEXT NOT NULL DEFAULT 'none'");
addColumn('recordings', 'sha256', 'TEXT');
addColumn('questions', 'category', 'TEXT');
addColumn('events', 'thanks_mime', 'TEXT');
addColumn('events', 'thanks_bytes', 'INTEGER');
addColumn('events', 'thanks_sha256', 'TEXT');
addColumn('events', 'thanks_at', 'TEXT');
addColumn('events', 'dialin_enabled', 'INTEGER NOT NULL DEFAULT 0');
addColumn('events', 'dialin_code', 'TEXT');
addColumn('recordings', 'source', "TEXT NOT NULL DEFAULT 'web'");
addColumn('recordings', 'dialin_sid', 'TEXT');
addColumn('events', 'plan', "TEXT NOT NULL DEFAULT 'everything'");
addColumn('events', 'plan_status', "TEXT NOT NULL DEFAULT 'paid'");
addColumn('events', 'price_cents', 'INTEGER');
addColumn('events', 'currency', 'TEXT');
addColumn('events', 'paid_at', 'TEXT');
addColumn('events', 'partner_id', 'TEXT');
addColumn('events', 'ref_code', 'TEXT');
addColumn('users', 'ref_code', 'TEXT');
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_rec_client_key ON recordings(event_id, client_key) WHERE client_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS support_reports (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, email TEXT, message TEXT NOT NULL, page TEXT, user_agent TEXT);
CREATE TABLE IF NOT EXISTS collections (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, token TEXT NOT NULL UNIQUE, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'share', created_at TEXT NOT NULL, expires_at TEXT);
CREATE TABLE IF NOT EXISTS collection_items (collection_id TEXT NOT NULL, recording_id TEXT NOT NULL, position INTEGER NOT NULL, PRIMARY KEY (collection_id, recording_id));
CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, recording_id TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT, created_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_photos_event ON photos(event_id, deleted);
CREATE INDEX IF NOT EXISTS idx_photos_rec ON photos(recording_id, deleted);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_dialin_code ON events(dialin_code) WHERE dialin_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_rec_dialin_sid ON recordings(dialin_sid) WHERE dialin_sid IS NOT NULL;
CREATE TABLE IF NOT EXISTS partners (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, code TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE, commission_bps INTEGER NOT NULL DEFAULT 2000, status TEXT NOT NULL DEFAULT 'active', note TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, event_id TEXT, partner_id TEXT, provider TEXT NOT NULL, provider_ref TEXT, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL, commission_cents INTEGER NOT NULL DEFAULT 0, commission_bps INTEGER, created_at TEXT NOT NULL, paid_at TEXT, note TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_ref ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pay_partner ON payments(partner_id, status);
CREATE INDEX IF NOT EXISTS idx_pay_event ON payments(event_id, status);`);

// ---------- theme catalogue (per event; independent of the platform brand) ----------
const THEMES = themes.list(); // id, name, occasion, swatch, art, display
const OCCASIONS = [
  { id: 'wedding', name: 'Wedding', defaultTheme: 'classic' },
  { id: 'birthday-adult', name: 'Adult birthday', defaultTheme: 'sunset' },
  { id: 'birthday-kids', name: 'Kids birthday', defaultTheme: 'candy' },
  { id: 'corporate', name: 'Company event', defaultTheme: 'corporate' },
  { id: 'other', name: 'Other celebration', defaultTheme: 'sage' },
];
const THEME_IDS = new Set(THEMES.map((t) => t.id));
const themeFor = (kind, wanted) => (THEME_IDS.has(wanted) ? wanted : (OCCASIONS.find((o) => o.id === kind) || OCCASIONS[0]).defaultTheme);

const nowIso = () => new Date().toISOString();
const rid = (n = 12) => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return s;
};
const hashPw = (pw) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt$${salt}$${h}`;
};
const checkPw = (pw, stored) => {
  try {
    const [alg, salt, h] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const calc = crypto.scryptSync(pw, salt, 64);
    const want = Buffer.from(h, 'hex');
    return calc.length === want.length && crypto.timingSafeEqual(calc, want);
  } catch { return false; }
};
const ipHash = (req) => crypto.createHash('sha256').update(String(req.socket.remoteAddress || '') + '|ek').digest('hex').slice(0, 24);

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function text(res, code, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req, limit = 256 * 1024) {
  const raw = await readBody(req, limit);
  if (!raw.length) return {};
  try { return JSON.parse(raw.toString('utf8')); } catch { throw new Error('bad_json'); }
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isHttps(req) {
  return (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
function setSessionCookie(req, res, token, maxAge = 30 * 24 * 3600) {
  const bits = [`ek_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (isHttps(req)) bits.push('Secure');
  res.setHeader('set-cookie', bits.join('; '));
}
function clearSessionCookie(req, res) {
  const bits = ['ek_session=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isHttps(req)) bits.push('Secure');
  res.setHeader('set-cookie', bits.join('; '));
}
function currentUser(req) {
  const token = cookies(req).ek_session;
  if (!token) return null;
  const row = db.prepare('SELECT s.token, s.expires_at, u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) { db.prepare('DELETE FROM sessions WHERE token = ?').run(token); return null; }
  return row;
}
const rate = new Map();
function limited(key, max, windowMs) {
  const t = Date.now();
  const cur = rate.get(key);
  if (!cur || t - cur.start > windowMs) { rate.set(key, { start: t, n: 1 }); return false; }
  cur.n += 1;
  if (rate.size > 5000) for (const [k, v] of rate) if (t - v.start > 600000) rate.delete(k);
  return cur.n > max;
}

// ---------- domain helpers ----------
function getEvent(id) {
  const ev = db.prepare('SELECT * FROM events WHERE id = ?').get(id);
  if (!ev) return null;
  if (ev.status === 'open' && ev.closes_at && new Date(ev.closes_at).getTime() <= Date.now()) {
    db.prepare("UPDATE events SET status='closed', closed_at=? WHERE id=? AND status='open'").run(nowIso(), id);
    ev.status = 'closed';
  }
  return ev;
}
const questionsFor = (id) => db.prepare('SELECT id, position, text FROM questions WHERE event_id = ? ORDER BY position').all(id);
const recordingCount = (id) => db.prepare('SELECT COUNT(*) AS c FROM recordings WHERE event_id = ? AND deleted = 0').get(id).c;
const baseUrl = (req) => BASE_URL || `${isHttps(req) ? 'https' : 'http'}://${req.headers.host || 'localhost:' + PORT}`;

function qrSvg(url, size = 320) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 4;
  const total = n + margin * 2;
  const scale = size / total;
  let rects = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) rects += `M${(c + margin) * scale} ${(r + margin) * scale}h${scale}v${scale}h-${scale}z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="QR code"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${rects}" fill="#101828"/></svg>`;
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function zipStore(entries) {
  const locals = []; const centrals = []; let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = e.data;
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + data.length;
  }
  const central = Buffer.concat(centrals);
  const local = Buffer.concat(locals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([local, central, end]);
}

const MIME_EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav' };
function extFor(mime) {
  const base = String(mime || '').split(';')[0].trim().toLowerCase();
  return MIME_EXT[base] || 'bin';
}
function sendAudio(req, res, filePath, mime, downloadName) {
  let st;
  try { st = fs.statSync(filePath); } catch { return json(res, 404, { error: 'missing' }); }
  const headers = { 'content-type': mime || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=0' };
  if (downloadName) headers['content-disposition'] = `attachment; filename="${downloadName}"`;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (isNaN(start) || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      end = Math.min(end, st.size - 1);
      headers['content-range'] = `bytes ${start}-${end}/${st.size}`;
      headers['content-length'] = end - start + 1;
      res.writeHead(206, headers);
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }
  }
  headers['content-length'] = st.size;
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const STATIC = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
function serveStatic(req, res, urlPath) {
  const rel = urlPath.replace(/^\/assets\//, '');
  const full = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!full.startsWith(PUBLIC_DIR)) return text(res, 403, 'forbidden');
  fs.readFile(full, (err, data) => {
    if (err) return text(res, 404, 'not found');
    res.writeHead(200, { 'content-type': STATIC[path.extname(full)] || 'application/octet-stream', 'cache-control': 'public, max-age=300' });
    res.end(data);
  });
}
function page(res, html, code = 200, extra = {}) {
  res.writeHead(code, Object.assign({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' }, extra));
  res.end(html);
}

// ---------- pages ----------
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHELL_HEAD = (title, extra = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<meta name="theme-color" content="#101828"/>
<title>${esc(title)}</title>
<script>try{var d=new URLSearchParams(location.search).get('design')||localStorage.getItem('ek-design');if(d)document.documentElement.setAttribute('data-design',d);}catch(e){}</script>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"/>
<link rel="stylesheet" href="/assets/app.css"/>
<link rel="stylesheet" href="/assets/themes.css"/>
${extra}
</head><body>`;

function landingPage() {
  return SHELL_HEAD('Memora — the audio guestbook for weddings, birthdays and company nights') + `
<header class="lp-nav">
  <a class="lp-brand" href="/">Memora</a>
  <nav class="lp-navlinks">
    <a href="#how">How it works</a>
    <a href="#occasions">Occasions</a>
    <a href="#pricing">Pricing</a>
    <a class="lp-navcta" href="/signup">Create an event</a>
  </nav>
</header>

<main class="lp">
  <section class="lp-hero">
    <div class="lp-hero-copy">
      <p class="lp-kicker">The audio guestbook</p>
      <h1>Their voices.<br/><em>Kept forever.</em></h1>
      <p class="lp-lede">Guests scan the code on the table and speak into their own phone. No app, no handset to rent, no shipping back. You keep every laugh, every shaky toast, every "I love you" — from the same evening.</p>
      <div class="lp-actions">
        <a class="lp-btn" href="/signup">Create your guestbook</a>
        <a class="lp-btn lp-btn--ghost" href="#how">See how it works</a>
      </div>
      <p class="lp-trust">Works in the browser on iPhone and Android · One payment per event · Recordings kept for ${RETENTION_LABEL} after closing</p>
    </div>
    <div class="lp-hero-art">
      <div class="lp-phone" id="lp-demo">
        <div class="lp-phone-top">
          <span class="lp-phone-kicker">Audio guestbook</span>
          <strong class="lp-phone-title">Anna &amp; Jonas</strong>
        </div>
        <div class="lp-wave" id="lp-wave">
          ${Array.from({ length: 14 }).map((_, i) => `<span style="animation-delay:${(i * 0.09).toFixed(2)}s"></span>`).join('')}
        </div>
        <button type="button" class="lp-phone-mic" id="lp-mic" aria-label="Try the recorder">
          <svg class="lp-phone-mic-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M12 3.2a3.1 3.1 0 0 1 3.1 3.1v5.4a3.1 3.1 0 0 1-6.2 0V6.3A3.1 3.1 0 0 1 12 3.2Z" fill="currentColor"/><path d="M5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.6v3.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
          <span id="lp-mic-label">Tap to record</span>
        </button>
        <p class="lp-phone-hint" id="lp-hint">Try it: your voice stays on this phone</p>
        <audio id="lp-audio" controls hidden></audio>
      </div>
      <span class="lp-blob lp-blob--1" data-parallax="0.12"></span>
      <span class="lp-blob lp-blob--2" data-parallax="-0.08"></span>
    </div>
  </section>

  <div class="lp-marquee" aria-hidden="true">
    <div class="lp-marquee-track">
      <span>weddings</span><span>·</span><span>birthdays</span><span>·</span><span>anniversaries</span><span>·</span><span>company nights</span><span>·</span><span>graduations</span><span>·</span><span>retirements</span><span>·</span>
      <span>weddings</span><span>·</span><span>birthdays</span><span>·</span><span>anniversaries</span><span>·</span><span>company nights</span><span>·</span><span>graduations</span><span>·</span><span>retirements</span><span>·</span>
    </div>
  </div>

  <section id="how" class="lp-section lp-reveal">
    <p class="lp-eyebrow">How it works</p>
    <h2 class="lp-h2">Three steps, one evening, a lifetime of voices.</h2>
    <div class="lp-steps">
      <article class="lp-step">
        <span class="lp-step-num">01</span>
        <h3>Create the event</h3>
        <p>Names, a welcome line, and a look that matches the day. Weddings, birthdays, company nights — the theme gallery has a style for each.</p>
      </article>
      <article class="lp-step">
        <span class="lp-step-num">02</span>
        <h3>Print the cards</h3>
        <p>One QR card per table. Guests point their camera, tap once, allow the microphone, and speak. No app, no account, no queue at a single handset.</p>
      </article>
      <article class="lp-step">
        <span class="lp-step-num">03</span>
        <h3>Keep them</h3>
        <p>Messages arrive while the party is still going. Listen the same night, download everything as a ZIP, and keep the files yourself.</p>
      </article>
    </div>
  </section>

  <section id="occasions" class="lp-section lp-section--occ lp-reveal">
    <p class="lp-eyebrow">For every kind of gathering</p>
    <h2 class="lp-h2">Same product. A different mood for each room.</h2>
    <div class="lp-occasions">
      <article class="lp-occ lp-occ--wedding">
        <h3>Weddings</h3>
        <p>Six looks, from ivory and gold to black tie. The vows people forget, the toast that went sideways, the aunt who cried.</p>
        <span class="lp-occ-tag">6 themes</span>
      </article>
      <article class="lp-occ lp-occ--birthday">
        <h3>Birthdays</h3>
        <p>Thirty, fifty, seven — adult parties and kids' parties get their own palettes, and grandparents can record from home the next day.</p>
        <span class="lp-occ-tag">2 + 2 themes</span>
      </article>
      <article class="lp-occ lp-occ--corporate">
        <h3>Company nights</h3>
        <p>Retirements, anniversaries, team evenings. Clean, professional looks, and a transcript of every message for the internal recap.</p>
        <span class="lp-occ-tag">2 themes</span>
      </article>
    </div>
  </section>

  <section class="lp-section lp-reveal">
    <p class="lp-eyebrow">Why hosts pick it</p>
    <h2 class="lp-h2">Built for the night it has to work.</h2>
    <div class="lp-features">
      <div class="lp-feature"><h3>No device to fail</h3><p>No battery, no handset, no return label. Everyone records at once, on the phone already in their hand.</p></div>
      <div class="lp-feature"><h3>Proof it worked</h3><p>Guests hear their message before sending. You see new messages arriving while the party is still running.</p></div>
      <div class="lp-feature"><h3>Offline safe</h3><p>Bad venue connection? The message waits on the guest's phone and uploads itself when the signal comes back.</p></div>
      <div class="lp-feature"><h3>Prompts, not blank pages</h3><p>A question guestbook gives shy guests something to answer — and you get the question next to every answer.</p></div>
      <div class="lp-feature"><h3>Private by design</h3><p>Guests cannot hear each other. Recordings stay for ${RETENTION_LABEL}, then are deleted, and you can download everything first.</p></div>
      <div class="lp-feature"><h3>Text, if you want it</h3><p>Switch on transcription and every message becomes searchable text next to the original audio.</p></div>
    </div>
  </section>

  <section id="pricing" class="lp-section lp-section--pricing lp-reveal">
    <p class="lp-eyebrow">Pricing</p>
    <h2 class="lp-h2">One payment per event. No subscription.</h2>
    <div class="lp-plans">
      <article class="lp-plan">
        <h3>Guestbook</h3>
        <p class="lp-price">€49</p>
        <ul><li>Unlimited voice messages</li><li>All 12 themes, switchable anytime</li><li>Offline recording</li><li>12 months keeping</li><li>Full ZIP download</li></ul>
        <a class="lp-btn lp-btn--small" href="/signup">Start</a>
      </article>
      <article class="lp-plan lp-plan--hero">
        <span class="lp-badge">Best value</span>
        <h3>Guestbook + questions</h3>
        <p class="lp-price">€69</p>
        <ul><li>Everything in Guestbook</li><li>Question guestbook with categories</li><li>Transcript of every message</li><li>Photos and selfies on messages</li><li>Printable host kit and DJ script</li></ul>
        <a class="lp-btn lp-btn--small" href="/signup">Start</a>
      </article>
      <article class="lp-plan">
        <h3>Everything</h3>
        <p class="lp-price">€99</p>
        <ul><li>Everything in Guestbook + Questions</li><li>Dial-in phone line</li><li>Voice thank-you</li><li>Highlight reel</li><li>Private family links</li></ul>
        <a class="lp-btn lp-btn--small" href="/signup">Start</a>
      </article>
    </div>
    <p class="lp-fine">Prices are the launch plan; checkout opens with the next release.</p>
  </section>

  <section class="lp-trustband">
    <div class="lp-trustband-inner">
      <div><strong>No app</strong><span>Guests record in the browser</span></div>
      <div><strong>No hardware</strong><span>Nothing to ship or return</span></div>
      <div><strong>GDPR first</strong><span>Consent, retention, German hosting</span></div>
    </div>
  </section>

  <section class="lp-section lp-faq lp-reveal">
    <p class="lp-eyebrow">Questions</p>
    <h2 class="lp-h2">The things everyone asks.</h2>
    <details><summary>Do guests need to install anything?</summary><p>No. They scan the QR code, the guestbook opens in their browser, they tap record and speak. iPhone and Android both work.</p></details>
    <details><summary>What if the venue has bad wifi?</summary><p>The message is stored on the guest's phone first. If the connection drops it uploads itself when the signal returns, even after a reload.</p></details>
    <details><summary>Who can hear the messages?</summary><p>Only you. Guests cannot listen to each other's messages, and nothing is used for anything else. Recordings are deleted ${RETENTION_LABEL} after the event closes.</p></details>
    <details><summary>Can we change the design after printing the QR codes?</summary><p>Yes. The theme belongs to the event, not the card, so you can switch looks at any time and the printed codes keep working.</p></details>
  </section>

  <section class="lp-final">
    <h2>Their voices are the one thing you cannot retake.</h2>
    <a class="lp-btn lp-btn--light" href="/signup">Create your guestbook</a>
  </section>

  <footer class="lp-footer">
    <span class="lp-brand">Memora</span>
    <nav><a href="/privacy">Privacy</a><a href="/help">Help</a><a href="/login">Sign in</a></nav>
  </footer>
</main>
<script>
(function () {
  'use strict';
  var items = document.querySelectorAll('.lp-reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  } else { items.forEach(function (el) { el.classList.add('is-in'); }); }

  var blobs = document.querySelectorAll('[data-parallax]');
  var onScroll = function () {
    var y = window.scrollY || 0;
    blobs.forEach(function (b) { b.style.transform = 'translate3d(0,' + (y * parseFloat(b.dataset.parallax)).toFixed(1) + 'px,0)'; });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  var mic = document.getElementById('lp-mic');
  var label = document.getElementById('lp-mic-label');
  var hint = document.getElementById('lp-hint');
  var wave = document.getElementById('lp-wave');
  var audio = document.getElementById('lp-audio');
  var bars = wave ? Array.prototype.slice.call(wave.children) : [];
  var state = { rec: null, stream: null, ctx: null, raf: null, timer: null, started: 0, phase: 'idle' };
  function idleWave() { bars.forEach(function (b, i) { b.style.transform = ''; b.style.animationDelay = (i * 0.09).toFixed(2) + 's'; }); if (wave) wave.classList.remove('is-live'); }
  function liveWave(analyser) {
    var data = new Uint8Array(analyser.frequencyBinCount);
    var loop = function () {
      analyser.getByteFrequencyData(data);
      bars.forEach(function (b, i) {
        var v = data[Math.floor(i * data.length / bars.length) + 1] || 0;
        b.style.transform = 'scaleY(' + (0.4 + (v / 255) * 2.8).toFixed(2) + ')';
      });
      state.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  function stopAll() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = null; }
    if (state.ctx) { try { state.ctx.close(); } catch (e) {} state.ctx = null; }
    if (state.stream) { state.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} }); state.stream = null; }
    idleWave();
  }
  function fmt(s) { var m = Math.floor(s / 60), x = Math.floor(s % 60); return m + ':' + (x < 10 ? '0' : '') + x; }
  if (mic) {
    mic.addEventListener('click', function () {
      if (state.phase === 'recording') {
        if (state.rec && state.rec.state !== 'inactive') state.rec.stop();
        state.phase = 'idle';
        stopAll();
        label.textContent = 'Tap to record';
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { hint.textContent = 'This browser cannot record here; on the guest page it works.'; return; }
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (stream) {
        state.stream = stream;
        state.phase = 'recording';
        state.started = Date.now();
        label.textContent = 'Stop';
        hint.textContent = 'Recording… 0:00';
        wave.classList.add('is-live');
        var Ctx = window.AudioContext || window.webkitAudioContext;
        state.ctx = new Ctx();
        var src = state.ctx.createMediaStreamSource(stream);
        var analyser = state.ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        liveWave(analyser);
        var chunks = [];
        var mime = '';
        if (window.MediaRecorder) {
          var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'];
          for (var i = 0; i < list.length; i++) { if (MediaRecorder.isTypeSupported(list[i])) { mime = list[i]; break; } }
          try {
            state.rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
            state.rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
            state.rec.onstop = function () {
              var blob = new Blob(chunks, { type: mime || 'audio/webm' });
              audio.src = URL.createObjectURL(blob);
              audio.hidden = false;
              audio.play().catch(function () {});
              hint.textContent = 'That is the flow your guests get. Nothing was uploaded.';
            };
            state.rec.start(500);
          } catch (e) {}
        }
        state.timer = setInterval(function () {
          var sec = (Date.now() - state.started) / 1000;
          hint.textContent = 'Recording… ' + fmt(sec);
          if (sec >= 20) mic.click();
        }, 200);
      }).catch(function () { hint.textContent = 'Microphone blocked — allow it, or try on your phone.'; });
    });
  }
})();
</script>
</body></html>`;
}

function authPage(mode) {
  const signup = mode === 'signup';
  return SHELL_HEAD(signup ? 'Create your account' : 'Sign in') + `
<main class="auth">
  <a class="mk-brand" href="/">Memora</a>
  <h1>${signup ? 'Create your account' : 'Sign in'}</h1>
  <p class="auth-sub">${signup ? 'One account holds all your events and guestbooks.' : 'Welcome back.'}</p>
  <form id="auth-form" novalidate>
    ${signup ? '<label>Name<input name="name" autocomplete="name" maxlength="80"/></label>' : ''}
    <label>Email<input name="email" type="email" autocomplete="email" required/></label>
    <label>Password<input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required/></label>
    <button type="submit" class="mk-btn mk-btn--wide">${signup ? 'Create account' : 'Sign in'}</button>
    <p id="auth-msg" class="auth-msg" role="status"></p>
  </form>
  <p class="auth-alt">${signup ? 'Already have an account? <a href="/login">Sign in</a>' : 'New here? <a href="/signup">Create an account</a>'}</p>
</main>
<script src="/assets/auth.js"></script></body></html>`;
}

function hostPage() {
  return SHELL_HEAD('Your guestbooks') + `
<div id="app" class="host"><p class="host-loading">Loading…</p></div>
<script src="/assets/host.js"></script></body></html>`;
}

function guestPage(ev, mode, station, themeOverride) {
  const theme = themeOverride && THEME_IDS.has(themeOverride) ? themeOverride : ev.theme;
  const paid = billing.allows(ev, 'voice');
  const photosOk = billing.allows(ev, 'photos');
  const data = { id: ev.id, title: ev.title, welcome: ev.welcome || '', theme, mode, maxSeconds: ev.max_seconds || 120, closed: ev.status !== 'open', unpaid: !paid, station: Boolean(station), thanksUrl: ev.thanks_mime ? `/api/guest/${ev.id}/thanks/audio` : null };
  return SHELL_HEAD(`${ev.title} — audio guestbook`, '') + `
<div class="guest theme-${esc(theme || 'classic')}" id="guest">
  <div class="g-art" aria-hidden="true"></div>
  ${(themes.byId.get(theme) && themes.byId.get(theme).decor) ? `<div class="g-decor" aria-hidden="true">${themes.byId.get(theme).decor}</div>` : ''}
  <div class="g-wrap">
    <header class="g-head">
      <p class="g-kicker">Audio guestbook</p>
      <h1 class="g-title">${esc(ev.title)}</h1>
      ${ev.welcome ? `<p class="g-welcome">${esc(ev.welcome)}</p>` : ''}
    </header>
    <section class="g-question" id="g-question" hidden>
      <p class="g-q-label">Your question</p>
      <p class="g-q-text" id="g-q-text"></p>
      <button type="button" class="g-q-again" id="g-q-again">Try another question</button>
    </section>
    <section class="g-stage" id="g-stage">
      <button type="button" class="g-mic" id="g-mic" aria-label="Start recording"><svg class="g-mic-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none"><path d="M12 3.2a3.1 3.1 0 0 1 3.1 3.1v5.4a3.1 3.1 0 0 1-6.2 0V6.3A3.1 3.1 0 0 1 12 3.2Z" fill="currentColor"/><path d="M5.6 11.2a6.4 6.4 0 0 0 12.8 0M12 17.6v3.2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg><span class="g-mic-label">Tap to record</span></button>
      <p class="g-hint" id="g-hint">Speak naturally. Up to <span id="g-max">2:00</span>.</p>
      <div class="g-meter" id="g-meter" hidden><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
      <p class="g-timer" id="g-timer" hidden>0:00</p>
      <button type="button" class="g-stop" id="g-stop" hidden>Stop recording</button>
      <div class="g-review" id="g-review" hidden>
        <audio id="g-audio" controls playsinline></audio>
        <div class="g-review-actions">
          <button type="button" class="g-primary" id="g-send">Send message</button>
          <button type="button" class="g-secondary" id="g-redo">Record again</button>
        </div>
        ${photosOk ? `<div class="g-photos" id="g-photos">
          <p class="g-photos-label" id="g-photos-label">Add a photo or a selfie (optional)</p>
          <div class="g-photo-btns">
            <button type="button" class="g-secondary" id="g-photo-add">Add a photo</button>
            <button type="button" class="g-secondary" id="g-selfie-add">Take a selfie</button>
          </div>
          <input type="file" id="g-photo-input" accept="image/*" multiple hidden>
          <input type="file" id="g-selfie-input" accept="image/*" capture="user" hidden>
          <div class="g-photo-strip" id="g-photo-strip"></div>
        </div>` : ''}
        <div class="g-progress" id="g-progress" hidden><div class="g-bar"><span id="g-bar-fill"></span></div><p id="g-progress-text">Sending…</p></div>
      </div>
      <div class="g-done" id="g-done" hidden>
        <p class="g-done-title" id="g-done-title">Thank you — your message is saved.</p>
        <p class="g-done-sub" id="g-done-sub"></p>
        <div class="g-thanks" id="g-thanks" hidden>
          <p class="g-thanks-label" id="g-thanks-label">A word from the hosts</p>
          <audio id="g-thanks-audio" controls playsinline preload="none"></audio>
        </div>
        <button type="button" class="g-secondary" id="g-again">Leave another message</button>
      </div>
      <div class="g-error" id="g-error" hidden></div>
    </section>
    <footer class="g-foot">
      <p id="g-privacy">Your message goes only to the hosts. Guests cannot listen to each other.</p>
      <p class="g-brand">Memora</p>
    </footer>
  </div>
</div>
<script>window.__EK__ = ${JSON.stringify(data).replace(/</g, '\\u003c')};</script>
<script src="/assets/guest.js"></script></body></html>`;
}

function privacyPage() {
  return SHELL_HEAD('Privacy') + `
<main class="doc">
<h1>Privacy</h1>
<p>Memora collects the minimum needed to run an audio guestbook.</p>
<h2>What is stored</h2>
<ul>
<li><strong>Hosts:</strong> name, email address and a password hash.</li>
<li><strong>Events:</strong> the event title, welcome message, theme and closing time.</li>
<li><strong>Guest recordings:</strong> the audio file, its length, the time it was sent, an optional first name the guest types, and a salted hash of the connection address used only to stop abuse.</li>
</ul>
<h2>Who can hear a recording</h2>
<p>Only the host who owns the event. Guests cannot listen to other guests' messages, and recordings are never used for anything else.</p>
<h2>How long recordings are kept</h2>
<p>Recordings are deleted automatically ${RETENTION_LABEL} after the event closes, or earlier when the host deletes them or deletes the event.</p>
<h2>Your rights</h2>
<p>Write to the host of the event, or to the operator of this installation, to have a recording or an account deleted.</p>
<p class="doc-note">No analytics, no advertising trackers, no third-party scripts run on this site.</p>
</main></body></html>`;
}

// ---------- API: auth ----------
async function apiSignup(req, res) {
  if (limited('signup:' + ipHash(req), 10, 3600000)) return json(res, 429, { error: 'rate' });
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  const pw = String(b.password || '');
  const name = String(b.name || '').trim().slice(0, 80);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'email' });
  if (pw.length < 8) return json(res, 400, { error: 'password' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return json(res, 409, { error: 'exists' });
  const id = 'u' + rid(14);
  const ref = refFromRequest(req);
  db.prepare('INSERT INTO users (id, email, pw, name, created_at, ref_code) VALUES (?,?,?,?,?,?)').run(id, email, hashPw(pw), name || null, nowIso(), ref);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)').run(token, id, new Date(Date.now() + 30 * 864e5).toISOString(), nowIso());
  setSessionCookie(req, res, token);
  return json(res, 200, { ok: true });
}

async function apiLogin(req, res) {
  if (limited('login:' + ipHash(req), 20, 900000)) return json(res, 429, { error: 'rate' });
  const b = await readJson(req);
  const email = String(b.email || '').trim().toLowerCase();
  const pw = String(b.password || '');
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !checkPw(pw, u.pw)) return json(res, 401, { error: 'credentials' });
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?,?,?,?)').run(token, u.id, new Date(Date.now() + 30 * 864e5).toISOString(), nowIso());
  setSessionCookie(req, res, token);
  return json(res, 200, { ok: true });
}

// ---------- API: events ----------
function ownedEvent(user, id) {
  const ev = getEvent(id);
  if (!ev || ev.user_id !== user.id) return null;
  return ev;
}
function eventSummary(ev, req) {
  const base = baseUrl(req);
  return {
    id: ev.id, title: ev.title, kind: ev.kind, welcome: ev.welcome, theme: ev.theme,
    themeName: (THEMES.find((t) => t.id === ev.theme) || THEMES[0]).name, status: ev.status,
    closesAt: ev.closes_at, createdAt: ev.created_at, maxSeconds: ev.max_seconds,
    recordings: recordingCount(ev.id),
    plan: ev.plan, planStatus: ev.plan_status, priceCents: ev.price_cents, currency: ev.currency || billing.config().currency,
    paidAt: ev.paid_at, locked: billing.lockedFeatures(ev),
    dialin: dialinStatus(ev, req),
    guestUrl: `${base}/g/${ev.id}`, questionUrl: `${base}/q/${ev.id}`,
  };
}

async function apiCreateEvent(req, res, user) {
  const b = await readJson(req);
  const title = String(b.title || '').trim().slice(0, 120);
  if (!title) return json(res, 400, { error: 'title' });
  const id = rid(10);
  const kind = String(b.kind || 'wedding').slice(0, 40);
  const theme = themeFor(kind, b.theme);
  const closesAt = b.closesAt ? new Date(b.closesAt).toISOString() : null;
  const maxSeconds = Math.min(300, Math.max(15, Number(b.maxSeconds) || 120));
  const pl = planForNewEvent(req, b.plan);
  db.prepare('INSERT INTO events (id, user_id, title, kind, welcome, theme, status, closes_at, created_at, max_seconds, plan, plan_status, price_cents, currency, partner_id, ref_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, user.id, title, kind, String(b.welcome || '').slice(0, 400), theme, 'open', closesAt, nowIso(), maxSeconds,
      pl.plan, pl.planStatus, pl.priceCents, pl.currency, pl.partnerId, pl.refCode);
  const qs = Array.isArray(b.questions) ? b.questions : [];
  qs.slice(0, 40).forEach((q, i) => {
    const rawText = String(q || '').trim().slice(0, 240);
    if (!rawText) return;
    const m = /^\[([^\]]{1,40})\]\s*(.+)$/.exec(rawText) || /^([A-Za-zÄÖÜäöüß /&-]{2,40}):\s+(.+)$/.exec(rawText);
    const text = m ? m[2].trim() : rawText;
    const category = m ? m[1].trim() : null;
    db.prepare('INSERT INTO questions (event_id, position, text, category) VALUES (?,?,?,?)').run(id, i, text, category);
  });
  return json(res, 200, { event: eventSummary(getEvent(id), req) });
}

async function apiUpdateEvent(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  const b = await readJson(req);
  const fields = []; const values = [];
  if (b.title != null) { const t = String(b.title).trim().slice(0, 120); if (!t) return json(res, 400, { error: 'title' }); fields.push('title = ?'); values.push(t); }
  if (b.welcome != null) { fields.push('welcome = ?'); values.push(String(b.welcome).slice(0, 400)); }
  if (b.kind != null) { fields.push('kind = ?'); values.push(String(b.kind).slice(0, 40)); }
  if (b.theme != null && THEME_IDS.has(b.theme)) { fields.push('theme = ?'); values.push(b.theme); }
  if (b.closesAt !== undefined) { fields.push('closes_at = ?'); values.push(b.closesAt ? new Date(b.closesAt).toISOString() : null); }
  if (b.maxSeconds != null) { fields.push('max_seconds = ?'); values.push(Math.min(300, Math.max(15, Number(b.maxSeconds) || 120))); }
  if (b.status === 'closed' || b.status === 'open') {
    fields.push('status = ?'); values.push(b.status);
    fields.push('closed_at = ?'); values.push(b.status === 'closed' ? nowIso() : null);
  }
  if (fields.length) {
    values.push(id);
    db.prepare(`UPDATE events SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  }
  return json(res, 200, { event: eventSummary(getEvent(id), req) });
}

function apiGetEvent(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  const recs = db.prepare(`SELECT r.id, r.question_id, r.mime, r.bytes, r.duration_ms, r.created_at, r.guest_name,
      r.transcript, r.transcript_status, r.source, q.text AS question, q.category AS category
    FROM recordings r LEFT JOIN questions q ON q.id = r.question_id
    WHERE r.event_id = ? AND r.deleted = 0 ORDER BY r.created_at DESC`).all(id);
  const closedAt = ev.closed_at ? new Date(ev.closed_at).getTime() : null;
  const deleteAt = closedAt ? new Date(closedAt + RETENTION_DAYS * 864e5).toISOString() : null;
  const daysLeft = deleteAt ? Math.max(0, Math.ceil((new Date(deleteAt).getTime() - Date.now()) / 864e5)) : null;
  return json(res, 200, {
    billing: billingPublic(req),
    event: Object.assign(eventSummary(ev, req), { deleteAt, daysLeft, retentionDays: RETENTION_DAYS, retentionLabel: RETENTION_LABEL, transcription: transcribe.configured(), transcriptionProvider: transcribe.provider(), thanks: { has: Boolean(ev.thanks_mime), bytes: ev.thanks_bytes || 0, at: ev.thanks_at || null, url: ev.thanks_mime ? '/api/events/' + id + '/thanks/audio' : null } }),
    collections: db.prepare('SELECT * FROM collections WHERE event_id = ? ORDER BY created_at DESC').all(id).map((c) => collectionPayload(c, req)),
    photos: photosForEvent(id).map((ph) => ({ id: ph.id, recordingId: ph.recording_id, bytes: ph.bytes, createdAt: ph.created_at, url: '/api/photos/' + ph.id })),
    questions: questionsFor(id),
    recordings: recs.map((r) => ({
      id: r.id, bytes: r.bytes, durationMs: r.duration_ms, createdAt: r.created_at,
      guestName: r.guest_name, question: r.question, category: r.category, source: r.source || 'web',
      transcript: r.transcript, transcriptStatus: r.transcript_status,
      audioUrl: `/api/recordings/${r.id}/audio`, downloadUrl: `/api/recordings/${r.id}/download`,
    })),
  });
}

async function apiDeleteEvent(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  const recs = db.prepare('SELECT id, mime FROM recordings WHERE event_id = ?').all(id);
  for (const r of recs) { try { fs.unlinkSync(path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime))); } catch {} }
  db.prepare('DELETE FROM recordings WHERE event_id = ?').run(id);
  db.prepare('DELETE FROM questions WHERE event_id = ?').run(id);
  db.prepare('DELETE FROM events WHERE id = ?').run(id);
  return json(res, 200, { ok: true });
}

async function apiSetQuestions(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'questions', res)) return;
  const b = await readJson(req);
  const raw = Array.isArray(b.questions) ? b.questions : [];
  const list = raw.map((q) => {
    if (q && typeof q === 'object') return { text: String(q.text || '').trim().slice(0, 240), category: String(q.category || '').trim().slice(0, 40) || null };
    const text = String(q || '').trim().slice(0, 240);
    // "Category: question" is accepted in the plain-text editor
    const m = /^\[([^\]]{1,40})\]\s*(.+)$/.exec(text) || /^([A-Za-zÄÖÜäöüß /&-]{2,40}):\s+(.+)$/.exec(text);
    return m ? { text: m[2].trim().slice(0, 240), category: m[1].trim().slice(0, 40) } : { text, category: null };
  }).filter((q) => q.text).slice(0, 40);
  db.prepare('DELETE FROM questions WHERE event_id = ?').run(id);
  list.forEach((q, i) => db.prepare('INSERT INTO questions (event_id, position, text, category) VALUES (?,?,?,?)').run(id, i, q.text, q.category));
  return json(res, 200, { questions: questionsFor(id) });
}

function deletePhotosOfRecording(recId) {
  photosForRecording(recId).forEach((ph) => {
    db.prepare('UPDATE photos SET deleted = 1 WHERE id = ?').run(ph.id);
    try { fs.unlinkSync(photoPath(ph)); } catch {}
  });
}

function apiDeleteRecording(req, res, user, id) {
  const r = db.prepare('SELECT r.*, e.user_id FROM recordings r JOIN events e ON e.id = r.event_id WHERE r.id = ?').get(id);
  if (!r || r.user_id !== user.id) return json(res, 404, { error: 'not_found' });
  db.prepare('UPDATE recordings SET deleted = 1 WHERE id = ?').run(id);
  try { fs.unlinkSync(path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime))); } catch {}
  deletePhotosOfRecording(id);
  return json(res, 200, { ok: true });
}

function apiArchive(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  const recs = db.prepare(`SELECT r.*, q.text AS question FROM recordings r LEFT JOIN questions q ON q.id = r.question_id
    WHERE r.event_id = ? AND r.deleted = 0 ORDER BY r.created_at`).all(id);
  const entries = [];
  recs.forEach((r, i) => {
    const file = path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime));
    let data;
    try { data = fs.readFileSync(file); } catch { return; }
    const stamp = r.created_at.replace(/[:.]/g, '-');
    const name = `echokeepsake-${ev.id}/message-${String(i + 1).padStart(3, '0')}-${stamp}${r.source === 'dialin' ? '-phone' : ''}.${extFor(r.mime)}`;
    entries.push({ name, data });
  });
  const photoRows = photosForEvent(id);
  photoRows.forEach((ph, i) => {
    let data;
    try { data = fs.readFileSync(photoPath(ph)); } catch { return; }
    entries.push({ name: `echokeepsake-${ev.id}/photos/photo-${String(i + 1).padStart(3, '0')}.${PHOTO_MIME[ph.mime] || 'bin'}`, data });
  });
  const readme = ['Memora audio guestbook', `Event: ${ev.title}`, `Messages: ${entries.length}`, '', 'Each file is one guest message, in the order it was sent.', 'Questions and guest names are listed in index.txt.'].join('\n');
  entries.push({ name: `echokeepsake-${ev.id}/readme.txt`, data: Buffer.from(readme, 'utf8') });
  const index = recs.map((r, i) => {
    const ph = photosForRecording(r.id).length;
    return `${i + 1}. ${r.created_at}${r.guest_name ? ' — ' + r.guest_name : ''}${r.question ? ' — Q: ' + r.question : ''}${r.source === 'dialin' ? ' — by phone' : ''}${ph ? ` — ${ph} photo${ph > 1 ? 's' : ''}` : ''}`;
  }).join('\n');
  entries.push({ name: `echokeepsake-${ev.id}/index.txt`, data: Buffer.from(index || 'No messages yet.', 'utf8') });
  const zip = zipStore(entries);
  const safeTitle = ev.title.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'event';
  res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${safeTitle}-guestbook.zip"`, 'content-length': zip.length, 'cache-control': 'no-store' });
  res.end(zip);
}

// ---------- API: guest ----------
function guestBootstrap(req, res, id, mode, url) {
  const ev = getEvent(id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  let qs = mode === 'q' ? questionsFor(id) : [];
  const wantCategory = url.searchParams.get('cat');
  if (wantCategory) {
    const filtered = qs.filter((q) => (q.category || 'Questions') === wantCategory);
    if (filtered.length) qs = filtered;
  }
  let question = null;
  if (qs.length) {
    const want = Number(url.searchParams.get('q'));
    const pick = Number.isInteger(want) && want >= 0 && want < qs.length ? qs[want] : qs[Math.floor(Math.random() * qs.length)];
    question = { position: pick.position, text: pick.text };
  }
  const categories = [];
  for (const q of qs) {
    const c = q.category || 'Questions';
    if (!categories.includes(c)) categories.push(c);
  }
  return json(res, 200, {
    event: { id: ev.id, title: ev.title, welcome: ev.welcome, theme: ev.theme, maxSeconds: ev.max_seconds,
      features: { photos: billing.allows(ev, 'photos'), questions: billing.allows(ev, 'questions'), thanks: Boolean(ev.thanks_mime) } },
    closed: ev.status !== 'open', unpaid: !billing.allows(ev, 'voice'), mode, question, questionCount: qs.length,
    categories: mode === 'q' && categories.length > 1 ? categories : [],
  });
}

async function apiGuestRecord(req, res, id) {
  const ev = getEvent(id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!billing.allows(ev, 'voice')) return json(res, 402, { error: 'unpaid', message: 'This guestbook opens once the hosts have completed their booking.' });
  if (ev.status !== 'open') return json(res, 403, { error: 'closed' });
  if (limited('rec:' + ipHash(req) + ':' + id, 40, 3600000)) return json(res, 429, { error: 'rate' });
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!/^audio\/[a-z0-9.+-]+$/.test(ctype)) return json(res, 415, { error: 'content_type' });
  const url = new URL(req.url, 'http://x');
  const mode = url.searchParams.get('mode') === 'q' ? 'q' : 'guest';
  let questionId = null;
  if (mode === 'q') {
    const pos = Number(url.searchParams.get('q'));
    const q = Number.isInteger(pos) ? db.prepare('SELECT id FROM questions WHERE event_id = ? AND position = ?').get(id, pos) : null;
    if (!q) return json(res, 400, { error: 'question' });
    questionId = q.id;
  }
  let body;
  try { body = await readBody(req, MAX_AUDIO); } catch (e) { return json(res, 413, { error: 'too_large' }); }
  if (!body.length) return json(res, 400, { error: 'empty' });
  const durationMs = Math.max(0, Math.min(600000, Number(req.headers['x-duration-ms']) || 0));
  // Integrity: the phone sends a SHA-256 of the bytes it recorded. If it does not match what
  // arrived, the upload is rejected instead of storing a truncated recording. Older browsers
  // that cannot compute it simply omit the header and are accepted as before.
  const claimedSha = String(req.headers['x-content-sha256'] || '').toLowerCase().trim() || null;
  if (claimedSha && !/^[a-f0-9]{64}$/.test(claimedSha)) return json(res, 400, { error: 'bad_hash' });
  const actualSha = crypto.createHash('sha256').update(body).digest('hex');
  if (claimedSha && claimedSha !== actualSha) return json(res, 400, { error: 'hash_mismatch' });
  const guestName = req.headers['x-guest-name'] ? decodeURIComponent(String(req.headers['x-guest-name'])).trim().slice(0, 60) || null : null;
  const clientKey = req.headers['x-client-key'] ? String(req.headers['x-client-key']).slice(0, 64) : null;
  if (clientKey) {
    const existing = db.prepare('SELECT id FROM recordings WHERE event_id = ? AND client_key = ?').get(id, clientKey);
    if (existing) return json(res, 200, { ok: true, id: existing.id, duplicate: true });
  }
  const ridNew = 'r' + rid(14);
  const ext = extFor(ctype);
  fs.writeFileSync(path.join(MEDIA_DIR, ridNew + '.' + ext), body);
  db.prepare('INSERT INTO recordings (id, event_id, question_id, mime, bytes, duration_ms, created_at, guest_name, ip_hash, client_key, sha256) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(ridNew, id, questionId, ctype, body.length, durationMs, nowIso(), guestName, ipHash(req), clientKey, actualSha);
  return json(res, 200, { ok: true, id: ridNew, sha256: actualSha });
}

function guestRecordingStatus(req, res, eventId, recId) {
  const r = db.prepare('SELECT id, bytes, mime, duration_ms, created_at, sha256 FROM recordings WHERE id = ? AND event_id = ? AND deleted = 0').get(recId, eventId);
  if (!r) return json(res, 404, { error: 'not_found' });
  const file = path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime));
  let onDisk = 0;
  let diskSha = null;
  try {
    const buf = fs.readFileSync(file);
    onDisk = buf.length;
    if (r.sha256) diskSha = crypto.createHash('sha256').update(buf).digest('hex');
  } catch {}
  const sizeOk = onDisk === r.bytes && onDisk > 0;
  const hashOk = !r.sha256 || diskSha === r.sha256;
  return json(res, 200, { ok: sizeOk && hashOk, id: r.id, bytes: r.bytes, stored: onDisk, sha256: r.sha256, durationMs: r.duration_ms, createdAt: r.created_at });
}


// ---------- photos attached to a message ----------
// Photos are host-only, exactly like the voice messages: no public gallery, no sharing surface.
// The phone shrinks and re-encodes them before upload, so a 12 MB camera photo arrives at ~200 KB.
const PHOTO_MAX = 8 * 1024 * 1024;
const PHOTOS_PER_MESSAGE = 4;
const PHOTO_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

function photoPath(ph) { return path.join(PHOTO_DIR, ph.id + '.' + (PHOTO_MIME[ph.mime] || 'bin')); }
function photosForRecording(recId) {
  return db.prepare('SELECT id, recording_id, mime, bytes, created_at FROM photos WHERE recording_id = ? AND deleted = 0 ORDER BY created_at').all(recId);
}
function photosForEvent(eventId) {
  return db.prepare('SELECT id, recording_id, mime, bytes, created_at FROM photos WHERE event_id = ? AND deleted = 0 ORDER BY created_at DESC').all(eventId);
}

async function apiGuestPhoto(req, res, eventId, recId) {
  const ev = getEvent(eventId);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'photos', res)) return;
  if (ev.status !== 'open') return json(res, 403, { error: 'closed' });
  if (limited('photo:' + ipHash(req) + ':' + eventId, 60, 3600000)) return json(res, 429, { error: 'rate' });
  const rec = db.prepare('SELECT id FROM recordings WHERE id = ? AND event_id = ? AND deleted = 0').get(recId, eventId);
  if (!rec) return json(res, 404, { error: 'not_found' });
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!PHOTO_MIME[ctype]) return json(res, 415, { error: 'content_type' });
  const count = db.prepare('SELECT COUNT(*) AS c FROM photos WHERE recording_id = ? AND deleted = 0').get(recId).c;
  if (count >= PHOTOS_PER_MESSAGE) return json(res, 400, { error: 'too_many_photos' });
  let body;
  try { body = await readBody(req, PHOTO_MAX); } catch { return json(res, 413, { error: 'too_large' }); }
  if (!body.length) return json(res, 400, { error: 'empty' });
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const claimed = String(req.headers['x-content-sha256'] || '').toLowerCase().trim() || null;
  if (claimed && !/^[a-f0-9]{64}$/.test(claimed)) return json(res, 400, { error: 'bad_hash' });
  if (claimed && claimed !== sha) return json(res, 400, { error: 'hash_mismatch' });
  const pid = 'p' + rid(14);
  fs.writeFileSync(path.join(PHOTO_DIR, pid + '.' + PHOTO_MIME[ctype]), body);
  db.prepare('INSERT INTO photos (id, event_id, recording_id, mime, bytes, sha256, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(pid, eventId, recId, ctype, body.length, sha, nowIso());
  return json(res, 200, { ok: true, id: pid, bytes: body.length, sha256: sha });
}

function apiPhoto(req, res, user, photoId) {
  const ph = db.prepare('SELECT p.*, e.user_id FROM photos p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND p.deleted = 0').get(photoId);
  if (!ph || ph.user_id !== user.id) return json(res, 404, { error: 'not_found' });
  return sendAudio(req, res, photoPath(ph), ph.mime, null);
}

function apiDeletePhoto(req, res, user, photoId) {
  const ph = db.prepare('SELECT p.*, e.user_id FROM photos p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND p.deleted = 0').get(photoId);
  if (!ph || ph.user_id !== user.id) return json(res, 404, { error: 'not_found' });
  db.prepare('UPDATE photos SET deleted = 1 WHERE id = ?').run(photoId);
  try { fs.unlinkSync(photoPath(ph)); } catch {}
  return json(res, 200, { ok: true });
}

function guestAudioPath(r) { return path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime)); }

// ---------- collections: highlight reels and private share links ----------
// One primitive serves both. A collection is an ordered set of recordings from one event with
// its own token; a "reel" is one the host plays straight through, a "share" is one they send
// to a family or a group of guests. Nothing else about them differs, so there is one code path.
function collectionByToken(token) {
  const c = db.prepare('SELECT * FROM collections WHERE token = ?').get(String(token || ''));
  if (!c) return null;
  if (c.expires_at && new Date(c.expires_at).getTime() < Date.now()) return null;
  return c;
}
function collectionItems(cid) {
  return db.prepare(`SELECT ci.recording_id AS id, ci.position, r.mime, r.duration_ms, r.guest_name, r.created_at
    FROM collection_items ci JOIN recordings r ON r.id = ci.recording_id
    WHERE ci.collection_id = ? AND r.deleted = 0 ORDER BY ci.position`).all(cid);
}
function collectionPayload(c, req) {
  return {
    id: c.id, title: c.title, kind: c.kind, token: c.token, createdAt: c.created_at, expiresAt: c.expires_at,
    url: `${baseUrl(req)}/c/${c.token}`,
    count: collectionItems(c.id).length,
  };
}
function ownedCollection(user, cid) {
  return db.prepare('SELECT c.* FROM collections c JOIN events e ON e.id = c.event_id WHERE c.id = ? AND e.user_id = ?').get(cid, user.id);
}
function apiCollections(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  const rows = db.prepare('SELECT * FROM collections WHERE event_id = ? ORDER BY created_at DESC').all(id);
  return json(res, 200, { collections: rows.map((c) => collectionPayload(c, req)) });
}
async function apiCreateCollection(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'collections', res)) return;
  const b = await readJson(req, 64 * 1024);
  const title = String(b.title || '').trim().slice(0, 80) || 'Shared messages';
  const kind = b.kind === 'reel' ? 'reel' : 'share';
  const ids = Array.isArray(b.recordingIds) ? b.recordingIds.filter((x) => typeof x === 'string').slice(0, 500) : [];
  if (!ids.length) return json(res, 400, { error: 'no_recordings' });
  const owned = ids.filter((rid_) => db.prepare('SELECT 1 FROM recordings WHERE id = ? AND event_id = ? AND deleted = 0').get(rid_, id));
  if (!owned.length) return json(res, 400, { error: 'no_recordings' });
  const cid = 'col' + rid(12);
  const token = rid(18);
  const expires = b.expiresAt ? new Date(b.expiresAt).toISOString() : null;
  db.prepare('INSERT INTO collections (id, event_id, token, title, kind, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(cid, id, token, title, kind, nowIso(), expires);
  const ins = db.prepare('INSERT INTO collection_items (collection_id, recording_id, position) VALUES (?,?,?)');
  owned.forEach((rid_, i) => ins.run(cid, rid_, i));
  const c = db.prepare('SELECT * FROM collections WHERE id = ?').get(cid);
  return json(res, 200, { ok: true, collection: collectionPayload(c, req) });
}
function apiDeleteCollection(req, res, user, cid) {
  const c = ownedCollection(user, cid);
  if (!c) return json(res, 404, { error: 'not_found' });
  db.prepare('DELETE FROM collection_items WHERE collection_id = ?').run(cid);
  db.prepare('DELETE FROM collections WHERE id = ?').run(cid);
  try { fs.unlinkSync(path.join(MEDIA_DIR, 'reel-' + cid + '.mp3')); } catch {}
  return json(res, 200, { ok: true });
}

// A reel as one file: concatenate with ffmpeg when it is installed. Mixed browser formats
// (webm/opus, mp4/aac, wav) cannot be joined without re-encoding, which is what this does.
function reelFile(c) {
  return path.join(MEDIA_DIR, 'reel-' + c.id + '.mp3');
}
function buildReel(c) {
  const items = collectionItems(c.id);
  if (!items.length) throw new Error('empty');
  const out = reelFile(c);
  const srcs = items.map((it) => path.join(MEDIA_DIR, it.id + '.' + extFor(it.mime)));
  if (fs.existsSync(out)) {
    const outTime = fs.statSync(out).mtimeMs;
    const newest = Math.max(...srcs.map((f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));
    if (outTime > newest) return out;
  }
  const args = [];
  srcs.forEach((f) => { args.push('-i', f); });
  args.push('-filter_complex', srcs.map((_, i) => '[' + i + ':a]').join('') + 'concat=n=' + srcs.length + ':v=0:a=1[out]',
    '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '96k', '-y', out);
  const run = spawnSync('ffmpeg', args, { timeout: 180000 });
  if (run.error || run.status !== 0) {
    const why = run.error ? run.error.code : 'exit ' + run.status;
    const e = new Error('ffmpeg_unavailable');
    e.detail = String(why) + ' ' + String(run.stderr || '').slice(-200);
    throw e;
  }
  return out;
}

function collectionPage(token, req) {
  const c = collectionByToken(token);
  if (!c) return null;
  const ev = getEvent(c.event_id);
  const items = collectionItems(c.id);
  const theme = ev && THEME_IDS.has(ev.theme) ? ev.theme : 'classic';
  const rows = items.map((it, i) => `
    <div class="c-item">
      <p class="c-who">${esc(it.guest_name || 'Guest')}${it.duration_ms ? ' · ' + Math.round(it.duration_ms / 1000) + 's' : ''}</p>
      <audio controls preload="none" src="/api/c/${esc(token)}/${esc(it.id)}/audio"${c.kind === 'reel' ? ' data-reel="' + i + '"' : ''}></audio>
    </div>`).join('');
  return SHELL_HEAD(`${esc(c.title)} — Memora`) + `
<div class="guest theme-${esc(theme)}"><div class="g-wrap">
  <header class="g-head">
    <p class="g-kicker">${c.kind === 'reel' ? 'Highlight reel' : 'Shared messages'}</p>
    <h1 class="g-title">${esc(c.title)}</h1>
    ${ev ? `<p class="g-welcome">${esc(ev.title)}</p>` : ''}
  </header>
  <section class="g-stage c-list">${rows || '<p class="c-empty">No messages in this link yet.</p>'}</section>
  <div class="c-actions">
    <a class="g-secondary" href="/api/c/${esc(token)}/archive.zip">Download all (ZIP)</a>
    ${c.kind === 'reel' ? `<a class="g-secondary" href="/api/c/${esc(token)}/reel.mp3">Download as one file</a>` : ''}
  </div>
  <footer class="g-foot"><p>Shared by the hosts through Memora.</p><p class="g-brand">Memora</p></footer>
</div></div>
${c.kind === 'reel' ? `<script>
(function(){var a=[].slice.call(document.querySelectorAll('audio[data-reel]'));a.forEach(function(el,i){el.addEventListener('ended',function(){if(a[i+1]){a[i+1].play();}});});})();
</script>` : ''}
</body></html>`;
}

function thanksPath(ev) { return path.join(MEDIA_DIR, 'thanks-' + ev.id + '.' + extFor(ev.thanks_mime)); }

// Host records (or replaces) the short thank-you that guests hear after sending a message.
async function apiEventThanks(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'thanks', res)) return;
  const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!/^audio\/[a-z0-9.+-]+$/.test(ctype)) return json(res, 415, { error: 'content_type' });
  let body;
  try { body = await readBody(req, 2 * 1024 * 1024); } catch { return json(res, 413, { error: 'too_large' }); }
  if (!body.length) return json(res, 400, { error: 'empty' });
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const claimed = String(req.headers['x-content-sha256'] || '').toLowerCase().trim() || null;
  if (claimed && claimed !== sha) return json(res, 400, { error: 'hash_mismatch' });
  if (ev.thanks_mime) { try { fs.unlinkSync(thanksPath(ev)); } catch {} }
  fs.writeFileSync(path.join(MEDIA_DIR, 'thanks-' + id + '.' + extFor(ctype)), body);
  db.prepare('UPDATE events SET thanks_mime = ?, thanks_bytes = ?, thanks_sha256 = ?, thanks_at = ? WHERE id = ?')
    .run(ctype, body.length, sha, nowIso(), id);
  return json(res, 200, { ok: true, bytes: body.length, sha256: sha, url: '/api/events/' + id + '/thanks/audio' });
}

function apiDeleteThanks(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (ev.thanks_mime) { try { fs.unlinkSync(thanksPath(ev)); } catch {} }
  db.prepare('UPDATE events SET thanks_mime = NULL, thanks_bytes = NULL, thanks_sha256 = NULL, thanks_at = NULL WHERE id = ?').run(id);
  return json(res, 200, { ok: true });
}

function printSheet(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'hostkit', res)) return;
  const base = baseUrl(req);
  const qs = questionsFor(id);
  const guestLink = `${base}/g/${ev.id}`;
  const qLink = `${base}/q/${ev.id}`;
  const di = dialinStatus(ev, req);
  const phoneLine = di.enabled && di.code && di.number
    ? `<p class="kit-small">No smartphone? Call <strong>${esc(di.number)}</strong> and enter code <strong>${esc(di.code)}</strong>.</p>`
    : '';
  const card = (title, sub, link, size) => `
    <section class="kit-card">
      <p class="kit-kicker">Audio guestbook</p>
      <img src="/qr/${ev.id}.svg?mode=${size === 'q' ? 'q' : 'guest'}&size=520" alt="QR code" width="200" height="200"/>
      <p class="kit-title">${esc(title)}</p>
      <p class="kit-line">${esc(sub)}</p>
      <p class="kit-url">${esc(link)}</p>
    </section>`;
  return page(res, SHELL_HEAD('Host kit — ' + ev.title, '<style>@media print{.no-print{display:none}body{background:#fff}}</style>') + `
<main class="kit">
  <p class="no-print kit-back"><a href="/app#/event/${ev.id}">← Back to the event</a> · Print this page. Three pages: the table sign, the table cards, and the guest instructions with the DJ script.</p>

  <section class="kit-sheet kit-sheet--sign">
    <p class="kit-kicker">Audio guestbook</p>
    <h1 class="kit-sign-title">${esc(ev.title)}</h1>
    <img class="kit-sign-qr" src="/qr/${ev.id}.svg?mode=guest&size=760" alt="QR code for the audio guestbook" width="380" height="380"/>
    <p class="kit-sign-line">Scan and leave us a voice message.<br/>No app. It takes a minute.</p>
    <p class="kit-url">${esc(guestLink)}</p>
  </section>

  <section class="kit-sheet kit-sheet--cards">
    <div class="kit-grid">
      ${card(ev.title, 'Scan and leave a voice message.', guestLink, 'guest')}
      ${card(ev.title, 'Scan and leave a voice message.', guestLink, 'guest')}
      ${card(ev.title, 'Scan and leave a voice message.', guestLink, 'guest')}
      ${card(ev.title, 'Scan and leave a voice message.', guestLink, 'guest')}
    </div>
  </section>

  <section class="kit-sheet kit-sheet--info">
    <h2 class="kit-h2">For your guests</h2>
    <ol class="kit-steps">
      <li>Open the camera, point it at the QR code, tap the link.</li>
      <li>Tap the round button, allow the microphone once, and speak. Twenty to sixty seconds is perfect.</li>
      <li>Listen to your message, then tap send. If you do not like it, record again.</li>
      <li>It works on your own phone over mobile data. Find a quieter corner if the music is loud.</li>
    </ol>
    ${qs.length ? `<p class="kit-small">There is a second code for questions: ${esc(qLink)}</p>` : ''}
    ${phoneLine}

    <h2 class="kit-h2">For the DJ or band</h2>
    <blockquote class="kit-script">
      "One more thing before the next song: ${esc(ev.title)} have an audio guestbook tonight. Scan the QR code on your table, speak your message into your own phone, and they will keep your voice forever. It takes a minute. The cards are on every table."
    </blockquote>
    <p class="kit-small">Worth saying twice: once after the speeches, and again later in the evening when people are relaxed.</p>

    <h2 class="kit-h2">Placement</h2>
    <ul class="kit-list">
      <li>One card per table beats one big sign at the entrance. Guests record from where they are sitting.</li>
      <li>Put a card near the bar or the coffee station too; that is where people wait and talk.</li>
      <li>Keep it away from the speakers. A quiet corner gives much better recordings than the dance floor.</li>
      <li>Mention it in the welcome speech. The first five messages teach everyone else how easy it is.</li>
    </ul>

    <h2 class="kit-h2">After the wedding</h2>
    <ul class="kit-list">
      <li>The guestbook stays open until the closing time you set, so relatives can record from home the next day.</li>
      <li>Send the link in your thank-you message; the people who forgot at the party often record then.</li>
      <li>Download the whole guestbook as a ZIP once everything is in, and keep that copy yourself.</li>
    </ul>
  </section>
</main></body></html>`);
}

async function apiTranscribe(req, res, user, id) {
  const r = db.prepare('SELECT r.*, e.user_id FROM recordings r JOIN events e ON e.id = r.event_id WHERE r.id = ? AND r.deleted = 0').get(id);
  if (!r || r.user_id !== user.id) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(getEvent(r.event_id), 'transcripts', res)) return;
  if (!transcribe.configured()) {
    return json(res, 409, {
      error: 'no_provider',
      message: 'Transcription needs a provider: set MEMORA_TRANSCRIBE_URL. MEMORA_TRANSCRIBE_PROVIDER=api talks to an OpenAI-compatible /v1/audio/transcriptions endpoint, MEMORA_TRANSCRIBE_PROVIDER=whispercpp talks to a local whisper.cpp server.',
      provider: transcribe.provider(),
    });
  }
  let buf;
  try { buf = fs.readFileSync(path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime))); } catch { return json(res, 404, { error: 'missing_audio' }); }
  db.prepare("UPDATE recordings SET transcript_status = 'running' WHERE id = ?").run(r.id);
  try {
    const out = await transcribe.transcribe({ buf, mime: r.mime, filename: r.id + '.' + extFor(r.mime) });
    const transcript = out.text;
    db.prepare("UPDATE recordings SET transcript = ?, transcript_status = 'done' WHERE id = ?").run(transcript, r.id);
    return json(res, 200, { ok: true, transcript, provider: out.provider });
  } catch (e) {
    db.prepare("UPDATE recordings SET transcript_status = 'failed' WHERE id = ?").run(r.id);
    return json(res, 502, { error: 'transcribe_failed', message: String(e.message || e).slice(0, 200) });
  }
}

async function apiSupport(req, res) {
  const b = await readJson(req, 32 * 1024);
  const message = String(b.message || '').trim().slice(0, 2000);
  if (message.length < 5) return json(res, 400, { error: 'message' });
  const id = 's' + rid(10);
  db.prepare('INSERT INTO support_reports (id, created_at, email, message, page, user_agent) VALUES (?,?,?,?,?,?)')
    .run(id, nowIso(), String(b.email || '').trim().slice(0, 120) || null, message, String(b.page || '').slice(0, 200), String(req.headers['user-agent'] || '').slice(0, 300));
  return json(res, 200, { ok: true, reference: id });
}

function helpPage() {
  return SHELL_HEAD('Help and troubleshooting') + `
<main class="doc">
<h1>Help</h1>
<p>Most problems are the microphone permission. Find your browser below.</p>
<h2>iPhone, Safari</h2>
<ul>
<li>If nothing happens when you tap record: tap the "aA" button in the address bar, then Website Settings, and set Microphone to Allow.</li>
<li>If the recording is silent: check that no Bluetooth headset is connected elsewhere.</li>
<li>If sending fails: the message stays on the phone and is sent again when the connection returns. Keep the page open.</li>
</ul>
<h2>Android, Chrome</h2>
<ul>
<li>Tap the lock icon next to the address, then Permissions, then Microphone, then Allow.</li>
<li>If the page reloads mid-recording, the message is stored on the phone and uploaded when you come back.</li>
</ul>
<h2>For hosts</h2>
<ul>
<li>No messages arriving: open the guest link on your own phone and leave a test message. If it arrives, the guestbook works. If not, check the closing time and that the event is still open.</li>
<li>Sound too quiet: ask guests to hold the phone like a call, a hand's width from the mouth, away from the speakers.</li>
<li>Download everything: "Download all messages" gives a ZIP with the audio and an index of date, name and question.</li>
</ul>
<h2>Still stuck</h2>
<form id="support-form" class="support-form">
  <label>Your email (optional)<input name="email" type="email" maxlength="120"/></label>
  <label>What happened?<textarea name="message" rows="4" maxlength="2000" required></textarea></label>
  <button type="submit" class="mk-btn">Send</button>
  <p id="support-msg" class="auth-msg" role="status"></p>
</form>
</main>
<script>
document.getElementById('support-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var f = e.target, msg = document.getElementById('support-msg');
  fetch('/api/support', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: f.email.value, message: f.message.value, page: location.href }) })
    .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
    .then(function (res) {
      if (res.ok) { msg.style.color = '#067647'; msg.textContent = 'Sent. Reference ' + res.b.reference + '.'; f.reset(); }
      else { msg.textContent = 'Could not send. Please email the address on your invoice.'; }
    })
    .catch(function () { msg.textContent = 'No connection. Try again later.'; });
});
</script></body></html>`;
}


// ---------- dial-in phone line ----------
// The line is Twilio Programmable Voice pointed at three webhooks. Everything it produces is
// an ordinary recording row with source = 'dialin', so the dashboard, the transcripts, the
// reels, the family links, the ZIP and the retention all work on it unchanged.
const DIALIN_TRIES = new Map(); // CallSid -> wrong-code attempts

function newDialinCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!db.prepare('SELECT 1 FROM events WHERE dialin_code = ?').get(code)) return code;
  }
  throw new Error('code_space');
}

function dialinStatus(ev, req) {
  const cfg = dialin.config();
  const base = req ? baseUrl(req) : (BASE_URL || '');
  return {
    enabled: Boolean(ev && ev.dialin_enabled),
    code: (ev && ev.dialin_code) || null,
    number: cfg.number || null,
    configured: cfg.configured,
    language: cfg.lang,
    webhookUrl: cfg.configured && base ? `${base}/api/voice/in` : null,
  };
}

function twiml(res, code, body) {
  res.writeHead(code, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`);
}

async function voiceParams(req) {
  const raw = await readBody(req, 128 * 1024);
  const out = {};
  for (const [k, v] of new URLSearchParams(raw.toString('utf8'))) out[k] = v;
  return out;
}

// The action URLs Twilio is told to call, carrying the URL secret when one is configured.
function voiceUrl(req, p, extra) {
  const cfg = dialin.config();
  const u = new URL(baseUrl(req) + p);
  if (cfg.urlSecret) u.searchParams.set('k', cfg.urlSecret);
  Object.entries(extra || {}).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}

function voiceSigned(req, params, search) {
  const cfg = dialin.config();
  if (cfg.insecure) return true;
  if (cfg.token) {
    const sig = String(req.headers['x-twilio-signature'] || '');
    if (!sig) return false;
    const urls = [baseUrl(req) + req.url, `https://${req.headers.host}${req.url}`, `http://${req.headers.host}${req.url}`];
    return urls.some((u) => dialin.verifySignature(cfg.token, u, params, sig));
  }
  if (cfg.urlSecret) {
    const got = String((search && search.get('k')) || '');
    const a = Buffer.from(got);
    const b = Buffer.from(cfg.urlSecret);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false; // no token, no secret: refuse rather than trust the open internet
}

async function voiceIncoming(req, res, url) {
  const params = await voiceParams(req);
  const cfg = dialin.config();
  const L = dialin.lines(cfg.lang);
  if (!voiceSigned(req, params, url.searchParams)) return twiml(res, 403, '<Hangup/>');
  return twiml(res, 200,
    `<Gather input="dtmf" numDigits="6" finishOnKey="#" timeout="10" action="${dialin.escapeXml(voiceUrl(req, '/api/voice/code'))}" method="POST">${dialin.say(L.enterCode, cfg.lang)}</Gather>` +
    dialin.say(L.noDigits, cfg.lang) + '<Hangup/>');
}

async function voiceCode(req, res, url) {
  const params = await voiceParams(req);
  const cfg = dialin.config();
  const L = dialin.lines(cfg.lang);
  if (!voiceSigned(req, params, url.searchParams)) return twiml(res, 403, '<Hangup/>');
  const digits = String(params.Digits || '').replace(/\D/g, '');
  const callSid = String(params.CallSid || 'anon');
  const tries = (DIALIN_TRIES.get(callSid) || 0) + 1;
  DIALIN_TRIES.set(callSid, tries);
  const ev = digits.length === 6
    ? db.prepare('SELECT * FROM events WHERE dialin_code = ? AND dialin_enabled = 1').get(digits)
    : null;
  if (!ev) {
    if (tries >= 3) {
      DIALIN_TRIES.delete(callSid);
      return twiml(res, 200, dialin.say(L.wrong, cfg.lang) + dialin.say(L.hangup, cfg.lang) + '<Hangup/>');
    }
    return twiml(res, 200,
      `<Gather input="dtmf" numDigits="6" finishOnKey="#" timeout="10" action="${dialin.escapeXml(voiceUrl(req, '/api/voice/code'))}" method="POST">${dialin.say(L.wrong, cfg.lang)}</Gather>` +
      dialin.say(L.hangup, cfg.lang) + '<Hangup/>');
  }
  DIALIN_TRIES.delete(callSid);
  if (ev.status !== 'open') return twiml(res, 200, dialin.say(L.closed, cfg.lang) + '<Hangup/>');
  const sec = Math.max(15, Math.min(120, Number(ev.max_seconds) || 120));
  const welcome = (ev.welcome || '').trim() || L.welcome;
  return twiml(res, 200,
    dialin.say(welcome, cfg.lang) +
    dialin.say(L.record.replace('{sec}', String(sec)), cfg.lang) +
    `<Record action="${dialin.escapeXml(voiceUrl(req, '/api/voice/rec', { e: ev.id }))}" method="POST" maxLength="${sec}" timeout="6" playBeep="true" trim="trim-silence"` +
    ` recordingStatusCallback="${dialin.escapeXml(voiceUrl(req, '/api/voice/recstatus', { e: ev.id }))}" recordingStatusCallbackMethod="POST"/>` +
    dialin.say(L.empty, cfg.lang) + '<Hangup/>');
}

async function voiceRecorded(req, res, url) {
  const params = await voiceParams(req);
  const cfg = dialin.config();
  const L = dialin.lines(cfg.lang);
  if (!voiceSigned(req, params, url.searchParams)) return twiml(res, 403, '<Hangup/>');
  const ev = getEvent(String(url.searchParams.get('e') || ''));
  if (!ev || !params.RecordingUrl) return twiml(res, 200, dialin.say(L.empty, cfg.lang) + '<Hangup/>');
  // The host's own thank-you plays here when there is one, same audio the browser guests hear.
  const thanks = ev.thanks_mime ? `<Play>${dialin.escapeXml(baseUrl(req) + '/api/guest/' + ev.id + '/thanks/audio')}</Play>` : '';
  twiml(res, 200, thanks + dialin.say(L.saved, cfg.lang) + '<Hangup/>');
  setImmediate(() => {
    storeDialinRecording(ev, params).catch((e) => console.error('dialin recording failed:', e.message));
  });
}

async function storeDialinRecording(ev, params) {
  const recUrl = String(params.RecordingUrl || '');
  const sid = String(params.RecordingSid || '') || null;
  if (!recUrl) return;
  if (sid && db.prepare('SELECT id FROM recordings WHERE dialin_sid = ?').get(sid)) return; // Twilio retries callbacks
  const cfg = dialin.config();
  const { buf, mime } = await dialin.fetchRecording(recUrl, cfg);
  if (!buf.length) throw new Error('empty_recording');
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const id = 'r' + rid(14);
  fs.writeFileSync(path.join(MEDIA_DIR, id + '.' + extFor(mime)), buf);
  const durationMs = Math.max(0, Math.round((Number(params.RecordingDuration) || 0) * 1000));
  // The caller's number is never stored in the clear; the hash exists only to spot abuse.
  const fromHash = params.From ? crypto.createHash('sha256').update(String(params.From) + '|memora').digest('hex').slice(0, 24) : null;
  db.prepare('INSERT INTO recordings (id, event_id, question_id, mime, bytes, duration_ms, created_at, guest_name, ip_hash, client_key, sha256, source, dialin_sid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, ev.id, null, mime, buf.length, durationMs, nowIso(), null, fromHash, null, sha, 'dialin', sid);
}

async function apiEventDialin(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (!requireFeature(ev, 'dialin', res)) return;
  const b = await readJson(req);
  let code = ev.dialin_code || null;
  if (b.regenerate || (b.enabled === true && !code)) code = newDialinCode();
  const enabled = b.enabled === undefined ? (ev.dialin_enabled ? 1 : 0) : (b.enabled ? 1 : 0);
  db.prepare('UPDATE events SET dialin_enabled = ?, dialin_code = ? WHERE id = ?').run(enabled, code, id);
  const status = dialinStatus(getEvent(id), req);
  return json(res, 200, { dialin: status, warning: status.configured ? null : 'no_credentials' });
}

setInterval(() => DIALIN_TRIES.clear(), 3600 * 1000).unref();


// ---------- billing, partners, commission ----------
// One rule holds the whole money side together: a feature is open only when the event's plan
// is paid and the plan contains that feature. The dashboard mirrors it, the server enforces it.
const ADMIN_EMAIL = String(env('ADMIN_EMAIL', '')).trim().toLowerCase();
const isAdmin = (user) => Boolean(ADMIN_EMAIL && user && String(user.email || '').toLowerCase() === ADMIN_EMAIL);

function partnerByCode(code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return null;
  return db.prepare("SELECT * FROM partners WHERE lower(code) = ? AND status = 'active'").get(c) || null;
}
function partnerByToken(token) {
  return db.prepare("SELECT * FROM partners WHERE token = ?").get(String(token || '')) || null;
}
function refFromRequest(req) {
  const q = null;
  const c = cookies(req).memora_ref;
  return c ? String(c).slice(0, 40) : null;
}
function setRefCookie(req, res, code) {
  const parts = [`memora_ref=${encodeURIComponent(code)}`, 'Path=/', 'Max-Age=' + 180 * 24 * 3600, 'SameSite=Lax'];
  if (isHttps(req)) parts.push('Secure');
  res.setHeader('set-cookie', parts.join('; '));
}

function requireFeature(ev, feature, res) {
  if (billing.allows(ev, feature)) return true;
  const need = billing.FEATURES[feature];
  const p = billing.plan(need);
  json(res, 402, {
    error: 'upgrade',
    feature,
    plan: need,
    planName: p ? p.name : need,
    price: p ? p.priceCents : null,
    message: p ? `${p.name} (${billing.money(p.priceCents)}) unlocks this.` : 'This needs a higher plan.',
  });
  return false;
}

function planForNewEvent(req, wanted) {
  const cfg = billing.config();
  const chosen = billing.PLAN_IDS.includes(wanted) ? wanted : 'guestbook';
  const ref = refFromRequest(req);
  const partner = ref ? partnerByCode(ref) : null;
  if (!cfg.live) {
    // Billing switched off: events are complete and paid, so the product works before the
    // payment account exists. Nothing is charged and no commission is created.
    return { plan: 'everything', planStatus: 'paid', priceCents: 0, currency: cfg.currency, partnerId: partner ? partner.id : null, refCode: ref, comped: true };
  }
  const p = billing.plan(chosen);
  return { plan: chosen, planStatus: 'unpaid', priceCents: p.priceCents, currency: cfg.currency, partnerId: partner ? partner.id : null, refCode: ref, comped: false };
}

function partnerStats(partnerId) {
  const rows = db.prepare("SELECT * FROM payments WHERE partner_id = ? AND status = 'paid' ORDER BY created_at DESC").all(partnerId);
  const gross = rows.reduce((a, r) => a + r.amount_cents, 0);
  const commission = rows.reduce((a, r) => a + r.commission_cents, 0);
  const paidOut = rows.filter((r) => r.note === 'payout').reduce((a, r) => a + r.commission_cents, 0);
  const events = db.prepare('SELECT id, title, plan, plan_status, price_cents, currency, created_at FROM events WHERE partner_id = ? ORDER BY created_at DESC').all(partnerId);
  return {
    sales: rows.length,
    grossCents: gross,
    commissionCents: commission,
    paidOutCents: paidOut,
    owedCents: commission - paidOut,
    events,
  };
}

// One place records a payment, whoever reports it: the owner marking a bank transfer, or a
// provider webhook. Commission is computed here so every path credits the partner the same way.
function recordPayment({ eventId, provider, providerRef, amountCents, currency, note }) {
  const ev = eventId ? getEvent(eventId) : null;
  if (!ev) throw new Error('event_not_found');
  if (providerRef) {
    const dup = db.prepare('SELECT id FROM payments WHERE provider = ? AND provider_ref = ?').get(provider, providerRef);
    if (dup) return { duplicate: true, payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(dup.id), event: ev };
  }
  const partner = ev.partner_id ? db.prepare('SELECT * FROM partners WHERE id = ?').get(ev.partner_id) : null;
  const before = partner ? db.prepare("SELECT count(*) AS n FROM payments WHERE partner_id = ? AND status = 'paid'").get(partner.id).n : 0;
  const bps = partner ? billing.bpsFor(partner, before) : 0;
  const commission = partner ? billing.commissionCents(amountCents, bps) : 0;
  const id = 'pay' + rid(12);
  const now = nowIso();
  db.prepare('INSERT INTO payments (id, event_id, partner_id, provider, provider_ref, amount_cents, currency, status, commission_cents, commission_bps, created_at, paid_at, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, ev.id, partner ? partner.id : null, provider, providerRef || null, amountCents, currency || billing.config().currency, 'paid', commission, partner ? bps : null, now, now, note || null);
  db.prepare("UPDATE events SET plan_status = 'paid', paid_at = ?, price_cents = ?, currency = ? WHERE id = ?")
    .run(now, amountCents, currency || billing.config().currency, ev.id);
  return { payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(id), event: getEvent(ev.id), partner, commissionBps: bps };
}

function billingPublic(req) {
  const cfg = billing.config();
  return {
    mode: cfg.mode, live: cfg.live, provider: cfg.provider, configured: cfg.configured, currency: cfg.currency,
    plans: billing.PLANS,
    bank: cfg.provider === 'manual' ? cfg.bank : null,
  };
}

async function apiCheckout(req, res, user, id) {
  const ev = ownedEvent(user, id);
  if (!ev) return json(res, 404, { error: 'not_found' });
  if (ev.plan_status === 'paid') return json(res, 200, { paid: true, event: eventSummary(ev, req) });
  const cfg = billing.config();
  const amount = Number(ev.price_cents) || (billing.plan(ev.plan) || {}).priceCents || 0;
  const providerRef = 'ev-' + ev.id;
  if (cfg.provider === 'manual') {
    const existing = db.prepare("SELECT id FROM payments WHERE event_id = ? AND status = 'pending'").get(ev.id);
    if (!existing) {
      db.prepare('INSERT INTO payments (id, event_id, partner_id, provider, provider_ref, amount_cents, currency, status, created_at, note) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run('pay' + rid(12), ev.id, ev.partner_id || null, 'manual', providerRef, amount, cfg.currency, 'pending', nowIso(), 'awaiting transfer');
    }
    return json(res, 200, {
      paid: false, provider: 'manual', amountCents: amount, currency: cfg.currency,
      reference: ev.id.toUpperCase(), bank: cfg.bank,
      instructions: 'Transfer the amount with the reference and the event opens as soon as the payment arrives.',
    });
  }
  return json(res, 501, {
    error: 'payments_unconfigured',
    message: 'No payment provider is connected yet. Set MEMORA_PAYMENTS_PROVIDER (paddle or stripe) and its keys on the server.',
    provider: cfg.provider,
  });
}

async function apiAdminPartner(req, res, user) {
  if (!isAdmin(user)) return json(res, 403, { error: 'forbidden' });
  const b = await readJson(req);
  const name = String(b.name || '').trim().slice(0, 80);
  if (name.length < 2) return json(res, 400, { error: 'name' });
  const code = (String(b.code || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || rid(6)).slice(0, 24);
  if (partnerByCode(code)) return json(res, 409, { error: 'code_taken' });
  const bps = Math.min(5000, Math.max(0, Number(b.commissionBps) || billing.COMMISSION_STANDARD_BPS));
  const id = 'prt' + rid(12);
  const token = crypto.randomBytes(18).toString('hex');
  db.prepare('INSERT INTO partners (id, name, email, code, token, commission_bps, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, name, String(b.email || '').trim().slice(0, 120) || null, code, token, bps, 'active', String(b.note || '').slice(0, 400) || null, nowIso());
  const base = baseUrl(req);
  return json(res, 200, { partner: { id, name, code, token, commissionBps: bps, link: `${base}/r/${code}`, dashboard: `${base}/p/${token}` } });
}

function apiAdminPartners(req, res, user) {
  if (!isAdmin(user)) return json(res, 403, { error: 'forbidden' });
  const rows = db.prepare('SELECT * FROM partners ORDER BY created_at DESC').all();
  return json(res, 200, {
    partners: rows.map((p) => {
      const st = partnerStats(p.id);
      return { id: p.id, name: p.name, email: p.email, code: p.code, commissionBps: p.commission_bps, status: p.status, link: `${baseUrl(req)}/r/${p.code}`, dashboard: `${baseUrl(req)}/p/${p.token}`, ...st };
    }),
  });
}

async function apiAdminPaymentPaid(req, res, user, paymentId) {
  if (!isAdmin(user)) return json(res, 403, { error: 'forbidden' });
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!p) return json(res, 404, { error: 'not_found' });
  if (p.status === 'paid') return json(res, 200, { ok: true, already: true });
  db.prepare('DELETE FROM payments WHERE id = ?').run(paymentId); // the pending row is replaced by the paid one
  const out = recordPayment({ eventId: p.event_id, provider: p.provider, providerRef: p.provider_ref, amountCents: p.amount_cents, currency: p.currency, note: 'marked paid' });
  return json(res, 200, { ok: true, payment: out.payment, commissionBps: out.commissionBps });
}


// ---------- partner page (the token is the capability, like a family link) ----------
function partnerPage(token, req) {
  const partner = partnerByToken(token);
  if (!partner) return null;
  const st = partnerStats(partner.id);
  const signups = db.prepare('SELECT count(*) AS n FROM users WHERE ref_code = ?').get(partner.code).n;
  const base = baseUrl(req);
  const link = `${base}/r/${partner.code}`;
  const money = (c) => billing.money(c, billing.config().currency);
  const rows = st.events.map((e) => {
    const pay = db.prepare("SELECT * FROM payments WHERE event_id = ? AND status = 'paid' ORDER BY created_at DESC LIMIT 1").get(e.id);
    return `<tr>
      <td>${esc(e.title)}</td>
      <td>${esc((billing.plan(e.plan) || {}).name || e.plan)}</td>
      <td>${pay ? money(pay.amount_cents) : '—'}</td>
      <td>${pay ? money(pay.commission_cents) : '—'}</td>
      <td>${e.plan_status === 'paid' ? 'paid' : 'open'}</td>
      <td>${esc(String(e.created_at).slice(0, 10))}</td>
    </tr>`;
  }).join('');
  const rate = (Number(partner.commission_bps) / 100).toFixed(0);
  return SHELL_HEAD('Memora partner — ' + partner.name, '<style>@media print{.no-print{display:none}}</style>') + `
<main class="pt">
  <header class="pt-head">
    <p class="pt-brand">Memora</p>
    <p class="pt-kicker">Partner dashboard</p>
    <h1 class="pt-title">${esc(partner.name)}</h1>
    <p class="pt-sub">Your commission is ${rate}%. It is counted on every paid event that came through your link.</p>
  </header>

  <section class="pt-link">
    <p class="pt-label">Your link</p>
    <p class="pt-url">${esc(link)}</p>
    <p class="pt-note">Anyone who opens this link and books within 180 days counts as yours.</p>
  </section>

  <section class="pt-stats">
    <div><strong>${signups}</strong><span>signed up</span></div>
    <div><strong>${st.sales}</strong><span>paid events</span></div>
    <div><strong>${money(st.grossCents)}</strong><span>sales</span></div>
    <div><strong>${money(st.commissionCents)}</strong><span>commission earned</span></div>
    <div><strong>${money(st.owedCents)}</strong><span>owed to you</span></div>
  </section>

  <section class="pt-table">
    <h2>Your events</h2>
    ${rows ? `<table><thead><tr><th>Event</th><th>Plan</th><th>Amount</th><th>Your commission</th><th>Status</th><th>Started</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pt-note">Nothing yet. Share your link and the first booking shows up here.</p>'}
  </section>

  <footer class="pt-foot">
    <p>Payouts are made by bank transfer once a month, for the amount shown as owed.</p>
    <p class="pt-note">Questions: reply to the email that sent you this link.</p>
  </footer>
</main></body></html>`;
}


// ---------- owner admin: partners and payments (server rendered, no JavaScript) ----------
function adminPage(user, req, flash) {
  const base = baseUrl(req);
  const partners = db.prepare('SELECT * FROM partners ORDER BY created_at DESC').all();
  const pending = db.prepare("SELECT p.*, e.title FROM payments p LEFT JOIN events e ON e.id = p.event_id WHERE p.status = 'pending' ORDER BY p.created_at DESC LIMIT 50").all();
  const paid = db.prepare("SELECT p.*, e.title, pt.name AS partner_name FROM payments p LEFT JOIN events e ON e.id = p.event_id LEFT JOIN partners pt ON pt.id = p.partner_id WHERE p.status = 'paid' ORDER BY p.paid_at DESC LIMIT 30").all();
  const money = (c) => billing.money(c, billing.config().currency);
  const partnerRows = partners.map((p) => {
    const st = partnerStats(p.id);
    return `<tr>
      <td><strong>${esc(p.name)}</strong><br><span class="ad-dim">${esc(p.email || '')}</span></td>
      <td><code>${esc(p.code)}</code><br><a href="/r/${esc(p.code)}">/r/${esc(p.code)}</a></td>
      <td><a href="/p/${esc(p.token)}">dashboard</a></td>
      <td>${(Number(p.commission_bps) / 100).toFixed(0)}%</td>
      <td>${st.sales}</td>
      <td>${money(st.grossCents)}</td>
      <td>${money(st.owedCents)}</td>
    </tr>`;
  }).join('');
  const pendingRows = pending.map((p) => `<tr>
      <td>${esc(p.title || p.event_id || '')}<br><span class="ad-dim">ref ${esc(p.provider_ref || '')}</span></td>
      <td>${money(p.amount_cents)}</td>
      <td>${esc(String(p.created_at).slice(0, 16).replace('T', ' '))}</td>
      <td><form method="post" action="/admin/paid"><input type="hidden" name="payment" value="${esc(p.id)}"><button class="ad-btn" type="submit">Mark paid</button></form></td>
    </tr>`).join('');
  const paidRows = paid.map((p) => `<tr>
      <td>${esc(p.title || '')}</td>
      <td>${money(p.amount_cents)}</td>
      <td>${p.partner_name ? esc(p.partner_name) : '—'}</td>
      <td>${money(p.commission_cents)}</td>
      <td>${esc(String(p.paid_at || '').slice(0, 10))}</td>
    </tr>`).join('');
  return SHELL_HEAD('Admin — Memora') + `
<main class="ad">
  <header class="ad-head">
    <p class="ad-brand">Memora</p>
    <h1>Admin</h1>
    <p class="ad-sub">Partners, their commission, and the payments waiting to be matched. Billing mode: <strong>${esc(billing.config().mode)}</strong>, provider <strong>${esc(billing.config().provider)}</strong>.</p>
    ${flash ? `<p class="ad-flash">${esc(flash)}</p>` : ''}
  </header>

  <section class="ad-card">
    <h2>New partner</h2>
    <form method="post" action="/admin/partners" class="ad-form">
      <label>Name<input name="name" required maxlength="80" placeholder="Studio Licht"></label>
      <label>Email<input name="email" type="email" maxlength="120" placeholder="hallo@studio.de"></label>
      <label>Commission %<input name="commission" type="number" min="0" max="50" step="0.5" value="20"></label>
      <button class="ad-btn ad-btn--primary" type="submit">Create partner</button>
    </form>
    <p class="ad-dim">20% standard, 25% for partners who bring 10 or more paid events. The link and dashboard are created with the partner.</p>
  </section>

  <section class="ad-card">
    <h2>Partners</h2>
    ${partners.length ? `<table class="ad-table"><thead><tr><th>Partner</th><th>Link</th><th>Dashboard</th><th>Rate</th><th>Sales</th><th>Gross</th><th>Owed</th></tr></thead><tbody>${partnerRows}</tbody></table>` : '<p class="ad-dim">No partners yet.</p>'}
  </section>

  <section class="ad-card">
    <h2>Waiting for payment</h2>
    ${pending.length ? `<table class="ad-table"><thead><tr><th>Event</th><th>Amount</th><th>Created</th><th></th></tr></thead><tbody>${pendingRows}</tbody></table>` : '<p class="ad-dim">Nothing pending.</p>'}
  </section>

  <section class="ad-card">
    <h2>Paid</h2>
    ${paid.length ? `<table class="ad-table"><thead><tr><th>Event</th><th>Amount</th><th>Partner</th><th>Commission</th><th>Date</th></tr></thead><tbody>${paidRows}</tbody></table>` : '<p class="ad-dim">No payments yet.</p>'}
  </section>
</main></body></html>`;
}

async function adminPost(req, res, user) {
  const raw = await readBody(req, 32 * 1024);
  const form = new URLSearchParams(raw.toString('utf8'));
  const back = (msg) => { res.writeHead(302, { location: '/admin?m=' + encodeURIComponent(msg) }); res.end(); };
  if (req.url.startsWith('/admin/partners')) {
    const name = String(form.get('name') || '').trim().slice(0, 80);
    if (name.length < 2) return back('Give the partner a name.');
    let code = String(form.get('code') || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || rid(6);
    if (partnerByCode(code)) code = rid(8);
    const pct = Math.min(50, Math.max(0, Number(String(form.get('commission') || '20').replace(',', '.')) || 20));
    const id = 'prt' + rid(12);
    const token = crypto.randomBytes(18).toString('hex');
    db.prepare('INSERT INTO partners (id, name, email, code, token, commission_bps, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, name, String(form.get('email') || '').trim().slice(0, 120) || null, code, token, Math.round(pct * 100), 'active', null, nowIso());
    return back(`Partner ${name} created: /r/${code}`);
  }
  if (req.url.startsWith('/admin/paid')) {
    const pid = String(form.get('payment') || '');
    const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(pid);
    if (!p || p.status !== 'pending') return back('That payment is no longer pending.');
    db.prepare('DELETE FROM payments WHERE id = ?').run(pid);
    const out = recordPayment({ eventId: p.event_id, provider: p.provider, providerRef: p.provider_ref, amountCents: p.amount_cents, currency: p.currency, note: 'marked paid' });
    return back(`Payment recorded${out.partner ? ', commission ' + billing.money(out.payment.commission_cents) + ' to ' + out.partner.name : ''}.`);
  }
  return back('Unknown action.');
}

// ---------- router ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;
  try {
    if (url.searchParams.get('ref') && !p.startsWith('/api/') && !p.startsWith('/assets/')) {
      const partner = partnerByCode(url.searchParams.get('ref'));
      if (partner) setRefCookie(req, res, partner.code);
    }
    if (p === '/assets/themes.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=300' });
      return res.end(themes.css());
    }
    const ta = /^\/assets\/theme-art\/([a-z-]{3,20})\.svg$/.exec(p);
    if (ta) {
      const art = themes.artSvg(ta[1]);
      if (!art) return text(res, 404, 'not found');
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' });
      return res.end(art);
    }
    if (p.startsWith('/assets/')) return serveStatic(req, res, p);
    if (p === '/favicon.ico') return text(res, 204, '');

    if (p === '/') return page(res, landingPage());
    if (p === '/privacy') return page(res, privacyPage());
    if (p === '/help') return page(res, helpPage());
    if (p === '/sw.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
      return res.end(fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js')));
    }
    if (p === '/signup') return page(res, authPage('signup'));
    if (p === '/login') return page(res, authPage('login'));

    if (p === '/admin' || p.startsWith('/admin/')) {
      const u = currentUser(req);
      if (!u) { res.writeHead(302, { location: '/login' }); return res.end(); }
      if (!isAdmin(u)) return page(res, SHELL_HEAD('Not allowed') + '<main class="doc"><h1>Not allowed.</h1><p>This page belongs to the site owner.</p></main></body></html>', 403);
      if (req.method === 'GET') return page(res, adminPage(u, req, url.searchParams.get('m')));
      if (req.method === 'POST') return await adminPost(req, res, u);
      return text(res, 405, 'method');
    }
    if (p === '/app') {
      const user = currentUser(req);
      if (!user) { res.writeHead(302, { location: '/login' }); return res.end(); }
      return page(res, hostPage());
    }

    const pv = /^\/preview\/([a-z-]{3,20})$/.exec(p);
    if (pv && m === 'GET') {
      const theme = THEME_IDS.has(pv[1]) ? pv[1] : 'classic';
      const SAMPLE = {
        wedding: { title: 'Anna & Jonas', welcome: 'Leave us a voice message we can keep forever.' },
        'birthday-adult': { title: "Mia's 30th", welcome: 'Leave me a voice message for the next decade.' },
        'birthday-kids': { title: 'Lina turns 7', welcome: 'Leave a birthday message for Lina!' },
        corporate: { title: 'Northwind — company night', welcome: 'Leave a short message for the team.' },
        other: { title: 'Weber family reunion', welcome: 'Leave us a voice message we can keep.' },
      };
      const occ = (THEMES.find((t) => t.id === theme) || THEMES[0]).occasion;
      const sample = SAMPLE[occ] || SAMPLE.wedding;
      const demo = { id: 'preview', title: sample.title, welcome: sample.welcome, theme, max_seconds: 120, status: 'open', plan: 'everything', plan_status: 'paid' };
      return page(res, guestPage(demo, 'guest', false, theme));
    }

    const sm = /^\/s\/([a-z0-9]{6,20})$/.exec(p);
    if (sm && m === 'GET') {
      const ev = getEvent(sm[1]);
      if (!ev) return page(res, SHELL_HEAD('Guestbook not found') + '<main class="doc"><h1>This guestbook does not exist.</h1></main></body></html>', 404);
      return page(res, guestPage(ev, 'guest', true, url.searchParams.get('theme')));
    }

    const gm = /^\/(g|q)\/([a-z0-9]{6,20})$/.exec(p);
    if (gm && m === 'GET') {
      const ev = getEvent(gm[2]);
      if (!ev) return page(res, SHELL_HEAD('Guestbook not found') + '<main class="doc"><h1>This guestbook does not exist.</h1><p>Check the link or the QR code.</p></main></body></html>', 404);
      return page(res, guestPage(ev, gm[1] === 'q' ? 'q' : 'guest', false, url.searchParams.get('theme')));
    }

    const qr = /^\/qr\/([a-z0-9]{6,20})\.svg$/.exec(p);
    if (qr) {
      const ev = getEvent(qr[1]);
      if (!ev) return text(res, 404, 'not found');
      const mode = url.searchParams.get('mode') === 'q' ? 'q' : 'guest';
      const size = Math.min(1024, Math.max(120, Number(url.searchParams.get('size')) || 320));
      const svg = qrSvg(`${baseUrl(req)}/${mode === 'q' ? 'q' : 'g'}/${ev.id}`, size);
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=300' });
      return res.end(svg);
    }

    // ---- public collection routes (no session: the token is the capability) ----
    const cm = /^\/c\/([a-z0-9]{8,32})$/.exec(p);
    if (cm && m === 'GET') {
      const html = collectionPage(cm[1], req);
      if (!html) return page(res, SHELL_HEAD('Link not found') + '<main class="doc"><h1>This link is not available.</h1><p>It may have expired or been deleted by the hosts.</p></main></body></html>', 404);
      return page(res, html);
    }
    const cj = /^\/api\/c\/([a-z0-9]{8,32})$/.exec(p);
    if (cj && m === 'GET') {
      const c = collectionByToken(cj[1]);
      if (!c) return json(res, 404, { error: 'not_found' });
      const items = collectionItems(c.id).map((it) => ({ id: it.id, guestName: it.guest_name, durationMs: it.duration_ms, audioUrl: `/api/c/${cj[1]}/${it.id}/audio` }));
      return json(res, 200, { title: c.title, kind: c.kind, count: items.length, items });
    }
    const ca = /^\/api\/c\/([a-z0-9]{8,32})\/([a-z0-9]{6,20})\/audio$/.exec(p);
    if (ca && m === 'GET') {
      const c = collectionByToken(ca[1]);
      if (!c) return text(res, 404, 'not found');
      const it = collectionItems(c.id).find((x) => x.id === ca[2]);
      if (!it) return text(res, 404, 'not found');
      return sendAudio(req, res, path.join(MEDIA_DIR, it.id + '.' + extFor(it.mime)), it.mime, null);
    }
    const cz = /^\/api\/c\/([a-z0-9]{8,32})\/archive\.zip$/.exec(p);
    if (cz && m === 'GET') {
      const c = collectionByToken(cz[1]);
      if (!c) return text(res, 404, 'not found');
      const items = collectionItems(c.id);
      const zip = zipStore(items.map((it) => ({ name: (it.guest_name ? it.guest_name.replace(/[^a-zA-Z0-9_-]/g, '') + '-' : '') + it.id + '.' + extFor(it.mime), data: fs.readFileSync(path.join(MEDIA_DIR, it.id + '.' + extFor(it.mime))) })));
      res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="memora-${c.id}.zip"`, 'content-length': zip.length });
      return res.end(zip);
    }
    const cr = /^\/api\/c\/([a-z0-9]{8,32})\/reel\.mp3$/.exec(p);
    if (cr && m === 'GET') {
      const c = collectionByToken(cr[1]);
      if (!c) return text(res, 404, 'not found');
      try {
        const file = buildReel(c);
        return sendAudio(req, res, file, 'audio/mpeg', `memora-${c.title.replace(/[^a-zA-Z0-9_-]/g, '') || 'reel'}.mp3`);
      } catch (e) {
        return json(res, 501, {
          error: 'reel_unavailable',
          message: 'Building one audio file needs ffmpeg on the server. Install it (apt-get install ffmpeg) or use the ZIP download.',
          detail: e.detail || String(e.message),
        });
      }
    }

    // Twilio Programmable Voice webhooks. Public by necessity, authenticated by signature.
    if (p === '/api/voice/in' && m === 'POST') return await voiceIncoming(req, res, url);
    if (p === '/api/voice/code' && m === 'POST') return await voiceCode(req, res, url);
    if (p === '/api/voice/rec' && m === 'POST') return await voiceRecorded(req, res, url);
    if (p === '/api/voice/recstatus' && m === 'POST') { await voiceParams(req); return text(res, 204, ''); }

    // partner referral link: remembers who sent the visitor, then lands on the site
    const refm = /^\/r\/([a-z0-9-]{2,24})$/.exec(p);
    if (refm && m === 'GET') {
      const partner = partnerByCode(refm[1]);
      if (!partner) { res.writeHead(302, { location: '/' }); return res.end(); }
      setRefCookie(req, res, partner.code);
      res.writeHead(302, { location: '/?ref=' + encodeURIComponent(partner.code) });
      return res.end();
    }
    const pm2 = /^\/p\/([a-f0-9]{20,64})$/.exec(p);
    if (pm2 && m === 'GET') {
      const html = partnerPage(pm2[1], req);
      if (!html) return page(res, SHELL_HEAD('Link not found') + '<main class="doc"><h1>This partner link is not active.</h1></main></body></html>', 404);
      return page(res, html);
    }
    if (p === '/api/billing' && m === 'GET') return json(res, 200, billingPublic(req));

    if (p === '/api/themes' && m === 'GET') return json(res, 200, { themes: THEMES, occasions: OCCASIONS });
    if (p === '/api/auth/signup' && m === 'POST') return await apiSignup(req, res);
    if (p === '/api/auth/login' && m === 'POST') return await apiLogin(req, res);
    if (p === '/api/auth/logout' && m === 'POST') {
      const token = cookies(req).ek_session;
      if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      clearSessionCookie(req, res);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/auth/me' && m === 'GET') {
      const user = currentUser(req);
      return json(res, 200, user ? { user: { email: user.email, name: user.name } } : { user: null });
    }

    const gb = /^\/api\/guest\/([a-z0-9]{6,20})$/.exec(p);
    if (gb && m === 'GET') return guestBootstrap(req, res, gb[1], url.searchParams.get('mode') === 'q' ? 'q' : 'guest', url);
    const gr = /^\/api\/guest\/([a-z0-9]{6,20})\/record$/.exec(p);
    if (gr && m === 'POST') return await apiGuestRecord(req, res, gr[1]);
    const gta = /^\/api\/guest\/([a-z0-9]{6,20})\/thanks\/audio$/.exec(p);
    if (gta && m === 'GET') {
      const ev = getEvent(gta[1]);
      if (!ev || !ev.thanks_mime) return text(res, 404, 'not found');
      return sendAudio(req, res, thanksPath(ev), ev.thanks_mime, null);
    }
    const gt = /^\/api\/guest\/([a-z0-9]{6,20})\/thanks$/.exec(p);
    if (gt && m === 'GET') {
      const ev = getEvent(gt[1]);
      return json(res, 200, { ok: Boolean(ev && ev.thanks_mime), url: ev && ev.thanks_mime ? '/api/guest/' + ev.id + '/thanks/audio' : null });
    }
    const gp = /^\/api\/guest\/([a-z0-9]{6,20})\/recording\/([a-z0-9]{6,20})\/photos$/.exec(p);
    if (gp && m === 'POST') return await apiGuestPhoto(req, res, gp[1], gp[2]);
    const gs = /^\/api\/guest\/([a-z0-9]{6,20})\/recording\/([a-z0-9]{6,20})$/.exec(p);
    if (gs && m === 'GET') return guestRecordingStatus(req, res, gs[1], gs[2]);
    if (p === '/api/support' && m === 'POST') return await apiSupport(req, res);

    // everything below needs a signed-in host
    const user = currentUser(req);
    if (p.startsWith('/api/') || p.startsWith('/print/')) {
      if (!user) return json(res, 401, { error: 'auth' });
    }
    if (p === '/api/dialin/status' && m === 'GET') return json(res, 200, dialinStatus(null, req));
    if (p === '/api/admin/partners' && m === 'GET') return apiAdminPartners(req, res, user);
    if (p === '/api/admin/partners' && m === 'POST') return await apiAdminPartner(req, res, user);
    const adm = /^\/api\/admin\/payments\/([a-z0-9]{6,24})\/paid$/.exec(p);
    if (adm && m === 'POST') return await apiAdminPaymentPaid(req, res, user, adm[1]);
    if (p === '/api/admin/payments' && m === 'GET') {
      if (!isAdmin(user)) return json(res, 403, { error: 'forbidden' });
      const rows = db.prepare('SELECT p.*, e.title FROM payments p LEFT JOIN events e ON e.id = p.event_id ORDER BY p.created_at DESC LIMIT 200').all();
      return json(res, 200, { payments: rows });
    }
    if (p === '/api/events' && m === 'GET') {
      const rows = db.prepare('SELECT * FROM events WHERE user_id = ? ORDER BY created_at DESC').all(user.id);
      return json(res, 200, { events: rows.map((ev) => eventSummary(ev, req)) });
    }
    if (p === '/api/events' && m === 'POST') return await apiCreateEvent(req, res, user);

    const evt = /^\/api\/events\/([a-z0-9]{6,20})\/thanks\/audio$/.exec(p);
    if (evt && m === 'GET') {
      const ev = ownedEvent(user, evt[1]);
      if (!ev || !ev.thanks_mime) return json(res, 404, { error: 'not_found' });
      return sendAudio(req, res, thanksPath(ev), ev.thanks_mime, null);
    }

    const evm = /^\/api\/events\/([a-z0-9]{6,20})(\/[a-z.]+)?$/.exec(p);
    if (evm) {
      const id = evm[1]; const sub = evm[2] || '';
      if (!sub && m === 'GET') return apiGetEvent(req, res, user, id);
      if (!sub && m === 'PATCH') return await apiUpdateEvent(req, res, user, id);
      if (!sub && m === 'DELETE') return await apiDeleteEvent(req, res, user, id);
      if (sub === '/questions' && m === 'PUT') return await apiSetQuestions(req, res, user, id);
      if (sub === '/collections' && m === 'GET') return apiCollections(req, res, user, id);
      if (sub === '/collections' && m === 'POST') return await apiCreateCollection(req, res, user, id);
      if (sub === '/thanks' && m === 'POST') return await apiEventThanks(req, res, user, id);
      if (sub === '/dialin' && m === 'POST') return await apiEventDialin(req, res, user, id);
      if (sub === '/checkout' && m === 'POST') return await apiCheckout(req, res, user, id);
      if (sub === '/thanks' && m === 'DELETE') return apiDeleteThanks(req, res, user, id);
      if (sub === '/archive.zip' && m === 'GET') return apiArchive(req, res, user, id);
    }
    const rm = /^\/api\/recordings\/([a-z0-9]{6,20})\/(audio|download)$/.exec(p);
    if (rm && m === 'GET') {
      const r = db.prepare('SELECT r.*, e.user_id FROM recordings r JOIN events e ON e.id = r.event_id WHERE r.id = ? AND r.deleted = 0').get(rm[1]);
      if (!r || r.user_id !== user.id) return json(res, 404, { error: 'not_found' });
      const dl = rm[2] === 'download' ? `${r.id}.${extFor(r.mime)}` : null;
      return sendAudio(req, res, guestAudioPath(r), r.mime, dl);
    }
    const rd = /^\/api\/recordings\/([a-z0-9]{6,20})$/.exec(p);
    if (rd && m === 'DELETE') return apiDeleteRecording(req, res, user, rd[1]);
    const ph = /^\/api\/photos\/([a-z0-9]{6,24})$/.exec(p);
    if (ph && m === 'GET') return apiPhoto(req, res, user, ph[1]);
    if (ph && m === 'DELETE') return apiDeletePhoto(req, res, user, ph[1]);

    const cd = /^\/api\/collections\/([a-z0-9]{6,24})$/.exec(p);
    if (cd && m === 'DELETE') return apiDeleteCollection(req, res, user, cd[1]);

    const rt = /^\/api\/recordings\/([a-z0-9]{6,20})\/transcribe$/.exec(p);
    if (rt && m === 'POST') return await apiTranscribe(req, res, user, rt[1]);

    const pm = /^\/print\/([a-z0-9]{6,20})$/.exec(p);
    if (pm && m === 'GET') return printSheet(req, res, user, pm[1]);

    return text(res, 404, 'not found');
  } catch (err) {
    if (String(err.message) === 'too_large') return json(res, 413, { error: 'too_large' });
    if (String(err.message) === 'bad_json') return json(res, 400, { error: 'bad_json' });
    console.error(err);
    return json(res, 500, { error: 'server' });
  }
});

// retention: delete recordings older than RETENTION_DAYS after the event closed
function purge() {
  const rows = db.prepare("SELECT r.id, r.mime, e.closed_at FROM recordings r JOIN events e ON e.id = r.event_id WHERE r.deleted = 0 AND e.status = 'closed' AND e.closed_at IS NOT NULL").all();
  const cutoff = Date.now() - RETENTION_DAYS * 864e5;
  for (const r of rows) {
    if (new Date(r.closed_at).getTime() < cutoff) {
      db.prepare('UPDATE recordings SET deleted = 1 WHERE id = ?').run(r.id);
      try { fs.unlinkSync(path.join(MEDIA_DIR, r.id + '.' + extFor(r.mime))); } catch {}
      photosForRecording(r.id).forEach((ph) => {
        db.prepare('UPDATE photos SET deleted = 1 WHERE id = ?').run(ph.id);
        try { fs.unlinkSync(photoPath(ph)); } catch {}
      });
    }
  }
}
purge();
setInterval(purge, 6 * 3600 * 1000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Memora listening on http://${HOST}:${PORT}${BASE_URL ? ' (public: ' + BASE_URL + ')' : ''}`);
});
