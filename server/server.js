// SSC Year-End Draw — web server. Uses only Node.js built-in modules.
//
// PRIVACY RULES THIS FILE FOLLOWS (keep them if you edit it):
//   * No request logging. IP addresses are never stored.
//   * /anon/send never reads cookies or sessions, and stores no sender,
//     no timestamp, and no IP. Letters are stored already encrypted.
//   * When the admin opens the drawing period, the matches are computed in
//     memory, each result is encrypted to the participant's own key, and the
//     plain pairing is thrown away. Members then "draw" to open their own result.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, getSetting, setSetting, transaction } from './db.js';
import { sealTo, importPublic } from '../public/js/crypto-core.js';
import { HttpError, fail, text, studentId, addUser, importCsv, resetUser } from './users.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const SECURE = process.env.COOKIE_SECURE === '1';
const DEFAULT_PASSWORD = process.env.DEFAULT_PASSWORD || '';
const SESSION_MS = 7 * 24 * 3600 * 1000;
const MAX_LETTERS_PER_PERSON = 400;

if (DEFAULT_PASSWORD.length < 6) {
  console.error('Please set DEFAULT_PASSWORD (at least 6 characters) in the .env file.');
  process.exit(1);
}

// ---------------------------------------------------------------- helpers
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const safeEqual = (a, b) => crypto.timingSafeEqual(sha256(String(a)), sha256(String(b)));

function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(secret, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}
function verifySecret(secret, stored) {
  if (!stored) return false;
  const [, saltB64, hashB64] = stored.split('$');
  const hash = crypto.scryptSync(String(secret), Buffer.from(saltB64, 'base64url'), 32, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(hash, Buffer.from(hashB64, 'base64url'));
}

function fakeSalt(kind, studentId) {
  return crypto.createHmac('sha256', getSetting('server_secret'))
    .update(`${kind}:${studentId}`).digest().subarray(0, 16).toString('base64url');
}

const B64 = /^[A-Za-z0-9_-]+$/;
const WRAPPED = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const SEALED = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function token(v, re, max, name) {
  if (typeof v !== 'string' || v.length > max || !re.test(v)) fail(400, `Invalid ${name}`);
  return v;
}

function limiter(max, windowMs) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset < now) { e = { n: 0, reset: now + windowMs }; hits.set(key, e); }
    e.n++;
    if (hits.size > 10000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    return e.n <= max;
  };
}
const loginLimit = limiter(10, 15 * 60 * 1000);   // per student ID
const sendLimit = limiter(60, 60 * 1000);         // global, for /anon/send

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

async function readJson(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    fail(415, 'Expected JSON');
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) fail(413, 'Request too large');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { fail(400, 'Bad JSON'); }
}

function json(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(data === undefined ? '' : JSON.stringify(data));
}

// ---------------------------------------------------------------- sessions
function sessionCookie(value, maxAgeSec) {
  return `sid=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${SECURE ? '; Secure' : ''}`;
}
function createSession(userId) {
  const tok = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)')
    .run(sha256(tok).toString('base64url'), userId, Date.now() + SESSION_MS);
  return sessionCookie(tok, SESSION_MS / 1000);
}
function currentUser(req) {
  const tok = parseCookies(req.headers.cookie).sid;
  if (!tok) return null;
  return db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token_hash = ? AND s.expires > ?`)
    .get(sha256(tok).toString('base64url'), Date.now()) || null;
}
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 3600 * 1000).unref();

// ---------------------------------------------------------------- views
const isUnlocked = () => Date.now() >= Date.parse(getSetting('unlock_at'));

function publicSettings() {
  return {
    title: getSetting('title'),
    partyAt: getSetting('party_at'),
    unlockAt: getSetting('unlock_at'),
    budget: getSetting('budget'),
    drawOpen: getSetting('draw_open') === '1',
  };
}
function meView(u) {
  return {
    id: u.id, studentId: u.student_id, name: u.name, nickname: u.nickname,
    role: u.role, status: u.status, wishlistDone: !!u.wishlist_done,
    kdfSalt: u.kdf_salt, wrappedPriv: u.wrapped_priv,
  };
}
function parseWishlist(raw) {
  try { return JSON.parse(raw) || { items: [], notes: '' }; } catch { return { items: [], notes: '' }; }
}

// ---------------------------------------------------------------- the draw
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function runDraw() {
  const people = db.prepare(
    "SELECT id, pub_key FROM users WHERE role = 'member' AND status = 'active' AND pub_key IS NOT NULL").all();
  if (people.length < 3) fail(400, 'At least 3 members must finish setting up before the draw');

  // One big random circle: everyone gives to the next person.
  // Nobody draws themselves and there are no "A gives to B, B gives to A" pairs.
  const circle = shuffle(people);
  const giving = new Map();
  const santa = new Map();
  for (let i = 0; i < circle.length; i++) {
    const giver = circle[i];
    const receiver = circle[(i + 1) % circle.length];
    const tok = crypto.randomBytes(16).toString('base64url');
    giving.set(giver.id, await sealTo(giver.pub_key,
      JSON.stringify({ type: 'assignment', recipientId: receiver.id, token: tok })));
    santa.set(receiver.id, await sealTo(receiver.pub_key,
      JSON.stringify({ type: 'santa-token', token: tok })));
  }
  circle.length = 0; // the plain pairing is not kept anywhere

  transaction(() => {
    db.exec('DELETE FROM assignments');
    const ins = db.prepare('INSERT INTO assignments (user_id, giving_blob, santa_blob) VALUES (?, ?, ?)');
    for (const p of people) ins.run(p.id, giving.get(p.id), santa.get(p.id));
    setSetting('draw_open', '1');
  });
  return people.length;
}

// ---------------------------------------------------------------- routes
const routes = new Map();
const route = (method, p, opts, handler) => routes.set(`${method} ${p}`, { ...opts, handler });

// --- login ---
route('GET', '/api/prelogin', {}, ({ url }) => {
  const sid = studentId(url.searchParams.get('id'));
  const u = db.prepare('SELECT status, kdf_salt FROM users WHERE student_id = ?').get(sid);
  if (u && u.status === 'new') return { setup: false };
  return { setup: true, salt: u?.kdf_salt || fakeSalt('kdf', sid) };
});

route('POST', '/api/login', {}, ({ body, res }) => {
  const sid = studentId(body.studentId);
  if (!loginLimit(sid)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  const u = db.prepare('SELECT * FROM users WHERE student_id = ?').get(sid);
  const bad = () => fail(401, 'Wrong student ID or password');
  if (!u) bad();
  if (u.status === 'new') {
    if (typeof body.password !== 'string' || !safeEqual(body.password, DEFAULT_PASSWORD)) bad();
  } else {
    if (typeof body.authKey !== 'string' || !verifySecret(body.authKey, u.auth_hash)) bad();
  }
  res.setHeader('Set-Cookie', createSession(u.id));
  return { me: meView(u) };
});

route('POST', '/api/logout', {}, ({ req, res }) => {
  const tok = parseCookies(req.headers.cookie).sid;
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(tok).toString('base64url'));
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  return { ok: true };
});

// --- first-time setup (only for accounts still on the shared password) ---
route('POST', '/api/setup', { auth: 'new' }, async ({ user, body }) => {
  if (user.role !== 'member') fail(400, 'Admin accounts use the admin setup');
  const nickname = text(body.nickname, { max: 30, min: 1, name: 'Nickname' });
  const salt = token(body.salt, B64, 64, 'salt');
  const authKey = token(body.authKey, B64, 64, 'key');
  const pubKey = token(body.pubKey, B64, 200, 'public key');
  const wrapped = token(body.wrappedPriv, WRAPPED, 400, 'key');
  const recSalt = token(body.recSalt, B64, 64, 'salt');
  const recAuth = token(body.recAuthKey, B64, 64, 'key');
  const recWrapped = token(body.recWrappedPriv, WRAPPED, 400, 'key');
  try { await importPublic(pubKey); } catch { fail(400, 'Invalid public key'); }

  db.prepare(`UPDATE users SET nickname = ?, kdf_salt = ?, auth_hash = ?, pub_key = ?, wrapped_priv = ?,
              rec_salt = ?, rec_auth_hash = ?, rec_wrapped_priv = ?, status = 'active'
              WHERE id = ? AND status = 'new'`)
    .run(nickname, salt, hashSecret(authKey), pubKey, wrapped, recSalt, hashSecret(recAuth), recWrapped, user.id);
  return { me: meView(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) };
});

// Admin accounts are not participants: no keys, no wishlist, no recovery code.
route('POST', '/api/setup-admin', { auth: 'new' }, ({ user, body }) => {
  if (user.role !== 'admin') fail(403, 'Admins only');
  const salt = token(body.salt, B64, 64, 'salt');
  const authKey = token(body.authKey, B64, 64, 'key');
  db.prepare(`UPDATE users SET kdf_salt = ?, auth_hash = ?, status = 'active' WHERE id = ? AND status = 'new'`)
    .run(salt, hashSecret(authKey), user.id);
  return { me: meView(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) };
});

// --- password change & recovery ---
route('POST', '/api/password', { auth: 'active' }, ({ user, body, res }) => {
  if (!loginLimit(user.student_id)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  if (!verifySecret(String(body.currentAuthKey ?? ''), user.auth_hash)) fail(401, 'Current password is wrong');
  const salt = token(body.newSalt, B64, 64, 'salt');
  const authKey = token(body.newAuthKey, B64, 64, 'key');
  const wrapped = user.role === 'admin' ? null : token(body.newWrappedPriv, WRAPPED, 400, 'key');
  db.prepare('UPDATE users SET kdf_salt = ?, auth_hash = ?, wrapped_priv = ? WHERE id = ?')
    .run(salt, hashSecret(authKey), wrapped, user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  res.setHeader('Set-Cookie', createSession(user.id));
  return { ok: true };
});

route('POST', '/api/recover/start', {}, ({ body }) => {
  const sid = studentId(body.studentId);
  const u = db.prepare("SELECT rec_salt FROM users WHERE student_id = ? AND status = 'active' AND role = 'member'").get(sid);
  return { recSalt: u?.rec_salt || fakeSalt('rec', sid) };
});

function checkRecovery(body) {
  const sid = studentId(body.studentId);
  if (!loginLimit('rec:' + sid)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  const u = db.prepare("SELECT * FROM users WHERE student_id = ? AND status = 'active' AND role = 'member'").get(sid);
  if (!u || !verifySecret(String(body.recAuthKey ?? ''), u.rec_auth_hash)) {
    fail(401, 'Wrong student ID or recovery code');
  }
  return u;
}
route('POST', '/api/recover/unlock', {}, ({ body }) => {
  return { recWrappedPriv: checkRecovery(body).rec_wrapped_priv };
});
route('POST', '/api/recover/finish', {}, ({ body, res }) => {
  const u = checkRecovery(body);
  const salt = token(body.newSalt, B64, 64, 'salt');
  const authKey = token(body.newAuthKey, B64, 64, 'key');
  const wrapped = token(body.newWrappedPriv, WRAPPED, 400, 'key');
  db.prepare('UPDATE users SET kdf_salt = ?, auth_hash = ?, wrapped_priv = ? WHERE id = ?')
    .run(salt, hashSecret(authKey), wrapped, u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  res.setHeader('Set-Cookie', createSession(u.id));
  return { me: meView(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
});

// --- app data ---
route('GET', '/api/state', { auth: 'any' }, ({ user }) => ({
  me: meView(user), settings: publicSettings(), serverNow: Date.now(),
}));

route('GET', '/api/directory', { auth: 'member' }, () => ({
  people: db.prepare(`SELECT id, name, nickname, pub_key AS pubKey FROM users
                      WHERE status = 'active' AND role = 'member' ORDER BY nickname COLLATE NOCASE`).all(),
}));

// Everyone receives every wishlist, so the server cannot tell
// whose wishlist you were interested in (that would leak your match).
route('GET', '/api/wishlists', { auth: 'member' }, () => ({
  wishlists: db.prepare("SELECT id, wishlist FROM users WHERE wishlist_done = 1 AND role = 'member'").all()
    .map((r) => ({ id: r.id, ...parseWishlist(r.wishlist) })),
}));

route('GET', '/api/wishlist', { auth: 'member' }, ({ user }) => parseWishlist(user.wishlist));

route('PUT', '/api/wishlist', { auth: 'member' }, ({ user, body }) => {
  if (!Array.isArray(body.items)) fail(400, 'Missing items');
  const items = body.items.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean);
  if (items.length < 1 || items.length > 5) fail(400, 'Add 1 to 5 wishlist items');
  items.forEach((s) => s.length > 150 && fail(400, 'Each item must be 150 characters or less'));
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : '';
  db.prepare('UPDATE users SET wishlist = ?, wishlist_done = 1 WHERE id = ?')
    .run(JSON.stringify({ items, notes }), user.id);
  return { ok: true };
});

// The "santa" blob lets you recognise letters from your Secret Santa, so you get it
// as soon as you're in the draw. Your own match is only handed over once you draw.
function assignmentView(userId) {
  const a = db.prepare('SELECT giving_blob, santa_blob, drawn FROM assignments WHERE user_id = ?').get(userId);
  if (!a) return { inDraw: false, drawn: false, giving: null, santa: null };
  return { inDraw: true, drawn: !!a.drawn, giving: a.drawn ? a.giving_blob : null, santa: a.santa_blob };
}

route('GET', '/api/assignment', { auth: 'member' }, ({ user }) => assignmentView(user.id));

route('POST', '/api/draw', { auth: 'member' }, ({ user }) => {
  if (getSetting('draw_open') !== '1') fail(409, 'The drawing period has not started yet');
  const r = db.prepare('UPDATE assignments SET drawn = 1 WHERE user_id = ?').run(user.id);
  if (!r.changes) fail(409, 'You are not part of this draw. Please message the admin.');
  return assignmentView(user.id);
});

route('GET', '/api/send-key', { auth: 'member' }, () => ({ key: getSetting('send_key') }));

route('GET', '/api/inbox', { auth: 'member' }, ({ user }) => {
  const unlocked = isUnlocked();
  const letters = db.prepare(
    'SELECT id, sealed, payload FROM messages WHERE recipient_id = ? AND (sealed = 0 OR ?)')
    .all(user.id, unlocked ? 1 : 0).map((m) => ({ id: m.id, sealed: !!m.sealed, payload: m.payload }));
  const waiting = unlocked ? 0
    : db.prepare('SELECT COUNT(*) AS n FROM messages WHERE recipient_id = ? AND sealed = 1').get(user.id).n;
  return { letters, waiting, unlockAt: getSetting('unlock_at') };
});

// --- anonymous send: NO cookies, NO session, NO logging ---
route('POST', '/anon/send', { anonymous: true }, ({ body }) => {
  if (!sendLimit('global')) fail(429, 'The mailbox is busy, please try again in a minute');
  if (typeof body.key !== 'string' || !safeEqual(body.key, getSetting('send_key'))) fail(403, 'Please log in again');
  const to = Number(body.to);
  const recipient = Number.isInteger(to) &&
    db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active' AND role = 'member'").get(to);
  if (!recipient) fail(400, 'Unknown recipient');
  const payload = token(body.payload, SEALED, 12000, 'letter');
  const count = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE recipient_id = ?').get(to).n;
  if (count >= MAX_LETTERS_PER_PERSON) fail(409, "This person's mailbox is full");
  db.prepare('INSERT INTO messages (id, recipient_id, sealed, payload) VALUES (?, ?, ?, ?)')
    .run(crypto.randomBytes(16).toString('base64url'), to, body.sealed ? 1 : 0, payload);
  return { ok: true };
});

// --- admin ---
route('GET', '/api/admin/overview', { auth: 'admin' }, () => {
  const users = db.prepare(`SELECT u.id, u.student_id, u.name, u.nickname, u.role, u.status, u.wishlist_done,
                            (a.user_id IS NOT NULL) AS in_draw, COALESCE(a.drawn, 0) AS drawn
                            FROM users u LEFT JOIN assignments a ON a.user_id = u.id
                            ORDER BY u.name COLLATE NOCASE`).all()
    .map((u) => ({
      id: u.id, studentId: u.student_id, name: u.name, nickname: u.nickname, role: u.role,
      status: u.status, wishlistDone: !!u.wishlist_done, inDraw: !!u.in_draw, drawn: !!u.drawn,
    }));
  const m = db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(sealed), 0) AS sealed FROM messages').get();
  return { users, stats: { letters: m.total, sealed: m.sealed }, settings: publicSettings() };
});

route('POST', '/api/admin/users', { auth: 'admin' }, ({ body }) => {
  addUser(body);
  return { ok: true };
});

route('POST', '/api/admin/import', { auth: 'admin' }, ({ body }) =>
  importCsv(text(body.csv, { max: 50000, min: 1, name: 'CSV' })));

route('POST', '/api/admin/user-reset', { auth: 'admin' }, ({ body }) => {
  resetUser(Number(body.id));
  return { ok: true };
});

route('POST', '/api/admin/user-delete', { auth: 'admin' }, ({ user, body }) => {
  const id = Number(body.id);
  if (id === user.id) fail(400, "You can't delete your own account");
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  return { ok: true };
});

route('PUT', '/api/admin/settings', { auth: 'admin' }, ({ body }) => {
  const title = text(body.title, { max: 80, min: 1, name: 'Title' });
  const budget = text(body.budget ?? '', { max: 60, name: 'Budget' });
  for (const k of ['partyAt', 'unlockAt']) {
    if (typeof body[k] !== 'string' || Number.isNaN(Date.parse(body[k]))) fail(400, `Invalid ${k}`);
  }
  setSetting('title', title);
  setSetting('budget', budget);
  setSetting('party_at', body.partyAt);
  setSetting('unlock_at', body.unlockAt);
  return { settings: publicSettings() };
});

route('POST', '/api/admin/draw', { auth: 'admin' }, async ({ body }) => {
  if (getSetting('draw_open') === '1' && body.redo !== true) fail(409, 'The drawing period is already open');
  const pending = db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'new' AND role = 'member'").get().n;
  if (pending > 0 && body.force !== true) {
    fail(409, `${pending} member(s) have not set up their account yet. They will not be included.`);
  }
  return { drawn: await runDraw() };
});

route('POST', '/api/admin/draw-clear', { auth: 'admin' }, () => {
  transaction(() => {
    db.exec('DELETE FROM assignments');
    setSetting('draw_open', '0');
  });
  return { ok: true };
});

// ---------------------------------------------------------------- static files
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
  let p = decodeURIComponent(pathname);
  if (p === '/') p = '/index.html';
  if (!path.extname(p)) p += '.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT + path.sep) || !TYPES[path.extname(file)]) return json(res, 404, { error: 'Not found' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    json(res, 404, { error: 'Not found' });
  }
}

// ---------------------------------------------------------------- server
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  ...(SECURE ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url, 'http://localhost');
  try {
    const r = routes.get(`${req.method} ${url.pathname}`);
    if (!r) {
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/anon/')) fail(404, 'Not found');
      return await serveStatic(req, res, url.pathname);
    }
    const ctx = { req, res, url, body: {} };
    if (req.method !== 'GET') ctx.body = await readJson(req);
    if (!r.anonymous && r.auth) {
      const user = currentUser(req);
      if (!user) fail(401, 'Please log in');
      if ((r.auth === 'active' || r.auth === 'member') && user.status !== 'active') fail(403, 'Please finish setting up your account');
      if (r.auth === 'member' && user.role !== 'member') fail(403, 'Admin accounts don’t take part in the draw');
      if (r.auth === 'new' && user.status !== 'new') fail(409, 'Your account is already set up');
      if (r.auth === 'admin' && (user.role !== 'admin' || user.status !== 'active')) fail(403, 'Admins only');
      ctx.user = user;
    }
    const out = await r.handler(ctx);
    json(res, 200, out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    console.error('Server error:', e.message); // never log request bodies
    json(res, 500, { error: 'Something went wrong' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SSC Year-End Draw running at http://${HOST}:${PORT}`);
});
