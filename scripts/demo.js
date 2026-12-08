// Preview the site with sample members and letters.
//   npm run demo            start (creates sample data the first time)
//   npm run demo -- --reset start over with fresh sample data
// Uses its own database (data/demo.db), separate from the real one.

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import * as C from '../public/js/crypto-core.js';

const PORT = process.env.PORT || '3000';
const BASE = `http://127.0.0.1:${PORT}`;
const DB = 'data/demo.db';
const SHARED = 'welcome2026';
const ADMIN_PW = 'demo-admin-2026';
const MEMBER_PW = 'demo-pass-2026';

if (process.argv.includes('--reset')) for (const f of [DB, DB + '-wal', DB + '-shm']) rmSync(f, { force: true });
const fresh = !existsSync(DB);

const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/server.js'], {
  env: { ...process.env, DB_PATH: DB, DEFAULT_PASSWORD: SHARED, PORT, HOST: '127.0.0.1', COOKIE_SECURE: '0' },
  stdio: 'inherit',
});
process.on('SIGINT', () => { server.kill(); process.exit(0); });

for (let i = 0; i < 50; i++) {
  try { await fetch(BASE + '/'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
}

const MEMBERS = [
  ['2026-0001', 'Juan Dela Cruz', 'Juan', '', MEMBER_PW],
  ['2026-0002', 'Maria Santos', 'Mia', '', MEMBER_PW],
  ['2026-0003', 'Carlo Reyes', 'Carlo', '', MEMBER_PW],
  ['2026-0004', 'Andrea Villanueva', 'Andi', '', MEMBER_PW],
  ['2026-0005', 'Miguel Bautista', 'Migs', '', MEMBER_PW],
  ['2026-0006', 'Patricia Gomez', 'Pat', '', MEMBER_PW],
  ['2026-0007', 'Rafael Mendoza', 'Raf', '', MEMBER_PW],
  ['2026-0008', 'Bea Navarro', 'Bea', '', null], // left on the shared password to try first login
];
const WISHES = [
  [['Black coffee tumbler', 'Any book by Bob Ong', 'Desk plant (succulent)'], 'Not a fan of scented stuff.'],
  [['Pastel highlighters', 'Korean snacks', 'Cute tote bag'], 'I love anything lilac 💜'],
  [['Bluetooth earphones', 'Basketball socks'], 'Shirt size L'],
  [['Sketchbook (A5)', 'Fineliner pens', 'Chocolate!!'], ''],
  [['Phone stand', 'Mechanical pencil', 'Ube pastries'], 'Allergic to peanuts'],
  [['Planner for 2027', 'Hair clips', 'Mini perfume'], ''],
  [['Rubik’s cube', 'Instant noodles bundle 😅'], 'Anything is fine, thank you Santa!'],
];

async function call(cookie, path, body, method = body ? 'POST' : 'GET') {
  const r = await fetch(BASE + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`${path}: ${data.error}`);
  return { data, cookie: r.headers.get('set-cookie')?.split(';')[0] || cookie };
}

async function seed() {
  // Add the sample members straight into the demo database.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB);
  const ins = db.prepare('INSERT OR IGNORE INTO users (student_id, name, nickname, role) VALUES (?, ?, ?, ?)');
  for (const [sid, name, nick, role] of MEMBERS) ins.run(sid, name, nick, role || 'member');
  db.close();
  function db2Insert() {
    const d = new DatabaseSync(DB);
    d.prepare("INSERT OR IGNORE INTO users (student_id, name, nickname, role) VALUES ('ADMIN', 'SSC Admin', 'Admin', 'admin')").run();
    d.close();
  }

  // The separate admin account (manages only, not in the draw).
  db2Insert();
  let { cookie: adminCookie } = await call(null, '/api/login', { studentId: 'ADMIN', password: SHARED });
  const adminSalt = C.randomSalt();
  const ak = await C.deriveFromSecret(ADMIN_PW, adminSalt);
  await call(adminCookie, '/api/setup-admin', { salt: adminSalt, authKey: ak.authKey });

  const accounts = [];
  for (const [i, [sid, , nick, , pw]] of MEMBERS.entries()) {
    if (!pw) continue;
    let { cookie } = await call(null, '/api/login', { studentId: sid, password: SHARED });
    const kp = await C.generateKeyPair();
    const salt = C.randomSalt();
    const k = await C.deriveFromSecret(pw, salt);
    const recSalt = C.randomSalt();
    const rk = await C.deriveFromSecret(C.makeRecoveryCode(), recSalt);
    const { data } = await call(cookie, '/api/setup', {
      nickname: nick, salt, authKey: k.authKey, pubKey: await C.exportPublic(kp.publicKey),
      wrappedPriv: await C.wrapPrivate(kp.privateKey, k.wrapKey),
      recSalt, recAuthKey: rk.authKey, recWrappedPriv: await C.wrapPrivate(kp.privateKey, rk.wrapKey),
    });
    const [items, notes] = WISHES[i];
    await call(cookie, '/api/wishlist', { items, notes }, 'PUT');
    accounts.push({ id: data.me.id, nick, key: kp.privateKey, cookie });
  }

  await call(adminCookie, '/api/admin/settings', {
    title: 'SSC Year-End Draw 2026', budget: '₱300 – ₱500',
    partyAt: '2026-12-19T18:00:00+08:00', unlockAt: '2026-12-19T18:00:00+08:00',
  }, 'PUT');

  const juan = accounts[0];
  const { data: dir } = await call(juan.cookie, '/api/directory');
  const pub = new Map(dir.people.map((p) => [p.id, p.pubKey]));
  const { data: sk } = await call(juan.cookie, '/api/send-key');
  const send = async (from, to, text, { sign = false, sealed = false } = {}) => {
    const sentAt = Date.now() - Math.floor(Math.random() * 36e5 * 20);
    const payload = { v: 1, text, sentAt };
    if (sign) {
      const msg = JSON.stringify(['ssc-yearend-letter', to.id, text, sentAt]);
      payload.from = { id: from.id, proof: await C.revealProof(from.key, pub.get(to.id), msg) };
    }
    await fetch(BASE + '/anon/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: sk.key, to: to.id, sealed, payload: await C.sealTo(pub.get(to.id), JSON.stringify(payload)) }),
    });
  };
  const [, mia, carlo, andi, migs, pat] = accounts;
  await send(mia, juan, 'Thank you for leading us this year, Pres! The intramurals were a success because of you. Merry Christmas! 🎄', { sign: true });
  await send(carlo, juan, 'Your jokes during our late-night meetings kept us all sane. Thank you!');
  await send(andi, juan, 'I really admire how calm you stay when everything is chaotic. Keep shining ✨');
  await send(migs, juan, 'Open this at the party… I have a confession 😳', { sealed: true });
  await send(pat, juan, 'See you on the 19th! Wear something red 🎅', { sealed: true });
  await send(juan, mia, 'You are the best secretary we could ask for. Salamat, Mia!', { sign: true });
}

if (fresh) {
  try {
    await seed();
    console.log('Sample data created.');
  } catch (e) {
    console.error('Could not create sample data:', e.message);
  }
}

console.log(`
  Demo running at ${BASE}  (press Ctrl+C to stop)

  Admin account:    ADMIN  /  ${ADMIN_PW}
  Officers:         2026-0001 … 2026-0007  /  ${MEMBER_PW}   (2026-0001 Juan has sample letters)
  First-time login: 2026-0008  /  ${SHARED}   (shared password, try the setup flow)
`);
