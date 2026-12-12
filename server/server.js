// SSC Year-End Draw — wishlist cards. Uses only Node.js built-in modules.
//
// The draw itself happens face to face. Here every officer decorates a card with their
// wishlist. Cards are public (nicknames only). Officers sign in with their CSPC Google
// account, and only emails on the officer list are let in. Admins use a password at /admin.
// No request logging, and IP addresses are never stored.

import http from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, getSetting } from './db.js';
import { HttpError, fail, text, adminId, addUser, importCsv, resetUser, EMAIL_DOMAINS } from './users.js';
import { cleanDesign, DEFAULT_DESIGN, tidyNickname, nicknameKey } from '../public/js/designs.js';
import { photosOf, preparePhotos, savePhotos, deletePhotosOf, servePhoto } from './photos.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const SECURE = process.env.COOKIE_SECURE === '1';
const DEFAULT_PASSWORD = process.env.DEFAULT_PASSWORD || '';
const PARTY_AT = process.env.PARTY_AT || '2026-12-19T15:00:00+08:00';
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'; // changed only by tests
const LOOPBACK = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
// Demo/testing only: a fake "pick an account" page instead of Google. Never on a public server.
const DEV_LOGIN = process.env.DEV_LOGIN === '1' && !GOOGLE_CLIENT_ID && LOOPBACK;
const SESSION_MS = 30 * 24 * 3600 * 1000;

if (Number.isNaN(Date.parse(PARTY_AT))) {
  console.error('PARTY_AT in the .env file is not a valid date, e.g. 2026-12-19T15:00:00+08:00');
  process.exit(1);
}
if (DEFAULT_PASSWORD.length < 6) {
  console.error('Please set DEFAULT_PASSWORD (the first-time admin password, at least 6 characters) in the .env file.');
  process.exit(1);
}
if (!GOOGLE_CLIENT_ID && !DEV_LOGIN) {
  console.warn('Google sign-in is not set up (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env). Officers cannot sign in yet.');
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

function fakeSalt(id) {
  return crypto.createHmac('sha256', getSetting('server_secret'))
    .update(`kdf:${id}`).digest().subarray(0, 16).toString('base64url');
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

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

async function readJson(req, maxBytes = 64 * 1024) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    fail(415, 'Expected JSON');
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) fail(413, 'Request too large');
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
  // Strict: never sent on requests started by another site.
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
function parseJson(raw, fallback) {
  try { return JSON.parse(raw) || fallback; } catch { return fallback; }
}
// { items, notes, links }: links[i] is the optional web link for items[i] ('' if none)
const parseWishlist = (raw) => {
  const w = parseJson(raw, { items: [], notes: '' });
  return { items: w.items || [], notes: w.notes || '', links: (w.items || []).map((_, i) => w.links?.[i] || '') };
};

// A shop link for a wishlist item: only ordinary web addresses. "shopee.ph/..." gets https:// added.
function cleanLink(v) {
  let s = typeof v === 'string' ? v.trim() : '';
  if (!s) return '';
  if (s.length > 1000) fail(400, 'That link is too long');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { fail(400, 'One of the links isn’t a web address'); }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname.includes('.') || u.username || u.password) {
    fail(400, 'Links must be web addresses (https://…)');
  }
  return u.href;
}
const parseDesign = (raw) => cleanDesign(parseJson(raw, null)) || { ...DEFAULT_DESIGN };

function meView(u) {
  return {
    id: u.id, email: u.email, adminId: u.admin_id, name: u.name, nickname: u.nickname,
    role: u.role, status: u.status, cardDone: !!u.wishlist_done, nicknameSet: !!u.nickname_set,
  };
}
const userById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

function redirect(res, location, headers = {}) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers });
  res.end();
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Only same-site paths, so the sign-in can't be used to send people elsewhere.
function safeNext(v) {
  const s = String(v || '');
  return /^\/(?![\/\\])[\w\-./#?=&%]*$/.test(s) && s.length <= 200 ? s : null;
}
// A sign-in that didn't work goes back to the sign-in page, which explains why.
const signinError = (reason, next) => '/signin?error=' + reason + (next ? '&next=' + encodeURIComponent(next) : '');
const homeAfterSignIn = (u, next) => next || (u.wishlist_done ? '/' : '/decorate');

function signIn(res, user, next) {
  db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(user.id);
  redirect(res, homeAfterSignIn(user, next), { 'Set-Cookie': [createSession(user.id), authCookie('', 0)] });
}

// ---------------------------------------------------------------- Google sign-in
// Standard OpenID Connect "authorization code" flow. The ID token comes straight from
// Google's token endpoint over HTTPS, so its contents can be trusted without checking
// the signature (OpenID Connect Core 3.1.3.7); we still check who it was issued for.
function authCookie(value, maxAgeSec) {
  // Lax, not Strict: it must survive the redirect back from accounts.google.com.
  return `g_auth=${value}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${SECURE ? '; Secure' : ''}`;
}

const routes = new Map();
const route = (method, p, opts, handler) => routes.set(`${method} ${p}`, { ...opts, handler });

route('GET', '/auth/google', {}, ({ req, res, url }) => {
  const next = safeNext(url.searchParams.get('next'));
  if (DEV_LOGIN) return redirect(res, '/auth/dev' + (next ? '?next=' + encodeURIComponent(next) : ''));
  if (!GOOGLE_CLIENT_ID) return redirect(res, '/signin?error=notconfigured');
  // The callback URL registered with Google uses PUBLIC_URL's host; start there so the cookie matches.
  if (req.headers.host !== new URL(PUBLIC_URL).host) return redirect(res, PUBLIC_URL + req.url);
  const state = crypto.randomBytes(16).toString('base64url');
  const nonce = crypto.randomBytes(16).toString('base64url');
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: PUBLIC_URL + '/auth/google/callback',
    response_type: 'code',
    scope: 'openid email profile',
    state, nonce,
    prompt: 'select_account',
  });
  if (EMAIL_DOMAINS.length === 1) params.set('hd', EMAIL_DOMAINS[0]);
  const cookieVal = [state, nonce, Buffer.from(next || '').toString('base64url')].join('.');
  redirect(res, 'https://accounts.google.com/o/oauth2/v2/auth?' + params, { 'Set-Cookie': authCookie(cookieVal, 600) });
});

route('GET', '/auth/google/callback', {}, async ({ req, res, url }) => {
  const [state, nonce, nextB64] = String(parseCookies(req.headers.cookie).g_auth || '').split('.');
  const next = safeNext(Buffer.from(nextB64 || '', 'base64url').toString('utf8'));
  const failTo = (reason) => redirect(res, signinError(reason, next), { 'Set-Cookie': authCookie('', 0) });
  const code = url.searchParams.get('code');
  if (!state || !code || !safeEqual(state, url.searchParams.get('state') || '')) return failTo('failed');

  let claims;
  try {
    const r = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: PUBLIC_URL + '/auth/google/callback', grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10000),
    });
    const tok = await r.json();
    if (!r.ok || typeof tok.id_token !== 'string') throw new Error('no id_token');
    claims = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return failTo('failed');
  }

  const mail = String(claims.email || '').toLowerCase();
  const domain = mail.split('@')[1];
  const valid = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
    && claims.aud === GOOGLE_CLIENT_ID
    && Number(claims.exp) * 1000 > Date.now() - 60000
    && typeof claims.nonce === 'string' && safeEqual(claims.nonce, nonce || '')
    && claims.email_verified === true;
  if (!valid) return failTo('failed');
  // Must be a school-managed account: the hd claim is only present for Google Workspace accounts.
  if (!EMAIL_DOMAINS.includes(domain) || !EMAIL_DOMAINS.includes(String(claims.hd || ''))) return failTo('domain');

  const user = db.prepare("SELECT * FROM users WHERE email = ? AND role = 'member'").get(mail);
  if (!user) return failTo('notlisted');
  signIn(res, user, next);
});

// --- demo/testing only: pick an officer instead of going to Google ---
if (DEV_LOGIN) {
  route('GET', '/auth/dev', {}, ({ res, url }) => {
    const next = safeNext(url.searchParams.get('next')) || '';
    const people = db.prepare("SELECT email, nickname, name FROM users WHERE role = 'member' ORDER BY name").all();
    const links = people.map((p) =>
      `<a class="devpick" href="/auth/dev/login?email=${encodeURIComponent(p.email)}&amp;next=${encodeURIComponent(next)}">` +
      `<b>${esc(p.name)}</b><span>${esc(p.email)}</span></a>`).join('');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo sign-in</title><link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/style.css"></head>
<body class="page page-signin"><div class="backdrop flow-sky" aria-hidden="true"><span class="moon"></span></div><div class="backdrop flow-land" aria-hidden="true"></div>
<main class="signin-wrap"><section class="signin-card"><span class="signin-badge" aria-hidden="true"></span>
<p class="eyebrow">Demo only</p><h1 class="signin-h">Choose an account</h1><p class="signin-sub">On the real site this is Google’s account chooser. Pick an officer:</p>
<div class="devsheet">${links}<a class="devpick" href="/auth/dev/login?email=someone.else%40gmail.com&amp;next=${encodeURIComponent(next)}"><b>Someone not on the list</b><span>someone.else@gmail.com</span></a></div>
</section></main></body></html>`);
  });
  route('GET', '/auth/dev/login', {}, ({ res, url }) => {
    const mail = String(url.searchParams.get('email') || '').toLowerCase();
    const user = db.prepare("SELECT * FROM users WHERE email = ? AND role = 'member'").get(mail);
    if (!user) return redirect(res, signinError('notlisted', safeNext(url.searchParams.get('next'))));
    signIn(res, user, safeNext(url.searchParams.get('next')));
  });
}

// ---------------------------------------------------------------- API
// Everyone's cards, for the public page: nicknames only.
// Background music for the home page: every audio file in public/audio, in name order.
const AUDIO_TYPES = ['.mp3', '.m4a', '.ogg', '.opus', '.wav'];
async function musicTracks() {
  try {
    return (await readdir(path.join(ROOT, 'audio')))
      .filter((f) => AUDIO_TYPES.includes(path.extname(f).toLowerCase()) && !f.startsWith('.'))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((f) => '/audio/' + encodeURIComponent(f));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- live updates
// Open pages keep one Server-Sent Events stream. When cards or comments change, every page gets a
// short note (only what changed: 'cards', or 'comments' with the card's id, never any content) and
// fetches what it needs again. The browser reconnects by itself after a dropped connection.
const streams = new Set();
const MAX_STREAMS = 2000;
route('GET', '/api/events', {}, ({ req, res }) => {
  if (streams.size >= MAX_STREAMS) fail(503, 'Too many open pages');
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 4000\n\n');
  streams.add(res);
  const drop = () => streams.delete(res);
  req.on('close', drop);
  res.on('error', drop);
});
// a comment line now and then keeps proxies and phones from closing a quiet connection
setInterval(() => { for (const s of streams) s.write(': ping\n\n'); }, 25_000).unref();
function notify(type, data = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const s of streams) s.write(msg);
}

route('GET', '/api/music', {}, async () => ({ music: await musicTracks() }));

route('GET', '/api/wishlists', {}, async () => {
  const photos = new Map();
  for (const p of db.prepare('SELECT id, user_id, caption FROM photos ORDER BY user_id, position').all()) {
    if (!photos.has(p.user_id)) photos.set(p.user_id, []);
    photos.get(p.user_id).push({ url: `/photos/${p.id}.jpg`, caption: p.caption });
  }
  return {
  partyAt: PARTY_AT,
  music: await musicTracks(),
  people: db.prepare(`SELECT id, nickname, nickname_set, wishlist, design, wishlist_done,
                        (SELECT COUNT(*) FROM comments c WHERE c.card_id = users.id) AS comments
                      FROM users WHERE role = 'member' ORDER BY nickname COLLATE NOCASE, id`).all()
    .map((r) => ({
      id: r.id, nickname: r.nickname, done: !!r.wishlist_done, comments: r.wishlist_done ? r.comments : 0,
      named: !!(r.wishlist_done || r.nickname_set), // a chosen nickname (others are just first names)
      ...(r.wishlist_done ? parseWishlist(r.wishlist) : { items: [], notes: '', links: [] }),
      photos: r.wishlist_done ? photos.get(r.id) || [] : [],
      design: parseDesign(r.design),
    })),
  };
});

route('GET', '/api/me', { auth: 'optional' }, ({ user }) => ({ me: user ? meView(user) : null }));

route('POST', '/api/logout', {}, ({ req, res }) => {
  const tok = parseCookies(req.headers.cookie).sid;
  if (tok) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(tok).toString('base64url'));
  res.setHeader('Set-Cookie', sessionCookie('', 0));
  return { ok: true };
});

route('GET', '/api/card', { auth: 'member' }, ({ user }) => ({
  nickname: user.nickname, ...parseWishlist(user.wishlist), design: parseDesign(user.design), done: !!user.wishlist_done,
  photos: photosOf(user.id),
}));

// Nicknames are unique among chosen ones (on a card, or picked before commenting). Until then an
// officer's nickname is just their first name, which doesn't count.
function checkNickname(nickname, userId) {
  if (!nickname) fail(400, 'Nickname is required');
  const key = nicknameKey(nickname);
  const taken = db.prepare("SELECT nickname FROM users WHERE role = 'member' AND (wishlist_done = 1 OR nickname_set = 1) AND id != ?")
    .all(userId).some((r) => nicknameKey(r.nickname) === key);
  if (taken) fail(409, `Someone already uses the nickname “${nickname}”. Please choose another one.`);
}

// Choose a nickname without making a card yet (needed to comment).
route('PUT', '/api/nickname', { auth: 'member' }, ({ user, body }) => {
  const nickname = tidyNickname(text(body.nickname, { max: 30, min: 1, name: 'Nickname' }));
  checkNickname(nickname, user.id);
  db.prepare('UPDATE users SET nickname = ?, nickname_set = 1 WHERE id = ?').run(nickname, user.id);
  notify('comments', { card: null }); // their name on comments anywhere
  return { me: meView(userById(user.id)) };
});

// ---------------------------------------------------------------- comments
// Every finished card has a thread: comments, each with replies (one level). Anyone can read them,
// like the cards; signed-in officers with a chosen nickname can write. Authors delete their own,
// admins delete any.
const commentLimit = limiter(30, 10 * 60 * 1000); // per officer
const doneCard = (id) => db.prepare("SELECT id FROM users WHERE id = ? AND role = 'member' AND wishlist_done = 1").get(Number(id));

// Reactions: one per officer per comment, from a small set. The client shows them as emoji.
const REACTIONS = ['heart', 'haha', 'wow', 'sad', 'like', 'gift'];
const reactLimit = limiter(120, 10 * 60 * 1000);
// { commentId: [{ kind, count, names, mine }] } for the given comments, in the order of REACTIONS
function reactionsFor(where, arg, userId) {
  const out = {};
  const rows = db.prepare(`SELECT r.comment_id, r.kind, r.user_id, u.nickname FROM reactions r
    JOIN comments c ON c.id = r.comment_id JOIN users u ON u.id = r.user_id WHERE ${where} ORDER BY r.created`).all(arg);
  for (const r of rows) {
    const list = (out[r.comment_id] ??= []);
    let g = list.find((x) => x.kind === r.kind);
    if (!g) list.push(g = { kind: r.kind, count: 0, names: [], mine: false });
    g.count++; g.names.push(r.nickname); if (r.user_id === userId) g.mine = true;
  }
  for (const k in out) out[k].sort((a, b) => REACTIONS.indexOf(a.kind) - REACTIONS.indexOf(b.kind));
  return out;
}

route('GET', '/api/comments', { auth: 'optional' }, ({ user, url }) => {
  const card = doneCard(url.searchParams.get('card'));
  if (!card) fail(404, 'This card is not available');
  const isAdmin = user?.role === 'admin';
  const isActiveAdmin = isAdmin && user.status === 'active';
  const reactions = reactionsFor('c.card_id = ?', card.id, user?.id);
  const comments = db.prepare(`SELECT c.id, c.parent_id, c.author_id, c.body, c.created, c.anonymous, u.nickname, u.design, u.wishlist_done
    FROM comments c JOIN users u ON u.id = c.author_id WHERE c.card_id = ? ORDER BY c.id`).all(card.id)
    .map((c) => ({
      id: c.id, parent: c.parent_id, body: c.body, at: c.created, anonymous: !!c.anonymous,
      ...(c.anonymous ? {
        // nothing that could tell who wrote it, except to the author (mine) and to admins
        author: 'Anonymous', style: null, byOwner: false,
        ...(isActiveAdmin ? { realAuthor: c.nickname } : {}),
      } : {
        author: c.nickname,
        // the nickname's font and colour from the author's card (none yet: shown plain)
        style: c.wishlist_done ? (({ font, color }) => ({ font, color }))(parseDesign(c.design)) : null,
        byOwner: c.author_id === card.id,
      }),
      mine: c.author_id === user?.id,
      canDelete: c.author_id === user?.id || isAdmin,
      reactions: reactions[c.id] || [],
    }));
  return { comments };
});

route('POST', '/api/comments', { auth: 'member' }, ({ user, body }) => {
  if (!user.nickname_set) fail(409, 'Choose your nickname first');
  const card = doneCard(body.card);
  if (!card) fail(404, 'This card is not available');
  const text_ = text(body.body, { max: 500, min: 1, name: 'Comment' });
  let parent = null;
  if (body.parent != null) {
    const p = db.prepare('SELECT id, parent_id FROM comments WHERE id = ? AND card_id = ?').get(Number(body.parent), card.id);
    if (!p) fail(404, 'That comment was deleted');
    parent = p.parent_id ?? p.id; // a reply to a reply joins the same thread
  }
  if (!commentLimit(user.id)) fail(429, 'You’re commenting very fast. Please wait a few minutes.');
  const anonymous = body.anonymous === true && card.id !== user.id ? 1 : 0; // on your own card it would be obvious anyway
  db.prepare('INSERT INTO comments (card_id, author_id, parent_id, body, created, anonymous) VALUES (?, ?, ?, ?, ?, ?)')
    .run(card.id, user.id, parent, text_, Date.now(), anonymous);
  notify('comments', { card: card.id });
  return { ok: true };
});

// React to a comment: the same reaction again (or kind: null) takes it back; another replaces it.
route('POST', '/api/comments/react', { auth: 'member' }, ({ user, body }) => {
  if (!user.nickname_set) fail(409, 'Choose your nickname first');
  const c = db.prepare('SELECT id, card_id FROM comments WHERE id = ?').get(Number(body.id));
  if (!c || !doneCard(c.card_id)) fail(404, 'That comment was deleted');
  const kind = body.kind ?? null;
  if (kind !== null && !REACTIONS.includes(kind)) fail(400, 'Unknown reaction');
  if (!reactLimit(user.id)) fail(429, 'You’re reacting very fast. Please wait a few minutes.');
  const had = db.prepare('SELECT kind FROM reactions WHERE comment_id = ? AND user_id = ?').get(c.id, user.id)?.kind;
  if (kind === null || kind === had) {
    db.prepare('DELETE FROM reactions WHERE comment_id = ? AND user_id = ?').run(c.id, user.id);
  } else {
    db.prepare(`INSERT INTO reactions (comment_id, user_id, kind, created) VALUES (?, ?, ?, ?)
      ON CONFLICT (comment_id, user_id) DO UPDATE SET kind = excluded.kind, created = excluded.created`).run(c.id, user.id, kind, Date.now());
  }
  notify('comments', { card: c.card_id });
  return { reactions: reactionsFor('r.comment_id = ?', c.id, user.id)[c.id] || [] };
});

route('POST', '/api/comments/delete', { auth: 'optional' }, ({ user, body }) => {
  if (!user) fail(401, 'Please sign in');
  const c = db.prepare('SELECT id, author_id, card_id FROM comments WHERE id = ?').get(Number(body.id));
  if (!c) return { ok: true }; // already gone
  const isAdmin = user.role === 'admin' && user.status === 'active';
  if (c.author_id !== user.id && !isAdmin) fail(403, 'You can only delete your own comments');
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id); // its replies go with it
  notify('comments', { card: c.card_id });
  return { ok: true };
});

route('PUT', '/api/card', { auth: 'member', maxBody: 6 * 1024 * 1024 }, ({ user, body }) => { // photos make it big
  const nickname = tidyNickname(text(body.nickname, { max: 30, min: 1, name: 'Nickname' }));
  checkNickname(nickname, user.id);
  if (!Array.isArray(body.items)) fail(400, 'Missing wishlist items');
  // items and their links, dropping empty rows (a link without an item goes too)
  const rows = body.items.map((s, i) => ({ text: typeof s === 'string' ? s.trim() : '', link: Array.isArray(body.links) ? body.links[i] : '' }))
    .filter((r) => r.text);
  if (rows.length < 1 || rows.length > 5) fail(400, 'Add 1 to 5 wishlist items');
  const items = rows.map((r) => r.text);
  const links = rows.map((r) => cleanLink(r.link));
  items.forEach((s) => s.length > 150 && fail(400, 'Each item must be 150 characters or less'));
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : '';
  const design = cleanDesign(body.design);
  if (!design) fail(400, 'Unknown card design');
  const photos = preparePhotos(user.id, body.photos); // checked before anything is saved
  db.prepare('UPDATE users SET nickname = ?, nickname_set = 1, wishlist = ?, design = ?, wishlist_done = 1 WHERE id = ?')
    .run(nickname, JSON.stringify({ items, notes, links }), JSON.stringify(design), user.id);
  savePhotos(user.id, photos);
  notify('cards');
  notify('comments', { card: null }); // their nickname and its style show on their comments
  return { me: meView(userById(user.id)) };
});

// --- admin login (password; the first time with the shared DEFAULT_PASSWORD) ---
route('GET', '/api/admin/prelogin', {}, ({ url }) => {
  const aid = adminId(url.searchParams.get('id'));
  const u = db.prepare("SELECT status, kdf_salt FROM users WHERE admin_id = ? AND role = 'admin'").get(aid);
  if (u && u.status === 'new') return { setup: false };
  return { setup: true, salt: u?.kdf_salt || fakeSalt(aid) };
});

route('POST', '/api/admin/login', {}, ({ body, res }) => {
  const aid = adminId(body.adminId);
  if (!adminLoginLimit(aid)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  const u = db.prepare("SELECT * FROM users WHERE admin_id = ? AND role = 'admin'").get(aid);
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
  if (!adminLoginLimit(user.admin_id)) fail(429, 'Too many attempts. Please wait 15 minutes.');
  if (!verifySecret(String(body.currentAuthKey ?? ''), user.auth_hash)) fail(401, 'Current password is wrong');
  const salt = token(body.newSalt, B64, 64, 'salt');
  const authKey = token(body.newAuthKey, B64, 64, 'key');
  db.prepare('UPDATE users SET kdf_salt = ?, auth_hash = ? WHERE id = ?').run(salt, hashSecret(authKey), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  res.setHeader('Set-Cookie', createSession(user.id));
  return { ok: true };
});

// --- admin ---
route('GET', '/api/admin/overview', { auth: 'admin' }, () => ({
  users: db.prepare(`SELECT id, email, admin_id, name, nickname, role, status, wishlist_done FROM users
                     ORDER BY name COLLATE NOCASE`).all()
    .map((u) => ({
      id: u.id, email: u.email, adminId: u.admin_id, name: u.name, nickname: u.nickname, role: u.role,
      status: u.status, cardDone: !!u.wishlist_done,
    })),
  googleReady: !!GOOGLE_CLIENT_ID,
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

// Clears a member's card (e.g. someone wrote something inappropriate).
route('POST', '/api/admin/card-clear', { auth: 'admin' }, ({ body }) => {
  db.prepare("UPDATE users SET wishlist = NULL, design = NULL, wishlist_done = 0 WHERE id = ? AND role = 'member'")
    .run(Number(body.id));
  db.prepare('DELETE FROM comments WHERE card_id = ?').run(Number(body.id)); // its comments go too
  deletePhotosOf(Number(body.id)); // and its photos
  notify('cards');
  notify('comments', { card: Number(body.id) });
  return { ok: true };
});

route('POST', '/api/admin/user-delete', { auth: 'admin' }, ({ user, body }) => {
  const id = Number(body.id);
  if (id === user.id) fail(400, "You can't delete your own account");
  deletePhotosOf(id); // the files; the rows would go with the user anyway
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  notify('cards');
  notify('comments', { card: null }); // their comments anywhere went with them
  return { ok: true };
});

// ---------------------------------------------------------------- static files
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.otf': 'font/otf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
  let p = decodeURIComponent(pathname);
  if (p === '/') p = '/index.html';
  if (!path.extname(p)) p += '.html';
  const file = path.resolve(ROOT, '.' + p);
  const ext = path.extname(file).toLowerCase();
  if (!file.startsWith(ROOT + path.sep) || !TYPES[ext]) return json(res, 404, { error: 'Not found' });
  if (AUDIO_TYPES.includes(ext)) return serveAudio(req, res, file, TYPES[ext]);
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    json(res, 404, { error: 'Not found' });
  }
}

// Audio is streamed, with Range support so browsers can seek and loop it.
async function serveAudio(req, res, file, type) {
  let size;
  try { size = (await stat(file)).size; } catch { return json(res, 404, { error: 'Not found' }); }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    else start = Math.max(0, size - Number(m[2]));
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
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
      if (url.pathname.startsWith('/photos/') && req.method === 'GET') return servePhoto(res, url.pathname);
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) fail(404, 'Not found');
      return await serveStatic(req, res, url.pathname);
    }
    const ctx = { req, res, url, body: {} };
    if (req.method !== 'GET') ctx.body = await readJson(req, r.maxBody);
    if (r.auth) {
      const user = currentUser(req);
      if (r.auth !== 'optional') {
        if (!user) fail(401, 'Please sign in');
        if (r.auth === 'member' && user.role !== 'member') fail(403, 'Admin accounts don’t have a card');
        if (r.auth === 'admin' && (user.role !== 'admin' || user.status !== 'active')) fail(403, 'Admins only');
        if (r.auth === 'admin-new' && (user.role !== 'admin' || user.status !== 'new')) fail(409, 'This admin account is already set up');
      }
      ctx.user = user;
    }
    const out = await r.handler(ctx);
    if (!res.writableEnded && !res.headersSent) json(res, 200, out ?? { ok: true }); // (a stream has sent its own)
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e instanceof HttpError) return json(res, e.status, { error: e.message });
    console.error('Server error:', e.message); // never log request bodies
    json(res, 500, { error: 'Something went wrong' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SSC Wishlist 2026 running at http://${HOST}:${PORT}` + (DEV_LOGIN ? '  (demo sign-in, not Google)' : ''));
});
