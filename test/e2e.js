// End-to-end test: starts the real server against a throwaway database and a fake
// Google token endpoint, then exercises sign-in, cards and the admin API.
//   npm test
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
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
    d.prepare("UPDATE users SET wishlist = NULL, design = NULL, wishlist_done = 0, nickname_set = 0, nickname = 'Mia' WHERE email = 'maria.santos@my.cspc.edu.ph'").run();
    d.close();
  });
  await check('public list shows nicknames only', async () => {
    const { data } = await req('/api/wishlists');
    assert.ok(data.partyAt);
    const j = data.people.find((p) => p.nickname === 'Juanito');
    assert.deepEqual(Object.keys(j).sort(), ['comments', 'design', 'done', 'id', 'items', 'links', 'named', 'nickname', 'notes', 'photos']);
    assert.ok(!JSON.stringify(data).includes('@'), 'no emails');
    assert.ok(!JSON.stringify(data).includes('Dela Cruz'), 'no full names');
    const mia = data.people.find((p) => p.nickname === 'Mia');
    assert.equal(mia.done, false); assert.deepEqual(mia.items, []);
    assert.ok(!data.people.some((p) => p.nickname === 'Admin'), 'admins hidden');
  });
  await check('shop links: one per item, checked and tidied', async () => {
    const put = (items, links) => req('/api/card', { cookie: juanCookie, method: 'PUT', body: { nickname: 'Juanito', items, links, design } });
    assert.equal((await put(['Tumbler', 'Book'], ['javascript:alert(1)', ''])).status, 400, 'only web links');
    assert.equal((await put(['Tumbler', 'Book'], ['https://user:pw@shop.ph/x', ''])).status, 400, 'no passwords in links');
    assert.equal((await put(['Tumbler', 'Book'], ['localhost', ''])).status, 400, 'needs a real host');
    assert.equal((await put(['Tumbler', '', 'Book'], ['shopee.ph/tumbler', 'https://lost.ph', ''])).status, 200);
    const card = (await req('/api/card', { cookie: juanCookie })).data;
    assert.deepEqual(card.items, ['Tumbler', 'Book'], 'empty items dropped');
    assert.deepEqual(card.links, ['https://shopee.ph/tumbler', ''], 'links stay with their item');
    const j = (await req('/api/wishlists')).data.people.find((p) => p.nickname === 'Juanito');
    assert.deepEqual(j.links, ['https://shopee.ph/tumbler', '']);
  });
  await check('photos: JPEG only, metadata removed, up to 4, replaced and removed', async () => {
    const seg = (m, bytes) => Buffer.concat([Buffer.from([0xff, m, 0, bytes.length + 2]), Buffer.from(bytes)]);
    const gps = Buffer.from('Exif\0\0GPS 13.6N 123.2E');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from('JFIF\0')), seg(0xe1, gps), seg(0xfe, Buffer.from('hi')),
      Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9])]);
    const data = 'data:image/jpeg;base64,' + jpeg.toString('base64');
    const put = (photos) => req('/api/card', { cookie: juanCookie, method: 'PUT', body: { nickname: 'Juanito', items: ['Tumbler', 'Book'], design, photos } });
    assert.equal((await put([{ data: 'data:image/png;base64,iVBORw0KGgo=' }])).status, 400, 'PNG refused');
    assert.equal((await put([{ data: 'data:image/jpeg;base64,' + Buffer.from('not a jpeg').toString('base64') }])).status, 400);
    assert.equal((await put(Array(5).fill({ data }))).status, 400, 'five is too many');
    assert.equal((await put([{ data, caption: '  Blue   one ' }, { data, caption: 'x'.repeat(80) }])).status, 200);
    let photos = (await req('/api/card', { cookie: juanCookie })).data.photos;
    assert.equal(photos.length, 2);
    assert.equal(photos[0].caption, 'Blue one'); assert.equal(photos[1].caption.length, 60);
    const r = await fetch(BASE + photos[0].url);
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg');
    const got = Buffer.from(await r.arrayBuffer());
    assert.ok(!got.includes(gps) && !got.includes('hi'), 'Exif and comments removed');
    assert.ok(got.includes('JFIF'), 'JFIF kept');
    const pub = (await req('/api/wishlists')).data.people.find((p) => p.nickname === 'Juanito').photos;
    assert.deepEqual(pub.map((p) => p.url), photos.map((p) => p.url));
    assert.ok(!('id' in pub[0]));
    assert.equal((await req('/photos/' + 'A'.repeat(22) + '.jpg')).status, 404, 'unknown photo');
    assert.equal((await req('/photos/../test.db')).status, 404);
    // keep the second (new caption), drop the first; saving without a photo list keeps them
    const [first, second] = photos.map((p) => p.id);
    assert.equal((await put([{ id: second, caption: 'Only one' }])).status, 200);
    photos = (await req('/api/card', { cookie: juanCookie })).data.photos;
    assert.deepEqual(photos.map((p) => [p.id, p.caption]), [[second, 'Only one']]);
    assert.ok(!existsSync(path.join(dir, 'photos', first + '.jpg')), 'removed photo file deleted');
    assert.equal((await req('/photos/' + first + '.jpg')).status, 404);
    assert.equal((await put(undefined)).status, 200);
    assert.equal((await req('/api/card', { cookie: juanCookie })).data.photos.length, 1, 'kept when not sent');
    const mia = (await googleSignIn({ email: 'maria.santos@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).sid;
    const miaPut = await req('/api/card', { cookie: mia, method: 'PUT', body: { nickname: 'Mia', items: ['x'], design, photos: [{ id: second }] } });
    assert.equal(miaPut.status, 400, "can't take someone else's photo");
    assert.equal(readdirSync(path.join(dir, 'photos')).length, 1);
  });
  await check('comments: threads, nickname first, delete own', async () => {
    const juanId = (await req('/api/me', { cookie: juanCookie })).data.me.id;
    const mia = (await googleSignIn({ email: 'maria.santos@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).sid;
    const miaMe = (await req('/api/me', { cookie: mia })).data.me;
    const post = (cookie, body, parent = null, card = juanId) => req('/api/comments', { cookie, method: 'POST', body: { card, body, parent } });
    const list = async (cookie) => (await req(`/api/comments?card=${juanId}`, { cookie })).data.comments;
    assert.deepEqual(await list(), [], 'anyone can read; none yet');
    assert.equal((await post(null, 'hi')).status, 401);
    assert.equal(miaMe.nicknameSet, false);
    assert.equal((await post(mia, 'hi')).status, 409, 'nickname first');
    const nick = (n) => req('/api/nickname', { cookie: mia, method: 'PUT', body: { nickname: n } });
    assert.equal((await nick('juanito')).status, 409, 'taken by a card');
    assert.equal((await nick(' Mimi ')).data.me.nickname, 'Mimi');
    assert.equal((await post(mia, '')).status, 400);
    assert.equal((await post(mia, 'x'.repeat(501))).status, 400);
    assert.equal((await post(mia, 'What size?', null, miaMe.id)).status, 404, 'no thread on a card that is not done');
    assert.equal((await post(mia, 'What size tumbler?')).status, 200);
    const top = (await list())[0];
    assert.equal((await post(juanCookie, '500 ml please', top.id)).status, 200);
    const reply = (await list()).find((c) => c.parent);
    assert.equal((await post(mia, 'Got it', reply.id)).status, 200, 'reply to a reply');
    const all = await list(juanCookie);
    assert.deepEqual(all.map((c) => [c.author, c.parent === null ? null : 'top']), [['Mimi', null], ['Juanito', 'top'], ['Mimi', 'top']]);
    assert.ok(all.every((c) => c.parent === null || c.parent === top.id), 'one level only');
    assert.deepEqual(all[1].style, { font: design.font, color: design.color }, 'card nickname style');
    assert.equal(all[0].style, null, 'no card yet: plain name');
    assert.equal(all[1].byOwner, true); assert.equal(all[1].mine, true); assert.equal(all[0].canDelete, false);
    assert.ok(!JSON.stringify(all).includes('@'), 'no emails');
    const del = (cookie, id) => req('/api/comments/delete', { cookie, method: 'POST', body: { id } });
    assert.equal((await del(mia, reply.id)).status, 403, 'not yours');
    assert.equal((await del(juanCookie, reply.id)).status, 200);
    assert.equal((await list()).length, 2);
    assert.equal((await req('/api/wishlists')).data.people.find((p) => p.id === juanId).comments, 2);
    assert.equal((await del(mia, top.id)).status, 200);
    assert.equal((await list()).length, 0, 'replies go with their comment');
    // put Mia back to "no nickname chosen" for the tests below
    const d = new DatabaseSync(DB);
    d.prepare("UPDATE users SET nickname_set = 0, nickname = 'Mia' WHERE email = 'maria.santos@my.cspc.edu.ph'").run();
    d.close();
  });
  await check('reactions: one per officer, toggle, replace, names', async () => {
    const juanId = (await req('/api/me', { cookie: juanCookie })).data.me.id;
    const mia = (await googleSignIn({ email: 'maria.santos@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).sid;
    assert.equal((await req('/api/comments', { cookie: juanCookie, method: 'POST', body: { card: juanId, body: 'Size M please' } })).status, 200);
    const list = async (cookie) => (await req(`/api/comments?card=${juanId}`, { cookie })).data.comments;
    const id = (await list())[0].id;
    const react = (cookie, kind) => req('/api/comments/react', { cookie, method: 'POST', body: { id, kind } });
    assert.equal((await react(null, 'heart')).status, 401);
    assert.equal((await react(mia, 'heart')).status, 409, 'nickname first');
    await req('/api/nickname', { cookie: mia, method: 'PUT', body: { nickname: 'Mimi' } });
    assert.equal((await react(mia, 'poop')).status, 400, 'only the set ones');
    assert.deepEqual((await react(mia, 'heart')).data.reactions, [{ kind: 'heart', count: 1, names: ['Mimi'], mine: true }]);
    await react(juanCookie, 'haha');
    assert.equal((await react(mia, 'like')).data.reactions.find((r) => r.kind === 'like').count, 1, 'replaced');
    let r = (await list(juanCookie))[0].reactions;
    assert.deepEqual(r.map((x) => [x.kind, x.count, x.mine]), [['haha', 1, true], ['like', 1, false]], 'no heart left; in order');
    assert.deepEqual((await list())[0].reactions.map((x) => x.names), [['Juanito'], ['Mimi']], 'anyone can see who reacted');
    assert.ok(!JSON.stringify(r).includes('@'));
    assert.deepEqual((await react(mia, 'like')).data.reactions.map((x) => x.kind), ['haha'], 'same again takes it back');
    await req('/api/comments/delete', { cookie: juanCookie, method: 'POST', body: { id } });
    assert.equal((await react(juanCookie, 'heart')).status, 404, 'deleted comment');
    const d = new DatabaseSync(DB);
    assert.equal(d.prepare('SELECT COUNT(*) AS n FROM reactions').get().n, 0, 'reactions go with their comment');
    d.prepare("UPDATE users SET nickname_set = 0, nickname = 'Mia' WHERE email = 'maria.santos@my.cspc.edu.ph'").run();
    d.close();
  });
  await check('live updates: open pages hear about cards and comments, without content', async () => {
    const juanId = (await req('/api/me', { cookie: juanCookie })).data.me.id;
    const ac = new AbortController();
    const r = await fetch(BASE + '/api/events', { signal: ac.signal });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const reader = r.body.getReader();
    let got = '';
    const until = async (re) => {
      const end = Date.now() + 3000;
      while (!re.test(got)) {
        if (Date.now() > end) throw new Error('no event: ' + got);
        const { value } = await reader.read();
        got += new TextDecoder().decode(value);
      }
    };
    await until(/retry: \d+/);
    await req('/api/comments', { cookie: juanCookie, method: 'POST', body: { card: juanId, body: 'secret words' } });
    await until(/event: comments\ndata: \{"card":\d+\}/);
    assert.ok(got.includes(`"card":${juanId}`));
    await req('/api/card', { cookie: juanCookie, method: 'PUT', body: { nickname: 'Juanito', items: ['Tumbler'], design } });
    await until(/event: cards/);
    assert.ok(!got.includes('secret') && !got.includes('Tumbler'), 'notes only, never content');
    ac.abort();
    const id = (await req(`/api/comments?card=${juanId}`)).data.comments[0].id;
    await req('/api/comments/delete', { cookie: juanCookie, method: 'POST', body: { id } });
  });
  await check('anonymous comments: no name to others, the author and admins can tell', async () => {
    const juanId = (await req('/api/me', { cookie: juanCookie })).data.me.id;
    const mia = (await googleSignIn({ email: 'maria.santos@my.cspc.edu.ph', hd: 'my.cspc.edu.ph' })).sid;
    await req('/api/nickname', { cookie: mia, method: 'PUT', body: { nickname: 'Mimi' } });
    const post = (cookie, body, anonymous) => req('/api/comments', { cookie, method: 'POST', body: { card: juanId, body, anonymous } });
    assert.equal((await post(mia, 'Is navy okay instead of black?', true)).status, 200);
    assert.equal((await post(juanCookie, 'Owner trying to hide', true)).status, 200);
    const list = async (cookie) => (await req(`/api/comments?card=${juanId}`, { cookie })).data.comments;
    const [q, own] = await list(juanCookie);
    assert.equal(q.author, 'Anonymous'); assert.equal(q.anonymous, true); assert.equal(q.style, null);
    assert.equal(q.mine, false); assert.ok(!('realAuthor' in q));
    assert.ok(!JSON.stringify(await list()).includes('Mimi'), 'no trace of the name for anyone else');
    assert.equal(own.anonymous, false, 'not on your own card'); assert.equal(own.author, 'Juanito');
    const mine = (await list(mia))[0];
    assert.equal(mine.mine, true); assert.equal(mine.canDelete, true); assert.ok(!('realAuthor' in mine));
    assert.equal((await req('/api/comments/delete', { cookie: mia, method: 'POST', body: { id: q.id } })).status, 200, 'author can delete');
    assert.equal((await post(mia, 'Again', true)).status, 200);
    const d = new DatabaseSync(DB);
    d.prepare('DELETE FROM comments WHERE id = ?').run(own.id); // "Again" stays for the admin test
    d.prepare("UPDATE users SET nickname_set = 0, nickname = 'Mia' WHERE email = 'maria.santos@my.cspc.edu.ph'").run();
    d.close();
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
  await check('admins can delete any comment, but not post', async () => {
    const juanId = (await req('/api/me', { cookie: juanCookie })).data.me.id;
    const anon = (await req(`/api/comments?card=${juanId}`, { cookie: admin })).data.comments.find((x) => x.anonymous);
    assert.equal(anon.author, 'Anonymous'); assert.equal(anon.realAuthor, 'Mia', 'admins see who wrote it');
    assert.equal((await req('/api/comments/delete', { cookie: admin, method: 'POST', body: { id: anon.id } })).status, 200);
    await req('/api/comments', { cookie: juanCookie, method: 'POST', body: { card: juanId, body: 'oops' } });
    const c = (await req(`/api/comments?card=${juanId}`, { cookie: admin })).data.comments[0];
    assert.equal(c.canDelete, true);
    assert.equal((await req('/api/comments', { cookie: admin, method: 'POST', body: { card: juanId, body: 'hi' } })).status, 403);
    assert.equal((await req('/api/comments/delete', { cookie: admin, method: 'POST', body: { id: c.id } })).status, 200);
    assert.equal((await req(`/api/comments?card=${juanId}`)).data.comments.length, 0);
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
    assert.deepEqual(readdirSync(path.join(dir, 'photos')), [], 'photos deleted');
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
