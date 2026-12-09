// End-to-end test: starts the real server against a throwaway database and a fake
// Google token endpoint, then exercises sign-in, cards and the admin API.
//   npm test
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomSalt, deriveAuthKey } from '../public/js/crypto-core.js';

const PORT = 3917;
const BASE = `http://localhost:${PORT}`;
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const dir = mkdtempSync(path.join(tmpdir(), 'yearend-test-'));
const DB = path.join(dir, 'test.db');

// ---- fake Google token endpoint: the "code" says which claims to hand back ----
let nextClaims = null;
const tokenServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const p = new URLSearchParams(body);
    const ok = p.get('client_id') === CLIENT_ID && p.get('grant_type') === 'authorization_code'
      && p.get('redirect_uri') === BASE + '/auth/google/callback';
    if (!ok || p.get('code') === 'bad') { res.writeHead(400); return res.end('{"error":"invalid_grant"}'); }
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id_token: `${enc({ alg: 'RS256' })}.${enc(nextClaims)}.sig` }));
  });
});
await new Promise((r) => tokenServer.listen(0, '127.0.0.1', r));
const TOKEN_URL = `http://127.0.0.1:${tokenServer.address().port}/token`;

// ---- seed the database (the server creates the schema on start) ----
const env = {
  ...process.env, DB_PATH: DB, PORT: String(PORT), HOST: '127.0.0.1', PUBLIC_URL: BASE,
  DEFAULT_PASSWORD: 'first-time-pw', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_TOKEN_URL: TOKEN_URL, COOKIE_SECURE: '0', DEV_LOGIN: '1',
};
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/server.js'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
const cleanup = () => { server.kill(); tokenServer.close(); setTimeout(() => rmSync(dir, { recursive: true, force: true }), 300); };

let passed = 0;
const check = async (name, fn) => {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
};

async function req(p, { cookie, body, method, headers = {} } = {}) {
  const r = await fetch(BASE + p, {
    method: method || (body ? 'POST' : 'GET'), redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const cookies = r.headers.getSetCookie();
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  const sid = cookies.find((c) => c.startsWith('sid='));
  return { status: r.status, data, location: r.headers.get('location'), cookies, sid: sid && sid.split(';')[0] };
}

// Full Google flow: /auth/google sets the state cookie, then Google "returns" to the callback.
async function googleSignIn(claimsFor, { next, tamperState } = {}) {
  const start = await req('/auth/google' + (next ? '?next=' + encodeURIComponent(next) : ''));
  assert.equal(start.status, 302);
  const to = new URL(start.location);
  const gAuth = start.cookies.find((c) => c.startsWith('g_auth=')).split(';')[0];
  const state = to.searchParams.get('state');
  nextClaims = {
    iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600,
    nonce: to.searchParams.get('nonce'), email_verified: true, ...claimsFor,
  };
  const cb = `/auth/google/callback?code=${claimsFor.code || 'ok'}&state=${tamperState ? 'x' + state : state}`;
  return req(cb, { cookie: gAuth });
}

try {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const db = new DatabaseSync(DB);
  const ins = db.prepare("INSERT INTO users (email, name, nickname, role) VALUES (?, ?, ?, 'member')");
  ins.run('juan.delacruz@my.cspc.edu.ph', 'Juan Dela Cruz', 'Juan');
  ins.run('maria.santos@my.cspc.edu.ph', 'Maria Santos', 'Mia');
  db.prepare("INSERT INTO users (admin_id, name, nickname, role) VALUES ('ADMIN', 'SSC Admin', 'Admin', 'admin')").run();
  db.close();

  const juan = { email: 'Juan.DelaCruz@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' };
  let juanCookie;

  console.log('Google sign-in');
  await check('start redirects to Google with state, nonce and our callback', async () => {
    const r = await req('/auth/google?next=/decorate');
    const u = new URL(r.location);
    assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(u.searchParams.get('client_id'), CLIENT_ID);
    assert.equal(u.searchParams.get('redirect_uri'), BASE + '/auth/google/callback');
    assert.ok(u.searchParams.get('state') && u.searchParams.get('nonce'));
    assert.match(r.cookies[0], /^g_auth=.*HttpOnly; SameSite=Lax/);
  });
  await check('dev sign-in is off when Google is configured', async () => {
    assert.equal((await req('/auth/dev')).status, 404);
    assert.equal((await req('/auth/dev/login?email=juan.delacruz%40my.cspc.edu.ph')).status, 404);
  });
  await check('wrong state is rejected', async () => {
    const r = await googleSignIn(juan, { tamperState: true });
    assert.equal(r.location, '/signin?error=failed'); assert.ok(!r.sid);
  });
  await check('callback without the state cookie is rejected', async () => {
    const r = await req('/auth/google/callback?code=ok&state=abc');
    assert.equal(r.location, '/signin?error=failed');
  });
  await check('token endpoint error is rejected', async () => {
    assert.equal((await googleSignIn({ ...juan, code: 'bad' })).location, '/signin?error=failed');
  });
  for (const [what, extra] of [
    ['wrong audience', { aud: 'someone-else' }], ['wrong issuer', { iss: 'https://evil.example' }],
    ['expired token', { exp: 1000 }], ['wrong nonce', { nonce: 'nope' }], ['unverified email', { email_verified: false }],
  ]) {
    await check(`${what} is rejected`, async () => {
      const r = await googleSignIn({ ...juan, ...extra });
      assert.equal(r.location, '/signin?error=failed'); assert.ok(!r.sid);
    });
  }
  await check('personal Gmail is refused (domain)', async () => {
    assert.equal((await googleSignIn({ email: 'juan@gmail.com' })).location, '/signin?error=domain');
  });
  await check('school email without a Workspace hd claim is refused', async () => {
    assert.equal((await googleSignIn({ email: 'juan.delacruz@my.cspc.edu.ph' })).location, '/signin?error=domain');
  });
  await check('CSPC account not on the officer list is refused', async () => {
    assert.equal((await googleSignIn({ email: 'random.student@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).location, '/signin?error=notlisted');
  });
  await check('listed officer signs in, goes to /decorate (no card yet)', async () => {
    const r = await googleSignIn(juan);
    assert.equal(r.location, '/decorate'); assert.ok(r.sid);
    assert.ok(r.cookies.some((c) => c.startsWith('g_auth=;')), 'state cookie cleared');
    assert.match(r.cookies.find((c) => c.startsWith('sid=')), /HttpOnly; SameSite=Strict/);
    juanCookie = r.sid;
  });
  await check('next path is kept, outside URLs are not', async () => {
    assert.equal((await googleSignIn(juan, { next: '/decorate#save' })).location, '/decorate#save');
    assert.equal((await googleSignIn(juan, { next: '//evil.example' })).location, '/decorate');
    assert.equal((await googleSignIn(juan, { next: 'https://evil.example' })).location, '/decorate');
    assert.equal((await googleSignIn(juan, { next: '/\\evil.example' })).location, '/decorate');
  });
  await check('/api/me shows the signed-in officer', async () => {
    const { data } = await req('/api/me', { cookie: juanCookie });
    assert.equal(data.me.email, 'juan.delacruz@my.cspc.edu.ph');
    assert.equal(data.me.cardDone, false);
    assert.equal((await req('/api/me')).data.me, null);
  });

  console.log('Cards');
  const design = { card: 'holly', font: 'script', color: 'pine', envelope: 'plaid', seal: 'initial' };
  await check('card needs sign-in', async () => {
    assert.equal((await req('/api/card', { method: 'PUT', body: { nickname: 'J', items: ['x'], design } })).status, 401);
  });
  await check('card validation', async () => {
    const put = (body) => req('/api/card', { cookie: juanCookie, method: 'PUT', body });
    assert.equal((await put({ nickname: '', items: ['x'], design })).status, 400);
    assert.equal((await put({ nickname: 'J', items: [], design })).status, 400);
    assert.equal((await put({ nickname: 'J', items: ['1', '2', '3', '4', '5', '6'], design })).status, 400);
    assert.equal((await put({ nickname: 'J', items: ['x'.repeat(151)], design })).status, 400);
    assert.equal((await put({ nickname: 'J', items: ['x'], design: { ...design, card: 'nope' } })).status, 400);
  });
  await check('save card', async () => {
    const r = await req('/api/card', { cookie: juanCookie, method: 'PUT', body: { nickname: 'Juanito', items: [' Tumbler ', '', 'Book'], notes: 'No peanuts', design } });
    assert.equal(r.status, 200); assert.equal(r.data.me.cardDone, true);
    const card = (await req('/api/card', { cookie: juanCookie })).data;
    assert.deepEqual(card.items, ['Tumbler', 'Book']);
    assert.deepEqual(card.design, design);
  });
  await check('nicknames are unique (ignoring case, accents and spaces)', async () => {
    const mia = (await googleSignIn({ email: 'maria.santos@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).sid;
    const put = (cookie, nickname) => req('/api/card', { cookie, method: 'PUT', body: { nickname, items: ['x'], design } });
    for (const n of ['Juanito', ' juanito ', 'JUÁNITO', 'Juan ito']) assert.equal((await put(mia, n)).status, 409, n);
    assert.equal((await put(mia, '  Mia   Santos ')).data.me.nickname, 'Mia Santos');
    assert.equal((await put(juanCookie, 'juanito')).status, 200, 'your own nickname is fine');
    assert.equal((await put(juanCookie, 'Juanito')).status, 200);
    const d = new DatabaseSync(DB); // put Mia back to "no card yet" for the tests below
    d.prepare("UPDATE users SET wishlist = NULL, design = NULL, wishlist_done = 0, nickname = 'Mia' WHERE email = 'maria.santos@my.cspc.edu.ph'").run();
    d.close();
  });
  await check('public list shows nicknames only', async () => {
    const { data } = await req('/api/wishlists');
    assert.ok(data.partyAt);
    const j = data.people.find((p) => p.nickname === 'Juanito');
    assert.deepEqual(Object.keys(j).sort(), ['design', 'done', 'id', 'items', 'nickname', 'notes']);
    assert.ok(!JSON.stringify(data).includes('@'), 'no emails');
    assert.ok(!JSON.stringify(data).includes('Dela Cruz'), 'no full names');
    const mia = data.people.find((p) => p.nickname === 'Mia');
    assert.equal(mia.done, false); assert.deepEqual(mia.items, []);
    assert.ok(!data.people.some((p) => p.nickname === 'Admin'), 'admins hidden');
  });
  await check('second sign-in goes home (card done)', async () => {
    assert.equal((await googleSignIn(juan)).location, '/');
  });
  await check('removed old routes are gone', async () => {
    for (const p of ['/api/login', '/api/wishlist', '/api/anon/send', '/login.html', '/account.html']) {
      assert.ok([404, 405].includes((await req(p)).status), p);
    }
  });

  console.log('Admin');
  let admin;
  await check('admin first login with the shared password, then sets its own', async () => {
    const r = await req('/api/admin/login', { body: { adminId: 'admin', password: 'first-time-pw' } });
    assert.equal(r.status, 200); admin = r.sid;
    const salt = randomSalt();
    assert.equal((await req('/api/admin/setup', { cookie: admin, body: { salt, authKey: await deriveAuthKey('real-admin-pw', salt) } })).status, 200);
    const pre = (await req('/api/admin/prelogin?id=ADMIN')).data;
    const again = await req('/api/admin/login', { body: { adminId: 'ADMIN', authKey: await deriveAuthKey('real-admin-pw', pre.salt) } });
    assert.equal(again.status, 200); admin = again.sid;
    assert.equal((await req('/api/admin/login', { body: { adminId: 'ADMIN', password: 'first-time-pw' } })).status, 401);
  });
  await check('officers cannot use admin routes', async () => {
    assert.equal((await req('/api/admin/overview', { cookie: juanCookie })).status, 403);
  });
  await check('overview', async () => {
    const { data } = await req('/api/admin/overview', { cookie: admin });
    assert.equal(data.googleReady, true);
    assert.ok(Array.isArray(data.users));
  });
  await check('add officer: only CSPC emails, no duplicates', async () => {
    const add = (email) => req('/api/admin/users', { cookie: admin, body: { email, name: 'New Person', role: 'member' } });
    assert.equal((await add('new.person@my.cspc.edu.ph')).status, 200);
    assert.equal((await add('NEW.PERSON@my.cspc.edu.ph')).status, 409);
    assert.equal((await add('someone@gmail.com')).status, 400);
  });
  await check('CSV import', async () => {
    const csv = 'email,name,role\nana.cruz@my.cspc.edu.ph,Ana Cruz,\nbad@gmail.com,Bad,\nADMIN3,Third Admin,admin\n';
    const { data } = await req('/api/admin/import', { cookie: admin, body: { csv } });
    assert.equal(data.added, 2); assert.equal(data.errors.length, 1);
    const users = (await req('/api/admin/overview', { cookie: admin })).data.users;
    assert.equal(users.find((u) => u.adminId === 'ADMIN3')?.role, 'admin');
    assert.equal(users.find((u) => u.email === 'ana.cruz@my.cspc.edu.ph')?.nickname, 'Ana');
  });
  await check('clear a card', async () => {
    const id = (await req('/api/admin/overview', { cookie: admin })).data.users.find((u) => u.email === 'juan.delacruz@my.cspc.edu.ph').id;
    assert.equal((await req('/api/admin/card-clear', { cookie: admin, body: { id } })).status, 200);
    assert.equal((await req('/api/card', { cookie: juanCookie })).data.done, false);
  });
  await check('remove an officer ends their session', async () => {
    const id = (await req('/api/admin/overview', { cookie: admin })).data.users.find((u) => u.email === 'juan.delacruz@my.cspc.edu.ph').id;
    assert.equal((await req('/api/admin/user-delete', { cookie: admin, body: { id } })).status, 200);
    assert.equal((await req('/api/me', { cookie: juanCookie })).data.me, null);
    assert.equal((await googleSignIn(juan)).location, '/signin?error=notlisted');
  });
  await check('logout', async () => {
    assert.equal((await req('/api/logout', { cookie: admin, method: 'POST' })).status, 415, 'non-JSON POST refused');
    assert.equal((await req('/api/logout', { cookie: admin, body: {} })).status, 200);
    assert.equal((await req('/api/admin/overview', { cookie: admin })).status, 401);
  });
} finally {
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  cleanup();
}
