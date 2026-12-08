// SSC Year-End Draw — wishlist site. Uses only Node.js built-in modules.
//
// The draw itself happens face to face; this site is where everyone shares a wishlist.
// Wishlists are readable by anyone with the link. Members log in with their student
// number only (to edit their own wishlist). Admins log in with a password at /admin.
// No request logging, and IP addresses are never stored (only kept in memory for rate limits).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, getSetting } from './db.js';
import { HttpError, fail, text, studentId, addUser, importCsv, resetUser } from './users.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const SECURE = process.env.COOKIE_SECURE === '1';
const DEFAULT_PASSWORD = process.env.DEFAULT_PASSWORD || '';
const PARTY_AT = process.env.PARTY_AT || '2026-12-19T18:00:00+08:00';
const SESSION_MS = 30 * 24 * 3600 * 1000;

if (Number.isNaN(Date.parse(PARTY_AT))) {
  console.error('PARTY_AT in the .env file is not a valid date, e.g. 2026-12-19T18:00:00+08:00');
  process.exit(1);
}
if (DEFAULT_PASSWORD.length < 6) {
  console.error('Please set DEFAULT_PASSWORD (the first-time admin password, at least 6 characters) in the .env file.');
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

function fakeSalt(studentId) {
  return crypto.createHmac('sha256', getSetting('server_secret'))
    .update(`kdf:${studentId}`).digest().subarray(0, 16).toString('base64url');
}

const B64 = /^[A-Za-z0-9_-]+$/;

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
const adminLoginLimit = limiter(10, 15 * 60 * 1000);   // per admin ID
const memberLoginLimit = limiter(30, 15 * 60 * 1000);  // per IP, slows down guessing student numbers

// Behind Caddy every request comes from 127.0.0.1; Caddy appends the real address
// as the last X-Forwarded-For entry. Used only for the in-memory rate limit.
function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  const fwd = req.headers['x-forwarded-for'];
  if (fwd && /^(::ffff:)?127\.|^::1$/.test(remote)) return String(fwd).split(',').pop().trim();
  return remote;
}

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
function meView(u) {
  return {
    id: u.id, studentId: u.student_id, name: u.name, nickname: u.nickname,
    role: u.role, status: u.status, wishlistDone: !!u.wishlist_done,
  };
}
function parseWishlist(raw) {
  try { return JSON.parse(raw) || { items: [], notes: '' }; } catch { return { items: [], notes: '' }; }
}
const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

// ---------------------------------------------------------------- routes
const routes = new Map();
const route = (method, p, opts, handler) => routes.set(`${method} ${p}`, { ...opts, handler });

// --- public: everyone's wishlists (no login needed) ---
route('GET', '/api/wishlists', {}, () => ({
  partyAt: PARTY_AT,
  // Nicknames only: full names and student numbers are not public.
  people: db.prepare(`SELECT id, nickname, wishlist, wishlist_done FROM users
                      WHERE role = 'member' ORDER BY nickname COLLATE NOCASE, id`).all()
    .map((r) => ({
      id: r.id, nickname: r.nickname, done: !!r.wishlist_done,
      ...(r.wishlist_done ? parseWishlist(r.wishlist) : { items: [], notes: '' }),
    })),
}));

// Who is logged in on this browser (null if nobody).
route('GET', '/api/me', { auth: 'optional' }, ({ user }) => ({ me: user ? meView(user) : null }));

// --- member login: student number only ---
route('POST', '/api/login', {}, ({ req, body, res }) => {
  const ip = clientIp(req);
  if (!memberLoginLimit(ip)) fail(429, 'Too many tries. Please wait 15 minutes.');
  const sid = studentId(body.studentId);
  const u = db.prepare("SELECT * FROM users WHERE student_id = ? AND role = 'member'").get(sid);
  if (!u) fail(401, 'That student number isn’t on the council list. Check it, or message the admin.');
  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(u.id);
  res.setHeader('Set-Cookie', createSession(u.id));
  return { me: meView(userById(u.id)) };
});

route('POST', '/api/logout', {}, ({ req, res }) => {
  const tok = parseCookies(req.headers.cookie).sid;
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(tok).toString('base64url'));
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  return { ok: true };
});

// --- admin login (password; the first time with the shared DEFAULT_PASSWORD) ---
route('GET', '/api/admin/prelogin', {}, ({ url }) => {
  const sid = studentId(url.searchParams.get('id'));
  const u = db.prepare("SELECT status, kdf_salt FROM users WHERE student_id = ? AND role = 'admin'").get(sid);
  if (u && u.status === 'new') return { setup: false };
  return { setup: true, salt: u?.kdf_salt || fakeSalt(sid) };
});

route('POST', '/api/admin/login', {}, ({ body, res }) => {
  const sid = studentId(body.studentId);
  if (!adminLoginLimit(sid)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  const u = db.prepare("SELECT * FROM users WHERE student_id = ? AND role = 'admin'").get(sid);
  const bad = () => fail(401, 'Wrong admin ID or password');
  if (!u) bad();
  if (u.status === 'new') {
    if (typeof body.password !== 'string' || !safeEqual(body.password, DEFAULT_PASSWORD)) bad();
  } else {
    if (typeof body.authKey !== 'string' || !verifySecret(body.authKey, u.auth_hash)) bad();
  }
  res.setHeader('Set-Cookie', createSession(u.id));
  return { me: meView(u) };
});

route('POST', '/api/admin/setup', { auth: 'admin-new' }, ({ user, body }) => {
  const salt = token(body.salt, B64, 64, 'salt');
  const authKey = token(body.authKey, B64, 64, 'key');
  db.prepare(`UPDATE users SET kdf_salt = ?, auth_hash = ?, status = 'active' WHERE id = ? AND status = 'new'`)
    .run(salt, hashSecret(authKey), user.id);
  return { me: meView(userById(user.id)) };
});

route('POST', '/api/admin/password', { auth: 'admin' }, ({ user, body, res }) => {
  if (!adminLoginLimit(user.student_id)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  if (!verifySecret(String(body.currentAuthKey ?? ''), user.auth_hash)) fail(401, 'Current password is wrong');
  const salt = token(body.newSalt, B64, 64, 'salt');
  const authKey = token(body.newAuthKey, B64, 64, 'key');
  db.prepare('UPDATE users SET kdf_salt = ?, auth_hash = ? WHERE id = ?').run(salt, hashSecret(authKey), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  res.setHeader('Set-Cookie', createSession(user.id));
  return { ok: true };
});

// --- my account (members) ---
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

route('PUT', '/api/nickname', { auth: 'member' }, ({ user, body }) => {
  const nickname = text(body.nickname, { max: 30, min: 1, name: 'Nickname' });
  db.prepare('UPDATE users SET nickname = ? WHERE id = ?').run(nickname, user.id);
  return { me: meView(userById(user.id)) };
});

// --- admin ---
route('GET', '/api/admin/overview', { auth: 'admin' }, () => ({
  users: db.prepare(`SELECT id, student_id, name, nickname, role, status, wishlist_done FROM users
                     ORDER BY name COLLATE NOCASE`).all()
    .map((u) => ({
      id: u.id, studentId: u.student_id, name: u.name, nickname: u.nickname, role: u.role,
      status: u.status, wishlistDone: !!u.wishlist_done,
    })),
}));

route('POST', '/api/admin/users', { auth: 'admin' }, ({ body }) => {
  addUser(body);
  return { ok: true };
});

route('POST', '/api/admin/import', { auth: 'admin' }, ({ body }) =>
  importCsv(text(body.csv, { max: 50000, min: 1, name: 'CSV' })));

// Puts an admin account back on the shared first-time password.
route('POST', '/api/admin/user-reset', { auth: 'admin' }, ({ user, body }) => {
  const id = Number(body.id);
  if (id === user.id) fail(400, 'Use “Change my admin password” for your own account');
  const target = userById(id);
  if (!target || target.role !== 'admin') fail(400, 'Only admin accounts have a password to reset');
  resetUser(id);
  return { ok: true };
});

// Clears a member's wishlist (e.g. someone wrote something inappropriate).
route('POST', '/api/admin/wishlist-clear', { auth: 'admin' }, ({ body }) => {
  db.prepare("UPDATE users SET wishlist = NULL, wishlist_done = 0 WHERE id = ? AND role = 'member'").run(Number(body.id));
  return { ok: true };
});

route('POST', '/api/admin/user-delete', { auth: 'admin' }, ({ user, body }) => {
  const id = Number(body.id);
  if (id === user.id) fail(400, "You can't delete your own account");
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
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
  'X-Robots-Tag': 'noindex, nofollow',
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
      if (url.pathname.startsWith('/api/')) fail(404, 'Not found');
      return await serveStatic(req, res, url.pathname);
    }
    const ctx = { req, res, url, body: {} };
    if (req.method !== 'GET') ctx.body = await readJson(req);
    if (r.auth) {
      const user = currentUser(req);
      if (r.auth !== 'optional') {
        if (!user) fail(401, 'Please log in');
        if (r.auth === 'member' && user.role !== 'member') fail(403, 'Admin accounts don’t have a wishlist');
        if (r.auth === 'admin' && (user.role !== 'admin' || user.status !== 'active')) fail(403, 'Admins only');
        if (r.auth === 'admin-new' && (user.role !== 'admin' || user.status !== 'new')) fail(409, 'This admin account is already set up');
      }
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
