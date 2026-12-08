// Preview the site with sample members and wishlists.
//   npm run demo            start (creates sample data the first time)
//   npm run demo -- --reset start over with fresh sample data
// Uses its own database (data/demo.db), separate from the real one.

import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { randomSalt, deriveAuthKey } from '../public/js/crypto-core.js';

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
  ['2026-0009', 'Kevin Castillo', 'Kev', '', MEMBER_PW], // logged in, no wishlist yet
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
  // Add the sample members and the separate admin account straight into the demo database.
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB);
  const ins = db.prepare('INSERT OR IGNORE INTO users (student_id, name, nickname, role) VALUES (?, ?, ?, ?)');
  for (const [sid, name, nick, role] of MEMBERS) ins.run(sid, name, nick, role || 'member');
  ins.run('ADMIN', 'SSC Admin', 'Admin', 'admin');
  db.close();

  const setUp = async (sid, pw, nickname) => {
    const { cookie } = await call(null, '/api/login', { studentId: sid, password: SHARED });
    const salt = randomSalt();
    await call(cookie, '/api/setup', { salt, authKey: await deriveAuthKey(pw, salt), nickname });
    return cookie;
  };

  const adminCookie = await setUp('ADMIN', ADMIN_PW);
  for (const [i, [sid, , nick, , pw]] of MEMBERS.entries()) {
    if (!pw) continue;
    const cookie = await setUp(sid, pw, nick);
    if (WISHES[i]) {
      const [items, notes] = WISHES[i];
      await call(cookie, '/api/wishlist', { items, notes }, 'PUT');
    }
  }

  await call(adminCookie, '/api/admin/settings', {
    title: 'SSC Year-End Draw 2026', budget: '₱300 – ₱500', partyAt: '2026-12-19T18:00:00+08:00',
  }, 'PUT');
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
  Officers:         2026-0001 … 2026-0007  /  ${MEMBER_PW}   (all have wishlists)
                    2026-0009 Kev  /  ${MEMBER_PW}   (logged in, no wishlist yet)
  First-time login: 2026-0008 Bea  /  ${SHARED}   (shared password, try the setup flow)
`);
